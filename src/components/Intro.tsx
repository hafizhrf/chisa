import gsap from "gsap";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { view } from "../gl/Stage";
import { isReduced, onMotionChange } from "../lib/motion";
import { drawing } from "../lib/drawing";
import { onSoundChange, openSong, play, rub, setSound, soundBlocked, soundLoaded } from "../lib/sfx";
import { OPENING, SketchOpening } from "../lib/sketchOpening";
import { art, getTheme } from "../lib/theme";
import { FluidBars } from "./FluidBars";

interface Props {
  /** Resolves when the art is loaded; the page stays blank white until then. */
  ready: Promise<unknown>;
  /** The opening scene is fully open: the title can paint. */
  onReveal: () => void;
  onDone: () => void;
}

/** How long the opening waits to be let sound out, in seconds. Then it plays without. */
const ASK = 7;

/**
 * An MV opening: book detail, face/window panels, then the room and brush name.
 * The crop montage closes completely before the live classroom opens, keeping
 * the shared character continuous from the hero into the profile.
 *
 * In the sketch theme it is one quiet panel instead, drawn in pencil on the
 * sheet the room is then drawn on (lib/sketchOpening.ts).
 *
 * Escape or a click anywhere skips. A browser that keeps the page silent until
 * a click is asked for one first; nobody has to answer.
 */
