// Schneeprognose: lädt das Wetterraster (public/schnee/prognose.dat, Open-Meteo)
// und das Höhenbild (public/schnee/hoehen.dat, Mapzen Terrain Tiles) und malt
// daraus den Neuschnee für einen Zeitraum aufs Gelände.
//
// Modell je Rasterpunkt und Stunde: Niederschlag oberhalb der Schneefallgrenze
// fällt als Schnee, darunter als Regen, mit 200 m weichem Übergang. Aus 1 mm
// Niederschlag werden 0,7 cm Schnee (dieselbe Umrechnung wie bei Open-Meteo:
// 7 cm Schnee = 10 mm Wasser). Die Werte gelten je Höhe; das Höhenbild
// entscheidet, welche Höhe an einem Ort gilt. Alles sind Modellwerte.

export const CM_PER_MM = 0.7;
const BAND_M = 100; // halbe Breite des Übergangs Regen/Schnee
const LEVEL_STEP = 200; // Höhenstufen für die Summen
const LEVELS = 26; // 0 … 5000 m

interface ForecastHead {
  start: number;
  hours: number;
  abgerufen: number;
  grid: { west: number; south: number; dLon: number; dLat: number; nx: number; ny: number };
  precipScale: number;
  linieScale: number;
  offsetM: number;
  schneefallgrenzeStunden: number;
}

interface DemHead {
  width: number;
  height: number;
  stepM: number;
  west: number;
  east: number;
  north: number;
  south: number;
}

export interface Forecast {
  /** Beginn der ersten Stunde (ms, UTC) */
  startMs: number;
  hours: number;
  abgerufenMs: number;
  head: ForecastHead;
  /** Niederschlag mm/h [Stunde * n + Punkt] */
  precip: Float32Array;
  /** Schneefallgrenze m [Stunde * n + Punkt] */
  linie: Float32Array;
  n: number;
}

export interface Dem {
  head: DemHead;
  /** Höhe in m je Pixel */
  hoehe: Float32Array;
  corners: [[number, number], [number, number], [number, number], [number, number]];
}

async function readDat(url: string): Promise<{ head: unknown; body: Uint8Array }> {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(res.status === 404 ? "Noch keine Prognosedaten vorhanden" : `HTTP ${res.status}`);
  if (typeof DecompressionStream === "undefined") throw new Error("Dieser Browser kann die Prognosedaten nicht entpacken");
  const stream = res.body!.pipeThrough(new DecompressionStream("gzip"));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  const len = new DataView(buf.buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + len)));
  return { head, body: buf.subarray(4 + len) };
}

const BASE = import.meta.env.BASE_URL;

export async function loadForecast(): Promise<Forecast> {
  const { head, body } = await readDat(`${BASE}schnee/prognose.dat`);
  const h = head as ForecastHead;
  const n = h.grid.nx * h.grid.ny;
  const total = h.hours * n;
  if (body.length < 2 * total) throw new Error("Prognosedatei ist unvollständig");
  const precip = new Float32Array(total);
  const linie = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    precip[i] = body[i] * h.precipScale;
    linie[i] = body[total + i] * h.linieScale;
  }
  return { startMs: h.start * 1000, hours: h.hours, abgerufenMs: h.abgerufen * 1000, head: h, precip, linie, n };
}

export async function loadDem(): Promise<Dem> {
  const { head, body } = await readDat(`${BASE}schnee/hoehen.dat`);
  const h = head as DemHead;
  const hoehe = new Float32Array(h.width * h.height);
  for (let i = 0; i < hoehe.length; i++) hoehe[i] = body[i] * h.stepM;
  return {
    head: h,
    hoehe,
    corners: [
      [h.west, h.north],
      [h.east, h.north],
      [h.east, h.south],
      [h.west, h.south],
    ],
  };
}

