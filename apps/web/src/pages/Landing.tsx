import React from "react";

import type { DemoSession } from "../api/api";
import { BrandMark } from "../components/Brand";
import { ForgeHero } from "../components/forge/ForgeHero";
import { inApp } from "../components/in-app";
import { TryDemoButton } from "../components/TryDemoButton";

import "./landing.css";

interface LandingProps {
  /**
   * Given to somebody who is signed in, in place of signing in and the demo:
   * starting the demo would sign them out of their own account.
   */
  onOpenWorkspaces?: () => void;
  onSignIn: () => void;
  onRegister: () => void;
  onDemoStarted: (session: DemoSession) => void;
}

/*
 * The page at "/", for everybody. Everything on it is true of the
 * product today: the screenshots are the real app with made-up data, and the
 * list at the end says which parts have no screen yet.
 */

const SOURCE_URL = "https://github.com/harshdeepsingh888-ps/Devforge";

const button =
  "inline-flex items-center rounded-md border px-5 py-2.5 text-[15px] font-semibold transition-colors";
const buttonSolid = `${button} border-accent bg-accent text-accent-fg hover:border-accent-hover hover:bg-accent-hover`;
const buttonLine = `${button} border-line-strong bg-page/60 text-ink hover:border-ink`;
const navLink = "rounded-md px-3 py-2 text-ink-secondary hover:text-ink";
const navButton =
  "ml-2 rounded-md border border-line-strong bg-page/60 px-3.5 py-2 text-ink hover:border-ink";
const heading =
  "font-display text-[clamp(28px,3.4vw,44px)] leading-[1.08] [text-wrap:balance]";

type Status = "In the app" | "View only" | "Not yet";

const INSIDE: ReadonlyArray<{ name: string; text: string; status: Status }> = [
  {
    name: "Board and list",
    text: "Epics, features, tasks and bugs, with priority, points, assignee and parent.",
    status: "In the app",
  },
  {
    name: "Comments and history",
    text: "What changed on an item, when, and who did it.",
    status: "In the app",
  },
  {
    name: "Members, roles and invitations",
    text: "Owner, admin, developer or viewer. The server checks the role on every request.",
    status: "In the app",
  },
  {
    name: "Decisions",
    text: "Proposed, then accepted or rejected, and linked to the work they explain.",
    status: "In the app",
  },
  {
    name: "Commits, builds and deployments",
    text: "A work item shows the ones linked to it. Builds and deployments are added through the API.",
    status: "View only",
  },
  {
    name: "Delivery metrics",
    text: "What reached production, how often, and how long each commit took to get there.",
    status: "In the app",
  },
  {
    name: "Commits from GitHub",
    text: "Connect a repository, and a push links its commits to the items they name, such as CR-42.",
    status: "In the app",
  },
  {
    name: "Builds and deployments from CI",
    text: "Nothing reports them on its own today.",
    status: "Not yet",
  },
];

const STATUS_LOOK: Record<Status, string> = {
  "In the app": "text-accent",
  "View only": "text-ink",
  "Not yet": "text-ink-muted",
};

const Screenshot: React.FC<{
  name: string;
  alt: string;
  className?: string;
}> = ({ name, alt, className }) => (
  <img
    src={`/landing/${name}-dark.webp`}
    alt={alt}
    width={2000}
    height={1250}
    loading="lazy"
    decoding="async"
    className={className}
  />
);

