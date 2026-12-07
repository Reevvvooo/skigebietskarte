// Lädt Pisten und Lifte rund um jedes Skigebiet aus OpenStreetMap und legt sie
// verkleinert unter public/pisten/<id>.json ab.
//
// Standardquelle ist der tägliche Wintersport-Auszug von OpenSnowMap
// (https://www.opensnowmap.org/download/planet_pistes.osm.gz, ca. 200 MB, alle
// Pisten und Lifte weltweit). Er wird einmal geladen, unter .cache/ abgelegt und
// erst wieder geladen, wenn OpenSnowMap einen neueren Stand anbietet.
// Ausweichweg ist die Overpass API (je Gebiet eine Abfrage).
//
//   node scripts/fetch-pisten.mjs                     fehlende Gebiete laden
//   node scripts/fetch-pisten.mjs --alle              alle neu laden
//   node scripts/fetch-pisten.mjs zermatt             nur bestimmte Gebiete
//   node scripts/fetch-pisten.mjs --overpass …        über die Overpass API statt OpenSnowMap
//   OVERPASS_URL=… node scripts/fetch-pisten.mjs --overpass   anderer Overpass-Server
//   PISTEN_OUT=… node scripts/fetch-pisten.mjs …      in einen anderen Ordner schreiben (zum Vergleichen)
//
// Daten © OpenStreetMap-Mitwirkende, ODbL.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = process.env.PISTEN_OUT ? path.resolve(process.env.PISTEN_OUT) : path.join(ROOT, "public", "pisten");
const CACHE = path.join(ROOT, ".cache");
const OSM_URL = "https://www.opensnowmap.org/download/planet_pistes.osm.gz";
const OSM_STATE_URL = "https://www.opensnowmap.org/download/planet_pistes-state.txt";
// Anderer Overpass-Server per Umgebungsvariable, z. B. OVERPASS_URL=https://z.overpass-api.de/api/interpreter
const ENDPOINT = process.env.OVERPASS_URL || "https://overpass-api.de/api/interpreter";
const UA = "skigebietskarte-datenimport/1.0 (+https://github.com/Reevvvooo/skigebietskarte)";

const { resorts } = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "resorts.json"), "utf8"));
const args = process.argv.slice(2);
const alle = args.includes("--alle");
const overpass = args.includes("--overpass");
const nur = args.filter((a) => !a.startsWith("--"));
const unbekannt = nur.filter((id) => !resorts.some((r) => r.id === id));
if (unbekannt.length) {
  console.error(`Unbekannte Gebiete: ${unbekannt.join(", ")}`);
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });

/** halbe Kantenlänge des Suchbereichs in km, je nach Größe des Gebiets */
const radiusKm = (km) => Math.min(22, Math.max(8, 5 + Math.sqrt(km)));

/** Suchbereich [Süd, West, Nord, Ost] mit 4 Nachkommastellen (wie bei Overpass) */
function bbox(r) {
  const rk = radiusKm(r.pistenKm);
  const dLat = rk / 111.32;
  const dLon = rk / (111.32 * Math.cos((r.lat * Math.PI) / 180));
  return [r.lat - dLat, r.lon - dLon, r.lat + dLat, r.lon + dLon].map((n) => +n.toFixed(4));
}

const LIFTE = new Set([
  "cable_car", "gondola", "mixed_lift", "chair_lift", "drag_lift", "t-bar",
  "j-bar", "platter", "rope_tow", "magic_carpet", "funicular",
]);
const DIFF = { novice: "n", easy: "e", intermediate: "i", advanced: "a", expert: "x", extreme: "x", freeride: "f" };

/** Douglas-Peucker in Metern (ungefähr), um Punkte zu sparen */
function simplify(pts, tolM) {
  if (pts.length < 3) return pts;
  const k = 111320;
  const cos = Math.cos((pts[0][1] * Math.PI) / 180);
  const xy = pts.map(([lon, lat]) => [lon * k * cos, lat * k]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = xy[a];
    const [bx, by] = xy[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-9;
    let best = -1;
    let bestD = tolM * tolM;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / len2));
      const ex = ax + t * dx - xy[i][0];
      const ey = ay + t * dy - xy[i][1];
      const d = ex * ex + ey * ey;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const r5 = (n) => Math.round(n * 1e5) / 1e5;

function convert(elements) {
  const out = [];
  for (const w of elements) {
    const t = w.tags ?? {};
    const g = w.geometry;
    if (!g || g.length < 2) continue;
    let pts = g.map((p) => [r5(p.lon), r5(p.lat)]);
    if (t["piste:type"] === "downhill") {
      const closed = pts.length > 3 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1];
      const area = closed && (t.area === "yes" || t.landuse === "winter_sports");
      pts = simplify(pts, 4);
      if (area && pts.length < 4) continue;
      out.push([w.id, area ? "a" : "p", DIFF[t["piste:difficulty"]] ?? "", t["piste:name"] ?? t["piste:ref"] ?? t.name ?? t.ref ?? "", pts]);
      continue;
    }
    const lift = t.aerialway ?? (t.railway === "funicular" ? "funicular" : undefined);
    if (lift && LIFTE.has(lift)) out.push([w.id, "l", lift, t.name ?? t.ref ?? "", simplify(pts, 4)]);
  }
  return out;
}

