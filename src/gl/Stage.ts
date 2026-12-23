import * as THREE from "three";
import { covered, drawing, loadOrder } from "../lib/drawing";
import { flare } from "../lib/flare";
import { pointer } from "../lib/pointer";
import { art, getTheme, type Theme } from "../lib/theme";
import { createParticles } from "./particles";
import { createSpriteMaterial, type SpriteMaterial } from "./spriteMaterial";

/**
 * The illustrated room, drawn into a fixed canvas behind the page.
 *
 * World units are pixels of the 2738×1536 frame all the art shares, centred
 * and y-up. The frame is cover-fitted to the viewport; `view` is the camera
 * the scroll timelines tween (zoom and focus into the scene, which plate
 * shows, the dolly into the girl).
 *
 * Where each layer goes is worked out once per frame by SceneModel; a
 * backend then draws it. WebGL is the full version (per-sprite light catch in
 * a shader, particles). Where WebGL is unavailable — GPU disabled, sandboxed
 * webviews — a Canvas 2D backend draws the same frame, lighting only the
 * drawn pixels with a `source-atop` glow, so the page never goes blank.
 */
THREE.ColorManagement.enabled = false;

export const FRAME = { w: 2738, h: 1536 };

export const view = {
  /** The doodle board lies over all of it: nothing needs drawing, though everything keeps its place. */
  covered: false,
  /** Camera push into the scene (1 = the whole frame covers the viewport). */
  zoom: 1,
  /** Point of the frame at the centre of the screen, frame px from the centre (y down). */
  focusX: 0,
  focusY: 0,
  /** Extra zoom from the intro's settle, multiplied in. */
  settle: 1,
  scene: 1,
  desk: 0,
  deskZoom: 1.2,
  /** Desk tilt (radians) and horizontal departure (viewport widths). */
  deskRotate: 0,
  deskShiftX: 0,
  /** Fit the desk to the image area above the measured Profile reading strip. */
  deskReading: 0,
  deskBottom: 0,
  /** Point of the desk plate (0..1 of the image) put at `deskAtX/Y` of the screen: frames her face beside the text. */
  deskFocusX: 0.45,
  deskFocusY: 0.3,
  deskAtX: 0.68,
  /** 0..1: the desk shot's eyes-closed take, faded over the plate as the profile scrolls. */
  deskSleep: 0,
  deskAtY: 0.5,
  character: 1,
  curtains: 1,
  /** Books, papers and ribbons. */
  props: 1,
  /** Outro colour grade. */
  dusk: 0,
  /** Select the two-layer sky and railing shot for Contact. */
  contactShot: 0,
  /** Brief focus pull on the Contact cut-out, in CSS pixels. */
  contactBlur: 0,
  /** Additional close-up that settles before the Contact bloom. */
  contactPush: 1,
  particles: 1,
  petalBlur: 0,
  /** Handheld camera amount (drift and micro-shake). */
  handheld: 1,
  /** Parallax amount. */
  parallax: 1,
  /** Brief camera kick, decays by itself (kinetic accents). */
  shake: 0,
  /** 0..1: the shared DOM character rises above the profile's white bars. */
  popout: 0,
  /** 0..1 over the opening's scroll: the room drifts upward, nearer layers faster. */
  lift: 0,
  /** Chromatic aberration (0 none, 1 the intro's strongest); a faint trace stays at rest. */
  ca: 0.18,
  /** How much of the flare's light falls on the girl (the page's copy of her takes none). */
  charLight: 1,
  /** 0..1: the page's own copies of the front cut-outs (FrontCutouts) are shown; 0 hands them back to the canvas (the dusk shot). */
  front: 1,
  /** DOM-only beats of the profile cut: the white field and dark character. */
  flat: 0,
  shadow: 0,
  flare: 0,
};

