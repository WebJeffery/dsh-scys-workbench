import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
export function AssistantSplitView({
  open,
  maximized,
  width,
  onWidthChange,
  children,
  assistant,
}: {
  open: boolean;
  maximized: boolean;
  width: number;
  onWidthChange(width: number): unknown;
  children: ReactNode;
  assistant: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null),
    [size, setSize] = useState(1000),
    [dragWidth, setDragWidth] = useState<number | null>(null),
    drag = useRef<{ start: number; width: number; next: number } | null>(null);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize(entry.contentRect.width),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const max = Math.max(320, Math.min(size * 0.6, size - 360)),
    pixels = Math.min(max, Math.max(320, (dragWidth ?? width) * size));
  const mobile = size < 760;
  function change(value: number) {
    const clamped = Math.min(max, Math.max(320, value)) / size;
    setDragWidth(clamped);
    return clamped;
  }
  useEffect(() => {
    setDragWidth(null);
  }, [width]);
  return (
    <div
      className="scys-split"
      ref={root}
      data-open={open}
      data-maximized={maximized}
      data-mobile={mobile}
      style={{ "--scys-assistant-width": pixels + "px" } as React.CSSProperties}
    >
      <div className="scys-reading-pane" hidden={open && (maximized || mobile)}>
        {children}
      </div>
      {open && (
        <>
          <div
            className="scys-resize"
            role="separator"
            aria-label="调整阅读区和 AI 助手宽度"
            aria-orientation="vertical"
            aria-valuenow={Math.round(pixels)}
            aria-valuemin={320}
            aria-valuemax={Math.round(max)}
            tabIndex={0}
            hidden={maximized || mobile}
            onKeyDown={(event) => {
              let value = pixels;
              if (event.key === "ArrowLeft") value += 20;
              else if (event.key === "ArrowRight") value -= 20;
              else if (event.key === "Home") value = 320;
              else if (event.key === "End") value = max;
              else return;
              event.preventDefault();
              void onWidthChange(change(value));
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {
                start: event.clientX,
                width: pixels,
                next: pixels / size,
              };
              event.preventDefault();
            }}
            onPointerMove={(event) => {
              if (!drag.current) return;
              drag.current.next = change(
                drag.current.width + drag.current.start - event.clientX,
              );
            }}
            onPointerUp={(event) => {
              if (!drag.current) return;
              const ratio = drag.current.next;
              drag.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
              void onWidthChange(ratio);
            }}
            onPointerCancel={() => {
              drag.current = null;
              setDragWidth(null);
            }}
          />
          <aside className="scys-assistant-pane">{assistant}</aside>
        </>
      )}
    </div>
  );
}
