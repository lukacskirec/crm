// Team chat: one group chat per company (database update 045).
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { shrink } from "@/lib/photos";

const BUCKET = "team-chat";
const PAGE = 50;
const QKEY = "team_chat_queue_v1";
export const CHAT_READ = "team-chat-read"; // window event: this person just read the chat
const MISSING = /team_messages|team_chat|schema cache|does not exist|Could not find the function/;
const friendly = (e) => (!e ? null : MISSING.test(e.message || "") || ["42P01", "PGRST202", "PGRST205"].includes(e.code) ? setupMsg("045") : e.message);
const FIELDS = "id, sender, body, photo_path, mentions, pinned, pinned_by, deleted_at, client_id, created_at";

export async function loadMembers() {
  const { data } = await supabase.from("profiles").select("id, full_name, role, created_at").order("full_name");
  return data || [];
}

// newest 50 (or the 50 before `before`), oldest first
export async function loadMessages(before) {
  let q = supabase.from("team_messages").select(FIELDS).order("created_at", { ascending: false }).limit(PAGE);
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q;
  return { list: (data || []).reverse(), more: (data || []).length === PAGE, error: friendly(error) };
}
export async function loadPinned() {
  const { data } = await supabase.from("team_messages").select(FIELDS).eq("pinned", true).is("deleted_at", null).limit(1);
  return (data && data[0]) || null;
}
export async function loadReads() {
  const { data } = await supabase.from("team_chat_reads").select("user_id, last_read_at");
  return Object.fromEntries((data || []).map((r) => [r.user_id, r.last_read_at]));
}
export async function markRead() {
  const { error } = await supabase.rpc("team_chat_read");
  if (!error && typeof window !== "undefined") window.dispatchEvent(new Event(CHAT_READ));
  return friendly(error);
}
export async function unreadCount() {
  const { data, error } = await supabase.rpc("team_chat_unread");
  return error ? 0 : data || 0;
}
export async function deleteMessage(id) {
  const { data, error } = await supabase.rpc("team_chat_delete", { p_id: id });
  if (!error && data) await supabase.storage.from(BUCKET).remove([data]);
  return friendly(error);
}
export async function pinMessage(id, on) {
  const { error } = await supabase.rpc("team_chat_pin", { p_id: id, p_on: on });
  return friendly(error);
}
export async function photoUrls(paths) {
  const list = [...new Set((paths || []).filter(Boolean))];
  if (!list.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(list, 60 * 60);
  return Object.fromEntries((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

// ---------- sending (with an offline queue on this phone) ----------
export const newClientId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export function readQueue() {
  try { return JSON.parse(localStorage.getItem(QKEY) || "[]"); } catch { return []; }
}
function writeQueue(q) {
  try { localStorage.setItem(QKEY, JSON.stringify(q)); return true; } catch { return false; }
}
export function enqueue(item) {
  const q = readQueue().filter((x) => x.client_id !== item.client_id);
  q.push(item);
  if (!writeQueue(q) && item.photo) writeQueue([...q.slice(0, -1), { ...item, photo: null, body: item.body || "📷 (photo couldn't be kept offline)" }]);
}
const dequeue = (id) => writeQueue(readQueue().filter((x) => x.client_id !== id));

// shrink a picked photo to a JPEG data URL (keeps it small enough to hold offline)
export async function photoToDataUrl(file) {
  const blob = await shrink(file);
  return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}
const dataUrlToBlob = async (u) => (await fetch(u)).blob();

// send one queued item; returns null when it's in, or an error message
export async function sendOne(account, item) {
  const company = account.company.id;
  const me = account.user.id;
  let photo_path = null;
  if (item.photo) {
    photo_path = `${company}/${me}/${item.client_id}.jpg`;
    const blob = await dataUrlToBlob(item.photo);
    const { error } = await supabase.storage.from(BUCKET).upload(photo_path, blob, { contentType: "image/jpeg", upsert: true });
    if (error) return friendly(error) || "Couldn't upload the photo.";
  }
  const { error } = await supabase.from("team_messages").upsert(
    { company_id: company, sender: me, body: item.body || "", photo_path, mentions: item.mentions || [], client_id: item.client_id },
    { onConflict: "company_id,client_id", ignoreDuplicates: true },
  );
  if (error) return friendly(error);
  dequeue(item.client_id);
  return null;
}

let flushing = false;
export async function flushQueue(account) {
  if (flushing || !account || !account.user) return { sent: 0 };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { sent: 0 };
  flushing = true;
  let sent = 0;
  let error = null;
  try {
    for (const item of readQueue()) {
      const er = await sendOne(account, item);
      if (er) { error = er; if (/update|switched on/i.test(er)) break; continue; }
      sent += 1;
    }
  } finally { flushing = false; }
  return { sent, error };
}

// ---------- text helpers ----------
export const firstName = (n) => String(n || "").trim().split(/\s+/)[0] || "";
// the people @mentioned in a message (by first name, as the picker types them)
export function findMentions(body, members) {
  const out = [];
  for (const m of members) {
    const f = firstName(m.full_name);
    if (f && new RegExp(`(^|\\s)@${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(body)) out.push(m.id);
  }
  return out;
}
// split a message into plain text and @mention pieces for display
export function mentionParts(body, members) {
  const names = members.map((m) => firstName(m.full_name)).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length) return [{ text: body }];
  const re = new RegExp(`(^|\\s)(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))\\b`, "gi");
  const out = [];
  let last = 0;
  for (const m of body.matchAll(re)) {
    const start = m.index + m[1].length;
    if (start > last) out.push({ text: body.slice(last, start) });
    out.push({ text: m[2], mention: m[2].slice(1).toLowerCase() });
    last = start + m[2].length;
  }
  if (last < body.length) out.push({ text: body.slice(last) });
  return out;
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ymd = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
export function dayLabel(iso, now = new Date()) {
  const d = new Date(iso);
  if (ymd(d) === ymd(now)) return "Today";
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (ymd(d) === ymd(y)) return "Yesterday";
  return `${WD[d.getDay()]} ${MO[d.getMonth()]} ${d.getDate()}${d.getFullYear() !== now.getFullYear() ? `, ${d.getFullYear()}` : ""}`;
}
export const sameDay = (a, b) => ymd(new Date(a)) === ymd(new Date(b));
export const timeLabel = (iso) => new Date(iso).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }).replace(/\s?([ap])\.?m\.?/i, (m, x) => ` ${x.toUpperCase()}M`);
export const canDelete = (msg, me, role, now = Date.now()) => !msg.deleted_at && (["owner", "manager"].includes(role) || (msg.sender === me && now - new Date(msg.created_at).getTime() < 15 * 60000));
