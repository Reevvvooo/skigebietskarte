import "./style.css";
import "./design.css";
import rawData from "./data/resorts.json";
import type { Resort, ResortData } from "./types";
import { createMap, IS_MOBILE, type BaseMode, type PisteMode } from "./map";
import { ViewControls } from "./viewControls";
import { createSheet } from "./sheet";
import { HOEHEN_TIERS, PISTEN_TIERS, distanceKm, fmtInt, tierFor } from "./categories";
import { isStale, loadWeather, wmo, type WeatherResult } from "./weather";
import { errorHtml, loadingHtml, weatherHtml, type ForecastLevel } from "./weatherView";
import { driveRoute, driveTable, fmtDuration, type Drive } from "./routing";
import { MAX, scoreResort, type RankDay, type Score } from "./ranking";
import { LAND_NAME, flagHtml } from "./flags";
import { loadStart, locateMe, reverseName, saveStart, searchPlaces, type Place } from "./startpoint";
import { esc } from "./util";
import { anteileHtml } from "./pistenAnteile";
import { favPlaces, favResorts, samePlace } from "./favorites";
import { initUpdates } from "./update";
import { createSnowMode } from "./snowMode";

const data = rawData as unknown as ResortData;
const DEFAULT_START: Place = { name: data.start.name, lat: data.start.lat, lon: data.start.lon };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const isMobile = () => window.matchMedia("(max-width: 760px)").matches;
const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// --- Einstellungen (bleiben im Browser gespeichert) -----------------------
type SortKey = "nah" | "name" | "pisten" | "hoehe" | "schnee" | "ranking" | "fav";
interface Ui {
  sort: SortKey;
  labels: boolean;
  sidebar: boolean; // nur Desktop
  day: RankDay;
  tab: "list" | "ranking";
  /** ausgeblendete Filterstufen und "nur Favoriten" */
  hoehenAus: string[];
  landAus: string[];
  favOnly: boolean;
  /** Mindestlänge der Pisten in km (0 = alle) */
  minKm: number;
  /** Höchste Fahrzeit (Minuten) und größter Radius (km) ab Startort, 0 = unbegrenzt */
  maxFahrtMin: number;
  radiusKm: number;
  /** Kartenansicht: 3D-Gelände oder flach, und welche Pisten-Ebene */
  view3d: boolean;
  pisten: PisteMode;
  /** Hintergrund: Satellitenbild, Straßenkarte oder Topokarte */
  basis: BaseMode;
  /** Version der Karten-Standardwerte; bei Änderung einmalig zurücksetzen */
  kartenStd?: number;
}
const UI_KEY = "skikarte-ui-v1";
const ui: Ui = {
  sort: "nah",
  labels: true,
  sidebar: true,
  day: 0,
  tab: "list",
  hoehenAus: [],
  landAus: [],
  favOnly: false,
  minKm: 0,
  maxFahrtMin: 0,
  radiusKm: 0,
  view3d: true,
  pisten: "eigen",
  basis: "karte",
  ...(() => {
    try {
      return JSON.parse(localStorage.getItem(UI_KEY) ?? "{}");
    } catch {
      return {};
    }
  })(),
};
// Neuer Standard (Karte + gezeichnete Pisten + 3D): ältere gespeicherte
// Kartenansichten einmalig darauf zurücksetzen, danach gilt wieder die eigene Wahl
const KARTEN_STD = 2;
if (ui.kartenStd !== KARTEN_STD) {
  ui.basis = "karte";
  ui.pisten = "eigen";
  ui.view3d = true;
  ui.kartenStd = KARTEN_STD;
}
// alte oder kaputte gespeicherte Werte abfangen
if (!["aus", "opensnowmap", "eigen"].includes(ui.pisten)) ui.pisten = "eigen";
if (!["satellit", "karte", "topo"].includes(ui.basis)) ui.basis = "karte";
ui.view3d = ui.view3d !== false;
if (ui.day !== 0 && ui.day !== 1) ui.day = 0;
delete (ui as { mode?: unknown }).mode; // früherer Modus Tagesausflug/Urlaub

const saveUi = () => {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {
    /* ignorieren */
  }
};

// --- Zustand ---------------------------------------------------------------
interface Entry {
  resort: Resort;
  distKm: number;
  drive: Drive | null;
  hoehenTier: string;
  color: string;
  listEl: HTMLLIElement;
  metaEl: HTMLElement;
}

type WxState =
  | { status: "loading" }
  | { status: "ok"; data: WeatherResult }
  | { status: "error"; message: string };
type DriveState = { status: "loading" } | { status: "ok" } | { status: "error"; message: string };

let start = loadStart(DEFAULT_START);
let wx: WxState = { status: "loading" };
let drives: DriveState = { status: "loading" };
let fcLevel: ForecastLevel = "berg";
let selectedId: string | null = null;
let search = "";
const activeHoehen = new Set(HOEHEN_TIERS.map((t) => t.id).filter((id) => !ui.hoehenAus.includes(id)));
const LAENDER: { id: Resort["land"]; label: string }[] = [
  { id: "DE", label: "DE" },
  { id: "AT", label: "AT" },
  { id: "CH", label: "CH" },
  { id: "LI", label: "LI" },
  { id: "FR", label: "FR" },
  { id: "IT", label: "IT" },
];
const activeLand = new Set<string>(LAENDER.map((l) => l.id).filter((id) => !ui.landAus.includes(id)));

const map = createMap($("map"), start, { view3d: ui.view3d, pisten: ui.pisten, base: ui.basis });
const viewControls = new ViewControls({
  view3d: ui.view3d,
  pisten: ui.pisten,
  basis: ui.basis,
  onBasis: (b) => {
    ui.basis = b;
    saveUi();
    map.setBase(b);
  },
  onView3d: (v) => {
    ui.view3d = v;
    saveUi();
    map.setView3d(v);
  },
  onPisten: (m) => {
    ui.pisten = m;
    saveUi();
    map.setPisteMode(m);
  },
});
map.addControl(viewControls, "top-right");
// Höhe von Maßstab und Quellenangaben unten rechts, damit das Infofenster darüber enden kann
{
  const ctrl = $("map").querySelector<HTMLElement>(".maplibregl-ctrl-bottom-right");
  if (ctrl && "ResizeObserver" in window)
    new ResizeObserver(() => document.body.style.setProperty("--ctrl-unten", `${ctrl.offsetHeight}px`)).observe(ctrl);
}
map.onPisteStatus((s) => viewControls.setStatus(s));
const entries: Entry[] = [];
const byId = (id: string) => entries.find((e) => e.resort.id === id);
const routingPoint = (r: Resort) => r.anfahrt ?? { lat: r.lat, lon: r.lon };

map.onResortClick((id) => select(id));

