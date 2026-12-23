import * as THREE from "three";

/**
 * The girl's purple cloth-bound book, in 3D but shaded like the rest of the
 * art: flat paper, one step of lilac shadow, an ink line round every edge (or
 * graphite and hatching in the sketch theme).
 *
 * The book is one page high. x runs along the page away from the spine, y up
 * it, z toward the reader. A leaf turns from 0 (lying right) to 1 (lying left);
 * its shape is worked out in the vertex shader by walking from the spine to the
 * edge and adding up the paper's bend, so it curls and trails like real paper.
 */
const BOARD = 0.016;
const THICK = 0.085;
const OVERHANG = 1.035;
/** The first sheet follows the cover this far behind it, so the two never touch. */
const FLY_LAG = 0.2;

const SHARED = /* glsl */ `
  uniform float uSketch;
  uniform float uPx;
  const vec3 INK = vec3(0.23, 0.17, 0.36);
  const vec3 GRAPHITE = vec3(0.17, 0.16, 0.19);
  const vec3 LILAC = vec3(0.80, 0.755, 0.925);
  const vec3 SUN = normalize(vec3(-0.62, 0.42, 0.72));
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  /** Slanted pencil strokes on the sheet: 1 on a stroke. */
  float hatch(float angle, float gap) {
    vec2 p = gl_FragCoord.xy / uPx;
    p += (noise(p * 0.02) - 0.5) * 7.0;
    float across = p.x * sin(angle) + p.y * cos(angle);
    float line = abs(fract(across / gap) - 0.5) * gap;
    return (1.0 - smoothstep(0.35, 1.15, line)) * (0.55 + 0.45 * noise(p * 0.35));
  }
  /** Shadow as the theme draws it: a flat lilac, or hatching that thickens. */
  vec3 shaded(vec3 col, float dark) {
    if (uSketch < 0.5) return col * mix(vec3(1.0), LILAC, clamp(dark, 0.0, 1.0));
    float h = hatch(0.72, 5.0) * smoothstep(0.12, 0.5, dark) * 0.6;
    h = max(h, hatch(-0.6, 5.5) * smoothstep(0.65, 1.0, dark) * 0.5);
    return mix(col, GRAPHITE, h);
  }
  float edge(float d, float width) { return 1.0 - smoothstep(width * 0.6, width * 1.4, d); }
`;

const LEAF_VERTEX = /* glsl */ `
  uniform float uTurn, uWidth, uRight, uLeft, uTime, uWind, uSeed, uCurl;
  varying vec2 vUv;
  varying vec3 vNormalV, vPosV;
  const float PI = 3.14159265;

  vec3 paper(float s, float v) {
    float busy = sin(PI * uTurn);
    // The bottom corner is what the fingers have hold of, so it is a touch ahead.
    float t = clamp(uTurn + 0.05 * (0.5 - v) * busy, 0.0, 1.0);
    float swing = sin(2.0 * PI * t);
    vec2 p = vec2(0.0);
    const int N = 14;
    float ds = s / float(N);
    for (int i = 0; i < N; i++) {
      float q = (float(i) + 0.5) * ds;
      // Lifted by its edge, then the edge is left behind and falls after the rest.
      float bend = PI * t + uCurl * (q - 0.3) * swing;
      bend += busy * 0.07 * q * sin(q * 4.0 - uTime * 5.0 + v * 1.6 + uSeed);
      // The wind only ever lifts: a sheet pressed down would go through the one it lies on.
      bend += (1.0 - busy) * cos(PI * uTurn) * uWind * q * q * (0.66 + 0.4 * sin(uTime * 1.7 + v * 3.1 + uSeed) + 0.25 * sin(uTime * 4.3 - v * 5.0));
      p += vec2(cos(bend), sin(bend)) * ds;
    }
    float lie = mix(uRight, uLeft, smoothstep(0.0, 1.0, t));
    return vec3(p.x * uWidth, v - 0.5, p.y * uWidth + max(0.004, lie - 0.036 * exp(-s * 13.0) * (1.0 - busy)));
  }

  void main() {
    vUv = uv;
    vec3 p = paper(uv.x, uv.y);
    vec3 a = paper(uv.x + 0.012, uv.y) - paper(max(uv.x - 0.012, 0.0), uv.y);
    vec3 b = paper(uv.x, uv.y + 0.012) - paper(uv.x, uv.y - 0.012);
    vNormalV = normalize(normalMatrix * cross(a, b));
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    vPosV = view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;

const LEAF_FRAGMENT = /* glsl */ `
  uniform sampler2D uFront, uBack;
  uniform float uWidth, uTurn;
  uniform vec2 uCast; // how far a turning leaf's shadow reaches along this page, and how dark
  varying vec2 vUv;
  varying vec3 vNormalV, vPosV;
  ${SHARED}
  void main() {
    bool front = gl_FrontFacing;
    vec3 n = normalize(vNormalV) * (front ? 1.0 : -1.0);
    vec3 col = front ? texture2D(uFront, vUv).rgb : texture2D(uBack, vec2(1.0 - vUv.x, vUv.y)).rgb;
    // Paper is thin: the side turned from the window is dimmer, never dark.
    float dark = (1.0 - smoothstep(-0.1, 0.62, dot(n, SUN))) * 0.62;
    dark = max(dark, exp(-vUv.x * 15.0) * 0.9);
    dark = max(dark, (1.0 - smoothstep(uCast.x - 0.05, uCast.x + 0.02, vUv.x + 0.05 * (vUv.y - 0.5))) * uCast.y);
    col = shaded(col, dark);
    // The outline: three free edges, and wherever the sheet turns away from us.
    vec2 w = fwidth(vUv) * uPx;
    float wobble = uSketch * 0.5 * (noise(vUv * 26.0) - 0.4);
    float line = max(edge((1.0 - vUv.x) / w.x, 0.95 + wobble), max(edge(vUv.y / w.y, 0.95 + wobble), edge((1.0 - vUv.y) / w.y, 0.95 + wobble)));
    line = max(line, (1.0 - smoothstep(0.0, 0.045, abs(dot(n, normalize(vPosV))))) * 0.7);
    gl_FragColor = vec4(mix(col, uSketch > 0.5 ? GRAPHITE : INK, line * 0.9), 1.0);
  }
