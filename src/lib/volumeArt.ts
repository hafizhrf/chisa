/**
 * The volume control, drawn. A speaker with something coming out of it that
 * moves with the song and is as long as it is loud:
 *
 * - in colour, the gold ribbon from the classroom, with a cherry blossom on
 *   its end that rolls along and sheds petals;
 * - in pencil, a scribble following the song's spectrum, drawn by a pencil
 *   that turns round to rub out when the volume goes down.
 *
 * Switched off, it falls limp from the speaker. All sizes are CSS px.
 */
import { hearSong } from "./bgm";

export const ART = { width: 236, height: 112, row: 29 };
/** Where the slider runs, from silent to full. */
export const TRACK = { from: 54, to: 194 };
/** The speaker's mouth, and how far the ribbon reaches while the slider is put away. */
const MOUTH = 28, SHUT = 32;

const TAU = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The same "chance" for the same numbers, so that a drawing holds still between two shakes. */
const chance = (i: number, seed: number) => {
  const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Something that follows its target with weight. */
class Spring {
  speed = 0;
  constructor(public value: number, private stiff: number, private damp: number) {}
  step(to: number, dt: number) {
    this.speed += ((to - this.value) * this.stiff - this.speed * this.damp) * dt;
    this.value += this.speed * dt;
  }
  set(to: number) { this.value = to; this.speed = 0; }
  rests(at: number) { return Math.abs(this.value - at) < 0.002 && Math.abs(this.speed) < 0.01; }
}

export interface Dial {
  open: boolean;
  on: boolean;
  /** 0..1 */
  level: number;
  dragging: boolean;
  sketch: boolean;
  still: boolean;
}

interface Bit { x: number; y: number; vx: number; vy: number; turn: number; spin: number; life: number; size: number; rubber: boolean }
interface Spot { x: number; y: number; s: number }

const GOLD = { front: "#ebb669", back: "#cb8d50", edge: "#7b4c36" };
const PETAL = { fill: "#fbd3e0", deep: "#f39dba", edge: "#c8628a", heart: "#fff0ae" };
const NAVY = "#433363", GRAPHITE = "#2a2930";

export class VolumeArt {
  private open = new Spring(0, 210, 19);
  private level = new Spring(0, 190, 19);
  private limp = new Spring(1, 95, 9);
  /** 0 the pencil's point is down, 1 its rubber. */
  private flip = new Spring(0, 260, 24);
  private roll = 0;
  private time = 0;
  private beat = 0;
  private calm = 0;
  private hit = 0;
  private bits: Bit[] = [];
  /** How far the scribble reached before it was rubbed out. */
  private smudge = 0;
  private endX = 0;
  private shake = 0;
  private seed = 1;

  /** Nothing moves any more, so there is nothing to draw. */
  settled(dial: Dial) {
    const level = dial.on ? dial.level : 0;
    return (!dial.on || dial.still) && !this.bits.length && this.open.rests(+dial.open) && this.level.rests(level) && this.limp.rests(level ? 0 : 1);
  }

  step(dial: Dial, dt: number) {
    const level = dial.on ? dial.level : 0, before = this.level.value;
    if (dial.still) {
      this.open.set(+dial.open);
      this.level.set(level);
      this.limp.set(level ? 0 : 1);
      this.flip.set(0);
      this.bits = [];
      this.smudge = 0;
      return;
    }
    // Small steps: springs this stiff burst when a frame comes late.
    for (let left = Math.min(dt, 0.06); left > 0; left -= 0.008) {
      const h = Math.min(left, 0.008);
      this.open.step(+dial.open, h);
      // Under the hand it keeps up with the hand.
      if (dial.dragging) { this.level.speed = 0; this.level.value += (level - this.level.value) * (1 - Math.exp(-h * 32)); }
      else this.level.step(level, h);
      this.limp.step(level ? 0 : 1, h);
      const going = this.level.value - before;
      this.flip.step(going < -0.0004 ? 1 : going > 0.0004 ? 0 : this.flip.value > 0.5 && dial.dragging ? 1 : 0, h);
    }
    this.time += dt;
    this.shake += dt;
    // A drawing on twos and threes, as animators call it.
    if (this.shake > 0.11) { this.shake = 0; this.seed = (this.seed % 97) + 1; }

    const song = dial.on ? hearSong() : null, now = song?.beat ?? 0;
    this.calm += (now - this.calm) * (1 - Math.exp(-dt * 2.2));
    const punch = clamp((now - this.calm) * 5);
    if (punch > 0.55 && this.hit < 0.3 && dial.open && !dial.sketch && this.bits.length < 26) this.shed(1, 0.5);
    this.hit = Math.max(punch, this.hit * Math.exp(-dt * 7));
    this.beat += ((song ? 0.35 + now * 0.45 : 0.12) - this.beat) * (1 - Math.exp(-dt * 6));

    const moved = (this.level.value - before) * (TRACK.to - TRACK.from);
    this.roll += moved / 8;
    if (dial.open && Math.abs(moved) > 0.25 && Math.random() < Math.abs(moved) * (dial.sketch ? 0.55 : 0.16) && this.bits.length < 40) this.shed(1, 1, moved);
    this.smudge = Math.max(this.endX, this.smudge - dt * 46);

    this.bits = this.bits.filter((bit) => {
      bit.life -= dt * (dial.sketch ? 1.3 : 0.62);
      bit.vy += dt * (dial.sketch ? 210 : 26);
      if (!dial.sketch) bit.vx += Math.cos(this.time * 3 + bit.size * 9) * dt * 46;
      bit.x += bit.vx * dt;
      bit.y += Math.min(bit.vy, dial.sketch ? 200 : 34) * dt;
      bit.turn += bit.spin * dt;
      return bit.life > 0 && bit.y < ART.height + 8;
    });
  }

  private shed(count: number, strength: number, moved = 0) {
    for (let i = 0; i < count; i++) {
      this.bits.push({
        x: this.endX + (Math.random() - 0.5) * 8, y: ART.row + 3 + Math.random() * 5,
        vx: (Math.random() - 0.4) * 34 * strength - clamp(moved, -4, 4) * 7, vy: -14 * Math.random() * strength,
        turn: Math.random() * TAU, spin: (Math.random() - 0.5) * 7, life: 1, size: 0.75 + Math.random() * 0.5, rubber: moved < 0,
      });
    }
  }

  /** The line from the speaker's mouth: waving with the song, or hanging down. */
  private line(dial: Dial): Spot[] {
    const open = this.open.value, limp = this.limp.value;
    const end = mix(MOUTH + SHUT, mix(TRACK.from, TRACK.to, this.level.value), clamp(open, 0, 1.15));
    const long = Math.max(6, end - MOUTH), n = Math.max(6, Math.round(long / 2.6)), ds = long / n;
    // Louder is wilder, but a quiet song still moves it.
    const wild = dial.still ? 3.2 : (2 + this.beat * 5 + this.hit * 4.5) * (0.55 + 0.6 * Math.sqrt(clamp(this.level.value))) * (dial.sketch ? 0.45 : 1);
    const t = this.time, spots: Spot[] = [];
    let x = MOUTH, y = ART.row;
    for (let i = 0; i <= n; i++) {
      const s = i * ds, near = clamp(s / 20) * (1 - 0.45 * open * (i / n) ** 3);
      const wave = near * wild * (0.62 * Math.sin(s * 0.088 - t * 4.1) + 0.38 * Math.sin(s * 0.16 - t * 6.3 + 1)) * (1 - 0.75 * clamp(limp));
      spots.push({ x, y: y + wave, s });
      const bend = limp * Math.min(1.32, s * 0.11) + (dial.still ? 0 : limp * 0.07 * Math.sin(t * 1.7 + s * 0.05));
      x += Math.cos(bend) * ds * (1 - 0.18 * clamp(limp));
      y += Math.sin(bend) * ds * (1 - 0.18 * clamp(limp));
    }
    return spots;
  }

  draw(ctx: CanvasRenderingContext2D, dial: Dial) {
    ctx.clearRect(0, 0, ART.width, ART.height);
    ctx.lineCap = ctx.lineJoin = "round";
    const line = this.line(dial), tip = line[line.length - 1], open = clamp(this.open.value), limp = clamp(this.limp.value);
    // Where the hand holds it: on the end of the line, or at the start of the track with the line fallen off it.
    const hold = { x: mix(tip.x, TRACK.from, limp), y: mix(tip.y, ART.row, limp) };
    this.endX = hold.x;
    if (open > 0.02) this.rail(ctx, dial, hold.x, open);
    if (dial.sketch) this.scribble(ctx, line, limp);
    else this.ribbon(ctx, line);
    this.speaker(ctx, dial, limp);
    for (const bit of this.bits) (dial.sketch ? this.crumb : this.petal)(ctx, bit);
    if (open > 0.02) {
      if (dial.sketch) this.pencil(ctx, hold, open);
      else this.blossom(ctx, hold, open);
      this.figure(ctx, dial, hold.x, open);
    }
  }

  /** What is still to go. */
  private rail(ctx: CanvasRenderingContext2D, dial: Dial, from: number, open: number) {
    const start = from + 13, to = mix(start, TRACK.to, open);
    if (to - start < 4) return;
    ctx.globalAlpha = open;
    for (const [color, width] of [["rgba(255,255,255,0.9)", 4], [dial.sketch ? GRAPHITE : NAVY, 1.3]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      if (dial.sketch) {
        ctx.moveTo(start, ART.row);
        for (let x = start; x < to; x += 9) ctx.lineTo(Math.min(to, x + 9), ART.row + (chance(Math.round(x), 3) - 0.5) * 1.8);
      } else for (let x = TRACK.to; x > start; x -= 7) { ctx.moveTo(x, ART.row); ctx.lineTo(x + 0.01, ART.row); }
      if (width < 2) ctx.globalAlpha = open * (dial.sketch ? 0.45 : 0.6);
      if (width < 2 && !dial.sketch) ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private ribbon(ctx: CanvasRenderingContext2D, line: Spot[]) {
    const trace = () => { ctx.beginPath(); line.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
    trace();
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.lineWidth = 9.5;
    ctx.stroke();
    // It twists as it flies: seen edge on where the width passes zero, and from behind after that.
    const wide = line.map(({ s }) => 3.6 * (0.3 + Math.cos(s * 0.062 - this.time * 2.1)) * (0.6 + 0.4 * clamp(s / 10)));
    const side = line.map((spot, i) => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const w = Math.sign(wide[i] || 1) * Math.max(0.7, Math.abs(wide[i]));
      return { ax: spot.x - ((b.y - a.y) / l) * w, ay: spot.y + ((b.x - a.x) / l) * w, bx: spot.x + ((b.y - a.y) / l) * w, by: spot.y - ((b.x - a.x) / l) * w };
    });
    for (let from = 0; from < line.length - 1;) {
      const front = wide[from + 1] > 0;
      let to = from + 1;
      while (to < line.length - 1 && wide[to + 1] > 0 === front) to++;
      ctx.beginPath();
      for (let i = from; i <= to; i++) ctx.lineTo(side[i].ax, side[i].ay);
      for (let i = to; i >= from; i--) ctx.lineTo(side[i].bx, side[i].by);
      ctx.closePath();
      ctx.fillStyle = front ? GOLD.front : GOLD.back;
      ctx.fill();
      ctx.strokeStyle = GOLD.edge;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      from = to;
    }
  }

  private scribble(ctx: CanvasRenderingContext2D, line: Spot[], limp: number) {
    const last = line[line.length - 1], song = this.time ? hearSong() : null, { seed } = this;
    if (this.smudge > last.x + 3 && limp < 0.5) {
      // What the rubber left behind.
      ctx.strokeStyle = "rgba(42,41,48,0.16)";
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(last.x + 4, ART.row); ctx.lineTo(this.smudge, ART.row + 1); ctx.stroke();
    }
    const tall = 2.5 + 11 * Math.sqrt(clamp(this.level.value));
    const zig = line.map(({ x, y, s }, i) => {
      const loud = song ? song.at(i / line.length) ** 1.6 : 0.25 + 0.2 * Math.sin(s * 0.3);
      const high = (1 + tall * loud * (0.75 + 0.25 * this.hit)) * clamp(s / 7) * (1 - 0.92 * limp);
      return { x: x + (chance(i, seed) - 0.5) * 1.2 + (i % 2 ? 0.9 : -0.9), y: y + (i % 2 ? -high : high) + (chance(i, seed + 40) - 0.5) * 1.1 };
    });
    const trace = (points: { x: number; y: number }[]) => { ctx.beginPath(); points.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
    trace(zig);
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = GRAPHITE;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    // Gone over once more, lighter, as one does.
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 0.9;
    trace(line.map(({ x, y }, i) => ({ x, y: y + (chance(i >> 1, seed + 9) - 0.5) * 2.4 })));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private speaker(ctx: CanvasRenderingContext2D, dial: Dial, limp: number) {
    const color = dial.sketch ? GRAPHITE : NAVY, big = 1 + this.hit * 0.13;
    ctx.save();
    ctx.translate(20, ART.row);
    ctx.scale(big, big);
    const box = (wobble = 0) => {
      const at = (i: number) => (wobble ? (chance(i, this.seed + wobble) - 0.5) * 1.1 : 0);
      ctx.beginPath();
      [[-7, -3.4], [-2.6, -3.4], [4, -8.6], [4, 8.6], [-2.6, 3.4], [-7, 3.4]].forEach(([x, y], i) => ctx.lineTo(x + at(i), y + at(i + 10)));
      ctx.closePath();
    };
    box();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = dial.sketch ? "#fff" : color;
    ctx.fill();
    ctx.strokeStyle = color;
    if (dial.sketch) {
      ctx.save();
      ctx.clip();
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let x = -16; x < 14; x += 2.7) { ctx.moveTo(x, 9); ctx.lineTo(x + 11, -9); }
      ctx.stroke();
      ctx.restore();
      ctx.lineWidth = 1.2;
      for (const wobble of [1, 23]) { box(wobble); ctx.stroke(); }
    } else { ctx.lineWidth = 1.6; ctx.stroke(); }
    // Struck out in one go when it is off.
    if (limp > 0.02) {
      for (const [stroke, width] of [["#fff", 5], [dial.sketch ? GRAPHITE : "#ee7aa8", 2]] as const) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(-9, -9.5); ctx.lineTo(-9 + 17 * limp, -9.5 + 19 * limp); ctx.stroke();
      }
    }
    ctx.restore();
  }

  private blossom(ctx: CanvasRenderingContext2D, at: { x: number; y: number }, open: number) {
    const size = open * (1 + this.hit * 0.2);
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(this.roll + (1 - open) * -2.4);
    ctx.scale(size, size);
    const petals = () => {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU, p = (r: number, off: number) => [Math.cos(a + off) * r, Math.sin(a + off) * r] as const;
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(...p(6, -0.62), ...p(11.5, -0.5), ...p(11, -0.14));
        ctx.lineTo(...p(9.3, 0));
        ctx.lineTo(...p(11, 0.14));
        ctx.bezierCurveTo(...p(11.5, 0.5), ...p(6, 0.62), 0, 0);
      }
    };
    petals();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4;
    ctx.stroke();
    const blush = ctx.createRadialGradient(0, 0, 1, 0, 0, 11);
    blush.addColorStop(0, PETAL.deep);
    blush.addColorStop(0.65, PETAL.fill);
    ctx.fillStyle = blush;
    ctx.fill();
    ctx.strokeStyle = PETAL.edge;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = PETAL.heart;
    for (let i = 0; i < 5; i++) { const a = ((i + 0.5) / 5) * TAU; ctx.beginPath(); ctx.arc(Math.cos(a) * 2.7, Math.sin(a) * 2.7, 0.95, 0, TAU); ctx.fill(); }
    ctx.restore();
  }

  private petal(ctx: CanvasRenderingContext2D, bit: Bit) {
    ctx.save();
    ctx.globalAlpha = clamp(bit.life * 2.2);
    ctx.translate(bit.x, bit.y);
    ctx.rotate(bit.turn);
    // Turning over as it falls.
    ctx.scale(bit.size, bit.size * (0.35 + 0.65 * Math.abs(Math.cos(bit.turn * 1.4))));
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.bezierCurveTo(-2, -4, 3, -3.8, 4.4, -1);
    ctx.lineTo(3.4, 0);
    ctx.lineTo(4.4, 1);
    ctx.bezierCurveTo(3, 3.8, -2, 4, -4, 0);
    ctx.fillStyle = PETAL.fill;
    ctx.strokeStyle = PETAL.edge;
    ctx.lineWidth = 0.8;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private crumb(ctx: CanvasRenderingContext2D, bit: Bit) {
    ctx.save();
    ctx.globalAlpha = clamp(bit.life * 2) * (bit.rubber ? 0.75 : 0.9);
    ctx.translate(bit.x, bit.y);
    ctx.rotate(bit.turn);
    ctx.strokeStyle = GRAPHITE;
    ctx.fillStyle = "#e9e9ec";
    // Rubber comes off in rolls, graphite as dust.
    if (bit.rubber) { ctx.lineWidth = 0.7; ctx.beginPath(); ctx.ellipse(0, 0, 3 * bit.size, 1.1, 0, 0, TAU); ctx.fill(); ctx.stroke(); }
    else { ctx.fillStyle = GRAPHITE; ctx.fillRect(0, 0, 1.3 * bit.size, 1.1 * bit.size); }
    ctx.restore();
  }

  private pencil(ctx: CanvasRenderingContext2D, at: { x: number; y: number }, open: number) {
    const half = 17, lean = -0.66 + Math.sin(this.time * 21) * clamp(Math.abs(this.level.speed), 0, 0.12);
    ctx.save();
    ctx.globalAlpha = open;
    // It turns about its middle, so either end can come down on the same point.
    ctx.translate(at.x + Math.cos(lean) * half * open, at.y + Math.sin(lean) * half * open);
    ctx.rotate(lean + this.flip.value * Math.PI);
    ctx.scale(open, open);
    const body = () => { ctx.beginPath(); ctx.moveTo(-half, 0); ctx.lineTo(-half + 8, -3.6); ctx.lineTo(half - 1, -3.6); ctx.quadraticCurveTo(half + 1.2, 0, half - 1, 3.6); ctx.lineTo(-half + 8, 3.6); ctx.closePath(); };
    body();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.strokeStyle = GRAPHITE;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-half + 8, -3.6); ctx.quadraticCurveTo(-half + 9.6, 0, -half + 8, 3.6);
    ctx.moveTo(-half + 9, -1.1); ctx.lineTo(half - 9, -1.1);
    for (const x of [half - 8.6, half - 6.4]) { ctx.moveTo(x, -3.6); ctx.lineTo(x, 3.6); }
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = "#b9b8bf";
    ctx.fillRect(half - 5.9, -3, 5.4, 6);
    ctx.fillStyle = GRAPHITE;
    ctx.beginPath(); ctx.moveTo(-half, 0); ctx.lineTo(-half + 3.4, -1.55); ctx.lineTo(-half + 3.4, 1.55); ctx.fill();
    ctx.restore();
  }

  private figure(ctx: CanvasRenderingContext2D, dial: Dial, x: number, open: number) {
    const text = `${Math.round(dial.on ? dial.level * 100 : 0)}%`;
    ctx.globalAlpha = clamp(open * 2 - 1);
    ctx.font = '600 13px "Klee One", "Zen Kaku Gothic New", cursive';
    ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 4;
    ctx.strokeText(text, x, ART.row + 31);
    ctx.fillStyle = dial.sketch ? GRAPHITE : NAVY;
    ctx.fillText(text, x, ART.row + 31);
    ctx.globalAlpha = 1;
  }
}
