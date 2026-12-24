/** What has been ticked off, and how many were picked up. Survives a phone that falls asleep between two aisles. */
import { useCallback, useState } from "react";
import { readAmount } from "../../flows/stock-units.js";

/** The amount as it was typed, by purchase. */
export type Ticked = Readonly<Record<string, string>>;
export type ChangeTicked = (next: (now: Ticked) => Ticked) => void;
const PLACE = "benchledger:ticked";

/** Null for what is not an amount. Nobody buys zero of something. */
export const amountIn = (typed: string, unit: string): number | null => readAmount(typed, unit) || null;

function remembered(): Ticked {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(PLACE) ?? "{}");
    return kept && typeof kept === "object" ? (kept as Ticked) : {};
  } catch {
    return {};
  }
}

export function useTicked(): [ticked: Ticked, change: ChangeTicked] {
  const [ticked, setTicked] = useState(remembered);
  const change = useCallback<ChangeTicked>((next) => setTicked((now) => {
    const changed = next(now);
    try {
      localStorage.setItem(PLACE, JSON.stringify(changed));
    } catch {
      // Private windows may refuse. The ticks then last as long as the page.
    }
    return changed;
  }), []);
  return [ticked, change];
}

export const without = (ticked: Ticked, keys: readonly string[]): Ticked => (keys.length === 0 ? ticked : Object.fromEntries(Object.entries(ticked).filter(([key]) => !keys.includes(key))));
