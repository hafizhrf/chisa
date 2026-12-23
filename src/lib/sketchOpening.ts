/**
 * The opening in the sketch theme: on a blank sheet a frame is ruled and her
 * face drawn in it, unhurried, and it fades as the room is drawn around the same
 * spot. `draw(t)` paints any moment of it.
 *
 * The picture is a detail of the scene, drawn for this at its own size by
 * `npm run sketch-assets`.
 */
import { loadOrder, tracing } from "./drawing";

const FACE = "/sketch/intro/face.webp";
/** In seconds: the frame is ruled, the picture drawn in it, and both fade. */
const RULE = [0.05, 0.75], DRAW = [0.25, 1.85], FADE = [1.95, 2.5];
/** When the pencil may start on the room, when the title does, and the end. */
export const OPENING = { room: 2, title: 2.6, end: 2.7 };

const span = (t: number, [a, b]: number[]) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);

export class SketchOpening {
  private ctx: CanvasRenderingContext2D;
  private image: HTMLImageElement | null = null;
  private traced = document.createElement("canvas");
  private trace: ReturnType<typeof tracing> = null;
  private gone = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
  }

  /** Resolves when the picture is in. Without it the frame stays empty. */
  async load() {
    const image = new Image(), order = loadOrder(FACE).catch(() => null);
    image.src = FACE;
    try { await image.decode(); } catch { return; }
    this.image = image;
    this.traced.width = image.naturalWidth;
    this.traced.height = image.naturalHeight;
    const map = await order;
    if (map && !this.gone) this.trace = tracing(image, map, this.traced);
  }

  dispose() {
    this.gone = true;
    this.trace?.remove();
  }

  /** The pencil can be heard. */
  heard(t: number) { return t > RULE[0] && t < DRAW[1] - 0.15; }

  draw(t: number) {
    const { canvas, ctx, image, trace, traced } = this, { clientWidth: w, clientHeight: h } = canvas;
    const dpr = Math.min(window.devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const stays = 1 - ease(span(t, FADE));
    if (stays <= 0) return;
    // The sheet, until the room's own white takes over.
    ctx.globalAlpha = stays;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);

    const tall = Math.min(h * 0.5, w * 0.72), wide = tall * 0.786, x = (w - wide) / 2, y = (h - tall) / 2;
    const drawn = ease(span(t, DRAW));
    if (image && drawn > 0) {
      if (trace) trace.draw(drawn);
      else ctx.globalAlpha = stays * drawn;
      ctx.drawImage(trace ? traced : image, x, y, wide, tall);
    }

    // Four ruled lines, each a little past the corner.
    ctx.globalAlpha = stays * 0.9;
    ctx.strokeStyle = "#2a2930";
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    const over = 9, right = x + wide, foot = y + tall, ruled = span(t, RULE) * 2.2;
    ctx.beginPath();
    [[x - over, y, right + over, y + 1], [right, y - over, right - 1, foot + over], [x - over, foot, right + over, foot - 1], [x, y - over, x + 1, foot + over]].forEach(([ax, ay, bx, by], i) => {
      const p = ease(Math.min(1, Math.max(0, ruled - i * 0.4)));
      if (p <= 0) return;
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + (bx - ax) * p, ay + (by - ay) * p);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
