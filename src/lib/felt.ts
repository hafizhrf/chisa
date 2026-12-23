/**
 * The board eraser. The felt lifts most of the chalk it runs into, but keeps
 * hold of it: the dust rides along underneath, each strip of felt carrying its
 * own, and is rubbed back onto the board behind the hand in ragged streaks
 * that thin out the further they are dragged. Where the hand turns or lets go,
 * what had piled up at the front stays behind.
 */

/** Across the felt, and along one stride's worth of board, in the little pictures of what it holds. */
const LANES = 64;
const CELL = 8;
/** One stride, and where the felt picks up and lays down, as parts of its width. */
const STRIDE = 0.2;
const FRONT = 0.3;
const BACK = 0.5;
/** So many strides pass before what the front ran into comes out at the back. */
const UNDER = Math.round((FRONT + BACK) / STRIDE);
/** Looking at a canvas makes the browser copy all of it, so the felt looks this many strides ahead at once. */
const AHEAD = 4;
/** The streaks' pattern: so many texels to a felt's width, and in all. */
const RAG = 128;
const RAGS = 512;

/**
 * How much chalk one short move of the eraser takes, 0..1, where the felt bites
 * hardest. Every spot is passed over by many short moves or by a few long ones;
 * either way one wipe comes to the same, and leaves a trace for the next.
 */
export const rub = (step: number, width: number) => 1 - Math.exp((-2.3 * step) / (width + step));

/** A steady random number for a spot, so a repaint leaves the same traces. */
const chance = (a: number, b: number) => { const n = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return n - Math.floor(n); };
const ease = (t: number) => t * t * (3 - 2 * t);
const step = (a: number, b: number, x: number) => ease(Math.min(1, Math.max(0, (x - a) / (b - a))));
/** Smooth noise, coming round again after `every` cells of x (and of y, if given). */
const noise = (x: number, y: number, seed: number, every: number, everyY = 1e6) => {
  const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j);
  const at = (a: number, b: number) => chance((a % every) + seed * 17, (b % everyY) + seed);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
};

const sheet = (width: number, height: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d")!;
};
/** A picture that is only see-through or not: what is laid through it keeps its colour. */
const wipeOff = (ctx: CanvasRenderingContext2D) => {
  ctx.resetTransform();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
};
const mask = (width: number, height: number, take: (x: number, y: number) => number) => {
  const ctx = sheet(width, height), image = ctx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) image.data[i * 4 + 3] = take(i % width, (i / width) | 0) * 255;
  ctx.putImageData(image, 0, 0);
  return ctx.canvas;
};

/** The felt from edge to edge. It lies flat on the board, so it wipes its whole width, only a touch lighter towards the sides. */
const bite = (width: number) => mask(1, width, (_, y) => {
  const v = y / width;
  return (0.84 + 0.16 * noise(v * 7, 0, 9, 1e6)) * (0.55 + 0.45 * step(0, 0.1, Math.min(v, 1 - v)));
});

/** Which strips of the felt let go of their dust, and when: a film, with long streaks in it, broken up, none quite like the next. */
const streaks = () => mask(RAGS + RAG, LANES, (x, y) => {
  const u = (x % RAGS) / RAG, v = y / LANES;
  const strip = noise(v * 6, 0, 5, 1e6) * 0.6 + noise(v * 21, 0, 6, 1e6) * 0.4;
  const patch = noise(u * 2, v * 6, 11, 8), ragged = noise(u * 9, v * 26, 12, 36);
  const streak = step(0.36, 0.86, strip + (patch - 0.5) * 0.5 + (ragged - 0.5) * 0.2) * (0.45 + 0.55 * patch);
  return (0.13 + 0.87 * streak) * step(0, 0.14, Math.min(v, 1 - v));
});

/** Dust catches on the board's high spots in flakes. The same spots every time. */
const flakes = () => mask(256, 256, (x, y) => {
  const rough = noise(x / 8, y / 8, 21, 32, 32) * 0.5 + noise(x / 4, y / 4, 22, 64, 64) * 0.32 + noise(x / 2, y / 2, 23, 128, 128) * 0.18;
  return 0.2 + 0.8 * step(0.4, 0.6, rough);
});