// --- Schneeprognose-Modus ------------------------------------------------------
/** Neuschnee am Berg je Gebiet, solange der Modus an ist */
let snowBadges: Map<string, number> | null = null;
/** Höhe der Schneeleiste unten (verdeckt Karte) */
let snowBarH = 0;
const snowMode = createSnowMode({
  map,
  resorts: data.resorts,
  getStart: () => start,
  onBadges: (cm) => {
    snowBadges = cm;
    renderMapData();
  },
  onHeight: (px) => {
    snowBarH = px;
    document.body.style.setProperty("--snow-h", `${px}px`);
    if (!(isMobile() && !panel.hidden)) map.setInsets({ bottom: px }, true);
  },
});
map.addControl(snowMode.control, "top-right");
map.addMobileCompass();

// --- Gebiete anlegen -------------------------------------------------------
const list = $("resort-list");
for (const r of data.resorts) {
  const farbe = tierFor(PISTEN_TIERS, r.pistenKm).color;

  const listEl = document.createElement("li");
  listEl.className = "resort-row";
  listEl.innerHTML = `
    <button class="resort-item">
      <span class="swatch" style="background:${farbe}"></span>
      <span class="ri-name">${flagHtml(r.land)}${esc(r.name)}</span>
      <span class="ri-meta"></span>
    </button>
    ${favBtnHtml(r.id, r.name)}`;
  listEl.querySelector(".resort-item")!.addEventListener("click", () => {
    select(r.id);
    closeSidebarOnMobile();
  });
  list.appendChild(listEl);

  entries.push({
    resort: r,
    distKm: 0,
    drive: null,
    hoehenTier: tierFor(HOEHEN_TIERS, r.maxHoeheM).id,
    color: farbe,
    listEl,
    metaEl: listEl.querySelector(".ri-meta")!,
  });
}

// --- Filter: Höhe und Land -------------------------------------------------
for (const t of HOEHEN_TIERS) {
  const n = entries.filter((e) => e.hoehenTier === t.id).length;
  const label = document.createElement("label");
  label.innerHTML = `<input type="checkbox" data-hoehe="${t.id}"> ${esc(t.label)} <span class="muted">(${n})</span>`;
  label.querySelector("input")!.addEventListener("change", (ev) => {
    (ev.target as HTMLInputElement).checked ? activeHoehen.add(t.id) : activeHoehen.delete(t.id);
    filterChanged();
  });
  $("hoehen-filter").appendChild(label);
}
for (const l of LAENDER) {
  const n = entries.filter((e) => e.resort.land === l.id).length;
  const label = document.createElement("label");
  label.className = "chip";
  label.title = LAND_NAME[l.id];
  label.innerHTML = `<input type="checkbox" data-land="${l.id}"> ${flagHtml(l.id)}${l.label} <span class="muted">(${n})</span>`;
  label.querySelector("input")!.addEventListener("change", (ev) => {
    (ev.target as HTMLInputElement).checked ? activeLand.add(l.id) : activeLand.delete(l.id);
    filterChanged();
  });
  $("land-filter").appendChild(label);
}
$("legende").innerHTML = PISTEN_TIERS.map((t) => {
  const n = entries.filter((e) => tierFor(PISTEN_TIERS, e.resort.pistenKm).id === t.id).length;
  return `<li><span class="swatch" style="background:${t.color}"></span>${esc(t.label)} <span class="muted">(${n})</span></li>`;
}).join("");

// Pistenlänge: Schieberegler in groben Stufen (unten fein, oben grob)
const KM_STUFEN = [0, 20, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500];
if (!KM_STUFEN.includes(ui.minKm)) ui.minKm = 0;
const kmSlider = $<HTMLInputElement>("km-filter");
kmSlider.addEventListener("input", () => {
  ui.minKm = KM_STUFEN[+kmSlider.value] ?? 0;
  filterChanged();
});

// Fahrzeit und Radius ab Startort: Stufen, ganz rechts = unbegrenzt (0)
const FAHRT_STUFEN = [30, 60, 90, 120, 150, 180, 240, 300, 360, 480, 0];
const RADIUS_STUFEN = [25, 50, 75, 100, 150, 200, 300, 400, 500, 0];
if (!FAHRT_STUFEN.includes(ui.maxFahrtMin)) ui.maxFahrtMin = 0;
if (!RADIUS_STUFEN.includes(ui.radiusKm)) ui.radiusKm = 0;
const fahrtSlider = $<HTMLInputElement>("fahrt-filter");
fahrtSlider.max = String(FAHRT_STUFEN.length - 1);
fahrtSlider.addEventListener("input", () => {
  ui.maxFahrtMin = FAHRT_STUFEN[+fahrtSlider.value] ?? 0;
  filterChanged();
});
const radiusSlider = $<HTMLInputElement>("radius-filter");
radiusSlider.max = String(RADIUS_STUFEN.length - 1);
radiusSlider.addEventListener("input", () => {
  ui.radiusKm = RADIUS_STUFEN[+radiusSlider.value] ?? 0;
  filterChanged();
});
const fmtMin = (m: number) => (m % 60 === 0 ? `${m / 60} h` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

const favOnlyBox = $<HTMLInputElement>("fav-only");
favOnlyBox.addEventListener("change", () => {
  ui.favOnly = favOnlyBox.checked;
  filterChanged();
});
$("filter-reset").addEventListener("click", () => {
  HOEHEN_TIERS.forEach((t) => activeHoehen.add(t.id));
  LAENDER.forEach((l) => activeLand.add(l.id));
  ui.favOnly = false;
  ui.minKm = 0;
  ui.maxFahrtMin = 0;
  ui.radiusKm = 0;
  filterChanged();
});

/** Filter speichern und Bedienelemente auf den Zustand bringen */
function filterChanged() {
  ui.hoehenAus = HOEHEN_TIERS.map((t) => t.id).filter((id) => !activeHoehen.has(id));
  ui.landAus = LAENDER.map((l) => l.id).filter((id) => !activeLand.has(id));
  saveUi();
  syncFilterUi();
  renderAll();
}
function syncFilterUi() {
  document.querySelectorAll<HTMLInputElement>("[data-hoehe]").forEach((i) => (i.checked = activeHoehen.has(i.dataset.hoehe!)));
  document.querySelectorAll<HTMLInputElement>("[data-land]").forEach((i) => (i.checked = activeLand.has(i.dataset.land!)));
  favOnlyBox.checked = ui.favOnly;
  kmSlider.value = String(KM_STUFEN.indexOf(ui.minKm));
  const nKm = entries.filter((e) => e.resort.pistenKm >= ui.minKm).length;
  $("km-filter-val").textContent = ui.minKm ? `· ab ${ui.minKm} km (${nKm})` : "· alle";
  fahrtSlider.value = String(FAHRT_STUFEN.indexOf(ui.maxFahrtMin));
  radiusSlider.value = String(RADIUS_STUFEN.indexOf(ui.radiusKm));
  $("fahrt-filter-val").textContent = ui.maxFahrtMin ? `· bis ${fmtMin(ui.maxFahrtMin)}` : "· egal";
  $("radius-filter-val").textContent = ui.radiusKm ? `· bis ${ui.radiusKm} km Luftlinie` : "· egal";
  $("fahrt-note").hidden = !(ui.maxFahrtMin && drives.status === "error");
  map.setRadius(start.lon, start.lat, ui.radiusKm || null);
  $("fav-count").textContent = `(${favResorts.size})`;
  const n =
    ui.hoehenAus.length + ui.landAus.length + (ui.favOnly ? 1 : 0) + (ui.minKm ? 1 : 0) + (ui.maxFahrtMin ? 1 : 0) + (ui.radiusKm ? 1 : 0);
  $("filter-state").textContent = n ? `· ${n} aktiv` : "";
  $("filter-box").classList.toggle("active", n > 0);
  $("filter-reset").hidden = n === 0;
}

// --- Favoriten (Skigebiete) -------------------------------------------------
function favBtnHtml(id: string, name: string): string {
  const on = favResorts.has(id);
  return `<button class="fav-btn" data-fav="${id}" aria-pressed="${on}" aria-label="${esc(name)} ${on ? "aus Favoriten entfernen" : "als Favorit merken"}" title="Favorit">${on ? "★" : "☆"}</button>`;
}
function syncFavButtons() {
  document.querySelectorAll<HTMLButtonElement>("[data-fav]").forEach((b) => {
    const id = b.dataset.fav!;
    const on = favResorts.has(id);
    b.textContent = on ? "★" : "☆";
    b.setAttribute("aria-pressed", String(on));
    const name = byId(id)?.resort.name ?? "";
    b.setAttribute("aria-label", `${name} ${on ? "aus Favoriten entfernen" : "als Favorit merken"}`);
  });
}
function toggleFav(id: string) {
  favResorts.toggle(id);
  syncFavButtons();
  syncFilterUi();
  renderAll();
}
// Ein Handler für alle Sterne (Liste, Ranking, Infofenster)
document.addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-fav]");
  if (!b) return;
  ev.stopPropagation();
  toggleFav(b.dataset.fav!);
}, true);

