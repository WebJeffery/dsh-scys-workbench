import React from "react";
import { ChevronDown, ListTree } from "lucide-react";

interface Chapter {
  heading: HTMLElement;
  label: string;
  level: number;
}

function scrollOffset(target: HTMLElement) {
  return Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
}

export function jumpToReaderTarget(viewport: HTMLElement, target: HTMLElement) {
  const top = viewport.scrollTop + target.getBoundingClientRect().top
    - viewport.getBoundingClientRect().top - scrollOffset(target);
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  viewport.scrollTo({ top });
}

export function useReaderOutline(
  body: React.RefObject<HTMLDivElement | null>,
  viewport: React.RefObject<HTMLDivElement | null>,
  content: React.ReactNode,
) {
  const [chapters, setChapters] = React.useState<Chapter[]>([]);
  const [active, setActive] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    const root = body.current;
    const scroll = viewport.current;
    if (!root || !scroll) return;

    const headings = Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"))
      .map((heading) => ({
        heading,
        label: heading.textContent?.replace(/\s+/g, " ").trim() || "",
        level: Number(heading.tagName[1]),
      }))
      .filter(({ label }) => label);
    setChapters(headings);
    if (!headings.length) {
      setActive(null);
      return;
    }

    let frame = 0;
    const update = () => {
      frame = 0;
      const readingLine = scroll.getBoundingClientRect().top
        + scrollOffset(headings[0].heading) + 6;
      let current: HTMLElement | null = null;
      for (const { heading } of headings) {
        if (heading.getBoundingClientRect().top > readingLine) break;
        current = heading;
      }
      setActive(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(scroll);
    resize.observe(root);
    scroll.addEventListener("scroll", schedule, { passive: true });
    update();
    return () => {
      scroll.removeEventListener("scroll", schedule);
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [body, viewport, content]);
  return { chapters, active };
}

export function ReaderOutline({ chapters, active, onJump }: {
  chapters: Chapter[];
  active: HTMLElement | null;
  onJump: (heading: HTMLElement) => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const list = React.useRef<HTMLElement>(null);
  const toggle = React.useRef<HTMLButtonElement>(null);
  const listId = React.useId();
  const baseLevel = Math.min(...chapters.map(({ level }) => level));

  React.useLayoutEffect(() => {
    const nav = list.current;
    if (!nav?.clientHeight) return;
    if (!active) {
      nav.scrollTop = 0;
      return;
    }
    const current = nav.querySelector('[aria-current="location"]');
    if (!current) return;
    const entry = current.getBoundingClientRect();
    const bounds = nav.getBoundingClientRect();
    if (entry.top < bounds.top) nav.scrollTop += entry.top - bounds.top;
    else if (entry.bottom > bounds.bottom) nav.scrollTop += entry.bottom - bounds.bottom;
  }, [active, expanded]);

  return (
    <aside
      className="scys-reader-outline"
      data-expanded={expanded}
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded) {
          setExpanded(false);
          toggle.current?.focus();
        }
      }}
    >
      <div className="scys-outline-title"><ListTree size={16} aria-hidden="true" />目录</div>
      <button
        ref={toggle}
        className="scys-outline-toggle"
        type="button"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded(!expanded)}
      >
        <ListTree size={16} aria-hidden="true" />目录
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <nav ref={list} id={listId} aria-label="文章目录">
        {chapters.map(({ heading, label, level }, index) => (
          <button
            key={index}
            type="button"
            title={label}
            aria-current={active === heading ? "location" : undefined}
            style={{ "--scys-outline-indent": Math.min(level - baseLevel, 3) } as React.CSSProperties}
            onClick={() => {
              setExpanded(false);
              onJump(heading);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
    </aside>
  );
}
