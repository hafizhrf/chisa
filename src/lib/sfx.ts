import gsap from "gsap";
import { useSyncExternalStore } from "react";
import { beginSong, connectSong, playSong, setSongLevel, songPaused, stopSong } from "./bgm";
import { isReduced } from "./motion";

/**
 * The page's sounds: paper, chalk, pencil and cloth, cut from recordings by
 * `npm run sfx-assets`. Two kinds: `play` is a single sound, `rub` is one that
 * lasts as long as something moves and has to be called again while it does.
 * The song under them is in bgm.ts; one switch and one volume cover both.
 *
 * Browsers keep a page silent until the visitor clicks, taps or presses a key,
 * so everything asked for before that is dropped, not saved up.
 */
const SHOTS = {
  page: ["page-1", "page-2", "page-3", "page-4"],
  slide: ["slide-1", "slide-2", "slide-3"],
  tap: ["tap-1", "tap-2", "tap-3"],
  coverOpen: ["cover-open"],
  coverShut: ["cover-shut"],
  flick: ["flick"],
  curtain: ["curtain"],
  snap: ["snap"],
  wipe: ["wipe"],
} as const;
const LOOPS = { chalk: "chalk-loop", pencil: "pencil-loop", felt: "felt-loop", rustle: "rustle-loop" } as const;
export type Shot = keyof typeof SHOTS;
export type Rub = keyof typeof LOOPS;

export interface ShotOptions { gain?: number; rate?: number; delay?: number }

/** Each loop has this much of itself again before and after it (scripts/sfx-assets.mjs). */
const PAD = 0.15;
/** How loud these are with the volume at HALF: in the background, never the first thing noticed. */
const MASTER = 0.1;
/** Where the volume stands for a first visit. The song plays at just this part of its full level. */
const HALF = 0.5;
/** The same sound again within this many ms is one sound. */
const APART = 90;
/** A rub not renewed for this long has stopped. */
const HOLD = 90;

const KEY = "mv-portfolio:sound";
const readWanted = () => {
  try { return window.localStorage.getItem(KEY) !== "off"; } catch { return true; }
};
const LEVEL_KEY = "mv-portfolio:volume";
/** A stored volume, if it is one. */
export const parseLevel = (stored: string | null) => {
  const value = stored === null || stored.trim() === "" ? NaN : Number(stored);
  return value >= 0 && value <= 1 ? value : HALF;
};
const readLevel = () => {
  try { return parseLevel(window.localStorage.getItem(LEVEL_KEY)); } catch { return HALF; }
};

let wanted = typeof window !== "undefined" && readWanted();
let level = typeof window !== "undefined" ? readLevel() : HALF;
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let loading: Promise<unknown> | null = null;
const buffers = new Map<string, AudioBuffer>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

const shotLevel = () => (MASTER * level) / HALF;

const supported = () => typeof window !== "undefined" && "AudioContext" in window;
/** Sounds can be heard now. */
export const audible = () => wanted && ctx?.state === "running";
/** Sound is on, but the browser is waiting for a click before it lets any out. */
export const soundBlocked = () => supported() && wanted && !audible();

const fetchAll = () => (loading ??= Promise.all([...Object.values(SHOTS).flat(), ...Object.values(LOOPS)].map(async (name) => {
  try {
    const response = await fetch(`/sfx/${name}.mp3`);
    if (!response.ok) throw new Error(`${response.status}`);
    buffers.set(name, await ctx!.decodeAudioData(await response.arrayBuffer()));
  } catch (error) {
    // The page does without that one.
    console.info(`Sound "${name}" is missing:`, (error as Error).message);
  }
})));

