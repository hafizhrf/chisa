import { describe, expect, it, vi } from "vitest";
import { crossing, nextTake, parseLevel, play, rub, soundBlocked, toneOf } from "./sfx";

describe("sound", () => {
  it("never plays the same recording twice in a row", () => {
    for (let last = 0; last < 4; last++)
      for (const random of [0, 0.3, 0.6, 0.999]) {
        const take = nextTake(4, last, random);
        expect(take).not.toBe(last);
        expect(take).toBeGreaterThanOrEqual(0);
        expect(take).toBeLessThan(4);
      }
    expect(nextTake(1, 0)).toBe(0);
  });

  it("reports a passed mark once, in both directions", () => {
    const seen = vi.fn();
    const at = crossing([0.2, 0.6], seen);
    [0.1, 0.19, 0.2, 0.3].forEach(at);
    expect(seen.mock.calls).toEqual([[0.2, true]]);
    at(0.1);
    expect(seen).toHaveBeenLastCalledWith(0.2, false);
  });

  it("counts a jump over several marks once, and the first position not at all", () => {
    const seen = vi.fn();
    const at = crossing([0.2, 0.6], seen);
    at(0.9);
    expect(seen).not.toHaveBeenCalled();
    at(0);
    at(1);
    expect(seen.mock.calls).toEqual([[0.2, false], [0.6, true]]);
  });

  it("gets brighter and higher with speed, within bounds", () => {
    expect(toneOf(1).cutoff).toBeGreaterThan(toneOf(0.2).cutoff);
    expect(toneOf(1).rate).toBeGreaterThan(toneOf(0.2).rate);
    expect(toneOf(9)).toEqual(toneOf(1));
  });

  it("starts at half volume, and takes a stored one only if it is one", () => {
    expect(["0", "0.35", "1"].map(parseLevel)).toEqual([0, 0.35, 1]);
    expect([null, "", "loud", "-1", "7", "NaN"].map(parseLevel)).toEqual(Array(6).fill(0.5));
  });

  it("does nothing where there is no audio", () => {
    expect(soundBlocked()).toBe(false);
    expect(() => { play("page"); rub("chalk", 1); }).not.toThrow();
  });
});
