import { defineConfig } from "vite";

// base "./" damit der Build auch unter einem Unterpfad (GitHub Pages) läuft
export default defineConfig({
  base: "./",
  server: { port: 5173, strictPort: true },
});
