// Fahrzeiten und Routen mit dem Auto über den öffentlichen OSRM-Server
// (https://project-osrm.org, Daten © OpenStreetMap-Mitwirkende).
// Der Demo-Server ist für geringe Last gedacht: eine Tabellen-Abfrage je Startort,
// eine Routen-Abfrage je geöffnetem Gebiet, beides zwischengespeichert.

const OSRM = "https://router.project-osrm.org";
const TIMEOUT_MS = 15000;

export interface LonLat {
  lon: number;
  lat: number;
}

export interface Drive {
  durationS: number;
  distanceM: number;
}

export interface Route extends Drive {
  coordinates: [number, number][];
}

const fmt = (p: LonLat) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;

const tableCache = new Map<string, Promise<(Drive | null)[]>>();
const routeCache = new Map<string, Promise<Route>>();

async function getJson(url: string) {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError"))
      throw new Error("Routing-Dienst antwortet nicht");
    throw new Error("Keine Verbindung zum Routing-Dienst");
  }
  if (res.status === 429) throw new Error("Routing-Dienst ist gerade überlastet");
  if (!res.ok) throw new Error(`Routing-Dienst meldet HTTP ${res.status}`);
  const j = await res.json();
  if (j.code !== "Ok") throw new Error(`Routing fehlgeschlagen (${j.code})`);
  return j;
}

/** Fahrzeit und -strecke vom Start zu allen Zielen in einer Abfrage */
export function driveTable(start: LonLat, dests: LonLat[]): Promise<(Drive | null)[]> {
  const coords = [start, ...dests].map(fmt).join(";");
  let p = tableCache.get(coords);
  if (!p) {
    p = getJson(`${OSRM}/table/v1/driving/${coords}?sources=0&annotations=duration,distance`).then((j) =>
      dests.map((_, k) => {
        const d = j.durations?.[0]?.[k + 1];
        const m = j.distances?.[0]?.[k + 1];
        return d == null || m == null ? null : { durationS: d, distanceM: m };
      }),
    );
    p.catch(() => tableCache.delete(coords));
    tableCache.set(coords, p);
  }
  return p;
}

/** Route mit Geometrie für die Kartenanzeige */
export function driveRoute(start: LonLat, dest: LonLat): Promise<Route> {
  const key = `${fmt(start)};${fmt(dest)}`;
  let p = routeCache.get(key);
  if (!p) {
    p = getJson(`${OSRM}/route/v1/driving/${key}?overview=full&geometries=geojson`).then((j) => {
      const r = j.routes[0];
      return { durationS: r.duration, distanceM: r.distance, coordinates: r.geometry.coordinates };
    });
    p.catch(() => routeCache.delete(key));
    routeCache.set(key, p);
  }
  return p;
}

export function fmtDuration(s: number): string {
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h}:${String(min % 60).padStart(2, "0")} h`;
}