/** Try to let sound out. Works only from a click, tap or key press, unless the browser already allows this site. */
const wake = () => {
  if (!wanted || !supported()) return;
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: "interactive" });
    out = ctx.createGain();
    out.gain.value = shotLevel();
    // No compressor to guard against clipping: this quiet nothing comes near it, and browsers make up for one by turning everything up.
    out.connect(ctx.destination);
    ctx.addEventListener("statechange", emit);
    connectSong(ctx);
    // The keys on a keyboard, headphones or a locked phone.
    navigator.mediaSession?.setActionHandler("play", () => setSound(true));
    navigator.mediaSession?.setActionHandler("pause", () => setSound(false));
  }
  void fetchAll();
  if (document.hidden) return;
  if (ctx.state !== "running") ctx.resume().catch(() => undefined);
  playSong(level);
};

/** Resolves once the sounds are in; at once if none are wanted. */
export const soundLoaded = (): Promise<unknown> => loading ?? Promise.resolve();

let started = false;
export const startSound = () => {
  if (started || !supported()) return;
  started = true;
  wake();
  const gesture = (event: Event) => {
    if (audible() && !songPaused()) return;
    // Keys that only move about the page don't count as a yes.
    if (event instanceof KeyboardEvent && ["Escape", "Tab", "Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
    // The switch decides for itself.
    if (event.target instanceof Element && event.target.closest("[data-sound-switch]")) return;
    wake();
  };
  // Stays on: a phone call or another app can silence the page again later.
  for (const type of ["click", "touchend", "keydown"]) window.addEventListener(type, gesture, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { stopSong(true); void ctx?.suspend().catch(() => undefined); }
    else if (ctx && wanted) wake();
  });
  gsap.ticker.add(tick);
};

export const setSound = (on: boolean) => {
  wanted = on;
  try { window.localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* Storage can be blocked; it still holds for this visit. */ }
  if (on) wake();
  else stopSong();
  if (out && ctx) out.gain.setTargetAtTime(on ? shotLevel() : 0, ctx.currentTime, 0.03);
  emit();
};

/** 0..1 for everything there is to hear. Turning it is also a way of switching the sound on. */
export const setVolume = (to: number) => {
  level = Math.min(1, Math.max(0, to));
  try { window.localStorage.setItem(LEVEL_KEY, level.toFixed(2)); } catch { /* As above. */ }
  setSongLevel(level);
  if (!audible()) setSound(true);
  else {
    if (out && ctx) out.gain.setTargetAtTime(shotLevel(), ctx.currentTime, 0.03);
    emit();
  }
};
export const getVolume = () => level;

/** The opening is starting (or was skipped), and the song with it. */
export const openSong = beginSong;

/** Calls back whenever that may have changed. */
export const onSoundChange = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Whether sound can be heard, for the switch. */
export const useSound = () => useSyncExternalStore(onSoundChange, audible, () => false);
export const useVolume = () => useSyncExternalStore(onSoundChange, getVolume, () => HALF);

/* ── Single sounds ─────────────────────────────────────────────────── */

const lastAt = new Map<string, number>();
const lastTake = new Map<Shot, number>();
/** Another recording than last time. */
export const nextTake = (count: number, last: number | undefined, random = Math.random()) => {
  if (count < 2) return 0;
  if (last === undefined) return Math.floor(random * count);
  return (last + 1 + Math.floor(random * (count - 1))) % count;
};

export const play = (shot: Shot, { gain = 1, rate = 1, delay = 0 }: ShotOptions = {}) => {
  if (!audible() || !ctx || !out) return;
  const due = performance.now() + delay * 1000;
  if (Math.abs(due - (lastAt.get(shot) ?? -Infinity)) < APART) return;
  const take = nextTake(SHOTS[shot].length, lastTake.get(shot));
  const buffer = buffers.get(SHOTS[shot][take]);
  if (!buffer) return;
  lastAt.set(shot, due);
  lastTake.set(shot, take);
  const source = ctx.createBufferSource(), volume = ctx.createGain();
  source.buffer = buffer;
  // No hand does a thing twice in quite the same way.
  source.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
  volume.gain.value = gain * (0.88 + Math.random() * 0.12);
  source.connect(volume).connect(out);
  source.start(ctx.currentTime + delay);
};

/** How fast the page is scrolling, in screens per second. */
let speed = 0;
let lastY = 0;
/** Faster than this the reader is passing through (the menu, End), and what flies by keeps quiet. */
const RUSH = 9;
/** A sound for something the scroll set off. */
export const playScrolled = (shot: Shot, options?: ShotOptions) => {
  if (speed < RUSH && !isReduced()) play(shot, options);
};

/* ── Sounds that last as long as a movement ────────────────────────── */

interface Voice { source: AudioBufferSourceNode; tone: BiquadFilterNode; volume: GainNode }
/** `heard` and `bright` are what the voice was last set to. */
interface Rubbing { level: number; tone: number; until: number; quiet: number; heard: number; bright: number; voice?: Voice }
const rubs = new Map<Rub, Rubbing>();

/** Filter and pitch at a level of 0..1: a faster hand sounds brighter and a little higher. */
export const toneOf = (level: number) => {
  const l = Math.min(1, Math.max(0, level));
  return { cutoff: 1800 * 6 ** l, rate: 0.9 + 0.2 * l };
};

/** Something is being rubbed, at `level` 0..1 (how hard and fast). `gain` sets its place among the other sounds. */
export const rub = (name: Rub, level: number, gain = 1) => {
  if (!audible() || !(level > 0)) return;
  const now = performance.now(), is = rubs.get(name) ?? { level: 0, tone: 0, until: 0, quiet: 0, heard: 0, bright: -1 };
  // Several things can use one sound in the same moment: the loudest counts.
  is.level = now < is.until - HOLD + 8 ? Math.max(is.level, level * gain) : level * gain;
  is.tone = level;
  is.until = now + HOLD;
  rubs.set(name, is);
  if (!is.voice) is.voice = startVoice(name);
};

const startVoice = (name: Rub): Voice | undefined => {
  const buffer = buffers.get(LOOPS[name]);
  if (!buffer || !ctx || !out) return undefined;
  const source = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), volume = ctx.createGain();
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = PAD;
  source.loopEnd = buffer.duration - PAD;
  tone.type = "lowpass";
  tone.Q.value = 0.4;
  volume.gain.value = 0;
  source.connect(tone).connect(volume).connect(out);
  // Never from the same place twice.
  source.start(0, PAD + Math.random() * (buffer.duration - PAD * 2));
  return { source, tone, volume };
};