/** On-screen box of a layer, CSS px, from the last drawn frame. */
export interface ScreenRect {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

interface SpriteInfo {
  name: string;
  src: string;
  layer: "character" | "foreground";
  depth: number;
  float: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

type Kind = "character" | "curtain" | "ribbon" | "prop";

interface Layer {
  key: string;
  info: SpriteInfo;
  kind: Kind;
  seed: number;
  /** Centre in world units, y up. */
  home: { x: number; y: number };
}

/** One layer's placement this frame, in world units. */
interface Item {
  key: string;
  kind: Kind | "plate";
  image: HTMLImageElement;
  x: number;
  y: number;
  sx: number;
  sy: number;
  rot: number;
  opacity: number;
  /** -1 while a loose page shows its back. */
  flip: number;
  /** How much of it has been drawn (1 = finished), and in what order the pencil goes. */
  drawn?: number;
  order?: HTMLImageElement;
}

interface Frame {
  cam: { x: number; y: number; rot: number };
  half: { w: number; h: number };
  light: { x: number; y: number; radius: number; strength: number };
  dusk: number;
  time: number;
  reduced: boolean;
  /** The pencil theme: no colour in the light, and the lines redrawn on eights. */
  sketch: boolean;
  ca: number;
  items: Item[];
}

const kindOf = (info: SpriteInfo): Kind =>
  info.layer === "character" ? "character" : info.name.startsWith("curtain") ? "curtain" : info.name.startsWith("ribbon") ? "ribbon" : "prop";

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

// The source art is a wide frame. A portrait cover crop otherwise leaves most
// loose objects outside the viewport, so arrange those sprites around its edges.
const MOBILE_PROPS: Record<string, { x: number; y: number; scale: number }> = {
  "book-open-top": { x: 0.8, y: 0.69, scale: 0.78 },
  "book-purple-left": { x: -0.98, y: 0.38, scale: 0.68 },
  "book-purple-right": { x: 0.9, y: 0.07, scale: 0.82 },
  "book-red": { x: 0.91, y: -0.85, scale: 0.78 },
  "paper-mid": { x: 0.77, y: 0.42, scale: 0.78 },
  "paper-right-a": { x: -0.86, y: 0, scale: 0.82 },
  "paper-right-b": { x: -0.93, y: -0.18, scale: 0.88 },
  "paper-right-c": { x: -1.22, y: -0.9, scale: 0.7 },
};

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });

/** One theme's version of every picture. Both have the same sizes and cut-outs. */
interface ArtSet {
  scene?: HTMLImageElement;
  contactSky?: HTMLImageElement;
  contactSubject?: HTMLImageElement;
  desk?: HTMLImageElement;
  deskSleep?: HTMLImageElement;
  sprites: Map<string, HTMLImageElement>;
}

/** What a layer is a picture of: the plate changes for the Contact shot, and both takes of the desk are drawn as one. */
const pictureOf = (key: string, contact: boolean) =>
  key === "plate:scene" ? (contact ? "/bg/contact-sky.webp" : "/bg/scene.webp")
    : key.startsWith("plate:desk") ? "/bg/desk-topdown.webp"
    : `/sprites/${key === "contact-subject" ? "contact-character-rail" : key}.webp`;

/** Loads the art and computes where every layer sits each frame. Knows nothing about drawing. */
class SceneModel {
  theme: Theme = getTheme();
  private set: ArtSet = { sprites: new Map() };
  private sets = new Map<Theme, Promise<ArtSet>>();
  private manifest = fetch("/sprites/manifest.json").then((r) => r.json() as Promise<{ sprites: SpriteInfo[] }>);
  layers: Layer[] = [];
  time = 0;
  half = { w: 1, h: 1 };
  reduced = false;
  readonly ready: Promise<void>;
  private orders = new Map<string, HTMLImageElement>();
  /** Seconds of drawing done per picture; below zero it is still waiting its turn. */
  private clocks = new Map<string, number>();

  constructor() {
    this.ready = this.start();
  }

  /** The stroke orders are only needed once there is something to draw. */
  private loadOrders() {
    const keep = (src: string) => loadOrder(src).then((image) => { this.orders.set(src, image); }).catch(() => undefined);
    return Promise.all([
      ...["/bg/scene.webp", "/bg/contact-sky.webp", "/bg/desk-topdown.webp", "/sprites/contact-character-rail.webp"].map(keep),
      this.manifest.then(({ sprites }) => Promise.all(sprites.map((info) => keep(pictureOf(info.name, false))))),
    ]);
  }

  private load(theme: Theme) {
    const set: ArtSet = { sprites: new Map() };
    const big = Math.max(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio, 2) > 1900;
    const keep = (key: Exclude<keyof ArtSet, "sprites">, src: string) => loadImage(art(src, theme)).then((image) => { set[key] = image; });
    const plate = (name: string) => `/bg/${name}-${big ? 2738 : 1600}.webp`;
    const room = Promise.all([
      keep("scene", plate("scene")),
      keep("contactSky", plate("contact-sky")),
      keep("contactSubject", "/sprites/contact-character-rail.png"),
      this.manifest.then(({ sprites }) => Promise.all(sprites.map(async (info) => { set.sprites.set(info.name, await loadImage(art(`/${info.src}`, theme))); }))),
      theme === "sketch" ? this.loadOrders() : undefined,
    ]);
    // The desk plate isn't needed until the second section.
    const desk = room.then(() => Promise.allSettled([keep("desk", plate("desk-topdown")), keep("deskSleep", plate("desk-sleep"))]));
    return { set, room, all: desk.then(() => set) };
  }

