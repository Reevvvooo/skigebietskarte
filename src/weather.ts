// Schnee und Wetter von Open-Meteo (https://open-meteo.com, CC BY 4.0).
// Zwei gebündelte Abfragen für alle Gebiete: Tal (Höhe aus dem Geländemodell
// bzw. talHoeheM) und Berg (elevation = höchster Punkt). Werte sind Modellwerte.
import type { Resort } from "./types";

const API = "https://api.open-meteo.com/v1/forecast";
const CACHE_KEY = "skikarte-wetter-v6";
const CACHE_TTL_MS = 30 * 60 * 1000;
const TIMEOUT_MS = 15000;

const HOURLY = "snow_depth,snowfall,temperature_2m,wind_speed_10m,precipitation,weather_code";
const DAILY =
  "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max";

interface RawLocation {
  elevation: number;
  utc_offset_seconds: number;
  hourly: {
    time: string[];
    snow_depth: (number | null)[];
    snowfall: (number | null)[];
    temperature_2m: (number | null)[];
    wind_speed_10m: (number | null)[];
    precipitation: (number | null)[];
    weather_code: (number | null)[];
  };
  daily: {
    time: string[];
    weather_code: (number | null)[];
    temperature_2m_max: (number | null)[];
    temperature_2m_min: (number | null)[];
    precipitation_sum: (number | null)[];
    snowfall_sum: (number | null)[];
    wind_speed_10m_max: (number | null)[];
  };
}

export interface PointWeather {
  hoeheM: number;
  /** Zeitpunkt (ms) der verwendeten Modellstunde */
  stundeMs: number;
  schneehoeheCm: number | null;
  neuschnee24Cm: number;
  neuschnee72Cm: number;
  prognose72Cm: number;
  temperaturC: number | null;
  windKmh: number | null;
  code: number | null;
  tage: DayForecast[];
  /** Modellwerte für morgen 12 Uhr (für das Ranking "Morgen") */
  morgen: { schneehoeheCm: number | null; neuschnee72Cm: number };
}

export interface DayForecast {
  datum: string; // YYYY-MM-DD
  code: number | null;
  tMax: number | null;
  tMin: number | null;
  niederschlagMm: number | null;
  schneefallCm: number | null;
  windMaxKmh: number | null;
}

export interface ResortWeather {
  tal: PointWeather;
  berg: PointWeather;
}

export interface WeatherResult {
  abgerufenMs: number;
  byId: Record<string, ResortWeather>;
}

// ---------------------------------------------------------------------------

const sum = (a: (number | null)[]) => a.reduce<number>((s, v) => s + (v ?? 0), 0);

function toPoint(raw: RawLocation, nowMs: number): PointWeather {
  const h = raw.hourly;
  const off = raw.utc_offset_seconds * 1000;
  // Zeitstempel sind Ortszeit ohne Zone -> in UTC-Millisekunden umrechnen
  const times = h.time.map((t) => Date.parse(t + ":00Z") - off);
  let i = times.findIndex((t) => t > nowMs) - 1;
  if (i < 0) i = times.length - 1;

  const todayLocal = new Date(nowMs + off).toISOString().slice(0, 10);
  const d = raw.daily;
  const start = Math.max(0, d.time.indexOf(todayLocal));
  const tage: DayForecast[] = [];
  for (let k = start; k < Math.min(d.time.length, start + 6); k++) {
    tage.push({
      datum: d.time[k],
      code: d.weather_code[k],
      tMax: d.temperature_2m_max[k],
      tMin: d.temperature_2m_min[k],
      niederschlagMm: d.precipitation_sum[k],
      schneefallCm: d.snowfall_sum[k],
      windMaxKmh: d.wind_speed_10m_max[k],
    });
  }

  const depth = h.snow_depth[i];

  // Morgen 12:00 Ortszeit
  const tomorrow = new Date(nowMs + off);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  let j = h.time.indexOf(tomorrow.toISOString().slice(0, 10) + "T12:00");
  if (j < 0) j = Math.min(h.time.length - 1, i + 24);
  const depthMorgen = h.snow_depth[j];

  return {
    morgen: {
      schneehoeheCm: depthMorgen == null ? null : Math.round(depthMorgen * 100),
      neuschnee72Cm: sum(h.snowfall.slice(Math.max(0, j - 71), j + 1)),
    },
    hoeheM: Math.round(raw.elevation),
    stundeMs: times[i],
    schneehoeheCm: depth == null ? null : Math.round(depth * 100),
    neuschnee24Cm: sum(h.snowfall.slice(Math.max(0, i - 23), i + 1)),
    neuschnee72Cm: sum(h.snowfall.slice(Math.max(0, i - 71), i + 1)),
    prognose72Cm: sum(h.snowfall.slice(i + 1, i + 73)),
    temperaturC: h.temperature_2m[i],
    windKmh: h.wind_speed_10m[i],
    code: h.weather_code[i],
    tage,
  };
}

async function fetchBatch(resorts: Resort[], elevations: number[] | null, signal: AbortSignal) {
  const p = new URLSearchParams({
    latitude: resorts.map((r) => r.lat.toFixed(4)).join(","),
    longitude: resorts.map((r) => r.lon.toFixed(4)).join(","),
    hourly: HOURLY,
    daily: DAILY,
    timezone: "Europe/Berlin",
    past_days: "3",
    forecast_days: "6",
  });
  if (elevations) p.set("elevation", elevations.join(","));
  const res = await fetch(`${API}?${p}`, { signal });
  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      if (j?.reason) reason += `: ${j.reason}`;
    } catch {
      /* ignorieren */
    }
    throw new Error(reason);
  }
  const json = await res.json();
  const arr: RawLocation[] = Array.isArray(json) ? json : [json];
  if (arr.length !== resorts.length) throw new Error("Unerwartete Antwort von Open-Meteo");
  return arr;
}

