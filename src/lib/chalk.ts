/**
 * The drawing on the doodle board. Marks are kept as points (in thousandths of
 * the board's height, x from its middle), so the drawing survives a resize and
 * a change of theme, and is remembered in this browser.
 */
import { Felt } from "./felt";

export type Chalk = "white" | "pink" | "blue" | "yellow";
export type Tool = Chalk | "eraser";
export interface Mark { tool: Tool; pts: number[] }

const COLORS: Record<Chalk, string> = { white: "#f6f3ea", pink: "#f3a3b9", blue: "#9fd0ee", yellow: "#f4dc8b" };
/** With the page in pencil the pieces are four grades of graphite. */
const PENCILS: Record<Chalk, string> = { white: "#2a2930", pink: "#77757f", blue: "#504e57", yellow: "#a19fa8" };
export const inkOf = (chalk: Chalk, sketch: boolean) => (sketch ? PENCILS : COLORS)[chalk];

/** How far a whole stick draws, in the same thousandths: some eighteen strokes across the board. */
const STICK = 16000;
/** The pieces lying on the desk have been used before. 1 is a whole stick. */
export const PIECES: Record<Chalk, number> = { white: 1, pink: 0.68, blue: 0.84, yellow: 0.51 };
/** What is left of a piece after drawing that far; the last crumb goes too, so it does end. */
export const wear = (left: number, far: number) => {
  const now = left - far / STICK;
  return now < 0.004 ? 0 : now;
};

const KEY = "mv-portfolio:doodle";
/** Roughly half a megabyte of drawing; past that the oldest marks go. */
const MOST = 60000;

const TOOLS: Tool[] = ["white", "pink", "blue", "yellow", "eraser"];

/** Only what this page could have written itself comes back out of storage. */
export const parseMarks = (json: string | null): Mark[] | null => {
  if (json === null) return null;
  try {
    const list: unknown = JSON.parse(json);
    if (!Array.isArray(list)) return null;
    return list.filter((mark): mark is Mark =>
      TOOLS.includes(mark?.tool) && Array.isArray(mark.pts) && mark.pts.length >= 2 && mark.pts.length % 2 === 0 && mark.pts.every(Number.isFinite));
  } catch {
    return null;
  }
};

/** Wiping takes far longer to repeat than drawing does, so it counts for more. */
const weight = ({ tool, pts }: Mark) => pts.length * (tool === "eraser" ? 5 : 1);
/** Drop the oldest marks until the drawing fits. */
export const trimMarks = (marks: Mark[], most = MOST): Mark[] => {
  let total = marks.reduce((sum, mark) => sum + weight(mark), 0), from = 0;
  while (total > most && from < marks.length - 1) total -= weight(marks[from++]);
  return from ? marks.slice(from) : marks;
};

export const loadMarks = () => {
  try { return parseMarks(window.localStorage.getItem(KEY)); } catch { return null; }
};
const saveMarks = (marks: Mark[]) => {
  try { window.localStorage.setItem(KEY, JSON.stringify(marks)); } catch { /* Storage can be full or blocked: the drawing still holds for this visit. */ }
};

/** A cat under the moon, already on the board. In a box where 100 is a quarter of the board's height. */
const STARTER: [Chalk, string][] = [
  ["white", "M38 62C28 52 28 38 34 30L33 13L45 22Q52 20 59 22L71 13L70 30C76 38 76 52 66 62"],
  ["white", "M38 62C28 74 25 92 27 104L77 104C79 92 76 74 66 62"],
  ["white", "M77 101C93 106 101 93 95 81C91 72 98 65 105 69"],
  ["white", "M43 41L43 47"], ["white", "M61 41L61 47"], ["pink", "M50 51L54 51L52 54L50 51"],
  ["white", "M30 47L17 44"], ["white", "M30 53L18 55"], ["white", "M74 47L87 44"], ["white", "M74 53L86 55"],
  ["white", "M47 104L47 93"], ["white", "M57 104L57 93"],
  ["yellow", "M116 -32C101 -28 97 -9 109 -1C120 6 133 -1 135 -12C126 -6 113 -10 111 -20C110 -25 112 -29 116 -32"],
  ["yellow", "M84 -26L84 -16"], ["yellow", "M79 -21L89 -21"], ["blue", "M140 22L140 30"], ["blue", "M136 26L144 26"],
];
const starter = (): Mark[] => STARTER.map(([tool, d]) => {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  const length = path.getTotalLength(), steps = Math.max(2, Math.round(length / 3));
  const pts: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const { x, y } = path.getPointAtLength((length * i) / steps);
    pts.push(Math.round((x - 62) * 2.3), Math.round(y * 2.3 + 385));
  }
  return { tool, pts };
});

