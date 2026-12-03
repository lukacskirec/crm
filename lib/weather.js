// Weather from Open-Meteo (free, no API key). Cached on the device for 30 minutes.
const CACHE_KEY = "weather_cache_v1";
const MAX_AGE = 30 * 60 * 1000;

function readCache(key) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (c && c.key === key && Date.now() - c.at < MAX_AGE) return c.data;
  } catch {}
  return null;
}
function writeCache(key, data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ key, at: Date.now(), data }));
  } catch {}
}

async function geocode(city) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`);
  const j = await r.json();
  const hit = j.results && j.results[0];
  if (!hit) throw new Error(`Couldn't find "${city}". Check the city in Settings.`);
  return { lat: hit.latitude, lon: hit.longitude, place: [hit.name, hit.admin1].filter(Boolean).join(", ") };
}

async function forecast(lat, lon) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    "&current=temperature_2m,weather_code,is_day" +
    "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
    "&timezone=auto&forecast_days=1";
  const r = await fetch(url);
  if (!r.ok) throw new Error("Weather is unavailable right now");
  const j = await r.json();
  return {
    temp: Math.round(j.current.temperature_2m),
    code: j.current.weather_code,
    isDay: j.current.is_day === 1,
    high: Math.round(j.daily.temperature_2m_max[0]),
    low: Math.round(j.daily.temperature_2m_min[0]),
    rain: j.daily.precipitation_probability_max[0] ?? 0,
  };
}

export async function weatherForCity(city) {
  const key = `city:${city.toLowerCase()}`;
  const cached = readCache(key);
  if (cached) return cached;
  const g = await geocode(city);
  const data = { ...(await forecast(g.lat, g.lon)), place: g.place };
  writeCache(key, data);
  return data;
}

export async function weatherForCoords(lat, lon) {
  const key = `geo:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = readCache(key);
  if (cached) return cached;
  const data = { ...(await forecast(lat, lon)), place: "" };
  writeCache(key, data);
  return data;
}

// WMO weather codes → words + which icon to show
export function describe(code) {
  if (code === 0) return { label: "Clear", icon: "sun" };
  if (code <= 2) return { label: "Partly cloudy", icon: "partly" };
  if (code === 3) return { label: "Cloudy", icon: "cloud" };
  if (code === 45 || code === 48) return { label: "Fog", icon: "fog" };
  if (code >= 51 && code <= 57) return { label: "Drizzle", icon: "drizzle" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: "Rain", icon: "rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: "Snow", icon: "snow" };
  if (code >= 95) return { label: "Thunderstorms", icon: "storm" };
  return { label: "—", icon: "cloud" };
}