// --- Quelle Overpass API --------------------------------------------------------
async function queryOverpass(r) {
  const bb = bbox(r).join(",");
  const q = `[out:json][timeout:120];(way["piste:type"="downhill"](${bb});way["aerialway"](${bb});way["railway"="funicular"](${bb}););out tags geom qt;`;
  for (let versuch = 1; versuch <= 4; versuch++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: q }),
    });
    if (res.ok) {
      const j = await res.json();
      return { stand: j.osm3s?.timestamp_osm_base ?? null, elements: j.elements };
    }
    console.log(`  HTTP ${res.status}, neuer Versuch in ${versuch * 30} s`);
    await new Promise((ok) => setTimeout(ok, versuch * 30_000));
  }
  throw new Error("Overpass antwortet nicht");
}

// --- Quelle OpenSnowMap-Auszug ---------------------------------------------------
/** Auszug laden, wenn er fehlt oder OpenSnowMap einen neueren Stand anbietet */
async function holeAuszug() {
  const datei = path.join(CACHE, "planet_pistes.osm.gz");
  const stateDatei = path.join(CACHE, "planet_pistes-state.txt");
  fs.mkdirSync(CACHE, { recursive: true });
  let stand = null;
  try {
    const res = await fetch(OSM_STATE_URL, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30_000) });
    if (res.ok) stand = (await res.text()).trim();
  } catch {
    /* unten behandelt */
  }
  const alt = fs.existsSync(stateDatei) ? fs.readFileSync(stateDatei, "utf8").trim() : null;
  if (fs.existsSync(datei) && alt && (stand == null || stand === alt)) {
    if (stand == null) console.log(`OpenSnowMap nicht erreichbar, nehme den vorhandenen Auszug (Stand ${alt})`);
    else console.log(`Auszug ist aktuell (Stand ${alt})`);
    return { datei, stand: alt };
  }
  if (stand == null) throw new Error("OpenSnowMap nicht erreichbar und kein Auszug vorhanden (Ausweichweg: --overpass)");
  console.log(`Lade OpenSnowMap-Auszug (Stand ${stand}) …`);
  const res = await fetch(OSM_URL, { headers: { "User-Agent": UA } });
  if (!res.ok || !res.body) throw new Error(`OpenSnowMap meldet HTTP ${res.status}`);
  const tmp = `${datei}.tmp`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  fs.renameSync(tmp, datei);
  fs.writeFileSync(stateDatei, stand + "\n");
  console.log(`  ${Math.round(fs.statSync(datei).size / 1e6)} MB geladen`);
  return { datei, stand };
}

const XML_ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unxml = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : XML_ENT[e],
  );
const attr = (line, name) => {
  const m = line.match(new RegExp(` ${name}="([^"]*)"`));
  return m ? m[1] : null;
};

/** Zeilen der (von osmium geschriebenen) OSM-XML-Datei: ein Element bzw. Unterelement je Zeile */
function zeilen(datei) {
  return readline.createInterface({ input: fs.createReadStream(datei).pipe(zlib.createGunzip()), crlfDelay: Infinity });
}

const relevant = (t) =>
  t["piste:type"] === "downhill" || (t.aerialway != null && t.aerialway !== "") || t.railway === "funicular";

/**
 * Wege für mehrere Gebiete auf einmal heraussuchen. Ein Weg gehört zu einem Gebiet,
 * wenn einer seiner Punkte im Suchbereich liegt (wie bei Overpass). Die Datei ist
 * sortiert: erst alle Punkte, dann Wege. Punkte nahe den Suchbereichen werden im
 * ersten Durchgang gemerkt, fehlende Punkte langer Wege im zweiten nachgeholt.
 */
