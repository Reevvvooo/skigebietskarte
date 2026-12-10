// Schneeprognose-Modus: Leiste unten mit 16 Tagesbalken, Zeitraum zum Aufsummieren
// (Tag antippen, Tage hinzufügen oder abziehen), Zeit-Slider und Abspielen.
// Die Karte zeigt den Neuschnee im gewählten Zeitraum, die Pins die Summe am Berg.
import type { IControl } from "maplibre-gl";
import type { MapView } from "./map";
import { IS_MOBILE } from "./map";
import type { Resort } from "./types";
import { esc } from "./util";
import { SNOW_STOPS, SnowPainter, loadDem, loadForecast, snowAt, snowLineAt, type Forecast } from "./snowForecast";

interface Day {
  /** Beginn (Stundenindex, inklusive) und Ende (exklusive) */
  h0: number;
  h1: number;
  /** Mitternacht Ortszeit (ms) */
  dayMs: number;
  maxCm: number;
  maxName: string | null;
}

interface Opts {
  map: MapView;
  resorts: Resort[];
  getStart: () => { name: string; lat: number; lon: number };
  /** Neuschnee am Berg je Gebiet (cm) oder null beim Verlassen */
  onBadges: (cm: Map<string, number> | null) => void;
  /** Höhe der Leiste in px (0 = zu) */
  onHeight: (px: number) => void;
}

const fmtDay = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
const fmtWd = new Intl.DateTimeFormat("de-DE", { weekday: "short" });
const fmtTime = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
const H = 3600_000;

