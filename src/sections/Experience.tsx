import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useCallback, useEffect, useRef, useState } from "react";
import { DrawnImage } from "../components/DrawnImage";
import { ExperienceBook, type BookState } from "../components/ExperienceBook";
import { content } from "../content";
import { webglAvailable } from "../gl/Stage";
import { isReduced, onMotionChange } from "../lib/motion";
import { art, useTheme } from "../lib/theme";

const month = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });

function Period({ date }: { date: string | null }) {
  if (!date) return <>Present</>;
  return <time dateTime={date}>{month.format(new Date(`${date}-01T00:00:00Z`))} <b>{date.slice(0, 4)}</b></time>;
}

const COUNT = content.experiences.length;
/** A click on the book leaves focus where it was, or the next key press would draw the focus ring over the page. */
const keepFocus = (event: React.MouseEvent) => event.preventDefault();
/** The pinned scroll: shut, then an equal stretch per role, then into the page. */
const OPENS = 0.05, ENDS = 0.93;
const PER_ROLE = (ENDS - OPENS) / COUNT;
const spreadAt = (progress: number) => (progress < OPENS ? -1 : Math.min(COUNT - 1, Math.floor((progress - OPENS) / PER_ROLE)));

/**
 * The roles as a book held in the school corridor: it comes up shut, opens as
 * the scroll begins, and turns a page per role. Without WebGL, with motion
 * reduced or on a short screen it is a plain list under the picture.
 */
