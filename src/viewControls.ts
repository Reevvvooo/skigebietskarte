// Schaltflächen auf der Karte: 3D/2D-Umschalter und Ebenen-Auswahl mit zwei
// frei kombinierbaren Bereichen (Hintergrund und Pisten), dazu ein kleiner Hinweis.
import type { IControl } from "maplibre-gl";
import type { BaseMode, PisteMode, PisteStatus } from "./map";
import pistenStand from "./data/pisten-stand.json";

const STAND = pistenStand.stand ? pistenStand.stand.split("-").reverse().join(".") : "";

interface Opts {
  view3d: boolean;
  pisten: PisteMode;
  basis: BaseMode;
  onView3d: (v: boolean) => void;
  onPisten: (m: PisteMode) => void;
  onBasis: (b: BaseMode) => void;
}

const SAT_THUMB = `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#4d6b3c"/><path d="M0 28 L12 14 L20 22 L28 8 L40 24 L40 40 L0 40Z" fill="#8a7d63"/><path d="M24 13 L28 8 L32 13 L30 12 L28 14 L26 12Z" fill="#f4f6f8"/></svg>`;

const BASE_THUMB: Record<BaseMode, string> = {
  satellit: SAT_THUMB,
  karte: `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#f2efe9"/><path d="M0 0 H16 V14 H0Z" fill="#d8e8c8"/><path d="M26 26 H40 V40 H26Z" fill="#d8e8c8"/><path d="M-2 30 C10 26 14 34 24 30 S36 22 42 24" stroke="#9cc3e6" stroke-width="3" fill="none"/><path d="M0 22 L40 16" stroke="#fff" stroke-width="5"/><path d="M0 22 L40 16" stroke="#f6c96b" stroke-width="3"/><path d="M22 0 L18 40" stroke="#fff" stroke-width="3"/><circle cx="30" cy="9" r="2.5" fill="#6b6f78"/></svg>`,
  topo: `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#eef0e2"/><g fill="none" stroke="#b58a5a" stroke-width="1.1"><ellipse cx="24" cy="16" rx="5" ry="3.5"/><ellipse cx="24" cy="17" rx="10" ry="7.5"/><ellipse cx="23" cy="18" rx="15" ry="12"/><ellipse cx="22" cy="20" rx="21" ry="17"/></g><path d="M0 36 C12 32 20 38 40 30" stroke="#7fb0de" stroke-width="2" fill="none"/></svg>`,
};
const BASE_NAME: Record<BaseMode, string> = { satellit: "Satellit", karte: "Karte", topo: "Topo" };
const BASE_INFO: Record<BaseMode, string> = {
  satellit: "Satellitenbild (Sentinel-2)",
  karte: "Straßen, Orte, Wege",
  topo: "Höhenlinien, Gipfel, Hütten",
};

const THUMB: Record<PisteMode, string> = {
  aus: `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#e6e9ee"/><circle cx="20" cy="20" r="10" stroke="#8a8f98" stroke-width="3" fill="none"/><path d="M13 27 L27 13" stroke="#8a8f98" stroke-width="3"/></svg>`,
  opensnowmap: `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#f3f5f2"/><path d="M6 6 C14 14 10 24 18 34" stroke="#1f6fe0" stroke-width="3" fill="none"/><path d="M20 4 C26 14 22 22 30 36" stroke="#e0302b" stroke-width="3" fill="none"/><path d="M34 6 L28 20" stroke="#111" stroke-width="3"/><path d="M4 30 L36 12" stroke="#262a33" stroke-width="1.2" stroke-dasharray="3 2"/></svg>`,
  eigen: `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#4d6b3c"/><path d="M0 28 L12 14 L20 22 L28 8 L40 24 L40 40 L0 40Z" fill="#8a7d63"/><path d="M8 8 C14 16 10 24 16 36" stroke="#fff" stroke-width="5" fill="none"/><path d="M8 8 C14 16 10 24 16 36" stroke="#1f6fe0" stroke-width="3" fill="none"/><path d="M24 6 C28 16 24 24 32 36" stroke="#fff" stroke-width="5" fill="none"/><path d="M24 6 C28 16 24 24 32 36" stroke="#e0302b" stroke-width="3" fill="none"/></svg>`,
};
const NAME: Record<PisteMode, string> = {
  aus: "Keine Pisten",
  opensnowmap: "Pistenkarte (OpenSnowMap)",
  eigen: "Pisten & Lifte (gezeichnet)",
};
/** Kurzinfo unter jedem Eintrag: woher die Daten kommen und wie aktuell sie sind */
const INFO: Record<PisteMode, { badge?: string; badgeClass?: string; text: string }> = {
  aus: { text: "Nur der gewählte Hintergrund" },
  opensnowmap: {
    badge: "Live",
    badgeClass: "live",
    text: "Laufend aus OpenStreetMap aktualisiert, mit Rodel- und Wanderwegen. Am besten in 2D lesbar.",
  },
  eigen: {
    badge: STAND ? `Stand ${STAND}` : "Feste Daten",
    badgeClass: "fix",
    text: "Einmalig importiert, wird nicht live aktualisiert. Dafür schnell und in 3D gut lesbar.",
  },
};

export class ViewControls implements IControl {
  private el = document.createElement("div");
  private view3d: boolean;
  private pisten: PisteMode;
  private basis: BaseMode;
  private status: PisteStatus = "idle";
  private opts: Opts;

