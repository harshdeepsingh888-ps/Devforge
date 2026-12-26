/*
 * The opening of the landing page as a pure function of time: three blows, the
 * name comes out of the metal, the camera pulls back until it fills the page.
 *
 * No three.js and no DOM in here, so any moment can be tested, and a visitor
 * who asked for less motion simply gets the last one.
 */

/** When the hammer lands, in seconds. */
export const HITS = [0.95, 1.7, 3.05] as const;
const HIT_FORCE = [0.45, 0.6, 1] as const;
const LAST_HIT = HITS[2];
const SWING = 0.19;

/** When the headline and buttons fade in. */
export const COPY_AT = 4.7;
/** When the camera and the letters have stopped. */
export const SETTLED_AT = 5.9;
/** When the letters have cooled down to steel. */
export const INTRO_END = 7.6;

export interface ForgeFrame {
  /** 0 in full darkness, 1 lit. */
  light: number;
  /** 0 hammer down, 1 fully raised. */
  hammer: number;
  /** How hot the bar on the anvil is, 0 to 1. */
  barHeat: number;
  /** Height of the bar, 1 before the first blow, 0 once it is gone. */
  barHeight: number;
  /** Brightness of the blow, 0 when nothing was just hit. */
  flash: number;
  /** Seconds since each blow; negative before it lands. */
  sinceHit: readonly [number, number, number];
  /** 0 the word is still in the bar, 1 it hangs in front of the camera. */
  rise: number;
  /** Size of the word against its final size. */
  wordScale: number;
  /** 1 white hot, 0 steel. */
  wordHeat: number;
  /** 0 close to the anvil, 1 pulled back. */
  pullBack: number;
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

const ease = (x: number): number => {
  const c = clamp01(x);
  return c * c * c * (c * (c * 6 - 15) + 10);
};
const easeOut = (x: number): number => 1 - (1 - clamp01(x)) ** 3;
const between = (t: number, from: number, to: number): number =>
  clamp01((t - from) / (to - from));

/** How high the hammer is drawn before each blow. */
const DRAW = [0.62, 0.72, 1] as const;

function hammerAt(t: number): number {
  const next = HITS.findIndex((hit) => t < hit);

  if (next === -1) {
    // A short bounce off the anvil, then rest.
    const s = t - LAST_HIT;
    return 0.2 * Math.exp(-s * 5) * Math.abs(Math.sin(s * 9));
  }

  const peak = DRAW[next]!;
  const hit = HITS[next]!;
  const falling = between(t, hit - SWING, hit);

  if (falling > 0) {
    return peak * (1 - falling ** 2.2);
  }
  if (next === 0) {
    return peak - 0.08 * (1 - ease(t / (hit - SWING)));
  }

  return peak * ease(between(t, HITS[next - 1]!, hit - SWING - 0.04) ** 0.7);
}

export function forgeFrame(time: number): ForgeFrame {
  const t = Math.max(0, time);
  const sinceHit = HITS.map((hit) => t - hit) as unknown as ForgeFrame["sinceHit"];
  const flash = sinceHit.reduce(
    (sum, s, i) => (s < 0 ? sum : sum + HIT_FORCE[i]! * Math.exp(-s * 7)),
    0,
  );
  const rise = easeOut(between(t, LAST_HIT, LAST_HIT + 0.95));

  // Out of the bar and past the edges of the screen, then back to its place.
  const burst = 1.55 * easeOut(between(t, LAST_HIT, LAST_HIT + 0.9));
  const settle = ease(between(t, LAST_HIT + 0.55, SETTLED_AT));

  return {
    light: easeOut(t / 0.7),
    hammer: hammerAt(t),
    barHeat: t < LAST_HIT ? clamp01(0.68 + flash * 0.5) : 1 - rise,
    barHeight:
      t < HITS[0] ? 1 : t < HITS[1] ? 0.78 : t < LAST_HIT ? 0.58 : 0.4 * (1 - rise),
    flash,
    sinceHit,
    rise,
    wordScale: burst + (1 - burst) * settle,
    wordHeat: 1 - ease(between(t, LAST_HIT + 0.1, INTRO_END)) ** 0.8,
    pullBack: ease(between(t, LAST_HIT + 0.1, SETTLED_AT)),
  };
}

export interface HeroLayout {
  rows: readonly string[];
  /** Width of the word as a share of the view. */
  wordWidth: number;
  /** Centre of the word, 0 at the top of the view and 1 at the bottom. */
  wordY: number;
  /** Where the anvil ends up, and how much of the view's width it takes. */
  anvilX: number;
  anvilY: number;
  anvilWidth: number;
}

const WIDE_ROWS = ["DEVFORGE"] as const;
const TALL_ROWS = ["DEV", "FORGE"] as const;

/** Where things rest for a view of this shape (width / height). */
export function heroLayout(aspect: number): HeroLayout {
  if (aspect < 0.85) {
    return {
      rows: TALL_ROWS,
      wordWidth: 0.88,
      wordY: 0.23,
      anvilX: 0.5,
      anvilY: 0.51,
      anvilWidth: 0.74,
    };
  }

  // The word fills the page from side to side, unless the view is so flat
  // that this would leave no room for the text below.
  return {
    rows: WIDE_ROWS,
    wordWidth: Math.min(0.93, 2.05 / aspect),
    wordY: 0.31,
    anvilX: 0.75,
    anvilY: 0.77,
    anvilWidth: Math.min(0.42, 0.74 / aspect),
  };
}
