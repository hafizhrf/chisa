/**
 * The page's sounds, cut from real recordings (art/source/sfx/, all CC0) and
 * written to public/sfx/. One-shots are trimmed and levelled; loops are evened
 * out and joined end to start. Needs ffmpeg on the PATH.
 *
 * A loop is written with PAD seconds of itself again on either side, and played
 * between those (src/lib/sfx.ts): MP3 adds a little silence at the ends, and
 * this way it is never heard.
 *
 * The song (art/source/bgm/) goes to public/bgm/ at a size fit for streaming.
 */
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "art/source/sfx"), output = path.join(root, "public/sfx");
const RATE = 44100, PAD = 0.15;
await fs.mkdir(output, { recursive: true });

/** Seconds `from`..`to` of a recording, through ffmpeg filters, as samples. */
const cut = async (file, from = 0, to = 60, filters = "anull") => {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-ss", `${from}`, "-t", `${to - from}`, "-i", path.join(source, file),
    "-ac", "1", "-af", `${filters},aresample=${RATE}`, "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 1 << 26 });
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3)));
};

const write = (name, samples) => new Promise((resolve, reject) => {
  const child = spawn("ffmpeg", ["-v", "error", "-y", "-f", "f32le", "-ar", `${RATE}`, "-ac", "1", "-i", "-",
    "-c:a", "libmp3lame", "-b:a", "96k", "-map_metadata", "-1", path.join(output, `${name}.mp3`)], { stdio: ["pipe", "inherit", "inherit"] });
  child.on("error", reject);
  child.on("close", (code) => (code ? reject(new Error(`ffmpeg failed on ${name}`)) : resolve()));
  child.stdin.end(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
});

const db = (value) => 10 ** (value / 20);
/** Loudness of the loudest 50 ms or so: what a short sound is judged by. */
const loudest = (x, n = 2205) => {
  let most = 0;
  for (let i = 0; i < x.length; i += n >> 1) {
    let sum = 0;
    const end = Math.min(x.length, i + n);
    for (let k = i; k < end; k++) sum += x[k] * x[k];
    most = Math.max(most, Math.sqrt(sum / n));
  }
  return most;
};
/** To a loudness, with peaks rounded off below full scale rather than clipped. */
const level = (x, target) => {
  const gain = db(target) / loudest(x);
  return x.map((v) => { const y = v * gain, a = Math.abs(y); return a < 0.5 ? y : Math.sign(y) * (0.5 + 0.3 * Math.tanh((a - 0.5) / 0.3)); });
};
/** Without the silence round it, and with soft ends. */
const trim = (x, fadeIn = 0.004, fadeOut = 0.05) => {
  const floor = loudest(x) * db(-34), n = 441;
  const loud = (i) => { let sum = 0; for (let k = i; k < i + n && k < x.length; k++) sum += x[k] * x[k]; return Math.sqrt(sum / n) > floor; };
  let a = 0, b = x.length - n;
  while (a < b && !loud(a)) a += n;
  while (b > a && !loud(b)) b -= n;
  const y = x.slice(Math.max(0, a - n), Math.min(x.length, b + n * 3)), i = fadeIn * RATE, o = fadeOut * RATE;
  return y.map((v, k) => v * Math.min(1, k / i, (y.length - 1 - k) / o));
};
const mix = (...parts) => {
  const y = new Float32Array(Math.max(...parts.map(([x, at]) => x.length + Math.round(at * RATE))));
  for (const [x, at, gain] of parts) x.forEach((v, i) => { y[i + Math.round(at * RATE)] += v * db(gain); });
  return y;
};
/** One piece after the other, each fading into the next. */
const join = (pieces, fade = 0.05) => pieces.reduce((all, piece) => {
  const n = Math.round(fade * RATE), y = new Float32Array(all.length + piece.length - n);
  y.set(all.subarray(0, all.length - n));
  y.set(piece.subarray(n), all.length);
  for (let i = 0; i < n; i++) { const t = (i / n) * (Math.PI / 2); y[all.length - n + i] = all[all.length - n + i] * Math.cos(t) + piece[i] * Math.sin(t); }
  return y;
});
/** Brings loud and quiet moments together: `amount` 1 is flat, 0 as recorded. */
const even = (x, amount, seconds = 0.05) => {
  const k = Math.exp(-1 / (seconds * RATE)), n = x.length, env = new Float32Array(n);
  let e = x.reduce((sum, v) => sum + v * v, 0) / n;
  const mean = e;
  for (let i = 0; i < n; i++) env[i] = e = e * k + x[i] * x[i] * (1 - k);
  for (let i = n - 1; i >= 0; i--) env[i] = e = e * k + env[i] * (1 - k);
  return x.map((v, i) => v * Math.min(8, (mean / Math.max(env[i], 1e-12)) ** (amount / 2)));
};
const loop = (x) => {
  const n = Math.round(0.12 * RATE), pad = Math.round(PAD * RATE), size = x.length - n;
  const round = x.slice(0, size);
  for (let i = 0; i < n; i++) { const t = (i / n) * (Math.PI / 2); round[i] = x[i] * Math.sin(t) + x[size + i] * Math.cos(t); }
  return Float32Array.from({ length: size + pad * 2 }, (_, i) => round[(((i - pad) % size) + size) % size]);
};
const rms = (x, target) => { const g = db(target) / Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length); return x.map((v) => Math.max(-0.95, Math.min(0.95, v * g))); };

