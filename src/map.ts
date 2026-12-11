// Kartenschicht. Alles Engine-spezifische (MapLibre) liegt hier, damit sich
// später eine Cesium-/Google-3D-Tiles-Variante dahinter austauschen lässt.
//
// Performance: Pins und Namen sind GPU-Ebenen (circle/symbol) statt HTML-Marker.
// Auf Handys wird mit geringerer Pixeldichte, gröberem Höhenmodell, ohne
// Schattierung und mit flacherer Neigung gerendert.
import maplibregl, { type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { loadAround, type PisteStatus } from "./pistes";

const SATELLIT_URL =
  "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg";
const TERRAIN_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const GLYPHS_URL = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const OPENSNOWMAP_URL = "https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png";
const KARTE_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const TOPO_URLS = ["a", "b", "c"].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`);

const ATTR_SAT =
  '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless – s2maps.eu</a> von EOX IT Services GmbH (enthält modifizierte Copernicus-Sentinel-Daten 2020)';
const ATTR_TERRAIN =
  'Höhendaten: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen Terrain Tiles (AWS)</a>';

const ATTR_KARTE =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Daten von <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const ATTR_TOPO =
  'Kartendaten: © <a href="https://openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a>, SRTM | Kartendarstellung: © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC-BY-SA</a>)';

const ATTR_OPENSNOWMAP =
  'Pisten: <a href="https://www.opensnowmap.org" target="_blank" rel="noopener">OpenSnowMap.org</a>, Daten © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a> (ODbL)';
const ATTR_PISTEN_OSM =
  'Pisten &amp; Lifte: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a> (ODbL), importiert über den Pisten-Auszug von <a href="https://www.opensnowmap.org" target="_blank" rel="noopener">OpenSnowMap.org</a> bzw. die <a href="https://overpass-api.de" target="_blank" rel="noopener">Overpass API</a>';

/** Ab dieser Zoomstufe werden Pisten gezeigt bzw. geladen */
export const PISTEN_MINZOOM_TILES = 10;
export const PISTEN_MINZOOM_EIGEN = 11;

export type PisteMode = "aus" | "opensnowmap" | "eigen";
export type BaseMode = "satellit" | "karte" | "topo";
export type { PisteStatus };

const TERRAIN_SPEC = Object.freeze({ source: "terrain", exaggeration: 1.3 });

export const IS_MOBILE = window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;

function buildStyle(mobile: boolean, view3d: boolean, base: BaseMode): StyleSpecification {
  const show = (on: boolean) => ({ visibility: on ? ("visible" as const) : ("none" as const) });
  return {
    version: 8,
    glyphs: GLYPHS_URL,
    sources: {
      satellit: { type: "raster", tiles: [SATELLIT_URL], tileSize: 256, maxzoom: 15, attribution: ATTR_SAT },
      topo: { type: "raster", tiles: TOPO_URLS, tileSize: 256, maxzoom: 17, attribution: ATTR_TOPO },
      // Mobil: 512er-Kacheln bis Zoom 12 -> etwa ein Viertel der Höhenkacheln.
      // Höhere Stufen als 13 lassen das 3D-Gelände beim Hineinzoomen (ab etwa Zoom 15)
      // ausfallen: die Karte bleibt dann weiß. Darüber wird das Höhenmodell gestreckt.
      terrain: {
        type: "raster-dem",
        tiles: [TERRAIN_URL],
        tileSize: mobile ? 512 : 256,
        maxzoom: mobile ? 12 : 13,
        encoding: "terrarium",
        attribution: ATTR_TERRAIN,
      },
      ...(mobile
        ? {}
        : {
            hillshade: {
              type: "raster-dem" as const,
              tiles: [TERRAIN_URL],
              tileSize: 256,
              maxzoom: 15,
              encoding: "terrarium" as const,
            },
          }),
      opensnowmap: {
        type: "raster",
        tiles: [OPENSNOWMAP_URL],
        tileSize: 256,
        maxzoom: 18,
        attribution: ATTR_OPENSNOWMAP,
      },
    },
    layers: [
      // Hintergrund für "Karte": sonst bleibt bis zum Laden der Vektorkarte alles leer
      { id: "karte-hintergrund", type: "background", layout: show(base === "karte"), paint: { "background-color": "#f8f4f0" } },
      { id: "satellit", type: "raster", source: "satellit", layout: show(base === "satellit"), paint: { "raster-fade-duration": 0 } },
      { id: "topo", type: "raster", source: "topo", layout: show(base === "topo"), paint: { "raster-fade-duration": 0 } },
      ...(mobile
        ? []
        : [
            {
              id: "hillshade",
              type: "hillshade" as const,
              source: "hillshade",
              layout: show(base !== "topo"), // OpenTopoMap hat eigene Schattierung
              paint: { "hillshade-exaggeration": 0.25, "hillshade-shadow-color": "#1a2433" },
            },
          ]),
      {
        id: "opensnowmap",
        type: "raster" as const,
        source: "opensnowmap",
        minzoom: PISTEN_MINZOOM_TILES,
        layout: { visibility: "none" as const },
        paint: { "raster-fade-duration": 0 },
      },
    ],
    ...(view3d ? { terrain: { ...TERRAIN_SPEC } } : {}),
    sky: {
      "sky-color": "#6fa3d8",
      "horizon-color": "#dbe8f5",
      "fog-color": "#e8eff7",
      "sky-horizon-blend": 0.6,
      "horizon-fog-blend": 0.6,
      "fog-ground-blend": 0.4,
    },
  };
}

export interface ResortFeature {
  id: string;
  label: string;
  lon: number;
  lat: number;
  color: string;
  selected: boolean;
  top3: boolean;
  /** kleiner = wichtiger (bekommt bei Platzmangel zuerst einen Namen) */
  sortKey: number;
  /** Zusatzzeile über dem Namen, z. B. Neuschnee im Schneeprognose-Modus */
  badge?: string;
}

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface MapView {
  setResorts(list: ResortFeature[]): void;
  setStart(lon: number, lat: number, name: string): void;
  /** Kreis um den Startort (km); null blendet ihn aus */
  setRadius(lon: number, lat: number, km: number | null): void;
  /** Klick auf den Startpunkt */
  onStartClick(cb: () => void): void;
  /** Wird einmal aufgerufen, sobald Karte und Ebenen bereit sind */
  onReady(cb: () => void): void;
  setLabelsVisible(v: boolean): void;
  onResortClick(cb: (id: string) => void): void;
  /** Bereiche, die von Seitenleiste/Panel verdeckt sind */
  /** Verdeckte Ränder merken (wirken erst bei der nächsten Kamerafahrt, die Karte springt nicht) */
  setInsets(p: Partial<Insets>, animate?: boolean): void;
  flyTo(lon: number, lat: number): void;
  /** Kamera über einen Startpunkt mit Blick nach Süden */
  resetView(start?: { lon: number; lat: number }): void;
  setRoute(coords: [number, number][] | null): void;
  fitTo(coords: [number, number][]): void;
  /** Nächster Klick auf die Karte liefert die Koordinate; Rückgabe bricht ab */
  pickOnce(cb: (lon: number, lat: number) => void): () => void;
  setPisteMode(mode: PisteMode): void;
  onPisteStatus(cb: (s: PisteStatus) => void): void;
  setView3d(v: boolean): void;
  setBase(b: BaseMode): void;
  /** Schneeprognose als Bild über das Gelände legen (null entfernt sie) */
  setSnowOverlay(o: { canvas: HTMLCanvasElement; corners: [number, number][] } | null): void;
  /** Nach dem Neumalen des Schnee-Canvas aufrufen */
  refreshSnowOverlay(): void;
  /** Handy: Kompass zum Einnorden (Desktop hat ihn in der Zoom-Leiste) */
  addMobileCompass(): void;
  addControl(ctrl: maplibregl.IControl, pos?: "top-right" | "top-left" | "bottom-right" | "bottom-left"): void;
}

type FC = GeoJSON.FeatureCollection<GeoJSON.Geometry, Record<string, unknown>>;
const fc = (features: GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>[]): FC => ({
  type: "FeatureCollection",
  features,
});

export function createMap(
  container: HTMLElement,
  start: { lon: number; lat: number },
  opts: { view3d: boolean; pisten: PisteMode; base: BaseMode },
): MapView {
  const mobile = IS_MOBILE;
  let view3d = opts.view3d;
  const MAX_PITCH = mobile ? 60 : 80;
  /** Neigung im 3D-Modus, in 2D immer 0 */
  const pitch = (p: number) => (view3d ? p : 0);

  // Kamera über dem Start, Blick nach Süden: Kartenmitte liegt südlich davon.
  // In 2D: genordet, Start in der Mitte.
  const homeFor = (s: { lon: number; lat: number }) =>
    view3d
      ? {
          center: [s.lon, s.lat - (mobile ? 0.28 : 0.33)] as [number, number],
          zoom: mobile ? 8.6 : 9.2,
          pitch: mobile ? 50 : 60,
          bearing: 180,
        }
      : { center: [s.lon, s.lat - 0.25] as [number, number], zoom: mobile ? 7.9 : 8.6, pitch: 0, bearing: 0 };
  let homeStart = start;
  let home = homeFor(start);
  let insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };

  const map = new maplibregl.Map({
    container,
    style: buildStyle(mobile, view3d, opts.base),
    ...home,
    maxPitch: view3d ? MAX_PITCH : 0,
    pixelRatio: Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2),
    fadeDuration: mobile ? 0 : 300,
    renderWorldCopies: false,
    attributionControl: false,
  });

  if (import.meta.env.DEV) (window as unknown as { __map: maplibregl.Map }).__map = map; // nur zum Testen

  if (!mobile) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
  map.addControl(
    new maplibregl.AttributionControl({
      compact: true,
      customAttribution:
        'Routing &amp; Ortssuche: <a href="https://project-osrm.org" target="_blank" rel="noopener">OSRM</a>, <a href="https://nominatim.org" target="_blank" rel="noopener">Nominatim</a>, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a> · Schrift: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>',
    }),
    "bottom-right",
  );

  // --- Daten, die vor dem Laden gesetzt werden, zwischenspeichern ---
  let resortData: FC = fc([]);
  let startData: FC = fc([]);
  let radiusData: FC = fc([]);
  let routeData: FC = fc([]);
  let labelsVisible = true;
  let loaded = false;
  let pisteMode: PisteMode = opts.pisten;
  let pisteData: FC = fc([]);
  let pisteKey = "";
  let pisteStatusCb: ((s: PisteStatus) => void) | null = null;
  let lastPisteStatus: PisteStatus = "idle";
  const setPisteStatus = (s: PisteStatus) => {
    lastPisteStatus = s;
    pisteStatusCb?.(s);
  };
  const src = (id: string) => (loaded ? (map.getSource(id) as maplibregl.GeoJSONSource | undefined) : undefined);

  map.on("load", () => {
    loaded = true;
    // Auf dem Handy die Quellenangaben eingeklappt starten (ⓘ klappt sie auf)
    if (mobile) container.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    map.addSource("route", { type: "geojson", data: routeData });
    map.addSource("resorts", { type: "geojson", data: resortData });
    map.addSource("start", { type: "geojson", data: startData });
    map.addSource("radius", { type: "geojson", data: radiusData });
    map.addSource("pisten-eigen", { type: "geojson", data: pisteData, attribution: ATTR_PISTEN_OSM });

    map.addLayer({
      id: "radius-fill",
      type: "fill",
      source: "radius",
      paint: { "fill-color": "#d7263d", "fill-opacity": 0.06 },
    });
    map.addLayer({
      id: "radius-line",
      type: "line",
      source: "radius",
      paint: { "line-color": "#d7263d", "line-width": 2, "line-dasharray": [3, 2], "line-opacity": 0.85 },
    });
    map.addLayer({
      id: "route-casing",
      type: "line",
      source: "route",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.85 },
    });
    map.addLayer({
      id: "route-line",
      type: "line",
      source: "route",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#d7263d", "line-width": 4 },
    });

    map.addLayer({
      id: "resort-circles",
      type: "circle",
      source: "resorts",
      layout: { "circle-sort-key": ["case", ["get", "selected"], 1, 0] },
      paint: {
        "circle-radius": ["case", ["get", "selected"], mobile ? 11 : 10, mobile ? 8 : 7],
        "circle-color": ["get", "color"],
        "circle-stroke-color": ["case", ["get", "selected"], "#ffd34d", "#ffffff"],
        "circle-stroke-width": ["case", ["get", "selected"], 3.5, 2.5],
        "circle-pitch-alignment": "viewport",
      },
    });
    map.addLayer({
      id: "resort-labels",
      type: "symbol",
      source: "resorts",
      layout: {
        visibility: labelsVisible ? "visible" : "none",
        "text-field": [
          "case",
          ["has", "badge"],
          ["format", ["get", "badge"], { "font-scale": 1.15, "text-font": ["literal", ["Noto Sans Bold"]] }, "\n", {}, ["get", "label"], {}],
          ["get", "label"],
        ],
        "text-font": ["case", ["get", "selected"], ["literal", ["Noto Sans Bold"]], ["literal", ["Noto Sans Regular"]]],
        "text-size": ["case", ["get", "selected"], mobile ? 13 : 14, mobile ? 11 : 12],
        "text-variable-anchor": ["top", "bottom", "left", "right", "top-left", "top-right"],
        "text-radial-offset": 0.95,
        "text-justify": "auto",
        "text-padding": 1,
        "symbol-sort-key": ["get", "sortKey"],
        "text-max-width": 9,
      },
      paint: {
        "text-color": ["case", ["get", "top3"], "#ffd54f", "#ffffff"],
        "text-halo-color": "rgba(20, 32, 46, 0.92)",
        "text-halo-width": 1.6,
      },
    });

    map.addLayer({
      id: "start-circle",
      type: "circle",
      source: "start",
      paint: {
        "circle-radius": mobile ? 9 : 8,
        "circle-color": "#d7263d",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 3,
        "circle-pitch-alignment": "viewport",
      },
    });
    map.addLayer({
      id: "start-label",
      type: "symbol",
      source: "start",
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["literal", ["Noto Sans Bold"]],
        "text-size": mobile ? 12 : 13,
        "text-anchor": "top",
        "text-offset": [0, 0.9],
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: { "text-color": "#ffffff", "text-halo-color": "#8c1424", "text-halo-width": 2 },
    });

    // Pisten zwischen Satellitenbild und Route/Pins einsortieren
    addPisteLayers();
    applyPisteMode();
    if (!view3d) setRotation(false);
    if (base === "karte") loadKarte();

    if (!mobile) {
      map.on("mouseenter", "resort-circles", () => !picking && (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "resort-circles", () => !picking && (map.getCanvas().style.cursor = ""));
    }
    // Erst nach dem ersten fertig gezeichneten Bild (Kacheln geladen) melden
    map.once("idle", () => readyCbs.splice(0).forEach((f) => f()));
  });

  // --- Klick auf Gebiete: großzügige Trefferfläche für Finger ---
  let picking = false;
  let resortClick: ((id: string) => void) | null = null;
  let startClick: (() => void) | null = null;
  const readyCbs: (() => void)[] = [];
  map.on("click", (e) => {
    if (picking || !loaded) return;
    const r = mobile ? 22 : 12;
    // Der Startpunkt hat Vorrang, wenn er direkt getroffen wird
    if (startClick) {
      const sr = mobile ? 18 : 10;
      const sh = map.queryRenderedFeatures(
        [
          [e.point.x - sr, e.point.y - sr],
          [e.point.x + sr, e.point.y + sr],
        ],
        { layers: ["start-circle"] },
      );
      if (sh.length) return startClick();
    }
    if (!resortClick) return;
    const hits = map.queryRenderedFeatures(
      [
        [e.point.x - r, e.point.y - r],
        [e.point.x + r, e.point.y + r],
      ],
      { layers: ["resort-circles", "resort-labels"] },
    );
    if (!hits.length) return;
    // nächstgelegenen Pin nehmen
    let best = hits[0];
    let bestD = Infinity;
    for (const h of hits) {
      const g = h.geometry as GeoJSON.Point;
      const p = map.project(g.coordinates as [number, number]);
      const d = (p.x - e.point.x) ** 2 + (p.y - e.point.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    const id = best.properties?.id;
    if (typeof id === "string") resortClick(id);
  });

  // --- Pisten: OpenSnowMap-Kacheln oder selbst gezeichnet ---------------------
  const DIFF_COLOR: maplibregl.ExpressionSpecification = [
    "match",
    ["get", "diff"],
    "novice", "#2ea44f",
    "easy", "#1f6fe0",
    "intermediate", "#e0302b",
    "advanced", "#111111",
    "expert", "#111111",
    "extreme", "#111111",
    "freeride", "#f08a24",
    "#8a8f98",
  ];
  const vis = (on: boolean) => (on ? "visible" : "none");

  function addPisteLayers() {
    const before = "route-casing";
    map.addLayer(
      {
        id: "pisten-flaeche",
        type: "fill",
        source: "pisten-eigen",
        minzoom: PISTEN_MINZOOM_EIGEN,
        filter: ["==", ["get", "kind"], "piste-area"],
        layout: { visibility: "none" },
        paint: { "fill-color": DIFF_COLOR, "fill-opacity": 0.22 },
      },
      before,
    );
    map.addLayer(
      {
        id: "pisten-rand",
        type: "line",
        source: "pisten-eigen",
        minzoom: PISTEN_MINZOOM_EIGEN,
        filter: ["==", ["get", "kind"], "piste"],
        layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "rgba(255,255,255,0.85)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2.5, 14, 5, 16, 8],
        },
      },
      before,
    );
    map.addLayer(
      {
        id: "pisten-linie",
        type: "line",
        source: "pisten-eigen",
        minzoom: PISTEN_MINZOOM_EIGEN,
        filter: ["==", ["get", "kind"], "piste"],
        layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": DIFF_COLOR,
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.5, 14, 3, 16, 5],
        },
      },
      before,
    );
    map.addLayer(
      {
        id: "lifte-rand",
        type: "line",
        source: "pisten-eigen",
        minzoom: PISTEN_MINZOOM_EIGEN,
        filter: ["==", ["get", "kind"], "lift"],
        layout: { visibility: "none", "line-cap": "round" },
        paint: { "line-color": "rgba(255,255,255,0.9)", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2.5, 15, 4.5] },
      },
      before,
    );
    map.addLayer(
      {
        id: "lifte-linie",
        type: "line",
        source: "pisten-eigen",
        minzoom: PISTEN_MINZOOM_EIGEN,
        filter: ["==", ["get", "kind"], "lift"],
        layout: { visibility: "none", "line-cap": "round" },
        paint: { "line-color": "#262a33", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1, 15, 2] },
      },
      before,
    );
    // Namen unter den Gebietsnamen einsortieren (eigene Ebene, eigene Kollision)
    map.addLayer(
      {
        id: "pisten-namen",
        type: "symbol",
        source: "pisten-eigen",
        minzoom: 13,
        filter: ["all", ["in", ["get", "kind"], ["literal", ["piste", "lift"]]], ["!=", ["get", "name"], ""]],
        layout: {
          visibility: "none",
          "symbol-placement": "line",
          "text-field": ["get", "name"],
          "text-font": ["literal", ["Noto Sans Regular"]],
          "text-size": mobile ? 11 : 12,
          "text-max-angle": 30,
          "symbol-spacing": 300,
          "text-pitch-alignment": "viewport",
          "text-rotation-alignment": "map",
        },
        paint: {
          "text-color": ["case", ["==", ["get", "kind"], "lift"], "#1d2230", DIFF_COLOR],
          "text-halo-color": "rgba(255,255,255,0.92)",
          "text-halo-width": 1.6,
        },
      },
      "resort-circles",
    );
  }

  const EIGEN_LAYERS = ["pisten-flaeche", "pisten-rand", "pisten-linie", "lifte-rand", "lifte-linie", "pisten-namen"];
  let cancelLoad: () => void = () => {};

  function applyPisteMode() {
    if (!loaded) return;
    map.setLayoutProperty("opensnowmap", "visibility", vis(pisteMode === "opensnowmap"));
    for (const id of EIGEN_LAYERS) map.setLayoutProperty(id, "visibility", vis(pisteMode === "eigen"));
    refreshPistes();
  }

  /** Status setzen bzw. fehlende Kacheln für den aktuellen Ausschnitt laden */
  function refreshPistes() {
    if (!loaded) return;
    if (pisteMode === "aus") {
      cancelLoad();
      setPisteStatus("idle");
      return;
    }
    const z = map.getZoom();
    if (pisteMode === "opensnowmap") {
      setPisteStatus(z < PISTEN_MINZOOM_TILES ? "zoom" : "ok");
      return;
    }
    if (z < PISTEN_MINZOOM_EIGEN) {
      cancelLoad();
      setPisteStatus("zoom");
      return;
    }
    const c = map.getCenter();
    cancelLoad();
    cancelLoad = loadAround(
      c.lng,
      c.lat,
      (features, key) => {
        // Gleiche Gebiete wie zuletzt: mehrere MB nicht erneut an MapLibre geben
        if (key === pisteKey) return;
        pisteKey = key;
        pisteData = fc(features as GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>[]);
        src("pisten-eigen")?.setData(pisteData);
      },
      setPisteStatus,
    );
  }
  map.on("moveend", refreshPistes);

  // --- Hintergrund: Satellit, Karte (OpenFreeMap Liberty) oder Topo (OpenTopoMap) ---
  let base: BaseMode = opts.base;
  let karteLayers: string[] = [];
  let karteState: "none" | "loading" | "ready" = "none";

  /** Liberty-Stil einmalig holen und seine Ebenen unter unsere eigenen einsortieren */
  async function loadKarte() {
    if (karteState !== "none") return;
    karteState = "loading";
    try {
      const style = (await (await fetch(KARTE_STYLE_URL)).json()) as StyleSpecification;
      const omt = style.sources.openmaptiles;
      if (!map.getSource("openmaptiles"))
        map.addSource("openmaptiles", { ...omt, attribution: ATTR_KARTE } as maplibregl.SourceSpecification);
      if (typeof style.sprite === "string") map.setSprite(style.sprite);
      // Flächen/Linien unter die Schattierung, Beschriftungen darüber
      const below = map.getLayer("schnee") ? "schnee" : map.getLayer("hillshade") ? "hillshade" : "opensnowmap";
      for (const l of style.layers) {
        if (!("source" in l) || l.source !== "openmaptiles" || l.type === "fill-extrusion") continue;
        const id = `karte-${l.id}`;
        const layout = { ...(l.layout ?? {}), visibility: base === "karte" ? "visible" : "none" };
        map.addLayer({ ...l, id, layout } as maplibregl.LayerSpecification, l.type === "symbol" ? "opensnowmap" : below);
        karteLayers.push(id);
      }
      karteState = "ready";
    } catch (e) {
      console.warn("Karte konnte nicht geladen werden", e);
      karteState = "none";
      karteLayers = [];
    }
  }

  function applyBase() {
    if (!loaded) return;
    map.setLayoutProperty("satellit", "visibility", vis(base === "satellit"));
    map.setLayoutProperty("topo", "visibility", vis(base === "topo"));
    map.setLayoutProperty("karte-hintergrund", "visibility", vis(base === "karte"));
    if (map.getLayer("hillshade")) map.setLayoutProperty("hillshade", "visibility", vis(base !== "topo"));
    for (const id of karteLayers) map.setLayoutProperty(id, "visibility", vis(base === "karte"));
    if (base === "karte") loadKarte();
  }

  // --- Schneeprognose: Canvas-Bild über dem Hintergrund, unter Namen und Pins ---
  let snowOverlay: { canvas: HTMLCanvasElement; corners: [number, number][] } | null = null;
  function applySnowOverlay() {
    if (!loaded) return;
    if (map.getLayer("schnee")) map.removeLayer("schnee");
    if (map.getSource("schnee")) map.removeSource("schnee");
    if (!snowOverlay) return;
    map.addSource("schnee", {
      type: "canvas",
      canvas: snowOverlay.canvas,
      coordinates: snowOverlay.corners as [[number, number], [number, number], [number, number], [number, number]],
      animate: false,
    });
    // unter die Geländeschattierung (Relief bleibt sichtbar) und die Beschriftungen der Straßenkarte
    const firstLabel = map.getLayer("hillshade")
      ? "hillshade"
      : map.getStyle().layers.find((l) => l.type === "symbol" && l.id.startsWith("karte-"))?.id;
    map.addLayer(
      {
        id: "schnee",
        type: "raster",
        source: "schnee",
        paint: { "raster-fade-duration": 0, "raster-resampling": "linear" },
      },
      firstLabel ?? "opensnowmap",
    );
  }
  map.on("load", applySnowOverlay);

  /** Drehen und Kippen erlauben (3D) oder sperren (2D) */
  function setRotation(on: boolean) {
    if (on) {
      map.dragRotate.enable();
      map.touchZoomRotate.enableRotation();
      map.touchPitch.enable();
      map.keyboard.enableRotation();
    } else {
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
      map.touchPitch.disable();
      map.keyboard.disableRotation();
    }
  }

  const padded = (extra: number): maplibregl.PaddingOptions => ({
    top: insets.top + extra + (mobile ? 48 : 0), // Platz für den Menü-Button
    bottom: insets.bottom + extra,
    left: insets.left + extra,
    right: insets.right + extra,
  });

  /** Ziel einer Kamerafahrt in die Mitte des freien Kartenbereichs rücken.
   *  Verdeckte Ränder (Leiste, Infofenster, Schneeleiste) werden nicht als Karten-Padding
   *  gesetzt, sonst springt die Karte bei jedem Ein- und Ausblenden eines Menüs. */
  const offsetFor = (): [number, number] => [(insets.left - insets.right) / 2, (insets.top - insets.bottom) / 2];

  /** Abstände so verkleinern, dass immer mindestens 70 px Karte übrig bleiben
   *  (sonst verweigert MapLibre fitBounds und die Kamera bleibt irgendwo stehen) */
  const safePadded = (extra: number): maplibregl.PaddingOptions => {
    const p = padded(extra);
    const c = map.getContainer();
    const squeeze = (a: number, b: number, total: number): [number, number] => {
      const max = Math.max(0, total - 70);
      return a + b <= max ? [a, b] : [(a * max) / (a + b), (b * max) / (a + b)];
    };
    [p.top, p.bottom] = squeeze(p.top ?? 0, p.bottom ?? 0, c.clientHeight);
    [p.left, p.right] = squeeze(p.left ?? 0, p.right ?? 0, c.clientWidth);
    return p;
  };

  /** Weicher Verlauf für Kamera und Gelände (langsam an, langsam aus) */
  const smooth = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  let terrainToken = 0;
  /** Überhöhung des Geländes Bild für Bild auf `to` bringen */
  function animateTerrain(to: number, duration: number, token: number, done?: () => void) {
    const terrain = (map as unknown as { terrain: { exaggeration: number; options: { exaggeration?: number } } | null }).terrain;
    if (!terrain) return done?.();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) duration = 0;
    const from = terrain.exaggeration;
    const t0 = performance.now();
    const step = (now: number) => {
      if (token !== terrainToken) return;
      const t = duration > 0 ? Math.min(1, (now - t0) / duration) : 1;
      // Wert auch in den Optionen nachführen, damit getTerrain() stimmt
      // (neues Objekt: das alte kann TERRAIN_SPEC selbst sein und darf nicht verändert werden)
      terrain.exaggeration = Math.max(0, from + (to - from) * smooth(t));
      terrain.options = { ...terrain.options, exaggeration: terrain.exaggeration };
      map.triggerRepaint();
      if (t < 1) requestAnimationFrame(step);
      else done?.();
    };
    requestAnimationFrame(step);
  }

  /** MapLibre addiert die übergebenen Abstände zum bereits gesetzten Karten-Padding:
   *  deshalb nur die Differenz zum gewünschten Gesamtabstand übergeben */
  const extraPadding = (extra: number): maplibregl.PaddingOptions => {
    const want = safePadded(extra);
    const cur = map.getPadding();
    return {
      top: Math.max(0, (want.top ?? 0) - (cur.top ?? 0)),
      bottom: Math.max(0, (want.bottom ?? 0) - (cur.bottom ?? 0)),
      left: Math.max(0, (want.left ?? 0) - (cur.left ?? 0)),
      right: Math.max(0, (want.right ?? 0) - (cur.right ?? 0)),
    };
  };

  return {
    setResorts(list) {
      resortData = fc(
        list.map((r) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [r.lon, r.lat] },
          properties: {
            id: r.id,
            label: r.label,
            color: r.color,
            selected: r.selected,
            top3: r.top3,
            sortKey: r.sortKey,
            ...(r.badge ? { badge: r.badge } : {}),
          },
        })),
      );
      src("resorts")?.setData(resortData);
    },
    setStart(lon, lat, name) {
      startData = fc([{ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { name } }]);
      src("start")?.setData(startData);
    },
    setRadius(lon, lat, km) {
      if (km == null) radiusData = fc([]);
      else {
        const ring: [number, number][] = [];
        const dLat = km / 111.32;
        const dLon = km / (111.32 * Math.cos((lat * Math.PI) / 180));
        for (let i = 0; i <= 96; i++) {
          const a = (i / 96) * 2 * Math.PI;
          ring.push([+(lon + dLon * Math.cos(a)).toFixed(5), +(lat + dLat * Math.sin(a)).toFixed(5)]);
        }
        radiusData = fc([{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }]);
      }
      src("radius")?.setData(radiusData);
    },
    onStartClick(cb) {
      startClick = cb;
    },
    onReady(cb) {
      if (loaded && readyCbs.length === 0 && map.loaded()) cb();
      else readyCbs.push(cb);
    },
    setLabelsVisible(v) {
      labelsVisible = v;
      if (loaded) map.setLayoutProperty("resort-labels", "visibility", v ? "visible" : "none");
    },
    onResortClick(cb) {
      resortClick = cb;
    },
    setInsets(p) {
      // Nur merken: wirkt bei der nächsten Kamerafahrt, die Karte bleibt jetzt stehen
      insets = { ...insets, ...p };
    },
    setRoute(coords) {
      routeData = fc(coords ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }] : []);
      src("route")?.setData(routeData);
    },
    fitTo(coords) {
      if (!coords.length) return;
      const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
      coords.forEach((c) => b.extend(c));
      map.fitBounds(b, {
        padding: extraPadding(mobile ? 36 : 70),
        pitch: pitch(mobile ? 10 : 20), // flach, damit Pins in Tälern nicht hinter Bergen verschwinden
        bearing: view3d ? map.getBearing() : 0,
        duration: mobile ? 1200 : 2000,
        maxZoom: 13,
      });
    },
    pickOnce(cb) {
      const canvas = map.getCanvas();
      canvas.style.cursor = "crosshair";
      picking = true;
      const handler = (e: maplibregl.MapMouseEvent) => {
        cancel();
        cb(+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5));
      };
      const cancel = () => {
        canvas.style.cursor = "";
        picking = false;
        map.off("click", handler);
      };
      map.on("click", handler);
      return cancel;
    },
    flyTo(lon, lat) {
      map.flyTo({
        center: [lon, lat],
        zoom: mobile ? 11.6 : 12.3,
        pitch: pitch(mobile ? 50 : 62),
        bearing: view3d ? map.getBearing() : 0,
        offset: offsetFor(),
        duration: mobile ? 1400 : 2200,
        essential: true,
      });
    },
    resetView(s) {
      home = homeFor(s ?? homeStart);
      if (s) homeStart = s;
      map.flyTo({ ...home, offset: offsetFor(), duration: mobile ? 1400 : 2000, essential: true });
    },
    setPisteMode(mode) {
      pisteMode = mode;
      applyPisteMode();
    },
    onPisteStatus(cb) {
      pisteStatusCb = cb;
      cb(lastPisteStatus);
    },
    setView3d(v) {
      if (v === view3d) return;
      view3d = v;
      const token = ++terrainToken;
      if (v) {
        map.setMaxPitch(MAX_PITCH);
        setRotation(true);
        // Gelände flach einschalten und gleichzeitig mit dem Kippen anheben
        if (!map.getTerrain()) map.setTerrain({ ...TERRAIN_SPEC, exaggeration: 0 });
        animateTerrain(TERRAIN_SPEC.exaggeration, 1000, token);
        map.easeTo({ pitch: mobile ? 45 : 55, duration: 1000, easing: smooth });
      } else {
        setRotation(false);
        // Gelände absenken, während die Kamera nach Norden dreht und gerade wird;
        // erst danach ausschalten und das Kippen sperren
        animateTerrain(0, 900, token, () => {
          // Erst wenn auch die Kamera steht: sonst überschreibt die laufende Fahrt das Neigungslimit
          const finish = () => {
            if (view3d || token !== terrainToken) return;
            map.setTerrain(null);
            map.setMaxPitch(0);
          };
          if (map.isMoving()) map.once("moveend", finish);
          else finish();
        });
        map.easeTo({ pitch: 0, bearing: 0, duration: 900, easing: smooth });
      }
    },
    setBase(b) {
      base = b;
      applyBase();
    },
    setSnowOverlay(o) {
      snowOverlay = o;
      applySnowOverlay();
    },
    refreshSnowOverlay() {
      if (!loaded) return;
      const s = map.getSource("schnee") as maplibregl.CanvasSource | undefined;
      if (!s) return;
      // Textur einmal neu hochladen, danach nicht weiter jedes Bild kopieren
      s.play();
      map.once("render", () => s.pause());
    },
    addMobileCompass() {
      if (!mobile) return;
      // Antippen richtet die Karte nach Norden aus und stellt sie gerade.
      // Eigene Klasse, damit der runde Handy-Stil nur diesen Knopf trifft und nicht
      // die Zoom-Leiste des Desktops, wenn ein breites Fenster schmal gezogen wird.
      const nav = new maplibregl.NavigationControl({ showZoom: false, visualizePitch: true });
      map.addControl(
        {
          onAdd: (m) => {
            const el = nav.onAdd(m);
            el.classList.add("mobile-compass");
            return el;
          },
          onRemove: () => nav.onRemove(),
        },
        "top-right",
      );
    },
    addControl(ctrl, pos = "top-right") {
      map.addControl(ctrl, pos);
    },
  };
}
