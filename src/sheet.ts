// Wischbares Bottom Sheet für das Infopanel auf dem Handy.
// Stufen: "peek" (Name, Anfahrt, Ranking-Platz), "full" (alles, scrollbar), "closed".
// Wischen am Griff/Kopf jederzeit; in "peek" überall; in "full" nach unten,
// wenn der Inhalt ganz oben ist. Auf dem Desktop ist das Sheet inaktiv.

export type SheetState = "closed" | "peek" | "full";

const TOP_GAP = 56; // so viel Karte bleibt in "full" oben sichtbar
const FLICK = 0.45; // px/ms

export interface Sheet {
  readonly active: boolean;
  readonly state: SheetState;
  open(state?: SheetState): void;
  /** Wegfahren ohne Rückmeldung an onSwipeAway (das Wischen meldet sich selbst) */
  close(): void;
  /** Nach unten wegfahren, ohne die Auswahl zu schließen (Einklappen) */
  hide(): void;
  /** Peek-Höhe neu messen (nach Inhaltsänderung) */
  refresh(): void;
}

export function createSheet(
  el: HTMLElement,
  opts: { isActive: () => boolean; onChange: (state: SheetState, visiblePx: number) => void; onSwipeAway: () => void },
): Sheet {
  let state: SheetState = "closed";
  let peekPx = 240;

  const H = () => window.innerHeight - TOP_GAP;
  const offsetFor = (s: SheetState) => (s === "full" ? 0 : s === "peek" ? Math.max(0, H() - peekPx) : H() + 20);
  const visibleFor = (s: SheetState) => (s === "closed" ? 0 : s === "full" ? Math.min(peekPx, H()) : peekPx);

  function measurePeek() {
    const marker = el.querySelector<HTMLElement>(".peek-end");
    const h = marker ? marker.offsetTop + 10 : 240;
    peekPx = Math.round(Math.min(Math.max(h, 170), window.innerHeight * 0.48));
  }

  function apply(s: SheetState, animate = true) {
    state = s;
    el.style.transition = animate ? "" : "none";
    el.style.transform = `translateY(${offsetFor(s)}px)`;
    el.dataset.sheet = s;
    if (s !== "full") el.scrollTop = 0;
    opts.onChange(s, visibleFor(s));
  }

  // --- Ziehen ----------------------------------------------------------
  let drag: { startY: number; startOff: number; lastY: number; lastT: number; v: number; moved: boolean } | null = null;

  const begin = (y: number) => {
    drag = { startY: y, startOff: offsetFor(state), lastY: y, lastT: performance.now(), v: 0, moved: false };
  };
  const move = (y: number) => {
    if (!drag) return;
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    drag.v = 0.7 * drag.v + 0.3 * ((y - drag.lastY) / dt);
    drag.lastY = y;
    drag.lastT = now;
    const off = Math.min(Math.max(drag.startOff + (y - drag.startY), 0), H() + 20);
    if (Math.abs(y - drag.startY) > 4) drag.moved = true;
    el.style.transition = "none";
    el.style.transform = `translateY(${off}px)`;
  };
  const end = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) {
      el.style.transition = "";
      return;
    }
    const off = d.startOff + (d.lastY - d.startY);
    let target: SheetState;
    if (d.v > FLICK) target = state === "full" && off < offsetFor("peek") ? "peek" : "closed";
    else if (d.v < -FLICK) target = "full";
    else if (off > offsetFor("peek") + 70) target = "closed";
    else target = off < offsetFor("peek") / 2 ? "full" : "peek";
    if (target === "closed") {
      apply("closed");
      opts.onSwipeAway();
    } else apply(target);
  };

  const inGrip = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.(".sheet-handle, .panel-head");

  // Pointer: Griff/Kopf immer, ganzes Sheet in "peek"
  el.addEventListener("pointerdown", (e) => {
    if (!opts.isActive() || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("a, button:not(.sheet-handle)")) return;
    if (!(inGrip(e.target) || state === "peek")) return;
    begin(e.clientY);
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* Zeiger schon weg */
    }
  });
  el.addEventListener("pointermove", (e) => drag && move(e.clientY));
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);

  // Touch: in "full" vom Inhalt aus nach unten ziehen, wenn ganz oben gescrollt
  let touchStartY = 0;
  let touchArmed = false;
  el.addEventListener(
    "touchstart",
    (e) => {
      touchArmed = opts.isActive() && state === "full" && !inGrip(e.target) && el.scrollTop <= 0;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true },
  );
  el.addEventListener(
    "touchmove",
    (e) => {
      if (!touchArmed) return;
      const y = e.touches[0].clientY;
      if (!drag) {
        if (y - touchStartY > 6 && el.scrollTop <= 0) begin(touchStartY);
        else if (touchStartY - y > 6) {
          touchArmed = false; // nach oben: normal scrollen
          return;
        } else return;
      }
      e.preventDefault();
      move(y);
    },
    { passive: false },
  );
  el.addEventListener("touchend", () => {
    if (touchArmed) end();
    touchArmed = false;
  });

  // Tippen auf den Griff: zwischen peek und full wechseln
  el.addEventListener("click", (e) => {
    if (!opts.isActive()) return;
    if ((e.target as HTMLElement).closest(".sheet-handle")) apply(state === "full" ? "peek" : "full");
  });

  window.addEventListener("resize", () => {
    if (!opts.isActive()) {
      el.style.transform = "";
      return;
    }
    if (state !== "closed") {
      measurePeek();
      apply(state, false);
    }
  });

  return {
    get active() {
      return opts.isActive();
    },
    get state() {
      return state;
    },
    open(s = "peek") {
      if (!opts.isActive()) return;
      measurePeek();
      if (state === "closed") {
        // von unten hereinfahren
        apply("closed", false);
        void el.offsetHeight;
      }
      apply(s);
    },
    close() {
      if (!opts.isActive()) return;
      apply("closed");
    },
    hide() {
      if (!opts.isActive()) return;
      apply("closed");
    },
    refresh() {
      if (!opts.isActive() || state === "closed") return;
      const before = peekPx;
      measurePeek();
      if (peekPx !== before && state === "peek") apply("peek");
    },
  };
}
