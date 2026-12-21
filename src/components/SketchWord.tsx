import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { isReduced, onMotionChange } from "../lib/motion";

/** Type is laid out at 100 units to the em. */
const FONT = '600 100px "Klee One"';
const CAP = 76, LEAD = 104, PAD = 10;
/** Longer than the outline of any letter (the same number is in index.css). */
const DASH = 860;

interface Letter { ch: string; x: number; y: number; w: number; shade: string }
interface Sheet { letters: Letter[]; rules: [number, number][]; width: number; height: number }

/** One pencil line going back and forth across a letter's box, never lifted. */
const zigzag = (x: number, y: number, w: number, seed: number) => {
  const lean = 46, gap = 5.4, top = y - CAP - 8, bottom = y + 10;
  let d = "", up = true;
  for (let at = x - lean, i = 0; at < x + w + 6; at += gap / 2, i++) {
    const off = Math.sin(i * 12.9 + seed * 78.2) * 1.5;
    d += `${d ? "L" : "M"}${(at + (up ? lean : 0) + off).toFixed(1)} ${up ? top : bottom}`;
    up = !up;
  }
  return d;
};

const layOut = (text: string): Sheet => {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = FONT;
  const letters: Letter[] = [], rules: [number, number][] = [];
  text.split("\n").forEach((line, row) => {
    let x = PAD;
    const y = PAD + CAP + row * LEAD;
    for (const ch of line) {
      const w = ctx.measureText(ch).width;
      if (ch !== " ") letters.push({ ch, x, y, w, shade: zigzag(x, y, w, letters.length + 1) });
      x += w + 1;
    }
    rules.push([y, x]);
  });
  return { letters, rules, width: Math.max(...rules.map(([, x]) => x)) + PAD, height: PAD * 2 + CAP + (rules.length - 1) * LEAD + 14 };
};

/**
 * A word as a hand would sketch it: two ruled lines, the outline of each letter
 * along its own contour, then shading back and forth inside it. The element
 * after it (its caption) comes up once the word stands.
 */
export function SketchWord({ text, className = "" }: { text: string; className?: string }) {
  const root = useRef<HTMLSpanElement>(null);
  const id = useId().replace(/\W/g, "");
  // Laid out at once, so the page keeps its height, and again if the font was not in yet.
  const [sheet, setSheet] = useState<Sheet>(() => layOut(text));
  const [reduced, setReduced] = useState(isReduced);
  useEffect(() => onMotionChange(setReduced), []);
  useEffect(() => {
    let gone = false;
    void document.fonts.load(FONT, text).then(() => {
      if (gone) return;
      const next = layOut(text);
      setSheet((now) => (now.width === next.width ? now : next));
    }, () => undefined);
    return () => { gone = true; };
  }, [text]);

  useEffect(() => {
    if (reduced) return;
    const el = root.current!;
    const pick = (selector: string) => [...el.querySelectorAll<SVGElement>(selector)];
    const outlines = pick(".sw-line"), seconds = pick(".sw-loose"), shades = pick(".sw-shade");
    const each = Math.min(0.17, 1.9 / outlines.length);
    const tl = gsap.timeline({ paused: true })
      .fromTo(pick(".sw-rule"), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.5, ease: "power2.inOut", stagger: 0.09 }, 0);
    // A dash longer than any one contour: every contour of the letter grows from its own start.
    outlines.forEach((line, i) => {
      const at = 0.3 + i * each;
      tl.fromTo(line, { strokeDashoffset: DASH }, { strokeDashoffset: 0, duration: 1.7, ease: "power1.in" }, at)
        .fromTo(seconds[i], { strokeDashoffset: DASH }, { strokeDashoffset: 0, duration: 1.5, ease: "power1.in" }, at + 0.35)
        .fromTo(shades[i], { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.75, ease: "none" }, at + 0.95);
    });
    const caption = el.nextElementSibling;
    if (caption) tl.fromTo(caption, { clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)", duration: 0.6, ease: "sine.inOut" }, 0.3 + outlines.length * each + 0.35);
    const trigger = ScrollTrigger.create({ trigger: el, start: "top 80%", onEnter: () => tl.restart(), onLeaveBack: () => tl.pause(0) });
    if (trigger.progress > 0 || trigger.isActive) tl.play();
    return () => {
      trigger.kill();
      tl.kill();
      if (caption) gsap.set(caption, { clearProps: "clipPath" });
      gsap.set([...outlines, ...seconds, ...shades, ...pick(".sw-rule")], { clearProps: "all" });
    };
  }, [sheet, reduced]);

  // Everything below has moved if the word came out another size.
  const size = useRef(sheet);
  useEffect(() => {
    if (size.current === sheet) return;
    size.current = sheet;
    ScrollTrigger.refresh(true);
  }, [sheet]);

  const longest = Math.max(...text.split("\n").map((line) => line.length));
  return (
    <span ref={root} className={`sketch-word ${className}`} style={{ "--len": longest } as CSSProperties}>
      <span className="sr-only">{text.replace(/\n/g, " ")}</span>
      <svg aria-hidden="true" viewBox={`0 0 ${sheet.width} ${sheet.height}`} style={{ width: `${sheet.width / 100}em` }}>
        <defs>
          {sheet.letters.map(({ ch, x, y }, i) => <clipPath key={i} id={`${id}-${i}`}><text x={x} y={y}>{ch}</text></clipPath>)}
        </defs>
        {sheet.rules.flatMap(([y, x]) => [y - CAP, y].map((at, i) => (
          <path key={`${y}-${i}`} className="sw-rule" pathLength={1} d={`M0 ${at + 1}Q${x / 2} ${at - 1} ${x + PAD} ${at + (i ? 0.6 : -0.8)}`} />
        )))}
        {sheet.letters.map(({ shade }, i) => <g key={i} clipPath={`url(#${id}-${i})`}><path className="sw-shade" pathLength={1} d={shade} /></g>)}
        {sheet.letters.map(({ ch, x, y }, i) => <text key={i} className="sw-loose" x={x + 1.3} y={y - 1.1}>{ch}</text>)}
        {sheet.letters.map(({ ch, x, y }, i) => <text key={i} className="sw-line" x={x} y={y}>{ch}</text>)}
      </svg>
    </span>
  );
}
