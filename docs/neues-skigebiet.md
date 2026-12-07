# Anleitung: Ein neues Skigebiet einfügen

Checkliste für Claude, damit ein neues Gebiet genauso vollständig und geprüft ist wie die bestehenden.
Grundregel: **Nichts raten.** Jede Zahl und jeder Link muss aus einer geprüften Quelle kommen. Was sich nicht belegen lässt, bleibt leer (`null` bzw. Feld weglassen), und das Gebiet bekommt einen Hinweis.

## 1. Eintrag in `src/data/resorts.json`

Neuen Eintrag ins Array `resorts` schreiben. Die Reihenfolge ist egal, die App sortiert selbst. Die Felder sind in `src/types.ts` (`Resort`) definiert.

| Feld | Pflicht | Inhalt und Quelle |
|---|---|---|
| `id` | ja | kurz, klein, mit Bindestrichen, ohne Umlaute (`soelden`, `3-vallees`). Sie ist der Dateiname für die Pisten (`public/pisten/<id>.json`) und der Schlüssel in den Anteil-Dateien. Nachträglich **nicht** mehr ändern: Favoriten im localStorage hängen daran. |
| `name` | ja | Name, wie Skifahrer ihn kennen. Bei Verbünden der Hauptort in Klammern, z. B. `"St. Anton (Ski Arlberg)"`. |
| `region` | ja | Tal/Region und Bundesland/Kanton/Provinz, z. B. `"Paznaun, Tirol"`. |
| `land` | ja | `DE`, `AT`, `CH`, `LI`, `FR` oder `IT`. Ein neues Land braucht Änderungen in `types.ts`, `flags.ts` (Flagge, `LAND_NAME`) und `LAENDER` in `main.ts`. |
| `lon`, `lat` | ja | Talstation, Ort oder Skigebietsmitte, **in OpenStreetMap/Nominatim geprüft**. 4 Nachkommastellen. Dieser Punkt bestimmt Wetter (Tal), Luftlinie, Kartenpin und welche Pisten beim Import zum Gebiet zählen. |
| `pistenKm` | ja | Pistenkilometer. Bisherige Quelle meist skiresort.info. Sie bestimmt die Farbe des Pins (`PISTEN_TIERS`), den Pistenlängen-Filter und den Import-Radius. |
| `maxHoeheM` | ja | höchster Punkt in m. Daraus ergibt sich die Höhenstufe für den Filter und die Höhe für das Bergwetter. |
| `talHoeheM` | ja / `null` | Tal in m. Mit `null` wird für das Talwetter die Geländehöhe am Koordinatenpunkt genommen. |
| `website` | ja / `null` | offizielle Seite des Gebiets bzw. der Bergbahnen. |
| `webcams` | ja | `[{ "titel": "Webcams <Name>", "url": "…" }]`, offizielle Webcam-Seite. Wenn keine gefunden wird: `[]`. |
| `snowReport` | ja / `null` | offizieller Schnee- und Pistenbericht des Betreibers. |
| `pistenplan` | optional | offizieller Pistenplan (Seite, interaktive Karte oder PDF). PDFs bekommen automatisch den Zusatz „(PDF)“. Dolomiti-Superski-Gebiete verlinken auf `https://www.dolomitisuperski.com/de/live-info/pistenplan/dolomiti-superski`. |
| `verified` | ja | `true` nur, wenn Zahlen und Links geprüft sind. Bei `false` erscheint „Vorläufige Werte“. |
| `quelle` | ja | Herkunft von km und Höhen mit Datum, z. B. `"skiresort.info (abgerufen 06.12.2026)"`. |
| `verbund` | optional | Name des Verbunds, wenn `pistenKm` für den ganzen Verbund gilt (z. B. `"Ski Arlberg"`). Es wird ein Hinweis angezeigt. |
| `teilgebiete` | optional | Liste der eingerechneten Teilgebiete, wenn mehrere zusammengefasst sind. |
| `hinweis` | optional | unsichere oder widersprüchliche Angaben, z. B. „Höchster Punkt unsicher: Quellen nennen …“. |
| `anfahrt` | optional | `{ "name", "lat", "lon" }`, wenn das Auto-Routing nicht zum Koordinatenpunkt fahren soll, z. B. zur Talstation statt zum Gletscher. Wird bei der Route als „Ziel: …“ angezeigt. |