  private async start() {
    const loading = this.load(this.theme);
    this.sets.set(this.theme, loading.all);
    const [{ sprites }] = await Promise.all([this.manifest, loading.room]);
    this.set = loading.set;
    this.layers = sprites.map((info, index) => ({
      key: info.name,
      info,
      kind: kindOf(info),
      seed: index * 1.618,
      home: { x: info.x + info.w / 2 - FRAME.w / 2, y: -(info.y + info.h / 2 - FRAME.h / 2) },
    }));
  }

  /** Fetch a theme's pictures ahead of showing them. */
  loadTheme(theme: Theme): Promise<ArtSet> {
    let set = this.sets.get(theme);
    if (!set) {
      set = this.load(theme).all;
      this.sets.set(theme, set);
      // A failed download can be tried again.
      set.catch(() => this.sets.delete(theme));
    }
    return set;
  }

  async setTheme(theme: Theme) {
    this.theme = theme;
    const set = await this.loadTheme(theme);
    if (this.theme !== theme || this.set === set) return;
    this.set = set;
    // Everything in view is drawn again in its new finish.
    this.clocks.clear();
    this.restarted = true;
  }
  private restarted = false;

  /**
   * How far each layer has been drawn. In the sketch theme one starts over
   * whenever it has been off the stage; in colour only a theme change does that.
   */
  private draw(items: Item[], dt: number, contact: boolean) {
    const sketch = this.theme === "sketch";
    const hold = !drawing.open;
    items.forEach((item, index) => {
      const picture = pictureOf(item.key, contact);
      if (this.reduced) { this.clocks.set(picture, Infinity); return; }
      // The plate is the first thing on the sheet, then whatever hangs in front of it.
      const wait = item.kind === "plate" ? 0 : item.kind === "prop" || item.kind === "ribbon" ? 0.25 + (index % 7) * 0.09 : 0.15;
      const takes = item.kind === "plate" || item.kind === "character" ? 2.4 : 1.5;
      let clock = this.clocks.get(picture) ?? (sketch || this.restarted ? -wait : Infinity);
      // The closed-eyes desk lies over the open one and follows it.
      if (item.key !== "plate:desk-sleep") {
        if (item.opacity <= 0.001) clock = sketch ? -wait : Infinity;
        else if (clock < takes && !hold) {
          const behind = clock <= 0 && (item.key === "plate:desk" ? covered(".about__cut-white") : contact && this.shut());
          if (!behind) clock += dt;
        }
        this.clocks.set(picture, clock);
      }
      if (clock >= takes) return;
      item.drawn = Math.max(0, clock / takes);
      item.order = this.orders.get(picture);
    });
    this.restarted = false;
  }

  /** Contact opens behind white bars; nothing is drawn until they part. */
  private shut() {
    const bar = document.querySelector<HTMLElement>(".fluid--contact")?.style.getPropertyValue("--bar");
    return parseFloat(bar || "0.5") > 0.42;
  }

  resize(w: number, h: number) {
    const cover = Math.max(w / FRAME.w, h / FRAME.h);
    this.half = { w: w / cover / 2, h: h / cover / 2 };
  }