const isVisible = (e: Entry) =>
  (!ui.favOnly || favResorts.has(e.resort.id)) &&
  activeHoehen.has(e.hoehenTier) &&
  activeLand.has(e.resort.land) &&
  e.resort.pistenKm >= ui.minKm &&
  (!ui.radiusKm || e.distKm <= ui.radiusKm) &&
  fahrzeitOk(e) &&
  (!search || matchesSearch(`${e.resort.name} ${e.resort.region}`, search));

/** Fahrzeitfilter: solange Fahrzeiten laden oder fehlen, wird nichts ausgeblendet */
function fahrzeitOk(e: Entry): boolean {
  if (!ui.maxFahrtMin || drives.status !== "ok") return true;
  return !!e.drive && e.drive.durationS / 60 <= ui.maxFahrtMin;
}

/** Treffer, wenn ein Wort mit dem Suchtext beginnt ("arl" findet Arlberg, nicht Vorarlberg) */
function matchesSearch(text: string, q: string): boolean {
  const t = norm(text);
  if (q.includes(" ")) return t.includes(q);
  return t.split(/[^a-z0-9]+/).some((w) => w.startsWith(q));
}

// --- Kennzahlen je Gebiet --------------------------------------------------
const reachText = (e: Entry) => (e.drive ? `🚗 ${fmtDuration(e.drive.durationS)}` : `${Math.round(e.distKm)} km`);
const weatherOf = (e: Entry) => (wx.status === "ok" ? wx.data.byId[e.resort.id] : undefined);

function scoreOf(e: Entry, day: RankDay = ui.day): Score | null {
  const w = weatherOf(e);
  if (!w) return null;
  return scoreResort(w, day);
}

/** Rangliste aller sichtbaren Gebiete (beste zuerst) */
function ranking(day: RankDay = ui.day, onlyVisible = true): { e: Entry; s: Score }[] {
  return entries
    .filter((e) => !onlyVisible || isVisible(e))
    .map((e) => ({ e, s: scoreOf(e, day) }))
    .filter((x): x is { e: Entry; s: Score } => x.s != null)
    .sort((a, b) => b.s.total - a.s.total);
}

// --- Gebietsliste ----------------------------------------------------------
const nullsLast = (v: number | null | undefined) => (v == null ? -Infinity : v);

function sortEntries(arr: Entry[]): Entry[] {
  const near = (e: Entry) => (e.drive ? e.drive.durationS : e.distKm * 60); // grob vergleichbar
  const cmp: Record<SortKey, (a: Entry, b: Entry) => number> = {
    nah: (a, b) => near(a) - near(b),
    name: (a, b) => a.resort.name.localeCompare(b.resort.name, "de"),
    pisten: (a, b) => b.resort.pistenKm - a.resort.pistenKm,
    hoehe: (a, b) => b.resort.maxHoeheM - a.resort.maxHoeheM,
    schnee: (a, b) => nullsLast(weatherOf(b)?.berg.schneehoeheCm) - nullsLast(weatherOf(a)?.berg.schneehoeheCm),
    ranking: (a, b) => nullsLast(scoreOf(b)?.total) - nullsLast(scoreOf(a)?.total),
    fav: (a, b) => Number(favResorts.has(b.resort.id)) - Number(favResorts.has(a.resort.id)) || near(a) - near(b),
  };
  return [...arr].sort(cmp[ui.sort]);
}

function metaFor(e: Entry): string {
  const parts: string[] = [];
  const w = weatherOf(e);
  switch (ui.sort) {
    case "pisten":
      parts.push(`${fmtInt(e.resort.pistenKm)} km Piste`);
      break;
    case "ranking": {
      const s = scoreOf(e);
      if (s) parts.push(`${Math.round(s.total)} P.`);
      break;
    }
    default:
      parts.push(`${fmtInt(e.resort.maxHoeheM)} m`);
  }
  if (w?.berg.schneehoeheCm != null) parts.push(`❄ ${w.berg.schneehoeheCm} cm`);
  parts.push(reachText(e));
  return parts.join(" · ");
}

function renderList() {
  let visible = 0;
  for (const e of sortEntries(entries)) {
    const v = isVisible(e);
    e.listEl.hidden = !v;
    e.metaEl.textContent = metaFor(e);
    list.appendChild(e.listEl); // Reihenfolge = Sortierung
    if (v) visible++;
  }
  $("count").textContent = `(${visible} von ${entries.length})`;
  $("list-empty").hidden = visible > 0;
  renderMapData();
}

