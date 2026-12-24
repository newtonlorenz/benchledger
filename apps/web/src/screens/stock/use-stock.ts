/** All stock, loaded once and shared by every part of this area. */
import { useMemo, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import type { ArrivingLine, Item } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { say } from "../../kit/index.js";
import { placesOf } from "./find.js";
import type { Place } from "./find.js";

const NONE: readonly Item[] = [];
const NOTHING: readonly ArrivingLine[] = [];

export function useStock() {
  const query = useOp("find_stock", { limit: 5000 });
  const items = query.data?.results[0]?.items ?? NONE;
  const arriving = query.data?.results[0]?.onOrder ?? NOTHING;
  const places = useMemo(() => placesOf(items), [items]);
  return { items, places, /** Ordered and still to come, also what was never in stock. */ arriving, loaded: Boolean(query.data), error: query.error, retry: () => void query.refetch() };
}
export type Stock = { items: readonly Item[]; places: readonly Place[] };

/** Follows a media query. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => window.matchMedia(query).matches
  );
}
/** Room for the list and one item beside each other. */
export const WIDE = "(min-width: 74rem)";

/** What was saved, and whatever else the workshop has to say about it. */
export const told = (own: string, notes: readonly string[]): string => [own, ...notes.slice(0, 2).map((note) => say.forPeople([note]).replace(/\.$/u, ""))].join(". ");

/** After adding: the whole list, with the new ones marked, so no filter or search hides them. Elsewhere you stay where you are. */
export function useShowAdded(): (things: readonly { id: string }[]) => void {
  const [path, go] = useLocation();
  return (things) => {
    if (/^\/stock(?:\/I-\d+)?$/iu.test(path)) go(`/stock?new=${things.map((item) => item.id).join(",")}`, { replace: path === "/stock" });
  };
}

/** What the button says that asks for a place for each of these. */
export const askWhere = (things: number): string => (things === 1 ? "Say where it is" : "Say where they are");
/** Asks for a place for each of these, over the stock list. */
export const putAwayHref = (things: readonly { id: string }[]): string => `/stock?put=${things.map((item) => item.id).join(",")}`;