const shot = async (name, target, samples, fades = []) => write(name, level(trim(await samples, ...fades), target));

await Promise.all([
  // Pages of a book, one per turn.
  ...[3, 5, 9, 6].map((n, i) => shot(`page-${i + 1}`, -17, cut(`page-${n}.ogg`, 0, 2, "highpass=f=110,lowpass=f=11000"))),
  // The book's cover: a slow leaf, and the board laid down at the end of it.
  shot("cover-open", -17, Promise.all([cut("page-10.ogg", 0, 2, "highpass=f=90,lowpass=f=5500,treble=g=-5:f=2600,atempo=0.8"), cut("book-place.ogg", 0, 1, "lowpass=f=1400")])
    .then(([leaf, board]) => mix([leaf, 0, 0], [board, 0.86, -13]))),
  shot("cover-shut", -18, cut("book-close.ogg", 0, 1, "lowpass=f=2600"), [0.002, 0.08]),
  // Loose sheets, sliding.
  ...[12, 6, 8].map((n, i) => shot(`slide-${i + 1}`, -20, cut(`sheet-${n}.flac`, 0, n === 8 ? 0.8 : 2, "highpass=f=160,lowpass=f=9500"), [0.02, 0.12])),
  shot("flick", -20, cut("flick.ogg", 0, 1, "highpass=f=180,lowpass=f=10000")),
  // The classroom curtains on their rail, off the harsh end of it.
  shot("curtain", -18, cut("curtains.mp3", 0.3, 1.55, "highpass=f=120,lowpass=f=6500"), [0.08, 0.35]),
  // Chalk put to the board, and laid on the desk.
  ...[[0.51, 0.62], [0.91, 1.02], [2.955, 3.07]].map(([a, b], i) => shot(`tap-${i + 1}`, -19, cut("chalk-taps.mp3", a, b, "highpass=f=140,lowpass=f=9000"), [0.002, 0.05])),
  // The last of a stick going: a sharp tap, and crumbs.
  shot("snap", -16, Promise.all([cut("chalk-taps.mp3", 2.92, 3.05, `highpass=f=300,asetrate=${RATE * 1.35}`), cut("chalk-writing.mp3", 14.64, 14.96, "highpass=f=1500")])
    .then(([tap, crumbs]) => mix([level(tap, -12), 0, 0], [level(crumbs, -12), 0.03, -9])), [0.002, 0.16]),
  shot("wipe", -20, Promise.all([cut("cloth.ogg", 0, 1, "highpass=f=220,lowpass=f=4200"), cut("cloth.ogg", 0, 1, "highpass=f=200,lowpass=f=3600,atempo=0.9")])
    .then(([one, two]) => mix([one, 0, 0], [two, 0.36, -2])), [0.02, 0.15]),

  // What goes on for as long as a hand moves.
  Promise.all([[17.54, 18.02], [11.26, 11.64], [16, 16.38], [14.64, 14.96]].map(([a, b]) => cut("chalk-writing.mp3", a, b, "highpass=f=260,lowpass=f=10500")))
    .then((pieces) => write("chalk-loop", rms(loop(even(join(pieces.map((piece) => rms(piece, -20))), 0.75, 0.03)), -21))),
  cut("pencil-lines.mp3", 17.4, 20.9, "highpass=f=300,lowpass=f=9000").then((x) => write("pencil-loop", rms(loop(even(x, 0.7)), -22))),
  // Felt and brush: the same hand, all grain taken off.
  cut("pencil-lines.mp3", 8.6, 10.5, "highpass=f=130,lowpass=f=2400,lowpass=f=3000").then((x) => write("felt-loop", rms(loop(even(x, 0.85, 0.06)), -21))),
  cut("sheet-3.flac", 0.12, 1.32, "highpass=f=180,lowpass=f=7000,treble=g=-6:f=2600").then((x) => write("rustle-loop", rms(loop(even(x, 0.6, 0.06)), -21))),
]);

// The song, from its first note: the recording opens with 1.22 s of nothing.
await fs.mkdir(path.join(root, "public/bgm"), { recursive: true });
await run("ffmpeg", ["-v", "error", "-y", "-ss", "1.22", "-i", path.join(root, "art/source/bgm/lost.mp3"), "-vn",
  "-c:a", "libmp3lame", "-b:a", "128k", "-map_metadata", "-1", path.join(root, "public/bgm/lost.mp3")]);

const files = await fs.readdir(output);
const sizes = await Promise.all(files.map((file) => fs.stat(path.join(output, file)).then(({ size }) => size)));
console.log(`${files.length} sounds, ${Math.round(sizes.reduce((a, b) => a + b, 0) / 1024)} KB in public/sfx`);
