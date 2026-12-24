/** Small choices kept on this device: the last place used, how the list is grouped, the label size, a list that is not saved yet. */
import { useState } from "react";

const keyOf = (name: string): string => `benchledger.stock.${name}`;

/** Where something was put last. Offered to tap, never filled in. */
export const LAST_PLACE = "place";

function read(from: () => Storage, name: string): string | null {
  try {
    return from().getItem(keyOf(name));
  } catch {
    // Private windows may refuse. Nothing important lives here.
    return null;
  }
}
function write(to: () => Storage, name: string, value: string): void {
  try {
    to().setItem(keyOf(name), value);
  } catch {
    /* Same as above: the choice is simply made again next time. */
  }
}

export const recall = (name: string): string | null => read(() => localStorage, name);
export const remember = (name: string, value: string): void => write(() => localStorage, name, value);

/** Kept in this tab only, through a reload and a dialog closed by accident. */
export const unfinished = {
  read: (name: string): string | null => read(() => sessionStorage, name),
  keep: (name: string, value: string): void => write(() => sessionStorage, name, value)
};

/** A choice from a fixed list that is still made the next time the screen opens. */
export function useRemembered<T extends string>(name: string, options: readonly T[], fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => options.find((option) => option === recall(name)) ?? fallback);
  return [value, (next) => {
    remember(name, next);
    setValue(next);
  }];
}