// --- Pins und Namen auf der Karte ----------------------------------------
function renderMapData() {
  const ranks = new Map<string, number>();
  if (ui.tab === "ranking") ranking().forEach((x, k) => ranks.set(x.e.resort.id, k + 1));
  map.setResorts(
    // Das ausgewählte Gebiet bleibt sichtbar, auch wenn es gerade herausgefiltert wird
    entries.filter((e) => isVisible(e) || e.resort.id === selectedId).map((e) => {
      const rank = ranks.get(e.resort.id);
      const sel = e.resort.id === selectedId;
      const fav = favResorts.has(e.resort.id);
      const name = fav ? `★ ${e.resort.name}` : e.resort.name; // geschützte Leerzeichen: kein Umbruch nach dem Präfix
      return {
        id: e.resort.id,
        label: rank ? `${rank}. ${name}` : name,
        lon: e.resort.lon,
        lat: e.resort.lat,
        color: e.color,
        selected: sel,
        top3: rank != null && rank <= 3,
        // Ausgewählt zuerst, dann nach Ranking bzw. Pistenlänge
        sortKey: sel ? -1 : rank ?? (fav ? 0 : 100 - Math.min(99, e.resort.pistenKm / 4)),
        ...(snowBadges ? { badge: badgeText(snowBadges.get(e.resort.id) ?? 0) } : {}),
      };
    }),
  );
  map.setLabelsVisible(ui.labels);
}

/** Neuschnee als Zusatzzeile über dem Namen */
function badgeText(cm: number) {
  return cm < 0.5 ? "0 cm" : cm < 1 ? "<1 cm" : `${Math.round(cm)} cm`;
}

// --- Ranking ---------------------------------------------------------------
const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

function renderRanking() {
  const box = $("rank-list");
  const stand = $("rank-stand");
  if (wx.status === "loading") {
    box.innerHTML = `<li class="rank-msg">${loadingHtml()}</li>`;
    stand.textContent = "";
    return;
  }
  if (wx.status === "error") {
    box.innerHTML = `<li class="rank-msg">${errorHtml(wx.message)}</li>`;
    stand.textContent = "";
    return;
  }
  const reachSrc =
    drives.status === "ok" ? "Fahrzeit" : drives.status === "loading" ? "Luftlinie (Fahrzeiten laden …)" : "Luftlinie";
  stand.textContent = `Stand ${timeFmt.format(wx.data.abgerufenMs)} Uhr · ${reachSrc}`;

  const rows = ranking();
  if (!rows.length) {
    box.innerHTML = `<li class="rank-msg muted">Keine Gebiete. Suche und Filter oben prüfen.</li>`;
    return;
  }
  box.innerHTML = rows
    .map(({ e, s }, k) => {
      const t = weatherOf(e)!.berg.tage[ui.day];
      const wx = t ? wmo(t.code) : null;
      const pct = (v: number) => `${v.toFixed(1)}%`;
      return `<li class="resort-row">
        <button class="rank-item${e.resort.id === selectedId ? " selected" : ""}" data-id="${e.resort.id}">
          <span class="rank-no">${k + 1}</span>
          <span class="rank-main">
            <span class="rank-name">${flagHtml(e.resort.land)}${esc(e.resort.name)}</span>
            <span class="rank-sub"><span>❄&nbsp;${s.schneeBergCm ?? "–"}&nbsp;cm&nbsp;Berg · ${s.schneeTalCm ?? "–"}&nbsp;cm&nbsp;Tal${s.neuschneeCm >= 1 ? ` · +${Math.round(s.neuschneeCm)}&nbsp;cm&nbsp;neu` : ""}</span><span>${reachText(e).replace(/ /g, "&nbsp;")}${wx ? `&nbsp;· <span title="${wx.text}" aria-label="${wx.text}">${wx.icon}</span>` : ""}</span></span>
            <span class="rank-bar" title="Schnee ${Math.round(s.schnee)} / Wetter ${Math.round(s.wetter)}">
              <span class="b-schnee" style="width:${pct(s.schnee)}"></span><span class="b-wx" style="width:${pct(s.wetter)}"></span>
            </span>
          </span>
          <span class="rank-score">${Math.round(s.total)}</span>
        </button>
        ${favBtnHtml(e.resort.id, e.resort.name)}
      </li>`;
    })
    .join("");
}

$("rank-list").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>(".rank-item");
  if (b?.dataset.id) {
    select(b.dataset.id);
    closeSidebarOnMobile();
  }
  if ((ev.target as HTMLElement).closest("[data-wx-retry]")) refreshWeather(true);
});

document.querySelectorAll<HTMLButtonElement>("[data-day]").forEach((b) =>
  b.addEventListener("click", () => {
    ui.day = Number(b.dataset.day) as RankDay;
    saveUi();
    renderAll();
  }),
);

// --- Alles neu zeichnen ----------------------------------------------------
function renderAll() {
  document.querySelectorAll<HTMLButtonElement>("[data-day]").forEach((b) =>
    b.setAttribute("aria-pressed", String(Number(b.dataset.day) === ui.day)),
  );
  renderList();
  renderRanking();
  if (selectedId) renderPanelInfo();
}

// --- Tabs --------------------------------------------------------------------
function setTab(tab: Ui["tab"]) {
  ui.tab = tab;
  saveUi();
  $("tab-btn-list").setAttribute("aria-selected", String(tab === "list"));
  $("tab-btn-ranking").setAttribute("aria-selected", String(tab === "ranking"));
  $("tab-list").hidden = tab !== "list";
  $("tab-ranking").hidden = tab !== "ranking";
  document.body.dataset.tab = tab;
  renderMapData();
}
$("tab-btn-list").addEventListener("click", () => setTab("list"));
$("tab-btn-ranking").addEventListener("click", () => setTab("ranking"));

