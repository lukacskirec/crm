// The client's own copy of their sprinkler layout (from the client page /d/<token>):
//  - picture: the AI render with the pipes, labels and pipe legend, and a footer (address, date, company, phone)
//  - PDF: page 1 that picture, page 2 the plan sheet (the aerial photo with heads, spray areas, pipes and parts, plus
//    the zones and the parts list with pipe lengths)
import { loadImage, composeRender, composePlanSheet, pdfFromCanvases, toBlob } from "@/lib/designSheet";
import { withFooter } from "@/lib/pipeOverlay";

const fileBase = (name) => (name || "sprinkler-layout").replace(/[^\w-]+/g, "-");

// the picture on a canvas, with the overlay and "Just this property" (falls back to a plain background if the photo
// can't be loaded)
async function pictureWith(url, design, opts) {
  const base = design.base;
  let im = null;
  if (url) { try { im = await loadImage(url); } catch { im = null; } }
  if (!im) {
    const c = document.createElement("canvas");
    const scale = Math.min(1, 1600 / Math.max(base.w, base.h));
    c.width = Math.round(base.w * scale); c.height = Math.round(base.h * scale);
    const ctx = c.getContext("2d"); ctx.fillStyle = "#3a4a3a"; ctx.fillRect(0, 0, c.width, c.height);
    im = c;
  }
  return composeRender(im, design, opts);
}
const propOpts = (ro) => ({ property: ro.property, propertyLook: ro.propertyLook || "crop", heads: ro.heads });

// page / picture 1
export async function clientPicture({ page, renderUrl, baseUrl }) {
  const design = { name: page.name, base: page.base, data: page.data };
  const ro = page.data.renderOpts || {};
  const pic = renderUrl
    ? await pictureWith(renderUrl, design, { labels: true, coverage: ro.coverage === true, dry: ro.dry === true, pipes: true, ...propOpts(ro) })
    : await pictureWith(baseUrl, design, { labels: true, coverage: true, pipes: true, ...propOpts(ro) });
  return withFooter(pic, { client: page.client, address: page.address, company: page.company, phone: page.company_phone || "" });
}

// page 2: the plan sheet, built on the aerial photo
export async function clientPlanSheet({ page, baseUrl, logoUrl }) {
  const design = { name: page.name, base: page.base, data: page.data };
  const ro = page.data.renderOpts || {};
  const photo = await pictureWith(baseUrl, design, { labels: false, coverage: false, property: false });
  return composePlanSheet({
    design, renderUrl: photo.toDataURL("image/jpeg", 0.92), client: page.client, address: page.address, company: page.company, logoUrl,
    color: (page.template && page.template.color) || "#2563eb", opts: { labels: true, coverage: true, pipes: true, ...propOpts(ro) },
    note: page.company_phone ? `${page.company} · ${page.company_phone}` : page.company,
  });
}

export async function clientPictureBlob(args) {
  return { blob: await toBlob(await clientPicture(args), "image/jpeg", 0.9), name: `${fileBase(args.page.name)}.jpg` };
}
export async function clientPdfBlob(args) {
  const [one, two] = await Promise.all([clientPicture(args), clientPlanSheet(args)]);
  return { blob: await pdfFromCanvases([one, two]), name: `${fileBase(args.page.name)}.pdf` };
}
