// Schaltflächen auf der Karte: 3D/2D-Umschalter und Ebenen-Auswahl
// (Satellit, OpenSnowMap, selbst gezeichnete Pisten), dazu ein kleiner Hinweis.
import type { IControl } from "maplibre-gl";
import type { PisteMode, PisteStatus } from "./map";

interface Opts {
  view3d: boolean;
  pisten: PisteMode;
  onView3d: (v: boolean) => void;
  onPisten: (m: PisteMode) => void;
}

const THUMB: Record<PisteMode, string> = {
  aus: `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#4d6b3c"/><path d="M0 28 L12 14 L20 22 L28 8 L40 24 L40 40 L0 40Z" fill="#8a7d63"/><path d="M24 13 L28 8 L32 13 L30 12 L28 14 L26 12Z" fill="#f4f6f8"/></svg>`,
  opensnowmap: `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#f3f5f2"/><path d="M6 6 C14 14 10 24 18 34" stroke="#1f6fe0" stroke-width="3" fill="none"/><path d="M20 4 C26 14 22 22 30 36" stroke="#e0302b" stroke-width="3" fill="none"/><path d="M34 6 L28 20" stroke="#111" stroke-width="3"/><path d="M4 30 L36 12" stroke="#262a33" stroke-width="1.2" stroke-dasharray="3 2"/></svg>`,
  eigen: `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#4d6b3c"/><path d="M0 28 L12 14 L20 22 L28 8 L40 24 L40 40 L0 40Z" fill="#8a7d63"/><path d="M8 8 C14 16 10 24 16 36" stroke="#fff" stroke-width="5" fill="none"/><path d="M8 8 C14 16 10 24 16 36" stroke="#1f6fe0" stroke-width="3" fill="none"/><path d="M24 6 C28 16 24 24 32 36" stroke="#fff" stroke-width="5" fill="none"/><path d="M24 6 C28 16 24 24 32 36" stroke="#e0302b" stroke-width="3" fill="none"/></svg>`,
};
const NAME: Record<PisteMode, string> = {
  aus: "Satellit",
  opensnowmap: "Pistenkarte (OpenSnowMap)",
  eigen: "Pisten & Lifte (gezeichnet)",
};
const SHORT: Record<PisteMode, string> = { aus: "Satellit", opensnowmap: "Pistenkarte", eigen: "Pisten" };

export class ViewControls implements IControl {
  private el = document.createElement("div");
  private view3d: boolean;
  private pisten: PisteMode;
  private status: PisteStatus = "idle";
  private opts: Opts;

  constructor(opts: Opts) {
    this.opts = opts;
    this.view3d = opts.view3d;
    this.pisten = opts.pisten;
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
        ${(Object.keys(NAME) as PisteMode[])
          .map(
            (m) =>
              `<button type="button" role="menuitemradio" data-pisten="${m}"><span class="layer-thumb">${THUMB[m]}</span><span>${NAME[m]}</span></button>`,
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
    this.el.querySelector(".layer-btn .layer-thumb")!.innerHTML = THUMB[this.pisten];
    this.el.querySelector(".layer-btn .layer-name")!.textContent = SHORT[this.pisten];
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
