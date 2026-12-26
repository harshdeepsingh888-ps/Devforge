import React, { useEffect, useRef, useState } from "react";

import { layoutWord, wordPath } from "./forge-glyphs";
import type { ForgeScene } from "./forge-scene";
import { COPY_AT, INTRO_END, heroLayout } from "./forge-timeline";

/** Longest wait for the text: for the 3D to load, then for it to get there. */
const LOAD_DEADLINE_MS = 5_000;
const PLAY_DEADLINE_MS = 9_000;
/** How much faster the opening runs once the visitor wants to move on. */
const HURRY = 5;
/** Frames slower than this make the picture coarser instead of jerky. */
const SLOW_FRAME_MS = 26;
/** Longer than this is a tab in the background, not a slow computer. */
const PAUSE_MS = 250;
const FRAMES_PER_CHECK = 24;
const MIN_PIXEL_RATIO = 0.75;
/** Phones report 3, which costs twice as much as 2 and looks the same. */
const MAX_PIXEL_RATIO = 2;

/** The opening plays once per page load, not on every return to this page. */
let hasPlayed = false;

const wantsLessMotion = (): boolean =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The name drawn flat, for browsers without 3D. */
const FlatWord: React.FC = () => {
  const { rows } = heroLayout(window.innerWidth / window.innerHeight);
  const word = layoutWord(rows);

  return (
    <svg
      viewBox={`0 0 ${word.width} ${word.height}`}
      className="absolute left-[4%] top-[17%] w-[92%]"
    >
      <defs>
        <linearGradient id="forge-flat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#C9CDD8" />
          <stop offset="0.72" stopColor="#8D919E" />
          <stop offset="1" stopColor="#FF7A2E" />
        </linearGradient>
      </defs>
      <path d={wordPath(word)} fill="url(#forge-flat)" fillRule="evenodd" />
    </svg>
  );
};

/**
 * The top of the landing page: a hammer strikes an anvil, DEVFORGE comes out of
 * the hot metal, and the camera pulls back until the name fills the page. The
 * children (headline and buttons) appear once it has room.
 *
 * The 3D code is loaded on its own, after the page. A visitor who asked for
 * less motion gets the finished picture; without WebGL the name is drawn flat.
 */
