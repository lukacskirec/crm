// "This phone only" storage for customers, jobs and punches when Supabase isn't set up.
import { newId } from "@/lib/store";

const key = (table) => `local_${table}_v1`;

export function localList(table) {
  try {
    const raw = localStorage.getItem(key(table));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function localInsert(table, row) {
  const full = { id: newId(), created_at: new Date().toISOString(), ...row };
  const all = localList(table);
  all.push(full);
  try {
    localStorage.setItem(key(table), JSON.stringify(all));
  } catch {}
  return full;
}

export function localUpdate(table, id, patch) {
  const all = localList(table).map((r) => (r.id === id ? { ...r, ...patch } : r));
  try {
    localStorage.setItem(key(table), JSON.stringify(all));
  } catch {}
}

export function localDelete(table, id) {
  const all = localList(table).filter((r) => r.id !== id);
  try {
    localStorage.setItem(key(table), JSON.stringify(all));
  } catch {}
}
