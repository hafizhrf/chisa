/**
 * Redraws the finished art in pencil for the rough-sketch theme. Every image
 * the page shows gets a twin under public/sketch/ at the same path, size and
 * alpha (always .webp), so src/lib/theme.ts can swap one for the other without
 * anything moving. The source art is only read.
 *
 * Lines come from a difference of Gaussians (darker than its surroundings is
 * where the art has an outline); hatching follows how dark the picture is.
 * public/sketch/order/ says when each pixel gets drawn (see stroke-order.mjs).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { strokeOrder } from "./stroke-order.mjs";

const root = path.resolve(import.meta.dirname, "..");
const pub = path.join(root, "public");
const out = path.join(pub, "sketch");

const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Value noise on a fixed 256×256 lattice, so a rebuild draws the same picture.
const lattice = new Float32Array(65536);
let seed = 11;
for (let i = 0; i < lattice.length; i++) { seed = (seed * 16807) % 2147483647; lattice[i] = seed / 2147483647; }
const hash = (x, y) => lattice[((y & 255) << 8) | (x & 255)];
const noise = (x, y) => {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
};

/** Where a pixel lies among slanted strokes: which one (with a hand's waver), and how far along it. */
const slanted = (angle, gap) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return (x, y) => {
    const along = c * x - s * y, over = s * x + c * y;
    return { along, across: (over + (noise(along * 0.011, over * 0.011) - 0.5) * gap * 2.6) / gap };
  };
};

/** One direction of pencil strokes: each has its own weight and lifts off the paper here and there. */
const hatcher = (angle, gap) => {
  const salt = Math.round(angle * 31 + 200), slant = slanted(angle, gap);
  return (x, y, dark) => {
    const { along: qx, across: qy } = slant(x, y);
    const id = Math.floor(qy);
    const own = hash(id, salt);
    const at = Math.abs(qy - id - 0.5 + (own - 0.5) * 0.34);
    const along = noise(qx * 0.013 + own * 90, id);
    const width = (0.13 + 0.2 * dark) * (0.55 + 0.75 * along);
    return smooth(width, width * 0.35, at) * (0.5 + 0.5 * own) * smooth(0.12, 0.34, along + dark * 0.4);
  };
};