  frame(dt: number): Frame {
    const reduced = this.reduced;
    if (!reduced) this.time += dt;
    const t = this.time;
    const { w: hw, h: hh } = this.half;
    const portraitMix = smooth((0.82 - hw / hh) / 0.22);
    const handheld = reduced ? 0 : view.handheld;
    const para = reduced ? 0 : view.parallax;

    // Handheld camera: overlapping slow sines, plus a decaying kick.
    view.shake *= Math.exp(-dt * 6);
    const kick = reduced ? 0 : view.shake;
    const cam = {
      x: handheld * (Math.sin(t * 0.37) * 5 + Math.sin(t * 0.91 + 1.1) * 2.5) + kick * Math.sin(t * 61) * 10,
      y: handheld * (Math.sin(t * 0.29 + 0.4) * 4 + Math.sin(t * 1.13) * 2) + kick * Math.cos(t * 53) * 8,
      rot: handheld * Math.sin(t * 0.23) * 0.0025 + kick * Math.sin(t * 47) * 0.004,
    };

    const zoom = view.zoom * view.settle;
    const fx = view.focusX;
    const fy = -view.focusY;
    // A dolly, not a flat zoom: as the camera moves in, near layers grow
    // faster than far ones. The girl (depth 0.45) is the subject and scales
    // with the camera; the room behind lags, the props in front rush past.
    const zd = (depth: number) => 1 + (zoom - 1) * (0.55 + depth);
    // A frame point p (world, y up) lands at (p - focus) * zoom + parallax.
    const place = (x: number, y: number, depth: number, mouse = true) => ({
      x: (x - fx) * zd(depth) - (mouse ? pointer.x * 34 * depth * para : 0),
      y: (y - fy) * zd(depth) + (mouse ? pointer.y * 22 * depth * para : 0),
    });

    const items: Item[] = [];
    const { scene, contactSky, contactSubject, desk, deskSleep, sprites } = this.set;
    const sketch = this.theme === "sketch";
    const contact = view.contactShot > 0.5 && contactSky && contactSubject;
    if (scene) {
      const depth = contact ? 0.04 : 0.12;
      const p = place(0, 0, depth);
      if (contact) {
        // The distant sky slides across the dolly, while the subject stays centred.
        p.x += (zoom - 1) * 120 + (pointer.x * 18 + Math.sin(t * 0.12) * 18) * para;
        p.y -= (zoom - 1) * 55;
      }
      // A touch larger than the frame so parallax never shows an edge.
      items.push({ key: "plate:scene", kind: "plate", image: contact ? contactSky : scene, x: p.x, y: p.y, sx: FRAME.w * zd(depth) * (contact ? 1.1 : 1.04), sy: FRAME.h * zd(depth) * (contact ? 1.1 : 1.04), rot: 0, opacity: view.scene, flip: 1 });
    }
    if (contact) {
      const p = place(0, 0, 0.45);
      const push = reduced ? 1 : view.contactPush;
      // Anchor the close-up around her hands on the rail, rather than the frame centre.
      p.x *= push;
      p.y = p.y * push + 250 * (push - 1);
      items.push({ key: "contact-subject", kind: "character", image: contactSubject, x: p.x, y: p.y, sx: FRAME.w * zd(0.45) * push, sy: FRAME.h * zd(0.45) * push, rot: 0, opacity: Math.min(view.character, view.scene), flip: 1 });
    }
    if (desk) {
      const aspect = desk.naturalWidth / desk.naturalHeight;
      const shotHalf = hh * (1 - view.deskBottom * view.deskReading);
      const shotCenter = hh - shotHalf;
      const ph = Math.max((hw * 2) / aspect, shotHalf * 2) * view.deskZoom * (1 + Math.abs(view.deskRotate) * 1.5);
      const pw = ph * aspect;
      // Put the focus point of the image at the chosen spot on screen, but never pull an edge into view.
      let dx = (0.5 - view.deskFocusX) * pw + (view.deskAtX - 0.5) * 2 * hw;
      let dy = (view.deskFocusY - 0.5) * ph + (0.5 - view.deskAtY) * 2 * shotHalf;
      const slackX = Math.max(0, pw / 2 - hw), slackY = Math.max(0, ph / 2 - shotHalf);
      dx = Math.max(-slackX, Math.min(slackX, dx));
      dy = shotCenter + Math.max(-slackY, Math.min(slackY, dy));
      const deskItem: Item = { key: "plate:desk", kind: "plate", image: desk, x: dx + view.deskShiftX * hw * 2 - pointer.x * 20 * para, y: dy + pointer.y * 14 * para, sx: pw, sy: ph, rot: reduced ? 0 : view.deskRotate, opacity: view.desk, flip: 1 };
      items.push(deskItem);
      // The same shot with her eyes closed, registered to it, faded in on top.
      if (deskSleep) items.push({ ...deskItem, key: "plate:desk-sleep", image: deskSleep, opacity: view.desk * view.deskSleep });
    }

    for (const layer of this.layers) {
      if (contact) continue;
      const { info, kind, seed, home } = layer;
      const floatAmt = reduced ? 0 : info.float;
      const mobile = MOBILE_PROPS[layer.key];
      const mix = mobile ? portraitMix : 0;
      const homeX = mobile ? home.x + (mobile.x * hw - home.x) * mix : home.x;
      const homeY = mobile ? home.y + (mobile.y * hh - home.y) * mix : home.y;
      const hero = place(homeX, homeY, info.depth, kind !== "character");
      let x = hero.x + Math.sin(t * 0.55 + seed * 2) * 5 * floatAmt;
      let y = hero.y + Math.sin(t * 0.8 + seed) * 9 * floatAmt;
      const mobileScale = 1 + ((mobile?.scale ?? 1) - 1) * mix;
      let sx = info.w * zd(info.depth) * mobileScale;
      let sy = info.h * zd(info.depth) * mobileScale;
      let rot = Math.sin(t * 0.6 + seed) * 0.035 * floatAmt;
      if (kind === "prop" || kind === "ribbon") {
        // As the opening scrolls, the loose things are thrown past the camera:
        // outward from where it is looking, much further (∝ depth³) and larger
        // the nearer they are, each spinning its own way. Far ones barely move.
        const near = info.depth * info.depth * info.depth;
        const ox = hero.x, oy = hero.y;
        const len = Math.hypot(ox, oy) || 1;
        const throwBy = view.lift * near * Math.min(hw, hh) * 1.1;
        x += (ox / len) * throwBy;
        y += (oy / len) * throwBy * 0.8 + view.lift * near * hh * 0.35;
        const grow = 1 + view.lift * near * 0.9;
        sx *= grow;
        sy *= grow;
        rot += view.lift * (Math.sin(seed * 5) > 0 ? 1 : -1) * (0.3 + near * 0.9);
      } else if (kind === "curtain") {
        // The curtains part as the camera goes through them.
        x += (home.x < 0 ? -1 : 1) * view.lift * hw * 0.35;
        // Keep the inner silhouette in place while extending the fabric past
        // the screen edge, including at the pointer's furthest position.
        const outer = home.x < 0 ? -1 : 1;
        const bleed = 96 * zd(info.depth);
        x += outer * bleed / 2;
        sx += bleed;
      }
      let opacity = 1;
      const flip = 1;

      if (kind === "character") {
        // One DOM image draws her through the opening and profile, avoiding a
        // visible renderer swap at the pin. The canvas takes over in contact.
        opacity = Math.min(view.character, smooth(view.scene * 1.8)) * (1 - view.front);
      } else if (kind === "curtain") {
        sx *= 1 + Math.sin(t * 0.7 + seed) * 0.012 * floatAmt;
        opacity = view.curtains;
      } else {
        // Books, papers and ribbons stay in the room; they only drift where they hang.
        opacity = view.props;
        if (kind === "ribbon") y += Math.sin(t * 1.1 + seed) * 6 * floatAmt;
      }
      items.push({ key: layer.key, kind, image: sprites.get(layer.key)!, x, y, sx, sy, rot, opacity, flip });
    }

    this.draw(items, dt, !!contact);

    // Light: the flare's screen position in world units.
    const light = {
      x: (flare.x / window.innerWidth - 0.5) * 2 * hw + cam.x,
      y: (0.5 - flare.y / window.innerHeight) * 2 * hh + cam.y,
      radius: Math.min(hw, hh) * 0.95,
      strength: flare.intensity * (flare.sweeping ? 0.4 + flare.sweepFade * 0.9 : 1),
    };
    return { cam, half: this.half, light, dusk: sketch ? 0 : view.dusk, time: t, reduced, sketch, ca: reduced || sketch ? 0 : view.ca, items };
  }
}

