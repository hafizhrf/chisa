import gsap from "gsap";
import { isReduced } from "./motion";
import { getTheme, orderOf } from "./theme";

/**
 * Pictures that arrive by being drawn. Each has a map (public/sketch/order/) of
 * when the pencil reaches every pixel: the outlines first, each along its own
 * length, then the hatching. Showing the pixels whose moment has passed draws
 * the picture.
 *
 * In the sketch theme a picture is drawn whenever it comes on screen. Changing
 * the theme draws the ones on screen afresh, in colour as well. This module does
 * the page's own images (see DrawnImage); the room's layers do the same in
 * src/gl/Stage.ts.
 */
export const drawing = {
  /** The intro holds the pencil until its curtains part. */
  open: false,
};

export interface SheetOptions {
  /** A cut-out is a blank paper shape until drawn, hiding what is behind it. Otherwise undrawn is see-through. */
  paper?: boolean;
  seconds?: number;
  delay?: number;
  /** Selector of a white layer lying over the picture: drawing waits until it lifts. */
  cover?: string;
}

interface Sheet extends Required<Omit<SheetOptions, "cover">> {
  cover?: string;
  img: HTMLImageElement;
  canvas: HTMLCanvasElement;
  /** How far to draw for now (0..1). */
  upTo: number;
  /** Seconds of drawing done; below zero it is still waiting its turn. */
  clock: number;
  drawn: boolean;
  /** Changes when the picture does, so a late download is not mistaken for the current one. */
  take: number;
  state: "idle" | "loading" | "ready";
  picture?: WebGLTexture;
  order?: WebGLTexture;
  shown: number;
}

const sheets = new Set<Sheet>();

/** Is the point under a (nearly) opaque part of that layer? */
export const covered = (selector: string, x = window.innerWidth / 2, y = window.innerHeight / 2) => {
  const layer = document.querySelector<HTMLElement>(selector);
  if (!layer) return false;
  const style = getComputedStyle(layer);
  if (style.visibility === "hidden" || Number(style.opacity) < 0.6) return false;
  const box = layer.getBoundingClientRect();
  return box.left <= x && box.right >= x && box.top <= y && box.bottom >= y;
};

const orders = new Map<string, Promise<HTMLImageElement>>();
/** The map for a picture, fetched once. */
export const loadOrder = (src: string): Promise<HTMLImageElement> => {
  const path = orderOf(src);
  let found = orders.get(path);
  if (!found) {
    const image = new Image();
    image.src = path;
    found = image.decode().then(() => image);
    // A failed download can be tried again, but not on every frame.
    found.catch(() => setTimeout(() => orders.delete(path), 10000));
    orders.set(path, found);
  }
  return found;
};

const VERTEX = `#version 300 es
in vec2 at;
out vec2 uv;
void main() { uv = at; gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform sampler2D order;
uniform float t;
uniform float paper;
in vec2 uv;
out vec4 color;
void main() {
  vec4 c = texture(picture, uv);
  float at = texture(order, uv).r;
  float now = t * 1.12;
  float here = smoothstep(at, at + 0.03, now);
  // Graphite goes on a little heavier right behind the tip.
  float fresh = here * (1.0 - smoothstep(at + 0.03, at + 0.1, now));
  vec3 ink = mix(c.rgb, c.rgb * c.rgb / max(c.a, 0.001), fresh * 0.6);
  color = mix(vec4(c.a) * paper, vec4(ink, c.a), here);
}`;

/** One WebGL canvas, out of sight, draws every picture in turn. */
class Press {
  private canvas = document.createElement("canvas");
  private gl: WebGL2RenderingContext;
  private at: Record<"picture" | "order" | "t" | "paper", WebGLUniformLocation | null>;
  lost = false;

