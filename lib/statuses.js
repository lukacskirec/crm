export const STATUSES = [
  { key: "sold", label: "Sold", color: "#22c55e" },
  { key: "not_interested", label: "Not interested", color: "#ef4444" },
  { key: "come_back", label: "Come back", color: "#eab308" },
  { key: "not_home", label: "Not home", color: "#9ca3af" },
  { key: "client", label: "Client", color: "#3b82f6" },
  { key: "dnk", label: "Do not knock", color: "#111111" },
];

export const STATUS_BY_KEY = Object.fromEntries(STATUSES.map((s) => [s.key, s]));

export const RANGES = [
  { key: "today", label: "Today" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "all", label: "All" },
];

export function inRange(ts, range) {
  if (range === "all") return true;
  const now = new Date();
  if (range === "today") {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return ts >= start;
  }
  const days = range === "7d" ? 7 : 30;
  return ts >= now.getTime() - days * 86400000;
}

export function distanceM(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} d ago`;
}