interface Backend {
  resize(w: number, h: number): void;
  draw(frame: Frame): void;
  dispose(): void;
}

class GLBackend implements Backend {
  private renderer: THREE.WebGLRenderer;
  private petalRenderer: THREE.WebGLRenderer;
  private petalScene = new THREE.Scene();
  private frontPetals: THREE.Mesh;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
  private plane = new THREE.PlaneGeometry(1, 1);
  private meshes = new Map<string, { mesh: THREE.Mesh; material: SpriteMaterial }>();
  private particles = [
    { ...createParticles(window.innerWidth < 768 ? 9 : 17), depth: "back" as const },
    { ...createParticles(window.innerWidth < 768 ? 13 : 25), depth: "front" as const },
  ];

  constructor(canvas: HTMLCanvasElement) {
    // Throws when the browser can't give us a WebGL context; the Stage falls back.
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 0);
    this.blank.needsUpdate = true;
    this.particles.forEach(({ mesh, depth }) => {
      mesh.renderOrder = depth === "front" ? 1000 : 0.5;
      this.scene.add(mesh);
    });
    // The opening character is a DOM cut-out, so a foreground pass must sit
    // above that element rather than inside the background canvas's stacking context.
    const front = this.particles.find((p) => p.depth === "front")!;
    this.frontPetals = new THREE.Mesh(front.mesh.geometry, front.material);
    this.frontPetals.frustumCulled = false;
    this.petalScene.add(this.frontPetals);
    const petalCanvas = document.createElement("canvas");
    petalCanvas.className = "foreground-petals";
    petalCanvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(petalCanvas);
    this.petalRenderer = new THREE.WebGLRenderer({ canvas: petalCanvas, alpha: true, antialias: false, premultipliedAlpha: true });
    this.petalRenderer.setClearColor(0x000000, 0);
  }

  resize(w: number, h: number) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, w < 768 ? 1.5 : 1.75));
    this.renderer.setSize(w, h, false);
    this.petalRenderer.setPixelRatio(Math.min(window.devicePixelRatio, w < 768 ? 1.5 : 1.75));
    this.petalRenderer.setSize(w, h, false);
  }

  private orders = new Map<HTMLImageElement, THREE.Texture>();
  private blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  private orderTexture(image: HTMLImageElement) {
    let texture = this.orders.get(image);
    if (!texture) {
      texture = new THREE.Texture(image);
      texture.needsUpdate = true;
      this.orders.set(image, texture);
    }
    return texture;
  }

  private meshFor(item: Item, order: number) {
    let entry = this.meshes.get(item.key);
    if (!entry) {
      const texture = new THREE.Texture(item.image);
      texture.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.needsUpdate = true;
      const opts = item.kind === "plate" ? { rim: 0, sheen: 0.18 }
        : item.kind === "curtain" ? { rim: 0.5, sheen: 0.3 }
        : item.kind === "character" ? { rim: 0.45, sheen: 0.28 }
        : { rim: 0.9, sheen: 0.35 };
      const material = createSpriteMaterial(texture, opts);
      material.uniforms.uTexel.value.set(1 / item.image.naturalWidth, 1 / item.image.naturalHeight);
      const mesh = new THREE.Mesh(this.plane, material);
      this.scene.add(mesh);
      entry = { mesh, material };
      this.meshes.set(item.key, entry);
    }
    // The shared plate keeps its registration for bloom and camera tracking;
    // only its texture changes when Contact takes over.
    const texture = entry.material.uniforms.map.value as THREE.Texture;
    if (texture && texture.image !== item.image) {
      texture.image = item.image;
      texture.needsUpdate = true;
    }
    entry.mesh.renderOrder = order;
    return entry;
  }

  draw(frame: Frame) {
    const { half, cam, light } = frame;
    this.camera.left = -half.w;
    this.camera.right = half.w;
    this.camera.top = half.h;
    this.camera.bottom = -half.h;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(cam.x, cam.y, 0);
    this.camera.rotation.z = cam.rot;
    this.camera.updateMatrixWorld();

    this.meshes.forEach(({ mesh }) => { mesh.visible = false; });
    const redraw = frame.sketch && !frame.reduced ? Math.floor(frame.time * 8) % 64 : 0;
    frame.items.forEach((item, index) => {
      // Once a layer has its texture, a hidden one keeps the old picture until it shows.
      if (item.opacity <= 0.001 && this.meshes.has(item.key)) return;
      const { mesh, material } = this.meshFor(item, index);
      mesh.visible = item.opacity > 0.001;
      if (!mesh.visible) return;
      mesh.position.set(item.x, item.y, 0);
      mesh.scale.set(item.sx, item.sy, 1);
      mesh.rotation.z = item.rot;
      const u = material.uniforms;
      u.uRotation.value = item.rot;
      u.uOpacity.value = item.opacity;
      u.uFlip.value = item.flip;
      u.uCam.value.set(cam.x, cam.y);
      u.uHalf.value.set(half.w, half.h);
      u.uSize.value.set(item.sx, item.sy);
      u.uCA.value = view.contactShot > 0.5 ? frame.ca * 0.16 : frame.ca;
      u.uBlur.value = item.key === "contact-subject" && !frame.reduced ? view.contactBlur * half.w * 2 / window.innerWidth : 0;
      u.uLight.value.set(light.x, light.y);
      u.uLightRadius.value = light.radius;
      u.uLight1.value = light.strength * (item.kind === "character" ? view.charLight : 1);
      u.uGradeMix.value = frame.dusk;
      u.uSketch.value = frame.sketch ? 1 : 0;
      u.uRedraw.value = redraw;
      u.uDrawn.value = item.drawn ?? 1;
      if (item.drawn !== undefined) u.uOrder.value = item.order ? this.orderTexture(item.order) : this.blank;
    });

    const mobilePetals = window.innerWidth < 768;
    const petalZoom = view.contactShot > 0.5 ? 1 : view.zoom * view.settle;
    // Petals belong to the room; they never drift over the white pages.
    const petals = view.particles * (frame.items.find((i) => i.key === "plate:scene")?.opacity ?? 0);
    const plateOrder = frame.items.findIndex((i) => i.key === "plate:scene");
    this.particles.forEach(({ material: pm, mesh, depth }) => {
      const back = depth === "back";
      // Draw distant petals above the sky but beneath all cut-outs. Near petals
      // cross the character, with larger silhouettes and a faster draft.
      mesh.renderOrder = back ? plateOrder + 0.5 : 1000;
      pm.uniforms.uTime.value = frame.time * (back ? 0.65 : 1);
      const depthZoom = 1 + (petalZoom - 1) * (back ? 0.55 : 1.05);
      pm.uniforms.uZoom.value = depthZoom;
      pm.uniforms.uView.value.set(half.w * 2, half.h * 2);
      pm.uniforms.uCenter.value.set(cam.x - pointer.x * (back ? 5 : 28), cam.y + pointer.y * (back ? 3 : 18));
      pm.uniforms.uSize.value = Math.min(half.w, half.h) * (mobilePetals ? 0.065 : 0.035) * (back ? 0.6 : 1) * depthZoom;
      pm.uniforms.uBlur.value = view.contactShot > 0.5 ? 0 : view.petalBlur / Math.max(8, pm.uniforms.uSize.value * window.innerWidth / (half.w * 2));
      pm.uniforms.uNearSize.value = !back && mobilePetals ? 0.7 : 0;
      pm.uniforms.uLight.value.set(light.x, light.y);
      pm.uniforms.uLightRadius.value = light.radius;
      pm.uniforms.uLight1.value = light.strength;
      pm.uniforms.uOpacity.value = petals * (back ? 0.7 : 1);
      pm.uniforms.uSketch.value = frame.sketch ? 1 : 0;
      mesh.visible = back && !frame.reduced && petals > 0.001;
    });

    this.renderer.render(this.scene, this.camera);
    const opening = document.getElementById("opening")?.getBoundingClientRect();
    const profile = document.getElementById("profile")?.getBoundingClientRect();
    const contact = document.querySelector(".contact__stage")?.getBoundingClientRect();
    const inOpening = view.contactShot < 0.5 && opening && opening.bottom > 0 && opening.top < window.innerHeight;
    const inContact = view.contactShot > 0.5 && contact && contact.bottom > 0 && contact.top <= 0;
    const inProfile = view.contactShot < 0.5 && profile && profile.bottom > 0 && profile.top <= 0;
    this.frontPetals.visible = !frame.reduced && petals > 0.001 && !!(inOpening || inProfile || inContact);
    this.petalRenderer.render(this.petalScene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
    this.petalRenderer.dispose();
    this.petalRenderer.domElement.remove();
  }
}