  constructor() {
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    this.canvas.addEventListener("webglcontextlost", () => { this.lost = true; });
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "Shader failed");
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW);
    const where = gl.getAttribLocation(program, "at");
    gl.enableVertexAttribArray(where);
    gl.vertexAttribPointer(where, 2, gl.FLOAT, false, 0, 0);
    const find = (name: string) => gl.getUniformLocation(program, name);
    this.at = { picture: find("picture"), order: find("order"), t: find("t"), paper: find("paper") };
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  texture(image: HTMLImageElement) {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  free(texture?: WebGLTexture) {
    if (texture) this.gl.deleteTexture(texture);
  }

  print(sheet: Pick<Sheet, "canvas" | "picture" | "order" | "paper">, t: number) {
    const { gl, canvas } = this;
    const { width: w, height: h } = sheet.canvas;
    // Only ever grows: resizing it for each picture would be slow.
    if (canvas.width < w) canvas.width = w;
    if (canvas.height < h) canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sheet.picture!);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sheet.order!);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.at.picture, 0);
    gl.uniform1i(this.at.order, 1);
    gl.uniform1f(this.at.t, t);
    gl.uniform1f(this.at.paper, sheet.paper ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const ctx = sheet.canvas.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
  }
}

let press: Press | null | undefined;
const getPress = () => {
  if (press === undefined) {
    try {
      press = new Press();
    } catch (error) {
      console.info("Pictures fade in instead of being drawn:", (error as Error).message);
      press = null;
    }
  }
  return press?.lost ? null : press;
};

/** For a drawing that keeps its own time: `draw(t)` puts the picture on `canvas` as far as the pencil has come. Null without WebGL. */
export const tracing = (picture: HTMLImageElement, order: HTMLImageElement, canvas: HTMLCanvasElement) => {
  const ink = getPress();
  if (!ink) return null;
  const sheet = { canvas, picture: ink.texture(picture), order: ink.texture(order), paper: false };
  return {
    draw: (t: number) => { if (!ink.lost) ink.print(sheet, t); },
    remove: () => { ink.free(sheet.picture); ink.free(sheet.order); },
  };
};

const release = (sheet: Sheet) => {
  press?.free(sheet.picture);
  press?.free(sheet.order);
  sheet.picture = sheet.order = undefined;
  sheet.state = "idle";
  sheet.take++;
};

/** The finished picture is the image itself; its canvas is only there while drawing. */
const finish = (sheet: Sheet) => {
  release(sheet);
  sheet.drawn = true;
  sheet.img.removeAttribute("data-undrawn");
  sheet.canvas.setAttribute("data-idle", "");
};

const blank = (sheet: Sheet) => {
  release(sheet);
  sheet.drawn = false;
  sheet.clock = -sheet.delay;
  sheet.shown = -1;
  sheet.canvas.getContext("2d")?.clearRect(0, 0, sheet.canvas.width, sheet.canvas.height);
  sheet.img.setAttribute("data-undrawn", "");
  sheet.canvas.removeAttribute("data-idle");
};

const prepare = async (sheet: Sheet) => {
  sheet.state = "loading";
  const take = sheet.take;
  const { img } = sheet;
  const ink = getPress();
  try {
    if (!ink) throw new Error("Nothing to draw with");
    const [order] = await Promise.all([loadOrder(img.getAttribute("src")!), img.decode()]);
    if (sheet.take !== take) return;
    const box = img.getBoundingClientRect();
    const { naturalWidth: w, naturalHeight: h } = img;
    const scale = Math.min(1, Math.max(box.width / w, box.height / h) * Math.min(window.devicePixelRatio, 1.75), 2000 / Math.max(w, h));
    sheet.canvas.width = Math.max(1, Math.round(w * scale));
    sheet.canvas.height = Math.max(1, Math.round(h * scale));
    sheet.picture = ink.texture(img);
    sheet.order = ink.texture(order);
    sheet.state = "ready";
  } catch {
    if (sheet.take !== take) return;
    // Without its map (or WebGL) the picture just fades in.
    finish(sheet);
    if (!isReduced()) img.animate([{ opacity: 0 }, {}], { duration: 600, easing: "ease-out" });
  }
};