export function ExperienceSection() {
  const root = useRef<HTMLElement>(null);
  const theme = useTheme();
  const [reduced, setReduced] = useState(isReduced);
  const [animated, setAnimated] = useState(false);
  const [flat, setFlat] = useState(false);
  const [spread, setSpread] = useState(-1);
  const book = useRef<BookState>({ spread: -1, lift: 0, enter: 0, push: 0 });
  const trigger = useRef<ScrollTrigger | null>(null);
  useEffect(() => onMotionChange(setReduced), []);
  const onFail = useCallback(() => setFlat(true), []);

  useEffect(() => {
    if (reduced || flat) return;
    if (!webglAvailable()) { setFlat(true); return; }
    const media = gsap.matchMedia();
    media.add("(min-height: 600px)", () => {
      const el = root.current!;
      el.classList.add("experience--animated");
      setAnimated(true);
      const state = book.current;
      const camera = el.querySelector(".experience__camera");
      const bloom = el.querySelector(".experience__bloom");
      const wipe = el.querySelector(".experience__wipe");
      const flare = el.querySelector(".experience__flare");
      const arrival = el.querySelector(".experience__arrival");
      const stage = el.querySelector(".experience__stage");
      gsap.set(stage, { autoAlpha: 0 });
      gsap.set(wipe, { opacity: 1 });
      gsap.set(flare, { opacity: 0 });
      // The book comes up into the shot, and the lens lets go of the corridor to hold it.
      const raise = (up: boolean) => {
        state.enter = up ? 1 : 0;
        el.classList.toggle("experience--focused", up);
      };
      const follow = (progress: number) => {
        const at = spreadAt(progress);
        state.spread = at;
        // The edge of the next page comes up as its turn gets close.
        const within = (progress - OPENS) / PER_ROLE - at;
        state.lift = at >= 0 && at < COUNT - 1 ? Math.max(0, (within - 0.62) / 0.38) : 0;
        state.push = Math.max(0, (progress - ENDS) / (1 - ENDS));
        setSpread(at);
        // White at the far end, and clear before it, however the reader got here: a jump past the section leaves the entrance unplayed.
        const out = Math.min(1, (progress - 0.955) / 0.045);
        if (out > 0) gsap.set(wipe, { opacity: out });
        else if (progress > 0 && !entrance.isActive()) gsap.set(wipe, { opacity: 0 });
      };
      const timeline = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: { trigger: el, start: "top top", end: "bottom bottom", scrub: true, onUpdate: (self) => follow(self.progress) },
      });
      trigger.current = timeline.scrollTrigger!;
      timeline
        .fromTo(camera, { scale: 1, xPercent: -1.2 }, { scale: 1.14, xPercent: 1.2, duration: 1 }, 0)
        .fromTo(bloom, { opacity: 0 }, { opacity: 0.55, duration: 0.5, ease: "sine.inOut" }, 0.08)
        .to(bloom, { opacity: 0.15, duration: 0.07 }, ENDS);
      // Same warm optical catch as the Homepage → Profile character flare.
      const entrance = gsap.timeline({ paused: true })
        .fromTo(arrival, { scale: 1.16, xPercent: 3, rotation: 1.2 },
          { scale: 1, xPercent: 0, rotation: 0, duration: 1.25, ease: "power3.out", immediateRender: false }, 0)
        .fromTo(arrival, { filter: "blur(8px) brightness(1.14) saturate(0.9)" },
          { filter: "blur(0px) brightness(1) saturate(1)", duration: 1.4, ease: "sine.inOut", immediateRender: false }, 0.08)
        .fromTo(wipe, { opacity: 1 }, { opacity: 0, duration: 0.6, ease: "sine.inOut", immediateRender: false }, 0)
        .fromTo(flare, { opacity: 0.85, xPercent: 8 },
          { opacity: 0.85, xPercent: 0, duration: 0.16, ease: "power2.out", immediateRender: false }, 0)
        .to(flare, { opacity: 0.38, duration: 0.24, ease: "sine.inOut" }, 0.18)
        .to(flare, { opacity: 0, duration: 0.58, ease: "power2.out" }, 0.42)
        .to(flare, { xPercent: -18, duration: 0.98, ease: "sine.inOut" }, 0.02)
        .call(() => raise(true), undefined, 0.3);
      const settle = () => gsap.set(arrival, { scale: 1, xPercent: 0, rotation: 0, filter: "blur(0px)" });
      ScrollTrigger.create({
        trigger: el, start: "top top", end: "bottom top",
        onEnter: () => { gsap.set(stage, { autoAlpha: 1 }); entrance.restart(); },
        onEnterBack: () => { raise(true); gsap.set(stage, { autoAlpha: 1 }); settle(); },
        onLeave: () => { entrance.pause(); gsap.set(flare, { opacity: 0 }); settle(); raise(true); },
        onLeaveBack: () => { entrance.pause(); raise(false); gsap.set(stage, { autoAlpha: 0 }); gsap.set(flare, { opacity: 0 }); gsap.set(wipe, { opacity: 1 }); },
      });
      ScrollTrigger.refresh();
      follow(timeline.scrollTrigger!.progress);
      return () => {
        el.classList.remove("experience--animated", "experience--focused");
        trigger.current = null;
        setAnimated(false);
        setSpread(-1);
      };
    });
    return () => { media.revert(); ScrollTrigger.refresh(); };
  }, [reduced, flat]);

  /** Scroll to where a spread lies open. */
  const turnTo = (to: number) => {
    const { current } = trigger;
    if (!current) return;
    const progress = to < 0 ? 0 : OPENS + (to + 0.3) * PER_ROLE;
    window.scrollTo({ top: current.start + (current.end - current.start) * progress, behavior: "instant" });
  };

  return (
    <section id="experience" ref={root} className="experience" aria-labelledby="experience-title">
      <div className="experience__stage">
        <div className="experience__visual" aria-hidden="true">
          <div className="experience__arrival">
            <div className="experience__camera">
              {["hallway", "hallway-bloom"].map((name, i) => (
                <DrawnImage key={name} className={i ? "experience__bloom" : "experience__base"} cover=".experience__wipe"
                  src={art(`/experience/${name}-1600.webp`, theme)}
                  srcSet={[800, 1600, 2738].map(w => `${art(`/experience/${name}-${w}.webp`, theme)} ${w}w`).join(", ")}
                  sizes="100vw" width="2738" height="1536" alt="" loading="lazy" />
              ))}
              <div className="experience__flare" />
            </div>
          </div>
        </div>
        {animated ? <ExperienceBook state={book} onFail={onFail} /> : null}
        {animated ? (
          <>
            <button type="button" className="experience__turn experience__turn--back" onMouseDown={keepFocus} aria-label="Previous role" disabled={spread < 0} onClick={() => turnTo(spread - 1)} />
            <button type="button" className="experience__turn experience__turn--on" onMouseDown={keepFocus} aria-label="Next role" disabled={spread >= COUNT - 1} onClick={() => turnTo(spread + 1)} />
          </>
        ) : null}
        <div className="experience__paper">
          <h2 id="experience-title">
            Experience
            <span className="experience__jp" lang="ja">経験</span>
          </h2>
          <div className="experience__entries">
            {content.experiences.map((entry) => (
              <article key={entry.id} data-experience={entry.id} className="experience__entry">
                <p className="experience__period"><Period date={entry.start_date} /> – <Period date={entry.end_date} /></p>
                <h3>{entry.org}</h3>
                <p className="experience__role">{entry.role}</p>
                <p className="experience__description">{entry.description}</p>
              </article>
            ))}
          </div>
        </div>
        <div className="experience__wipe" aria-hidden="true" />
      </div>
    </section>
  );
}
