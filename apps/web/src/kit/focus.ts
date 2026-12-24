/**
 * Keeps the keyboard where the work is. When the thing that has the focus goes away after an action (a question answered,
 * a line ticked, a form in place closed), browsers drop the focus to the top of the page. This hands it to whatever stands
 * there now: the next row, the word that took the place of a button, or else what is around it.
 *
 * App calls it once for every page and dialog, so a row or a form that goes away needs no code of its own.
 * Where a better place is known, such as the heading of the next step, put `data-takes-focus` on that element.
 * Nothing that is typed in gets the focus this way, because that would open the keyboard of a phone. Use autoFocus for that.
 */
import { useEffect } from "react";

/** What lies on top of the page and goes away as a whole. Closing it leads back to what had the focus below. */
const LAYER = "dialog, [popover], [data-messages]";

interface Focused {
  element: Element;
  layer: Element;
  /** Everything around it, from the inside out, and its number among its neighbours there. */
  place: { parent: Element; at: number }[];
}

const isShown = (element: Element): boolean => element.isConnected && element.closest("dialog:not([open])") === null && (element.checkVisibility?.() ?? true);
const isOpen = (layer: Element): boolean => isShown(layer) && layer.childElementCount > 0;

function placeOf(element: Element): Focused["place"] {
  const place: Focused["place"] = [];
  for (let child = element; child.parentElement; child = child.parentElement) place.push({ parent: child.parentElement, at: [...child.parentElement.children].indexOf(child) });
  return place;
}

/** What stands where the lost thing was. */
function successorOf({ layer, place }: Focused): Element | null {
  const marked = layer.querySelector("[data-takes-focus]");
  if (marked) return marked;
  const around = place.find(({ parent }) => isShown(parent));
  const main = document.querySelector("main");
  if (!around || (main && around.parent.contains(main))) return main;
  const beside = [...around.parent.children].map((child, at) => ({ child, at })).filter(({ child }) => child instanceof HTMLElement && !child.hidden && isShown(child));
  return (beside.find(({ at }) => at >= around.at) ?? beside.at(-1))?.child ?? around.parent;
}

function give(element: Element): void {
  if (!(element instanceof HTMLElement)) return;
  if (!element.matches("a[href], button, input, select, textarea, summary, [tabindex]")) {
    element.tabIndex = -1;
    // Only for now. Later a press on it is a press on nothing again.
    element.addEventListener("blur", () => element.removeAttribute("tabindex"), { once: true });
  }
  element.focus({ preventScroll: true });
}

export function useKeptFocus(): void {
  useEffect(() => {
    // The last one of the page and of everything on top of it, the newest at the end.
    let trail: Focused[] = [];
    let current: Element | null = null;

    const remember = (element: Element): void => {
      const layer = element.closest(LAYER) ?? document.body;
      trail = [...trail.filter((other) => other.layer !== layer && other.layer.isConnected), { element, layer, place: placeOf(element) }];
      current = element;
    };
    const onFocus = (event: FocusEvent): void => remember(event.target as Element);
    // A press on an empty spot gives the focus up on purpose. Then nothing is to be kept.
    const onBlur = ({ target }: FocusEvent): void => queueMicrotask(() => {
      if (document.activeElement === document.body && isShown(target as Element)) current = null;
    });
    const look = (): void => {
      const active = document.activeElement;
      // Its neighbours may have changed, and so has its place.
      if (active && active !== document.body) return active === current ? remember(active) : undefined;
      if (!current || isShown(current)) return undefined;
      const last = trail.findLast(({ layer }) => isOpen(layer));
      const next = last && (isShown(last.element) ? last.element : successorOf(last));
      if (next) give(next);
      return undefined;
    };
    const changes = new MutationObserver(look);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    changes.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
      changes.disconnect();
    };
  }, []);
}
