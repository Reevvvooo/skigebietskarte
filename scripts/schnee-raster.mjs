// Gebiet der Schneeprognose: ganz Deutschland mit den Mittelgebirgen und der
// gesamte Alpenbogen von Nizza bis Wien. Gemeinsam genutzt von
// schnee-prognose.mjs (Wetterraster) und schnee-hoehen.mjs (Höhenbild).
export const AREA = { west: 5.0, east: 16.55, south: 43.5, north: 52.0 };

/** Wetterraster, etwa 27 km Abstand (0,35° Länge × 0,25° Breite) */
export const GRID = { west: AREA.west, south: AREA.south, dLon: 0.35, dLat: 0.25, nx: 34, ny: 35 };
