// Ranking der Gebiete nach aktuellen Bedingungen (max. 100 Punkte):
//   Schnee         60 P.  liegender Schnee Berg (40) + Tal (10) + Neuschnee 72 h (10)
//   Erreichbarkeit 25 P.  Fahrzeit mit dem Auto, ersatzweise Luftlinie
//   Wetter         15 P.  Wetterlage (8) + Wind (4) + Temperatur (3) am gewählten Tag (Bergstation)
import type { ResortWeather } from "./weather";

export type RankDay = 0 | 1; // 0 = heute, 1 = morgen

export interface Score {
  total: number;
  schnee: number;
  erreichbarkeit: number;
  wetter: number;
  schneeBergCm: number | null;
  schneeTalCm: number | null;
  neuschneeCm: number;
}

export const MAX = { schnee: 60, erreichbarkeit: 25, wetter: 15 };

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
): Score {
  const berg = day === 0 ? w.berg.schneehoeheCm : w.berg.morgen.schneehoeheCm;
  const tal = day === 0 ? w.tal.schneehoeheCm : w.tal.morgen.schneehoeheCm;
  const neu = day === 0 ? w.berg.neuschnee72Cm : w.berg.morgen.neuschnee72Cm;

  // Wurzel-Kurve: die ersten Zentimeter zählen am meisten, ab 150 cm (Berg) bzw. 50 cm (Tal) voll
  const schnee =
    40 * Math.sqrt(clamp01((berg ?? 0) / 150)) +
    10 * Math.sqrt(clamp01((tal ?? 0) / 50)) +
    10 * clamp01(neu / 30);

  const erreichbarkeit =
    25 * (reach.fahrMin != null ? lin(reach.fahrMin, 30, 240) : lin(reach.luftKm, 20, 200));

  const t = w.berg.tage[day];
  const wetter = t
    ? 8 * wetterlage(t.code) +
      4 * (t.windMaxKmh == null ? 0.5 : lin(t.windMaxKmh, 20, 60)) +
      3 * (t.tMax == null ? 0.5 : lin(t.tMax, 2, 10))
    : 7.5;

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