/** Chalk only takes on the high points of a board, and always the same ones. */
const grain = (() => {
  let mask: Float32Array | null = null;
  return (size: number) => {
    if (mask) return mask;
    let seed = 7;
    const raw = Float32Array.from({ length: size * size }, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    const at = (x: number, y: number) => raw[((y + size) % size) * size + ((x + size) % size)];
    mask = Float32Array.from(raw, (value, i) => {
      const x = i % size, y = (i / size) | 0;
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += at(x + dx, y + dy);
      return Math.min(1, Math.max(0, ((sum / 9) * 0.75 + value * 0.25 - 0.36) * 9));
    });
    return mask;
  };
})();

interface Speck { x: number; y: number; vx: number; vy: number; life: number; size: number; color: string }

export class Chalkboard {
  marks: Mark[] = [];
  /** Something is on the board. */
  onChange?: (count: number) => void;
  /** A piece got shorter, ran out (0) or was replaced (1). */
  onWear?: (chalk: Chalk, left: number) => void;
  private left = { ...PIECES };
  private ctx: CanvasRenderingContext2D;
  private air: CanvasRenderingContext2D;
  private felt: Felt;
  private patterns = new Map<Chalk, CanvasPattern>();
  private specks: Speck[] = [];
  private live: Mark | null = null;
  private waiting: Mark[] = [];
  private reach = 0;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private sketch = false;

  constructor(private canvas: HTMLCanvasElement, private dust: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    this.air = dust.getContext("2d")!;
    this.felt = new Felt(this.ctx);
  }

  get drawing() { return this.live !== null; }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.dpr = Math.min(2, window.devicePixelRatio);
    this.felt.fit(Math.round(Math.max(38, h * 0.075) * this.dpr), this.dpr);
    for (const canvas of [this.canvas, this.dust]) { canvas.width = Math.round(w * this.dpr); canvas.height = Math.round(h * this.dpr); }
    this.repaint();
  }

  setSketch(on: boolean) {
    this.sketch = on;
    this.patterns.clear();
    this.repaint();
  }

  /** What was drawn last time, or the cat, drawn while you watch (unless `still`). */
  open(still: boolean) {
    const kept = loadMarks();
    if (kept) { this.marks = kept; this.repaint(); }
    else if (still) { this.marks = starter(); this.repaint(); }
    else this.waiting = starter();
    this.onChange?.(this.marks.length + this.waiting.length);
  }

  private point(x: number, y: number) { return [Math.round(((x - this.w / 2) / this.h) * 1000), Math.round((y / this.h) * 1000)]; }

  begin(tool: Tool, x: number, y: number) {
    this.hurry();
    if (tool !== "eraser" && !this.left[tool]) return;
    this.live = { tool, pts: this.point(x, y) };
    this.marks.push(this.live);
    // Even a dot costs a little.
    this.use(tool, x, y, 24);
  }

  /** Drawing wears the chalk down. With the last of it the line breaks off in a burst of crumbs. */
  private use(tool: Tool, x: number, y: number, far: number) {
    if (tool === "eraser") return;
    const left = (this.left[tool] = wear(this.left[tool], far));
    if (!left) { this.puff(x, y, tool, 34, 3.4); this.end(); }
    this.onWear?.(tool, left);
  }

  /** A whole new stick. */
  renew(chalk: Chalk) {
    this.left[chalk] = 1;
    this.onWear?.(chalk, 1);
  }

  extend(x: number, y: number) {
    if (!this.live) return;
    const { pts, tool } = this.live, [px, py] = this.point(x, y);
    const n = pts.length, step = Math.hypot(px - pts[n - 2], py - pts[n - 1]);
    if (step < (tool === "eraser" ? 8 : 2)) return;
    pts.push(px, py);
    this.paint(this.live, n / 2);
    // A stub crumbles more than it draws.
    const stub = tool !== "eraser" && this.left[tool] < 0.14;
    if (Math.random() < step / (stub ? 9 : 26)) this.puff(x, y, tool, tool === "eraser" ? 3 : 1);
    this.use(tool, x, y, step);
  }

  end() {
    if (!this.live) return;
    this.finish(this.live);
    this.live = null;
    this.changed();
  }

  undo() {
    this.hurry();
    this.marks.pop();
    this.repaint();
    this.changed();
  }

  clear() {
    this.waiting = [];
    this.marks = [];
    this.repaint();
    this.changed();
  }

  private changed() {
    // Well below the limit, or every next stroke would mean doing it again.
    if (trimMarks(this.marks) !== this.marks) { this.marks = trimMarks(this.marks, MOST * 0.8); this.repaint(); }
    saveMarks(this.marks);
    this.onChange?.(this.marks.length);
  }

  /** Put down at once whatever the cat still lacks. */
  private hurry() {
    if (!this.waiting.length) return;
    this.marks.push(...this.waiting);
    this.waiting = [];
    this.repaint();
  }

  private ink(chalk: Chalk) {
    let ink = this.patterns.get(chalk);
    if (ink) return ink;
    const size = 192, tile = document.createElement("canvas");
    tile.width = tile.height = size;
    const ctx = tile.getContext("2d")!, image = ctx.createImageData(size, size);
    const color = parseInt(inkOf(chalk, this.sketch).slice(1), 16);
    grain(size).forEach((take, i) => {
      image.data[i * 4] = color >> 16; image.data[i * 4 + 1] = (color >> 8) & 255; image.data[i * 4 + 2] = color & 255;
      image.data[i * 4 + 3] = (this.sketch ? 0.55 + 0.4 * take : 0.16 + 0.82 * take) * 255;
    });
    ctx.putImageData(image, 0, 0);
    ink = this.ctx.createPattern(tile, "repeat")!;
    this.patterns.set(chalk, ink);
    return ink;
  }

  private brush(chalk: Chalk) {
    const { ctx, h, dpr } = this;
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = this.ink(chalk);
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(this.sketch ? 2.6 : 4.5, h * (this.sketch ? 0.0042 : 0.0085)) * dpr;
  }

  private xy({ pts }: Mark, i: number): [number, number] {
    const { w, h, dpr } = this;
    return [(w / 2 + (pts[i * 2] / 1000) * h) * dpr, (pts[i * 2 + 1] / 1000) * h * dpr];
  }

  /** Points are joined by curves through the middles between them; this one needs the points from `i` on. */
  private paint(mark: Mark, i: number, to = mark.pts.length / 2) {
    if (mark.tool === "eraser") {
      if (i <= 1) this.felt.down(...this.xy(mark, 0));
      for (let k = Math.max(1, i); k < to; k++) this.felt.drag(...this.xy(mark, k));
      return;
    }
    this.brush(mark.tool);
    const { ctx } = this;
    ctx.beginPath();
    for (let k = Math.max(1, i); k < to; k++) {
      const [ax, ay] = this.xy(mark, Math.max(0, k - 2)), [bx, by] = this.xy(mark, k - 1), [cx, cy] = this.xy(mark, k);
      if (k === Math.max(1, i)) ctx.moveTo(k === 1 ? bx : (ax + bx) / 2, k === 1 ? by : (ay + by) / 2);
      ctx.quadraticCurveTo(bx, by, (bx + cx) / 2, (by + cy) / 2);
    }
    ctx.stroke();
  }

  private finish(mark: Mark) {
    const n = mark.pts.length / 2;
    if (mark.tool === "eraser") { if (n > 1) this.felt.lift(); return; }
    this.brush(mark.tool);
    const [bx, by] = this.xy(mark, n - 1), [ax, ay] = this.xy(mark, Math.max(0, n - 2));
    this.ctx.beginPath();
    this.ctx.moveTo(n > 1 ? (ax + bx) / 2 : bx - 0.5, n > 1 ? (ay + by) / 2 : by);
    this.ctx.lineTo(bx, by);
    this.ctx.stroke();
  }

  private repaint() {
    this.ctx.globalCompositeOperation = "source-over";
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (const mark of this.marks) { this.paint(mark, 1); if (mark !== this.live) this.finish(mark); }
  }

  puff(x: number, y: number, tool: Tool, count: number, burst = 1) {
    const color = tool === "eraser" ? (this.sketch ? "#8b8993" : "#d9dcd6") : inkOf(tool, this.sketch);
    for (let i = 0; i < count && this.specks.length < 160; i++) {
      this.specks.push({ x: x + (Math.random() - 0.5) * 10, y: y + Math.random() * 6, vx: (Math.random() - 0.5) * 26 * burst, vy: 10 + Math.random() * 40 - (burst - 1) * 34, life: 1, size: 0.8 + Math.random() * 1.8 * Math.sqrt(burst), color });
    }
  }

  tick(dt: number) {
    const next = this.waiting[0];
    if (next) {
      // The cat is drawn at a hand's pace.
      const total = next.pts.length / 2, from = this.reach;
      this.reach = Math.min(total, this.reach + Math.max(1, Math.round(dt * 105)));
      this.paint(next, Math.max(1, from), this.reach);
      if (this.reach >= total) { this.finish(next); this.marks.push(next); this.waiting.shift(); this.reach = 0; }
    }
    if (!this.specks.length) return;
    const { air, dpr } = this;
    air.clearRect(0, 0, this.dust.width, this.dust.height);
    this.specks = this.specks.filter((speck) => {
      speck.life -= dt * 0.75;
      speck.vy += dt * 190;
      speck.x += speck.vx * dt;
      speck.y += speck.vy * dt;
      if (speck.life <= 0 || speck.y > this.h) return false;
      air.globalAlpha = Math.min(1, speck.life * 1.6) * 0.8;
      air.fillStyle = speck.color;
      air.fillRect(speck.x * dpr, speck.y * dpr, speck.size * dpr, speck.size * dpr);
      return true;
    });
  }

  /** The board as a picture, with `backing` filling it the way CSS `cover` does. */
  picture(backing: HTMLImageElement | null, faint: number) {
    const out = document.createElement("canvas");
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out.width, out.height);
    if (backing?.naturalWidth) {
      const scale = Math.max(out.width / backing.naturalWidth, out.height / backing.naturalHeight);
      const w = backing.naturalWidth * scale, h = backing.naturalHeight * scale;
      ctx.globalAlpha = faint;
      ctx.drawImage(backing, (out.width - w) / 2, (out.height - h) / 2, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(this.canvas, 0, 0);
    return new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
  }
}