/** Anteil Schnee (0–1) bei Höhe z und Schneefallgrenze linie */
export function snowShare(z: number, linie: number): number {
  const t = Math.min(1, Math.max(0, (z - linie + BAND_M) / (2 * BAND_M)));
  return t * t * (3 - 2 * t);
}

/** Bilineare Gewichte eines Ortes im Wetterraster; null außerhalb */
export function gridWeights(f: Forecast, lon: number, lat: number): { i: number[]; w: number[] } | null {
  const g = f.head.grid;
  const gx = (lon - g.west) / g.dLon;
  const gy = (lat - g.south) / g.dLat;
  if (gx < 0 || gy < 0 || gx > g.nx - 1 || gy > g.ny - 1) return null;
  const x0 = Math.min(g.nx - 2, Math.floor(gx));
  const y0 = Math.min(g.ny - 2, Math.floor(gy));
  const fx = gx - x0;
  const fy = gy - y0;
  const p = y0 * g.nx + x0;
  return {
    i: [p, p + 1, p + g.nx, p + g.nx + 1],
    w: [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy],
  };
}

/** Neuschnee in cm an einem Ort und in einer Höhe für die Stunden [from, to) */
export function snowAt(f: Forecast, lon: number, lat: number, z: number, from: number, to: number): number | null {
  const gw = gridWeights(f, lon, lat);
  if (!gw) return null;
  let cm = 0;
  for (let t = Math.max(0, from); t < Math.min(f.hours, to); t++) {
    let p = 0;
    let l = 0;
    for (let k = 0; k < 4; k++) {
      p += gw.w[k] * f.precip[t * f.n + gw.i[k]];
      l += gw.w[k] * f.linie[t * f.n + gw.i[k]];
    }
    if (p > 0) cm += p * snowShare(z, l) * CM_PER_MM;
  }
  return cm;
}

/** Schneefallgrenze (m) an einem Ort zur Stunde t */
export function snowLineAt(f: Forecast, lon: number, lat: number, t: number): number | null {
  const gw = gridWeights(f, lon, lat);
  if (!gw) return null;
  const h = Math.max(0, Math.min(f.hours - 1, t));
  let l = 0;
  for (let k = 0; k < 4; k++) l += gw.w[k] * f.linie[h * f.n + gw.i[k]];
  return l;
}

// ---------------------------------------------------------------------------
// Farben: Neuschnee in cm → Farbe. Hellblau bei wenig Schnee, über Blau und
// Violett bis Pink bei sehr viel.
export const SNOW_STOPS: [number, [number, number, number]][] = [
  [1, [200, 228, 255]],
  [5, [128, 190, 255]],
  [15, [56, 120, 240]],
  [30, [70, 60, 200]],
  [60, [140, 40, 190]],
  [100, [215, 40, 150]],
  [150, [255, 90, 120]],
];
const RAIN_RGB: [number, number, number] = [70, 190, 110];
const LUT_STEP = 4; // Einträge pro cm
const LUT_MAX = 160;

