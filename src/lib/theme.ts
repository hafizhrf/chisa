import { useSyncExternalStore } from "react";

/**
 * The page comes in two finishes: the coloured illustrations, and the same page
 * redrawn in pencil. The choice is remembered; `html.sketch` carries it to the
 * stylesheet, and `art()` swaps a picture for its pencil twin (public/sketch/,
 * made by `npm run sketch-assets`).
 */
export type Theme = "color" | "sketch";
type Listener = (theme: Theme) => void;

const KEY = "mv-portfolio:theme";
const listeners = new Set<Listener>();

const read = (): Theme => {
  try {
    return window.localStorage.getItem(KEY) === "color" ? "color" : "sketch";
  } catch {
    return "sketch";
  }
};

let theme: Theme = typeof window !== "undefined" ? read() : "sketch";

const show = () => {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("sketch", theme === "sketch");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "sketch" ? "#ffffff" : "#b6d6f2");
};
show();

export const getTheme = (): Theme => theme;
export const otherTheme = (of: Theme = theme): Theme => (of === "sketch" ? "color" : "sketch");

export const setTheme = (next: Theme): void => {
  if (next === theme) return;
  theme = next;
  show();
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    // Storage can be blocked; the theme still holds for this visit.
  }
  listeners.forEach((listener) => listener(theme));
};

export const onThemeChange = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useTheme = (): Theme => useSyncExternalStore(onThemeChange, getTheme, () => "sketch");

/** Where each twin handed out so far came from, to find the way back to colour. */
const originals = new Map<string, string>();

/** The picture to show for `src` in a theme. Anything without a pencil twin (project screenshots) stays as it is. */
export const art = (src: string, as: Theme = theme): string => {
  if (as === "color") return originals.get(src) ?? src;
  // Pencil has no dusk grade, so the dusk cut-outs share the plain one's drawing.
  const plain = src.replace(/^\/works\/(.+)-dusk\.webp$/, "/sprites/$1.png");
  if (!/^\/(bg|sprites|works|experience|doodle)\//.test(plain) || plain.includes("hallway-bloom")) return src;
  const twin = `/sketch${plain.replace(/\.\w+$/, ".webp")}`;
  if (!originals.has(twin) || plain === src) originals.set(twin, src);
  return twin;
};

/** The map of when the pencil reaches each pixel of a picture. Every size and both finishes share one. */
export const orderOf = (src: string): string =>
  `/sketch/order${src
    .replace(/^\/sketch/, "")
    .replace(/^\/works\/(.+)-dusk\.webp$/, "/sprites/$1.webp")
    // The glow over the hallway is the same picture.
    .replace("hallway-bloom", "hallway")
    .replace(/(-g)?(-\d+)?\.\w+$/, "")}.webp`;

const decoded = (src: string) => {
  const image = new Image();
  image.src = src;
  return image.decode().catch(() => undefined);
};

const onScreen = () => [...document.images].filter((image) => {
  if (!image.currentSrc) return false;
  const box = image.getBoundingClientRect();
  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
});

/** Fetch the other version of every picture on screen, so the swap shows no gaps. */
export const preloadVisibleArt = (next: Theme): Promise<unknown> =>
  Promise.all([...new Set(onScreen().map((image) => art(decodeURI(new URL(image.currentSrc).pathname), next)))].map(decoded));

/** Resolves once the pictures now on screen can be painted. */
export const visibleArtReady = (): Promise<unknown> => Promise.all(onScreen().map((image) => image.decode().catch(() => undefined)));
