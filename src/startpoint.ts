// Ausgangsort für Luftlinie, Fahrzeit und Ranking.
// Ortssuche über OpenStreetMap Nominatim (nur auf ausdrückliche Suche, max. 1 Anfrage/s).

export interface Place {
  name: string;
  lat: number;
  lon: number;
}

const KEY = "skikarte-start-v1";
const NOMINATIM = "https://nominatim.openstreetmap.org";

export function loadStart(fallback: Place): Place {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (p && typeof p.lat === "number" && typeof p.lon === "number" && typeof p.name === "string") return p;
  } catch {
    /* ignorieren */
  }
  return fallback;
}

export function saveStart(p: Place) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignorieren */
  }
}

/** Kurzer Ortsname aus einer Nominatim-Antwort */
function shortName(x: { name?: string; display_name: string; address?: Record<string, string> }): string {
  const a = x.address ?? {};
  return x.name || a.village || a.town || a.city || a.municipality || x.display_name.split(",")[0];
}

export async function searchPlaces(query: string): Promise<(Place & { detail: string })[]> {
  const p = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    limit: "6",
    "accept-language": "de",
    countrycodes: "de,at,ch,li,it,fr",
  });
  const res = await fetch(`${NOMINATIM}/search?${p}`, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Ortssuche fehlgeschlagen (HTTP ${res.status})`);
  const arr: any[] = await res.json();
  return arr.map((x) => ({
    name: shortName(x),
    detail: x.display_name,
    lat: +(+x.lat).toFixed(5),
    lon: +(+x.lon).toFixed(5),
  }));
}

export async function reverseName(lat: number, lon: number): Promise<string> {
  try {
    const p = new URLSearchParams({ lat: String(lat), lon: String(lon), format: "jsonv2", zoom: "12", "accept-language": "de" });
    const res = await fetch(`${NOMINATIM}/reverse?${p}`, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const x = await res.json();
      if (x?.display_name) return shortName(x);
    }
  } catch {
    /* Fallback unten */
  }
  return `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
}

export function locateMe(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Standortbestimmung wird vom Browser nicht unterstützt"));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: +pos.coords.latitude.toFixed(5), lon: +pos.coords.longitude.toFixed(5) }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? "Zugriff auf den Standort wurde nicht erlaubt"
              : "Standort konnte nicht bestimmt werden",
          ),
        ),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  });
}