/** The same frame without WebGL: plain drawImage calls, then light and grade laid over the drawn pixels only. */
class CanvasBackend implements Backend {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private w = 1;
  private h = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D canvas context");
    this.ctx = ctx;
  }

  resize(w: number, h: number) {
    this.dpr = Math.min(window.devicePixelRatio, 1.5);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
  }

  draw(frame: Frame) {
    const { ctx, w, h, dpr } = this;
    const { half, cam, light } = frame;
    const unit = w / (half.w * 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // World (y up, camera-relative) to device pixels.
    const toScreen = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(w / 2, h / 2);
      ctx.scale(unit, -unit);
      ctx.rotate(-cam.rot);
      ctx.translate(-cam.x, -cam.y);
    };
    ctx.imageSmoothingQuality = "high";
    for (const item of frame.items) {
      if (item.opacity <= 0.001) continue;
      toScreen();
      ctx.translate(item.x, item.y);
      ctx.rotate(item.rot);
      ctx.scale(item.sx, -item.sy);
      // No shader to follow the pencil with: let the picture fade in over the same time.
      ctx.globalAlpha = item.opacity * (item.drawn ?? 1);
      ctx.filter = item.key === "contact-subject" && !frame.reduced ? `blur(${view.contactBlur * dpr}px)` : "none";
      ctx.drawImage(item.image, -0.5, -0.5, 1, 1);
      ctx.filter = "none";
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Light and dusk are colour; a pencil drawing has neither.
    if (frame.sketch) return;
    // `source-atop` paints only where something was drawn: the light lands on the art, not the empty page.
    ctx.globalCompositeOperation = "source-atop";
    const lx = w / 2 + (light.x - cam.x) * unit;
    const ly = h / 2 - (light.y - cam.y) * unit;
    const radius = light.radius * unit;
    const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, radius * 1.4);
    glow.addColorStop(0, `rgba(255, 246, 228, ${0.42 * light.strength})`);
    glow.addColorStop(0.4, `rgba(255, 236, 236, ${0.14 * light.strength})`);
    glow.addColorStop(1, "rgba(255, 236, 236, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    if (frame.dusk > 0.001) {
      ctx.fillStyle = `rgba(255, 140, 110, ${0.22 * frame.dusk})`;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = `rgba(70, 40, 120, ${0.12 * frame.dusk})`;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = "source-over";
  }

  dispose() {}
}

