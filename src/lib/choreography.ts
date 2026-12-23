import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SECTIONS } from "../content";
import { view } from "../gl/Stage";
import { playScrolled } from "./sfx";

/** Scroll camera: opening, backlit Profile, bottom reading strip,
 * blurred close-up / eyes-open take, warm flare into Experience, Contact.
 */
export const setupChoreography = ({ setActive, reduced }: { setActive: (index: number) => void; reduced: boolean }) => {
  const ctx = gsap.context(() => {
    const push = () => reduced ? 1 : window.innerWidth < 700 ? 1.45 : 2.1;
    // Contact normally opens from white bars; under the board turning over like a page it is already there, and gets the length of the turn.
    const underBoard = () => !!document.querySelector(".doodle--animated");
    const bars = ".fluid--profile";
    gsap.set(".about__reading", { autoAlpha: 0, yPercent: 0 });
    gsap.set(".about__departure-flare", { opacity: 0 });
    gsap.set(".about__cut-white", { opacity: 0 });

    // Move the ink and white outline together for each letter as the title scatters.
    const byChar = new Map<string, SVGGElement[]>();
    gsap.utils.toArray<SVGGElement>(".hero h1 .st-char").forEach((group) => {
      const char = group.dataset.char!;
      byChar.set(char, [...(byChar.get(char) ?? []), group]);
    });
    const letters = [...byChar.values()];
    const order = letters.map((_, i) => i).sort((a, b) => ((a * 7919) % 13) - ((b * 7919) % 13));
    // Lenis already eases the scroll. Keep this camera on the same scroll
    // position as the title and the next shot, so the handoff cannot jump.
    const room = gsap.timeline({
      defaults: { ease: "none" },
      scrollTrigger: { trigger: "#opening", start: "top top", end: "bottom bottom", scrub: true },
    })
      .fromTo(view, { zoom: 1, lift: 0 }, { zoom: reduced ? 1 : 1.22, lift: reduced ? 0 : 1, duration: 1, ease: "power1.in", immediateRender: false }, 0)
      .fromTo(view, { particles: 1, petalBlur: 0 }, { particles: 1, petalBlur: reduced ? 0 : 3, duration: 1, ease: "power1.in", immediateRender: false }, 0)
      .fromTo(".stage canvas", { filter: "blur(0px)" }, { filter: reduced ? "blur(0px)" : "blur(1.5px)", duration: 1, ease: "power1.in", immediateRender: false }, 0)
      // The lens fringe clears before the profile pin so the same DOM
      // character stays visually aligned as the room moves behind her.
      .fromTo(view, { ca: 0.18, charLight: 1 }, { ca: 0, charLight: 0, duration: 0.8, immediateRender: false }, 0);
    const opening = gsap.timeline({
      defaults: { ease: "none" },
      scrollTrigger: { trigger: "#opening", start: "top top", end: "bottom bottom", scrub: true },
    })
      .to(".hero__sub .stroke-text", { xPercent: -30, opacity: 0, duration: 0.45, ease: "power2.in" }, 0.2)
      .to(".hero__role", { y: 40, opacity: 0, duration: 0.3 }, 0.1)
      .to(".hero__scroll", { opacity: 0, duration: 0.1 }, 0);
    if (reduced) {
      opening.to(".hero h1", { opacity: 0, duration: 0.38 }, 0.15);
    } else {
      letters.forEach((pair, i) => {
        opening.to(pair, {
          y: -(120 + ((i * 53) % 90)),
          x: ((i * 37) % 60) - 30,
          rotate: ((i * 29) % 40) - 20,
          opacity: 0,
          duration: 0.5,
          ease: "power2.in",
        }, 0.1 + order.indexOf(i) * 0.045);
      });
    }

    const profile = gsap.timeline({
      defaults: { ease: "none" },
      scrollTrigger: {
        trigger: "#profile",
        // Only once the shot is pinned: before that the section is still
        // scrolling up, and anything drawn in it would slide over the room.
        start: "top top",
        end: "bottom bottom",
        scrub: true,
        invalidateOnRefresh: true,
      },
    });
    profile
      // The character stays on the same DOM image used in the opening; only
      // its stacking order changes so the bars can close behind her.
      .fromTo(view, { props: 1 }, { props: 0, duration: 0.06, immediateRender: false }, 0)
      // Dolly in on her; the curtains rush past and go.
      .fromTo(view, { zoom: reduced ? 1 : 1.22, focusX: 0, focusY: 0 }, { zoom: push, focusX: 0, focusY: reduced ? 0 : -30, duration: 0.35, ease: "power1.inOut", immediateRender: false }, 0)
      .fromTo(view, { petalBlur: reduced ? 0 : 3 }, { petalBlur: reduced ? 0 : 7, duration: 0.35, ease: "power1.inOut", immediateRender: false }, 0)
      .fromTo(view, { particles: 1 }, { particles: 0, duration: 0.11, ease: "power1.out", immediateRender: false }, 0.52)
      // Only the canvas room defocuses; the shared DOM character stays sharp.
      .fromTo(".stage canvas", { filter: reduced ? "blur(0px)" : "blur(1.5px)" },
        { filter: reduced ? "blur(0px)" : "blur(8px)", duration: 0.35, ease: "power1.inOut", immediateRender: false }, 0)
      // Clear the lens under the white bloom so the desk and later scenes stay sharp.
      .fromTo(".stage canvas", { filter: reduced ? "blur(0px)" : "blur(8px)" },
        { filter: "blur(0px)", duration: 0.08, immediateRender: false }, 0.55)
      .to(view, { curtains: 0, duration: 0.1 }, 0.26)
      // The frame squeezes behind her: cinemascope, then a band.
      .fromTo(bars, { "--bar": 0 }, { "--bar": 0.12, duration: 0.2, ease: "power2.inOut" }, 0.06)
      .to(bars, { "--bar": 0.3, duration: 0.12, ease: "power2.inOut" }, 0.28)
      // Backlit beat: the illustrated character darkens gradually on white.
      .to(view, { flat: 1, duration: 0.08, ease: "power1.inOut" }, 0.31)
      .fromTo(".about__vignette", { opacity: 0 }, { opacity: 1, duration: 0.08, ease: "sine.inOut", immediateRender: false }, 0.31)
      .to(".about__vignette", { opacity: 0, duration: 0.08, ease: "sine.inOut" }, 0.55)
      .to(view, { shadow: 1, duration: 0.1, ease: "power1.inOut" }, 0.33)
      .to(view, { zoom: () => reduced ? 1 : push() * 1.12, duration: 0.13, ease: "power2.out" }, 0.35)
      // Low-contrast window geometry travels behind the shared character, then leaves.
      .fromTo(".about__window-shadow", { autoAlpha: 0, x: reduced ? 0 : -40, y: reduced ? 0 : 16 },
        { autoAlpha: reduced ? 0 : 0.12, x: reduced ? 0 : 16, y: reduced ? 0 : -8, duration: 0.38, ease: "none", immediateRender: false }, 0.06)
      .fromTo(".about__window-shadow", { autoAlpha: reduced ? 0 : 0.12 }, { autoAlpha: 0, duration: 0.06, immediateRender: false }, 0.55)
      // Warm light is masked to the PNG; the surrounding white remains clean.
      .to(view, { flare: reduced ? 0 : 0.92, duration: 0.15, ease: "sine.inOut" }, 0.35)
      .to(view, { flare: reduced ? 0 : 0.62, duration: 0.11, ease: "sine.inOut" }, 0.5)
      .to(view, { flare: 0, duration: 0.08 }, 0.61)
      // The ring and streak stay behind the character as faint light accents.
      .fromTo(".ofx-ring:not(.ofx-ring--thin)", { autoAlpha: 0, scale: 0.82 }, { autoAlpha: reduced ? 0 : 0.25, scale: 1, duration: 0.1, immediateRender: false }, 0.38)
      .to(".ofx-ring:not(.ofx-ring--thin)", { autoAlpha: 0, scale: 1.2, duration: 0.18 }, 0.45)
      .fromTo(".ofx-ring--thin", { autoAlpha: 0, scale: 0.88 }, { autoAlpha: reduced ? 0 : 0.16, scale: 1, duration: 0.09, immediateRender: false }, 0.4)
      .to(".ofx-ring--thin", { autoAlpha: 0, scale: 1.13, duration: 0.16 }, 0.49)
      .fromTo(".ofx-streak", { autoAlpha: 0, scaleX: 0.35, xPercent: -8 }, { autoAlpha: reduced ? 0 : 0.2, scaleX: 1, xPercent: 0, duration: 0.11, immediateRender: false }, 0.42)
      .to(".ofx-streak", { autoAlpha: 0, scaleX: 1.4, xPercent: 6, duration: 0.14 }, 0.53)
      .fromTo(".about__cut-white", { opacity: 0 }, { opacity: 1, duration: 0.08, immediateRender: false }, 0.55)
      .to(view, { character: 0, duration: 0.08, ease: "sine.inOut" }, 0.55)
      .to(".about__cut-white", { opacity: 0, duration: 0.06, ease: "sine.inOut" }, 0.63)
      // Cut under the white bloom: the desk arrives framed in the band.
      .set(view, { scene: 0, character: 0 }, 0.63)
      .set(view, { desk: 1, deskSleep: 1 }, 0.63)
      .set(view, { flat: 0 }, 0.63)
      // Leave a clear image above the bottom reading strip.
      .set(view, { deskFocusX: () => window.innerWidth <= 720 ? 0.5 : 0.45, deskFocusY: 0.3, deskAtX: () => window.innerWidth <= 720 ? 0.6 : 0.65, deskAtY: 0.5, deskReading: 1, deskRotate: 0, deskShiftX: 0 }, 0.63)
      .fromTo(view, { deskZoom: 1.05 }, { deskZoom: 1.1, duration: 0.13, immediateRender: false }, 0.64)
      // Place the reading strip under full white, ready when the Profile cut clears.
      .set(bars, { "--bar": 0 }, 0.63)
      .set(".about__reading", { autoAlpha: 1, yPercent: 0 }, 0.63)
      // Push the white strip down as the illustration fills the frame.
      .to(".about__reading", { yPercent: reduced ? 0 : 105, autoAlpha: reduced ? 0 : 1, duration: 0.12, ease: "power2.inOut" }, 0.78)
      .to(view, { deskReading: 0, duration: 0.12, ease: "power2.inOut" }, 0.78)
      .to(view, { deskZoom: reduced ? 1.1 : 1.42, deskAtX: () => window.innerWidth <= 720 ? 0.58 : 0.62, deskAtY: 0.46, duration: 0.15, ease: "power2.inOut" }, 0.78)
      .to(".stage canvas", { filter: reduced ? "blur(0px)" : "blur(5px)", duration: 0.045, ease: "sine.in" }, 0.79)
      .to(".stage canvas", { filter: "blur(0px)", duration: 0.07, ease: "sine.out" }, 0.835)
      .to(view, { deskRotate: reduced ? 0 : -0.035, duration: 0.1, ease: "sine.inOut" }, 0.84)
      .fromTo(view, { deskSleep: 1 }, { deskSleep: 0, duration: 0.045, immediateRender: false }, 0.865)
      // Carry the close-up left under a moving orange/green optical catch.
      .to(view, { deskShiftX: reduced ? 0 : -0.045, duration: 0.07, ease: "power2.in" }, 0.93)
      .fromTo(".about__departure-flare", { opacity: 0, xPercent: -10 }, { opacity: reduced ? 0 : 0.85, xPercent: 8, duration: 0.07, ease: "sine.inOut", immediateRender: false }, 0.93)
      // Let the warm flare overexpose to the same white that reveals Experience.
      .to(".about__cut-white", { opacity: 1, duration: 0.055, ease: "sine.inOut" }, 0.945)
      .to({}, { duration: 0.01 }, 0.99);

    // Retire the fixed desk plate at the handoff; restore it when scrolling back.
    ScrollTrigger.create({
      trigger: "#experience", start: "top top", end: "bottom top",
      onEnter: () => { view.desk = 0; },
      onEnterBack: () => { view.desk = 0; },
      onLeaveBack: () => { view.desk = 1; },
      // A refresh (a new theme, a resized window) plays the profile through again wherever
      // the reader is: past it that leaves its desk up, before it its first camera position.
      onRefresh: (self) => {
        if (self.scroll() >= self.start) view.desk = 0;
        else if (!profile.progress()) room.render(room.time(), true, true);
      },
    });

    // Contact restores the classroom behind the later pages.
    gsap.timeline({
      defaults: { ease: "none" },
      scrollTrigger: { trigger: "#contact", start: "top bottom", end: "bottom bottom", scrub: reduced ? true : 0.6 },
    })
      .fromTo(view, { contactShot: 0, contactPush: 1, particles: 0, scene: 0, character: 0, curtains: 0, props: 0, charLight: 0 }, { contactShot: 1, contactPush: reduced ? 1 : 1.32, particles: 0, scene: 1, character: 1, curtains: 1, props: 1, charLight: 1, duration: 0.01, immediateRender: false }, 0)
      .fromTo(view, { zoom: reduced ? 1 : 1.45, focusX: 10, focusY: -30, lift: reduced ? 0 : 1, dusk: 0, ca: 0.18 },
        { zoom: 1, focusX: 0, focusY: 0, lift: 0, dusk: 1, ca: 0.5, duration: 1, ease: "power2.out", immediateRender: false }, 0);

    // Raise the shared DOM character above the white bars only while the
    // profile shot is pinned and before the desk cut.
    const pinned = profile.scrollTrigger!;
    const syncPopout = () => {
      const p = profile.progress();
      view.popout = pinned.isActive && p > 0 && p < 0.63 ? 1 : 0;
    };
    gsap.ticker.add(syncPopout);

    // Original optical flow: brief real-time flare as the bars open, then bloom settles.
    let leaked = false;
    const contactFlash = gsap.timeline({ paused: true })
      .fromTo(".contact__edge", { autoAlpha: 0, xPercent: -18 }, { autoAlpha: 0.55, xPercent: 0, duration: 0.17, ease: "power2.out" }, 0)
      .to(".contact__edge", { autoAlpha: 0, duration: 0.12, ease: "power1.in" })
      .fromTo(".contact__streak", { autoAlpha: 0, scaleX: 0.3, xPercent: -8 }, { autoAlpha: 0.8, scaleX: 1.05, xPercent: 0, duration: 0.32, ease: "power2.out" }, 0)
      .to(".contact__streak", { autoAlpha: 0, scaleX: 1.4, xPercent: 6, duration: 0.6, ease: "power1.in" }, 0.32);
    gsap.timeline({
      scrollTrigger: {
        trigger: "#contact", start: "top top", end: () => underBoard() ? "top -90%" : "top -40%", scrub: reduced ? true : 0.5,
        onUpdate: self => {
          if (!reduced && !leaked && self.direction > 0 && self.progress > 0.35) {
            leaked = true;
            contactFlash.restart();
            if (!underBoard()) playScrolled("curtain", { gain: 0.8 });
          }
        },
        onLeaveBack: () => {
          leaked = false;
          contactFlash.pause(0);
          gsap.set([".contact__edge", ".contact__streak"], { autoAlpha: 0 });
        },
      },
    })
      .fromTo(".fluid--contact", { "--bar": 0.5 }, { "--bar": 0, ease: "power2.inOut", immediateRender: false }, 0)
      .fromTo(view, { particles: 0 }, { particles: 1, duration: 0.25, ease: "power1.out", immediateRender: false }, 0.15)
      .fromTo(view, { contactPush: reduced ? 1 : 1.32 }, { contactPush: 1, duration: 0.2, ease: "power3.out", immediateRender: false }, 0)
      .fromTo(view, { contactBlur: 0 }, { contactBlur: reduced ? 0 : 6, duration: 0.14, ease: "power1.inOut", immediateRender: false }, 0.03)
      .to(view, { contactBlur: 0, duration: 0.08, ease: "power1.out" }, 0.17)
      .fromTo(".contact__bloom", { opacity: 0 }, { opacity: reduced ? 0 : 0.8, duration: 0.45, ease: "power2.in", immediateRender: false }, 0.2)
      .to(".contact__bloom", { opacity: reduced ? 0 : 0.3, duration: 0.35, ease: "power2.out" }, 0.65)
      .fromTo(".contact__shade", { opacity: 0 }, { opacity: 0.13, duration: 0.35, ease: "power2.out", immediateRender: false }, 0.65);

    // As the form sheet rises over the dusk shot, the title panels step back out of its way.
    gsap.timeline({ scrollTrigger: { trigger: ".contact__sheet", start: "top bottom", end: "top 45%", scrub: true } })
      .to(".contact-title", { autoAlpha: 0, y: -50, ease: "power1.in" }, 0)
      .to(".contact__bloom", { opacity: 0, ease: "power1.in" }, 0);

    // The front copies are for the opening only: in the dusk shot the canvas
    // draws every prop itself, under the bloom and the bars. The switch happens
    // while the room is still hidden, so it never shows.
    ScrollTrigger.create({
      trigger: "#contact",
      start: "top bottom",
      onEnter: () => { view.front = 0; },
      onLeaveBack: () => { view.front = 1; },
    });

    // Sections overlap where one hands over to the next: the later one counts.
    const places: ScrollTrigger[] = [];
    const locate = () => {
      const at = places.findLastIndex((place) => place.isActive);
      if (at >= 0) setActive(at);
    };
    SECTIONS.forEach((section) => {
      places.push(ScrollTrigger.create({
        trigger: `#${section.id}`,
        start: () => section.id === "contact" && underBoard() ? "top -50%" : "top 55%",
        end: "bottom 55%",
        onToggle: locate,
      }));
    });
    return () => {
      gsap.ticker.remove(syncPopout);
    };
  });
  return () => ctx.revert();
};
