// Generates the PWA icons as PNGs with no image dependencies.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = new URL("../public/icons/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

const paper = [33, 29, 24];
const brass = [201, 160, 106];
const glow = [246, 235, 205];

/** A lantern: body, handle, warm core. `inset` keeps art inside the maskable safe zone. */
function lantern(x, y, size, inset) {
  const s = size;
  const cx = s / 2;
  const cy = s / 2;
  const k = (1 - inset) * s;
  const u = k / 100;
  const nx = (x - cx) / u;
  const ny = (y - cy) / u;
  const px = Math.abs(nx);
  const py = ny;

  // handle arc
  const hd = Math.hypot(px, py + 30);
  if (hd < 20 && hd > 15 && py < -12) return brass;
  // cap
  if (px < 15 && py > -20 && py < -14) return brass;
  // body: tapered
  const halfW = 13 + (py + 12) * 0.06;
  if (py >= -14 && py <= 30 && px < halfW) {
    // frame
    if (px > halfW - 3 || py < -11 || py > 27) return brass;
    // warm core
    const core = Math.hypot(px, py - 6);
    if (core < 8) return glow;
    if (core < 12) {
      const t = (core - 8) / 4;
      return [
        Math.round(glow[0] * (1 - t) + 120 * t),
        Math.round(glow[1] * (1 - t) + 84 * t),
        Math.round(glow[2] * (1 - t) + 40 * t)
      ];
    }
    return [58, 48, 34];
  }
  // base
  if (px < 16 && py >= 30 && py < 34) return brass;
  return paper;
}

function withBackground(fn, bg) {
  return (x, y, s) => {
    const v = fn(x, y, s);
    return v === bg ? [bg[0], bg[1], bg[2], 255] : [v[0], v[1], v[2], 255];
  };
}

const mask = (x, y, s) => {
  const cx = x - s / 2 + 0.5;
  const cy = y - s / 2 + 0.5;
  const r = s / 2 - 1;
  const rad = s * 0.22;
  const ax = Math.abs(cx);
  const ay = Math.abs(cy);
  const inRound = ax < r - rad || ay < r - rad || Math.hypot(ax - (r - rad), ay - (r - rad)) < rad;
  return inRound ? lantern(x, y, s, 0.2) : [0, 0, 0];
};

writeFileSync(join(out, "icon-192.png"), png(192, withBackground(mask, paper)));
writeFileSync(join(out, "icon-512.png"), png(512, withBackground(mask, paper)));
writeFileSync(join(out, "apple-touch-icon.png"), png(180, withBackground(mask, paper)));
writeFileSync(
  join(out, "maskable-512.png"),
  png(512, withBackground((x, y, s) => lantern(x, y, s, 0.32), paper))
);
console.log("icons written to public/icons");
