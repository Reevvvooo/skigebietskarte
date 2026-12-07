// Lädt Pisten und Lifte rund um jedes Skigebiet einmalig aus OpenStreetMap
// (Overpass API) und legt sie verkleinert unter public/pisten/<id>.json ab.
//
//   node scripts/fetch-pisten.mjs            fehlende Gebiete laden
//   node scripts/fetch-pisten.mjs --alle     alle neu laden
//   node scripts/fetch-pisten.mjs zermatt    nur bestimmte Gebiete
//   OVERPASS_URL=… node scripts/fetch-pisten.mjs   anderer Overpass-Server
//
// Daten © OpenStreetMap-Mitwirkende, ODbL. Abfragen laufen nacheinander mit
// Pause, damit der öffentliche Server nicht belastet wird.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public", "pisten");
// Anderer Overpass-Server per Umgebungsvariable, falls der Hauptserver nicht erreichbar ist,
// z. B. OVERPASS_URL=https://overpass.kumi.systems/api/interpreter
const ENDPOINT = process.env.OVERPASS_URL || "https://overpass-api.de/api/interpreter";
const UA = "skigebietskarte-datenimport/1.0 (+https://github.com/Reevvvooo/skigebietskarte)";

const { resorts } = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "resorts.json"), "utf8"));
const args = process.argv.slice(2);
const alle = args.includes("--alle");
const nur = args.filter((a) => !a.startsWith("--"));

fs.mkdirSync(OUT, { recursive: true });

/** halbe Kantenlänge des Suchbereichs in km, je nach Größe des Gebiets */
const radiusKm = (km) => Math.min(22, Math.max(8, 5 + Math.sqrt(km)));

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

async function query(r) {
  const rk = radiusKm(r.pistenKm);
  const dLat = rk / 111.32;
  const dLon = rk / (111.32 * Math.cos((r.lat * Math.PI) / 180));
  const bb = [r.lat - dLat, r.lon - dLon, r.lat + dLat, r.lon + dLon].map((n) => n.toFixed(4)).join(",");
  const q = `[out:json][timeout:120];(way["piste:type"="downhill"](${bb});way["aerialway"](${bb});way["railway"="funicular"](${bb}););out tags geom qt;`;
  for (let versuch = 1; versuch <= 4; versuch++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: q }),
    });
    if (res.ok) return res.json();
    console.log(`  HTTP ${res.status}, neuer Versuch in ${versuch * 30} s`);
    await new Promise((ok) => setTimeout(ok, versuch * 30_000));
  }
  throw new Error("Overpass antwortet nicht");
}

const liste = resorts.filter((r) => (nur.length ? nur.includes(r.id) : true));
let i = 0;
for (const r of liste) {
  i++;
  const file = path.join(OUT, `${r.id}.json`);
  if (!alle && !nur.length && fs.existsSync(file)) continue;
  const t0 = Date.now();
  try {
    const j = await query(r);
    const f = convert(j.elements);
    const data = { stand: j.osm3s?.timestamp_osm_base ?? null, f };
    fs.writeFileSync(file, JSON.stringify(data));
    const kb = Math.round(fs.statSync(file).size / 1024);
    console.log(`${i}/${liste.length} ${r.id}: ${f.length} Linien, ${kb} KB, ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (err) {
    console.log(`${i}/${liste.length} ${r.id}: FEHLER ${err.message}`);
  }
  await new Promise((ok) => setTimeout(ok, 3000));
}

// Datum des neuesten Imports für den Hinweis im Ebenen-Menü
let neuester = "";
for (const f of fs.readdirSync(OUT)) {
  const stand = JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8")).stand ?? "";
  if (stand > neuester) neuester = stand;
}
fs.writeFileSync(path.join(ROOT, "src", "data", "pisten-stand.json"), JSON.stringify({ stand: neuester.slice(0, 10) }) + "\n");
