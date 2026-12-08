// Plain, printable PDFs (letter size, Helvetica) without a library: invoices and the accountant summary.
// doc = [{ text, size?, bold?, x?, gap?, right?, rule? }] laid out top to bottom with automatic new pages.
const W = 612, H = 792, M = 50;

// PDF's built-in fonts speak Windows-1252: keep common characters, swap the rest
function clean(s) {
  return String(s == null ? "" : s)
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[^\x20-\x7E -ÿ]/g, "")
    .replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
// rough Helvetica width so right-aligned numbers line up
const width = (s, size) => String(s).length * size * 0.5;

function wrap(text, size, max) {
  const words = String(text || "").split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (width(next, size) > max && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

export function makePdf(doc) {
  const pages = [[]];
  let y = H - M;
  const newPage = () => { pages.push([]); y = H - M; };
  for (const row of doc) {
    if (row.page) { newPage(); continue; }
    const size = row.size || 10;
    const lead = size * 1.35;
    if (row.rule) { if (y < M + 10) newPage(); pages[pages.length - 1].push(`0.6 w ${M} ${y + 4} m ${W - M} ${y + 4} l S`); y -= row.gap ?? 8; continue; }
    // a row can hold several cells: [{ text, x, right }]
    const cells = row.cells || [{ text: row.text, x: row.x || 0, right: row.right, max: row.max }];
    const wrapped = cells.map((c) => (c.right ? [String(c.text ?? "")] : wrap(c.text, size, c.max || (W - 2 * M - (c.x || 0)))));
    const n = Math.max(...wrapped.map((w) => w.length));
    if (y - n * lead < M) newPage();
    const font = row.bold ? "F2" : "F1";
    for (let i = 0; i < n; i++) {
      cells.forEach((c, k) => {
        const t = wrapped[k][i];
        if (t == null || t === "") return;
        const x = c.right ? W - M - (c.rightPad || 0) - width(t, size) : M + (c.x || 0);
        pages[pages.length - 1].push(`BT /${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${clean(t)}) Tj ET`);
      });
      y -= lead;
    }
    y -= row.gap ?? 2;
  }

  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null), pagesId = add(null);
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids = [];
  for (const p of pages) {
    const stream = p.join("\n");
    const c = add(`<< /Length ${latin1Length(stream)} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(latin1Length(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = latin1Length(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
function latin1Length(s) { return s.length; }
