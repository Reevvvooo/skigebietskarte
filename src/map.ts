// Kartenschicht. Alles Engine-spezifische (MapLibre) liegt hier, damit sich
// später eine Cesium-/Google-3D-Tiles-Variante dahinter austauschen lässt.
//
// Performance: Pins und Namen sind GPU-Ebenen (circle/symbol) statt HTML-Marker.
// Auf Handys wird mit geringerer Pixeldichte, gröberem Höhenmodell, ohne
// Schattierung und mit flacherer Neigung gerendert.
import maplibregl, { type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

const SATELLIT_URL =
  "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg";
const TERRAIN_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const GLYPHS_URL = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

const ATTR_SAT =
  '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless – s2maps.eu</a> von EOX IT Services GmbH (enthält modifizierte Copernicus-Sentinel-Daten 2020)';
const ATTR_TERRAIN =
  'Höhendaten: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen Terrain Tiles (AWS)</a>';

export const IS_MOBILE = window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;

function buildStyle(mobile: boolean): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS_URL,
    sources: {
      satellit: { type: "raster", tiles: [SATELLIT_URL], tileSize: 256, maxzoom: 15, attribution: ATTR_SAT },
      // Mobil: 512er-Kacheln bis Zoom 12 -> etwa ein Viertel der Höhenkacheln
      terrain: {
        type: "raster-dem",
        tiles: [TERRAIN_URL],
        tileSize: mobile ? 512 : 256,
        maxzoom: mobile ? 12 : 15,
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
    },
    layers: [
      { id: "satellit", type: "raster", source: "satellit", paint: { "raster-fade-duration": 0 } },
      ...(mobile
        ? []
        : [
            {
              id: "hillshade",
              type: "hillshade" as const,
              source: "hillshade",
              paint: { "hillshade-exaggeration": 0.25, "hillshade-shadow-color": "#1a2433" },
            },
          ]),
    ],
    terrain: { source: "terrain", exaggeration: 1.3 },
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
  setLabelsVisible(v: boolean): void;
  onResortClick(cb: (id: string) => void): void;
  /** Bereiche, die von Seitenleiste/Panel verdeckt sind */
  setInsets(p: Partial<Insets>, animate?: boolean): void;
  flyTo(lon: number, lat: number): void;
  /** Kamera über einen Startpunkt mit Blick nach Süden */
  resetView(start?: { lon: number; lat: number }): void;
  setRoute(coords: [number, number][] | null): void;
  fitTo(coords: [number, number][]): void;
  /** Nächster Klick auf die Karte liefert die Koordinate; Rückgabe bricht ab */
  pickOnce(cb: (lon: number, lat: number) => void): () => void;
}

type FC = GeoJSON.FeatureCollection<GeoJSON.Geometry, Record<string, unknown>>;
const fc = (features: GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>[]): FC => ({
  type: "FeatureCollection",
  features,
});

export function createMap(container: HTMLElement, start: { lon: number; lat: number }): MapView {
  const mobile = IS_MOBILE;

  // Kamera über dem Start, Blick nach Süden: Kartenmitte liegt südlich davon.
  const homeFor = (s: { lon: number; lat: number }) => ({
    center: [s.lon, s.lat - (mobile ? 0.28 : 0.33)] as [number, number],
    zoom: mobile ? 8.6 : 9.2,
    pitch: mobile ? 50 : 60,
    bearing: 180,
  });
  let home = homeFor(start);
  let insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };

  const map = new maplibregl.Map({
    container,
    style: buildStyle(mobile),
    ...home,
    maxPitch: mobile ? 60 : 80,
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
  let routeData: FC = fc([]);
  let labelsVisible = true;
  let loaded = false;
  const src = (id: string) => (loaded ? (map.getSource(id) as maplibregl.GeoJSONSource | undefined) : undefined);

  map.on("load", () => {
    loaded = true;
    // Auf dem Handy die Quellenangaben eingeklappt starten (ⓘ klappt sie auf)
    if (mobile) container.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    map.addSource("route", { type: "geojson", data: routeData });
    map.addSource("resorts", { type: "geojson", data: resortData });
    map.addSource("start", { type: "geojson", data: startData });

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
        "text-field": ["get", "label"],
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

    if (!mobile) {
      map.on("mouseenter", "resort-circles", () => !picking && (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "resort-circles", () => !picking && (map.getCanvas().style.cursor = ""));
    }
  });

  // --- Klick auf Gebiete: großzügige Trefferfläche für Finger ---
  let picking = false;
  let resortClick: ((id: string) => void) | null = null;
  map.on("click", (e) => {
    if (picking || !loaded || !resortClick) return;
    const r = mobile ? 22 : 12;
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

  const padded = (extra: number): maplibregl.PaddingOptions => ({
    top: insets.top + extra + (mobile ? 48 : 0), // Platz für den Menü-Button
    bottom: insets.bottom + extra,
    left: insets.left + extra,
    right: insets.right + extra,
  });

  const sameInsets = (a: Insets, b: Insets) => a.top === b.top && a.bottom === b.bottom && a.left === b.left && a.right === b.right;
  let padPending = false;
  /** Insets, mit denen die letzte Kamerafahrt geplant wurde */
  let camInsets: Insets = { ...insets };
  map.on("moveend", () => {
    if (!padPending) return;
    padPending = false;
    // Nur nachziehen, wenn sich die verdeckten Bereiche während der Fahrt geändert haben
    if (!sameInsets(camInsets, insets)) {
      camInsets = { ...insets };
      map.easeTo({ padding: insets, duration: 250 });
    }
  });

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
          properties: { id: r.id, label: r.label, color: r.color, selected: r.selected, top3: r.top3, sortKey: r.sortKey },
        })),
      );
      src("resorts")?.setData(resortData);
    },
    setStart(lon, lat, name) {
      startData = fc([{ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { name } }]);
      src("start")?.setData(startData);
    },
    setLabelsVisible(v) {
      labelsVisible = v;
      if (loaded) map.setLayoutProperty("resort-labels", "visibility", v ? "visible" : "none");
    },
    onResortClick(cb) {
      resortClick = cb;
    },
    setInsets(p, animate = false) {
      const next = { ...insets, ...p };
      const same = sameInsets(next, insets);
      insets = next;
      if (same) return;
      // Eine Padding-Animation würde eine laufende Kamerafahrt (flyTo/fitBounds) abbrechen:
      // dann erst nach deren Ende anwenden. Neue Fahrten nutzen `insets` ohnehin.
      if (map.isMoving()) {
        padPending = true;
        return;
      }
      camInsets = { ...insets };
      if (animate) map.easeTo({ padding: insets, duration: 250 });
      else map.setPadding(insets);
    },
    setRoute(coords) {
      routeData = fc(coords ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }] : []);
      src("route")?.setData(routeData);
    },
    fitTo(coords) {
      if (!coords.length) return;
      const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
      coords.forEach((c) => b.extend(c));
      camInsets = { ...insets };
      map.fitBounds(b, {
        padding: extraPadding(mobile ? 36 : 70),
        pitch: mobile ? 10 : 20, // flach, damit Pins in Tälern nicht hinter Bergen verschwinden
        bearing: map.getBearing(),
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
      camInsets = { ...insets };
      map.flyTo({
        center: [lon, lat],
        zoom: mobile ? 11.6 : 12.3,
        pitch: mobile ? 50 : 62,
        bearing: map.getBearing(),
        padding: insets,
        duration: mobile ? 1400 : 2200,
        essential: true,
      });
    },
    resetView(s) {
      if (s) home = homeFor(s);
      camInsets = { ...insets };
      map.flyTo({ ...home, padding: insets, duration: mobile ? 1400 : 2000, essential: true });
    },
  };
}