// --- Suche, Sortierung, Namen ---------------------------------------------
const sortSel = $<HTMLSelectElement>("sort");
sortSel.value = ui.sort;
sortSel.addEventListener("change", () => {
  ui.sort = sortSel.value as SortKey;
  saveUi();
  renderList();
});
$<HTMLInputElement>("search").addEventListener("input", (ev) => {
  search = norm((ev.target as HTMLInputElement).value.trim());
  renderAll();
});
// Suchfeld auf der Karte mit Trefferliste (sucht in allen Gebieten, unabhängig von den Filtern)
{
  const input = $<HTMLInputElement>("map-search-input");
  const box = $("map-search-results");
  let hits: Entry[] = [];
  const close = () => {
    box.hidden = true;
    input.setAttribute("aria-expanded", "false");
  };
  const render = () => {
    const q = norm(input.value.trim());
    hits = q
      ? entries
          .filter((e) => matchesSearch(`${e.resort.name} ${e.resort.region}`, q))
          .sort((a, b) => b.resort.pistenKm - a.resort.pistenKm)
          .slice(0, 8)
      : [];
    if (!q) return close();
    box.innerHTML = hits.length
      ? hits
          .map(
            (e, k) =>
              `<li role="option"><button type="button" data-k="${k}">${flagHtml(e.resort.land)}<strong>${esc(e.resort.name)}</strong> <span class="muted small">${esc(e.resort.region)} · ${fmtInt(e.resort.pistenKm)} km</span></button></li>`,
          )
          .join("")
      : `<li class="muted small map-search-none">Kein Gebiet gefunden.</li>`;
    box.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };
  const pick = (e: Entry) => {
    input.value = "";
    input.blur();
    close();
    select(e.resort.id);
  };
  input.addEventListener("input", render);
  input.addEventListener("focus", render);
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && hits[0]) {
      ev.preventDefault();
      pick(hits[0]);
    } else if (ev.key === "Escape") {
      input.value = "";
      close();
      ev.stopPropagation();
    }
  });
  box.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-k]");
    if (b) pick(hits[Number(b.dataset.k)]);
  });
  document.addEventListener("pointerdown", (ev) => {
    if (!(ev.target as HTMLElement).closest("#map-search")) close();
  });
}
// --- Hilfe: Fragezeichen mit Hinweispunkt beim ersten Besuch ----------------
{
  const KEY = "skikarte-hilfe-v1";
  const btn = $("help-btn");
  const badge = $("help-badge");
  const dlg = $("help");
  let seen = false;
  try {
    seen = localStorage.getItem(KEY) === "1";
  } catch {
    /* ignorieren */
  }
  badge.hidden = seen;
  const open = () => {
    dlg.hidden = false;
    badge.hidden = true;
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* ignorieren */
    }
    $("help-ok").focus();
  };
  const close = () => {
    dlg.hidden = true;
    btn.focus();
  };
  btn.addEventListener("click", open);
  $("help-close").addEventListener("click", close);
  $("help-ok").addEventListener("click", close);
  dlg.addEventListener("click", (ev) => ev.target === dlg && close());
  // Escape schließt zuerst die Hilfe, bevor andere Handler greifen
  document.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Escape" && !dlg.hidden) {
        ev.stopImmediatePropagation();
        close();
      }
    },
    true,
  );
}
const labelsToggle = $<HTMLInputElement>("labels-toggle");
labelsToggle.checked = ui.labels;
labelsToggle.addEventListener("change", () => {
  ui.labels = labelsToggle.checked;
  saveUi();
  map.setLabelsVisible(ui.labels);
});

// --- Auswahl & Infopanel ----------------------------------------------------
const panel = $("panel");
const sheet = createSheet(panel, {
  isActive: isMobile,
  onChange: (_state, visible) => map.setInsets({ bottom: Math.max(visible, snowBarH) }, true),
  // Nach unten wegwischen klappt das Gebiet ein (Auswahl bleibt, Pille unten holt es zurück)
  onSwipeAway: () => setPanelCollapsed(true),
});

/** Verdeckte Kartenbereiche je nach Layout */
function setPanelInsets() {
  if (isMobile()) {
    if (panel.hidden) map.setInsets({ bottom: snowBarH, right: 0 });
  } else map.setInsets({ right: panel.hidden || panelCollapsed ? 0 : 424, bottom: snowBarH });
}

// Desktop: Infofenster rechts einklappen, solange ein Gebiet gewählt ist.
// Ein neu gewähltes Gebiet klappt es immer wieder auf.
const reopenBox = $("panel-reopen");
const reopenBtn = $<HTMLButtonElement>("panel-reopen-main");
let panelCollapsed = false;
function setPanelCollapsed(c: boolean) {
  panelCollapsed = c && !!selectedId;
  panel.classList.toggle("collapsed", panelCollapsed);
  document.body.classList.toggle("resort-open", !!selectedId);
  document.body.classList.toggle("panel-collapsed", panelCollapsed);
  const name = selectedId ? byId(selectedId)?.resort.name ?? "" : "";
  reopenBtn.innerHTML = `<span class="reopen-arrow" aria-hidden="true">‹</span> ${esc(name)}`;
  reopenBtn.setAttribute("aria-label", `Info zu ${name} aufklappen`);
  reopenBox.hidden = !panelCollapsed;
  reopenBtn.setAttribute("aria-expanded", String(!panelCollapsed));
  setPanelInsets();
}
function reopenPanel() {
  if (sheet.active) sheet.open("peek");
  setPanelCollapsed(false);
}
reopenBtn.addEventListener("click", reopenPanel);
// ✕ neben dem Namen: Auswahl aufheben, auch im eingeklappten Zustand
$("panel-reopen-x").addEventListener("click", () => finishClose());
// Handy: Pille nach oben wischen holt das Gebiet zurück
{
  let y0: number | null = null;
  reopenBox.addEventListener("pointerdown", (e) => (y0 = e.clientY));
  reopenBox.addEventListener("pointerup", (e) => {
    if (y0 != null && y0 - e.clientY > 24 && sheet.active) reopenPanel();
    y0 = null;
  });
  reopenBox.addEventListener("pointercancel", () => (y0 = null));
}
let routeToken = 0;
let routeState: { status: "idle" | "loading" | "ok" | "error"; text?: string; coords?: [number, number][] } = {
  status: "idle",
};

function select(id: string) {
  const e = byId(id);
  if (!e) return;
  clearTimeout(leaveTimer); // Schließen abbrechen, wenn gleich ein anderes Gebiet gewählt wird
  panel.classList.remove("leaving");
  selectedId = id;
  for (const x of entries) x.listEl.classList.toggle("selected", x.resort.id === id);
  renderPanel(e);
  setPanelCollapsed(false);
  map.flyTo(e.resort.lon, e.resort.lat);
  renderMapData();
  renderRanking();
  loadRoute(e);
}

/** PC: Infofenster blendet beim Schließen kurz aus, statt sofort zu verschwinden */
let leaveTimer = 0;
function closePanel() {
  if (sheet.active && sheet.state !== "closed") {
    sheet.close();
    setTimeout(() => sheet.state === "closed" && finishClose(), 260); // erst nach dem Wegfahren aufräumen
    return;
  }
  if (!sheet.active && !panel.hidden && !panelCollapsed && !REDUCED_MOTION.matches) {
    panel.classList.add("leaving");
    clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(finishClose, 180);
    return;
  }
  finishClose();
}

function finishClose() {
  clearTimeout(leaveTimer);
  panel.classList.remove("leaving");
  panel.hidden = true;
  selectedId = null;
  routeToken++;
  routeState = { status: "idle" };
  map.setRoute(null);
  for (const x of entries) x.listEl.classList.remove("selected");
  setPanelCollapsed(false);
  renderMapData();
  renderRanking();
}

function loadRoute(e: Entry) {
  const token = ++routeToken;
  routeState = { status: "loading" };
  map.setRoute(null);
  renderRouteBox();
  driveRoute(start, routingPoint(e.resort))
    .then((r) => {
      if (token !== routeToken) return;
      routeState = {
        status: "ok",
        text: `${fmtDuration(r.durationS)} · ${fmtInt(Math.round(r.distanceM / 1000))} km`,
        coords: r.coordinates,
      };
      map.setRoute(r.coordinates);
      // Die Kamera bleibt beim Gebiet (wie am PC), die Route zeigt "Route ansehen"
    })
    .catch((err: Error) => {
      if (token !== routeToken) return;
      routeState = { status: "error", text: err.message };
    })
    .finally(() => {
      if (token !== routeToken) return;
      renderRouteBox();
      sheet.refresh();
    });
}

