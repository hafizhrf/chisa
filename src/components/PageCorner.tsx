import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { Stage } from "../gl/Stage";
import { redraw } from "../lib/drawing";
import { isReduced } from "../lib/motion";
import { cornerFold } from "../lib/pageTurn";
import { play } from "../lib/sfx";
import { getTheme, otherTheme, preloadVisibleArt, setTheme, useTheme, visibleArtReady, type Theme } from "../lib/theme";

/** Keep waiting for art short: past this the page changes with what has arrived. */
const within = (ms: number, work: Promise<unknown>) => Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms))]);

/**
 * Change the theme with the reader's place kept: the two hands set type a
 * little differently, so a section can come out taller or shorter.
 */
const swapTheme = (next: Theme) => {
  const sections = [...document.querySelectorAll<HTMLElement>(".page > section")];
  const here = sections.filter((s) => s.getBoundingClientRect().top <= 1).pop();
  const before = here?.getBoundingClientRect();
  flushSync(() => setTheme(next));
  ScrollTrigger.refresh();
  if (here && before && before.height > 0) {
    const after = here.getBoundingClientRect();
    const drift = after.top - before.top * (after.height / before.height);
    if (Math.abs(drift) > 1) window.scrollTo({ top: window.scrollY + drift, behavior: "instant" });
  }
  redraw();
};

const SIZE = 200;
const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** The folded corner: `fold` px of it turned up, in a SIZE box whose bottom right is the screen's. */
const foldPaths = (fold: number, lean: number) => {
  // A hand never folds at exactly 45°.
  const a = fold * (1.05 + lean), b = fold * (0.95 - lean);
  const ax = SIZE - a, by = SIZE - b;
  // The sheet's corner, mirrored across the crease from (ax, SIZE) to (SIZE, by).
  const k = (2 * a * b) / Math.max(a * a + b * b, 1e-6);
  const tx = SIZE - b * k, ty = SIZE - a * k;
  const bow = fold * 0.05;
  const crease = `Q${point(SIZE - a / 2 + bow, SIZE - b / 2 + bow)} ${point(SIZE, by)}`;
  return {
    under: `M${point(ax, SIZE)} ${crease} L${SIZE} ${SIZE} Z`,
    flap: `M${point(ax, SIZE)} ${crease} Q${point((SIZE + tx) / 2, (by + ty) / 2 + bow)} ${point(tx, ty)} Q${point((ax + tx) / 2 + bow, (SIZE + ty) / 2)} ${point(ax, SIZE)} Z`,
    shine: { x1: SIZE - a / 2, y1: SIZE - b / 2, x2: tx, y2: ty },
  };
};

/**
 * The corner of the page is turned up, with blank paper under it. Clicking it
 * changes the theme: the old page fades to paper, and every picture on it is
 * drawn again in the new finish.
 */
