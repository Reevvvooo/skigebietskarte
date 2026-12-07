import { defineConfig } from "vite";
import { execSync } from "node:child_process";
import fs from "node:fs";

// Versionsangabe: Nummer aus package.json, Build-Datum und Kurzform des Commits
const pkg = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"));
function commit(): string {
  const sha = process.env.GITHUB_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}
const d = new Date();
const datum = `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
const VERSION = ["Version " + pkg.version, datum, commit()].filter(Boolean).join(" · ");

// base "./" damit der Build auch unter einem Unterpfad (GitHub Pages) läuft
export default defineConfig({
  base: "./",
  server: { port: 5173, strictPort: true },
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  plugins: [
    {
      // %APP_VERSION% in index.html ersetzen und version.json für die Update-Prüfung ausgeben
      name: "app-version",
      transformIndexHtml: (html) => html.replaceAll("%APP_VERSION%", VERSION),
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version: VERSION }) });
      },
    },
  ],
});
