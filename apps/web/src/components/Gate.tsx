import React from "react";

import { useTitle } from "../hooks/useTitle";
import { Brand, BrandMark } from "./Brand";
import { inApp } from "./in-app";

interface GateProps {
  title: string;
  intro?: React.ReactNode;
  /** Makes the mark a link back to the landing page. */
  onHome?: () => void;
  children: React.ReactNode;
}

/**
 * Every screen before the board: signing in, choosing a workspace or project,
 * and the pages that say something went wrong. What to do is on the left; on a
 * wide screen the name stands beside it, just forged.
 */
export const Gate: React.FC<GateProps> = ({ title, intro, onHome, children }) => {
  useTitle(title);
  return (
    <div className="fixed inset-0 flex bg-page text-ink">
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-5 py-6 sm:px-10 lg:max-w-[560px]">
        {onHome ? (
          <a
            href="/"
            aria-label="DevForge home"
            onClick={inApp(onHome)}
            className="self-start rounded"
          >
            <Brand className="text-lg" />
          </a>
        ) : (
          <Brand className="self-start text-lg" />
        )}
        <div className="my-auto w-full max-w-[400px] py-10">
          <h1 className="font-display text-[28px] leading-tight">{title}</h1>
          {intro && <p className="mt-2 text-ink-secondary">{intro}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </main>

      {/* A still of the landing page's 3D scene: the same letters without loading
          the 3D code. The fallback source keeps phones from fetching it. */}
      <div
        aria-hidden="true"
        className="hidden flex-1 items-center justify-center overflow-hidden bg-black lg:flex"
      >
        <picture className="contents">
          <source media="(min-width: 1024px)" srcSet="/landing/forge-still.webp" />
          <img
            src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
            alt=""
            width={1920}
            height={1600}
            decoding="async"
            className="gate-still h-auto"
          />
        </picture>
      </div>
    </div>
  );
};

export const LoadingScreen: React.FC = () => (
  <div role="status" className="fixed inset-0 grid place-items-center bg-page text-accent">
    <BrandMark className="h-10 w-10 animate-pulse" />
    <span className="sr-only">Loading</span>
  </div>
);
