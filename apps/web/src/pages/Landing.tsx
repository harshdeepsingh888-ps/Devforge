import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { DemoSession } from "../api/api";
import { BrandMark } from "../components/Brand";
import { TryDemoButton } from "../components/TryDemoButton";
import { useTheme } from "../context/ThemeContext";
import type { ThemeMode } from "../services/theme";

import "./landing.css";

interface LandingProps {
  onSignIn: () => void;
  onRegister: () => void;
  onDemoStarted: (session: DemoSession) => void;
}

/*
 * The page signed-out visitors see at "/". Everything on it is true of the
 * product today: the screenshots are the real app with made-up data, and the
 * parts that exist only in the API are labelled as such.
 */

const DISPLAY = "font-display";

/**
 * A real link that still navigates inside the app. Modified clicks (new tab,
 * new window) and middle clicks keep their browser behaviour.
 */
const inApp =
  (go: () => void) =>
  (event: React.MouseEvent<HTMLAnchorElement>): void => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    go();
  };

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

const btnBase =
  "group inline-flex items-center gap-2 rounded-full border px-[22px] py-3 text-[15px] font-medium transition hover:-translate-y-0.5 active:translate-y-px";
const btnOnNight = `${btnBase} border-white/30 text-[#EDEDF3] hover:bg-white/10`;
const btnSolidOnNight = `${btnBase} border-white bg-white text-[#111] hover:bg-[#DCDCE6]`;
const btnOnPage = `${btnBase} border-line-strong text-ink hover:bg-ink/5`;
const btnSolidOnPage = `${btnBase} border-accent bg-accent text-accent-fg hover:bg-accent-hover`;

const ArrowUpRight: React.FC = () => (
  <svg
    viewBox="0 0 14 14"
    className="h-[13px] w-[13px] transition-transform group-hover:-translate-y-[2px] group-hover:translate-x-[2px]"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3.5 10.5 10.5 3.5M5 3.5h5.5V9" />
  </svg>
);

/** Fades its children in once, when they first scroll into view. */
const Reveal: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className = "", children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [seen, setSeen] = useState(false);

  // A layout effect, so the hidden state is in place before the first paint
  // and the content never flashes visible and then disappears.
  useLayoutEffect(() => {
    const el = ref.current;

    if (!el || typeof IntersectionObserver === "undefined") {
      return;
    }

    // Hide only once we know we can show it again.
    setReady(true);

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`${className} ${ready ? "lp-rv-ready" : ""} ${seen ? "lp-in" : ""}`}
    >
      {children}
    </div>
  );
};

/* Work items drifting up a diagonal behind the hero text. Decorative. */
const STREAM_ITEMS: ReadonlyArray<readonly [string, string, string]> = [
  ["bug", "#B8553F", "Promo code ignored on guest orders"],
  ["task", "#4B7A9A", "Add card tokenisation endpoint"],
  ["feature", "#3E8F6A", "Guest checkout"],
  ["task", "#4B7A9A", "Rate-limit the payment API"],
  ["bug", "#B8553F", "Refund total off by one cent"],
  ["feature", "#3E8F6A", "Saved payment methods"],
  ["task", "#4B7A9A", "Write the rollout runbook"],
  ["task", "#4B7A9A", "Audit log for role changes"],
  ["feature", "#3E8F6A", "Apple Pay"],
  ["bug", "#B8553F", "Cart empties on refresh"],
  ["task", "#4B7A9A", "Index orders by customer"],
  ["feature", "#3E8F6A", "Order tracking page"],
];

const STREAM_ROWS = [0.4, 0.58, 0.76, 0.94] as const;
const PER_ROW = 8;

