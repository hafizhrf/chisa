import { describe, expect, it } from "vitest";
import { cornerFold, turnPage } from "./pageTurn";

const area = (points: [number, number][]) =>
  Math.abs(points.reduce((sum, [x, y], i) => { const [a, b] = points[(i + 1) % points.length]; return sum + x * b - a * y; }, 0)) / 2;

describe("turning the board over like a page", () => {
  for (const [w, h] of [[1600, 900], [390, 844]] as const) {
    it(`uncovers all of a ${w}×${h} screen, and never covers any of it again`, () => {
      const left = Array.from({ length: 99 }, (_, i) => area(turnPage(w, h, (i + 1) / 100).corners) / (w * h));
      // It starts from the corner that is always turned up, no further.
      expect(1 - area(turnPage(w, h, 1e-4).corners) / (w * h)).toBeCloseTo(cornerFold(w) ** 2 / 2 / (w * h), 4);
      expect(left[98]).toBeLessThan(0.001);
      left.slice(1).forEach((now, i) => expect(now).toBeLessThanOrEqual(left[i] + 1e-9));
    });
  }

  it("shades what is underneath from edge to edge until the end", () => {
    for (const p of [0.6, 0.9, 0.97]) {
      const ends = turnPage(1600, 900, p).cast.match(/-?[\d.]+ -?[\d.]+/g)!.map((point) => point.split(" ").map(Number));
      expect(Math.min(...ends.map(([, y]) => y))).toBeLessThan(0);
      expect(Math.max(...ends.map(([, y]) => y))).toBeGreaterThan(900);
    }
  });

  it("draws one bent fold, shared by the page and the paper folded over it", () => {
    for (const p of [0.02, 0.3, 0.5, 0.8, 0.98]) {
      const { flat, flap, cast } = turnPage(1600, 900, p);
      for (const path of [flat, flap, cast]) {
        expect(path).not.toContain("NaN");
        expect(path.match(/Q/g)).toHaveLength(1);
      }
      const bend = (path: string) => path.match(/Q([-\d.]+ [-\d.]+)/)![1];
      expect(bend(flap)).toBe(bend(flat));
    }
  });
});
