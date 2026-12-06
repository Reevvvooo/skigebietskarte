# Skigebietsanalyse – 3D-Karte der Alpen

Statische Webapp mit 108 Skigebieten in Deutschland, Österreich, Liechtenstein, der Schweiz, Frankreich und Italien auf einer 3D-Karte, mit Live-Schnee, Wetter, Fahrzeit und Ranking (Tagesausflug oder Urlaub) ab einem wählbaren Startort.

- 3D-Gelände mit wählbarem Hintergrund: Satellitenbild, Straßenkarte (OpenFreeMap) oder Topokarte (OpenTopoMap), umschaltbar auf flache 2D-Ansicht
- Anteile grüner, blauer, roter und schwarzer Pisten je Gebiet: offizielle Angaben der Gebiete (`src/data/pisten-anteile.json`), sonst Schätzung aus OpenStreetMap (`npm run pisten:anteile`)
- Filter nach Höhe, Land, Favoriten, Mindest-Pistenlänge sowie Fahrzeit und Radius um den Startort, dazu Gebietssuche direkt auf der Karte
- Zuschaltbare Pisten: Pistenkarte von OpenSnowMap oder selbst gezeichnete Pisten und Lifte aus OpenStreetMap
- Infopanel je Gebiet: Pisten, Höhen, Webseite, offizieller Pistenplan, Webcams, Schneebericht, Lawinenlage, Navigation
- Schnee und Wetter live (Modellwerte von Open-Meteo, Berg und Tal, 6 Tage)
- Frei wählbarer Startort mit Fahrzeit und Autoroute (OSRM)
- Live-Ranking nach Schnee (60 P.), Erreichbarkeit (25 P.) und Wetter (15 P.)
- Sortier- und durchsuchbare Liste, Filter nach Höhe und Land, mobil bedienbar

Kein API-Key nötig: alle Dienste sind frei nutzbar.

## Entwicklung

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # Ausgabe in dist/
```

Gebietsdaten stehen in `src/data/resorts.json`.

Die gezeichneten Pisten liegen je Gebiet in `public/pisten/<id>.json` und werden einmalig aus OpenStreetMap geladen (Overpass API, nacheinander mit Pausen):

```bash
npm run pisten               # fehlende Gebiete laden
npm run pisten -- --alle     # alle neu laden
npm run pisten -- zermatt    # einzelne Gebiete
```
 Jeder Push auf `main` baut die Seite über GitHub Actions und veröffentlicht sie auf GitHub Pages.

## Quellen und Attribution

- Satellitenbild: [Sentinel-2 cloudless](https://s2maps.eu) von EOX IT Services GmbH (enthält modifizierte Copernicus-Sentinel-Daten 2020), CC BY-NC-SA 4.0
- Höhendaten: [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (AWS Open Data)
- Wetter und Schnee: [Open-Meteo.com](https://open-meteo.com/), CC BY 4.0
- Routing: [OSRM](https://project-osrm.org/), Ortssuche: [Nominatim](https://nominatim.org/), Kartendaten © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright)
- Straßenkarte: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org/), Daten von OpenStreetMap
- Topokarte: Kartendaten © OpenStreetMap-Mitwirkende, SRTM | Kartendarstellung © [OpenTopoMap](https://opentopomap.org) (CC-BY-SA)
- Pistenkarte: [OpenSnowMap.org](https://www.opensnowmap.org), Daten © OpenStreetMap-Mitwirkende
- Gezeichnete Pisten und Lifte: © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright), ODbL, importiert über die [Overpass API](https://overpass-api.de)
- Pistenkilometer und Höhen: skiresort.info und Angaben der Betreiber, geprüft am 05.12.2026

Wegen des Satellitenbilds (CC BY-NC-SA) und der Open-Meteo-Bedingungen ist die Seite nur für nicht kommerzielle Nutzung gedacht.
