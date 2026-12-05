// Kartenschicht. Alles Engine-spezifische (MapLibre) liegt hier, damit sich
// später eine Cesium-/Google-3D-Tiles-Variante dahinter austauschen lässt.
import maplibregl, { type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

const SATELLIT_URL =
  "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg";
const TERRAIN_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

const ATTR_SAT =
  '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless – s2maps.eu</a> von EOX IT Services GmbH (enthält modifizierte Copernicus-Sentinel-Daten 2020)';
const ATTR_TERRAIN =
  'Höhendaten: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen Terrain Tiles (AWS)</a>';

const style: StyleSpecification = {
  version: 8,
  sources: {
    satellit: {
      type: "raster",
      tiles: [SATELLIT_URL],
      tileSize: 256,
      maxzoom: 15,
      attribution: ATTR_SAT,
    },
    terrain: {
      type: "raster-dem",
      tiles: [TERRAIN_URL],
      tileSize: 256,
      maxzoom: 15,
      encoding: "terrarium",
      attribution: ATTR_TERRAIN,
    },
    hillshade: {
      type: "raster-dem",
      tiles: [TERRAIN_URL],
      tileSize: 256,
      maxzoom: 15,
      encoding: "terrarium",
    },
  },
  layers: [
    { id: "satellit", type: "raster", source: "satellit" },
    {
      id: "hillshade",
      type: "hillshade",
      source: "hillshade",
      paint: { "hillshade-exaggeration": 0.25, "hillshade-shadow-color": "#1a2433" },
    },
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

export interface MarkerHandle {
  setVisible(v: boolean): void;
  setLngLat(lon: number, lat: number): void;
}

export interface MapView {
  addMarker(el: HTMLElement, lon: number, lat: number): MarkerHandle;
  flyTo(lon: number, lat: number): void;
  /** Kamera über einen Startpunkt mit Blick nach Süden */
  resetView(start?: { lon: number; lat: number }): void;
  setRoute(coords: [number, number][] | null): void;
  fitTo(coords: [number, number][]): void;
  /** Nächster Klick auf die Karte liefert die Koordinate; Rückgabe bricht ab */
  pickOnce(cb: (lon: number, lat: number) => void): () => void;
}

const ROUTE_SRC = "route";

export function createMap(container: HTMLElement, start: { lon: number; lat: number }): MapView {
  // Kamera über Stiefenhofen, Blick nach Süden: Kartenmitte liegt südlich davon,
  // die Kamera steht dann ungefähr über dem Startpunkt.
  const homeFor = (s: { lon: number; lat: number }) => ({
    center: [s.lon, s.lat - 0.33] as [number, number],
    zoom: 9.2,
    pitch: 60,
    bearing: 180,
  });
  let home = homeFor(start);

  const map = new maplibregl.Map({
    container,
    style,
    ...home,
    maxPitch: 80,
    attributionControl: false,
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
  map.addControl(
    new maplibregl.AttributionControl({
      compact: true,
      customAttribution:
        'Routing &amp; Ortssuche: <a href="https://project-osrm.org" target="_blank" rel="noopener">OSRM</a>, <a href="https://nominatim.org" target="_blank" rel="noopener">Nominatim</a>, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a>',
    }),
    "bottom-right",
  );

  // Routenlinie (wird auf das Gelände gelegt)
  let pendingRoute: [number, number][] | null = null;
  const routeData = (coords: [number, number][] | null) => ({
    type: "FeatureCollection" as const,
    features: coords
      ? [{ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: coords } }]
      : [],
  });
  map.on("load", () => {
    map.addSource(ROUTE_SRC, { type: "geojson", data: routeData(pendingRoute) });
    map.addLayer({
      id: "route-casing",
      type: "line",
      source: ROUTE_SRC,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.85 },
    });
    map.addLayer({
      id: "route-line",
      type: "line",
      source: ROUTE_SRC,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#d7263d", "line-width": 4 },
    });
  });

  return {
    addMarker(el, lon, lat) {
      const marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
        .setLngLat([lon, lat])
        .addTo(map);
      return {
        setVisible(v: boolean) {
          marker.getElement().style.display = v ? "" : "none";
        },
        setLngLat(lo: number, la: number) {
          marker.setLngLat([lo, la]);
        },
      };
    },
    setRoute(coords) {
      pendingRoute = coords;
      const src = map.getSource(ROUTE_SRC) as maplibregl.GeoJSONSource | undefined;
      src?.setData(routeData(coords));
    },
    fitTo(coords) {
      if (!coords.length) return;
      const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
      coords.forEach((c) => b.extend(c));
      const mobile = window.matchMedia("(max-width: 760px)").matches;
      map.fitBounds(b, {
        padding: mobile ? { top: 60, bottom: window.innerHeight * 0.6, left: 30, right: 30 } : { top: 80, bottom: 80, left: 360, right: 480 },
        pitch: 30,
        bearing: map.getBearing(),
        duration: 2000,
      });
    },
    pickOnce(cb) {
      const canvas = map.getCanvas();
      canvas.style.cursor = "crosshair";
      const handler = (e: maplibregl.MapMouseEvent) => {
        cancel();
        cb(+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5));
      };
      const cancel = () => {
        canvas.style.cursor = "";
        map.off("click", handler);
      };
      map.on("click", handler);
      return cancel;
    },
    flyTo(lon, lat) {
      map.flyTo({
        center: [lon, lat],
        zoom: 12.3,
        pitch: 62,
        bearing: map.getBearing(),
        duration: 2200,
        essential: true,
      });
    },
    resetView(s) {
      if (s) home = homeFor(s);
      map.flyTo({ ...home, duration: 2000, essential: true });
    },
  };
}
