// Ranking der Gebiete nach aktuellen Bedingungen (max. 100 Punkte), zwei Modi:
//                  Tagesausflug   Urlaub
//   Schnee            60 P.        75 P.   Berg 2/3, Tal 1/6, Neuschnee 72 h 1/6
//   Erreichbarkeit    25 P.         5 P.   Fahrzeit (ersatzweise Luftlinie)
//   Wetter            15 P.        20 P.   Wetterlage, Wind, Temperatur am Berg
import type { ResortWeather } from "./weather";

export type RankDay = 0 | 1; // 0 = heute, 1 = morgen
export type RankMode = "tag" | "urlaub";

export interface Score {
  total: number;
  schnee: number;
  erreichbarkeit: number;
  wetter: number;
  schneeBergCm: number | null;
  schneeTalCm: number | null;
  neuschneeCm: number;
}

export const MAXES: Record<RankMode, { schnee: number; erreichbarkeit: number; wetter: number }> = {
  tag: { schnee: 60, erreichbarkeit: 25, wetter: 15 },
  urlaub: { schnee: 75, erreichbarkeit: 5, wetter: 20 },
};
/** Fahrzeit (min) bzw. Luftlinie (km): volle Punkte bis … / null ab … */
const REACH: Record<RankMode, { min: [number, number]; km: [number, number] }> = {
  tag: { min: [30, 240], km: [20, 200] },
  urlaub: { min: [120, 600], km: [100, 800] },
};

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** linear: bei `gut` volle Punkte, bei `schlecht` null */
const lin = (v: number, gut: number, schlecht: number) => clamp01((v - schlecht) / (gut - schlecht));

function wetterlage(code: number | null): number {
  if (code == null) return 0.5;
  if (code <= 1) return 1; // klar
  if (code === 2) return 0.85;
  if (code === 3) return 0.55;
  if (code === 45 || code === 48) return 0.3; // Nebel
  if (code === 71 || code === 77 || code === 85) return 0.7; // leichter Schneefall: Pulver, aber Sicht
  if (code === 73) return 0.5;
  if (code === 75 || code === 86) return 0.35;
  if (code >= 95) return 0;
  return 0.1; // Regen, Niesel, gefrierender Regen
}

export function scoreResort(
  w: ResortWeather,
  reach: { fahrMin: number | null; luftKm: number },
  day: RankDay,
  mode: RankMode = "tag",
): Score {
  const M = MAXES[mode];
  const R = REACH[mode];
  const berg = day === 0 ? w.berg.schneehoeheCm : w.berg.morgen.schneehoeheCm;
  const tal = day === 0 ? w.tal.schneehoeheCm : w.tal.morgen.schneehoeheCm;
  const neu = day === 0 ? w.berg.neuschnee72Cm : w.berg.morgen.neuschnee72Cm;

  // Wurzel-Kurve: die ersten Zentimeter zählen am meisten, ab 150 cm (Berg) bzw. 50 cm (Tal) voll
  const schnee =
    M.schnee *
    ((4 / 6) * Math.sqrt(clamp01((berg ?? 0) / 150)) +
      (1 / 6) * Math.sqrt(clamp01((tal ?? 0) / 50)) +
      (1 / 6) * clamp01(neu / 30));

  const erreichbarkeit =
    M.erreichbarkeit *
    (reach.fahrMin != null ? lin(reach.fahrMin, R.min[0], R.min[1]) : lin(reach.luftKm, R.km[0], R.km[1]));

  const t = w.berg.tage[day];
  const wetter =
    (M.wetter / 15) *
    (t
      ? 8 * wetterlage(t.code) +
        4 * (t.windMaxKmh == null ? 0.5 : lin(t.windMaxKmh, 20, 60)) +
        3 * (t.tMax == null ? 0.5 : lin(t.tMax, 2, 10))
      : 7.5);

  return {
    total: schnee + erreichbarkeit + wetter,
    schnee,
    erreichbarkeit,
    wetter,
    schneeBergCm: berg,
    schneeTalCm: tal,
    neuschneeCm: neu,
  };
}