/** Mitternacht Ortszeit des Tages, in dem ms liegt */
function midnight(ms: number) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function createSnowMode(o: Opts) {
  const bar = document.getElementById("snow-bar")!;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => bar.querySelector(sel) as T;
  bar.innerHTML = `
    <header class="snow-head">
      <div>
        <h2 class="snow-title">❄ Schneeprognose</h2>
        <span class="snow-stand muted small"></span>
      </div>
      <button type="button" class="icon-btn snow-close" aria-label="Schneeprognose schließen" title="Schließen">✕</button>
    </header>
    <p class="snow-msg muted small" hidden></p>
    <div class="snow-body" hidden>
      <div class="snow-range" aria-live="polite"></div>
      <div class="snow-days" role="group" aria-label="Tag wählen"></div>
      <input class="snow-slider" type="range" min="1" max="384" step="1" aria-label="Zeitpunkt: Neuschnee bis hier" />
      <div class="snow-ctrl">
        <button type="button" class="btn btn-small snow-play" aria-label="Abspielen">▶ Abspielen</button>
        <div class="snow-dauer" role="group" aria-label="Tage addieren">
          <button type="button" class="snow-minus" aria-label="Einen Tag weniger">−</button>
          <span class="snow-dauer-text"></span>
          <button type="button" class="snow-plus" aria-label="Einen Tag mehr">+</button>
        </div>
        <button type="button" class="linkish small snow-now">ab jetzt</button>
      </div>
      <div class="snow-legend">
        <span class="snow-scale-wrap" aria-label="Neuschnee in cm: hellblau wenig, violett und pink viel">
          <span class="snow-scale"></span>
          <span class="snow-scale-labels" aria-hidden="true"><span>1</span><span>5</span><span>20</span><span>150 cm</span></span>
        </span>
        <span class="small snow-key"><span class="snow-sw rain"></span>Regen <span class="snow-sw fall"></span>fällt gerade</span>
      </div>
      <p class="snow-line small muted"></p>
    </div>`;

  // Farbverlauf der Legende aus denselben Stufen wie die Karte
  const maxStop = Math.log(SNOW_STOPS[SNOW_STOPS.length - 1][0]);
  $(".snow-scale").style.background = `linear-gradient(90deg, ${SNOW_STOPS.map(
    ([cm, c]) => `rgb(${c.join(",")}) ${((Math.log(cm) / maxStop) * 100).toFixed(0)}%`,
  ).join(", ")})`;
  bar.querySelectorAll<HTMLElement>(".snow-scale-labels span").forEach((s) => {
    const cm = parseFloat(s.textContent!);
    s.style.left = `${((Math.log(cm) / maxStop) * 100).toFixed(1)}%`;
  });

  let active = false;
  let fc: Forecast | null = null;
  let painter: SnowPainter | null = null;
  let loading: Promise<void> | null = null;
  let days: Day[] = [];
  let nowH = 0;
  let from = 0;
  let to = 0;
  /** Zeigt den gerade fallenden Niederschlag (beim Abspielen und Ziehen) */
  let live = false;
  let playTimer: number | null = null;
  let corners: [number, number][] = [];
  /** Ende des letzten vollständigen Tages (Stundenindex) */
  let endH = 0;

  const slider = $<HTMLInputElement>(".snow-slider");

  function msg(text: string | null) {
    const m = $(".snow-msg");
    m.textContent = text ?? "";
    m.hidden = !text;
    $(".snow-body").hidden = !!text || !fc;
    reportHeight();
  }

  function reportHeight() {
    o.onHeight(active ? bar.offsetHeight + (IS_MOBILE ? 0 : 12) : 0);
  }
  new ResizeObserver(() => active && reportHeight()).observe(bar);

  async function ensureLoaded() {
    if (fc) return;
    if (!loading)
      loading = (async () => {
        msg("Prognose wird geladen …");
        const [f, dem] = await Promise.all([loadForecast(), loadDem()]);
        fc = f;
        painter = new SnowPainter(f, dem, { scale: IS_MOBILE ? 2 : 1 });
        corners = dem.corners;
        buildDays();
      })().catch((e) => {
        loading = null;
        throw e;
      });
    await loading;
  }

  function buildDays() {
    const f = fc!;
    nowH = Math.max(0, Math.min(f.hours - 1, Math.floor((Date.now() - f.startMs) / H)));
    days = [];
    let h = nowH;
    while (h < f.hours) {
      const m = midnight(f.startMs + h * H);
      const next = new Date(m);
      next.setDate(next.getDate() + 1);
      const h1 = Math.min(f.hours, Math.round((next.getTime() - f.startMs) / H));
      if (h1 - h >= 6 || days.length === 0) days.push({ h0: h, h1, dayMs: m, maxCm: 0, maxName: null });
      h = h1;
    }
    // Höchster Neuschnee am Berg je Tag über alle Gebiete
    for (const d of days) {
      for (const r of o.resorts) {
        const cm = snowAt(f, r.lon, r.lat, r.maxHoeheM, d.h0, d.h1) ?? 0;
        if (cm > d.maxCm) {
          d.maxCm = cm;
          d.maxName = r.name;
        }
      }
    }
    const top = Math.max(10, ...days.map((d) => d.maxCm));
    $(".snow-days").style.setProperty("--n", String(days.length));
    $(".snow-days").innerHTML = days
      .map((d, k) => {
        const cm = Math.round(d.maxCm);
        const label = cm >= 1 ? `bis ${cm} cm (${d.maxName})` : "kein Neuschnee";
        const hgt = Math.max(3, Math.round((Math.sqrt(d.maxCm) / Math.sqrt(top)) * 100));
        return `<button type="button" class="snow-day" data-k="${k}" title="${esc(fmtDay.format(d.dayMs))}: ${esc(label)}" aria-label="${esc(fmtDay.format(d.dayMs))}: ${esc(label)}">
          <span class="snow-day-val">${cm >= 1 ? cm : ""}</span>
          <span class="snow-day-bar"><span style="height:${hgt}%"></span></span>
          <span class="snow-day-wd">${k === 0 ? "Heute" : fmtWd.format(d.dayMs).replace(".", "")}</span>
          <span class="snow-day-d">${new Date(d.dayMs).getDate()}.</span>
        </button>`;
      })
      .join("");
    endH = days[days.length - 1].h1;
    slider.min = String(nowH + 1);
    slider.max = String(endH);
    const ab = new Date(f.abgerufenMs);
    $(".snow-stand").innerHTML = `Modellwerte von <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0), Stand ${esc(fmtDay.format(ab))} ${esc(fmtTime.format(ab))} Uhr`;
    // Start: ab jetzt die nächsten drei Tage
    from = nowH;
    to = days[Math.min(2, days.length - 1)].h1;
  }

  /** Index des Tages, in dem die Stunde h liegt */
  const dayOf = (h: number) => {
    const k = days.findIndex((d) => h >= d.h0 && h < d.h1);
    return k < 0 ? (h < (days[0]?.h0 ?? 0) ? 0 : days.length - 1) : k;
  };

  let badgeTimer = 0;
  function update(opts: { badges?: boolean } = {}) {
    if (!fc || !painter || !active) return;
    const f = fc;
    painter.render({ from, to, now: live ? to - 1 : null });
    o.map.refreshSnowOverlay();

    // Text: Zeitraum und Dauer
    const a = new Date(f.startMs + from * H);
    const b = new Date(f.startMs + to * H);
    const fmtPoint = (d: Date, end: boolean) => {
      const hh = d.getHours();
      if (end && hh === 0) {
        const prev = new Date(d.getTime() - 1);
        return `${fmtDay.format(prev)} 24 Uhr`;
      }
      return `${fmtDay.format(d)} ${hh} Uhr`;
    };
    const span = to - from;
    // Dauer in Kalendertagen; unter einem Tag in Stunden
    const nDays = days.filter((d) => d.h1 > from && d.h0 < to).length;
    const dauer = span < 24 && nDays <= 1 ? `${span} Std.` : `${nDays} ${nDays === 1 ? "Tag" : "Tage"}`;
    $(".snow-range").innerHTML = `Neuschnee <strong>${esc(fmtPoint(a, false))}</strong> bis <strong>${esc(fmtPoint(b, true))}</strong>`;
    $(".snow-dauer-text").textContent = dauer;
    slider.value = String(to);
    const pos = (h: number) => `${(((h - nowH - 1) / Math.max(1, endH - nowH - 1)) * 100).toFixed(2)}%`;
    slider.style.setProperty("--from", pos(from + 1));
    slider.style.setProperty("--to", pos(to));
    bar.querySelectorAll<HTMLElement>(".snow-day").forEach((el) => {
      const d = days[+el.dataset.k!];
      const inRange = d.h1 > from && d.h0 < to;
      el.classList.toggle("on", inRange);
      el.setAttribute("aria-pressed", String(inRange));
    });
    ($(".snow-minus") as HTMLButtonElement).disabled = to <= days[dayOf(from)].h1;
    ($(".snow-plus") as HTMLButtonElement).disabled = to >= endH;

    // Schneefallgrenze am Startort zum Zeitpunkt des Sliders
    const s = o.getStart();
    const l = snowLineAt(f, s.lon, s.lat, to - 1);
    $(".snow-line").textContent =
      l == null ? "" : `Schneefallgrenze bei ${s.name} um ${fmtPoint(new Date(f.startMs + (to - 1) * H), false)}: etwa ${Math.round(l / 50) * 50} m`;

    // Pins: Neuschnee am höchsten Punkt (beim Abspielen gedrosselt)
    const now = performance.now();
    if (opts.badges !== false || now - badgeTimer > 400) {
      badgeTimer = now;
      const cm = new Map<string, number>();
      for (const r of o.resorts) cm.set(r.id, snowAt(f, r.lon, r.lat, r.maxHoeheM, from, to) ?? 0);
      o.onBadges(cm);
    }
  }

  function stop() {
    if (playTimer != null) cancelAnimationFrame(playTimer);
    playTimer = null;
    $(".snow-play").textContent = "▶ Abspielen";
    $(".snow-play").setAttribute("aria-label", "Abspielen");
    if (live) {
      live = false;
      update();
    }
  }

  function play() {
    if (!fc) return;
    if (playTimer != null) return stop();
    // bis zum gewählten Ende abspielen; steht der Regler am Anfang, bis Ende der Prognose
    const end = to - from > 1 ? to : endH;
    to = from + 1;
    live = true;
    $(".snow-play").textContent = "❚❚ Pause";
    $(".snow-play").setAttribute("aria-label", "Pause");
    const step = Math.max(1, Math.round((end - from) / 140));
    let last = 0;
    const tick = (t: number) => {
      if (t - last >= 45) {
        last = t;
        to = Math.min(end, to + step);
        update({ badges: false });
        if (to >= end) {
          playTimer = null;
          stop();
          update();
          return;
        }
      }
      playTimer = requestAnimationFrame(tick);
    };
    playTimer = requestAnimationFrame(tick);
  }

  // --- Bedienung -------------------------------------------------------------
  $(".snow-close").addEventListener("click", () => setActive(false));
  $(".snow-play").addEventListener("click", play);
  $(".snow-now").addEventListener("click", () => {
    stop();
    from = nowH;
    to = Math.max(days[0].h1, to);
    update();
  });
  $(".snow-days").addEventListener("click", (ev) => {
    const el = (ev.target as HTMLElement).closest<HTMLElement>(".snow-day");
    if (!el) return;
    stop();
    const d = days[+el.dataset.k!];
    from = d.h0;
    to = d.h1;
    update();
  });
  $(".snow-plus").addEventListener("click", () => {
    if (!fc) return;
    stop();
    const k = dayOf(to - 1);
    to = Math.min(endH, to >= days[k].h1 ? (days[k + 1]?.h1 ?? endH) : days[k].h1);
    update();
  });
  $(".snow-minus").addEventListener("click", () => {
    stop();
    const k = dayOf(to - 1);
    const minTo = days[dayOf(from)].h1;
    to = Math.max(minTo, to > days[k].h0 && to < days[k].h1 ? days[k].h0 : days[k - 1]?.h1 ?? minTo);
    if (to <= from) to = minTo;
    update();
  });
  slider.addEventListener("input", () => {
    if (playTimer != null) {
      cancelAnimationFrame(playTimer);
      playTimer = null;
      $(".snow-play").textContent = "▶ Abspielen";
    }
    const v = +slider.value;
    // Vor den Beginn gezogen: Beginn auf den Anfang dieses Tages legen
    if (v <= from) from = Math.max(nowH, Math.min(v - 1, days[dayOf(v - 1)].h0));
    to = Math.max(from + 1, v);
    live = true;
    update({ badges: false });
  });
  slider.addEventListener("change", () => {
    live = false;
    update();
  });

  async function setActive(on: boolean) {
    if (on === active) return;
    active = on;
    document.body.classList.toggle("snow-on", on);
    bar.hidden = !on;
    toggleBtn.setAttribute("aria-pressed", String(on));
    toggleBtn.classList.toggle("active", on);
    if (!on) {
      stop();
      o.map.setSnowOverlay(null);
      o.onBadges(null);
      reportHeight();
      return;
    }
    reportHeight();
    try {
      await ensureLoaded();
      if (!active) return;
      msg(null);
      o.map.setSnowOverlay({ canvas: painter!.canvas, corners });
      update();
    } catch (e) {
      msg(`Schneeprognose nicht verfügbar: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // --- Knopf auf der Karte -----------------------------------------------------
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "snow-toggle";
  toggleBtn.innerHTML = `<span aria-hidden="true">❄</span> Schneeprognose`;
  toggleBtn.setAttribute("aria-pressed", "false");
  toggleBtn.title = "Neuschnee der nächsten 16 Tage auf der Karte";
  toggleBtn.addEventListener("click", () => setActive(!active));
  const control: IControl = {
    onAdd: () => {
      const el = document.createElement("div");
      el.className = "maplibregl-ctrl snow-ctrl-wrap";
      el.appendChild(toggleBtn);
      return el;
    },
    onRemove: () => toggleBtn.parentElement?.remove(),
  };

  return {
    control,
    setActive,
    get active() {
      return active;
    },
    /** Startort geändert: Text zur Schneefallgrenze neu */
    refresh() {
      if (active) update();
    },
  };
}