`;

/** The cut edges of the pages lying on one side: a skirt from the board up to the top leaf. */
const BLOCK_VERTEX = /* glsl */ `
  uniform float uWidth, uHeight, uSide;
  attribute float along;
  attribute float rise;
  attribute vec3 facing;
  varying float vRise;
  varying vec3 vNormalV;
  void main() {
    vRise = rise;
    vec3 p = position;
    float top = max(0.002, uHeight - 0.036 * exp(-along * 13.0));
    p.x *= uWidth * uSide;
    p.z = top * rise;
    vNormalV = normalize(normalMatrix * vec3(facing.x * uSide, facing.yz));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const BLOCK_FRAGMENT = /* glsl */ `
  uniform float uHeight;
  varying float vRise;
  varying vec3 vNormalV;
  ${SHARED}
  void main() {
    float sheet = vRise * uHeight * 210.0;
    float line = smoothstep(0.62, 0.9, abs(fract(sheet) - 0.5) * 2.0) * (1.0 - smoothstep(0.25, 0.6, fwidth(sheet)));
    vec3 col = shaded(vec3(0.99, 0.98, 1.0), 0.75 * (1.0 - smoothstep(0.1, 0.5, dot(normalize(vNormalV), SUN))) + 0.2);
    col = mix(col, uSketch > 0.5 ? GRAPHITE : INK, line * 0.34);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const BOARD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalV;
  void main() {
    vUv = uv;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const BOARD_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uMapped, uLine;
  varying vec2 vUv;
  varying vec3 vNormalV;
  ${SHARED}
  void main() {
    vec3 col = mix(uSketch > 0.5 ? vec3(0.97) : uColor, texture2D(uMap, vUv).rgb, uMapped);
    float light = dot(normalize(vNormalV), SUN);
    if (uSketch > 0.5) col = shaded(col, uMapped > 0.5 ? 0.0 : 0.9 - 0.5 * light);
    else col *= mix(vec3(0.70, 0.64, 0.82), vec3(1.0), smoothstep(0.16, 0.5, light));
    vec2 w = fwidth(vUv) * uPx;
    vec2 d = min(vUv, 1.0 - vUv) / w;
    float line = edge(min(d.x, d.y), 1.05) * uLine;
    gl_FragColor = vec4(mix(col, uSketch > 0.5 ? GRAPHITE : INK, line), 1.0);
  }
`;

const RIBBON_VERTEX = /* glsl */ `
  uniform float uTime, uSway;
  varying vec2 vUv;
  varying float vTilt;
  void main() {
    vUv = uv;
    float s = 1.0 - uv.y;
    // It lies flat in the gutter, under the pages, and hangs free below the cover's edge.
    float loose = smoothstep(0.3, 1.0, s);
    float a = s * 7.0 - uTime * 2.6;
    vec3 p = vec3((uv.x - 0.5) * 0.022, -0.42 - s * 0.34, 0.0);
    p.x += loose * (0.045 * sin(a) + uSway * 0.12 * s);
    p.z += loose * (0.03 + 0.03 * cos(a * 0.8 + uv.x * 1.6));
    p.y += loose * 0.03 * cos(a);
    vTilt = cos(a);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const RIBBON_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying float vTilt;
  ${SHARED}
  void main() {
    // A notch cut out of its end.
    if (vUv.y < 0.035 * (1.0 - abs(vUv.x - 0.5) * 2.0)) discard;
    vec3 col = uSketch > 0.5 ? shaded(vec3(1.0), 0.5 + 0.4 * vTilt) : mix(vec3(0.78, 0.42, 0.40), vec3(0.95, 0.60, 0.50), smoothstep(-0.1, 0.1, vTilt));
    float line = edge(min(vUv.x, 1.0 - vUv.x) / (fwidth(vUv.x) * uPx), 0.8);
    gl_FragColor = vec4(mix(col, uSketch > 0.5 ? GRAPHITE : INK, line * 0.85), 1.0);
  }
`;

export interface BookArt {
  /** What is printed on the left and right of each spread. */
  spreads: { left: HTMLCanvasElement; right: HTMLCanvasElement }[];
  cover: HTMLCanvasElement;
  cloth: HTMLCanvasElement;
}

export interface BookPose {
  /** Which spread to lie open at; -1 is shut. */
  spread: number;
  /** 0..1: the next page is being lifted by its edge. */
  lift: number;
  /** 0..1: the book has come up into the shot. */
  enter: number;
  /** 0..1: the camera goes into the right-hand page. */
  push: number;
  /** Pointer, -1..1 from the centre. */
  lookX: number;
  lookY: number;
  /** One page fills the screen instead of a spread. */
  single: boolean;
}

interface Leaf {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Even progress of the turn; eased before it is drawn. */
  at: number;
  /** Turns when the book opens at this spread. */
  spread: number;
  /** Turned over, or on its way there. */
  over?: boolean;
}

const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const { clamp, smoothstep } = THREE.MathUtils;

export class Book {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(24, 1, 0.1, 40);
  private book = new THREE.Group();
  private pages = new THREE.Group();
  private front = new THREE.Group();
  private back = new THREE.Group();
  private spine: THREE.Mesh;
  private ribbon: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private blocks: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  private endpaper: THREE.Mesh;
  private leaves: Leaf[] = [];
  private shared = { uSketch: { value: 0 }, uPx: { value: 1 }, uTime: { value: 0 }, uWidth: { value: 0.74 } };
  private boards: THREE.ShaderMaterial[] = [];
  private textures = new Map<HTMLCanvasElement, THREE.Texture>();
  private blank: THREE.Texture;
  /** A leaf starts to turn, or the cover opens or falls shut. */
  onTurn?: (what: "leaf" | "open" | "shut") => void;
  private cover = 0;
  private base: Leaf;
  /** The first sheet: bound with the rest, but it opens together with the cover. */
  private fly: Leaf;
  private aspect = 1;
  private sway = 0;
  private eased = { enter: 0, push: 0, x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement, spreads: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.blank.needsUpdate = true;
    this.scene.add(this.book);
    this.book.add(this.pages, this.front, this.back);

    const sheet = new THREE.PlaneGeometry(1, 1, 40, 14);
    sheet.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
    const leaf = (spread: number, seed: number, curl = 1.1): Leaf => {
      const material = new THREE.ShaderMaterial({
        vertexShader: LEAF_VERTEX, fragmentShader: LEAF_FRAGMENT, side: THREE.DoubleSide,
        uniforms: {
          ...this.shared, uFront: { value: this.blank }, uBack: { value: this.blank }, uTurn: { value: 0 }, uWind: { value: 0 },
          uRight: { value: 0 }, uLeft: { value: 0 }, uSeed: { value: seed }, uCurl: { value: curl }, uCast: { value: new THREE.Vector2(0, 0) },
        },
      });
      const mesh = new THREE.Mesh(sheet, material);
      this.pages.add(mesh);
      return { mesh, at: 0, spread };
    };
    for (let s = 1; s < spreads; s++) this.leaves.push(leaf(s, s * 2.1));
    // The last right-hand page never turns.
    this.base = leaf(Infinity, 0);
    this.fly = leaf(0, 0.7, 0.33);

    // Bottom, fore-edge and top of a pile of pages.
    const along: number[] = [], rise: number[] = [], facing: number[] = [], position: number[] = [], index: number[] = [];
    const strip = (points: [number, number][], out: [number, number, number]) => {
      const from = along.length;
      points.forEach(([x, y]) => [0, 1].forEach((h) => { position.push(x, y, 0); along.push(x); rise.push(h); facing.push(...out); }));
      for (let i = 0; i < points.length - 1; i++) { const k = from + i * 2; index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    };
    const run = Array.from({ length: 25 }, (_, i) => Math.pow(i / 24, 1.6) * 0.996);
    strip(run.map((x) => [x, -0.497]), [0, -1, 0]);
    strip([[0.996, -0.497], [0.996, 0.497]], [1, 0, 0]);
    strip(run.map((x) => [x, 0.497]), [0, 1, 0]);
    const skirt = new THREE.BufferGeometry();
    skirt.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    skirt.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
    skirt.setAttribute("rise", new THREE.Float32BufferAttribute(rise, 1));
    skirt.setAttribute("facing", new THREE.Float32BufferAttribute(facing, 3));
    skirt.setIndex(index);
    skirt.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
    this.blocks = [1, -1].map((side) => {
      const mesh = new THREE.Mesh(skirt, new THREE.ShaderMaterial({
        vertexShader: BLOCK_VERTEX, fragmentShader: BLOCK_FRAGMENT, side: THREE.DoubleSide,
        uniforms: { ...this.shared, uHeight: { value: 0 }, uSide: { value: side } },
      }));
      this.pages.add(mesh);
      return mesh;
    });

    const box = new THREE.BoxGeometry(1, 1, 1);
    const cloth = 0x5a3d8f;
    const faces = (mapped: number) => Array.from({ length: 6 }, (_, i) => this.board(cloth, i === mapped));
    const frontBoard = new THREE.Mesh(box, faces(4));
    frontBoard.name = "board";
    this.front.add(frontBoard);
    const backBoard = new THREE.Mesh(box, faces(-1));
    backBoard.name = "board";
    this.back.add(backBoard);
    this.spine = new THREE.Mesh(box, Array.from({ length: 6 }, () => this.board(0xc7698a, false)));
    this.book.add(this.spine);
    // Blank paper pasted inside the cover, showing past the edge of the first sheet.
    this.endpaper = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.board(0xffffff, true));
    this.endpaper.rotation.y = Math.PI;
    this.front.add(this.endpaper);

    this.ribbon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 2, 48), new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERTEX, fragmentShader: RIBBON_FRAGMENT, side: THREE.DoubleSide,
      uniforms: { ...this.shared, uSway: { value: 0 } },
    }));
    this.ribbon.frustumCulled = false;
    this.book.add(this.ribbon);
  }

  private board(color: number, mapped: boolean) {
    const material = new THREE.ShaderMaterial({
      vertexShader: BOARD_VERTEX, fragmentShader: BOARD_FRAGMENT,
      uniforms: { ...this.shared, uMap: { value: this.blank }, uColor: { value: new THREE.Color(color) }, uMapped: { value: mapped ? 1 : 0 }, uLine: { value: 1 } },
    });
    this.boards.push(material);
    return material;
  }

  private texture(canvas: HTMLCanvasElement) {
    let texture = this.textures.get(canvas);
    if (!texture) {
      texture = new THREE.CanvasTexture(canvas);
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.textures.set(canvas, texture);
    }
    return texture;
  }

  setArt(art: BookArt, sketch: boolean, width: number) {
    this.textures.forEach((texture) => texture.dispose());
    this.textures.clear();
    this.shared.uSketch.value = sketch ? 1 : 0;
    this.shared.uWidth.value = width;
    const { spreads } = art;
    this.leaves.forEach(({ mesh, spread }) => {
      const { uFront, uBack } = mesh.material.uniforms;
      uFront.value = this.texture(spreads[spread - 1].right);
      uBack.value = this.texture(spreads[spread].left);
    });
    this.base.mesh.material.uniforms.uFront.value = this.texture(spreads[spreads.length - 1].right);
    this.fly.mesh.material.uniforms.uBack.value = this.texture(spreads[0].left);
    const [frontBoard] = this.front.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial[]>[];
    frontBoard.material.forEach((material, i) => { material.uniforms.uMap.value = this.texture(i === 4 ? art.cover : art.cloth); material.uniforms.uMapped.value = i === 4 || i === 5 ? 1 : 0; });
    const [backBoard] = this.back.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial[]>[];
    backBoard.material.forEach((material, i) => { material.uniforms.uMap.value = this.texture(art.cloth); material.uniforms.uMapped.value = i === 4 ? 1 : 0; });

    for (const mesh of [frontBoard, backBoard]) mesh.scale.set(width * OVERHANG, OVERHANG, BOARD);
    frontBoard.position.set((width * OVERHANG) / 2, 0, BOARD / 2);
    backBoard.position.set((width * OVERHANG) / 2, 0, -BOARD / 2);
    this.endpaper.scale.set(width * 0.985, 0.985, 1);
    this.endpaper.position.set(width / 2 + 0.004, 0, -0.0015);
  }

  /** How tall a page is on screen when the book lies open, in CSS px. */
  static pageHeight(w: number, h: number, width: number, single: boolean) {
    return Math.min(h * (single ? 0.66 : 0.7), w / (width * (single ? 1.14 : 2.3)));
  }

  resize(w: number, h: number) {
    const ratio = Math.min(window.devicePixelRatio, w < 768 ? 2 : 1.75);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.shared.uPx.value = ratio;
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
  }

  /** Back on the shelf: shut, out of the shot. */
  reset() {
    this.cover = 0;
    this.leaves.forEach((leaf) => { leaf.at = 0; leaf.over = false; });
    this.eased.enter = this.eased.push = 0;
  }

  draw(dt: number, pose: BookPose, w: number, h: number) {
    const time = (this.shared.uTime.value += dt);
    const width = this.shared.uWidth.value;
    const near = (rate: number) => 1 - Math.exp(-dt * rate);
    const e = this.eased;
    e.enter += (pose.enter - e.enter) * near(4.2);
    e.push += (pose.push - e.push) * near(9);
    e.x += (pose.lookX - e.x) * near(3);
    e.y += (pose.lookY - e.y) * near(3);

    // Everything turns in order: each leaf waits for the one on top of it to get going.
    const step = (at: number, want: number, seconds: number) => at < want ? Math.min(want, at + dt / seconds) : Math.max(want, at - dt / seconds);
    const { leaves, fly } = this;
    const before = this.cover;
    if (pose.spread >= 0) { if (e.enter > 0.72) this.cover = step(this.cover, 1, 1.25); }
    else if (!leaves.length || leaves[0].at < 0.3) this.cover = step(this.cover, 0, 1.0);
    let stir = Math.abs(this.cover - before);
    if (before === 0 && this.cover > 0) this.onTurn?.("open");
    else if (before > 0 && this.cover === 0) this.onTurn?.("shut");
    fly.at = clamp((this.cover - FLY_LAG) / (1 - FLY_LAG), 0, 1);
    leaves.forEach((leaf, i) => {
      const was = leaf.at;
      if (pose.spread >= leaf.spread) {
        const ahead = i ? leaves[i - 1].at : this.cover - 0.45;
        if (ahead > 0.3) leaf.at = step(leaf.at, 1, 1.25);
      } else {
        const behind = i < leaves.length - 1 ? leaves[i + 1].at : 0;
        // A sheet can't be lifted from under one that hasn't turned yet.
        const free = i ? leaves[i - 1].at > 0.7 : this.cover > 0.98;
        const lifted = pose.spread === leaf.spread - 1 && free ? pose.lift * 0.12 : 0;
        if (behind < 0.7) leaf.at = step(leaf.at, lifted, 1.25);
      }
      const over = pose.spread >= leaf.spread;
      if (leaf.at !== was && over !== !!leaf.over) { leaf.over = over; this.onTurn?.("leaf"); }
      stir = Math.max(stir, Math.abs(leaf.at - was));
    });
    this.sway += ((stir > 0.002 ? 1 : 0) - this.sway) * near(3);

    const open = ease(this.cover);
    const root = -(THICK / 2) * open;
    this.pages.position.x = root;
    const sheets = [fly, ...leaves, this.base];
    const turns = sheets.map((leaf) => leaf === this.base ? 0 : ease(leaf.at));
    // A sheet leaves the right pile as soon as it lifts and joins the left one as it lands.
    const share = (THICK * 0.94) / sheets.length;
    const gone = turns.reduce((sum, turn) => sum + smoothstep(turn, 0, 0.15), 0);
    const landed = turns.reduce((sum, turn) => sum + smoothstep(turn, 0.85, 1), 0);
    this.blocks[0].material.uniforms.uHeight.value = THICK - share * gone - 0.001;
    this.blocks[1].material.uniforms.uHeight.value = share * landed - 0.001;
    this.blocks[1].visible = landed > 0.1;

    // Shadows a sheet in the air throws on the pages either side of it.
    let castR = 0, castL = 0, darkR = 0, darkL = 0;
    const throwShadow = (turn: number, weight: number) => {
      if (turn <= 0.001 || turn >= 0.999) return;
      const reach = Math.cos(Math.PI * turn), dark = Math.sin(Math.PI * turn) * weight;
      if (reach > 0) { castR = Math.max(castR, reach * 0.96); darkR = Math.max(darkR, dark); }
      else { castL = Math.max(castL, -reach * 0.96); darkL = Math.max(darkL, dark); }
    };
    throwShadow(open, 1);
    leaves.forEach((leaf) => throwShadow(ease(leaf.at), 0.95));
    sheets.forEach((leaf, i) => {
      const u = leaf.mesh.material.uniforms;
      const turn = turns[i], left = turn > 0.5;
      u.uTurn.value = turn;
      // Each sheet lies its own thickness above the next, on either pile.
      u.uRight.value = THICK - share * i;
      u.uLeft.value = share * (i + 1);
      // Wind reaches a sheet only once the one over it has swung clear; any sooner and it blows up through it.
      const over = left ? 1 - (turns[i + 1] ?? 0) : turns[i - 1] ?? 1;
      u.uWind.value = 0.5 * smoothstep(over, 0.35, 0.75) * open * (0.45 + this.sway * 0.7);
      const still = turn < 0.001 || turn > 0.999;
      u.uCast.value.set(left ? castL : castR, still ? (left ? darkL : darkR) : 0);
    });

    // Boards and spine: the spine rolls from standing beside the pages to lying under them.
    const roll = Math.PI / 2 + (Math.PI / 2) * open;
    const hx = Math.cos(roll) * THICK, hz = Math.sin(roll) * THICK;
    this.front.position.set(hx, 0, hz);
    this.front.rotation.y = -Math.PI * open;
    // It runs on inside the boards, so it is thinner and shorter than they are: level with them, the two flicker.
    const sunk = BOARD * mix(0.35, 0.5, open);
    this.spine.scale.set(THICK + BOARD * 1.2, OVERHANG * 0.994, BOARD * 0.7);
    this.spine.rotation.y = -roll;
    this.spine.position.set(hx / 2 - Math.sin(roll) * sunk, 0, hz / 2 + Math.cos(roll) * sunk);
    this.ribbon.position.set(root + 0.018, 0, mix(THICK * 0.5, 0.0015, open));
    this.ribbon.material.uniforms.uSway.value = this.sway * 0.8 + 0.2 * Math.sin(time * 0.6);

    // In the shot: shut, it is held at an angle to show its spine; open, it faces the reader.
    const enter = ease(Math.min(1, e.enter));
    const page = Book.pageHeight(w, h, width, pose.single);
    const far = h / page / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.camera.position.z = far;
    this.camera.updateProjectionMatrix();
    const aside = pose.single ? 1 : 1 - open;
    const push = ease(Math.min(1, e.push));
    const scale = mix(0.72, 1, enter) * (1 + push * 1.9);
    this.book.scale.setScalar(scale);
    this.book.position.set(
      -(width / 2) * mix(aside, 1, push) * scale + e.x * -0.012,
      mix(-1.15, pose.single ? 0.02 : -0.012, enter) + Math.sin(time * 0.9) * 0.008 * (1 - push) + push * 0.1,
      0,
    );
    const calm = 1 - push;
    this.book.rotation.set(
      (mix(-0.9, -0.23, enter) + e.y * 0.035 + Math.sin(time * 0.7) * 0.008) * calm,
      (mix(0.62, pose.single ? 0.02 : 0, open) + (1 - enter) * 0.9 + e.x * 0.05 + Math.sin(time * 0.53) * 0.012) * calm,
      (mix(-0.09, 0, open) + (1 - enter) * -0.35 + Math.sin(time * 0.61) * 0.005) * calm,
    );
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.textures.forEach((texture) => texture.dispose());
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      [object.material].flat().forEach((material: THREE.Material) => material.dispose());
    });
    this.blank.dispose();
    this.renderer.dispose();
  }
}
