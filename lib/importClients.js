// Client import: reads a CSV or Excel (.xlsx) file, guesses which column is which (Jobber,
// Housecall Pro, QuickBooks, Google Contacts and plain spreadsheets), and spots duplicates.
// No libraries: CSV is parsed by hand and .xlsx is unzipped with the browser's DecompressionStream.

// ---------- CSV ----------
export function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  const counts = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of firstLine) if (ch in counts) counts[ch]++;
  const sep = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => String(v).trim() !== ""));
}

// ---------- XLSX (first sheet) ----------
async function inflateRaw(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

export async function unzip(buf) {
  const v = new DataView(buf);
  const files = {};
  // find the central directory from the end record
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("That file doesn't look like an Excel file.");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    const lNameLen = v.getUint16(local + 26, true);
    const lExtraLen = v.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    files[name] = { method, data: new Uint8Array(buf, start, csize) };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    async text(name) {
      const f = files[name];
      if (!f) return null;
      const bytes = f.method === 0 ? f.data : await inflateRaw(f.data);
      return dec.decode(bytes);
    },
    names: Object.keys(files),
  };
}

const colIndex = (ref) => {
  const letters = ref.replace(/\d+/g, "");
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};
const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export async function parseXlsx(buf) {
  if (typeof DecompressionStream === "undefined") throw new Error("This browser can't open Excel files. Save it as CSV (File → Save As → CSV) and upload that.");
  const zip = await unzip(buf);
  const shared = [];
  const ssXml = await zip.text("xl/sharedStrings.xml");
  if (ssXml) {
    for (const si of ssXml.match(/<si>[\s\S]*?<\/si>/g) || []) {
      const parts = [...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]);
      shared.push(unescapeXml(parts.join("")));
    }
  }
  const sheetName = zip.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  const xml = sheetName && (await zip.text(sheetName));
  if (!xml) throw new Error("Couldn't find a sheet in that file.");
  const rows = [];
  for (const r of xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) || []) {
    const row = [];
    for (const c of r.match(/<c [^>]*?(\/>|>[\s\S]*?<\/c>)/g) || []) {
      const ref = (c.match(/ r="([A-Z]+\d+)"/) || [])[1];
      const type = (c.match(/ t="(\w+)"/) || [])[1];
      let val = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (type === "s") val = shared[Number(val)] ?? "";
      else if (type === "inlineStr") val = unescapeXml(((c.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1]) || "");
      else val = val != null ? unescapeXml(val) : "";
      if (ref) row[colIndex(ref)] = val;
      else row.push(val);
    }
    rows.push(Array.from(row, (x) => (x == null ? "" : String(x))));
  }
  return rows.filter((r) => r.some((v) => String(v).trim() !== ""));
}

export async function readFile(file) {
  const name = (file.name || "").toLowerCase();
  if (name.endsWith(".xlsx")) return parseXlsx(await file.arrayBuffer());
  if (name.endsWith(".xls")) throw new Error("That's an old Excel file (.xls). Open it and save as .xlsx or CSV, then upload again.");
  return parseCsv(await file.text());
}

// ---------- columns ----------
export const FIELDS = [
  { key: "name", label: "Full name" },
  { key: "first", label: "First name" },
  { key: "last", label: "Last name" },
  { key: "company", label: "Company" },
  { key: "phone", label: "Phone" },
  { key: "phone2", label: "Other phone" },
  { key: "email", label: "Email" },
  { key: "street", label: "Street address" },
  { key: "street2", label: "Address line 2" },
  { key: "city", label: "City" },
  { key: "province", label: "Province / state" },
  { key: "postal", label: "Postal code" },
  { key: "address", label: "Full address" },
  { key: "notes", label: "Notes" },
  { key: "tags", label: "Tags" },
  { key: "source", label: "Lead source" },
];

