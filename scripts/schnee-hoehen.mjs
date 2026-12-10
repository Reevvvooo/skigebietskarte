// Erzeugt einmalig das Höhenbild für die Schneeprognose (public/schnee/hoehen.dat)
// aus den Mapzen Terrain Tiles (AWS Open Data, Terrarium-Kodierung, Zoom 7,
// etwa 830 m pro Pixel). Das Bild liegt im Web-Mercator-Raster und deckt genau
// das Gebiet aus schnee-raster.mjs ab.
//
//   npm run schnee:hoehen
//
// Dateiformat (gzip): uint32 LE Länge des Kopfs, Kopf als JSON, danach
// Höhe je Pixel (uint8, Zeile für Zeile von Nord nach Süd) in Stufen von stepM.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { AREA } from "./schnee-raster.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "schnee", "hoehen.dat");
const UA = "skigebietskarte-datenimport/1.0 (+https://github.com/Reevvvooo/skigebietskarte)";
const TILE_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const Z = 7;
const STEP_M = 20; // 0–5100 m in 256 Stufen

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Weltpixel (Web Mercator) bei Zoom Z */
const worldX = (lon) => ((lon + 180) / 360) * 256 * 2 ** Z;
const worldY = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** Z;
};

/** Minimaler PNG-Dekoder für 8-Bit-RGB/RGBA ohne Interlacing (Terrarium-Kacheln) */
function decodePng(buf) {
  let pos = 8;
  let width = 0, height = 0, colorType = 0, bitDepth = 0, interlace = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  if (bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6))
    throw new Error(`PNG-Format nicht unterstützt (Farbtyp ${colorType}, ${bitDepth} Bit)`);
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0;
      const b = y > 0 ? out[dst - stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[dst - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[dst + x] = v & 255;
    }
  }
  return { width, height, bpp, data: out };
}

const x0 = Math.floor(worldX(AREA.west));
const x1 = Math.ceil(worldX(AREA.east));
const y0 = Math.floor(worldY(AREA.north));
const y1 = Math.ceil(worldY(AREA.south));
const width = x1 - x0;
const height = y1 - y0;
const pix = new Uint8Array(width * height);

const tx0 = Math.floor(x0 / 256), tx1 = Math.floor((x1 - 1) / 256);
const ty0 = Math.floor(y0 / 256), ty1 = Math.floor((y1 - 1) / 256);
console.log(`Höhenbild ${width} × ${height} px aus ${(tx1 - tx0 + 1) * (ty1 - ty0 + 1)} Kacheln (Zoom ${Z})`);

for (let ty = ty0; ty <= ty1; ty++) {
  for (let tx = tx0; tx <= tx1; tx++) {
    const res = await fetch(TILE_URL(Z, tx, ty), { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`Kachel ${Z}/${tx}/${ty}: HTTP ${res.status}`);
    const png = decodePng(Buffer.from(await res.arrayBuffer()));
    for (let py = 0; py < 256; py++) {
      const gy = ty * 256 + py - y0;
      if (gy < 0 || gy >= height) continue;
      for (let px = 0; px < 256; px++) {
        const gx = tx * 256 + px - x0;
        if (gx < 0 || gx >= width) continue;
        const o = (py * png.width + px) * png.bpp;
        const m = png.data[o] * 256 + png.data[o + 1] + png.data[o + 2] / 256 - 32768;
        pix[gy * width + gx] = Math.max(0, Math.min(255, Math.round(m / STEP_M)));
      }
    }
    process.stdout.write(".");
    await sleep(150);
  }
}
console.log();

// Ecken des Bildes in Grad (für die MapLibre-Bildquelle)
const lonOf = (x) => (x / (256 * 2 ** Z)) * 360 - 180;
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (256 * 2 ** Z)))) * 180) / Math.PI;
const kopf = {
  version: 1,
  width,
  height,
  stepM: STEP_M,
  west: lonOf(x0),
  east: lonOf(x1),
  north: latOf(y0),
  south: latOf(y1),
  quelle: "Mapzen Terrain Tiles (AWS Open Data), Zoom 7",
};
const kopfBytes = Buffer.from(JSON.stringify(kopf));
const len = Buffer.alloc(4);
len.writeUInt32LE(kopfBytes.length);
const gz = zlib.gzipSync(Buffer.concat([len, kopfBytes, pix]), { level: 9 });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, gz);
console.log(`Geschrieben: ${path.relative(ROOT, OUT)} (${(gz.length / 1024).toFixed(0)} KB)`, kopf);