export class Felt {
  private wide = 0;
  private stride = 0;
  private grip!: CanvasPattern;
  private flake!: CanvasPattern;
  private streak!: HTMLCanvasElement;
  /** What lies under the felt and just ahead of it, a stride to a picture; and what it carries, strip by strip. */
  private under = Array.from({ length: UNDER + AHEAD }, () => sheet(CELL, LANES));
  private load = sheet(1, LANES);
  private smear = sheet(1, 1);
  private strides = 0;
  /** The first stride whose strip of board has not been looked at yet. */
  private unseen = 0;
  private travel = 0;
  private slip = 0;
  private x = 0;
  private y = 0;
  private goal: [number, number] = [0, 0];
  /** The felt lies along this line and moves up or down it (`way`), so its strips stay where they are when the hand goes back. */
  private ax = 1;
  private ay = 0;
  private way = 1;

  /**
   * `echo` is the same board at `scale` of its size. The felt looks at that one, as looking means copying it.
   * All of these canvases live on the graphics card: passing pictures between there and main memory is slower still.
   */
  constructor(private board: CanvasRenderingContext2D, private echo: CanvasRenderingContext2D, private scale: number) {
    this.load.imageSmoothingQuality = "high";
  }

  /** `wide` in the board's own pixels, of which there are `dpr` to one on the page. */
  fit(wide: number, dpr: number) {
    if (wide === this.wide) return;
    this.wide = wide;
    this.stride = Math.max(4, Math.round(wide * STRIDE));
    this.grip = this.board.createPattern(bite(wide), "repeat")!;
    this.streak ??= streaks();
    this.smear = sheet(this.stride * 2, wide);
    this.flake = this.smear.createPattern(flakes(), "repeat")!;
    this.grain = dpr;
  }
  private grain = 1;

  /** Put a clean felt on the board. */
  down(x: number, y: number) {
    this.x = x;
    this.y = y;
    this.goal = [x, y];
    this.strides = this.unseen = 0;
    this.slip = chance(Math.round((x / this.wide) * 20), Math.round((y / this.wide) * 20));
    this.travel = this.slip * this.wide * 4;
    [this.load, ...this.under].forEach(wipeOff);
  }

  /** The felt goes stride by stride, however the pointer jumps; a rest shorter than that waits for the next move. */
  drag(x: number, y: number) {
    this.goal = [x, y];
    for (;;) {
      const far = Math.hypot(x - this.x, y - this.y);
      if (far < this.stride) return;
      this.move(this.x + ((x - this.x) * this.stride) / far, this.y + ((y - this.y) * this.stride) / far, this.stride);
    }
  }

  lift() {
    const far = Math.hypot(this.goal[0] - this.x, this.goal[1] - this.y);
    if (far > 1) this.move(...this.goal, far);
    if (this.strides) this.drop();
  }

  private move(x: number, y: number, far: number) {
    const { board, wide } = this, ux = (x - this.x) / far, uy = (y - this.y) / far;
    if (!this.strides) { this.ax = ux; this.ay = uy; this.way = 1; }
    else {
      const along = this.way * (ux * this.ax + uy * this.ay);
      if (along < -0.35) { this.drop(); this.way = -this.way; }
      const bx = this.ax * 0.65 + this.way * ux * 0.35, by = this.ay * 0.65 + this.way * uy * 0.35, long = Math.hypot(bx, by) || 1;
      this.ax = bx / long;
      this.ay = by / long;
    }

    const fromX = this.x, fromY = this.y;
    this.x = x;
    this.y = y;
    // Set down, it already has chalk under all of it.
    if (this.strides >= this.unseen) {
      for (let i = this.strides ? 0 : 1 - UNDER; i < AHEAD; i++) this.pick(this.cell(this.strides + i), this.way * (FRONT * wide + i * this.stride));
      this.unseen = this.strides + AHEAD;
    }
    const out = this.cell(++this.strides - UNDER);
    this.travel += this.way * far;

    // The hand never presses evenly: here and there more is left.
    const turned = (Math.atan2(this.ay, this.ax) * 180) / Math.PI + (this.way < 0 ? 180 : 0);
    this.grip.setTransform(new DOMMatrix().translateSelf(x, y).rotateSelf(turned).translateSelf(0, (this.slip - 0.5) * wide));
    const taken = rub(far, wide) * (0.62 + 0.38 * noise(x / wide / 1.4, y / wide / 1.4, 31, 1e6));
    for (const ctx of [board, this.echo]) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = taken;
      ctx.strokeStyle = this.grip;
      ctx.lineCap = "round";
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // What it holds thins out; a little at a time would get stuck on whole numbers.
    if (this.strides % 3 === 0) this.shed(0.2);
    this.soak(out, 1);
    this.lay(this.way > 0 ? -BACK * wide - this.stride * 2 : BACK * wide, 0.8);
  }

