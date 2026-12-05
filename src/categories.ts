// Einteilung nach Pistenlänge (Pinfarbe) und Höhe des höchsten Punkts (Filter)

export interface Tier {
  id: string;
  label: string;
  min: number;
  max: number; // exklusiv
}

export interface ColorTier extends Tier {
  color: string;
}

export const PISTEN_TIERS: ColorTier[] = [
  { id: "p1", label: "unter 30 km", min: 0, max: 30, color: "#c6dbef" },
  { id: "p2", label: "30–79 km", min: 30, max: 80, color: "#6baed6" },
  { id: "p3", label: "80–199 km", min: 80, max: 200, color: "#2171b5" },
  { id: "p4", label: "ab 200 km", min: 200, max: Infinity, color: "#08306b" },
];

export const HOEHEN_TIERS: Tier[] = [
  { id: "h1", label: "unter 1.800 m", min: 0, max: 1800 },
  { id: "h2", label: "1.800–2.199 m", min: 1800, max: 2200 },
  { id: "h3", label: "2.200–2.599 m", min: 2200, max: 2600 },
  { id: "h4", label: "ab 2.600 m", min: 2600, max: Infinity },
];

export function tierFor<T extends Tier>(tiers: T[], value: number): T {
  return tiers.find((t) => value >= t.min && value < t.max) ?? tiers[tiers.length - 1];
}

/** Luftlinie in km (Haversine) */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const fmtInt = (n: number) => n.toLocaleString("de-DE");