async function ausAuszug(datei, liste) {
  const boxen = liste.map((r) => ({ id: r.id, b: bbox(r) }));
  const RAND = 0.05; // Grad, damit die meisten Wege beim ersten Durchgang vollständig sind
  const aussen = [
    Math.min(...boxen.map((x) => x.b[0])) - RAND,
    Math.min(...boxen.map((x) => x.b[1])) - RAND,
    Math.max(...boxen.map((x) => x.b[2])) + RAND,
    Math.max(...boxen.map((x) => x.b[3])) + RAND,
  ];
  const nah = (lat, lon) => boxen.some(({ b }) => lat >= b[0] - RAND && lat <= b[2] + RAND && lon >= b[1] - RAND && lon <= b[3] + RAND);
  const punkte = new Map();
  const wege = [];
  const proGebiet = new Map(liste.map((r) => [r.id, []]));

  let way = null;
  for await (const line of zeilen(datei)) {
    const l = line.trimStart();
    if (l.startsWith("<node ")) {
      const lat = +attr(l, "lat");
      const lon = +attr(l, "lon");
      if (lat < aussen[0] || lat > aussen[2] || lon < aussen[1] || lon > aussen[3] || !nah(lat, lon)) continue;
      punkte.set(+attr(l, "id"), [lon, lat]);
    } else if (l.startsWith("<way ")) {
      way = { id: +attr(l, "id"), refs: [], tags: {} };
    } else if (way && l.startsWith("<nd ")) {
      way.refs.push(+attr(l, "ref"));
    } else if (way && l.startsWith("<tag ")) {
      way.tags[unxml(attr(l, "k"))] = unxml(attr(l, "v"));
    } else if (way && l.startsWith("</way>")) {
      const w = way;
      way = null;
      if (!relevant(w.tags)) continue;
      let dabei = false;
      for (const { id, b } of boxen) {
        const drin = w.refs.some((ref) => {
          const p = punkte.get(ref);
          return p && p[1] >= b[0] && p[1] <= b[2] && p[0] >= b[1] && p[0] <= b[3];
        });
        if (drin) {
          proGebiet.get(id).push(w);
          dabei = true;
        }
      }
      if (dabei) wege.push(w);
    } else if (l.startsWith("<relation ")) break;
  }

  const fehlend = new Set(wege.flatMap((w) => w.refs.filter((ref) => !punkte.has(ref))));
  if (fehlend.size) {
    for await (const line of zeilen(datei)) {
      const l = line.trimStart();
      if (l.startsWith("<way ")) break;
      if (!l.startsWith("<node ")) continue;
      const id = +attr(l, "id");
      if (fehlend.has(id)) punkte.set(id, [+attr(l, "lon"), +attr(l, "lat")]);
    }
  }

  // gleiche Form wie die Overpass-Antwort ("out tags geom")
  const elemente = new Map();
  for (const [id, ws] of proGebiet)
    elemente.set(
      id,
      ws.map((w) => ({
        id: w.id,
        tags: w.tags,
        geometry: w.refs.map((ref) => punkte.get(ref)).filter(Boolean).map(([lon, lat]) => ({ lat, lon })),
      })),
    );
  return elemente;
}

// --- Ablauf ----------------------------------------------------------------------
const liste = resorts.filter((r) => (nur.length ? nur.includes(r.id) : alle || !fs.existsSync(path.join(OUT, `${r.id}.json`))));
if (!liste.length) console.log("Alle Gebiete haben schon Pistendaten (neu laden: --alle oder Gebiets-ID angeben).");

function schreibe(r, stand, elements, t0) {
  const file = path.join(OUT, `${r.id}.json`);
  const f = convert(elements);
  fs.writeFileSync(file, JSON.stringify({ stand, f }));
  const kb = Math.round(fs.statSync(file).size / 1024);
  console.log(`${r.id}: ${f.length} Linien, ${kb} KB, ${Math.round((Date.now() - t0) / 1000)} s`);
}

if (liste.length && overpass) {
  for (const r of liste) {
    const t0 = Date.now();
    try {
      const { stand, elements } = await queryOverpass(r);
      schreibe(r, stand, elements, t0);
    } catch (err) {
      console.log(`${r.id}: FEHLER ${err.message}`);
    }
    await new Promise((ok) => setTimeout(ok, 3000));
  }
} else if (liste.length) {
  const t0 = Date.now();
  const { datei, stand } = await holeAuszug();
  console.log(`Durchsuche den Auszug nach ${liste.length} Gebiet(en) …`);
  const elemente = await ausAuszug(datei, liste);
  for (const r of liste) schreibe(r, stand, elemente.get(r.id), t0);
}

// Datum des neuesten Imports für den Hinweis im Ebenen-Menü (nicht beim Vergleich in einem anderen Ordner)
if (process.env.PISTEN_OUT) process.exit(0);
let neuester = "";
for (const f of fs.readdirSync(OUT)) {
  const stand = JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8")).stand ?? "";
  if (stand > neuester) neuester = stand;
}
fs.writeFileSync(path.join(ROOT, "src", "data", "pisten-stand.json"), JSON.stringify({ stand: neuester.slice(0, 10) }) + "\n");
