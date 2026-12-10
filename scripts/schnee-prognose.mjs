// Holt die 16-Tage-Prognose (Niederschlag und Schneefallgrenze) für ein festes
// Raster über Deutschland und die Alpen von Open-Meteo und schreibt sie kompakt
// nach public/schnee/prognose.dat. Die Karte rechnet daraus im Browser den
// Neuschnee je Höhe aus (src/snowForecast.ts).
//
// Daten: Open-Meteo.com, CC BY 4.0 (https://open-meteo.com/en/docs)
//
//   npm run schnee                 # neu abrufen
//   npm run schnee -- --fallback   # bei Fehlern die zuletzt veröffentlichte Datei übernehmen
//   npm run schnee -- --kopieren   # veröffentlichte Datei übernehmen, nur abrufen, wenn
//                                  # es keine gibt oder sie älter als 12 Stunden ist
//
// Dateiformat (gzip): uint32 LE Länge des Kopfs, Kopf als JSON, danach
// Niederschlag [Stunde][Punkt] in 0,1 mm (uint8) und
// Schneefallgrenze [Stunde][Punkt] in 25 m (uint8).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { GRID } from "./schnee-raster.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "schnee", "prognose.dat");
const LIVE_URL = "https://reevvvooo.github.io/skigebietskarte/schnee/prognose.dat";
const UA = "skigebietskarte-schneeprognose/1.0 (+https://github.com/Reevvvooo/skigebietskarte)";
const API = "https://api.open-meteo.com/v1/forecast";
const BATCH = 100;
/** Pause zwischen den Abfragen: Open-Meteo erlaubt 600 Aufrufe pro Minute */
const PAUSE_MS = 15000;
/** Ersatz-Abstand Nullgradgrenze → Schneefallgrenze, falls er sich nicht aus den Daten bestimmen lässt */
const OFFSET_ERSATZ_M = 250;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fallback = process.argv.includes("--fallback");
const kopieren = process.argv.includes("--kopieren");
/** Ab diesem Alter wird mit --kopieren doch neu abgerufen */
const MAX_ALTER_H = 12;

function gridPoints() {
  const pts = [];
  for (let j = 0; j < GRID.ny; j++)
    for (let i = 0; i < GRID.nx; i++)
      pts.push({ lat: +(GRID.south + j * GRID.dLat).toFixed(4), lon: +(GRID.west + i * GRID.dLon).toFixed(4) });
  return pts;
}

