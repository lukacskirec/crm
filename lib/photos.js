// Property photos in Supabase Storage (private bucket "property-photos", one folder per company).
import { supabase } from "@/lib/supabase";

const BUCKET = "property-photos";

// Shrink big phone photos before uploading (max 1600 px, JPEG) to save space and data.
export async function shrink(file) {
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((res) => canvas.toBlob((b) => res(b || file), "image/jpeg", 0.82));
  } catch {
    return file;
  }
}

export async function uploadPropertyPhoto(companyId, propertyId, file) {
  const blob = await shrink(file);
  const path = `${companyId}/${propertyId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  return path;
}

export async function removePropertyPhoto(path) {
  await supabase.storage.from(BUCKET).remove([path]);
}

// Private photos need short-lived links to show them.
export async function photoUrls(paths) {
  if (!paths || !paths.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
  const out = {};
  for (const d of data || []) if (d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}