  constructor(opts: Opts) {
    this.opts = opts;
    this.view3d = opts.view3d;
    this.pisten = opts.pisten;
    this.basis = opts.basis;
    this.el.className = "maplibregl-ctrl view-ctrl";
    this.el.innerHTML = `
      <div class="seg dim-seg" role="group" aria-label="Ansicht">
        <button type="button" data-dim="3d">3D</button>
        <button type="button" data-dim="2d">2D</button>
      </div>
      <button type="button" class="layer-btn" aria-haspopup="true" aria-expanded="false" aria-label="Kartenebene wählen">
        <span class="layer-thumb"></span><span class="layer-name"></span>
      </button>
      <div class="layer-menu" role="menu" hidden>
        <div class="layer-head">Hintergrund</div>
        <div class="base-grid">
          ${(Object.keys(BASE_NAME) as BaseMode[])
            .map(
              (b) =>
                `<button type="button" role="menuitemradio" data-basis="${b}" title="${BASE_INFO[b]}">
                  <span class="layer-thumb">${BASE_THUMB[b]}</span>
                  <span class="base-name">${BASE_NAME[b]}</span>
                </button>`,
            )
            .join("")}
        </div>
        <div class="layer-head">Pisten</div>
        ${(Object.keys(NAME) as PisteMode[])
          .map(
            (m) =>
              `<button type="button" role="menuitemradio" data-pisten="${m}">
                <span class="layer-thumb">${THUMB[m]}</span>
                <span class="layer-text">
                  <span class="layer-title">${NAME[m]}${INFO[m].badge ? ` <span class="layer-badge ${INFO[m].badgeClass}">${INFO[m].badge}</span>` : ""}</span>
                  <span class="layer-info">${INFO[m].text}</span>
                </span>
              </button>`,
          )
          .join("")}
      </div>
      <div class="piste-hint" hidden></div>`;
    this.el.addEventListener("click", (ev) => {
      const b = (ev.target as HTMLElement).closest("button");
      if (!b) return;
      if (b.dataset.dim) {
        const v = b.dataset.dim === "3d";
        if (v !== this.view3d) {
          this.view3d = v;
          this.opts.onView3d(v);
          this.render();
        }
      } else if (b.classList.contains("layer-btn")) {
        this.toggleMenu();
      } else if (b.dataset.basis) {
        this.basis = b.dataset.basis as BaseMode;
        this.opts.onBasis(this.basis);
        this.toggleMenu(false);
        this.render();
      } else if (b.dataset.pisten) {
        this.pisten = b.dataset.pisten as PisteMode;
        this.opts.onPisten(this.pisten);
        this.toggleMenu(false);
        this.render();
      }
    });
    // Menü schließen, wenn außerhalb getippt wird
    document.addEventListener("pointerdown", (ev) => {
      if (!this.el.contains(ev.target as Node)) this.toggleMenu(false);
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") this.toggleMenu(false);
    });
    this.render();
  }

  onAdd() {
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }

  setStatus(s: PisteStatus) {
    this.status = s;
    this.renderHint();
  }

  private toggleMenu(open?: boolean) {
    const menu = this.el.querySelector<HTMLElement>(".layer-menu")!;
    const btn = this.el.querySelector<HTMLElement>(".layer-btn")!;
    const o = open ?? menu.hidden;
    menu.hidden = !o;
    btn.setAttribute("aria-expanded", String(o));
  }

  private render() {
    this.el.querySelectorAll<HTMLButtonElement>("[data-dim]").forEach((b) => {
      const on = (b.dataset.dim === "3d") === this.view3d;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    // Knopf zeigt den Hintergrund, aktive Pisten als kleines Abzeichen in der Ecke
    const mini = this.pisten === "aus" ? "" : `<span class="layer-mini">${THUMB[this.pisten]}</span>`;
    this.el.querySelector(".layer-btn .layer-thumb")!.innerHTML = BASE_THUMB[this.basis] + mini;
    this.el.querySelector(".layer-btn .layer-name")!.textContent =
      BASE_NAME[this.basis] + (this.pisten === "aus" ? "" : " + Pisten");
    this.el.querySelectorAll<HTMLButtonElement>("[data-basis]").forEach((b) => {
      const on = b.dataset.basis === this.basis;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
    });
    this.el.querySelectorAll<HTMLButtonElement>("[data-pisten]").forEach((b) => {
      const on = b.dataset.pisten === this.pisten;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
    });
    this.renderHint();
  }

  private renderHint() {
    const h = this.el.querySelector<HTMLElement>(".piste-hint")!;
    let text = "";
    if (this.pisten !== "aus") {
      if (this.status === "zoom") text = "Für Pisten näher an ein Skigebiet heranzoomen";
      else if (this.status === "loading") text = "Pisten werden geladen …";
      else if (this.status === "error") text = "Pisten konnten nicht geladen werden, später erneut versuchen";
      else if (this.status === "none") text = "Hier sind keine gezeichneten Pisten hinterlegt";
      else if (this.pisten === "opensnowmap" && this.view3d) text = "Tipp: In 2D ist die Pistenkarte besser lesbar";
    }
    h.textContent = text;
    h.hidden = !text;
    h.classList.toggle("warn", this.status === "error");
  }
}