  private cell(stride: number) { return this.under[(stride + UNDER) % this.under.length]; }

  /** Look at the strip of board across the felt, `u` along from its middle, before it is wiped. */
  private pick(cell: CanvasRenderingContext2D, u: number) {
    const { ax, ay, wide, x, y } = this, kx = CELL / this.stride, ky = LANES / wide;
    cell.globalCompositeOperation = "copy";
    cell.setTransform(kx * ax, -ky * ay, kx * ay, ky * ax, -kx * (ax * x + ay * y + u) + CELL / 2, -ky * (ax * y - ay * x - wide / 2));
    const { canvas } = this.echo;
    cell.drawImage(canvas, 0, 0, canvas.width / this.scale, canvas.height / this.scale);
    // Only loose chalk comes along: the thinner the film, the better it sticks. Without this it would be pushed about forever.
    cell.globalCompositeOperation = "destination-in";
    cell.resetTransform();
    cell.drawImage(cell.canvas, 0, 0);
  }

  private soak(cell: CanvasRenderingContext2D, much: number) {
    this.load.globalCompositeOperation = "source-over";
    this.load.globalAlpha = much;
    this.load.drawImage(cell.canvas, 0, 0, 1, LANES);
  }

  private shed(much: number) {
    this.load.globalCompositeOperation = "destination-out";
    this.load.globalAlpha = much;
    this.load.fillRect(0, 0, 1, LANES);
  }

  /** Rub some of it back onto the board: a strip across the felt, two strides long, from `u` along. Each fades into the next. */
  private lay(u: number, much: number) {
    const { ax, ay, board, smear, stride, wide } = this, long = stride * 2;
    smear.globalCompositeOperation = "copy";
    smear.drawImage(this.load.canvas, 0, 0, 1, LANES, 0, 0, long, wide);
    smear.globalCompositeOperation = "destination-in";
    const scale = RAG / wide, from = ((((this.travel + u) * scale) % RAGS) + RAGS) % RAGS;
    smear.drawImage(this.streak, from, 0, long * scale, LANES, 0, 0, long, wide);
    const fade = smear.createLinearGradient(0, 0, long, 0);
    fade.addColorStop(0, "transparent");
    fade.addColorStop(0.5, "#000");
    fade.addColorStop(1, "transparent");
    smear.fillStyle = fade;
    smear.fillRect(0, 0, long, wide);
    const ox = this.x + ax * u + (ay * wide) / 2, oy = this.y + ay * u - (ax * wide) / 2;
    this.flake.setTransform(new DOMMatrix([ax, ay, -ay, ax, ox, oy]).invertSelf().scaleSelf(this.grain));
    smear.fillStyle = this.flake;
    smear.fillRect(0, 0, long, wide);

    for (const [ctx, k] of [[board, 1], [this.echo, this.scale]] as const) {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = much;
      ctx.setTransform(ax * k, ay * k, -ay * k, ax * k, ox * k, oy * k);
      ctx.drawImage(smear.canvas, 0, 0);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.globalAlpha = 1;
    }
  }

  /** The hand turns back or lets go: the dust pushed along in front is left there. */
  private drop() {
    for (let i = 1; i < UNDER; i++) this.soak(this.cell(this.strides - i), 0.3);
    this.under.forEach(wipeOff);
    this.unseen = 0;
    this.lay((this.way > 0 ? FRONT : -FRONT) * this.wide - this.stride, 0.65);
    this.shed(0.45);
  }
}