const draw = async ({ src, as = null, crop = null, gain = 1, toneGain = 1, gap = 10, sizes: fixed = null, blank = null, drawnIn = true }) => {
  let image = sharp(path.join(pub, src));
  let { width: W, height: H, hasAlpha } = await image.metadata();
  if (crop) {
    // A detail is enlarged first and then drawn, so its lines are as fine as any other picture's.
    const [left, top, width, height] = crop;
    [W, H] = [1200, Math.round((1200 * height) / width)];
    image = sharp(await image.extract({ left, top, width, height }).resize(W, H, { kernel: "lanczos3" }).png().toBuffer());
  }
  const raw = { raw: { width: W, height: H, channels: 1 } };
  const grey = (buffer, sigma) => sharp(buffer, raw).blur(sigma).extractChannel(0).raw().toBuffer();
  const luma = await image.clone().flatten({ background: "#ffffff" }).greyscale().extractChannel(0).raw().toBuffer();
  const mask = hasAlpha ? await image.clone().ensureAlpha().extractChannel(3).raw().toBuffer() : null;
  const [near, far, broad, soft] = await Promise.all([grey(luma, 1.1), grey(luma, 4.2), grey(luma, 9), mask && grey(mask, 1.8)]);

  const line = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    line[i] = smooth(0.016, 0.1, ((far[i] - near[i]) / 255) * gain);
    // A pale cut-out has no outline of its own against the paper: give it one along its edge.
    if (soft) line[i] = Math.max(line[i], smooth(0.97, 0.72, soft[i] / 255) * 0.85);
  }
  if (blank) for (let y = blank.y; y < blank.y + blank.h; y++) line.fill(0, y * W + blank.x, y * W + blank.x + blank.w);

  const one = hatcher(0.72, gap), two = hatcher(0.98, gap * 0.92), three = hatcher(-0.5, gap * 0.8);
  const paint = () => {
    const channels = mask ? 4 : 3;
    const data = Buffer.alloc(W * H * channels);
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        const o = i * channels;
        let g = 0;
        if (!mask || mask[i]) {
          const tooth = noise(x * 0.55, y * 0.55) * 0.6 + noise(x * 1.1 + 50, y * 1.1) * 0.4;
          g = line[i] * (0.7 + 0.4 * tooth);
          // A second, looser line that wanders off the first.
          const lx = Math.round(x + (noise(x * 0.0033 + 3, y * 0.0033) - 0.5) * gap * 1.5);
          const ly = Math.round(y + (noise(x * 0.0033, y * 0.0033 + 40) - 0.5) * gap * 1.5);
          if (lx >= 0 && ly >= 0 && lx < W && ly < H) g = Math.max(g, line[ly * W + lx] * 0.46 * smooth(0.2, 0.75, tooth + noise(x * 0.0045, y * 0.0045) * 0.4));
          const t = Math.pow(clamp((0.94 - broad[i] / 255) * 1.12 * toneGain), 1.15) + (noise(x * 0.006, y * 0.006) - 0.5) * 0.09;
          let h = 0;
          if (t > 0.13) h = one(x, y, t) * smooth(0.13, 0.36, t) * 0.5;
          if (t > 0.42) h = Math.max(h, two(x, y, t) * smooth(0.42, 0.62, t) * 0.66);
          if (t > 0.58) h = Math.max(h, three(x, y, t) * smooth(0.58, 0.78, t) * 0.8);
          h += smooth(0.6, 0.95, t) * 0.34;
          g = Math.max(g, h * (0.5 + 0.66 * tooth));
        }
        const a = clamp(g) * 0.93;
        data[o] = 255 - a * 217; data[o + 1] = 255 - a * 218; data[o + 2] = 255 - a * 213;
        if (mask) data[o + 3] = mask[i];
      }
    }
    return sharp(data, { raw: { width: W, height: H, channels } });
  };
  const save = async (picture, name, width) => {
    const file = path.join(out, `${name}.webp`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await (width && width < W ? picture.clone().resize(width) : picture.clone()).webp({ quality: 62, alphaQuality: 90, effort: 5 }).toFile(file);
  };
  const base = as ?? src.replace(/\.\w+$/, "");
  const sized = base.match(/^(.*)-(\d+)$/);
  const full = paint();
  if (!sized) await save(full, base);
  else for (const width of fixed ?? await siblings(sized[1])) await save(full, `${sized[1]}-${width}`, width);

  if (!drawnIn) return;
  const { order, w, h } = strokeOrder(line, W, H, slanted(0.72, gap), noise);
  const file = path.join(out, "order", `${sized ? sized[1] : base}.webp`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await sharp(order, { raw: { width: w, height: h, channels: 1 } }).webp({ quality: 72, effort: 5 }).toFile(file);
};

/** The widths this image is served at. */
const siblings = async (base) => {
  const dir = path.join(pub, path.dirname(base)), name = path.basename(base);
  return (await fs.readdir(dir)).map((f) => f.match(/^(.*)-(\d+)\.webp$/)).filter((m) => m?.[1] === name).map((m) => +m[2]);
};

if (!isMainThread) {
  parentPort.on("message", async (job) => { await draw(job); parentPort.postMessage(job.src); });
} else {
  const list = async (dir, test) => (await fs.readdir(path.join(pub, dir))).filter((f) => test.test(f)).map((f) => `${dir}/${f}`);
  // Hatching is spaced for the size each picture is usually seen at.
  const jobs = [
    { src: "bg/scene-2738.webp" },
    { src: "bg/scene-still-2738.webp", drawnIn: false },
    // The panel of the opening (src/lib/sketchOpening.ts): [left, top, width, height] of the scene.
    { src: "bg/scene-still-2738.webp", as: "intro/face", crop: [1180, 400, 440, 560], gain: 2, gap: 13 },
    { src: "bg/desk-topdown-2738.webp" },
    // Drawn in step with the desk above it.
    { src: "bg/desk-sleep-2738.webp", drawnIn: false },
    { src: "bg/contact-sky-2738.webp", gain: 2.2, toneGain: 0.55 },
    // Its outlines are pale violet on violet, so it needs a lower threshold.
    { src: "experience/hallway-2738.webp", gain: 1.7 },
    { src: "doodle/board.webp", gap: 11, gain: 0.35 },
    { src: "doodle/girl-1460.webp", gap: 9 },
    ...(await list("sprites", /\.png$/)).map((src) => ({
      src,
      // The source has a speck of garbled lettering on the rail's left end.
      ...(src.endsWith("contact-character-rail.png") ? { blank: { x: 0, y: 912, w: 130, h: 20 } } : {}),
    })),
    ...(await list("works", /-1600\.webp$/)).map((src) => ({ src, gap: 9, sizes: [800, 1600] })),
  ];
  const only = process.argv[2];
  const queue = only ? jobs.filter((j) => (j.as ?? j.src).includes(only)) : jobs;
  if (!only) await fs.rm(out, { recursive: true, force: true });
  await Promise.all(Array.from({ length: Math.min(6, Math.max(1, availableParallelism() - 2)) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url));
    const next = () => { const job = queue.shift(); if (job) worker.postMessage(job); else worker.terminate().then(resolve); };
    worker.on("message", (src) => { console.log(src); next(); });
    worker.on("error", reject);
    next();
  })));
  let total = 0;
  for (const file of await fs.readdir(out, { recursive: true, withFileTypes: true })) {
    if (file.isFile()) total += (await fs.stat(path.join(file.parentPath, file.name))).size;
  }
  console.log(`Pencil twins written to public/sketch (${(total / 1048576).toFixed(1)} MB for every size)`);
}
