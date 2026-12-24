/** How far down each page was. Going back shows what you left. Every other page starts at the top. */
import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useSearch } from "wouter";
import { pageOf, placeOf } from "../kit/place.js";

/** Kept by address, for as long as the app stays open. */
const left = new Map<string, number>();
const address = (): string => window.location.pathname + window.location.search;
let settling = false;

/** Whoever presses a tab goes on looking at the tabs. */
const tabsInView = (): boolean => [...document.querySelectorAll("main [data-tabs]")].some((tabs) => tabs.getBoundingClientRect().bottom > 0);

export function useKeptScroll(): void {
  const [path] = useLocation();
  const search = useSearch();
  const place = placeOf(path, search);
  const page = pageOf(path, search);
  const last = useRef({ place, page, address: address() });
  const travelled = useRef(false);

  useEffect(() => {
    // Skipping to the content also ends up here, without going anywhere.
    const onTravel = (): void => void (travelled.current = address() !== last.current.address);
    const onScroll = (): void => void (settling || left.set(address(), window.scrollY));
    // Before the router hears of it, because drawing the page is when this is needed.
    window.addEventListener("popstate", onTravel, { capture: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("popstate", onTravel, { capture: true });
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  // A row that an address names scrolls itself into view, and does so after this.
  useLayoutEffect(() => {
    const from = last.current;
    last.current = { place, page, address: address() };
    const byHistory = travelled.current;
    travelled.current = false;
    if (!byHistory && (from.page === page || (from.place === place && tabsInView()))) return undefined;
    // The link up is a way back too: from an item to its list, or on a phone from the parts to the project.
    if (byHistory || from.page.startsWith(`${page}/`)) return settle(left.get(address()) ?? 0);
    window.scrollTo(0, 0);
    return undefined;
  }, [path, search, place, page]);
}

const HANDS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Long lists draw themselves bit by bit, so a place far down is reached in steps. Anybody who scrolls meanwhile wins. */
function settle(y: number): () => void {
  const until = performance.now() + 2000;
  let frame = 0;
  const stop = (): void => {
    cancelAnimationFrame(frame);
    settling = false;
    for (const kind of HANDS) window.removeEventListener(kind, stop);
  };
  const reach = (): void => {
    window.scrollTo(0, y);
    if (window.scrollY >= y - 1 || performance.now() > until) return stop();
    frame = requestAnimationFrame(reach);
  };
  settling = true;
  for (const kind of HANDS) window.addEventListener(kind, stop, { passive: true });
  reach();
  return stop;
}
