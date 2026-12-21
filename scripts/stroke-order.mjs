/**
 * Works out the order a hand would draw a picture in. The result is one grey
 * value per pixel, the moment (0..255) the pencil gets there, which is all
 * src/lib/drawing.ts and the stage's shader need to draw the picture in.
 *
 * Outlines are thinned to single-pixel paths and followed from end to end, so
 * each grows along its own contour: long ones first, small details after. What
 * is left is hatching, filled in bands that follow the pencil's slant.
 */
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const NEAR = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Zhang–Suen: peel the lines down to their middle. */
const thin = (on, w, h) => {
  let live = [];
  for (let i = 0; i < on.length; i++) if (on[i]) live.push(i);
  const around = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1];
  for (let changed = true, turn = 0; changed && turn < 24; turn++) {
    changed = false;
    for (const side of [0, 1]) {
      const gone = [];
      for (const i of live) {
        const p = around.map((o) => on[i + o]);
        const count = p.reduce((a, b) => a + b, 0);
        if (count < 2 || count > 6) continue;
        let steps = 0;
        for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) steps++;
        if (steps !== 1) continue;
        if (side ? p[0] * p[2] * p[6] || p[0] * p[4] * p[6] : p[0] * p[2] * p[4] || p[2] * p[4] * p[6]) continue;
        gone.push(i);
      }
      for (const i of gone) on[i] = 0;
      if (gone.length) { changed = true; live = live.filter((i) => on[i]); }
    }
  }
  return live;
};

/** Follow the thinned lines, keeping straight on where they cross. */
const follow = (on, live, w) => {
  const used = new Uint8Array(on.length);
  const open = (i) => NEAR.reduce((n, [x, y]) => n + (on[i + y * w + x] && !used[i + y * w + x] ? 1 : 0), 0);
  const strokes = [];
  const walk = (start) => {
    const path = [start];
    used[start] = 1;
    let dx = 0, dy = 0;
    for (let i = start; path.length < 520;) {
      let best = -1, score = -Infinity, step = null;
      for (const [x, y] of NEAR) {
        const j = i + y * w + x;
        if (!on[j] || used[j]) continue;
        const s = (x * dx + y * dy) / Math.hypot(x, y);
        if (s > score) { score = s; best = j; step = [x, y]; }
      }
      if (best < 0 || (path.length > 12 && score < -0.2)) break;
      dx = dx * 0.75 + step[0] * 0.25;
      dy = dy * 0.75 + step[1] * 0.25;
      used[best] = 1;
      path.push(best);
      i = best;
    }
    strokes.push(path);
  };
  for (const i of live) if (!used[i] && open(i) === 1) walk(i);
  for (const i of live) if (!used[i]) walk(i);
  return strokes;
};

/**
 * @param line  how much outline each pixel has (0..1)
 * @param slant the pencil's position across its hatching strokes, in strokes, and along them in px
 * @returns times at half the picture's size
 */
export const strokeOrder = (line, W, H, slant, noise) => {
  const w = W >> 1, h = H >> 1;
  const on = new Uint8Array(w * h);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const o = y * 2 * W + x * 2;
      on[y * w + x] = Math.max(line[o], line[o + 1], line[o + W], line[o + W + 1]) > 0.34 ? 1 : 0;
    }
  }
  const strokes = follow(on, thin(on, w, h), w);
  const times = new Float32Array(w * h).fill(-1);

  const longest = strokes.map((s, i) => [s.length, i]).sort((a, b) => b[0] - a[0]);
  const rank = new Float32Array(strokes.length);
  longest.forEach(([, i], r) => { rank[i] = r / strokes.length; });
  let front = [];
  strokes.forEach((path, s) => {
    const x = path[0] % w, y = Math.floor(path[0] / w);
    // The hand works around the sheet rather than everywhere at once.
    const place = noise(x * 0.006 + 9, y * 0.006) * 0.6 + (x / w) * 0.2 + (y / h) * 0.2;
    const start = 0.46 * clamp(Math.pow(rank[s], 1.5) * 0.5 + place * 0.62 - 0.12);
    const takes = 0.035 + 0.13 * Math.min(1, path.length / 420);
    path.forEach((i, k) => { times[i] = start + (takes * k) / path.length; front.push(i); });
  });
  // Give a line its whole width, but leave the hatching beside it for later.
  const inked = (x, y) => Math.max(line[y * 2 * W + x * 2], line[y * 2 * W + x * 2 + 1], line[(y * 2 + 1) * W + x * 2], line[(y * 2 + 1) * W + x * 2 + 1]) > 0.1;
  for (let reach = 0; reach < 4; reach++) {
    const next = [];
    for (const i of front) {
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of NEAR) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (times[j] < 0 && (reach === 0 || inked(nx, ny))) { times[j] = times[i]; next.push(j); }
      }
    }
    front = next;
  }

  const order = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let t = times[i];
      if (t < 0) {
        // Three lines of hatching to a pass, a hand's width long, back and forth.
        const { across, along } = slant(x * 2, y * 2);
        const band = Math.floor(across / 3);
        const own = noise(band * 7.3, 3.1);
        const run = along / 230 + own * 4;
        const part = Math.floor(run);
        const back = (band + part) % 2 ? 1 - (run - part) : run - part;
        const place = noise((x - (x % 24)) * 0.004 + 30, (y - (y % 24)) * 0.004) * 0.55 + (x / w) * 0.2 + (y / h) * 0.25;
        t = 0.5 + 0.4 * clamp(noise(band * 3.7, part * 5.9) * 0.35 + place * 0.75 - 0.05) + 0.1 * back;
      }
      order[i] = Math.round(255 * clamp(t));
    }
  }
  return { order, w, h, strokes: strokes.length };
};