// iPhone, iPad (meldet sich teils als "Macintosh") und Mac öffnen Apple Karten,
// alle anderen Google Maps. Die jeweils andere App gibt es als Zweit-Link.
const IS_APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);

function navLinksHtml(r: Resort): string {
  const ziel = routingPoint(r);
  const d = `${ziel.lat},${ziel.lon}`;
  // Auf dem Handy startet die Navigation am aktuellen Standort (direkt losfahren),
  // am Computer am gewählten Startort.
  const von = IS_MOBILE ? null : `${start.lat},${start.lon}`;
  const google =
    `https://www.google.com/maps/dir/?api=1&destination=${d}&travelmode=driving` + (von ? `&origin=${von}` : "");
  const apple = `https://maps.apple.com/?daddr=${d}&dirflg=d` + (von ? `&saddr=${von}` : "");
  const links = [
    { name: "Apple Karten", url: apple },
    { name: "Google Maps", url: google },
  ];
  if (!IS_APPLE) links.reverse();
  const [main, alt] = links;
  return `<div class="nav-links">
      <a class="btn nav-btn" href="${main.url}" target="_blank" rel="noopener">🧭 <span class="nav-long">Navigation in </span>${main.name}</a>
      <a class="small" href="${alt.url}" target="_blank" rel="noopener">oder ${alt.name}</a>
    </div>`;
}

function renderRouteBox() {
  const box = document.getElementById("route-box");
  if (!box) return;
  const e = selectedId ? byId(selectedId) : undefined;
  if (!e) return;
  const luft = `${fmtInt(Math.round(e.distKm))} km Luftlinie`;
  let auto = "";
  if (routeState.status === "loading") auto = `<span class="muted"><span class="spinner inline"></span> Route wird berechnet …</span>`;
  else if (routeState.status === "ok")
    auto = `<strong>🚗 ${esc(routeState.text!)}</strong> <button class="linkish" data-route-fit>Route ansehen</button>`;
  else if (routeState.status === "error") auto = `<span class="muted">Keine Route: ${esc(routeState.text!)}</span>`;
  box.innerHTML = `
    <div>${auto}</div>
    <div class="muted small">${luft}${e.resort.anfahrt ? ` · Ziel: ${esc(e.resort.anfahrt.name)}` : ""}</div>
    ${navLinksHtml(e.resort)}`;
  // Hinweise stehen unter der Ranking-Karte, damit beide im eingeklappten Handy-Fenster Platz haben
  const notes = document.getElementById("route-notes");
  if (notes)
    notes.textContent =
      (IS_MOBILE ? "Navigation startet am aktuellen Standort." : "Navigation startet am gewählten Startort.") +
      (routeState.status === "ok" ? " Fahrzeit ohne Verkehr und Wetter, Route: OSRM / OpenStreetMap." : "");
}

function pistenplanText(url?: string): string {
  if (!url) return "";
  if (/\.pdf(\?|$)/i.test(url)) return "Offizieller Pistenplan (PDF)";
  if (url.includes("dolomitisuperski.com")) return "Pistenplan Dolomiti Superski";
  return "Offizieller Pistenplan";
}

