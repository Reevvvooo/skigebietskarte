// HTML für den Bereich "Schnee & Wetter" im Infopanel
import type { PointWeather, ResortWeather } from "./weather";
import { wmo } from "./weather";
import { esc as escapeHtml } from "./util";

const nf1 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
const timeFmt = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  hour: "2-digit",
  minute: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" });

const dash = `<span class="muted">–</span>`;
const cm = (v: number | null) => (v == null ? dash : v === 0 ? "0 cm" : v < 1 ? "&lt; 1 cm" : `${Math.round(v)} cm`);
const temp = (v: number | null) => (v == null ? dash : `${Math.round(v)} °C`);
const wind = (v: number | null) => (v == null ? dash : `${Math.round(v)} km/h`);
const mm = (v: number | null) => (v == null ? dash : `${nf1.format(v)} mm`);
// Kompakte Werte für die Vorhersage-Tabelle: Einheit steht im Kopf
const n0 = (v: number | null) => (v == null ? dash : `${Math.round(v)}`);
const nCm = (v: number | null) => (v == null ? dash : v === 0 ? "0" : v < 1 ? "&lt;1" : `${Math.round(v)}`);
const nMm = (v: number | null) => (v == null ? dash : nf1.format(v));

export type ForecastLevel = "berg" | "tal";

export function loadingHtml(): string {
  return `<div class="wx-loading" role="status"><span class="spinner"></span> Lade Schnee und Wetter …</div>`;
}

export function errorHtml(message: string): string {
  return `
    <div class="wx-error" role="alert">
      <strong>Schnee- und Wetterdaten sind gerade nicht verfügbar.</strong>
      <p>${escapeHtml(message.replace(/[.\s]+$/, ""))}. Die übrigen Angaben zum Gebiet sind davon nicht betroffen.</p>
      <button class="btn btn-small" data-wx-retry>Erneut versuchen</button>
    </div>`;
}

function nowCell(p: PointWeather) {
  const w = wmo(p.code);
  return `<span class="wx-icon" title="${w.text}">${w.icon}</span> ${temp(p.temperaturC)}<br><span class="muted">${w.text}, Wind ${wind(p.windKmh)}</span>`;
}

export function weatherHtml(w: ResortWeather, abgerufenMs: number, level: ForecastLevel): string {
  const { berg, tal } = w;
  const fc = level === "berg" ? berg : tal;

  const rows = fc.tage
    .map((d, k) => {
      const s = wmo(d.code);
      const label = k === 0 ? "Heute" : dayFmt.format(new Date(d.datum + "T00:00:00Z"));
      return `<tr>
        <th scope="row">${label}</th>
        <td><span class="wx-icon" title="${s.text}">${s.icon}</span></td>
        <td>${n0(d.tMax)}<span class="muted"> / ${n0(d.tMin)}</span></td>
        <td>${nMm(d.niederschlagMm)}</td>
        <td>${nCm(d.schneefallCm)}</td>
        <td>${n0(d.windMaxKmh)}</td>
      </tr>`;
    })
    .join("");

  return `
    <table class="wx-table">
      <thead><tr><th></th><th scope="col">Berg <span class="muted">${berg.hoeheM.toLocaleString("de-DE")} m</span></th><th scope="col">Tal <span class="muted">${tal.hoeheM.toLocaleString("de-DE")} m</span></th></tr></thead>
      <tbody>
        <tr><th scope="row">Schneehöhe</th><td class="big">${cm(berg.schneehoeheCm)}</td><td class="big">${cm(tal.schneehoeheCm)}</td></tr>
        <tr><th scope="row">Neuschnee 24 h</th><td>${cm(berg.neuschnee24Cm)}</td><td>${cm(tal.neuschnee24Cm)}</td></tr>
        <tr><th scope="row">Neuschnee 72 h</th><td>${cm(berg.neuschnee72Cm)}</td><td>${cm(tal.neuschnee72Cm)}</td></tr>
        <tr><th scope="row">Prognose 72 h</th><td>${cm(berg.prognose72Cm)}</td><td>${cm(tal.prognose72Cm)}</td></tr>
        <tr><th scope="row">Jetzt</th><td>${nowCell(berg)}</td><td>${nowCell(tal)}</td></tr>
      </tbody>
    </table>
    <p class="wx-hint">Modellwerte für den Gitterpunkt auf der jeweiligen Höhe, keine Messung der Bergbahn.</p>

    <div class="wx-fc-head">
      <h4>Vorhersage</h4>
      <div class="seg" role="group" aria-label="Höhe der Vorhersage">
        <button data-wx-level="berg" aria-pressed="${level === "berg"}">Berg</button>
        <button data-wx-level="tal" aria-pressed="${level === "tal"}">Tal</button>
      </div>
    </div>
    <div class="wx-scroll">
      <table class="wx-fc">
        <thead><tr><th></th><th></th><th scope="col">Max / Min<br>°C</th><th scope="col">Nieder&shy;schlag<br>mm</th><th scope="col">Neu&shy;schnee<br>cm</th><th scope="col">Wind max<br>km/h</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

    <p class="wx-meta">
      Modellstunde ${timeFmt.format(berg.stundeMs)} Uhr · abgerufen ${timeFmt.format(abgerufenMs)} Uhr ·
      Quelle: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0)
      · <button class="linkish" data-wx-retry>Aktualisieren</button>
    </p>`;
}
