// "Adjust" for dry spots: the smallest head changes that cover them — turn a head, widen or narrow its arc, lengthen
// or shorten its throw within that nozzle's range — and only if that isn't enough, one added head per spot.
// Never sprays onto stay-dry areas (driveway, house, walkways…) or past a property fence more than it already does,
// never changes a head's type (sprays stay sprays, rotors stay rotors), and never uncovers lawn that was watered.
import { lawnCoverage, inSpray, pointInPoly, crosses, headNumbers, polyCenter } from "@/lib/designAccuracy";
import { uid } from "@/lib/designs";

// throw range for each kind of nozzle (feet)
export const THROW_FT = { spray: [6, 15], rotor: [15, 35] };
const ARC_MIN = 40;

function throwRange(h, base) {
  if (base && base.ftPerPx && THROW_FT[h.type]) {
    const [a, b] = THROW_FT[h.type].map((ft) => ft / base.ftPerPx);
    return [Math.min(a, h.r), Math.max(b, h.r)];
  }
  return [h.r * 0.8, h.r * 1.25];
}

export function planDryFix(data, base) {
  const cov = lawnCoverage(data, base);
  if (!cov || !cov.spots.length) return null;
  const lawn = (data.lawn || []).filter((a) => a.pts && a.pts.length >= 3);
  const dry = (data.dry || []).filter((a) => a.pts && a.pts.length >= 3);
  const fences = (data.fences || []).filter((f) => f.pts && f.pts.length >= 2 && f.property !== false);
  const step = cov.spots[0].step;
  // the lawn grid (same as the coverage check)
  const bb = lawn.map((a) => a.pts.reduce((q, [x, y]) => [Math.min(q[0], x), Math.min(q[1], y), Math.max(q[2], x), Math.max(q[3], y)], [Infinity, Infinity, -Infinity, -Infinity]))
    .reduce((u, v) => [Math.min(u[0], v[0]), Math.min(u[1], v[1]), Math.max(u[2], v[2]), Math.max(u[3], v[3])]);
  const X = [], Y = [];
  for (let y = bb[1] + step / 2; y < bb[3]; y += step) for (let x = bb[0] + step / 2; x < bb[2]; x += step) {
    if (!lawn.some((a) => pointInPoly(x, y, a.pts)) || dry.some((a) => pointInPoly(x, y, a.pts))) continue;
    X.push(x); Y.push(y);
  }
  const N = X.length;
  const heads = (data.heads || []).map((h) => ({ ...h }));
  const live = heads.filter((h) => h.r > 0 && h.type !== "drip");
  const cnt = new Uint16Array(N);
  for (let i = 0; i < N; i++) for (const h of heads) if (h.r > 0 && inSpray(h, X[i], Y[i])) cnt[i]++;
  // which grid cells belong to each dry spot
  const key = (x, y) => `${Math.floor((x - bb[0]) / step)}:${Math.floor((y - bb[1]) / step)}`;
  const idx = new Map(); for (let i = 0; i < N; i++) idx.set(key(X[i], Y[i]), i);
  const spotCells = cov.spots.map((sp) => sp.cells.map(([x, y]) => idx.get(key(x, y))).filter((i) => i !== undefined));
  const inSpot = new Int16Array(N).fill(-1);
  spotCells.forEach((cells, si) => cells.forEach((i) => { inSpot[i] = si; }));

  // bad samples around each head: stay-dry areas, and past a property fence (from that head)
  const badCache = new Map();
  const badSamples = (hx, hy, rMax, id) => {
    const k = id || `${Math.round(hx)}:${Math.round(hy)}:${Math.round(rMax)}`;
    if (badCache.has(k)) return badCache.get(k);
    const bs = Math.max(rMax / 26, 0.5);
    const pts = [];
    for (let y = hy - rMax + bs / 2; y < hy + rMax; y += bs) for (let x = hx - rMax + bs / 2; x < hx + rMax; x += bs) {
      if ((x - hx) ** 2 + (y - hy) ** 2 > rMax * rMax) continue;
      const bad = dry.some((a) => pointInPoly(x, y, a.pts)) || fences.some((f) => f.pts.some((q, i) => i > 0 && crosses(hx, hy, x, y, f.pts[i - 1][0], f.pts[i - 1][1], q[0], q[1])));
      if (bad) pts.push([x, y]);
    }
    badCache.set(k, pts);
    return pts;
  };
  const badOf = (h, rMax, id) => badSamples(h.x, h.y, rMax, id).reduce((s, [x, y]) => s + (inSpray(h, x, y) ? 1 : 0), 0);

  // lawn cells each head could reach
  const reach = new Map();
  for (const h of live) {
    const rMax = throwRange(h, base)[1];
    const list = [];
    for (let i = 0; i < N; i++) if ((X[i] - h.x) ** 2 + (Y[i] - h.y) ** 2 <= rMax * rMax) list.push(i);
    reach.set(h.id, list);
  }
  const orig = new Map(heads.map((h) => [h.id, { rot: h.rot, arc: h.arc, r: h.r }]));
  const spotsLeft = () => spotCells.map((cells) => cells.filter((i) => cnt[i] === 0).length);
  const minCells = Math.max(2, Math.min(...spotCells.map((c) => c.length)) * 0.15);

  // score a change to head h → cand: dry-spot cells newly covered, minus watered cells only h covered that it'd lose
  const score = (h, cand, list) => {
    let gain = 0, loss = 0;
    for (const i of list) {
      const was = inSpray(h, X[i], Y[i]), now = inSpray(cand, X[i], Y[i]);
      if (was === now) continue;
      if (now && cnt[i] === 0) gain += inSpot[i] >= 0 ? 1 : 0.5; // small extra lawn counts a little
      else if (!now && cnt[i] === 1) loss += 1;
    }
    return gain - loss * 1.5;
  };
  const candidates = (h, base2) => {
    const out = [];
    const [rMin, rMax] = throwRange(h, base2);
    if (h.arc < 360) for (let d = 5; d <= 90; d += 5) for (const s of [1, -1]) out.push({ rot: (h.rot + s * d + 360) % 360, cost: d / 90 });
    for (let a = ARC_MIN; a <= 360; a += 5) {
      if (a === h.arc) continue;
      const da = a - h.arc;
      out.push({ arc: a, cost: Math.abs(da) / 180 });
      if (a < 360) for (const s of [1, -1]) out.push({ arc: a, rot: (h.rot + (s * da) / 2 + 360) % 360, cost: Math.abs(da) / 180 + 0.05 });
    }
    const st = (rMax - rMin) / 12 || 1;
    for (let r = rMin; r <= rMax + 1e-6; r += st) if (Math.abs(r - h.r) > st / 3) out.push({ r, cost: Math.abs(r - h.r) / (rMax - rMin || 1) });
    return out;
  };

  // greedy: apply the best single change anywhere, repeat
  for (let pass = 0; pass < 14; pass++) {
    const left = spotsLeft();
    if (left.every((n) => n < minCells)) break;
    let best = null;
    for (const h of live) {
      const list = reach.get(h.id);
      if (!list.some((i) => inSpot[i] >= 0 && cnt[i] === 0)) continue;
      const rMax = throwRange(h, base)[1];
      const bad0 = badOf(h, rMax, h.id);
      for (const c of candidates(h, base)) {
        const cand = { ...h, ...(c.rot !== undefined ? { rot: c.rot } : {}), ...(c.arc !== undefined ? { arc: c.arc } : {}), ...(c.r !== undefined ? { r: c.r } : {}) };
        const sc = score(h, cand, list);
        if (sc <= 0.5) continue;
        const v = sc - c.cost * 2;
        if (best && v <= best.v) continue;
        if (badOf(cand, rMax, h.id) > bad0) continue; // never more overspray
        best = { h, cand, v };
      }
    }
    if (!best) break;
    const { h, cand } = best;
    for (const i of reach.get(h.id)) { const was = inSpray(h, X[i], Y[i]), now = inSpray(cand, X[i], Y[i]); if (was && !now) cnt[i]--; if (!was && now) cnt[i]++; }
    Object.assign(h, { rot: Math.round(cand.rot), arc: Math.round(cand.arc), r: cand.r });
  }

  // still dry: suggest one added head per spot (same kind and zone as the nearest head)
  const nums = headNumbers(data);
  const adds = [];
  const unfixed = [];
  const left = spotsLeft();
  cov.spots.forEach((sp, si) => {
    if (left[si] < minCells) return;
    const near = live.map((h) => ({ h, d: Math.hypot(h.x - sp.x, h.y - sp.y) - h.r })).sort((a, b2) => a.d - b2.d)[0];
    const type = near ? near.h.type : "spray";
    const r = near ? near.h.r : Math.max(base.w, base.h) / 30;
    const gx = sp.pts.reduce((q, [x, y]) => [Math.min(q[0], x), Math.min(q[1], y), Math.max(q[2], x), Math.max(q[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = r * 0.9, gs = Math.max(step * 2, (gx[2] - gx[0] + 2 * pad) / 12);
    const added = [];
    for (let k = 0; k < 3; k++) {
      const cells = spotCells[si].filter((i) => cnt[i] === 0);
      if (cells.length < minCells) break;
      let bestAdd = null;
      for (let y = gx[1] - pad; y <= gx[3] + pad; y += gs) for (let x = gx[0] - pad; x <= gx[2] + pad; x += gs) {
        if (!lawn.some((a) => pointInPoly(x, y, a.pts)) || dry.some((a) => pointInPoly(x, y, a.pts))) continue;
        if ([...live, ...added].some((h) => Math.hypot(h.x - x, h.y - y) < r * 0.45)) continue; // not on top of another head
        const toward = ((Math.atan2(sp.x - x, -(sp.y - y)) * 180) / Math.PI + 360) % 360;
        for (const arc of [90, 180, 270, 360]) {
          const h2 = { id: "new", type, x, y, r, arc, rot: Math.round(toward), zone: near ? near.h.zone : null };
          let g = 0; for (const i of cells) if (inSpray(h2, X[i], Y[i])) g++;
          if (!g || (bestAdd && g <= bestAdd.g)) continue;
          if (badOf(h2, r) > 0) continue;
          bestAdd = { h: h2, g };
        }
      }
      if (!bestAdd || bestAdd.g < Math.max(minCells, cells.length * 0.2)) break;
      const h2 = { ...bestAdd.h, id: uid() };
      for (let i = 0; i < N; i++) if (inSpray(h2, X[i], Y[i])) cnt[i]++;
      added.push(h2);
    }
    if (added.length) {
      for (const h2 of added) adds.push({ head: h2, spot: si, text: `Add 1 ${type === "rotor" ? "rotor" : "spray head"} ${nearText(data, h2, nums, live)}` });
    }
    const rest = spotCells[si].filter((i) => cnt[i] === 0).length;
    if (rest >= minCells) {
      unfixed.push({ spot: si, x: sp.x, y: sp.y, text: added.length
        ? `Dry spot ${si + 1} is only partly covered: the rest can't be reached without spraying a stay-dry area or past the fence.`
        : `Dry spot ${si + 1} (${sp.text}) can't be covered without spraying a stay-dry area or past the fence.` });
    }
  });

  // what changed
  const changes = [];
  for (const h of heads) {
    const o = orig.get(h.id);
    if (!o || (o.rot === h.rot && o.arc === h.arc && Math.abs(o.r - h.r) < 0.01)) continue;
    const bits = [];
    if (o.arc !== h.arc) bits.push(`arc ${o.arc}° → ${h.arc}°`);
    if (o.rot !== h.rot) bits.push(`turned ${turn(o.rot, h.rot)}`);
    if (Math.abs(o.r - h.r) >= 0.01) bits.push(base && base.ftPerPx ? `throw ${Math.round(o.r * base.ftPerPx)} ft → ${Math.round(h.r * base.ftPerPx)} ft` : `throw ${o.r > h.r ? "shorter" : "longer"}`);
    changes.push({ id: h.id, n: nums.get(h.id), before: o, after: { rot: h.rot, arc: h.arc, r: h.r }, text: `Head ${nums.get(h.id)}: ${bits.join(" · ")}` });
  }
  const newData = { ...data, heads: [...heads, ...adds.map((a) => a.head)] };
  const after = lawnCoverage(newData, base);
  return { changes, adds, unfixed, newData, before: cov.pct, after: after ? after.pct : cov.pct, spotsBefore: cov.spots.length, spotsAfter: after ? after.spots.length : 0 };
}

function turn(a, b) {
  const d = ((b - a + 540) % 360) - 180;
  return `${Math.abs(Math.round(d))}° ${d > 0 ? "clockwise" : "counter-clockwise"}`;
}

// "near the walkway" / "near head 4"
function nearText(data, h, nums, live) {
  const named = (data.dry || []).filter((a) => a.pts && a.pts.length >= 3 && a.label && a.label !== "Other")
    .map((a) => { const [cx, cy] = polyCenter(a.pts); return { a, d: Math.min(...a.pts.map(([x, y]) => Math.hypot(x - h.x, y - h.y))), cx, cy }; })
    .sort((p, q) => p.d - q.d)[0];
  if (named && named.d <= h.r * 1.2) return `near the ${named.a.label.toLowerCase()}`;
  const nh = live.map((x) => ({ x, d: Math.hypot(x.x - h.x, x.y - h.y) })).sort((p, q) => p.d - q.d)[0];
  return nh ? `near head ${nums.get(nh.x.id)}` : "in the dry spot";
}
