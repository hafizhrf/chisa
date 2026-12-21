import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { art, orderOf } from "./theme";

describe("art", () => {
  it("finds a picture's pencil twin and the way back", () => {
    expect(art("/sprites/character.png", "sketch")).toBe("/sketch/sprites/character.webp");
    expect(art("/sketch/sprites/character.webp", "color")).toBe("/sprites/character.png");
    expect(art("/works/book-red-dusk.webp", "sketch")).toBe("/sketch/sprites/book-red.webp");
  });

  it("leaves project screenshots alone", () => {
    expect(art("/uploads/app.png", "sketch")).toBe("/uploads/app.png");
  });
});

describe("orderOf", () => {
  it("gives every size and finish of a picture the same stroke order", () => {
    for (const src of ["/works/lilac~1-p-800.webp", "/works/lilac~1-p-g-800.webp", "/sketch/works/lilac~1-p-1600.webp"]) {
      expect(orderOf(src)).toBe("/sketch/order/works/lilac~1-p.webp");
    }
    expect(orderOf("/sprites/character.png")).toBe("/sketch/order/sprites/character.webp");
    expect(orderOf("/works/book-red-dusk.webp")).toBe("/sketch/order/sprites/book-red.webp");
  });

  it("has a map on disk for the pictures outside the comic", () => {
    const { sprites } = JSON.parse(readFileSync("public/sprites/manifest.json", "utf8")) as { sprites: { src: string }[] };
    const pictures = ["/bg/scene.webp", "/bg/contact-sky.webp", "/bg/desk-topdown.webp", "/sprites/contact-character-rail.png",
      "/experience/hallway-1600.webp", "/experience/hallway-bloom-1600.webp", "/doodle/board.webp",
      "/doodle/girl-800.webp", ...sprites.map(({ src }) => `/${src}`)];
    for (const src of pictures) expect(existsSync(`public${orderOf(src)}`), src).toBe(true);
  });

  it("has a map on disk for every comic panel", () => {
    for (const file of readdirSync("public/works").filter((name) => /-800\.webp$/.test(name))) {
      expect(existsSync(`public${orderOf(`/works/${file}`)}`), file).toBe(true);
    }
  });
});
