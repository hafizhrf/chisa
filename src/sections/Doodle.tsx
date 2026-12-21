import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { DrawnImage } from "../components/DrawnImage";
import { StrokeText } from "../components/StrokeText";
import { content } from "../content";
import { Chalkboard, inkOf, PIECES, type Chalk, type Tool } from "../lib/chalk";
import { isReduced, onMotionChange } from "../lib/motion";
import { turnPage } from "../lib/pageTurn";
import { pointer } from "../lib/pointer";
import { art, useTheme } from "../lib/theme";

const CHALKS: Chalk[] = ["white", "pink", "blue", "yellow"];
const GRADES: Record<Chalk, string> = { white: "Dark pencil", pink: "Light pencil", blue: "Medium pencil", yellow: "Pale pencil" };
const SHADOW = [60, 51, 43, 35, 28, 21, 15, 10, 5];
const touch = () => window.matchMedia("(pointer: coarse)").matches;

/** A piece of chalk (or a pencil) as the cursor, its tip on the point and as long as what is left of it. */
const cursorOf = (tool: Tool, sketch: boolean, left: number) => {
  if (tool === "eraser") return "cell";
  // In a few steps: a new cursor on every move would flicker.
  const long = 3 + Math.ceil(left * 6) * (13 / 6);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'><path d='M3 29L6 20L${6 + long} ${20 - long}L${12 + long} ${26 - long}L12 26Z' fill='${inkOf(tool, sketch)}' stroke='#2b2338' stroke-width='1.4' stroke-linejoin='round'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 3 29, crosshair`;
};

/**
 * The classroom board, for whoever is passing: she steps aside and hides behind
 * the teacher's desk while you draw, and ducks if the chalk comes near her.
 * Chalk wears down and runs out; she keeps the new sticks under the desk.
 * Scrolling on turns the whole board over like a page, with Contact's sky
 * already waiting under it.
 */