const STREAM_CARDS = STREAM_ROWS.flatMap((y, rowIndex) =>
  Array.from({ length: PER_ROW }, (_, i) => {
    const t = i / (PER_ROW - 1);
    const size = 46 + 92 * t;
    const [kind, color, title] =
      STREAM_ITEMS[(i * 5 + rowIndex * 4) % STREAM_ITEMS.length];

    return {
      key: `${rowIndex}-${i}`,
      kind,
      color,
      title,
      style: {
        left: `${((0.04 + 0.84 * t - rowIndex * 0.018) * 100).toFixed(2)}%`,
        top: `${((y - 0.22 * t) * 100).toFixed(2)}%`,
        width: `calc(${size.toFixed(1)}px * var(--k))`,
        height: `calc(${(size * 0.62).toFixed(1)}px * var(--k))`,
        fontSize: `calc(${(size / 11).toFixed(2)}px * var(--k))`,
        opacity: 0.12 + 0.88 * Math.pow(t, 1.25),
        filter: `blur(${((1 - t) * 3.2).toFixed(2)}px)`,
        "--d": t.toFixed(3),
        "--fl": `${(5 + ((i + rowIndex) % 4)).toFixed(0)}s`,
        "--fd": `${(-(i * 0.9 + rowIndex * 1.7)).toFixed(1)}s`,
      } as React.CSSProperties,
    };
  }),
);

/**
 * The stream follows the pointer: nearer (bigger) cards shift more than far
 * ones, and a soft glow tracks the cursor. Off for touch screens and for
 * people who asked for reduced motion; the cards still drift gently on their
 * own in CSS unless reduced motion is on.
 */
const HeroStream: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;

    if (
      !el ||
      !host ||
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !window.matchMedia("(hover: hover)").matches
    ) {
      return;
    }

    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let frame = 0;

    const tick = () => {
      currentX += (targetX - currentX) * 0.08;
      currentY += (targetY - currentY) * 0.08;
      el.style.setProperty("--mx", currentX.toFixed(3));
      el.style.setProperty("--my", currentY.toFixed(3));

      frame =
        Math.abs(targetX - currentX) > 0.002 ||
        Math.abs(targetY - currentY) > 0.002
          ? requestAnimationFrame(tick)
          : 0;
    };

    const start = () => {
      if (!frame) {
        frame = requestAnimationFrame(tick);
      }
    };

    const onMove = (event: PointerEvent) => {
      const box = host.getBoundingClientRect();

      targetX = ((event.clientX - box.left) / box.width - 0.5) * 2;
      targetY = ((event.clientY - box.top) / box.height - 0.5) * 2;
      el.style.setProperty("--gx", `${event.clientX - box.left}px`);
      el.style.setProperty("--gy", `${event.clientY - box.top}px`);
      el.dataset.active = "true";
      start();
    };

    const onLeave = () => {
      targetX = 0;
      targetY = 0;
      el.dataset.active = "false";
      start();
    };

    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);

    return () => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className="lp-stream" aria-hidden="true">
      <div className="lp-glow" />
      {STREAM_CARDS.map((card) => (
        <div key={card.key} className="lp-sc" style={card.style}>
          <small>{card.kind.toUpperCase()}</small>
          <i style={{ background: card.color }} />
          {card.title}
        </div>
      ))}
    </div>
  );
};

/* Activity shown in the hero card, one after another. Made-up people. */
const ACTIVITY: ReadonlyArray<{
  initials: string;
  tone: string;
  who: string;
  what: string;
  item: string;
}> = [
  {
    initials: "PN",
    tone: "#1F5C45",
    who: "Priya Nair",
    what: "moved it from Backlog to In Progress",
    item: "Promo code ignored on guest orders",
  },
  {
    initials: "MO",
    tone: "#4B7A9A",
    who: "Marcus Osei",
    what: "raised the priority to Urgent",
    item: "Refund total off by one cent",
  },
  {
    initials: "AT",
    tone: "#B8553F",
    who: "Ana Torres",
    what: "assigned it to Priya Nair",
    item: "Audit log for role changes",
  },
];

/** The hero card: cycles through recent activity, or stays on the first
 * entry when motion is reduced. */