const tick = (_: number, delta: number) => {
  const y = window.scrollY, now = performance.now();
  const instant = (Math.abs(y - lastY) / window.innerHeight) * (1000 / Math.max(delta, 1));
  lastY = y;
  speed = Math.max(instant, speed * 0.9);
  rubs.forEach((is, name) => {
    const { voice } = is;
    if (!voice || !ctx) return;
    const on = now < is.until, level = on ? is.level : 0;
    // Once a frame at most, and only for a change that can be heard: a pointer reports far more often, and each one costs the audio thread.
    if (Math.abs(level - is.heard) > 0.04 || (!level && is.heard)) {
      is.heard = level;
      voice.volume.gain.setTargetAtTime(level, ctx.currentTime, on ? 0.025 : 0.045);
    }
    if (on && Math.abs(is.tone - is.bright) > 0.08) {
      is.bright = is.tone;
      const { cutoff, rate } = toneOf(is.tone);
      voice.tone.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.04);
      voice.source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.05);
    }
    if (on) is.quiet = 0;
    else if ((is.quiet += delta) > 500) {
      voice.source.stop();
      voice.volume.disconnect();
      rubs.delete(name);
    }
  });
};

/** Calls back when `value` passes one of the marks, either way. A jump over several counts once. */
export const crossing = (marks: number[], onCross: (mark: number, forward: boolean) => void) => {
  let last: number | undefined;
  return (value: number) => {
    const was = last;
    last = value;
    if (was === undefined || was === value) return;
    const [low, high] = was < value ? [was, value] : [value, was];
    const passed = marks.filter((mark) => mark > low && mark <= high);
    if (passed.length) onCross(was < value ? passed[passed.length - 1] : passed[0], value > was);
  };
};
