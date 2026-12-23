import gsap from "gsap";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { isReduced } from "../lib/motion";
import { getVolume, rub, setSound, setVolume, useSound, useVolume } from "../lib/sfx";
import { useTheme } from "../lib/theme";
import { ART, TRACK, VolumeArt, type Dial } from "../lib/volumeArt";

/** How long the slider stays after the pointer has left, and after a finger last touched it, in ms. */
const LINGER = 350, LINGER_TOUCH = 3200;

/**
 * Sound for the whole page: the button switches it on and off, and pointing at
 * it (on a touch screen: tapping it) rolls the volume out. What is seen is a
 * canvas (src/lib/volumeArt.ts); what is used is a button and a range input.
 */
export function Volume() {
  const sound = useSound(), level = useVolume(), theme = useTheme();
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touched = useRef(false);
  /** Loud or not while a finger is still down: the browser lets sound out only as it lifts. */
  const on = sound || dragging;
  const dial = useRef<Dial>({ open, on, level, dragging, sketch: false, still: false });
  dial.current = { open, on, level, dragging, sketch: theme === "sketch", still: isReduced() };

  useEffect(() => {
    const el = canvas.current!, ctx = el.getContext("2d")!, art = new VolumeArt();
    const calm = window.matchMedia("(pointer: coarse)").matches;
    let drawn = "", owed = 0, odd = false;
    const tick = (_: number, delta: number) => {
      owed += delta / 1000;
      const now = dial.current;
      // Put away, it is a small thing: every other frame will do on a phone.
      if (calm && !now.open && (odd = !odd)) return;
      const dt = owed;
      owed = 0;
      now.still = isReduced();
      const look = JSON.stringify([now, window.devicePixelRatio]);
      if (look === drawn && art.settled(now)) return;
      if (root.current!.closest(".hud.is-hidden")) return;
      drawn = look;
      const dpr = Math.min(2, window.devicePixelRatio), width = Math.round(ART.width * dpr);
      if (el.width !== width) { el.width = width; el.height = Math.round(ART.height * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      art.step(now, dt);
      art.draw(ctx, now);
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  const stay = () => { clearTimeout(closing.current); setOpen(true); };
  const leave = (after: number) => { clearTimeout(closing.current); closing.current = setTimeout(() => setOpen(false), after); };
  useEffect(() => () => clearTimeout(closing.current), []);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current!.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", escape);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", escape); };
  }, [open]);

  const press = () => {
    const audibly = sound && level > 0;
    if (touched.current) {
      leave(LINGER_TOUCH);
      // The first tap brings the slider; from then on the speaker is a switch.
      if (!open) { setOpen(true); if (audibly) return; }
    }
    if (audibly) setSound(false);
    else if (level > 0) setSound(true);
    else setVolume(0.5);
  };
  const slide = (to: number) => {
    // The hand on the ribbon, or on the paper: heard only while it moves.
    const far = Math.abs(to - getVolume());
    if (theme === "sketch") rub(to < getVolume() ? "felt" : "pencil", Math.min(1, 0.3 + far * 6), 0.7);
    setVolume(to);
    if (touched.current) leave(LINGER_TOUCH);
  };
  const release = () => {
    setDragging(false);
    if (touched.current) leave(LINGER_TOUCH);
    // Let go of somewhere else on the page.
    else if (!root.current!.matches(":hover")) leave(LINGER);
  };

  return (
    <div ref={root} className={`volume ${open ? "is-open" : ""}`}
      style={{ "--from": `${TRACK.from}px`, "--long": `${TRACK.to - TRACK.from}px` } as CSSProperties}
      onPointerDownCapture={(event) => { touched.current = event.pointerType !== "mouse"; }}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") { touched.current = false; stay(); } }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse" && !dragging) leave(LINGER); }}
      onFocus={(event) => { if (event.target.matches(":focus-visible") && !touched.current) stay(); }}
      onBlur={(event) => {
        // With the pointer still on it, it is still in use.
        if (!touched.current && !event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(":hover")) leave(LINGER);
      }}>
      <canvas ref={canvas} aria-hidden="true" style={{ width: ART.width, height: ART.height }} />
      <button type="button" data-sound-switch aria-label={sound ? "Turn sound off" : "Turn sound on"} onClick={press}
        // A click leaves no focus behind, which would hold the slider open.
        onMouseDown={(event) => event.preventDefault()} />
      <input type="range" min="0" max="100" step="1" aria-label="Volume" tabIndex={open ? 0 : -1}
        value={on ? Math.round(level * 100) : 0} aria-valuetext={on ? `${Math.round(level * 100)}%` : "Off"}
        onChange={(event) => slide(Number(event.target.value) / 100)}
        onPointerDown={() => { clearTimeout(closing.current); setDragging(true); }}
        onPointerUp={(event) => { release(); event.currentTarget.blur(); }} onPointerCancel={release} onLostPointerCapture={release} />
    </div>
  );
}
