import type { Experience } from "../content";
import type { BookArt } from "../gl/Book";
import type { Theme } from "./theme";

/**
 * What is printed in the Experience book. Every page is drawn on a canvas and
 * used as a texture by src/gl/Book.ts. Lengths are in hundredths of the page's
 * height, so a page looks the same at any size.
 */

/** One plain line mark per role, by its `id`, in a 24×24 box. */
const MARKS: Record<number, string> = {
  // 8villages, farming: a sprout.
  4: "M12 21V10M12 13C7 13 4 10 4 5C9 5 12 8 12 13M12 10C12 6 15 3 20 3C20 8 17 10 12 10",
  // mbiz.co.id, web and mobile: a screen and a phone.
  1: "M13 17H3V5H20V8M8 21H13M16 11H21V21H16Z",
  // trulav.id: a heart.
  3: "M12 20C6 16 3 12.5 3 8.8C3 6 5 4 7.5 4C9.5 4 11 5 12 7C13 5 14.5 4 16.5 4C19 4 21 6 21 8.8C21 12.5 18 16 12 20Z",
  // Home Affairs, geospatial data: a map pin.
  2: "M12 21C7.5 15.5 5.5 12.3 5.5 9.2A6.5 6.5 0 0 1 18.5 9.2C18.5 12.3 16.5 15.5 12 21ZM14.3 9.2A2.3 2.3 0 1 1 9.7 9.2A2.3 2.3 0 1 1 14.3 9.2Z",
  // kyou.id, hobby goods: a box.
  5: "M12 3L20 7.4V16.6L12 21L4 16.6V7.4ZM4 7.4L12 11.8L20 7.4M12 11.8V21",
};

const pens = (theme: Theme) => {
  const sketch = theme === "sketch";
  const css = getComputedStyle(document.documentElement);
  return {
    sketch,
    paper: sketch ? "#ffffff" : "#fffdfb",
    ink: sketch ? "#2a2930" : "#3c2f59",
    soft: sketch ? "rgba(42,41,48,.62)" : "rgba(60,47,89,.68)",
    /** The teacher's red pencil. */
    mark: sketch ? "rgba(42,41,48,.75)" : "#e8638f",
    rule: sketch ? "rgba(42,41,48,.17)" : "rgba(93,120,196,.26)",
    margin: sketch ? "rgba(42,41,48,.28)" : "rgba(232,99,143,.42)",
    display: sketch ? '"Klee One", cursive' : css.getPropertyValue("--font-display").trim() || "serif",
    body: '"Klee One", "Zen Kaku Gothic New", sans-serif',
  };
};
type Pens = ReturnType<typeof pens>;
type Ctx = CanvasRenderingContext2D;

const month = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
const when = (date: string | null) => (date ? `${month.format(new Date(`${date}-01T00:00:00Z`))} ${date.slice(0, 4)}` : "Present");
export const period = (entry: Pick<Experience, "start_date" | "end_date">) => `${when(entry.start_date)} – ${when(entry.end_date)}`;

/** Break text to a width, keeping words whole. */
export const wrap = (text: string, width: number, measure: (text: string) => number): string[] => {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (line && measure(longer) > width) { lines.push(line); line = word; } else line = longer;
  }
  return line ? [...lines, line] : lines;
};

const sheet = (width: number, height: number, draw: (ctx: Ctx, w: number) => void) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * height);
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(height / 100, 0, 0, height / 100, 0, 0);
  ctx.lineCap = ctx.lineJoin = "round";
  draw(ctx, width * 100);
  return canvas;
};

const LINE = 5.6;
const TOP = 13;

const blank = (ctx: Ctx, w: number, pen: Pens) => {
  ctx.fillStyle = pen.paper;
  ctx.fillRect(0, 0, w, 100);
};

/** Notebook paper: ruled lines, and the margin beside the spine. */
const ruled = (ctx: Ctx, w: number, pen: Pens) => {
  blank(ctx, w, pen);
  ctx.lineWidth = 0.13;
  ctx.strokeStyle = pen.rule;
  ctx.beginPath();
  for (let y = TOP; y < 95; y += LINE) { ctx.moveTo(3, y); ctx.lineTo(w - 4, y); }
  ctx.stroke();
  ctx.strokeStyle = pen.margin;
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  ctx.moveTo(8.5, 0); ctx.lineTo(8.5, 100);
  ctx.stroke();
};

const words = (ctx: Ctx, text: string, x: number, y: number, font: string, color: string) => {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
};

/** The display font as large as `size`, or smaller if the text would not fit. */
const fitted = (ctx: Ctx, text: string, room: number, size: number, pen: Pens) => {
  ctx.font = `600 ${size}px ${pen.display}`;
  return `600 ${Math.min(size, (size * room) / ctx.measureText(text).width)}px ${pen.display}`;
};

const drawMark = (ctx: Ctx, id: number, x: number, y: number, size: number, pen: Pens) => {
  if (!MARKS[id]) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = pen.ink;
  ctx.lineWidth = 0.85;
  ctx.stroke(new Path2D(MARKS[id]));
  ctx.restore();
};