export const Landing: React.FC<LandingProps> = ({
  onOpenWorkspaces,
  onSignIn,
  onRegister,
  onDemoStarted,
}) => (
  <div className="lp dark fixed inset-0 select-text overflow-y-auto overflow-x-hidden bg-page font-sans text-base leading-relaxed text-ink antialiased">
    <a
      href="#main"
      className="absolute left-[-999px] top-2 z-[100] rounded-md bg-white px-3.5 py-2 text-black focus:left-3"
    >
      Skip to content
    </a>

    <div className="absolute inset-x-0 top-0 z-10">
      <nav
        aria-label="Main"
        className="lp-wrap flex h-[72px] items-center justify-between text-[14.5px]"
      >
        <a
          href="/"
          className="flex items-center gap-2.5 font-display text-[21px]"
        >
          <BrandMark className="h-[22px] w-[22px] text-accent" />
          DevForge
        </a>

        <div className="flex items-center gap-1">
          <a href="#inside" className={`${navLink} hidden md:block`}>
            What’s inside
          </a>
          <a href="/docs" className={`${navLink} hidden md:block`}>
            API docs
          </a>
          <a href={SOURCE_URL} className={`${navLink} hidden md:block`}>
            Source
          </a>
          {onOpenWorkspaces ? (
            <a
              href="/workspaces"
              onClick={inApp(onOpenWorkspaces)}
              className={`${navButton} block`}
            >
              Your workspaces
            </a>
          ) : (
            <>
              <a href="/sign-in" onClick={inApp(onSignIn)} className={navLink}>
                Sign in
              </a>
              <a
                href="/register"
                onClick={inApp(onRegister)}
                className={`${navButton} hidden sm:block`}
              >
                Create a workspace
              </a>
            </>
          )}
        </div>
      </nav>
    </div>

    <main id="main">
      <ForgeHero>
        <h1 className="max-w-[560px] font-display text-[clamp(27px,3vw,40px)] leading-[1.1] [text-wrap:balance]">
          A project tracker that remembers who changed what.
        </h1>
        <p className="mt-3.5 max-w-[470px] text-[16px] leading-[1.55] text-ink-secondary [text-wrap:pretty]">
          Plan epics, features, tasks and bugs on one board. Every move and
          comment keeps the name of the person who made it.
        </p>
        <div className="mt-6 flex max-w-[520px] flex-wrap items-start gap-3">
          {onOpenWorkspaces ? (
            <a
              href="/workspaces"
              onClick={inApp(onOpenWorkspaces)}
              className={buttonSolid}
            >
              Open your workspaces
            </a>
          ) : (
            <>
              <TryDemoButton
                onStarted={onDemoStarted}
                className={buttonSolid}
                tone="night"
              />
              <a
                href="/register"
                onClick={inApp(onRegister)}
                className={buttonLine}
              >
                Create a workspace
              </a>
            </>
          )}
        </div>
      </ForgeHero>

      <section className="lp-wrap pt-20 sm:pt-28">
        <div className="mb-9 grid gap-4 md:grid-cols-[3fr_2fr] md:items-end md:gap-12">
          <h2 className={heading}>The board is where the day happens</h2>
          <p className="text-ink-secondary">
            Move work from Backlog to Done, or switch to a list. A bug sits
            under its feature and a feature under its epic.
          </p>
        </div>
        {/* On a phone the picture keeps a readable size and scrolls sideways. */}
        <div className="overflow-x-auto rounded-lg border border-line">
          <Screenshot
            name="board"
            alt="The DevForge board for a project called Checkout Revamp, with work items in Backlog, In Progress and Done columns."
            className="block h-auto w-full min-w-[760px]"
          />
        </div>
      </section>

      <section className="lp-wrap grid gap-x-12 gap-y-16 pt-20 sm:pt-28 md:grid-cols-2">
        <div>
          <div
            className="lp-crop rounded-lg border border-line"
            style={{ "--lp-zoom": "266.7%", "--lp-top": "-43%" } as React.CSSProperties}
          >
            <Screenshot
              name="item-comments"
              alt="A bug open in the work item panel, with a conversation between teammates and a history of who changed what."
            />
          </div>
          <h2 className={`${heading} mt-7 !text-[26px]`}>
            The conversation stays on the item
          </h2>
          <p className="mt-2.5 max-w-[480px] text-ink-secondary">
            Comments and history sit next to the work, so nobody has to search
            a chat to find out why a card moved.
          </p>
        </div>
        <div>
          <div
            className="lp-crop rounded-lg border border-line"
            style={{ "--lp-zoom": "290.9%", "--lp-top": "0" } as React.CSSProperties}
          >
            <Screenshot
              name="members"
              alt="The members panel listing four people with their roles, and a form to invite someone."
            />
          </div>
          <h2 className={`${heading} mt-7 !text-[26px]`}>
            Four roles, checked by the server
          </h2>
          <p className="mt-2.5 max-w-[480px] text-ink-secondary">
            Invite someone as an admin, developer or viewer and change it
            later. A viewer cannot edit, not even through the API.
          </p>
        </div>
      </section>

      <section id="inside" className="lp-wrap pt-24 sm:pt-32">
        <h2 className={`${heading} mb-8`}>What’s inside today</h2>
        <ul className="border-t border-line">
          {INSIDE.map((item) => (
            <li
              key={item.name}
              className="grid gap-x-8 gap-y-1 border-b border-line py-5 md:grid-cols-[4fr_7fr_110px] md:items-baseline"
            >
              <h3 className="text-[17px] font-semibold">{item.name}</h3>
              <p className="text-[15.5px] text-ink-secondary">{item.text}</p>
              <span
                className={`text-[14px] md:text-right ${STATUS_LOOK[item.status]}`}
              >
                {item.status}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-6 max-w-[720px] text-[15px] text-ink-muted">
          DevForge is free and has no billing. The hosted copy runs on free
          servers, so keep anything private out of it. To run your own you need
          one Docker image and PostgreSQL; the steps are in the{" "}
          <a
            href={SOURCE_URL}
            className="text-ink-secondary underline underline-offset-4 hover:text-ink"
          >
            README
          </a>
          .
        </p>
      </section>

      <section className="lp-wrap flex flex-wrap items-center justify-between gap-6 py-24 sm:py-32">
        <h2 className={heading}>Look around for yourself</h2>
        <div className="flex max-w-[520px] flex-wrap items-start gap-3">
          {!onOpenWorkspaces && (
            <TryDemoButton
              onStarted={onDemoStarted}
              className={buttonSolid}
              tone="night"
            />
          )}
          <a href="/docs" className={buttonLine}>
            Browse the API docs
          </a>
        </div>
      </section>
    </main>

    <footer className="border-t border-line">
      <div className="lp-wrap flex flex-wrap items-center justify-between gap-4 py-8 text-sm text-ink-muted">
        <span>The screens on this page show made-up data.</span>
        <div className="flex gap-6">
          <a href={SOURCE_URL} className="hover:text-ink">
            Source
          </a>
          <a href="/docs" className="hover:text-ink">
            API docs
          </a>
          {!onOpenWorkspaces && (
            <a href="/sign-in" onClick={inApp(onSignIn)} className="hover:text-ink">
              Sign in
            </a>
          )}
        </div>
      </div>
    </footer>
  </div>
);
