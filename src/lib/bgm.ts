/**
 * The song under the page. It streams through an <audio> element rather than
 * being decoded whole (some 50 MB in memory), and runs into the same
 * AudioContext as the other sounds, which is the only way iOS lets a page set
 * how loud it is.
 *
 * src/lib/sfx.ts decides when it may be heard; the opening says when it begins.
 */
const SRC = "/bgm/lost.mp3";

let element: HTMLAudioElement | null = null;
let volume: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let bins = new Uint8Array(0);
let begun = false;
let on = false;
let loud = 0;
let stopping: ReturnType<typeof setTimeout> | undefined;

const setGain = (value: number, slow: number) => {
  if (!volume) return;
  volume.gain.setTargetAtTime(value, volume.context.currentTime, slow);
};

export const connectSong = (ctx: AudioContext) => {
  if (element) return;
  element = new Audio();
  element.loop = true;
  // The rest comes once it may play: whoever leaves it off should not have to fetch it.
  element.preload = "metadata";
  element.src = SRC;
  volume = ctx.createGain();
  volume.gain.value = 0;
  analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.72;
  bins = new Uint8Array(analyser.frequencyBinCount);
  // Listened to before the volume, so that the switch moves as much with a quiet song.
  ctx.createMediaElementSource(element).connect(analyser).connect(volume).connect(ctx.destination);
};

/**
 * Has to be called from a click or tap the first time: a phone lets an element
 * play by itself later only if it once did so then. Before the opening it runs
 * unheard.
 */
export const playSong = (level: number) => {
  clearTimeout(stopping);
  on = true;
  loud = level;
  if (element?.paused) element.play().catch(() => undefined);
  if (begun) setGain(loud, 0.25);
};

export const songPaused = () => element?.paused ?? true;

/** The opening has started: from the first note. */
export const beginSong = () => {
  if (begun) return;
  begun = true;
  if (!element || !on) return;
  element.currentTime = 0;
  setGain(loud, 0.02);
};

export const setSongLevel = (level: number) => {
  loud = level;
  if (on && begun) setGain(level, 0.04);
};

/** Fades out, then stops where it is. `now` when the page is out of sight. */
export const stopSong = (now = false) => {
  on = false;
  clearTimeout(stopping);
  setGain(0, 0.12);
  if (now) element?.pause();
  else stopping = setTimeout(() => element?.pause(), 700);
};

/** What the song is doing, each 0..1: the beat, and the spectrum low to high. Null while it is not playing. */
export const hearSong = (): { beat: number; at: (u: number) => number } | null => {
  if (!analyser || !on || !begun || element?.paused) return null;
  analyser.getByteFrequencyData(bins);
  return {
    beat: (bins[1] + bins[2] + bins[3]) / 765,
    // Closer together at the low end, as the ear has it.
    at: (u) => bins[2 + Math.floor(Math.min(1, Math.max(0, u)) ** 1.8 * 110)] / 255,
  };
};
