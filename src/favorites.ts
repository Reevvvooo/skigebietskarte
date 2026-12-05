// Favoriten (Skigebiete und Startorte), nur lokal im Browser gespeichert.
import type { Place } from "./startpoint";

const RESORT_KEY = "skikarte-fav-gebiete-v1";
const PLACE_KEY = "skikarte-fav-orte-v1";
const MAX_PLACES = 12;

function read<T>(key: string, ok: (v: unknown) => v is T, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    if (ok(v)) return v;
  } catch {
    /* ignorieren */
  }
  return fallback;
}
function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* z. B. privater Modus: dann nur für diese Sitzung */
  }
}

// --- Skigebiete ---------------------------------------------------------------
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const resortIds = new Set(read(RESORT_KEY, isStrArr, []));

export const favResorts = {
  has: (id: string) => resortIds.has(id),
  get size() {
    return resortIds.size;
  },
  /** Umschalten, gibt den neuen Zustand zurück */
  toggle(id: string): boolean {
    const on = !resortIds.has(id);
    on ? resortIds.add(id) : resortIds.delete(id);
    write(RESORT_KEY, [...resortIds]);
    return on;
  },
};

// --- Startorte ----------------------------------------------------------------
const isPlace = (p: any): p is Place =>
  p && typeof p.name === "string" && typeof p.lat === "number" && typeof p.lon === "number";
const isPlaceArr = (v: unknown): v is Place[] => Array.isArray(v) && v.every(isPlace);
let places = read(PLACE_KEY, isPlaceArr, []);

/** Gleicher Ort, wenn die Koordinaten auf etwa 10 m übereinstimmen */
export const samePlace = (a: Place, b: Place) =>
  Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4;

export const favPlaces = {
  list: (): readonly Place[] => places,
  has: (p: Place) => places.some((x) => samePlace(x, p)),
  toggle(p: Place): boolean {
    const on = !favPlaces.has(p);
    places = on ? [...places, { name: p.name, lat: p.lat, lon: p.lon }].slice(-MAX_PLACES) : places.filter((x) => !samePlace(x, p));
    write(PLACE_KEY, places);
    return on;
  },
};