const GUESS = [
  ["first", /^(first|first ?name|given ?name|fname|client first name)$/],
  ["last", /^(last|last ?name|surname|family ?name|lname|client last name)$/],
  ["name", /^(name|full ?name|client|client ?name|customer|customer ?name|contact|contact ?name|display ?name)$/],
  ["company", /(company|business|organization|organisation)/],
  ["phone2", /(work|home|other|alt|secondary|landline).*(phone|#|number)|phone ?2|second phone/],
  ["phone", /(phone|mobile|cell|tel|number)/],
  ["email", /(e-?mail)/],
  ["street2", /(street ?2|address ?2|address line ?2|unit|apt|suite)/],
  ["street", /(street|address ?1|address line ?1|service address|property address|billing street)/],
  ["city", /(city|town|municipality)/],
  ["province", /(province|state|region)/],
  ["postal", /(postal|zip|post ?code)/],
  ["address", /^(address|full address|location)$/],
  ["notes", /(note|comment|description|details)/],
  ["tags", /(tag|label|group)/],
  ["source", /(lead source|source|referr|how did|heard)/],
];

export function guessMapping(headers) {
  const used = new Set();
  return headers.map((h) => {
    const k = String(h || "").trim().toLowerCase().replace(/[_.]+/g, " ");
    for (const [field, re] of GUESS) {
      if (re.test(k) && !used.has(field)) {
        // Jobber-style exports have billing AND service addresses; prefer the first one we see
        used.add(field);
        return field;
      }
    }
    return "";
  });
}

export const digits = (s) => String(s || "").replace(/\D/g, "");
export const phoneKey = (s) => digits(s).slice(-10);

// Turn rows + mapping into client records.
export function toClients(rows, mapping, { hasHeader = true, extraTag = "" } = {}) {
  const body = hasHeader ? rows.slice(1) : rows;
  return body.map((r, i) => {
    const get = (f) => {
      const vals = mapping.map((m, j) => (m === f ? String(r[j] ?? "").trim() : "")).filter(Boolean);
      return vals.join(f === "notes" ? "\n" : " ").trim();
    };
    let name = get("name") || [get("first"), get("last")].filter(Boolean).join(" ") || get("company");
    const flipped = /^([^,]+),\s*([^,]+)$/.exec(name); // "Thompson, Mike" → "Mike Thompson"
    if (flipped && get("name")) name = `${flipped[2].trim()} ${flipped[1].trim()}`;
    const address = get("address") || [[get("street"), get("street2")].filter(Boolean).join(" "), get("city"), [get("province"), get("postal")].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const tags = get("tags").split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
    if (extraTag && !tags.includes(extraTag)) tags.push(extraTag);
    const phone2 = get("phone2");
    return {
      row: i + (hasHeader ? 2 : 1),
      name: name.slice(0, 120),
      company: get("company") && get("company") !== name ? get("company").slice(0, 120) : "",
      phone: get("phone").slice(0, 40),
      extra_phones: phone2 ? [{ label: "Other", value: phone2.slice(0, 40) }] : [],
      email: get("email").toLowerCase().slice(0, 160),
      address: address.slice(0, 250),
      notes: get("notes").slice(0, 4000),
      tags: tags.slice(0, 12),
      lead_source_detail: get("source").slice(0, 80),
    };
  });
}

// Mark each record: ok, duplicate (of an existing client or an earlier row), or missing a name.
export function checkClients(records, existing) {
  const phones = new Set();
  const emails = new Set();
  const names = new Set();
  for (const c of existing) {
    if (phoneKey(c.phone).length >= 7) phones.add(phoneKey(c.phone));
    if (c.email) emails.add(String(c.email).toLowerCase());
    names.add(`${String(c.name || "").toLowerCase()}|${String(c.address || "").toLowerCase()}`);
  }
  return records.map((r) => {
    if (!r.name) return { ...r, status: "skip", why: "No name" };
    const pk = phoneKey(r.phone);
    const nk = `${r.name.toLowerCase()}|${r.address.toLowerCase()}`;
    let why = "";
    if (pk.length >= 7 && phones.has(pk)) why = "Same phone as another client";
    else if (r.email && emails.has(r.email)) why = "Same email as another client";
    else if (names.has(nk)) why = "Same name and address as another client";
    if (pk.length >= 7) phones.add(pk);
    if (r.email) emails.add(r.email);
    names.add(nk);
    return why ? { ...r, status: "dup", why } : { ...r, status: "ok" };
  });
}