/** Role and description, written on the lines from line `from` down; the entry's key phrase is underlined in red pencil. */
const writing = (ctx: Ctx, entry: Experience, w: number, from: number, size: number, pen: Pens) => {
  const x = 12, width = w - x - 5.5;
  const base = (line: number) => TOP + line * LINE - 1.2;
  const measure = (text: string) => ctx.measureText(text).width;
  let line = from;
  const heading = `600 ${size * 1.45}px ${pen.display}`;
  ctx.font = heading;
  for (const part of wrap(entry.role, width, measure)) { words(ctx, part, x, base(line), heading, pen.ink); line += 1.35; }
  line = Math.ceil(line + 0.4);
  const font = `600 ${size}px ${pen.body}`;
  ctx.font = font;
  const lines = wrap(entry.description, width, measure);
  const start = entry.mark ? entry.description.indexOf(entry.mark) : -1, end = start + (entry.mark?.length ?? 0);
  let at = 0;
  lines.forEach((part, i) => {
    const y = base(line + i);
    if (start >= 0 && start < at + part.length && end > at) {
      const x0 = x + measure(part.slice(0, Math.max(0, start - at))), x1 = x + measure(part.slice(0, Math.min(part.length, end - at)));
      ctx.strokeStyle = pen.mark;
      ctx.lineWidth = 0.42;
      ctx.beginPath();
      ctx.moveTo(x0 - 0.2, y + 1.25);
      ctx.bezierCurveTo(x0 + (x1 - x0) * 0.3, y + 0.85, x0 + (x1 - x0) * 0.7, y + 1.5, x1 + 0.2, y + 1);
      ctx.stroke();
    }
    words(ctx, part, x, y, font, pen.ink);
    at += part.length + 1;
  });
};

const cloth = (width: number, height: number, pen: Pens, draw?: (ctx: Ctx, w: number) => void) => sheet(width, Math.min(height, 900), (ctx, w) => {
  ctx.fillStyle = pen.sketch ? "#fff" : "#5d4093";
  ctx.fillRect(0, 0, w, 100);
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  if (pen.sketch) {
    const hatch = (color: string, gap: number, from: number, to: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.16;
      for (let k = -100; k < w + 100; k += gap) { ctx.beginPath(); ctx.moveTo(k + random(), from); ctx.quadraticCurveTo(k + 38, 50 + random() * 2, k + 76 + random(), to); ctx.stroke(); }
    };
    hatch("rgba(42,41,48,.5)", 1.15, 100, 0);
    hatch("rgba(42,41,48,.32)", 1.5, 0, 100);
  } else {
    // The weave: threads over and under, each a little uneven.
    const thread = () => `rgba(${random() > 0.5 ? "255,240,255" : "20,4,60"},${0.03 + random() * 0.07})`;
    for (let y = 0; y < 100; y += 0.42) { ctx.fillStyle = thread(); ctx.fillRect(0, y, w, 0.2); }
    for (let x = 0; x < w; x += 0.42) { ctx.fillStyle = thread(); ctx.fillRect(x, 0, 0.2, 100); }
    // The groove where a cloth cover bends.
    ctx.fillStyle = "rgba(24,8,64,.34)";
    ctx.fillRect(4.6, 0, 0.9, 100);
    ctx.fillStyle = "rgba(255,240,255,.16)";
    ctx.fillRect(5.6, 0, 0.35, 100);
  }
  draw?.(ctx, w);
});

/** Every page of the book, for a page `height` px tall and `width` times as wide. */
export const drawBook = (entries: readonly Experience[], theme: Theme, height: number, width: number, single: boolean, title: { en: string; jp: string }): BookArt => {
  const pen = pens(theme);
  const folio = (ctx: Ctx, page: number, x: number, align: CanvasTextAlign) => {
    ctx.textAlign = align;
    words(ctx, String(page), x, 96.5, `600 2.1px ${pen.body}`, pen.soft);
    ctx.textAlign = "left";
  };
  return {
    spreads: entries.map((entry, i) => ({
      // Like a chapter's title page: a mark, whose work it was, and when.
      left: sheet(width, height, (ctx, w) => {
        blank(ctx, w, pen);
        drawMark(ctx, entry.id, w / 2 - 6, 32, 12, pen);
        ctx.textAlign = "center";
        const name = entry.keyword ?? entry.org;
        words(ctx, name, w / 2, 56, fitted(ctx, name, w - 18, 6, pen), pen.ink);
        words(ctx, period(entry), w / 2, 62.5, `600 2.9px ${pen.body}`, pen.soft);
        folio(ctx, i * 2 + 2, 5, "left");
      }),
      right: sheet(width, height, (ctx, w) => {
        ruled(ctx, w, pen);
        if (single) {
          // A phone shows only this page, so it carries the heading too.
          const name = entry.keyword ?? entry.org;
          drawMark(ctx, entry.id, 12, 9.4, 6, pen);
          words(ctx, name, 20, 13.9, fitted(ctx, name, w - 26, 4.4, pen), pen.ink);
          words(ctx, period(entry), 12, TOP + LINE * 2 - 1.2, `600 2.9px ${pen.body}`, pen.soft);
          writing(ctx, entry, w, 4, 3.4, pen);
        } else writing(ctx, entry, w, 3, 3.6, pen);
        folio(ctx, i * 2 + 3, w - 5, "right");
      }),
    })),
    cover: cloth(width, height, pen, (ctx, w) => {
      // A small pasted label.
      const wide = Math.min(38, w - 24), tall = 17, x = (w + 5) / 2 - wide / 2, y = 24;
      ctx.fillStyle = pen.paper;
      ctx.fillRect(x, y, wide, tall);
      if (pen.sketch) { ctx.strokeStyle = pen.ink; ctx.lineWidth = 0.26; ctx.strokeRect(x, y, wide, tall); }
      ctx.textAlign = "center";
      words(ctx, title.en, x + wide / 2, y + 8.6, fitted(ctx, title.en, wide - 8, 5, pen), pen.ink);
      words(ctx, title.jp, x + wide / 2, y + 13.4, `600 2.7px ${pen.body}`, pen.soft);
    }),
    cloth: cloth(width, height, pen),
  };
};
