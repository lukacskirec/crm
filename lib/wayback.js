// Older aerial photos from Esri World Imagery Wayback (the archive behind the satellite view), so a design can use
// a picture taken when the trees were bare. Public, no key. If anything here can't be reached, callers just keep the
// current photo.
const CONFIG = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json";
const TILEMAP = "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap";
const TILE = (id) => `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${id}`;

export const waybackTile = (id) => (z, y, x) => `${TILE(id)}/${z}/${y}/${x}`;
export const waybackTiles = (id) => `${TILE(id)}/{z}/{y}/{x}`;

let releases = null;
// every release, newest first: [{ id, date: "2026-05-28", meta }]
async function loadReleases() {
  if (releases) return releases;
  const cfg = await fetch(CONFIG).then((r) => { if (!r.ok) throw new Error("wayback"); return r.json(); });
  releases = Object.entries(cfg)
    .map(([id, v]) => ({ id: Number(id), date: ((v.itemTitle || "").match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || "", meta: v.metadataLayerUrl }))
    .filter((r) => r.date)
    .sort((a, b) => b.date.localeCompare(a.date));
  return releases;
}

const tileOf = (lng, lat, z) => {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
};

// when the photo used by a release at this spot was taken (and how sharp it is)
async function captured(release, lng, lat) {
  for (const layer of [4, 3, 5, 6]) { // 30 cm, 15 cm, 60 cm, 1.2 m metadata
    try {
      const j = await fetch(`${release.meta}/${layer}/query?geometry=${lng},${lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=SRC_DATE2,SRC_RES,NICE_DESC&returnGeometry=false&f=json`).then((r) => r.json());
      const a = j.features && j.features[0] && j.features[0].attributes;
      if (a && a.SRC_DATE2) return { taken: new Date(a.SRC_DATE2).toISOString().slice(0, 10), res: a.SRC_RES || null, by: a.NICE_DESC || "" };
    } catch { /* try the next layer */ }
  }
  return null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (iso) => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "");
// early spring or late fall: deciduous trees are bare, so more ground shows
export const leavesOff = (iso) => !!iso && [3, 4, 5, 10, 11].includes(Number(iso.slice(5, 7)));

// The different photos Esri has had at this spot, newest first:
// [{ release, taken: "2022-09-01", label: "Sep 2022", leavesOff, res }]. Repeats of the same picture are skipped.
export async function photoDates(lng, lat, { max = 12 } = {}) {
  const rel = await loadReleases();
  const [x, y] = tileOf(lng, lat, 18);
  const versions = [];
  let i = 0;
  // walk back: each release says which release its tile really comes from; the next one to ask is just older
  for (let guard = 0; i < rel.length && guard < 40 && versions.length < max * 2; guard++) {
    const t = await fetch(`${TILEMAP}/${rel[i].id}/18/${y}/${x}`).then((r) => r.json()).catch(() => null);
    if (!t || !t.data || t.data[0] !== 1) break;
    const from = t.select && t.select[0] ? t.select[0] : rel[i].id;
    const at = rel.findIndex((r) => r.id === from);
    if (at < 0) break;
    versions.push(rel[at]);
    i = at + 1;
  }
  const withDates = await Promise.all(versions.map(async (v) => ({ v, c: await captured(v, lng, lat) })));
  const out = [];
  const seen = new Set();
  for (const { v, c } of withDates) {
    const key = c ? c.taken : `release-${v.date}`;
    if (seen.has(key)) continue; // same picture as a newer release
    seen.add(key);
    const taken = c ? c.taken : null;
    out.push({ release: v.id, taken, label: taken ? monthLabel(taken) : `Released ${monthLabel(v.date)}`, leavesOff: leavesOff(taken), res: c ? c.res : null });
    if (out.length >= max) break;
  }
  return out;
}