export function PageCorner({ hidden = false }: { hidden?: boolean }) {
  const theme = useTheme();
  const root = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  /** `held`: 1 while the corner is here, 0 while the whole page is being turned over by it (Doodle). */
  const state = useRef({ fold: 0, held: 1, hover: false });

  useEffect(() => {
    const el = root.current!;
    const under = el.querySelector(".corner__under")!, flaps = el.querySelectorAll(".corner__flap, .corner__shadow");
    const shade = el.querySelector("#corner-shade")!;
    let drawn = "";
    // Its soft shadow is drawn anew with every breath, all day long: too much to ask of a phone.
    const calm = window.matchMedia("(pointer: coarse)").matches;
    const tick = (time: number, delta: number) => {
      const breath = calm || isReduced() ? 0 : Math.sin(time * 1.1), now = state.current;
      if (document.documentElement.classList.contains("is-turning")) now.held = 0;
      // The page turned over: the next one's corner comes up. Turned back, it is simply the same corner again.
      else if (now.held < 1) now.held = document.querySelector<HTMLElement>(".doodle__stage")?.style.visibility ? Math.min(1, now.held + delta / 550) : 1;
      const fold = now.fold * (1 - (1 - now.held) ** 3) * (1 + breath * 0.025), lean = breath * 0.012;
      const key = `${fold.toFixed(1)} ${lean.toFixed(3)}`;
      if (key === drawn) return;
      drawn = key;
      const paths = foldPaths(fold, lean);
      under.setAttribute("d", paths.under);
      flaps.forEach((flap) => flap.setAttribute("d", paths.flap));
      Object.entries(paths.shine).forEach(([name, value]) => shade.setAttribute(name, value.toFixed(1)));
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  const rest = () => cornerFold(window.innerWidth) * (state.current.hover ? 1.28 : 1);
  const turn = (fold: number, duration: number, ease: string) => {
    gsap.to(state.current, { fold, duration: isReduced() ? 0 : duration, ease, overwrite: true });
  };
  useEffect(() => {
    if (hidden) return;
    const settle = () => turn(rest(), 1, "back.out(1.6)");
    settle();
    window.addEventListener("resize", settle);
    return () => window.removeEventListener("resize", settle);
  }, [hidden]);

  const reach = (on: boolean) => {
    state.current.hover = on;
    if (!busy.current) turn(rest(), 0.45, "back.out(2)");
    // Likely about to be clicked: fetch the other drawings now.
    if (on) Stage.current?.loadTheme(otherTheme()).catch(() => undefined);
  };

  const change = async () => {
    if (busy.current) return;
    busy.current = true;
    const root = document.documentElement;
    const next = otherTheme();
    const swap = () => {
      swapTheme(next);
      return within(700, Promise.all([Stage.current?.setTheme(next).catch(() => undefined), visibleArtReady()]));
    };
    turn(window.innerWidth < 700 ? 96 : 148, 0.35, "power2.out");
    play("page", { rate: 0.85 });
    try {
      await within(5000, Promise.all([
        Stage.current?.loadTheme(next).catch(() => undefined),
        preloadVisibleArt(next),
        document.fonts?.load('600 1em "Klee One"').catch(() => undefined),
      ]));
      if (document.startViewTransition) {
        // With motion reduced this stays the browser's plain crossfade.
        if (!isReduced()) root.classList.add("is-redrawing");
        await document.startViewTransition(swap).finished;
      } else await swap();
    } catch (error) {
      // The browser can skip a transition (the tab was hidden, the window resized): the theme still changes.
      console.info("Theme transition skipped:", (error as Error).message);
      if (getTheme() !== next) await swap();
    } finally {
      root.classList.remove("is-redrawing");
      busy.current = false;
      turn(rest(), 0.9, "back.out(1.5)");
    }
  };

  const label = theme === "sketch" ? "Switch back to colour" : "Switch to rough sketch";
  return (
    <div ref={root} className={`corner ${hidden ? "is-hidden" : ""}`}>
      <button type="button" className="corner__button" aria-label={label} title={label} onClick={change}
        // A click leaves no focus ring behind; the keyboard still gets one.
        onMouseDown={(event) => event.preventDefault()}
        // A tap also "enters" and focuses, and would leave the corner lifted.
        onPointerEnter={(event) => event.pointerType === "mouse" && reach(true)} onPointerLeave={() => reach(false)}
        onFocus={(event) => event.currentTarget.matches(":focus-visible") && reach(true)} onBlur={() => reach(false)} />
      <svg className="corner__paper" viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} aria-hidden="true">
        <defs>
          {/* From the crease, which turns away from the light, to the tip. */}
          <linearGradient id="corner-shade" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#c9c9d2" />
            <stop offset="0.16" stopColor="#f1f1f5" />
            <stop offset="0.36" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e6e6ec" />
          </linearGradient>
          <filter id="corner-blur" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="5" /></filter>
          {/* A pencil's wobble and the hatching inside drawn letters, for the sketch theme's CSS. */}
          <filter id="pencil" x="-3%" y="-8%" width="106%" height="116%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="wobble" />
            <feDisplacementMap in="SourceGraphic" in2="wobble" scale="4" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          {/* The same for titles seen small, where fine hatching would run together. */}
          <pattern id="hatch-wide" width="8.4" height="8.4" patternUnits="userSpaceOnUse" patternTransform="rotate(-52)">
            <rect width="9" height="9" fill="#fff" />
            <path d="M0 2H9M0 6.2H9" stroke="#2a2930" strokeWidth="1.15" opacity="0.8" />
          </pattern>
          <pattern id="hatch" width="4.6" height="4.6" patternUnits="userSpaceOnUse" patternTransform="rotate(-52)">
            <rect width="5" height="5" fill="#fff" />
            <path d="M0 1.1H5M0 3.4H5" stroke="#2a2930" strokeWidth="1" opacity="0.72" />
          </pattern>
        </defs>
        <path className="corner__under" />
        <path className="corner__shadow" filter="url(#corner-blur)" />
        <path className="corner__flap" fill="url(#corner-shade)" />
      </svg>
    </div>
  );
}
