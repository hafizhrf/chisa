/**
 * A full-screen page turned over by its bottom right corner. The sheet is cut
 * along a fold that travels to the opposite corner; what lies past the fold is
 * mirrored back over the page, showing the paper's blank side.
 *
 * On this site the page's corner is always turned up a little (PageCorner):
 * a turn starts from that fold, so it is that corner being taken hold of.
 */
type Point = [number, number];

export interface PageTurn {
  /** SVG paths, in px: what still lies flat, the paper folded over it, and the shade it throws on what is underneath. */
  flat: string;
  flap: string;
  cast: string;
  /** From the fold across the curl, and from the fold out over the shade: the lines their gradients run along. */
  curl: [Point, Point];
  shade: [Point, Point];
  /** The shade goes as the last of the page does. */
  dark: number;
  /** The corners of the part lying flat. */
  corners: Point[];
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const text = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** How far the page's corner is turned up at rest: the length it takes off the screen's edges. */
export const cornerFold = (w: number) => (w < 700 ? 58 : 84);

/** The page at `p` of its turn, strictly between 0 (its corner turned up) and 1 (gone). */
export const turnPage = (w: number, h: number, p: number): PageTurn => {
  const t = 0.5 - 0.5 * Math.cos(Math.PI * p);
  // Picked up by the corner, then carried over more and more sideways, like any page.
  const lean = mix(0.835, 0.2, t), nx = Math.cos(lean), ny = Math.sin(lean);
  const far = w * nx + h * ny, at = (far - cornerFold(w) * 0.704) * (1 - t);
  const past = ([x, y]: Point) => x * nx + y * ny - at;
  const mirrored = (point: Point): Point => { const d = 2 * past(point); return [point[0] - d * nx, point[1] - d * ny]; };

  const sheet: Point[] = [[0, 0], [w, 0], [w, h], [0, h]];
  const flat: Point[] = [], over: Point[] = [], fold: Point[] = [];
  sheet.forEach((a, i) => {
    const b = sheet[(i + 1) % 4], da = past(a), db = past(b);
    (da <= 0 ? flat : over).push(a);
    if (da <= 0 === db <= 0) return;
    const k = da / (da - db), cut: Point = [mix(a[0], b[0], k), mix(a[1], b[1], k)];
    flat.push(cut);
    fold.push(cut);
  });
  const [one, two] = fold;
  // Paper doesn't crease in mid-turn, it bends: the fold bows out a little.
  const middle: Point = [(one[0] + two[0]) / 2, (one[1] + two[1]) / 2];
  const bow = Math.hypot(two[0] - one[0], two[1] - one[1]) * 0.09 * Math.max(0.4 * (1 - p), Math.sin(Math.PI * p));
  const bend: Point = [middle[0] + nx * bow, middle[1] + ny * bow];
  const out = (point: Point, by: number, along = 0): Point => [point[0] + nx * by - ny * along, point[1] + ny * by + nx * along];

  const curl = Math.min(far - at, Math.max(110, w * 0.2)), depth = Math.min((far - at) * 0.5, Math.max(60, w * 0.075));
  const off = w + h, down = (two[0] - one[0]) * -ny + (two[1] - one[1]) * nx > 0 ? 1 : -1;
  return {
    flat: `M${flat.map((point) => (point === two ? `${text(bend)} ${text(point)}` : text(point)))
      .reduce((path, part, i) => `${path}${i ? (flat[i] === two ? " Q" : " L") : ""}${part}`, "")} Z`,
    flap: `M${text(one)} ${over.map((point) => `L${text(mirrored(point))}`).join(" ")} L${text(two)} Q${text(bend)} ${text(one)} Z`,
    // Its ends lie well off the screen, however short the fold itself has become.
    cast: `M${text(out(one, 0, -off * down))} L${text(one)} Q${text(bend)} ${text(two)} L${text(out(two, 0, off * down))} L${text(out(two, depth + bow, off * down))} L${text(out(one, depth + bow, -off * down))} Z`,
    curl: [out(middle, bow / 2), out(middle, bow / 2 - curl)],
    shade: [out(middle, bow / 2), out(middle, bow / 2 + depth)],
    dark: Math.min(1, (1 - t) * 7),
    corners: flat,
  };
};