Nach dem Eintragen den Text in `_hinweis` (oben in `resorts.json`) um eine Zeile mit Datum ergänzen.

## 2. Links prüfen

Jeden Link (`website`, `webcams`, `snowReport`, `pistenplan`) aufrufen und prüfen:
- HTTP 200 und ein passender Seitentitel/Inhalt (kein geparkter Domain-Platzhalter, keine 404-Seite mit Status 200).
- Mit einem Node-`fetch` und ehrlichem User-Agent, z. B. `"Mozilla/5.0 (compatible; skigebietskarte-linkcheck/1.0; +https://github.com/Reevvvooo/skigebietskarte)"`. **Keinen Browser-User-Agent vortäuschen.**
- Seiten, die viel JavaScript nutzen oder sich gegen automatische Abrufe sperren (403/429), im eingebauten Browser prüfen.
- Lieber kein Link als ein geratener. Beispiele aus der Vergangenheit: `monterosaski.com` ist geparkt, `.eu` ist offiziell. Chamonix `/plan` war 404.

## 3. Pisten und Lifte für die Karte importieren

```powershell
npm run pisten -- <id>
```

- Lädt Pisten und Lifte im Umkreis `min(22, max(8, 5 + √pistenKm))` km und schreibt `public/pisten/<id>.json`. Dabei wird vereinfacht: Douglas-Peucker mit 4 m Toleranz, 5 Nachkommastellen.
- Standardquelle ist der tägliche Pisten-Auszug von OpenSnowMap (`planet_pistes.osm.gz`, ca. 200 MB, alle Pisten und Lifte weltweit aus OpenStreetMap). Er wird unter `.cache/` abgelegt (nicht im Git) und nur neu geladen, wenn OpenSnowMap einen neueren Stand anbietet. Das Durchsuchen dauert für beliebig viele Gebiete zusammen etwa 30 s.
- Ausweichweg, falls OpenSnowMap nicht erreichbar ist oder ein ganz frischer OSM-Stand gebraucht wird: `npm run pisten -- --overpass <id>`. Overpass ist oft überlastet (502/503), das Skript wiederholt Abfragen von selbst. Anderer Overpass-Server über die Umgebungsvariable `OVERPASS_URL`, z. B. `https://z.overpass-api.de/api/interpreter`.
- Beide Wege liefern dieselben Daten (geprüft am 07.12.2026 an sechs Gebieten: Objekte, Namen und Geometrie identisch).
- Das Skript schreibt auch `src/data/pisten-stand.json` (Datum im Ebenen-Menü). Das ist beim Import eines einzelnen Gebiets in Ordnung.
- Danach die Datei kurz prüfen: Größe plausibel (kleine Gebiete einige 10 KB, sehr große bis ca. 1 MB), Pisten auf der Karte sichtbar (Ebene „Pisten & Lifte (gezeichnet)“, an das Gebiet heranzoomen).

## 4. Pistenanteile (grün/blau/rot/schwarz)

