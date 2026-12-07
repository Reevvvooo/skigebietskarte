// Schätzt aus den importierten OSM-Pisten (public/pisten/*.json), wie viel
// Prozent der Pisten grün, blau, rot und schwarz sind.
// Jede Piste zählt nur für das nächstgelegene Skigebiet, damit Nachbargebiete
// (deren Pisten im Suchradius mit importiert wurden) nicht doppelt zählen.
//
// Aufruf: node scripts/pisten-anteile.mjs  ->  src/data/pisten-anteile-osm.json
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const resorts = JSON.parse(readFileSync("src/data/resorts.json", "utf8")).resorts;
const FARBE = { n: "gruen", e: "blau", i: "rot", a: "schwarz", x: "schwarz" };

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
function dist(a, b) {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const len = (pts) => pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0);

// alle Pisten einmal sammeln (Dateien überlappen sich)
const pisten = new Map();
const mitDatei = new Set();
for (const r of resorts) {
  const f = `public/pisten/${r.id}.json`;
  if (!existsSync(f)) continue;
  mitDatei.add(r.id);
  for (const [id, art, diff, , pts] of JSON.parse(readFileSync(f, "utf8")).f) {
    if (art === "p" && FARBE[diff]) pisten.set(id, { farbe: FARBE[diff], pts });
  }
}

const summe = Object.fromEntries(resorts.map((r) => [r.id, { gruen: 0, blau: 0, rot: 0, schwarz: 0 }]));
for (const { farbe, pts } of pisten.values()) {
  const mitte = pts[Math.floor(pts.length / 2)];
  let best = null;
  let bestD = Infinity;
  for (const r of resorts) {
    const d = dist(mitte, [r.lon, r.lat]);
    if (d < bestD) [best, bestD] = [r, d];
  }
  // weit entfernte Pisten (anderes, nicht erfasstes Gebiet) ignorieren
  if (bestD > Math.min(22, Math.max(8, 5 + Math.sqrt(best.pistenKm)))) continue;
  summe[best.id][farbe] += len(pts);
}

const out = {};
for (const r of resorts) {
  // Ohne eigene Datei sind nur Pisten aus Nachbardateien bekannt: keine Schätzung.
  // Zugeordnet wird trotzdem, damit Nachbargebiete diese Pisten nicht mitzählen.
  if (!mitDatei.has(r.id)) continue;
  const s = summe[r.id];
  const total = s.gruen + s.blau + s.rot + s.schwarz;
  if (total < 3) continue; // zu wenig Daten für eine sinnvolle Aussage
  out[r.id] = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round((v / total) * 100)]));
  out[r.id].km = Math.round(total);
}
writeFileSync("src/data/pisten-anteile-osm.json", JSON.stringify(out, null, 1) + "\n");
console.log(`${Object.keys(out).length} von ${resorts.length} Gebieten`);
for (const r of resorts.slice(0, 200)) {
  const o = out[r.id];
  console.log(r.id.padEnd(22), String(r.pistenKm).padStart(5), o ? `${String(o.km).padStart(5)} km  g${o.gruen} b${o.blau} r${o.rot} s${o.schwarz}` : "-");
}