const ActivityCard: React.FC = () => {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const timer = window.setInterval(
      () => setIndex((current) => (current + 1) % ACTIVITY.length),
      4600,
    );

    return () => window.clearInterval(timer);
  }, []);

  const entry = ACTIVITY[index];

  return (
    <div className="absolute bottom-14 right-0 z-[4] hidden w-[300px] rounded-[20px] border border-white/[0.14] bg-[rgb(46_46_62/0.62)] p-4 text-[13.5px] backdrop-blur-[16px] lg:block">
      <div
        key={entry.item}
        className="lp-swap flex items-start gap-[11px] leading-[1.45]"
      >
        <span
          className="grid h-[30px] w-[30px] flex-none place-items-center rounded-full text-[11px] font-semibold text-white"
          style={{ background: entry.tone }}
        >
          {entry.initials}
        </span>
        <div>
          <b className="font-medium">{entry.who}</b> {entry.what}
          <small className="mt-[3px] block text-xs text-[#C3C3CC]">
            {entry.item}
          </small>
        </div>
      </div>
      <div className="mt-3.5 border-t border-white/[0.12] pt-3 text-[12.5px] text-[#C3C3CC]">
        Every change names the person who made it.
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Product tour                                                        */
/* ------------------------------------------------------------------ */

interface Tour {
  id: string;
  title: string;
  text: string;
  image: string;
  alt: string;
}

const TOURS: readonly Tour[] = [
  {
    id: "board",
    title: "A board for the work",
    text: "Epics, features, tasks and bugs, with the hierarchy enforced. A board and a list view, and a workflow your team can follow.",
    image: "board",
    alt: "The DevForge board for a project called Checkout Revamp, with work items in Backlog, In Progress and Done columns.",
  },
  {
    id: "history",
    title: "History that names people",
    text: "Comments and changes are attributed, so you can see who moved what, and when.",
    image: "item-comments",
    alt: "A bug open in the work item panel, showing a conversation between teammates and a history log of who changed what.",
  },
  {
    id: "members",
    title: "Roles and members",
    text: "Owner, admin, developer or viewer. Invite people, set their role, and every request is checked against it.",
    image: "members",
    alt: "The members panel listing five people with their roles, and a form to invite someone.",
  },
];

const ProductTour: React.FC = () => {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const select = (index: number, focus = false): void => {
    const next = (index + TOURS.length) % TOURS.length;

    setActive(next);

    if (focus) {
      tabRefs.current[next]?.focus();
    }
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        event.preventDefault();
        select(active + 1, true);
        break;
      case "ArrowUp":
      case "ArrowLeft":
        event.preventDefault();
        select(active - 1, true);
        break;
      case "Home":
        event.preventDefault();
        select(0, true);
        break;
      case "End":
        event.preventDefault();
        select(TOURS.length - 1, true);
        break;
    }
  };

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Product tour"
        className="grid gap-2 md:grid-cols-3"
        onKeyDown={onKeyDown}
      >
        {TOURS.map((tour, index) => {
          const selected = index === active;

          return (
            <button
              key={tour.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`lp-tab-${tour.id}`}
              aria-selected={selected}
              aria-controls={`lp-panel-${tour.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(index)}
              className={`flex flex-col items-start rounded-2xl px-5 py-4 text-left transition ${
                selected
                  ? "bg-card/70 text-ink shadow-[0_0_0_1px_rgb(var(--c-ink)/0.08)]"
                  : "text-ink-secondary hover:bg-card/30 hover:text-ink"
              }`}
            >
              <span className="block text-[17px]">
                <span className="mr-2 text-ink-muted">{index + 1}.</span>
                {tour.title}
              </span>
              <span className="mt-2 block text-[14.5px] leading-[1.55] text-ink-secondary">
                {tour.text}
              </span>
            </button>
          );
        })}
      </div>

      {/* On a phone the screenshot keeps a readable size and scrolls sideways
          instead of shrinking to a smudge. */}
      <div className="overflow-x-auto rounded-[30px] bg-card shadow-[0_0_0_1px_rgb(var(--c-ink)/0.07),0_30px_70px_-30px_rgb(0_0_0/0.35)] md:overflow-hidden">
        {TOURS.map((tour, index) => (
          <div
            key={tour.id}
            role="tabpanel"
            id={`lp-panel-${tour.id}`}
            aria-labelledby={`lp-tab-${tour.id}`}
            hidden={index !== active}
          >
            {/* Both themes are in the page; the one that does not match is
                display:none, so the browser never fetches it. */}
            <img
              src={`/landing/${tour.image}-light.webp`}
              alt={tour.alt}
              width={2000}
              height={1250}
              loading="lazy"
              decoding="async"
              className="block h-auto w-full min-w-[760px] dark:hidden md:min-w-0"
            />
            <img
              src={`/landing/${tour.image}-dark.webp`}
              alt={tour.alt}
              width={2000}
              height={1250}
              loading="lazy"
              decoding="async"
              className="hidden h-auto w-full min-w-[760px] dark:block md:min-w-0"
            />
          </div>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Statement that lights up as it scrolls                              */
/* ------------------------------------------------------------------ */

const STATEMENT =
  "Nobody should have to dig through old chats to find out why something shipped the way it did.";

const ScrollStatement: React.FC = () => {
  const boxRef = useRef<HTMLElement>(null);
  const words = STATEMENT.split(" ");
  const [lit, setLit] = useState(0);

  const update = useCallback((): void => {
    const box = boxRef.current;

    if (!box) {
      return;
    }

    const { top } = box.getBoundingClientRect();
    const vh = window.innerHeight;
    const progress = Math.max(0, Math.min(1, (vh * 0.85 - top) / (vh * 0.5)));

    setLit(Math.round(progress * words.length));
  }, [words.length]);

  useEffect(() => {
    let queued = false;

    const onScroll = (): void => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          update();
        });
      }
    };

    // The page scrolls inside its own container, and scroll events do not
    // bubble, so listen in the capture phase.
    window.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", onScroll);
    update();

    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onScroll);
    };
  }, [update]);

  return (
    <section ref={boxRef} className="bg-page pb-[130px]">
      <div className="lp-wrap">
        <p
          className={`${DISPLAY} max-w-[980px] text-[clamp(26px,3.6vw,46px)] leading-[1.14] text-ink`}
        >
          {words.map((word, index) => (
            <React.Fragment key={index}>
              <span className={`lp-w ${index < lit ? "lp-on" : ""}`}>
                {word}
              </span>{" "}
            </React.Fragment>
          ))}
        </p>
      </div>
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

const STATS = [
  { value: "4", unit: " roles", text: "From owner to viewer, enforced on every request." },
  {
    value: "4",
    unit: " item types",
    text: "Epic, feature, task and bug, with the hierarchy checked for you.",
  },
  {
    value: "Argon2",
    unit: "",
    text: "Passwords are hashed with it, and every change is tested before it ships.",
  },
];

const THREAD = [
  { name: "Work", text: "Epics, features, tasks and bugs on a board.", live: true },
  { name: "Decisions", text: "Why you chose it, written down.", live: false },
  { name: "Commits", text: "Code changes tied to the work.", live: false },
  { name: "Deploys", text: "What shipped, and when.", live: false },
  { name: "Insights", text: "Delivery metrics on top.", live: false },
];

const FAQ = [
  {
    q: "What works today?",
    a: "Work management: projects, a board and list view, workflows, comments, a history that names people, members, roles and invitations. Architecture decisions, commit records and delivery tracking exist in the API and don't have screens yet.",
  },
  {
    q: "Does it connect to GitHub or my CI?",
    a: "Not yet. Commits and pipeline runs are records you send to the API. Nothing syncs with a Git host or a CI system today.",
  },
  {
    q: "What does it cost?",
    a: "Nothing is charged today, and there is no billing in the product. Pricing hasn't been decided.",
  },
  {
    q: "Is my data safe?",
    a: "Passwords are hashed with Argon2, and every request is checked against your role in the workspace. The hosted app runs on a free database with no backups, so keep anything private out of it.",
  },
  {
    q: "Can I run it myself?",
    a: "Yes. It's one Docker image plus a PostgreSQL database, and the README walks through local setup.",
  },
];

const THEME_MODES: ReadonlyArray<{ mode: ThemeMode; label: string }> = [
  { mode: "AUTO", label: "Auto" },
  { mode: "LIGHT", label: "Light" },
  { mode: "DARK", label: "Dark" },
];

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export const Landing: React.FC<LandingProps> = ({
  onSignIn,
  onRegister,
  onDemoStarted,
}) => {
  const { mode, setMode } = useTheme();

  return (
    <div
      className="lp fixed inset-0 select-text overflow-y-auto overflow-x-hidden bg-page font-sans text-base leading-relaxed text-ink antialiased"
    >
      <a
        href="#main"
        className="absolute left-[-999px] top-2 z-[100] rounded-lg bg-white px-3.5 py-2 text-black focus:left-3"
      >
        Skip to content
      </a>

      {/* Hero */}
      <div className="lp-night relative overflow-hidden bg-[#171721] text-[#EDEDF3]">
        <div className="lp-wrap lp-rails">
          <nav
            aria-label="Main"
            className="relative z-[5] flex h-[84px] items-center justify-between"
          >
            <a
              href="/"
              className="flex items-center gap-2.5 font-display text-[26px] tracking-[-0.01em]"
            >
              <BrandMark className="h-6 w-6 text-[#7ED1A6]" />
              DevForge
            </a>

            <div className="hidden gap-1.5 text-[14.5px] lg:flex">
              {[
                ["Product", "#product"],
                ["Roadmap", "#roadmap"],
                ["FAQ", "#faq"],
                ["API docs", "/docs"],
              ].map(([label, href]) => (
                <a
                  key={label}
                  href={href}
                  className="rounded-full px-3.5 py-2 text-[#C3C3CC] transition hover:bg-white/[0.07] hover:text-[#EDEDF3]"
                >
                  {label}
                </a>
              ))}
            </div>

            <div className="flex items-center gap-2.5">
              <a
                href="/sign-in"
                onClick={inApp(onSignIn)}
                className="hidden px-3.5 py-2 text-[14.5px] text-[#C3C3CC] hover:text-[#EDEDF3] sm:block"
              >
                Sign in
              </a>
              <a
                href="/register"
                onClick={inApp(onRegister)}
                className={`${btnSolidOnNight} !px-[18px] !py-[9px] !text-sm`}
              >
                Create a workspace
              </a>
            </div>
          </nav>

          <header id="main" className="relative min-h-0 sm:min-h-[690px]">
            <HeroStream />

            <div className="relative z-[3] max-w-[640px] pb-[100px] pt-14 sm:pb-[140px] sm:pt-24">
              <h1
                className={`${DISPLAY} mb-[26px] text-[clamp(40px,5.4vw,72px)] leading-[0.98] [text-wrap:balance]`}
              >
                From ticket to deploy, on{" "}
                <em className="text-[#7ED1A6]">one thread</em>.
              </h1>

              <p className="mb-[34px] max-w-[500px] text-[18.5px] text-[#C3C3CC] [text-wrap:pretty]">
                DevForge keeps your work, your decisions and your delivery
                history together, so context stops going missing somewhere
                between the board and production.
              </p>

              <div className="flex flex-wrap items-start gap-3">
                <TryDemoButton
                  onStarted={onDemoStarted}
                  className={btnSolidOnNight}
                  tone="night"
                />
                <a
                  href="/register"
                  onClick={inApp(onRegister)}
                  className={btnOnNight}
                >
                  Create a workspace
                </a>
                <a href="#product" className={btnOnNight}>
                  See how it works
                  <ArrowUpRight />
                </a>
              </div>
            </div>

            <ActivityCard />
          </header>
        </div>
      </div>

      {/* Product tour */}
      <section id="product" className="lp-grad py-[84px] sm:py-[120px]">
        <div className="lp-wrap lp-rails">
          <Reveal className="mb-16 grid items-start gap-5 md:grid-cols-2 md:gap-0">
            <h2
              className={`${DISPLAY} max-w-[520px] text-[clamp(30px,3.8vw,48px)] leading-[1.04] [text-wrap:balance] md:pr-10`}
            >
              Built for teams that need to know what happened, and{" "}
              <em>why</em>.
            </h2>
            <div className="max-w-[480px] md:border-l md:border-[var(--lp-line)] md:py-1.5 md:pl-10">
              <p className="mb-6 text-[16.5px] text-ink-secondary [text-wrap:pretty]">
                Plan work on a board, move it along a workflow, and keep a
                history that names the person behind every comment and
                change.
              </p>
              <a
                href="/register"
                onClick={inApp(onRegister)}
                className={btnOnPage}
              >
                Create a workspace
              </a>
            </div>
          </Reveal>

          <Reveal>
            <ProductTour />
          </Reveal>

          <p className="mt-6 text-sm text-ink-muted">
            Screens are the real app with made-up data.
          </p>
        </div>
      </section>

      {/* Foundations */}
      <section className="bg-page py-[84px] sm:py-[120px]">
        <div className="lp-wrap lp-rails">
          <Reveal className="mx-auto mb-16 max-w-[700px] text-center">
            <h2
              className={`${DISPLAY} mb-4 text-[clamp(30px,3.6vw,46px)] leading-[1.04] [text-wrap:balance]`}
            >
              Small, careful foundations
            </h2>
            <p className="text-ink-secondary [text-wrap:pretty]">
              What is in the product today, stated plainly.
            </p>
          </Reveal>

          <Reveal className="lp-stagger grid border-y border-[var(--lp-line)] md:grid-cols-3">
            {STATS.map((stat, index) => (
              <div
                key={stat.value + stat.unit}
                style={{ "--i": index } as React.CSSProperties}
                className={`px-6 pb-10 pt-11 md:px-10 ${
                  index > 0
                    ? "border-t border-[var(--lp-line)] md:border-l md:border-t-0"
                    : ""
                }`}
              >
                <b
                  className={`${DISPLAY} block text-[54px] leading-none`}
                >
                  {stat.value}
                  {stat.unit && (
                    <span className="italic text-accent">{stat.unit}</span>
                  )}
                </b>
                <p className="mt-3.5 max-w-[260px] text-[15px] text-ink-secondary">
                  {stat.text}
                </p>
              </div>
            ))}
          </Reveal>
        </div>
      </section>

      <ScrollStatement />

      {/* Roadmap */}
      <section id="roadmap" className="bg-page pb-[84px] sm:pb-[120px]">
        <div className="lp-wrap">
          <Reveal className="relative overflow-hidden rounded-[26px] bg-[#1E1E2A] px-[26px] py-12 text-[#EDEDF3] sm:rounded-[36px] sm:px-14 sm:pb-16 sm:pt-[70px]">
            <h2
              className={`${DISPLAY} mb-3.5 max-w-[560px] text-[clamp(30px,3.6vw,46px)] leading-[1.04] [text-wrap:balance]`}
            >
              One line from the first ticket to the{" "}
              <em className="text-[#7ED1A6]">last deploy</em>.
            </h2>
            <p className="max-w-[500px] text-[#C3C3CC]">
              Work is live today. The rest of the line already exists in the
              API and is on its way to the screen.
            </p>

            <ol className="relative mt-12 grid list-none gap-[30px] p-0 sm:mt-[84px] md:grid-cols-5 md:gap-5">
              <svg
                viewBox="0 0 1000 4"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="lp-thread-line pointer-events-none absolute left-0 top-[6px] hidden h-1 w-full overflow-visible md:block"
              >
                <line x1="0" y1="2" x2="1000" y2="2" stroke="rgb(255 255 255 / 0.18)" />
                <line x1="0" y1="2" x2="190" y2="2" stroke="#7ED1A6" />
              </svg>

              {THREAD.map((step) => (
                <li
                  key={step.name}
                  className="grid grid-cols-[15px_1fr] gap-x-[18px] md:block"
                >
                  <span
                    aria-hidden="true"
                    className={`relative z-[2] mt-1.5 block h-[15px] w-[15px] rounded-full border md:mb-14 md:mt-0 ${
                      step.live
                        ? "border-[#7ED1A6] bg-[#7ED1A6] shadow-[0_0_0_6px_rgb(126_209_166/0.16)]"
                        : "border-[#70707D] bg-[#1E1E2A]"
                    }`}
                  />
                  <div>
                    <strong
                      className={`${DISPLAY} mb-2 block text-[24px] leading-[1.15]`}
                    >
                      {step.name}
                    </strong>
                    <p className="mb-4 text-sm leading-[1.5] text-[#C3C3CC]">
                      {step.text}
                    </p>
                    <span
                      className={`inline-block rounded-lg border px-[9px] py-1 font-mono text-xs font-medium ${
                        step.live
                          ? "border-[#7ED1A6] text-[#7ED1A6]"
                          : "border-white/[0.28] text-[#C3C3CC]"
                      }`}
                    >
                      {step.live ? "Available now" : "API ready"}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </Reveal>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="bg-page pb-[100px]">
        <div className="lp-wrap lp-rails">
          <Reveal className="mx-auto mb-10 max-w-[700px] text-center">
            <h2
              className={`${DISPLAY} text-[clamp(30px,3.6vw,46px)] leading-[1.04]`}
            >
              Straight answers
            </h2>
          </Reveal>

          <div className="lp-faq mx-auto max-w-[840px] border-t border-[var(--lp-line)]">
            {FAQ.map((item) => (
              <details
                key={item.q}
                className="border-b border-[var(--lp-line)]"
              >
                <summary
                  className={`${DISPLAY} flex cursor-pointer items-center justify-between gap-5 py-6 text-[22px] leading-tight`}
                >
                  {item.q}
                </summary>
                <p className="max-w-[680px] pb-[26px] pr-10 text-ink-secondary [text-wrap:pretty]">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing band */}
      <section className="bg-page pb-[100px]">
        <div className="lp-wrap">
          <Reveal className="lp-grad rounded-[26px] px-6 py-[72px] text-center sm:rounded-[36px] sm:px-10 sm:py-[100px]">
            <h2
              className={`${DISPLAY} mb-4 text-[clamp(34px,4.2vw,56px)] leading-none [text-wrap:balance]`}
            >
              Start with a <em>workspace</em>.
            </h2>
            <p className="mb-8 text-ink-secondary">
              Nothing is charged today, and there is no billing in the
              product.
            </p>
            <div className="flex flex-wrap items-start justify-center gap-3">
              <TryDemoButton
                onStarted={onDemoStarted}
                className={btnSolidOnPage}
              />
              <a
                href="/register"
                onClick={inApp(onRegister)}
                className={btnOnPage}
              >
                Create a workspace
              </a>
              <a href="/docs" className={btnOnPage}>
                Browse the API docs
              </a>
            </div>
          </Reveal>
        </div>
      </section>

      <footer className="border-t border-[var(--lp-line)] bg-page">
        <div className="lp-wrap flex flex-wrap items-center justify-between gap-4 pb-12 pt-9 text-sm text-ink-muted">
          <a
            href="/"
            className="flex items-center gap-2.5 font-display text-[26px] text-ink"
          >
            <BrandMark className="h-6 w-6 text-accent" />
            DevForge
          </a>

          <span>Screens shown use made-up data.</span>

          <div className="flex flex-wrap items-center gap-[26px]">
            <a href="/docs" className="hover:text-ink">
              API docs
            </a>
            <a
              href="/sign-in"
              onClick={inApp(onSignIn)}
              className="hover:text-ink"
            >
              Sign in
            </a>

            <div
              role="group"
              aria-label="Theme"
              className="flex rounded-full border border-line bg-subtle p-0.5 text-xs"
            >
              {THEME_MODES.map((item) => (
                <button
                  key={item.mode}
                  type="button"
                  aria-pressed={mode === item.mode}
                  onClick={() => setMode(item.mode)}
                  className={`rounded-full px-3 py-1 transition ${
                    mode === item.mode
                      ? "bg-card text-ink shadow-xs"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
