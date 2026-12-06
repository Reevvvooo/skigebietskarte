# Skigebietsanalyse – Hinweise für Claude

Statische Web-App (Vite, TypeScript, MapLibre GL), deutsche Oberfläche, mobil zuerst. Wird per GitHub Actions auf GitHub Pages veröffentlicht: https://reevvvooo.github.io/skigebietskarte/

- **Neues Skigebiet einfügen:** Schritt-für-Schritt-Anleitung in [docs/neues-skigebiet.md](docs/neues-skigebiet.md). Vor jeder Ergänzung lesen.
- Nur committen und pushen, wenn der Nutzer es ausdrücklich sagt.
- Keine Zahlen oder Links raten. Alles prüfen, Quellen mit Datum festhalten.
- Keine API-Schlüssel im Code. Jede neue Datenquelle braucht eine Quellenangabe (Karte, `index.html`, `README.md`).
- Bei automatischen Abrufen einen ehrlichen User-Agent verwenden, nie einen Browser vortäuschen.
- Vor dem Abschluss: `npx tsc --noEmit`, `npx vite build`, dann im eingebauten Browser auf Desktop und Handy testen.