export const ForgeHero: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const replayRef = useRef<() => void>(() => undefined);
  const [look, setLook] = useState<"loading" | "scene" | "flat">("loading");
  const [showCopy, setShowCopy] = useState(() => hasPlayed || wantsLessMotion());
  const [canReplay, setCanReplay] = useState(false);

  useEffect(() => {
    const stage = stageRef.current!;
    const canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full";
    const still = wantsLessMotion();

    let scene: ForgeScene | null = null;
    let cancelled = false;
    let request = 0;
    let time = still || hasPlayed ? INTRO_END : 0;
    let idle = 0;
    let speed = 1;
    let last = 0;
    let visible = true;
    let skipFrame = false;
    let ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    let measured = 0;
    let frames = 0;

    let deadline = window.setTimeout(() => setShowCopy(true), LOAD_DEADLINE_MS);

    const fit = (): void => {
      const { clientWidth, clientHeight } = stage;
      if (scene && clientWidth > 0 && clientHeight > 0) {
        scene.resize(clientWidth, clientHeight, ratio);
        scene.render(time, idle);
      }
    };

    const goFlat = (): void => {
      cancelAnimationFrame(request);
      canvas.remove();
      scene = null;
      setLook("flat");
      setShowCopy(true);
      setCanReplay(false);
    };

    const adapt = (elapsed: number): void => {
      if (elapsed > PAUSE_MS) {
        return;
      }
      measured += elapsed;
      frames += 1;
      if (frames < FRAMES_PER_CHECK) {
        return;
      }
      if (measured / frames > SLOW_FRAME_MS && ratio > MIN_PIXEL_RATIO) {
        ratio = Math.max(MIN_PIXEL_RATIO, ratio * 0.8);
        fit();
      }
      measured = 0;
      frames = 0;
    };

    const draw = (now: number): void => {
      request = requestAnimationFrame(draw);
      const elapsed = last ? now - last : 16;
      const playing = time < INTRO_END;

      // At rest half the frames are plenty, and kinder to a laptop's battery.
      skipFrame = !playing && !skipFrame;
      if (skipFrame) {
        return;
      }
      last = now;

      // A hiccup slows the film down; it never jumps over the blow.
      const step = Math.min(elapsed, 50) / 1_000;
      if (playing) {
        adapt(elapsed);
        time = Math.min(INTRO_END, time + step * speed);
        if (time >= COPY_AT) {
          setShowCopy(true);
        }
        if (time >= INTRO_END) {
          hasPlayed = true;
          speed = 1;
          setCanReplay(true);
          // The picture stands still now, so give back what motion had hidden.
          const sharp = Math.min(window.devicePixelRatio || 1, 1);
          if (ratio < sharp) {
            ratio = sharp;
            fit();
          }
        }
      } else {
        idle += step;
      }
      scene?.render(time, idle);
    };

    const play = (): void => {
      cancelAnimationFrame(request);
      last = 0;
      if (scene && visible && !still) {
        request = requestAnimationFrame(draw);
      }
    };

    const hurry = (): void => {
      if (time < INTRO_END) {
        speed = HURRY;
        setShowCopy(true);
      }
    };
    const point = (event: PointerEvent): void => {
      if (event.pointerType === "mouse") {
        scene?.point(
          (event.clientX / window.innerWidth) * 2 - 1,
          (event.clientY / window.innerHeight) * 2 - 1,
        );
      }
    };

    const onLost = (event: Event): void => {
      event.preventDefault();
      if (!cancelled) {
        goFlat();
      }
    };

    const resizes = new ResizeObserver(fit);
    const views = new IntersectionObserver(([entry]) => {
      visible = entry!.isIntersecting;
      play();
    });

    window.addEventListener("wheel", hurry, { passive: true });
    window.addEventListener("touchmove", hurry, { passive: true });
    window.addEventListener("keydown", hurry);
    window.addEventListener("pointermove", point, { passive: true });
    canvas.addEventListener("webglcontextlost", onLost);

    replayRef.current = () => {
      time = 0;
      idle = 0;
      speed = 1;
      setCanReplay(false);
      play();
    };

    void (async () => {
      try {
        const { createForgeScene } = await import("./forge-scene");
        if (cancelled) {
          return;
        }
        const created = createForgeScene(canvas);
        scene = created;
        await created.prepare();
        if (cancelled) {
          return;
        }
        window.clearTimeout(deadline);
        deadline = window.setTimeout(() => setShowCopy(true), PLAY_DEADLINE_MS);
        stage.append(canvas);
        fit();
        resizes.observe(stage);
        views.observe(stage);
        setLook("scene");
        if (time >= INTRO_END) {
          setShowCopy(true);
          setCanReplay(!still);
        }
      } catch {
        // No WebGL, or the file did not load: the page works without it.
        if (!cancelled) {
          goFlat();
        }
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(request);
      window.clearTimeout(deadline);
      resizes.disconnect();
      views.disconnect();
      window.removeEventListener("wheel", hurry);
      window.removeEventListener("touchmove", hurry);
      window.removeEventListener("keydown", hurry);
      window.removeEventListener("pointermove", point);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.remove();
      scene?.dispose();
    };
  }, []);

  return (
    <div className="relative h-[max(100svh,620px)] overflow-hidden">
      <div
        ref={stageRef}
        aria-hidden="true"
        className={`lp-stage absolute inset-0 ${look === "loading" ? "lp-warming" : ""}`}
      >
        {look === "flat" && <FlatWord />}
      </div>
      <div aria-hidden="true" className="lp-hero-shade pointer-events-none absolute inset-0" />

      <div className="lp-wrap absolute inset-x-0 bottom-0 flex items-end justify-between gap-6 pb-8 sm:pb-12">
        <div className={`lp-copy ${showCopy ? "lp-copy-on" : ""}`}>{children}</div>
        {canReplay && (
          <button
            type="button"
            onClick={() => replayRef.current()}
            className="relative hidden rounded-md px-2 py-1 text-[13px] text-ink-muted hover:text-ink sm:block"
          >
            Replay
          </button>
        )}
      </div>
    </div>
  );
};
