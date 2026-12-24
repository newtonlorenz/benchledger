/** What was opened last on this device, and where the keyboard goes when something is opened from the search. */
import { useEffect } from "react";
import { useLocation } from "wouter";

const KEY = "benchledger-opened";
const PAGES = /^\/(?:projects|stock|machines)\/([^/]+)/u;
const NOT_THINGS = new Set(["count", "labels", "what-worked"]);

/** Slugs of projects and codes of items, newest first. */
export function readOpened(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.map(String) : [];
  } catch {
    return [];
  }
}

export function useRememberOpened(): void {
  const [path] = useLocation();
  useEffect(() => {
    const thing = PAGES.exec(path)?.[1];
    if (thing && !NOT_THINGS.has(thing)) localStorage.setItem(KEY, JSON.stringify([thing, ...readOpened().filter((other) => other !== thing)].slice(0, 12)));
  }, [path]);
}

/** Pages mark what an address opens with `data-opened`. Otherwise its row in the list is the place. It may take a moment to arrive. */
export function focusOpened(): void {
  const main = document.getElementById("main");
  if (!main) return;
  main.focus({ preventScroll: true });
  const until = performance.now() + 3000;
  const look = (): void => {
    // Somebody who already went on is left alone.
    if (document.activeElement !== main) return;
    const opened = main.querySelector<HTMLElement>("[data-opened]") ?? main.querySelector<HTMLElement>("li[aria-current=true], :is(li, article)[data-open]");
    if (opened) {
      opened.tabIndex = -1;
      opened.focus({ preventScroll: true });
    } else if (performance.now() < until) window.setTimeout(look, 60);
  };
  look();
}
