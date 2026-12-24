/** Moving through a build without looking closely: arrow keys, a page turner, or a swipe with the back of a hand. */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";

interface Moves {
  forward: (() => void) | null;
  back: (() => void) | null;
}

const TYPING = "input:not([type=checkbox]), textarea, select, dialog";
const SLOP = 12;

export function useMoves(frame: RefObject<HTMLElement | null>, moves: Moves): void {
  const latest = useRef(moves);
  useEffect(() => {
    latest.current = moves;
  });

  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      const { key, target } = event;
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (target instanceof Element && target.closest(TYPING))) return;
      const page = document.documentElement;
      // A long step is read to its end first.
      if (key === "PageDown" && page.scrollHeight - page.clientHeight - page.scrollTop > 8) return;
      if (key === "PageUp" && page.scrollTop > 8) return;
      const move = key === "ArrowRight" || key === "PageDown" ? latest.current.forward : key === "ArrowLeft" || key === "PageUp" ? latest.current.back : null;
      if (!move) return;
      event.preventDefault();
      move();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let from: { id: number; x: number; y: number; sideways: boolean } | null = null;
    const settle = (): void => {
      from = null;
      delete element.dataset.dragging;
      element.style.removeProperty("--drag");
    };
    const down = (event: PointerEvent): void => {
      if (event.pointerType === "mouse" || !event.isPrimary || (event.target as Element).closest("header, footer, pre, dialog")) return;
      from = { id: event.pointerId, x: event.clientX, y: event.clientY, sideways: false };
    };
    const drag = (event: PointerEvent): void => {
      if (event.pointerId !== from?.id) return;
      const across = event.clientX - from.x;
      if (!from.sideways) {
        if (Math.abs(across) < SLOP) return;
        if (Math.abs(across) < Math.abs(event.clientY - from.y) * 1.5) return settle();
        from.sideways = true;
        element.dataset.dragging = "";
      }
      // Pulling where there is nothing gives a little, and springs back.
      const free = across < 0 ? latest.current.forward : latest.current.back;
      element.style.setProperty("--drag", `${free ? across : across / 6}px`);
    };
    const up = (event: PointerEvent): void => {
      if (event.pointerId !== from?.id) return;
      const across = from.sideways ? event.clientX - from.x : 0;
      settle();
      if (Math.abs(across) < Math.min(80, window.innerWidth / 5)) return;
      (across < 0 ? latest.current.forward : latest.current.back)?.();
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", drag);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", settle);
    return () => {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", drag);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", settle);
    };
  }, [frame]);
}