/** Where the picture stands: gone from the screen, coming, or well in view. */
const look = ({ img }: Sheet): "away" | "near" | "edge" | "in" => {
  const box = img.getBoundingClientRect();
  const w = window.innerWidth, h = window.innerHeight;
  const seenW = Math.min(box.right, w) - Math.max(box.left, 0), seenH = Math.min(box.bottom, h) - Math.max(box.top, 0);
  if (box.width < 1 || seenW <= 0 || seenH <= 0) return box.top < h * 2 && box.bottom > -h ? "near" : "away";
  const parent = img.parentElement!;
  if (Number(getComputedStyle(img).opacity) < 0.01 || parent.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) return "near";
  const seen = seenW * seenH;
  return seen > box.width * box.height * 0.3 || seen > w * h * 0.25 ? "in" : "edge";
};

let sinceLook = 0;
const tick = (_: number, delta: number) => {
  const sketch = getTheme() === "sketch";
  if (isReduced()) {
    sheets.forEach((sheet) => { if (!sheet.drawn) finish(sheet); });
    return;
  }
  if (press?.lost) sheets.forEach((sheet) => { if (!sheet.drawn) finish(sheet); });
  sinceLook += delta;
  const looking = sinceLook > 90;
  if (looking) sinceLook = 0;
  const dt = Math.min(0.05, delta / 1000);
  // Several pictures at once are taken up one after the other: one hand, and no stutter.
  let free = true;
  sheets.forEach((sheet) => {
    // In colour, pictures are simply there once drawn.
    if (sheet.drawn && !sketch) return;
    const { img, canvas } = sheet;
    if (looking) {
      const place = look(sheet);
      if (place === "near" || place === "away") {
        // Off screen: a clean sheet for next time, or in colour the finished picture.
        if (!sketch) { finish(sheet); return; }
        if (place === "near") loadOrder(img.getAttribute("src")!).catch(() => undefined);
        if (sheet.drawn || sheet.clock > -sheet.delay || sheet.state !== "idle") blank(sheet);
      } else if (!sheet.drawn && sheet.state === "idle" && place === "in" && free) {
        free = false;
        void prepare(sheet);
      }
    }
    if (sheet.drawn) return;
    // It stands in for the image, so it goes wherever the timelines move that.
    if (canvas.style.cssText !== img.style.cssText) canvas.style.cssText = img.style.cssText;
    if (sheet.state !== "ready" || !drawing.open) return;
    if (sheet.clock <= 0 && sheet.cover) {
      const box = img.getBoundingClientRect();
      if (covered(sheet.cover, box.left + box.width / 2, box.top + box.height / 2)) return;
    }
    sheet.clock = Math.min(sheet.seconds * sheet.upTo, sheet.clock + dt);
    const t = Math.max(0, sheet.clock / sheet.seconds);
    if (t >= 1) { finish(sheet); return; }
    // Thirty drawings a second are plenty for a pencil.
    if (sheet.shown < 0 || Math.abs(t - sheet.shown) * sheet.seconds >= 1 / 31 || (t === sheet.upTo && t !== sheet.shown)) {
      getPress()?.print(sheet, t);
      sheet.shown = t;
    }
  });
};

/** Have an image drawn onto the canvas beside it. */
export const addSheet = (img: HTMLImageElement, canvas: HTMLCanvasElement, options: SheetOptions) => {
  const sheet: Sheet = {
    img, canvas, paper: false, seconds: 2.3, delay: 0, ...options,
    upTo: 1, clock: 0, drawn: true, take: 0, state: "idle", shown: -1,
  };
  if (!sheets.size) gsap.ticker.add(tick);
  sheets.add(sheet);
  if (getTheme() === "sketch" && !isReduced()) blank(sheet);
  else finish(sheet);
  return {
    upTo: (value: number) => { sheet.upTo = value; },
    remove: () => {
      release(sheet);
      sheets.delete(sheet);
      if (!sheets.size) gsap.ticker.remove(tick);
    },
  };
};

/** The theme changed: draw the pictures on screen again, in their new finish. */
export const redraw = () => {
  if (isReduced()) return;
  sheets.forEach((sheet) => {
    const place = look(sheet);
    if (getTheme() === "sketch" || place === "in" || place === "edge") blank(sheet);
    else finish(sheet);
  });
};
