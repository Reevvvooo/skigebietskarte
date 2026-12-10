# Skigebietsanalyse – 3D-Karte der Alpen

Statische Webapp mit 108 Skigebieten in Deutschland, Österreich, Liechtenstein, der Schweiz, Frankreich und Italien auf einer 3D-Karte, mit Live-Schnee, Wetter, Fahrzeit und Ranking ab einem wählbaren Startort.

- 3D-Gelände mit wählbarem Hintergrund: Satellitenbild, Straßenkarte (OpenFreeMap) oder Topokarte (OpenTopoMap), umschaltbar auf flache 2D-Ansicht
- Anteile grüner, blauer, roter und schwarzer Pisten je Gebiet: offizielle Angaben der Gebiete (`src/data/pisten-anteile.json`), sonst Schätzung aus OpenStreetMap (`npm run pisten:anteile`)
- Filter nach Höhe, Land, Favoriten, Mindest-Pistenlänge sowie Fahrzeit und Radius um den Startort, dazu Gebietssuche direkt auf der Karte
- Zuschaltbare Pisten: Pistenkarte von OpenSnowMap oder selbst gezeichnete Pisten und Lifte aus OpenStreetMap
- Infopanel je Gebiet: Pisten, Höhen, Webseite, offizieller Pistenplan, Webcams, Schneebericht, Lawinenlage, Navigation
- Schnee und Wetter live (Modellwerte von Open-Meteo, Berg und Tal, 6 Tage)
- Schneeprognose-Modus (Knopf ❄ auf der Karte): Neuschnee der nächsten 16 Tage für Deutschland und die ganzen Alpen, aufs Gelände gemalt. Tag antippen, Tage addieren, Zeit-Regler ziehen oder abspielen; die Pins zeigen die Summe am höchsten Punkt
- Frei wählbarer Startort mit Fahrzeit und Autoroute (OSRM)
- Live-Ranking nach Schnee (80 P.) und Wetter (20 P.), Anfahrt über die Filter Fahrzeit und Radius
- Sortier- und durchsuchbare Liste, Filter nach Höhe und Land, mobil bedienbar

Kein API-Key nötig: alle Dienste sind frei nutzbar.

## Entwicklung

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # Ausgabe in dist/
```

Gebietsdaten stehen in `src/data/resorts.json`.

### Schneeprognose

Die Karte liest zwei Dateien aus `public/schnee/`:

- `prognose.dat`: Niederschlag und Schneefallgrenze für 16 Tage, stündlich, auf einem Raster von etwa 27 km (34 × 35 Punkte von 5,0° bis 16,55° Ost und 43,5° bis 52,0° Nord). Wird nicht eingecheckt. Der geplante GitHub-Actions-Lauf alle 6 Stunden (oder ein Start von Hand im Reiter „Actions“) holt sie neu von Open-Meteo, das dauert mehrere Minuten. Ein Push auf `main` übernimmt dagegen nur die veröffentlichte Datei und ist damit schnell; neu abgerufen wird dabei nur, wenn sie fehlt oder älter als 12 Stunden ist. Klappt ein Abruf nicht, wird die zuletzt veröffentlichte Datei übernommen.
- `hoehen.dat`: Höhenbild für dasselbe Gebiet aus den Mapzen Terrain Tiles (Zoom 7, etwa 830 m pro Pixel). Eingecheckt, ändert sich nicht.

```bash
npm run schnee                 # Prognose lokal holen (dauert gut 3 Minuten, mit Pausen)
npm run schnee -- --kopieren   # stattdessen die veröffentlichte Prognose übernehmen (Sekunden)
npm run schnee:hoehen          # Höhenbild neu erzeugen (nur bei geändertem Gebiet nötig)
```

Rechenweg im Browser (`src/snowForecast.ts`): Niederschlag oberhalb der Schneefallgrenze fällt als Schnee, darunter als Regen, mit 200 m weichem Übergang. 1 mm Niederschlag ergibt 0,7 cm Schnee (wie bei Open-Meteo: 7 cm Schnee = 10 mm Wasser). Die Schneefallgrenze kommt von Open-Meteo, solange das Modell sie liefert (derzeit etwa 5,5 Tage). Danach gilt die Nullgradgrenze abzüglich des Abstands, der sich aus den ersten Tagen ergibt (Median, wird bei jedem Abruf neu bestimmt). Das Höhenbild bestimmt, welche Höhe an einem Ort gilt. Alles sind Modellwerte, keine Messungen.

GitHub schaltet zeitgesteuerte Workflows ab, wenn es 60 Tage lang keine Aktivität im Repository gab. Dann im Reiter „Actions“ wieder aktivieren.

Die gezeichneten Pisten liegen je Gebiet in `public/pisten/<id>.json` und werden einmalig aus OpenStreetMap geladen. Standardquelle ist der tägliche Pisten-Auszug von [OpenSnowMap](https://www.opensnowmap.org/download/) (ca. 200 MB, wird unter `.cache/` zwischengespeichert und nur bei neuerem Stand neu geladen). Ausweichweg ist die Overpass API:

```bash
npm run pisten               # fehlende Gebiete laden
npm run pisten -- --alle     # alle neu laden
npm run pisten -- zermatt    # einzelne Gebiete
npm run pisten -- --overpass # über die Overpass API statt OpenSnowMap
```
 Jeder Push auf `main` baut die Seite über GitHub Actions und veröffentlicht sie auf GitHub Pages.

## Quellen und Attribution

- Satellitenbild: [Sentinel-2 cloudless](https://s2maps.eu) von EOX IT Services GmbH (enthält modifizierte Copernicus-Sentinel-Daten 2020), CC BY-NC-SA 4.0
- Höhendaten: [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (AWS Open Data)
- Wetter und Schnee: [Open-Meteo.com](https://open-meteo.com/), CC BY 4.0
- Schneeprognose: Niederschlag, Schneefallgrenze und Nullgradgrenze von [Open-Meteo.com](https://open-meteo.com/en/docs), CC BY 4.0, abgerufen alle 6 Stunden; Höhenbild aus den [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), erzeugt am 10.12.2026
- Routing: [OSRM](https://project-osrm.org/), Ortssuche: [Nominatim](https://nominatim.org/), Kartendaten © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright)
- Straßenkarte: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org/), Daten von OpenStreetMap
- Topokarte: Kartendaten © OpenStreetMap-Mitwirkende, SRTM | Kartendarstellung © [OpenTopoMap](https://opentopomap.org) (CC-BY-SA)
- Pistenkarte: [OpenSnowMap.org](https://www.opensnowmap.org), Daten © OpenStreetMap-Mitwirkende
- Gezeichnete Pisten und Lifte: © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright), ODbL, importiert über den Pisten-Auszug von [OpenSnowMap.org](https://www.opensnowmap.org/download/) bzw. die [Overpass API](https://overpass-api.de)
- Pistenkilometer und Höhen: skiresort.info und Angaben der Betreiber, geprüft am 05.12.2026

Wegen des Satellitenbilds (CC BY-NC-SA) und der Open-Meteo-Bedingungen ist die Seite nur für nicht kommerzielle Nutzung gedacht.
