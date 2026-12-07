// Selbst gezeichnete Pisten und Lifte aus OpenStreetMap.
// Die Daten werden vorab mit scripts/fetch-pisten.mjs je Skigebiet geladen
// (Pisten-Auszug von OpenSnowMap, ersatzweise Overpass API) und als
// public/pisten/<id>.json mit der Seite ausgeliefert. So hängt die Karte
// zur Laufzeit von keinem dieser Server ab.
import rawData from "./data/resorts.json";
import type { ResortData } from "./types";

const resorts = (rawData as unknown as ResortData).resorts;

/** Gebiete im Umkreis der Kartenmitte werden geladen */
const RADIUS_KM = 30;

type Feature = GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Polygon, Record<string, unknown>>;
/** [OSM-ID, Art (p/a/l), Schwierigkeit bzw. Lifttyp, Name, Punkte] */
type Row = [number, "p" | "a" | "l", string, string, [number, number][]];

const DIFF: Record<string, string> = {
  n: "novice",
  e: "easy",
  i: "intermediate",
  a: "advanced",
  x: "expert",
  f: "freeride",
};

const cache = new Map<string, Promise<Feature[]>>();

function toFeatures(rows: Row[]): Feature[] {
  return rows.map(([id, art, typ, name, pts]) =>
    art === "l"
      ? { type: "Feature", id, properties: { kind: "lift", lift: typ, name }, geometry: { type: "LineString", coordinates: pts } }
      : art === "a"
        ? { type: "Feature", id, properties: { kind: "piste-area", diff: DIFF[typ] ?? "unknown", name }, geometry: { type: "Polygon", coordinates: [pts] } }
        : { type: "Feature", id, properties: { kind: "piste", diff: DIFF[typ] ?? "unknown", name }, geometry: { type: "LineString", coordinates: pts } },
  );
}

function loadResort(id: string): Promise<Feature[]> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}pisten/${id}.json`)
      .then((r) => {
        // Fehlende Datei: GitHub Pages liefert 404, der Vite-Dev-Server dagegen
        // index.html mit Status 200. Beides heißt "für dieses Gebiet nichts hinterlegt".
        const json = (r.headers.get("content-type") ?? "").includes("json");
        if (r.status === 404 || (r.ok && !json)) return { f: [] as Row[] };
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<{ f: Row[] }>;
      })
      .then((j) => toFeatures(j.f));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

function nearby(lon: number, lat: number): string[] {
  const k = Math.cos((lat * Math.PI) / 180);
  return resorts
    .map((r) => ({ id: r.id, d: Math.hypot((r.lon - lon) * k, r.lat - lat) * 111.32 }))
    .filter((x) => x.d <= RADIUS_KM)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.id);
}

export type PisteStatus = "idle" | "zoom" | "loading" | "ok" | "none" | "error";

/**
 * Lädt die Pisten der Gebiete rund um die Kartenmitte. `onData` bekommt alle
 * Linien (doppelte OSM-Wege aus überlappenden Gebieten nur einmal) und einen
 * Schlüssel der geladenen Gebiete, damit unveränderte Daten nicht neu gesetzt werden.
 * Rückgabe: Abbruch-Funktion.
 */
export function loadAround(
  lon: number,
  lat: number,
  onData: (features: Feature[], key: string) => void,
  onStatus: (s: PisteStatus) => void,
): () => void {
  let cancelled = false;
  const ids = nearby(lon, lat);
  if (!ids.length) {
    onStatus("none");
    return () => {};
  }
  onStatus("loading");
  Promise.allSettled(ids.map(loadResort)).then((results) => {
    if (cancelled) return;
    const seen = new Set<string | number>();
    const all: Feature[] = [];
    const geladen: string[] = [];
    let failed = false;
    results.forEach((r, k) => {
      if (r.status === "rejected") {
        failed = true;
        return;
      }
      geladen.push(ids[k]);
      for (const f of r.value) {
        if (seen.has(f.id!)) continue;
        seen.add(f.id!);
        all.push(f);
      }
    });
    onData(all, geladen.sort().join(","));
    onStatus(failed && !all.length ? "error" : all.length ? "ok" : "none");
  });
  return () => {
    cancelled = true;
  };
}