function readCache(): WeatherResult | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as WeatherResult;
    return Date.now() - c.abgerufenMs < CACHE_TTL_MS ? c : null;
  } catch {
    return null;
  }
}

/** Laufende Abfrage (damit parallele Aufrufe nicht doppelt laden) */
let inflight: Promise<WeatherResult> | null = null;
let lastResult: WeatherResult | null = null;

/** Liegt das letzte Ergebnis länger als die Cache-Zeit zurück? */
export function isStale(r: WeatherResult | null): boolean {
  return !r || Date.now() - r.abgerufenMs >= CACHE_TTL_MS;
}

/** Lädt Schnee und Wetter für alle Gebiete. Ergebnis wird 30 Minuten zwischengespeichert. */
export function loadWeather(resorts: Resort[], { force = false } = {}): Promise<WeatherResult> {
  if (inflight) return inflight;
  if (!force) {
    if (!isStale(lastResult)) return Promise.resolve(lastResult!);
    const cached = readCache();
    if (cached) return Promise.resolve((lastResult = cached));
  }

  const promise = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      // Tal: talHoeheM falls bekannt, sonst Geländehöhe am Koordinatenpunkt.
      // Der elevation-Parameter gilt nur für alle Orte einer Abfrage, daher zwei Gruppen.
      const mitTal = resorts.filter((r) => r.talHoeheM != null);
      const ohneTal = resorts.filter((r) => r.talHoeheM == null);
      const [talMit, talOhne, berg] = await Promise.all([
        mitTal.length ? fetchBatch(mitTal, mitTal.map((r) => r.talHoeheM as number), ctrl.signal) : [],
        ohneTal.length ? fetchBatch(ohneTal, null, ctrl.signal) : [],
        fetchBatch(resorts, resorts.map((r) => r.maxHoeheM), ctrl.signal),
      ]);
      const talById = new Map<string, RawLocation>();
      mitTal.forEach((r, k) => talById.set(r.id, talMit[k]));
      ohneTal.forEach((r, k) => talById.set(r.id, talOhne[k]));
      const now = Date.now();
      const byId: Record<string, ResortWeather> = {};
      resorts.forEach((r, k) => {
        byId[r.id] = { tal: toPoint(talById.get(r.id)!, now), berg: toPoint(berg[k], now) };
      });
      const result: WeatherResult = { abgerufenMs: now, byId };
      try {
        sessionStorage.setItem(CACHE_KEY, JSON.stringify(result));
      } catch {
        /* Speicher voll oder gesperrt: nur im Arbeitsspeicher */
      }
      lastResult = result;
      return result;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        throw new Error("Zeitüberschreitung: Open-Meteo hat nicht rechtzeitig geantwortet");
      }
      if (e instanceof TypeError) {
        // fetch() meldet Netzwerk- und CORS-Fehler als TypeError mit Browser-Text
        throw new Error("Keine Verbindung zu Open-Meteo (Netzwerkfehler)");
      }
      throw e instanceof Error ? e : new Error(String(e));
    } finally {
      clearTimeout(timer);
      inflight = null;
    }
  })();

  inflight = promise;
  return promise;
}

// ---------------------------------------------------------------------------
// WMO-Wettercodes -> deutsche Beschreibung und Symbol

const WMO: Record<number, [string, string]> = {
  0: ["Klar", "☀️"],
  1: ["Überwiegend klar", "🌤️"],
  2: ["Teils bewölkt", "⛅"],
  3: ["Bedeckt", "☁️"],
  45: ["Nebel", "🌫️"],
  48: ["Nebel mit Reif", "🌫️"],
  51: ["Leichter Nieselregen", "🌦️"],
  53: ["Nieselregen", "🌦️"],
  55: ["Starker Nieselregen", "🌧️"],
  56: ["Gefrierender Niesel", "🌧️"],
  57: ["Gefrierender Niesel", "🌧️"],
  61: ["Leichter Regen", "🌦️"],
  63: ["Regen", "🌧️"],
  65: ["Starker Regen", "🌧️"],
  66: ["Gefrierender Regen", "🌧️"],
  67: ["Gefrierender Regen", "🌧️"],
  71: ["Leichter Schneefall", "🌨️"],
  73: ["Schneefall", "🌨️"],
  75: ["Starker Schneefall", "❄️"],
  77: ["Schneegriesel", "🌨️"],
  80: ["Regenschauer", "🌦️"],
  81: ["Regenschauer", "🌧️"],
  82: ["Starke Regenschauer", "⛈️"],
  85: ["Schneeschauer", "🌨️"],
  86: ["Starke Schneeschauer", "❄️"],
  95: ["Gewitter", "⛈️"],
  96: ["Gewitter mit Hagel", "⛈️"],
  99: ["Gewitter mit Hagel", "⛈️"],
};

export function wmo(code: number | null): { text: string; icon: string } {
  const e = code == null ? undefined : WMO[code];
  return e ? { text: e[0], icon: e[1] } : { text: "Unbekannt", icon: "❔" };
}
