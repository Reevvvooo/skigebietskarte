// Anteile grüner, blauer, roter und schwarzer Pisten je Skigebiet.
// Offizielle Angaben der Gebiete haben Vorrang, sonst eine Schätzung aus den
// importierten OpenStreetMap-Pisten (scripts/pisten-anteile.mjs).
import offiziell from "./data/pisten-anteile.json";
import osm from "./data/pisten-anteile-osm.json";
import { esc } from "./util";

const FARBEN = [
  { key: "gruen", label: "Grün", color: "#2ea44f" },
  { key: "blau", label: "Blau", color: "#1f6fe0" },
  { key: "rot", label: "Rot", color: "#e0302b" },
  { key: "schwarz", label: "Schwarz", color: "#111111" },
] as const;
type Key = (typeof FARBEN)[number]["key"];
type Werte = Record<Key, number>;
interface Offiziell extends Werte {
  einheit: "km" | "anzahl" | null;
  quelle: string;
}

/** Prozente, die zusammen genau 100 ergeben (größter Rest bekommt aufgerundet) */
function prozente(w: Werte): Werte {
  const total = FARBEN.reduce((s, f) => s + w[f.key], 0);
  const roh = FARBEN.map((f) => ({ key: f.key, v: (w[f.key] / total) * 100 }));
  const out = Object.fromEntries(roh.map((r) => [r.key, Math.floor(r.v)])) as Werte;
  let rest = 100 - roh.reduce((s, r) => s + Math.floor(r.v), 0);
  for (const r of [...roh].sort((a, b) => (b.v % 1) - (a.v % 1))) {
    if (rest-- <= 0) break;
    out[r.key]++;
  }
  return out;
}

export function anteileHtml(id: string): string {
  const off = (offiziell as unknown as Record<string, Offiziell>)[id];
  const est = (osm as Record<string, Werte>)[id];
  const w = off ?? est;
  if (!w) return "";
  const p = prozente(w);
  const shown = FARBEN.filter((f) => p[f.key] > 0);
  const bar = shown
    .map((f) => `<span style="width:${p[f.key]}%;background:${f.color}" title="${f.label} ${p[f.key]} %"></span>`)
    .join("");
  const legend = shown
    .map((f) => `<li><span class="swatch" style="background:${f.color}"></span>${f.label} ${p[f.key]} %</li>`)
    .join("");
  let quelle: string;
  if (off) {
    const nach = off.einheit === "km" ? "nach Pistenkilometern" : off.einheit === "anzahl" ? "nach Anzahl der Pisten" : "";
    const host = new URL(off.quelle).hostname.replace(/^www\./, "");
    quelle = `Offizielle Angabe${nach ? ` ${nach}` : ""}, <a href="${esc(off.quelle)}" target="_blank" rel="noopener">${esc(host)}</a>`;
  } else {
    quelle = "Ungefähre Schätzung aus OpenStreetMap-Daten, keine offizielle Angabe gefunden";
  }
  return `<div class="anteile">
      <div class="anteile-bar" role="img" aria-label="${shown.map((f) => `${f.label} ${p[f.key]} Prozent`).join(", ")}">${bar}</div>
      <ul class="anteile-legend">${legend}</ul>
      <p class="sub-info">${quelle}</p>
    </div>`;
}
