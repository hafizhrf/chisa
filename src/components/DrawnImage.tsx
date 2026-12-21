import { useLayoutEffect, useRef, type ImgHTMLAttributes } from "react";
import { addSheet, type SheetOptions } from "../lib/drawing";

interface Props extends ImgHTMLAttributes<HTMLImageElement>, SheetOptions {
  /** How much of it to draw for now (0..1); raising it later carries on from there. */
  upTo?: number;
}

/**
 * An illustration that is drawn in by hand instead of appearing. The canvas
 * beside the image shares its class and inline style, and stands in for it while
 * the pencil is at work (see lib/drawing.ts), so CSS that places the image has
 * to place the canvas as well.
 */
export function DrawnImage({ paper, seconds, delay, cover, upTo = 1, ...img }: Props) {
  const image = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useRef<ReturnType<typeof addSheet> | null>(null);
  useLayoutEffect(() => {
    const options = Object.fromEntries(Object.entries({ paper, seconds, delay, cover }).filter(([, value]) => value !== undefined));
    sheet.current = addSheet(image.current!, canvas.current!, options);
    return () => sheet.current?.remove();
  }, [paper, seconds, delay, cover]);
  useLayoutEffect(() => { sheet.current?.upTo(upTo); }, [upTo, paper, seconds, delay, cover]);
  return (
    <>
      <img ref={image} {...img} />
      <canvas ref={canvas} className={img.className} data-idle="" aria-hidden="true" />
    </>
  );
}