function renderPanel(e: Entry) {
  const r = e.resort;
  const pTier = tierFor(PISTEN_TIERS, r.pistenKm);
  const hTier = tierFor(HOEHEN_TIERS, r.maxHoeheM);

  const link = (url: string | null, text: string, fehlt: string) =>
    url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)} ↗</a>` : `<span class="muted">${esc(fehlt)}</span>`;

  const webcams = r.webcams.length
    ? `<ul class="links">${r.webcams.map((w) => `<li>${link(w.url, w.titel, "")}</li>`).join("")}</ul>`
    : `<p class="muted">Keine Webcam-Seite gefunden, siehe offizielle Webseite.</p>`;

  const lawinen =
    r.land === "CH"
      ? { url: "https://www.slf.ch/de/lawinenbulletin-und-schneesituation/", text: "Lawinenbulletin (SLF)" }
      : { url: "https://lawinen-warnung.eu/", text: "Lawinenlagebericht (lawinen-warnung.eu)" };

  panel.innerHTML = `
    <button class="sheet-handle" aria-label="Infobereich vergrößern oder verkleinern"></button>
    <header class="panel-head">
      <div>
        <h2>${esc(r.name)}</h2>
        <p class="muted panel-land">${esc(r.region)} · ${flagHtml(r.land)}${LAND_NAME[r.land]}</p>
      </div>
      <div class="panel-actions">
        ${favBtnHtml(r.id, r.name)}
        <button class="icon-btn panel-collapse" id="panel-collapse" aria-label="Info einklappen" title="Einklappen">»</button>
        <button class="icon-btn" id="panel-close" aria-label="Panel schließen">✕</button>
      </div>
    </header>

    <section class="route">
      <h3>Anfahrt ab ${esc(start.name)}</h3>
      <div id="route-box"></div>
    </section>

    <div id="rank-box"></div>
    <div class="peek-end" aria-hidden="true"></div>
    <p id="route-notes" class="muted small route-notes"></p>

    <dl class="facts">
      <div><dt>Pisten</dt><dd><span class="swatch" style="background:${pTier.color}"></span>${fmtInt(r.pistenKm)} km</dd></div>
      <div><dt>Höchster Punkt</dt><dd>${fmtInt(r.maxHoeheM)} m <span class="muted">(${esc(hTier.label)})</span></dd></div>
      <div><dt>Talstation</dt><dd>${r.talHoeheM ? `${fmtInt(r.talHoeheM)} m` : `<span class="muted">–</span>`}</dd></div>
      <div><dt>Höhenunterschied</dt><dd>${r.talHoeheM ? `${fmtInt(r.maxHoeheM - r.talHoeheM)} m` : `<span class="muted">–</span>`}</dd></div>
    </dl>

    ${anteileHtml(r.id)}

    ${r.teilgebiete ? `<p class="sub-info">Eingerechnet: ${esc(r.teilgebiete)}</p>` : ""}
    ${r.verbund ? `<p class="sub-info">Die ${fmtInt(r.pistenKm)} km gelten für den ganzen Verbund ${esc(r.verbund)}.</p>` : ""}
    ${r.verified ? "" : `<p class="note">Vorläufige Werte, noch nicht mit offiziellen Angaben abgeglichen.</p>`}
    ${r.hinweis ? `<p class="note">${esc(r.hinweis)}</p>` : ""}

    <section>
      <h3>Links</h3>
      <ul class="links">
        <li>${link(r.website, "Offizielle Webseite", "Keine Webseite hinterlegt")}</li>
        <li>${link(r.snowReport, "Schnee- und Pistenbericht des Betreibers", "Kein eigener Schneebericht gefunden, siehe Webseite")}</li>
        <li>${link(r.pistenplan ?? null, pistenplanText(r.pistenplan), "Kein aktueller Pistenplan gefunden, siehe Webseite")}</li>
        <li>${link(lawinen.url, lawinen.text, "")}</li>
      </ul>
    </section>

    <section>
      <h3>Webcams</h3>
      ${webcams}
    </section>

    <section>
      <h3>Schnee & Wetter</h3>
      <div id="wetter"></div>
    </section>

    ${r.quelle ? `<p class="wx-meta">Gebietsdaten: ${esc(r.quelle)}</p>` : ""}
  `;
  panel.hidden = false;
  panel.scrollTop = 0;
  $("panel-close").addEventListener("click", closePanel);
  // Handy: Einklappen nur per Wischen, der Knopf ist dort ausgeblendet
  $("panel-collapse").addEventListener("click", () => {
    if (sheet.active) sheet.hide();
    setPanelCollapsed(true);
  });
  renderPanelInfo();
  if (sheet.active) sheet.open(sheet.state === "full" ? "full" : "peek");
}

/** Teile des Panels, die sich mit Live-Daten ändern */
function renderPanelInfo() {
  renderRouteBox();
  renderWeather();
  const box = document.getElementById("rank-box");
  const e = selectedId ? byId(selectedId) : undefined;
  if (!box || !e) return;
  const all = ranking(ui.day, false);
  const k = all.findIndex((x) => x.e === e);
  if (k < 0) {
    box.innerHTML = "";
    return;
  }
  const s = all[k].s;
  box.innerHTML = `
    <div class="rank-card">
      <span class="rank-card-no">${k + 1}.</span>
      <span>Platz im Ranking ${ui.day === 0 ? "heute" : "morgen"} von ${all.length}<br>
      <span class="muted small">${Math.round(s.total)} Punkte: Schnee ${Math.round(s.schnee)}/${MAX.schnee}, Wetter ${Math.round(s.wetter)}/${MAX.wetter}</span></span>
    </div>`;
  sheet.refresh();
}

function renderWeather() {
  const box = document.getElementById("wetter");
  if (!box || !selectedId) return;
  if (wx.status === "loading") box.innerHTML = loadingHtml();
  else if (wx.status === "error") box.innerHTML = errorHtml(wx.message);
  else {
    const w = wx.data.byId[selectedId];
    box.innerHTML = w ? weatherHtml(w, wx.data.abgerufenMs, fcLevel) : errorHtml("Keine Daten für dieses Gebiet");
  }
}

panel.addEventListener("click", (ev) => {
  const t = (ev.target as HTMLElement).closest("button");
  if (!t) return;
  if (t.hasAttribute("data-wx-retry")) refreshWeather(true);
  if (t.hasAttribute("data-route-fit") && routeState.coords) {
    // Im ausgeklappten Zustand würde das Sheet die Route verdecken
    if (sheet.active && sheet.state === "full") sheet.open("peek");
    map.fitTo([[start.lon, start.lat], ...routeState.coords]);
  }
  const lvl = t.getAttribute("data-wx-level");
  if (lvl === "berg" || lvl === "tal") {
    fcLevel = lvl;
    renderWeather();
  }
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && selectedId) closePanel();
});

// --- Live-Daten: Wetter ------------------------------------------------------
function refreshWeather(force = false) {
  // Vorhandene Daten bleiben sichtbar, bis neue da sind
  if (wx.status !== "ok") {
    wx = { status: "loading" };
    renderAll();
  }
  loadWeather(data.resorts, { force })
    .then((d) => (wx = { status: "ok", data: d }))
    .catch((e: Error) => {
      if (wx.status !== "ok" || force) wx = { status: "error", message: e.message || "Unbekannter Fehler" };
    })
    .finally(renderAll);
}

// Alle 5 Minuten prüfen, ob die Daten älter als 30 Minuten sind
setInterval(() => {
  if (document.visibilityState === "visible" && isStale(wx.status === "ok" ? wx.data : null)) refreshWeather();
}, 5 * 60 * 1000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && isStale(wx.status === "ok" ? wx.data : null)) refreshWeather();
});

// --- Live-Daten: Fahrzeiten --------------------------------------------------
function loadDrives() {
  drives = { status: "loading" };
  const s = start;
  driveTable(s, entries.map((e) => routingPoint(e.resort)))
    .then((res) => {
      if (s !== start) return;
      entries.forEach((e, k) => (e.drive = res[k]));
      drives = { status: "ok" };
    })
    .catch((err: Error) => {
      if (s !== start) return;
      entries.forEach((e) => (e.drive = null));
      drives = { status: "error", message: err.message };
    })
    .finally(() => s === start && renderAll());
}

// --- Startort ------------------------------------------------------------------
function applyStart(p: Place, { fly = true } = {}) {
  start = p;
  saveStart(p);
  map.setStart(p.lon, p.lat, p.name);
  map.setRadius(p.lon, p.lat, ui.radiusKm || null);
  $("start-name").textContent = p.name;
  renderStartFavs();
  for (const e of entries) {
    e.distKm = distanceKm(p.lat, p.lon, e.resort.lat, e.resort.lon);
    e.drive = null;
  }
  loadDrives();
  renderAll();
  snowMode.refresh();
  if (selectedId) {
    renderPanel(byId(selectedId)!);
    loadRoute(byId(selectedId)!);
  } else if (fly) map.resetView(p);
}

// --- Favorisierte Startorte ---------------------------------------------------
const startFavBtn = $("start-fav");
function renderStartFavs() {
  const on = favPlaces.has(start);
  startFavBtn.textContent = on ? "★" : "☆";
  startFavBtn.setAttribute("aria-pressed", String(on));
  startFavBtn.title = on ? "Aus Favoriten entfernen" : "Als Favorit speichern";
  startFavBtn.setAttribute("aria-label", `Startort ${start.name} ${on ? "aus Favoriten entfernen" : "als Favorit speichern"}`);
  const box = $("start-favs");
  const favs = favPlaces.list();
  box.hidden = favs.length === 0;
  box.innerHTML = favs
    .map((p, k) => {
      const cur = samePlace(p, start);
      return `<button type="button" class="place-chip${cur ? " current" : ""}" data-place="${k}" aria-pressed="${cur}">★ ${esc(p.name)}</button>`;
    })
    .join("");
}
startFavBtn.addEventListener("click", () => {
  favPlaces.toggle(start);
  renderStartFavs();
});
$("start-favs").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-place]");
  if (!b) return;
  const p = favPlaces.list()[Number(b.dataset.place)];
  if (p && !samePlace(p, start)) {
    applyStart({ ...p });
    setStartFormOpen(false);
  }
});

const startForm = $("start-form");
const startMsg = $("start-msg");
const startResults = $("start-results");
const showMsg = (t: string) => {
  startMsg.textContent = t;
  startMsg.hidden = !t;
};
function setStartFormOpen(open: boolean) {
  startForm.hidden = !open;
  $("start-edit").setAttribute("aria-expanded", String(open));
  $("start-edit").textContent = open ? "schließen" : "ändern";
  if (open) $<HTMLInputElement>("start-query").focus();
  else {
    startResults.innerHTML = "";
    showMsg("");
  }
}
$("start-edit").addEventListener("click", () => setStartFormOpen(startForm.hidden !== false));
/** Klick auf den Startort (Name in der Leiste oder Punkt auf der Karte) öffnet die Eingabe zum Ändern */
function openStartEditor() {
  setSidebar(true, false);
  setStartFormOpen(true);
  $("start-box")?.scrollIntoView({ block: "nearest" });
}
$("start-name-btn").addEventListener("click", () => setStartFormOpen(startForm.hidden !== false));
map.onStartClick(openStartEditor);

$("start-search").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const q = $<HTMLInputElement>("start-query").value.trim();
  if (q.length < 2) return;
  showMsg("Suche …");
  startResults.innerHTML = "";
  try {
    const res = await searchPlaces(q);
    if (!res.length) return showMsg("Kein Ort gefunden.");
    showMsg("");
    startResults.innerHTML = res
      .map(
        (p, k) =>
          `<li><button type="button" data-k="${k}"><strong>${esc(p.name)}</strong><br><span class="muted small">${esc(p.detail)}</span></button></li>`,
      )
      .join("");
    startResults.querySelectorAll<HTMLButtonElement>("button").forEach((b) =>
      b.addEventListener("click", () => {
        const p = res[Number(b.dataset.k)];
        applyStart({ name: p.name, lat: p.lat, lon: p.lon });
        setStartFormOpen(false);
      }),
    );
  } catch (e) {
    showMsg((e as Error).message || "Ortssuche nicht erreichbar.");
  }
});

$("start-locate").addEventListener("click", async () => {
  showMsg("Standort wird bestimmt …");
  try {
    const pos = await locateMe();
    const name = await reverseName(pos.lat, pos.lon);
    applyStart({ name, ...pos });
    setStartFormOpen(false);
  } catch (e) {
    showMsg((e as Error).message);
  }
});

let cancelPick: (() => void) | null = null;
function endPick() {
  cancelPick?.();
  cancelPick = null;
  $("pick-hint").hidden = true;
}
$("start-pick").addEventListener("click", () => {
  endPick();
  $("pick-hint").hidden = false;
  closeSidebarOnMobile();
  cancelPick = map.pickOnce(async (lon, lat) => {
    $("pick-hint").hidden = true;
    cancelPick = null;
    const name = await reverseName(lat, lon);
    applyStart({ name, lat, lon }, { fly: false });
    setStartFormOpen(false);
  });
});
$("pick-cancel").addEventListener("click", endPick);
$("pick-verb").textContent = window.matchMedia("(pointer: coarse)").matches ? "Tippe" : "Klicke";

$("start-reset").addEventListener("click", () => {
  applyStart(DEFAULT_START);
  setStartFormOpen(false);
});

// --- Seitenleiste einklappen -------------------------------------------------
const sidebar = $("sidebar");
const toggle = $("menu-toggle");
function setSidebar(open: boolean, persist = true) {
  sidebar.classList.toggle("open", open);
  document.body.classList.toggle("sidebar-closed", !open);
  toggle.hidden = open;
  toggle.setAttribute("aria-expanded", String(open));
  $("sidebar-backdrop").hidden = !(open && isMobile());
  if (!isMobile()) map.setInsets({ left: open ? 350 : 0 });
  if (persist && !isMobile()) {
    ui.sidebar = open;
    saveUi();
  }
}
toggle.addEventListener("click", () => setSidebar(true));
$("sidebar-backdrop").addEventListener("click", () => setSidebar(false, false));
$("sidebar-close").addEventListener("click", () => setSidebar(false));
// Aufgeklappte Bereiche (Filter, Legende, Rechenweg) ganz ins Bild holen
sidebar.querySelectorAll("details").forEach((d) =>
  d.addEventListener("toggle", () => {
    if (d.open) requestAnimationFrame(() => d.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }),
);

// --- Hauptnavigation unten (Handy): Karte, Gebiete, Ranking, Schneeprognose ---
const navBtns = document.querySelectorAll<HTMLButtonElement>("[data-nav]");
function syncNav() {
  const snow = document.body.classList.contains("snow-on");
  const listOpen = isMobile() && sidebar.classList.contains("open");
  const cur = listOpen ? ui.tab : snow ? "snow" : "map";
  navBtns.forEach((b) => b.setAttribute("aria-current", String(b.dataset.nav === cur)));
  document.body.dataset.tab = ui.tab;
}
navBtns.forEach((b) =>
  b.addEventListener("click", () => {
    const nav = b.dataset.nav;
    const snowOn = document.body.classList.contains("snow-on");
    if (nav === "list" || nav === "ranking") {
      setTab(nav);
      setSidebar(true, false);
    } else {
      setSidebar(false, false);
      if ((nav === "snow") !== snowOn && (nav === "snow" || snowOn))
        document.querySelector<HTMLButtonElement>(".snow-toggle")?.click();
    }
    syncNav();
  }),
);
// PC: Kopfleiste oben verdeckt einen Streifen der Karte
if (!isMobile()) map.setInsets({ top: 64 });
new MutationObserver(syncNav).observe(document.body, { attributes: true, attributeFilter: ["class"] });
new MutationObserver(syncNav).observe(sidebar, { attributes: true, attributeFilter: ["class"] });

function closeSidebarOnMobile() {
  if (isMobile()) setSidebar(false, false);
}

/** Panel sofort schließen (ohne Animation), damit die Kamerafahrt sauber startet */
function closePanelNow() {
  if (!selectedId) return;
  finishClose();
  if (sheet.active) sheet.close();
}

$("show-all").addEventListener("click", () => {
  closePanelNow();
  closeSidebarOnMobile();
  const pts: [number, number][] = entries.filter(isVisible).map((e) => [e.resort.lon, e.resort.lat]);
  map.fitTo([[start.lon, start.lat], ...pts]);
});

$("reset-view").addEventListener("click", () => {
  closePanelNow();
  map.resetView(start);
  closeSidebarOnMobile();
});

// --- Start -------------------------------------------------------------------
syncFilterUi();
setSidebar(isMobile() ? false : ui.sidebar, false);
setTab(ui.tab);
applyStart(start, { fly: false });
refreshWeather();

// Startbildschirm ausblenden, sobald die Karte steht (spätestens nach 10 s)
{
  const boot = document.getElementById("boot");
  let weg = false;
  const hide = () => {
    if (weg || !boot) return;
    weg = true;
    boot.classList.add("done");
    setTimeout(() => boot.remove(), 600);
  };
  map.onReady(hide);
  setTimeout(hide, 10000);
}

initUpdates();

// Service Worker: macht die Seite als App installierbar (nur im fertigen Build)
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* ohne Service Worker läuft die Seite normal weiter */
    });
  });
}