/** Probe on a throwaway canvas, so a browser without WebGL goes straight to the 2D path. */
export const webglAvailable = () => {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") ?? probe.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
};

export class Stage {
  private model = new SceneModel();
  private backend: Backend;
  /** Which renderer is drawing: the full WebGL one, or the 2D fallback. */
  readonly mode: "webgl" | "canvas";
  readonly ready: Promise<void>;

  private canvas: HTMLCanvasElement;

  /** Draws into a canvas it creates inside `host`. */
  constructor(host: HTMLElement) {
    this.canvas = document.createElement("canvas");
    host.appendChild(this.canvas);
    try {
      if (!webglAvailable()) throw new Error("WebGL is disabled in this browser");
      this.backend = new GLBackend(this.canvas);
      this.mode = "webgl";
    } catch (error) {
      console.info("WebGL unavailable, drawing the scene with Canvas 2D instead:", (error as Error).message);
      // A canvas that failed to give a WebGL context can't give a 2D one either: start over with a fresh one.
      this.canvas.remove();
      this.canvas = document.createElement("canvas");
      host.appendChild(this.canvas);
      this.backend = new CanvasBackend(this.canvas);
      this.mode = "canvas";
    }
    this.ready = this.model.ready;
    this.resize();
    window.addEventListener("resize", this.resize);
  }