async function fetchBatch(pts) {
  const p = new URLSearchParams({
    latitude: pts.map((q) => q.lat).join(","),
    longitude: pts.map((q) => q.lon).join(","),
    hourly: "precipitation,freezing_level_height,snowfall_height",
    forecast_days: "16",
    timeformat: "unixtime",
    timezone: "GMT",
  });
  for (let versuch = 1; ; versuch++) {
    let res;
    try {
      res = await fetch(`${API}?${p}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(120000) });
    } catch (e) {
      // Netzwerkfehler (Verbindung abgebrochen, Zeitüberschreitung): genaue Ursache zeigen und erneut versuchen
      const grund = e.cause ? `${e.message} (${e.cause.code ?? e.cause.name ?? ""} ${e.cause.message ?? ""})` : e.message;
      if (versuch < 4) {
        console.warn(`  ${grund}, neuer Versuch in ${30 * versuch} s …`);
        await sleep(30000 * versuch);
        continue;
      }
      throw new Error(grund);
    }
    if (res.ok) {
      const j = await res.json();
      const arr = Array.isArray(j) ? j : [j];
      if (arr.length !== pts.length) throw new Error("Unerwartete Antwort von Open-Meteo");
      return arr;
    }
    const text = await res.text();
    if ((res.status === 429 || res.status >= 500) && versuch < 4) {
      console.warn(`  HTTP ${res.status}, neuer Versuch in 65 s …`);
      await sleep(65000);
      continue;
    }
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
}

async function abrufen() {
  const pts = gridPoints();
  const n = pts.length;
  console.log(`Raster ${GRID.nx} × ${GRID.ny} = ${n} Punkte, Abruf in ${Math.ceil(n / BATCH)} Teilen`);
  const roh = [];
  for (let k = 0; k < n; k += BATCH) {
    if (k) await sleep(PAUSE_MS);
    process.stdout.write(`  Punkte ${k + 1}–${Math.min(n, k + BATCH)} … `);
    roh.push(...(await fetchBatch(pts.slice(k, k + BATCH))));
    console.log("ok");
  }

  const time = roh[0].hourly.time;
  const hours = time.length;
  const start = time[0];

  // Abstand Nullgradgrenze → Schneefallgrenze aus den Stunden bestimmen, in
  // denen Open-Meteo beide Werte liefert und es nennenswert schneit/regnet
  const diffs = [];
  for (const r of roh) {
    const h = r.hourly;
    for (let t = 0; t < hours; t++) {
      const f = h.freezing_level_height[t];
      const s = h.snowfall_height[t];
      if (f != null && s != null && (h.precipitation[t] ?? 0) >= 0.2) diffs.push(f - s);
    }
  }
  diffs.sort((a, b) => a - b);
  const offset = diffs.length >= 200 ? Math.round(diffs[Math.floor(diffs.length / 2)]) : OFFSET_ERSATZ_M;
  let schneefallStunden = 0;

  const precip = new Uint8Array(hours * n);
  const linie = new Uint8Array(hours * n);
  roh.forEach((r, p) => {
    const h = r.hourly;
    let letzteMitSfh = -1;
    for (let t = 0; t < hours; t++) {
      precip[t * n + p] = Math.min(255, Math.round((h.precipitation[t] ?? 0) * 10));
      const s = h.snowfall_height[t];
      const f = h.freezing_level_height[t];
      let m = s;
      if (m == null) m = f == null ? 0 : f - offset;
      else letzteMitSfh = t;
      linie[t * n + p] = Math.max(0, Math.min(255, Math.round(m / 25)));
    }
    schneefallStunden = Math.max(schneefallStunden, letzteMitSfh + 1);
  });

  const kopf = {
    version: 1,
    start, // Unix-Sekunden, erste Stunde (UTC)
    hours,
    abgerufen: Math.round(Date.now() / 1000),
    grid: GRID,
    precipScale: 0.1,
    linieScale: 25,
    offsetM: offset,
    schneefallgrenzeStunden: schneefallStunden,
    quelle: "Open-Meteo.com (CC BY 4.0)",
  };
  const kopfBytes = Buffer.from(JSON.stringify(kopf));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(kopfBytes.length);
  const gz = zlib.gzipSync(Buffer.concat([len, kopfBytes, precip, linie]), { level: 9 });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, gz);
  console.log(
    `Geschrieben: ${path.relative(ROOT, OUT)} (${(gz.length / 1024).toFixed(0)} KB, ${hours} h ab ${new Date(start * 1000).toISOString()}, ` +
      `Schneefallgrenze direkt für ${schneefallStunden} h, danach Nullgradgrenze − ${offset} m)`,
  );
}

/** Zuletzt veröffentlichte Prognose von der Seite holen und prüfen; liefert ihr Alter in Stunden */
async function holeVeroeffentlichte() {
  const res = await fetch(LIVE_URL, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const gz = Buffer.from(await res.arrayBuffer());
  const roh = zlib.gunzipSync(gz);
  const kopf = JSON.parse(roh.subarray(4, 4 + roh.readUInt32LE(0)).toString());
  if (!kopf.abgerufen || !kopf.hours) throw new Error("Datei ohne gültigen Kopf");
  return { gz, alterH: (Date.now() / 1000 - kopf.abgerufen) / 3600 };
}

function speichere(gz) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, gz);
}

if (kopieren) {
  try {
    const { gz, alterH } = await holeVeroeffentlichte();
    if (alterH <= MAX_ALTER_H) {
      speichere(gz);
      console.log(`Veröffentlichte Prognose übernommen (${alterH.toFixed(1)} h alt), kein neuer Abruf.`);
      process.exit(0);
    }
    console.log(`Veröffentlichte Prognose ist ${alterH.toFixed(1)} h alt, rufe neu ab.`);
  } catch (e) {
    console.log(`Keine veröffentlichte Prognose verfügbar (${e.message}), rufe neu ab.`);
  }
}

try {
  await abrufen();
} catch (e) {
  console.error(`Abruf fehlgeschlagen: ${e.message}`);
  if (!fallback) process.exit(1);
  try {
    const { gz, alterH } = await holeVeroeffentlichte();
    speichere(gz);
    console.warn(`Zuletzt veröffentlichte Prognose übernommen (${alterH.toFixed(1)} h alt).`);
  } catch (e2) {
    // Seite trotzdem bauen: die Karte meldet dann, dass keine Prognose vorliegt
    console.warn(`Auch keine veröffentlichte Prognose verfügbar (${e2.message}).`);
  }
}