export function Intro({ ready, onReveal, onDone }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const [asking, setAsking] = useState(false);
  // The corner that changes the theme only comes up once the opening is over.
  const [sketch] = useState(() => getTheme() === "sketch");

  useEffect(() => {
    const el = root.current;
    if (!el) return; // The intro has already been dismissed during a hot reload.
    const sheet = el.querySelector<HTMLCanvasElement>(".intro__sheet");
    const drawn = sheet ? new SketchOpening(sheet) : null;
    const bars = el.querySelector<HTMLElement>(".fluid")!;
    const montage = el.querySelector<HTMLElement>(".intro__montage")!;
    const focus = el.querySelector<HTMLElement>(".intro__focus")!;
    const book = el.querySelector<HTMLElement>(".intro__panel--book")!;
    const details = el.querySelectorAll<HTMLElement>(".intro__panel--detail");
    let timeline: gsap.core.Timeline | null = null;
    let finished = false;
    let cancelled = false;
    /** Set while the question is up: a click then starts the opening instead of skipping it. */
    let answer: (() => void) | null = null;
    let answered = -Infinity;
    const finish = () => {
      if (finished) return;
      finished = true;
      openSong();
      timeline?.kill();
      drawing.open = true;
      gsap.set(view, { settle: 1, lift: 0, ca: isReduced() ? 0 : 0.18 });
      onReveal();
      setGone(true);
      onDone();
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && finish();
    window.addEventListener("keydown", onKey);
    const onClick = (event: MouseEvent) => {
      // Here and not on the button: answering takes the question away before React would pass the click on to it.
      if (answer && (event.target as Element).closest(".intro__quiet")) setSound(false);
      if (answer) answer();
      // A tap lets the sound out as the finger lifts, and only then becomes a click: that is still the answer.
      else if (performance.now() - answered > 700) finish();
    };
    el.addEventListener("click", onClick);
    const offMotion = onMotionChange((reduced) => { if (reduced) finish(); });
    if (!drawn) {
      gsap.set(bars, { "--bar": 0.5 });
      gsap.set(focus, { backdropFilter: isReduced() ? "blur(0px)" : "blur(6px)" });
      gsap.set([book, ...details], { autoAlpha: 0 });
    }

    const fonts = document.fonts?.ready ?? Promise.resolve();
    // The full illustration used by the crops is separate from the clean Stage plate.
    const plates = (drawn ? [] : [art("/bg/scene-still-1600.webp")]).map((src) => {
      const image = new Image();
      const loaded = new Promise<void>((resolve) => { image.onload = () => resolve(); image.onerror = () => resolve(); });
      image.src = src;
      return { image, loaded };
    });
    const plateReady = Promise.all([drawn?.load(), ...plates.map(({ loaded }) => loaded)]);
    let timeoutId: ReturnType<typeof setTimeout>;
    const timeout = new Promise((resolve) => { timeoutId = setTimeout(resolve, 6000); });
    const askForSound = () => new Promise<void>((resolve) => {
      const done = () => { answer = null; answered = performance.now(); clearTimeout(patience); offSound(); setAsking(false); resolve(); };
      const patience = setTimeout(done, ASK * 1000);
      // Resolves as the sound comes on, or shortly after a click that could not bring it on.
      const offSound = onSoundChange(() => { if (!soundBlocked()) done(); });
      answer = () => {
        if (cancelled || !soundBlocked()) { done(); return; }
        // Said yes, but the speakers can take a moment to wake up.
        setAsking(false);
        setTimeout(() => answer && done(), 2500);
      };
      setAsking(true);
    });
    Promise.race([Promise.all([ready.catch(() => undefined), fonts, plateReady]), timeout]).then(async () => {
      clearTimeout(timeoutId);
      if (finished || cancelled) return;
      if (isReduced()) {
        finish();
        return;
      }
      if (soundBlocked()) await askForSound();
      // The first sounds come with the first frames; a slow line does not hold the opening up for long.
      await Promise.race([soundLoaded(), new Promise((resolve) => setTimeout(resolve, 1500))]);
      if (finished || cancelled) return;
      gsap.set(view, drawn ? { settle: 1.04, lift: 0, ca: 0.18 } : { settle: 1.12, lift: 0.15, ca: 0.18 });
      timeline = gsap.timeline({ onComplete: finish });
      // Its first bar swells into the curtains opening.
      openSong();
      if (drawn) {
        const now = { t: 0 };
        timeline
          .to(now, {
            t: OPENING.end, duration: OPENING.end, ease: "none",
            onUpdate: () => {
              drawn.draw(now.t);
              if (drawn.heard(now.t)) rub("pencil", 0.4, 0.6);
            },
          }, 0)
          .call(() => { drawing.open = true; }, undefined, OPENING.room)
          .to(view, { settle: 1, duration: 0.7, ease: "power2.out" }, OPENING.room)
          .call(onReveal, undefined, OPENING.title);
        return;
      }
      timeline
        .fromTo(book, { autoAlpha: 1, clipPath: "inset(0 100% 0 0)" },
          { clipPath: "inset(0 0% 0 0)", duration: 0.42, ease: "power3.out" }, 0.1)
        .to(book, { clipPath: "inset(0 0 0 100%)", duration: 0.23, ease: "power2.in" }, 0.66)
        .fromTo(details, { autoAlpha: 1, clipPath: "inset(100% 0 0 0)", y: 12 },
          { clipPath: "inset(0% 0 0 0)", y: 0, duration: 0.35, stagger: 0.1, ease: "power3.out" }, 0.78)
        .to(details, { clipPath: "inset(0 0 100% 0)", duration: 0.24, stagger: 0.06, ease: "power2.in" }, 1.32)
        .set(montage, { autoAlpha: 0 }, 1.64)
        // The montage is gone before the live room becomes visible.
        .to(bars, { "--bar": 0.42, duration: 0.3, ease: "power2.out" }, 1.67)
        .to(bars, { "--bar": 0, duration: 1.05, ease: "power3.inOut" }, 1.97)
        .call(() => { drawing.open = true; }, undefined, 2.15)
        .to(view, { settle: 1, lift: 0, duration: 1.35, ease: "power2.out" }, 1.97)
        // The room is already sharp when the white curtains finish opening at 3.02s.
        .to(focus, { backdropFilter: "blur(0px)", duration: 0.55, ease: "power2.out" }, 2.47)
        // Paper in, paper out, two prints put down, and the curtains.
        .call(() => play("page"), undefined, 0.1)
        .call(() => play("slide", { gain: 0.7 }), undefined, 0.6)
        .call(() => play("flick"), undefined, 0.8)
        .call(() => play("flick", { rate: 0.88 }), undefined, 0.92)
        .call(() => play("slide", { gain: 0.7, rate: 1.1 }), undefined, 1.3)
        .call(() => play("curtain", { rate: 0.95 }), undefined, 1.98);
    });
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
      el.removeEventListener("click", onClick);
      answer?.();
      offMotion();
      clearTimeout(timeoutId);
      plates.forEach(({ image }) => { image.onload = null; image.onerror = null; });
      timeline?.kill();
      drawn?.dispose();
    };
  }, [ready, onReveal, onDone]);

  if (gone) return null;
  return (
    <div ref={root} className="intro" aria-label="Opening. Press Escape or click to skip.">
      {sketch ? null : <div className="intro__focus" aria-hidden="true" />}
      {sketch ? null : <FluidBars className="fluid--intro" />}
      {asking ? (
        <div className="intro__ask" style={{ "--ask": `${ASK}s` } as CSSProperties}>
          <button type="button">Open with sound</button>
          <button type="button" className="intro__quiet" data-sound-switch>or without</button>
        </div>
      ) : null}
      {sketch ? <canvas className="intro__sheet" aria-hidden="true" /> : <div className="intro__montage" aria-hidden="true">
        <div className="intro__panel intro__panel--book" />
        <div className="intro__details">
          <div className="intro__panel intro__panel--detail intro__panel--face" />
          <div className="intro__panel intro__panel--detail intro__panel--window" />
        </div>
      </div>}
    </div>
  );
}
