/**
 * Pictures for the doodle board (src/sections/Doodle.tsx), written to
 * public/doodle/: the chalkboard, and the girl with her book cut off its green
 * screen. The source illustrations stay untouched.
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, "public/doodle");
await fs.mkdir(output, { recursive: true });

// The old smears are quietened, so what gets drawn on top stands out.
const slate = { r: 66, g: 92, b: 92 };
await sharp(path.join(root, "public/bg/blackboard.jpg")).resize(2000)
  .composite([{ input: { create: { width: 2000, height: Math.round((2000 * 768) / 1369), channels: 4, background: { ...slate, alpha: 0.55 } } } }])
  .webp({ quality: 86 }).toFile(path.join(output, "board.webp"));

const { data, info } = await sharp(path.join(root, "art/source/Gemini_Generated_Image_bgztblbgztblbgzt.jpg"))
  .removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info;
const smoothstep = (a, b, value) => {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const rgba = Buffer.alloc(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
  const excess = g - Math.max(r, b);
  rgba[i * 4] = r;
  // Remove green spill only where the screen contaminated the antialiased edge.
  rgba[i * 4 + 1] = excess > 12 ? Math.min(g, Math.max(r, b)) : g;
  rgba[i * 4 + 2] = b;
  rgba[i * 4 + 3] = Math.round((1 - smoothstep(12, 78, excess)) * 255);
}
// The source crops the top of her head (x 1175–1611 of its first row): draw the missing curve.
const TOP = 64, SEAM = 6;
const crown = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${TOP + SEAM}">
  <defs><linearGradient id="g"><stop offset="0" stop-color="#6d5a6f"/><stop offset=".12" stop-color="#5a4c60"/><stop offset=".6" stop-color="#554b5e"/><stop offset="1" stop-color="#50485a"/></linearGradient></defs>
  <path d="M1172 ${TOP + SEAM}C1262 ${TOP - 38} 1330 14 1396 14S1530 ${TOP - 38} 1613 ${TOP + SEAM}Z" fill="url(#g)"/>
  <path d="M1172 ${TOP + 3}C1262 ${TOP - 40} 1330 14 1396 14S1530 ${TOP - 40} 1613 ${TOP + 3}" fill="none" stroke="#1d1a20" stroke-width="4.5"/>
  <path d="M1326 ${TOP + SEAM}C1336 ${TOP - 14} 1346 34 1354 24C1354 40 1362 ${TOP - 10} 1384 ${TOP + SEAM}Z" fill="#463c50"/>
</svg>`);
const girl = await sharp({ create: { width: W, height: H + TOP, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: crown, left: 0, top: 0 }, { input: rgba, raw: { width: W, height: H, channels: 4 }, left: 0, top: TOP }])
  // Only the part of the frame she is in.
  .png().toBuffer();
const box = { left: 660, top: 0, width: 1460, height: H + TOP };
for (const width of [800, 1460]) {
  await sharp(girl).extract(box).resize(width).webp({ quality: 88, alphaQuality: 95 }).toFile(path.join(output, `girl-${width}.webp`));
}
console.log(`Written to public/doodle (girl ${box.width}×${box.height})`);
