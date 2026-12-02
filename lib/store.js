// Pin storage. For now pins live in this browser (localStorage).
// Later this file gets swapped to Supabase so the whole team shares pins.
const KEY = "d2d_pins_v1";

export function loadPins() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function savePins(pins) {
  try {
    localStorage.setItem(KEY, JSON.stringify(pins));
  } catch {}
}

export function newId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// A few sample pins around a point so the map isn't empty on first open.
export function samplePins([lng, lat]) {
  const now = Date.now();
  const offsets = [
    [0.0004, 0.0002, "sold", "Mike R.", 0],
    [-0.0003, 0.0003, "not_interested", "", 1],
    [0.0006, -0.0002, "come_back", "Sarah L.", 2],
    [-0.0005, -0.0004, "not_home", "", 0],
    [0.0002, -0.0006, "client", "The Patels", 5],
    [-0.0008, 0.0001, "dnk", "", 10],
    [0.0009, 0.0005, "not_home", "", 3],
  ];
  return offsets.map(([dx, dy, status, name, daysAgo]) => {
    const t = now - daysAgo * 86400000;
    return {
      id: newId(),
      lng: lng + dx,
      lat: lat + dy,
      address: "Sample house",
      status,
      name,
      phone: "",
      notes: "Sample pin, delete anytime",
      callbackAt: status === "come_back" ? new Date(now + 86400000).toISOString().slice(0, 16) : "",
      createdAt: t,
      updatedAt: t,
      history: [{ status, at: t }],
      sample: true,
    };
  });
}
