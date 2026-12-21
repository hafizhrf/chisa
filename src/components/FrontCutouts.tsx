import gsap from "gsap";
import { useEffect, useRef } from "react";
import { Stage, view } from "../gl/Stage";
import { art, useTheme } from "../lib/theme";
import { DrawnImage } from "./DrawnImage";

/** Sprites drawn in front of the hero's text, for depth: the books and the papers by the name (the curtains stay behind). */
const FRONT = ["book-purple-left", "book-red", "paper-right-b", "paper-right-c"];

/**
 * Copies of a few of the room's loose things, drawn by the page itself above
 * its text during the opening. Each copy is the same image as the canvas
 * sprite, placed on the box the canvas last drew it in. Outside the opening,
 * the copies hide and the canvas draws the props behind the page again.
 */
export function FrontCutouts() {
  const root = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  useEffect(() => {
    const els = FRONT.map((key) => root.current!.querySelector<HTMLElement>(`[data-key="${key}"]`)!);
    const opening = document.getElementById("opening")!;
    const tick = () => {
      const stage = Stage.current;
      if (!stage) return;
      const openingRect = opening.getBoundingClientRect();
      const inOpening = openingRect.bottom > 0 && openingRect.top < window.innerHeight;
      FRONT.forEach((key, i) => {
        const el = els[i];
        const st = stage.layerState(key);
        const show = inOpening && st && st.opacity > 0.001 && view.front > 0.001;
        if (!show || !st) {
          el.style.visibility = "hidden";
          stage.pageDrawn.delete(key);
          return;
        }
        stage.pageDrawn.add(key);
        const { rect } = st;
        el.style.visibility = "visible";
        el.style.width = `${rect.w}px`;
        el.style.height = `${rect.h}px`;
        el.style.transform = `translate3d(${rect.cx - rect.w / 2}px, ${rect.cy - rect.h / 2}px, 0) rotate(${rect.rot}rad)`;
        el.style.opacity = String(st.opacity * view.front);
        (el.lastElementChild as HTMLElement).style.opacity = String(st.dusk);
      });
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      FRONT.forEach((key) => Stage.current?.pageDrawn.delete(key));
    };
  }, []);
  return (
    <div ref={root} className="front-cutouts" aria-hidden="true">
      {FRONT.map((key, i) => (
        <div key={key} data-key={key} className="front-cutouts__item">
          <DrawnImage src={art(`/sprites/${key}.png`, theme)} alt="" paper seconds={1.5} delay={0.3 + i * 0.12} />
          <img src={art(`/works/${key}-dusk.webp`, theme)} alt="" />
        </div>
      ))}
    </div>
  );
}
