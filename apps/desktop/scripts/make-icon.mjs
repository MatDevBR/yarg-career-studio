// Gera build/icon.png (512 px) a partir da marca do app: quadrado arredondado com gradiente cônico
// (acento → dourado → acento) e o disco em traço escuro — o mesmo desenho do canto da barra lateral.
// Sem arte de terceiros. Uso: node apps/desktop/scripts/make-icon.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const SIZE = 512;
const SS = 4; // supersampling por eixo (anti-aliasing)
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'build', 'icon.png');

const ACCENT = [0xff, 0x3d, 0x5a];
const GOLD = [0xff, 0xc2, 0x3d];
const INK = [0x14, 0x0a, 0x0d];

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Cor (RGBA, 0–255) de um ponto em coordenadas do ícone 0..1. */
function sample(x, y) {
  // Quadrado arredondado com margem (como os ícones do Windows).
  const m = 0.06;
  const r = 0.2;
  const qx = Math.max(Math.abs(x - 0.5) - (0.5 - m - r), 0);
  const qy = Math.max(Math.abs(y - 0.5) - (0.5 - m - r), 0);
  if (Math.hypot(qx, qy) > r) return [0, 0, 0, 0];
  // Gradiente cônico a partir de 200°, como no CSS (0° = topo, sentido horário).
  let a = (Math.atan2(x - 0.5, -(y - 0.5)) * 180) / Math.PI - 200;
  a = ((a % 360) + 360) % 360;
  const t = a < 180 ? a / 180 : (360 - a) / 180;
  let c = mix(ACCENT, GOLD, t);
  // Disco: viewBox 24 do ícone "disc" (círculo r=9 e r=2, traço 2) centralizado em ~70% do quadrado.
  const u = (x - 0.5) * (24 / 0.62);
  const v = (y - 0.5) * (24 / 0.62);
  const d = Math.hypot(u, v);
  if (Math.abs(d - 9) <= 1.1 || Math.abs(d - 2) <= 1.1) c = INK;
  return [...c, 255];
}

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let py = 0; py < SIZE; py++) {
  raw[py * (SIZE * 4 + 1)] = 0; // filtro "None"
  for (let px = 0; px < SIZE; px++) {
    const acc = [0, 0, 0, 0];
    for (let sy = 0; sy < SS; sy++)
      for (let sx = 0; sx < SS; sx++) {
        const s = sample((px + (sx + 0.5) / SS) / SIZE, (py + (sy + 0.5) / SS) / SIZE);
        // Pré-multiplica pela opacidade para a borda não escurecer.
        acc[0] += s[0] * s[3];
        acc[1] += s[1] * s[3];
        acc[2] += s[2] * s[3];
        acc[3] += s[3];
      }
    const o = py * (SIZE * 4 + 1) + 1 + px * 4;
    const alpha = acc[3] / (SS * SS);
    for (let i = 0; i < 3; i++) raw[o + i] = acc[3] ? Math.round(acc[i] / acc[3]) : 0;
    raw[o + 3] = Math.round(alpha);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // profundidade
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`ícone gerado: ${out} (${png.length} bytes)`);