  setReduced(reduced: boolean) {
    this.model.reduced = reduced;
  }

  loadTheme(theme: Theme): Promise<unknown> {
    return this.model.loadTheme(theme);
  }

  /** Switch pictures. Preload them with `loadTheme` and the next frame drawn has them all. */
  async setTheme(theme: Theme) {
    await this.model.setTheme(theme);
    this.idle = false;
  }

  resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.model.resize(w, h);
    this.backend.resize(w, h);
  };

  private last?: Frame;

  private idle = false;
  private cleared = false;

  tick(dt: number) {
    this.last = this.model.frame(dt);
    if (view.covered) {
      // One empty frame first: the petals fly in front of the page and would stay hanging over the board.
      if (!this.cleared) this.backend.draw({ ...this.last, items: this.last.items.map((i) => ({ ...i, opacity: 0 })) });
      this.cleared = true;
      this.idle = false;
      return;
    }
    this.cleared = false;
    if (this.pageDrawn.size) {
      // Draw the frame without the layers the page shows in front of its text.
      const frame = this.last;
      const items = frame.items.map((i) => (this.pageDrawn.has(i.key) ? { ...i, opacity: 0 } : i));
      const anything = items.some((i) => i.opacity > 0.001);
      if (!anything && this.idle) return;
      this.idle = !anything;
      this.backend.draw({ ...frame, items });
      return;
    }
    // Behind the white pages nothing of the room shows: draw one empty frame, then stop until it does.
    const anything = this.last.items.some((i) => i.opacity > 0.001);
    if (!anything && this.idle) return;
    this.idle = !anything;
    this.backend.draw(this.last);
  }

  /** Where a layer was drawn in the last frame, in CSS px (for DOM layers that must line up with it). */
  screenRect(key: string): ScreenRect | null {
    const frame = this.last;
    const item = frame?.items.find((i) => i.key === key);
    if (!frame || !item) return null;
    const w = window.innerWidth, h = window.innerHeight;
    const unit = w / (frame.half.w * 2);
    const dx = item.x - frame.cam.x, dy = item.y - frame.cam.y;
    const c = Math.cos(frame.cam.rot), s = Math.sin(frame.cam.rot);
    return {
      cx: w / 2 + (dx * c + dy * s) * unit,
      cy: h / 2 - (-dx * s + dy * c) * unit,
      w: item.sx * unit,
      h: item.sy * unit,
      rot: frame.cam.rot - item.rot,
    };
  }

  /** Layers the page is drawing itself (in front of its text); the canvas leaves them out. */
  readonly pageDrawn = new Set<string>();

  /** A layer's on-screen box, opacity and the dusk grade on it, from the last frame. */
  layerState(key: string): { rect: ScreenRect; opacity: number; dusk: number } | null {
    const item = this.last?.items.find((i) => i.key === key);
    const rect = this.screenRect(key);
    if (!item || !rect || !this.last) return null;
    return { rect, opacity: item.opacity, dusk: this.last.dusk };
  }

  static current: Stage | null = null;

  dispose() {
    window.removeEventListener("resize", this.resize);
    this.backend.dispose();
    this.canvas.remove();
  }
}
