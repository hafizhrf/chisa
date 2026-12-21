import { describe, expect, it } from "vitest";
import { parseMarks, PIECES, trimMarks, wear, type Mark } from "./chalk";
import { rub } from "./felt";

describe("doodle marks", () => {
  it("reads back what was stored and drops anything malformed", () => {
    const good: Mark = { tool: "pink", pts: [0, 1, 2, 3] };
    expect(parseMarks(JSON.stringify([good, { tool: "gold", pts: [1, 2] }, { tool: "white", pts: [1] }, { tool: "white", pts: ["a", 1] }, null]))).toEqual([good]);
    expect(parseMarks("{broken")).toBeNull();
    expect(parseMarks(null)).toBeNull();
    // A board wiped clean stays clean.
    expect(parseMarks("[]")).toEqual([]);
  });

  it("drops the oldest marks when the drawing gets too big, but never the newest", () => {
    const marks: Mark[] = [1, 2, 3].map((n) => ({ tool: "white", pts: Array(10).fill(n) }));
    expect(trimMarks(marks, 20)).toEqual(marks.slice(1));
    expect(trimMarks(marks, 5)).toEqual(marks.slice(2));
    expect(trimMarks(marks, 100)).toBe(marks);
    // Wiping is dearer than drawing.
    expect(trimMarks([...marks, { tool: "eraser", pts: Array(10).fill(4) }], 70)).toHaveLength(3);
  });

  it("wears a piece down to nothing, the short ones first", () => {
    const strokes = (left: number) => { let n = 0; for (; left > 0; n++) left = wear(left, 200); return n; };
    expect(strokes(1)).toBe(80);
    expect(strokes(PIECES.yellow)).toBeLessThan(strokes(PIECES.pink));
    // One long stroke can't leave less than nothing, and nothing stays nothing.
    expect(wear(0.1, 1e6)).toBe(0);
    expect(wear(0, 0)).toBe(0);
  });

  it("wipes as much in one slow pass as in one quick one, and never all of it", () => {
    const leftAfter = (step: number) => (1 - rub(step, 68)) ** ((68 + step) / step);
    expect(leftAfter(6)).toBeCloseTo(leftAfter(300), 5);
    expect(leftAfter(6)).toBeGreaterThan(0.04);
    expect(leftAfter(6) ** 4).toBeLessThan(0.004);
  });
});
