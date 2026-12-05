// Kleine Länderflaggen als Inline-SVG (Flaggen-Emojis zeigt Windows nicht an).
import type { Resort } from "./types";

type Land = Resort["land"];

export const LAND_NAME: Record<Land, string> = {
  DE: "Deutschland",
  AT: "Österreich",
  CH: "Schweiz",
  LI: "Liechtenstein",
  FR: "Frankreich",
  IT: "Italien",
};

const h3 = (a: string, b: string, c: string) =>
  `<rect width="24" height="6" fill="${a}"/><rect y="6" width="24" height="6" fill="${b}"/><rect y="12" width="24" height="6" fill="${c}"/>`;
const v3 = (a: string, b: string, c: string) =>
  `<rect width="8" height="18" fill="${a}"/><rect x="8" width="8" height="18" fill="${b}"/><rect x="16" width="8" height="18" fill="${c}"/>`;

const SHAPES: Record<Land, string> = {
  DE: h3("#000", "#dd0000", "#ffce00"),
  AT: h3("#ed2939", "#fff", "#ed2939"),
  FR: v3("#0055a4", "#fff", "#ef4135"),
  IT: v3("#009246", "#fff", "#ce2b37"),
  // Schweiz: rot mit weißem Kreuz (im 24×18-Rahmen zentriert)
  CH: `<rect width="24" height="18" fill="#da291c"/><rect x="10" y="3.5" width="4" height="11" fill="#fff"/><rect x="6.5" y="7" width="11" height="4" fill="#fff"/>`,
  // Liechtenstein: blau/rot, Krone vereinfacht
  LI: `<rect width="24" height="9" fill="#002b7f"/><rect y="9" width="24" height="9" fill="#ce1126"/><path d="M4 6.5h5l.6-3-1.6 1.2L7.2 2.6 6.4 4.7 4.8 3.5z" fill="#ffd83d"/>`,
};

/** Flagge als HTML (dekorativ, der Ländername steht im title) */
export function flagHtml(land: Land, extraClass = ""): string {
  return `<svg class="flag${extraClass ? " " + extraClass : ""}" viewBox="0 0 24 18" role="img" aria-label="${LAND_NAME[land]}"><title>${LAND_NAME[land]}</title>${SHAPES[land]}</svg>`;
}
