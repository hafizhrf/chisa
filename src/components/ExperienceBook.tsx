import gsap from "gsap";
import { useEffect, useRef, type RefObject } from "react";
import { content } from "../content";
import { Book, type BookPose } from "../gl/Book";
import { drawBook } from "../lib/bookPages";
import { pointer } from "../lib/pointer";
import { play } from "../lib/sfx";
import { useTheme } from "../lib/theme";

export type BookState = Pick<BookPose, "spread" | "lift" | "enter" | "push">;

interface Props {
  /** Set by the section's scroll timeline, read here every frame. */
  state: RefObject<BookState>;
  onFail: () => void;
}

/** The roles as a book in the corridor. The same words are in the page as ordinary text; this is only the picture. */
export function ExperienceBook({ state, onFail }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const book = useRef<Book | null>(null);
  const failed = useRef(onFail);
  failed.current = onFail;

  // One book for as long as the section is up; a change of theme only prints it again.
  useEffect(() => {
    const canvas = document.createElement("canvas");
    try {
      book.current = new Book(canvas, content.experiences.length);
    } catch (error) {
      console.info("No 3D book, showing the plain list:", (error as Error).message);
      failed.current();
      return;
    }
    book.current.onTurn = (what) => {
      if (what === "leaf") play("page");
      else if (what === "open") play("coverOpen");
      else play("coverShut", { gain: 0.9 });
    };
    const lost = () => failed.current();
    canvas.addEventListener("webglcontextlost", lost);
    host.current!.appendChild(canvas);
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      book.current?.dispose();
      book.current = null;
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    const el = host.current!, entries = content.experiences;
    const it = book.current;
    if (!it) return;
    let single = false, printed = false, disposed = false, w = 0, h = 0;
    const print = () => {
      if (disposed) return;
      w = window.innerWidth;
      h = window.innerHeight;
      single = w / h < 0.95;
      const width = single ? 0.64 : 0.74;
      it.resize(w, h);
      const tall = Book.pageHeight(w, h, width, single) * Math.min(window.devicePixelRatio, 2);
      it.setArt(drawBook(entries, theme, Math.round(Math.min(1500, Math.max(700, tall * 1.1))), width, single, { en: "Experience", jp: "経験" }), theme === "sketch", width);
      printed = true;
    };
    // Canvas text falls back silently if its font isn't in yet.
    const text = entries.map((entry) => entry.role + entry.org + entry.description).join("") + "Experience経験";
    const fonts = Promise.all(['600 1em "Klee One"', '400 1em "Zen Antique Soft"'].map((face) => document.fonts.load(face, text).catch(() => undefined)));
    const patience = setTimeout(print, 2500);
    void fonts.then(() => { clearTimeout(patience); print(); });
    let printing: ReturnType<typeof setTimeout>;
    const resize = () => {
      // A phone's address bar only nudges the height.
      if (window.innerWidth === w && Math.abs(window.innerHeight - h) < h * 0.2) return;
      clearTimeout(printing);
      printing = setTimeout(print, 160);
    };
    window.addEventListener("resize", resize);

    const tick = (_: number, delta: number) => {
      if (!printed) return;
      const box = el.getBoundingClientRect();
      if (box.bottom <= 0 || box.top >= h || el.checkVisibility?.({ checkVisibilityCSS: true }) === false) {
        if (state.current.enter === 0) it.reset();
        return;
      }
      it.draw(Math.min(0.05, delta / 1000), { ...state.current, lookX: pointer.x, lookY: pointer.y, single }, w, h);
    };
    gsap.ticker.add(tick);
    return () => {
      disposed = true;
      clearTimeout(patience);
      clearTimeout(printing);
      gsap.ticker.remove(tick);
      window.removeEventListener("resize", resize);
    };
  }, [theme, state]);

  return <div ref={host} className="experience__book" aria-hidden="true" />;
}