export function Doodle() {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dust = useRef<HTMLCanvasElement>(null);
  const girl = useRef<HTMLDivElement>(null);
  const leaf = useRef<SVGSVGElement>(null);
  const board = useRef<Chalkboard | null>(null);
  const scare = useRef<(x: number, y: number) => void>(() => undefined);
  /** Until when she keeps her head down, or up to see what happened. */
  const mood = useRef({ hide: 0, perk: 0 });
  const fetching = useRef(new Map<Chalk, ReturnType<typeof setTimeout>>());
  const theme = useTheme();
  const sketch = theme === "sketch";
  const [reduced, setReduced] = useState(isReduced);
  const [play, setPlay] = useState(false);
  // A mouse can draw straight away; a finger first has to pick up a piece, or the page could not be scrolled past.
  const [tool, setTool] = useState<Tool | null>(() => (touch() ? null : "white"));
  const [count, setCount] = useState(0);
  const [left, setLeft] = useState(PIECES);
  const { heading, label, line } = content.doodle;
  useEffect(() => onMotionChange(setReduced), []);

  useEffect(() => {
    const it = (board.current = new Chalkboard(canvas.current!, dust.current!));
    it.onChange = setCount;
    it.onWear = (chalk, now) => {
      // Only when it shows: a piece is some forty pixels long.
      setLeft((was) => (Math.ceil(was[chalk] * 40) === Math.ceil(now * 40) ? was : { ...was, [chalk]: now }));
      if (now) return;
      setTool(null);
      mood.current.perk = performance.now() + 1500;
    };
    const measure = () => it.resize(canvas.current!.clientWidth, canvas.current!.clientHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(canvas.current!);
    measure();
    const tick = (_: number, delta: number) => it.tick(Math.min(0.05, delta / 1000));
    gsap.ticker.add(tick);
    return () => { gsap.ticker.remove(tick); observer.disconnect(); };
  }, []);
  useEffect(() => board.current!.setSketch(sketch), [sketch]);
  const opened = useRef(false);
  useEffect(() => {
    if (!play || opened.current) return;
    opened.current = true;
    board.current!.open(isReduced());
  }, [play]);

  // The scroll shot: she stands before the board, then gets out of its way.
  useEffect(() => {
    const el = root.current!;
    const media = gsap.matchMedia();
    media.add("(min-height: 601px)", () => {
      if (reduced) { setPlay(true); return; }
      el.classList.add("doodle--animated");
      const stage = el.querySelector<HTMLElement>(".doodle__stage")!, her = girl.current!, next = el.nextElementSibling!;
      const start = () => {
        const w = stage.clientWidth, h = stage.clientHeight, tall = her.offsetHeight;
        const scale = Math.min(h * 0.96, w * 1.45) / tall;
        return { scale, x: w / 2 - her.offsetLeft - (her.offsetWidth * scale) / 2, y: h - tall * scale + 4 - her.offsetTop };
      };
      gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          trigger: el, start: "top top", endTrigger: next, end: "top top", scrub: true, invalidateOnRefresh: true,
          onUpdate: (self) => { if (self.progress > 0.24) setPlay(true); },
        },
      })
        .fromTo(her, { scale: () => start().scale, x: () => start().x, y: () => start().y }, { scale: 1, x: 0, y: 0, duration: 0.46, ease: "power2.inOut" }, 0.06)
        .fromTo(el.querySelector(".doodle__desk"), { yPercent: 105 }, { yPercent: 0, duration: 0.3, ease: "power2.out" }, 0.14)
        .to({}, { duration: 0.48 }, 0.52);
      // Contact slides in unseen behind the board; once it is in place the board turns over.
      const paper = leaf.current!, cast = paper.querySelector("path")!, sheet = paper.querySelectorAll(".doodle__leaf-shadow, .doodle__leaf-back"), [curl, shade] = paper.querySelectorAll("linearGradient");
      const turn = (p: number) => {
        const turning = p > 0 && p < 1;
        paper.style.display = turning ? "block" : "none";
        // It is the page's own turned-up corner that comes along: PageCorner lets go of it meanwhile.
        document.documentElement.classList.toggle("is-turning", turning);
        stage.style.visibility = p >= 1 ? "hidden" : "";
        if (!turning) { stage.style.clipPath = ""; return; }
        const page = turnPage(stage.clientWidth, stage.clientHeight, p);
        stage.style.clipPath = `path("${page.flat}")`;
        cast.setAttribute("d", page.cast);
        cast.setAttribute("opacity", page.dark.toFixed(2));
        sheet.forEach((path) => path.setAttribute("d", page.flap));
        // The higher the paper is lifted, the wider its shadow.
        paper.style.setProperty("--lift", Math.min(1, 0.3 + p * 3.5).toFixed(2));
        for (const [gradient, [from, to]] of [[curl, page.curl], [shade, page.shade]] as const)
          Object.entries({ x1: from[0], y1: from[1], x2: to[0], y2: to[1] }).forEach(([name, value]) => gradient.setAttribute(name, value.toFixed(1)));
      };
      ScrollTrigger.create({
        trigger: next, start: "top top", endTrigger: el, end: "bottom bottom",
        onUpdate: (self) => turn(self.progress), onRefresh: (self) => turn(self.progress),
      });
      return () => { el.classList.remove("doodle--animated"); turn(0); gsap.set(her, { clearProps: "transform" }); };
    });
    media.add("(max-height: 600px)", () => setPlay(true));
    ScrollTrigger.refresh();
    return () => media.revert();
  }, [reduced]);

  // Watching the pointer, and ducking.
  useEffect(() => {
    if (reduced) return;
    const peek = girl.current!.firstElementChild as HTMLElement;
    let down = 0;
    scare.current = (x, y) => {
      const box = girl.current!.getBoundingClientRect(), stage = root.current!.querySelector(".doodle__stage")!.getBoundingClientRect();
      const cx = box.left - stage.left + box.width / 2;
      if (Math.abs(x - cx) < box.width * 0.42 && y > box.top - stage.top - 24) mood.current.hide = performance.now() + 1100;
    };
    const tick = (time: number, delta: number) => {
      const box = root.current!.getBoundingClientRect();
      if (box.bottom < 0 || box.top > window.innerHeight) return;
      const now = performance.now(), hide = now < mood.current.hide, perk = now < mood.current.perk;
      down += ((hide ? 1 : perk ? -0.2 : 0) - down) * (1 - Math.exp((-Math.min(50, delta) / 1000) * (hide ? 16 : perk ? 7 : 3.2)));
      peek.style.transform = `translate3d(${(pointer.x * 1.6).toFixed(3)}%, ${(down * 40 + Math.sin(time * 1.3) * 0.35 + pointer.y * 0.8).toFixed(3)}%, 0) rotate(${(pointer.x * 1.6).toFixed(3)}deg)`;
    };
    gsap.ticker.add(tick);
    return () => { gsap.ticker.remove(tick); scare.current = () => undefined; peek.style.transform = ""; };
  }, [reduced]);

  const at = (event: { clientX: number; clientY: number }): [number, number] => {
    const box = canvas.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const onDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    if (!tool) {
      // Nothing in hand: point at what has run out. A finger is only scrolling past.
      if (event.pointerType !== "touch" && !reduced) root.current!.querySelectorAll(".doodle__piece.is-spent").forEach((piece) =>
        piece.animate({ translate: ["0", "-4px", "4px", "-3px", "2px", "0"] }, { duration: 380, easing: "ease-out" }));
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setPlay(true);
    board.current!.begin(tool, ...at(event));
    scare.current(...at(event));
  };
  const onMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!board.current!.drawing || !event.isPrimary) return;
    const steps = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const step of steps.length ? steps : [event]) board.current!.extend(...at(step));
    scare.current(...at(event));
  };
  const onUp = () => board.current!.end();

  useEffect(() => { const { current } = fetching; return () => current.forEach(clearTimeout); }, []);
  /** She ducks under the desk for a new stick and throws it over. */
  const renew = (chalk: Chalk, button: HTMLElement) => {
    if (fetching.current.has(chalk)) return;
    const arrive = () => {
      fetching.current.delete(chalk);
      flushSync(() => { board.current!.renew(chalk); setTool(chalk); });
      if (isReduced()) return;
      const her = girl.current!.getBoundingClientRect(), slot = button.getBoundingClientRect(), desk = button.closest(".doodle__desk")!.getBoundingClientRect();
      const dx = her.left + her.width / 2 - slot.left - slot.width / 2, dy = desk.top - slot.top - slot.height / 2, high = Math.min(170, window.innerHeight * 0.2);
      const flight = Math.min(760, 430 + Math.abs(dx) * 0.28), stick = button.querySelector("i")!;
      stick.animate({ translate: [`${dx}px 0`, "0 0"], rotate: ["-620deg", getComputedStyle(stick).rotate] }, { duration: flight, easing: "linear" });
      // Up and over on a parabola, then a small hop where it lands.
      button.animate([
        { transform: `translateY(${dy}px)`, easing: "cubic-bezier(0.2, 0.7, 0.5, 1)" }, { transform: `translateY(${dy - high}px)`, offset: 0.38, easing: "cubic-bezier(0.5, 0, 0.9, 0.5)" },
        { transform: "none", offset: 0.82, easing: "ease-out" }, { transform: "translateY(-7px)", offset: 0.91, easing: "ease-in" }, { transform: "none" },
      ], { duration: flight / 0.82 });
    };
    if (reduced) { arrive(); return; }
    mood.current = { hide: performance.now() + 480, perk: performance.now() + 1500 };
    fetching.current.set(chalk, setTimeout(arrive, 520));
  };
  const pick = (next: Tool, button: HTMLElement) => {
    if (next !== "eraser" && !left[next]) renew(next, button);
    else setTool((now) => (now === next && touch() ? null : next));
  };
  const save = async () => {
    const blob = await board.current!.picture(root.current!.querySelector<HTMLImageElement>("img.doodle__board"), sketch ? 0.3 : 1);
    if (!blob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "doodle.png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  };

  return (
    <section ref={root} id="doodle" className="doodle" aria-label="Doodle board">
      <div className="doodle__stage" style={{ "--cursor": tool ? cursorOf(tool, sketch, tool === "eraser" ? 1 : left[tool]) : "auto" } as CSSProperties}>
        <DrawnImage className="doodle__board" src={art("/doodle/board.webp", theme)} width="2000" height="1122" alt="" loading="lazy" />
        <canvas ref={canvas} className={`doodle__canvas ${tool ? "is-armed" : ""}`} role="img" aria-label="Chalkboard you can draw on with a mouse, pen or finger"
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
        <header className={`doodle__title ${play ? "is-on" : ""}`}>
          <p className="doodle__label">{label}</p>
          <StrokeText key={reduced ? "still" : "motion"} as="h2" text={heading} size="clamp(3rem, 8vw, 6.6rem)" ink="#f6f3ea" shadow="transparent" weight={9} play={play || reduced} />
          <p className="doodle__line">{line} <span className="doodle__touch">{tool ? "Tap the chalk again to scroll on." : "Pick up a chalk first."}</span></p>
        </header>
        <div ref={girl} className="doodle__girl" aria-hidden="true">
          <div className="doodle__peek">
            <DrawnImage className="doodle__her" paper delay={0.3} src={art("/doodle/girl-1460.webp", theme)}
              srcSet={[800, 1460].map((w) => `${art(`/doodle/girl-${w}.webp`, theme)} ${w}w`).join(", ")}
              sizes="(max-width: 700px) 130vw, 90vh" width="1460" height="1600" alt="" loading="lazy" />
          </div>
        </div>
        <canvas ref={dust} className="doodle__dust" aria-hidden="true" />
        <div className="doodle__desk" role="toolbar" aria-label="Drawing tools">
          {/* A click leaves no focus ring behind; the keyboard still gets one. */}
          <div className="doodle__pieces" onMouseDown={(event) => event.preventDefault()}>
            {CHALKS.map((chalk) => {
              const name = sketch ? GRADES[chalk] : `${chalk[0].toUpperCase()}${chalk.slice(1)} chalk`, spent = !left[chalk];
              return (
                <button key={chalk} type="button" className={`doodle__piece ${spent ? "is-spent" : ""}`} style={{ "--chalk": inkOf(chalk, sketch), "--left": left[chalk] } as CSSProperties}
                  aria-pressed={tool === chalk} aria-label={spent ? `${name}, used up. New one?` : name} onClick={(event) => pick(chalk, event.currentTarget)}>
                  <i />{spent ? <small>new one?</small> : null}
                </button>
              );
            })}
            <button type="button" className="doodle__piece doodle__piece--eraser" aria-pressed={tool === "eraser"} aria-label="Eraser" onClick={(event) => pick("eraser", event.currentTarget)}><i /></button>
          </div>
          <div className="doodle__actions">
            <button type="button" disabled={!count} onClick={() => board.current!.undo()}>Undo</button>
            <button type="button" disabled={!count} onClick={() => board.current!.clear()}>Wipe clean</button>
            <button type="button" onClick={save}>Save picture</button>
          </div>
        </div>
      </div>
      {/* The board's blank side as it turns over, and what it shades. */}
      <svg ref={leaf} className="doodle__leaf" aria-hidden="true">
        <defs>
          <linearGradient id="leaf-curl" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#c2c1cd" />
            <stop offset="0.14" stopColor="#ececf2" />
            <stop offset="0.34" stopColor="#ffffff" />
            <stop offset="1" stopColor="#f1f1f5" />
          </linearGradient>
          <linearGradient id="leaf-shade" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#1d1630" stopOpacity="0.46" />
            <stop offset="1" stopColor="#1d1630" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path fill="url(#leaf-shade)" />
        {/* A soft shadow out of a few wide strokes: blurring something this big on every frame would stutter. */}
        {SHADOW.map((width) => <path key={width} className="doodle__leaf-shadow" style={{ strokeWidth: `calc(${width}px * var(--lift, 1))` }} />)}
        <path className="doodle__leaf-back" fill="url(#leaf-curl)" />
      </svg>
    </section>
  );
}
