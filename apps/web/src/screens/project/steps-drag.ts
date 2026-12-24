/** Dragging one row of a list to another place. The others make room for it as it passes. */
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as Press, RefObject } from "react";

interface Drag {
  at: number;
  pointer: number;
  /** Where the pointer took it, and where it is now, both on the page and not in the window. */
  from: number;
  now: number;
  rows: readonly { top: number; height: number }[];
}

/** How close to the edge of the window the page begins to scroll. */
const EDGE = 90;

export function useDragging(list: RefObject<HTMLElement | null>, onDrop: (at: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const inWindow = useRef(0);
  const dragging = drag !== null;

  useEffect(() => {
    if (!dragging) return;
    const cancel = (event: KeyboardEvent): void => void (event.key === "Escape" && setDrag(null));
    let frame = 0;
    const follow = (): void => {
      const y = inWindow.current;
      const by = y < EDGE ? y - EDGE : y > window.innerHeight - EDGE ? y - window.innerHeight + EDGE : 0;
      if (by) {
        window.scrollBy(0, by / 6);
        setDrag((last) => last && { ...last, now: inWindow.current + window.scrollY });
      }
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    window.addEventListener("keydown", cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", cancel);
    };
  }, [dragging]);

  const held = drag?.rows[drag.at];
  const last = drag?.rows.at(-1);
  // It never leaves the list.
  const by = drag && held && last ? Math.max(drag.rows[0]!.top - held.top, Math.min(last.top + last.height - held.top - held.height, drag.now - drag.from)) : 0;
  const middle = (row: { top: number; height: number }): number => row.top + row.height / 2;
  /** Which place it has now. */
  const to = drag && held ? drag.rows.filter((row, at) => at !== drag.at && middle(row) < middle(held) + by + (at > drag.at ? held.height / 2 : -held.height / 2)).length : -1;
  const shift = (at: number): number => (!drag || !held ? 0 : at > drag.at && at <= to ? -held.height : at < drag.at && at >= to ? held.height : 0);
  const mine = (event: Press): boolean => event.pointerId === drag?.pointer;
  return {
    rowStyle: (at: number): { "data-held"?: true; style?: CSSProperties } =>
      drag?.at === at ? { "data-held": true, style: { translate: `0 ${by}px` } } : shift(at) ? { style: { translate: `0 ${shift(at)}px` } } : {},
    grip: (at: number) => ({
      onPointerDown: (event: Press<HTMLElement>): void => {
        if (event.button !== 0 || drag) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        inWindow.current = event.clientY;
        const y = event.clientY + window.scrollY;
        const rows = [...(list.current?.children ?? [])].map((row) => row.getBoundingClientRect()).map(({ top, height }) => ({ top: top + window.scrollY, height }));
        setDrag({ at, pointer: event.pointerId, from: y, now: y, rows });
      },
      onPointerMove: (event: Press): void => {
        if (!mine(event)) return;
        inWindow.current = event.clientY;
        setDrag((last) => last && { ...last, now: event.clientY + window.scrollY });
      },
      onPointerUp: (event: Press): void => {
        if (!mine(event)) return;
        if (to !== at) onDrop(at, to);
        setDrag(null);
      },
      onLostPointerCapture: (event: Press): void => void (mine(event) && setDrag(null))
    })
  };
}
