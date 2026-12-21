import * as THREE from "three";

/**
 * Material for every drawn layer (plates and cut-out sprites). Besides the
 * texture it takes the flare's position and adds the light it would throw on
 * the drawing: a soft sheen falling off with distance, and a rim on the edges
 * that face the light (alpha drops toward the sun there). Both are multiplied
 * by the texture's own alpha, so a flare over a flat background lights only
 * the paper, the ribbons and the girl — never the empty space around them.
 */
const vertex = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorld;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xy;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D map;
  uniform float uOpacity;
  uniform vec2 uLight;        // flare position, world units
  uniform float uLightRadius; // world units
  uniform float uLight1;      // light strength (0..1)
  uniform float uRim;         // how much rim light this layer takes
  uniform float uSheen;       // how much soft sheen
  uniform vec2 uTexel;        // 1 / texture size
  uniform float uRotation;    // mesh rotation, to turn the light direction into uv space
  uniform vec3 uGrade;        // colour grade multiplier (dusk)
  uniform float uGradeMix;
  uniform float uFlip;        // paper flutter: 1 front, -1 back (darker)
  uniform vec2 uCam;          // camera centre and half-extent (world), for radial effects
  uniform vec2 uHalf;
  uniform vec2 uSize;         // this layer's size on screen, world units
  uniform float uCA;          // chromatic aberration amount
  uniform float uBlur;        // focus blur radius, world units
  uniform float uSketch;      // 1 in the pencil theme
  uniform float uRedraw;      // which redraw of the lines this is
  uniform sampler2D uOrder;   // when the pencil reaches each pixel
  uniform float uDrawn;       // how much of the drawing is done (1 = all of it)
  varying vec2 vUv;
  varying vec2 vWorld;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  vec4 focusSample(vec2 uv) {
    if (uBlur < 0.001) return texture2D(map, uv);
    vec2 stepUv = vec2(uBlur) / uSize;
    vec4 sum = vec4(0.0);
    // Blur premultiplied colour and alpha together to keep cut-out edges clean.
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        float weight = (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0) / 16.0;
        vec4 sampleColor = texture2D(map, uv + vec2(float(x), float(y)) * stepUv);
        sum += vec4(sampleColor.rgb * sampleColor.a, sampleColor.a) * weight;
      }
    }
    return vec4(sum.rgb / max(sum.a, 1e-3), sum.a);
  }

  void main() {
    // Chromatic aberration: red and blue pulled apart along the line from the
    // screen's centre, growing toward the edges, as a lens does. uCA = 0 is exact.
    vec2 fromCentre = (vWorld - uCam) / uHalf;
    vec2 off = fromCentre * uCA * 7.0 / uSize;
    vec2 at = vUv;
    if (uSketch > 0.5) {
      // Every redraw of a pencil line lands a hair off the last one.
      vec2 px = vUv * uSize / 95.0;
      at += (vec2(noise(px + uRedraw * 7.31), noise(px + 40.0 - uRedraw * 5.17)) - 0.5) * 4.4 / uSize;
    }
    vec4 tex = focusSample(at);
    vec4 texR = focusSample(at - off);
    vec4 texB = focusSample(at + off);
    float a = max(tex.a, max(texR.a, texB.a));
    if (a < 0.002) discard;
    vec3 col = vec3(texR.r * texR.a, tex.g * tex.a, texB.b * texB.a) / max(a, 1e-3);

    vec2 toLight = uLight - vWorld;
    float dist = length(toLight);
    vec2 dir = toLight / max(dist, 1e-3);
    float c = cos(-uRotation), s = sin(-uRotation);
    vec2 dirUv = vec2(c * dir.x - s * dir.y, s * dir.x + c * dir.y);

    float fall = exp(-(dist * dist) / (uLightRadius * uLightRadius));
    float wide = exp(-(dist * dist) / (uLightRadius * uLightRadius * 6.0));

    // Edge facing the light: here, but not a few texels toward the sun.
    float ahead = texture2D(map, vUv + dirUv * uTexel * 5.0).a;
    float ahead2 = texture2D(map, vUv + dirUv * uTexel * 11.0).a;
    float rim = clamp(a - 0.6 * ahead - 0.4 * ahead2, 0.0, 1.0);

    vec3 warm = vec3(1.0, 0.95, 0.86);
    vec3 cool = vec3(0.86, 0.9, 1.0);
    // Rim only where the light actually reaches; a rim everywhere reads as a halo.
    vec3 light = warm * (fall * uSheen + rim * fall * 1.2 * uRim) + cool * wide * uSheen * 0.2;
    col += light * uLight1;
    // Light also lifts the shadows a touch, as haze over the lens would.
    col = mix(col, col * 0.8 + 0.2, wide * uLight1 * 0.25 * uSheen);

    // Dusk: highlights warm toward orange, shadows sink toward violet.
    vec3 dusk = col * uGrade + (1.0 - col) * vec3(0.05, 0.0, 0.12);
    col = mix(col, dusk, uGradeMix);
    col *= uFlip < 0.0 ? 0.86 : 1.0;

    // Light only bleaches graphite; it brings no colour to it.
    if (uSketch > 0.5) col = vec3(dot(col, vec3(0.3, 0.59, 0.11)));

    // Until the pencil gets there it is blank paper, cut to the layer's shape.
    if (uDrawn < 1.0) {
      float turn = texture2D(uOrder, at).r, now = uDrawn * 1.12;
      float here = smoothstep(turn, turn + 0.03, now);
      float fresh = here * (1.0 - smoothstep(turn + 0.03, turn + 0.1, now));
      col = mix(vec3(1.0), mix(col, col * col, fresh * 0.6), here);
    }

    float outA = a * uOpacity;
    gl_FragColor = vec4(col * outA, outA);
  }
`;

export const createSpriteMaterial = (texture: THREE.Texture, opts: { rim?: number; sheen?: number } = {}) =>
  new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // Output is premultiplied by hand above.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      map: { value: texture },
      uOpacity: { value: 1 },
      uLight: { value: new THREE.Vector2() },
      uLightRadius: { value: 600 },
      uLight1: { value: 1 },
      uRim: { value: opts.rim ?? 1 },
      uSheen: { value: opts.sheen ?? 0.35 },
      uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
      uRotation: { value: 0 },
      uGrade: { value: new THREE.Color(1, 0.8, 0.68) },
      uGradeMix: { value: 0 },
      uFlip: { value: 1 },
      uCam: { value: new THREE.Vector2() },
      uHalf: { value: new THREE.Vector2(1, 1) },
      uSize: { value: new THREE.Vector2(1, 1) },
      uCA: { value: 0 },
      uBlur: { value: 0 },
      uSketch: { value: 0 },
      uRedraw: { value: 0 },
      uOrder: { value: null as THREE.Texture | null },
      uDrawn: { value: 1 },
    },
  });

export type SpriteMaterial = ReturnType<typeof createSpriteMaterial>;