function buildLut(): Uint8ClampedArray {
  const lut = new Uint8ClampedArray((LUT_MAX * LUT_STEP + 1) * 4);
  for (let k = 0; k <= LUT_MAX * LUT_STEP; k++) {
    const cm = k / LUT_STEP;
    let rgb = SNOW_STOPS[0][1];
    for (let s = 1; s < SNOW_STOPS.length; s++) {
      const [c1, a] = SNOW_STOPS[s - 1];
      const [c2, b] = SNOW_STOPS[s];
      if (cm <= c1) break;
      const t = Math.min(1, (cm - c1) / (c2 - c1));
      rgb = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
    // ab 0,5 cm sichtbar, ab 3 cm fast deckend
    const tA = Math.min(1, Math.max(0, (cm - 0.5) / 2.5));
    lut[k * 4] = rgb[0];
    lut[k * 4 + 1] = rgb[1];
    lut[k * 4 + 2] = rgb[2];
    lut[k * 4 + 3] = Math.round(255 * 0.82 * tA * tA * (3 - 2 * tA));
  }
  return lut;
}

// ---------------------------------------------------------------------------

export interface SnowWindow {
  /** Summe ab Stunde from (inklusive) bis Stunde to (exklusive) */
  from: number;
  to: number;
  /** Stunde, deren gerade fallender Niederschlag als Schleier gezeigt wird; null = keiner */
  now: number | null;
}

/** Malt die Schneeprognose in ein Canvas im Raster des Höhenbilds */
export class SnowPainter {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private f: Forecast;
  private dem: Dem;
  private scale: number;
  private w: number;
  private h: number;
  /** je Pixel: Index des Rasterpunkts links unten, Gewichte, Höhenstufe */
  private pIdx: Int32Array;
  private pFx: Float32Array;
  private pFy: Float32Array;
  private pZ: Float32Array;
  private lut = buildLut();
  /** Summen je Höhenstufe und Rasterpunkt [Stufe * n + Punkt] */
  private acc: Float32Array;
  private accFrom = -1;
  private accTo = -1;

  constructor(f: Forecast, dem: Dem, opts: { scale?: number } = {}) {
    this.f = f;
    this.dem = dem;
    this.scale = opts.scale ?? 1;
    this.w = Math.round(dem.head.width / this.scale);
    this.h = Math.round(dem.head.height / this.scale);
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.ctx = this.canvas.getContext("2d")!;
    this.img = this.ctx.createImageData(this.w, this.h);
    this.acc = new Float32Array(LEVELS * f.n);
    const np = this.w * this.h;
    this.pIdx = new Int32Array(np);
    this.pFx = new Float32Array(np);
    this.pFy = new Float32Array(np);
    this.pZ = new Float32Array(np);
    this.precompute();
  }

  private precompute() {
    const { head, hoehe } = this.dem;
    const g = this.f.head.grid;
    const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const mN = merc(head.north);
    const mS = merc(head.south);
    for (let y = 0; y < this.h; y++) {
      const m = mN + ((y + 0.5) / this.h) * (mS - mN);
      const lat = (Math.atan(Math.sinh(m)) * 180) / Math.PI;
      const gy = Math.min(g.ny - 1.0001, Math.max(0, (lat - g.south) / g.dLat));
      const y0 = Math.floor(gy);
      const dy = Math.min(head.height - 1, Math.floor(((y + 0.5) / this.h) * head.height));
      for (let x = 0; x < this.w; x++) {
        const lon = head.west + ((x + 0.5) / this.w) * (head.east - head.west);
        const gx = Math.min(g.nx - 1.0001, Math.max(0, (lon - g.west) / g.dLon));
        const x0 = Math.floor(gx);
        const k = y * this.w + x;
        this.pIdx[k] = y0 * g.nx + x0;
        this.pFx[k] = gx - x0;
        this.pFy[k] = gy - y0;
        const dx = Math.min(head.width - 1, Math.floor(((x + 0.5) / this.w) * head.width));
        // gröberes Bild: höchsten Wert des Blocks nehmen, damit Gipfel nicht absaufen
        let z = hoehe[dy * head.width + dx];
        if (this.scale > 1) {
          for (let yy = 0; yy < this.scale; yy++)
            for (let xx = 0; xx < this.scale; xx++) {
              const sy = Math.min(head.height - 1, y * this.scale + yy);
              const sx = Math.min(head.width - 1, x * this.scale + xx);
              z = Math.max(z, hoehe[sy * head.width + sx]);
            }
        }
        this.pZ[k] = Math.min((LEVELS - 1) * LEVEL_STEP - 0.01, z) / LEVEL_STEP;
      }
    }
  }

  /** Summen je Höhenstufe für [from, to) bereitstellen, wenn möglich schrittweise */
  private accumulate(from: number, to: number) {
    const f = this.f;
    const n = f.n;
    const add = (a: number, b: number, sign: number) => {
      for (let t = a; t < b; t++) {
        const off = t * n;
        for (let p = 0; p < n; p++) {
          const pr = f.precip[off + p];
          if (pr <= 0) continue;
          const l = f.linie[off + p];
          const cm = pr * CM_PER_MM * sign;
          for (let lv = 0; lv < LEVELS; lv++) {
            const s = snowShare(lv * LEVEL_STEP, l);
            if (s > 0) this.acc[lv * n + p] += cm * s;
          }
        }
      }
    };
    if (from === this.accFrom && to >= this.accTo && this.accTo >= 0) add(this.accTo, to, 1);
    else if (from === this.accFrom && to < this.accTo && this.accTo - to < to - from) add(to, this.accTo, -1);
    else {
      this.acc.fill(0);
      add(from, to, 1);
    }
    this.accFrom = from;
    this.accTo = to;
  }

  render(win: SnowWindow) {
    const f = this.f;
    const from = Math.max(0, Math.min(f.hours, win.from));
    const to = Math.max(from, Math.min(f.hours, win.to));
    this.accumulate(from, to);
    const n = f.n;
    const nx = f.head.grid.nx;
    const acc = this.acc;
    const lut = this.lut;
    const d = this.img.data;
    const nowOff = win.now == null ? -1 : Math.max(0, Math.min(f.hours - 1, win.now)) * n;
    const maxK = LUT_MAX * LUT_STEP;
    for (let k = 0, o = 0; k < this.pIdx.length; k++, o += 4) {
      const p = this.pIdx[k];
      const fx = this.pFx[k];
      const fy = this.pFy[k];
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      const zl = this.pZ[k];
      const l0 = zl | 0;
      const lf = zl - l0;
      const a0 = l0 * n + p;
      const a1 = a0 + n;
      const v0 = acc[a0] * w00 + acc[a0 + 1] * w10 + acc[a0 + nx] * w01 + acc[a0 + nx + 1] * w11;
      const v1 = acc[a1] * w00 + acc[a1 + 1] * w10 + acc[a1 + nx] * w01 + acc[a1 + nx + 1] * w11;
      const cm = v0 + (v1 - v0) * lf;
      const li = Math.min(maxK, Math.round(cm * LUT_STEP)) * 4;
      let r = lut[li];
      let g = lut[li + 1];
      let b = lut[li + 2];
      let a = lut[li + 3] / 255;

      if (nowOff >= 0) {
        const q = nowOff + p;
        const pr = f.precip[q] * w00 + f.precip[q + 1] * w10 + f.precip[q + nx] * w01 + f.precip[q + nx + 1] * w11;
        if (pr > 0.05) {
          const ln = f.linie[q] * w00 + f.linie[q + 1] * w10 + f.linie[q + nx] * w01 + f.linie[q + nx + 1] * w11;
          const s = snowShare(zl * LEVEL_STEP, ln);
          const rain = Math.min(1, (pr * (1 - s)) / 1.5) * 0.6;
          const fall = Math.min(1, (pr * s) / 0.8) * 0.5;
          // Regen grün darunter, fallender Schnee als weißer Schleier darüber
          if (rain > 0) {
            const na = rain + a * (1 - rain);
            r = (RAIN_RGB[0] * rain + r * a * (1 - rain)) / na;
            g = (RAIN_RGB[1] * rain + g * a * (1 - rain)) / na;
            b = (RAIN_RGB[2] * rain + b * a * (1 - rain)) / na;
            a = na;
          }
          if (fall > 0) {
            const na = fall + a * (1 - fall);
            r = (255 * fall + r * a * (1 - fall)) / na;
            g = (255 * fall + g * a * (1 - fall)) / na;
            b = (255 * fall + b * a * (1 - fall)) / na;
            a = na;
          }
        }
      }
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = b;
      d[o + 3] = a * 255;
    }
    this.ctx.putImageData(this.img, 0, 0);
  }
}
