import { bbox, type Layout } from "./comicLayout";

/**
 * The camera over the comic page, the way the MV shoots it: it holds on a
 * panel (drifting slightly), then glides to the next one in a new direction,
 * easing off at both ends, and sometimes pushes in. The section is a script in
 * virtual seconds, played by the smoothed scroll.
 */

export interface StopDef {
  panel: string;
  hold: number;
  /** Drift direction during the hold, degrees (0 = right, 90 = down). */
  dir: number;
  punch?: boolean;
  reframe?: { zoomOut: number; take: number };
  desk?: boolean;
  /** Where in the panel to look (fractions of its box); default its centre. */
  focus?: [number, number];
  /** Frame wider (>1) or tighter (<1) than the default fit. */
  zoom?: number;
}

export interface Stop extends StopDef {
  /** Camera centre, page units. */
  cx: number;
  cy: number;
  /** Page units across the viewport's width. */
  span: number;
}

export interface Segment {
  type: "entry" | "move" | "hold";
  start: number;
  end: number;
  stop: number;
}

export interface Pose {
  cx: number;
  cy: number;
  span: number;
  rotX: number;
  rotZ: number;
}

export const ENTRY = { white: 0.7, cream: 0.17, dissolve: 0.9 };
export const ENTRY_LEN = ENTRY.white + ENTRY.cream + ENTRY.dissolve;
/** From one panel to the next, and for pulling back within one. */
export const MOVE = 1.7;
export const REFRAME = 1.1;
export const PUNCH = 1.28;
export const PUSH_IN = 1.1;
/** How far the camera backs off halfway through a long move. */
const ARC = 0.12;
export const DRIFT = 0.01; // of the span, per second
export const DESK = { rotX: 10, rotZ: -4, drift: 0.005, spin: 0.1 };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Starts and stops without a jolt: no speed or acceleration at either end. */
const glide = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);

/** Camera centre and span for every stop, fitted to the viewport's aspect (w/h). */
export const deriveStops = (layout: Layout, defs: StopDef[], aspect: number, punch = PUNCH): Stop[] =>
  defs.map((def) => {
    // "a+b" frames several panels together (the desk beat takes the last row, not the whole page).
    const ids = def.panel.split("+");
    const polys = ids.map((id) => {
      const panel = layout.panels.find((p) => p.id === id);
      if (!panel) throw new Error(`No panel ${id}`);
      return panel.poly;
    });
    const b = bbox(polys.flat());
    if (def.desk) {
      const span = Math.max(b.w * 1.12, b.h * 1.3 * aspect);
      return { ...def, cx: b.x + b.w / 2, cy: b.y + b.h / 2, span };
    }
    // Landscape frames the whole panel; on a portrait phone the camera goes in
    // closer, to about half a strip, so moving on reads as a real snap.
    let span = aspect >= 1 ? Math.max(b.w * 1.18, b.h * 1.25 * aspect, 360) : Math.max(b.w * 0.55, b.h * 1.9 * aspect, 300);
    if (def.reframe) span /= def.reframe.zoomOut;
    if (def.zoom) span *= def.zoom;
    const [fx, fy] = def.focus ?? [0.5, 0.5];
    return { ...def, cx: b.x + b.w * fx, cy: b.y + b.h * fy, span, punch: def.punch && punch > 1 ? def.punch : false };
  });

/** Lay the stops out on the timeline: entry, then for each stop its move and its hold. */
export const buildScript = (stops: Stop[]): { segments: Segment[]; total: number } => {
  const segments: Segment[] = [{ type: "entry", start: 0, end: ENTRY_LEN, stop: 0 }];
  let t = ENTRY_LEN;
  stops.forEach((stop, i) => {
    if (i > 0) {
      const len = stop.reframe ? REFRAME : MOVE;
      segments.push({ type: "move", start: t, end: t + len, stop: i });
      t += len;
    }
    segments.push({ type: "hold", start: t, end: t + stop.hold, stop: i });
    t += stop.hold;
  });
  return { segments, total: t };
};

export const segmentAt = (segments: Segment[], t: number): Segment => {
  for (const s of segments) if (t < s.end) return s;
  return segments[segments.length - 1];
};

/** The camera at time τ. */
export const poseAt = (stops: Stop[], segments: Segment[], tau: number, punch = PUNCH): Pose => {
  const seg = segmentAt(segments, Math.max(0, tau));
  const at = (i: number): Pose => ({ cx: stops[i].cx, cy: stops[i].cy, span: stops[i].span, rotX: 0, rotZ: 0 });
  const holdOf = (i: number) => segments.find((s) => s.type === "hold" && s.stop === i)!;
  // Where stop i has drifted to, `dt` seconds into its hold (a push-in comes over its first second or so).
  const held = (i: number, dt: number): Pose => {
    const stop = stops[i];
    const p = at(i);
    if (stop.desk) {
      p.rotX = DESK.rotX;
      p.rotZ = DESK.rotZ + DESK.spin * dt;
      p.cx -= stop.span * DESK.drift * dt;
      p.cy -= stop.span * DESK.drift * 0.6 * dt;
      return p;
    }
    const rad = (stop.dir * Math.PI) / 180;
    p.cx += Math.cos(rad) * stop.span * DRIFT * dt;
    p.cy += Math.sin(rad) * stop.span * DRIFT * dt;
    if (stop.punch) p.span /= 1 + (punch - 1) * glide(clamp01(dt / PUSH_IN));
    return p;
  };
  if (seg.type === "entry") return at(0);
  if (seg.type === "hold") return held(seg.stop, tau - seg.start);
  // Move: from where the previous hold ended to the start of this stop's hold.
  const prevHold = holdOf(seg.stop - 1);
  const from = held(seg.stop - 1, prevHold.end - prevHold.start);
  const to = held(seg.stop, 0);
  const e = glide(clamp01((tau - seg.start) / (seg.end - seg.start)));
  const lerp = (a: number, b: number) => a + (b - a) * e;
  // Back off a little on the way over, more the further it has to go.
  const far = clamp01(Math.hypot(to.cx - from.cx, to.cy - from.cy) / Math.max(from.span, to.span));
  const span = Math.exp(lerp(Math.log(from.span), Math.log(to.span))) * (1 + ARC * far * Math.sin(Math.PI * e) ** 2);
  return { cx: lerp(from.cx, to.cx), cy: lerp(from.cy, to.cy), span, rotX: lerp(from.rotX, to.rotX), rotZ: lerp(from.rotZ, to.rotZ) };
};

/** Which of n takes shows, given progress through the panel's hold. */
export const takeIndex = (holdP: number, n: number): number => Math.min(n - 1, Math.max(0, Math.floor(clamp01(holdP) * n)));