1. **Offizielle Angabe suchen** auf der Gebiets- oder Bergbahn-Webseite (Seiten wie „Zahlen & Fakten“, „Pisten“, „Domaine skiable“).
   - Wenn eine vollständige Aufteilung gefunden wird, in `src/data/pisten-anteile.json` eintragen:
     ```json
     "<id>": { "gruen": 0, "blau": 47, "rot": 140, "schwarz": 47, "einheit": "km", "quelle": "https://…" }
     ```
   - `einheit`: `"km"` (bevorzugt), `"anzahl"` (Zahl der Pisten) oder `null`, wenn die Seite keine Einheit nennt. Eine Farbe, die im Schema nicht vorkommt, bekommt `0`.
   - Deutsche Gebiete nennen meist Schwierigkeiten statt Farben: leicht = blau, mittel = rot, schwer = schwarz. Eine vollständige Pistenliste des Betreibers mit Schwierigkeit je Piste darf nach Anzahl gezählt werden (jede Pistennummer einmal, Rodelbahnen, Skiwege und Skirouten nicht).
   - **Nicht** eintragen, wenn Farben zusammengefasst sind (z. B. „45 % grün/blau“, „rot und schwarz zusammen“) oder die Zahlen für ein anderes Gebiet gelten (z. B. ganzer Verbund statt Ort). Dann greift die OSM-Schätzung.
   - Skirouten, „Varianten“ und gelbe Abfahrten zählen nicht mit.
2. **OSM-Schätzung neu berechnen** (immer, auch mit offizieller Angabe, weil die Zuordnung der Pisten zum nächstgelegenen Gebiet sich mit jedem neuen Gebiet ändert):
   ```powershell
   npm run pisten:anteile
   ```
   Das aktualisiert `src/data/pisten-anteile-osm.json`. In der Ausgabe prüfen, ob die geschätzten km grob zu `pistenKm` passen.
   Gebiete ohne eigene Pistendatei bekommen keine Schätzung, ziehen aber ihre Pisten aus den Nachbardateien an sich, damit sie dort nicht mitgezählt werden.

## 5. Zählungen und Texte anpassen

Die Gesamtzahl der Gebiete steht fest im Text, in:
- `index.html`: `<meta name="description" …>` („93 Skigebiete …“)
- `README.md`: erster Absatz

Suchen mit `grep -rn "93" index.html README.md` (jeweils die aktuelle Zahl). Im Code ist nichts hart verdrahtet.

## 6. Prüfen

```powershell
npx tsc --noEmit
```
```powershell
npx vite build
```

Dann im eingebauten Browser (Dev-Server `skigebietskarte`, Port 5173) auf Desktop **und** mit Mobil-Ansicht:
- Pin an der richtigen Stelle, Farbe und Name stimmen, Flagge stimmt.
- Gebiet anklicken: Eckdaten, Pistenanteile mit Quellenhinweis, Links, Webcams, Schnee und Wetter laden.
- Route und Navigations-Link (Apple/Google) führen zum richtigen Ziel (ggf. `anfahrt`).
- Gebiet erscheint im Ranking und reagiert auf die Filter (Höhe, Land, Pistenlänge).
- Gezeichnete Pisten erscheinen beim Heranzoomen.
- Browser-Konsole ohne Fehler.

## 7. Veröffentlichen

Nur, wenn der Nutzer es ausdrücklich sagt („Ja, veröffentlichen“). Dann:
1. Commit (deutsche Nachricht, endet mit der Co-Authored-By-Zeile) und `git push` auf `main`.
2. GitHub Actions baut und veröffentlicht auf GitHub Pages: `gh run watch <id> --exit-status` (gh liegt unter `C:\Program Files\GitHub CLI\gh.exe`).
3. Live-Seite https://reevvvooo.github.io/skigebietskarte/ abrufen und prüfen, ob die Änderung im ausgelieferten JS steckt.

## Mehrere Gebiete auf einmal

- Recherche je Gebiet parallel erledigen (z. B. mehrere Web-Abrufe gleichzeitig), aber jede Zahl einzeln belegen.
- Pisten importieren: `npm run pisten` lädt alle fehlenden Dateien in einem Durchgang (`-- --alle` lädt alles neu). Nur über `--overpass` wird je Gebiet einzeln abgefragt, mit 3 s Pause, um den Server zu schonen.
- Danach einmal `npm run pisten:anteile`.
