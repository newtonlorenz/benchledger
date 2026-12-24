/** Which dialog is on top. While one is open the browser makes everything outside it deaf, so a message has to live inside it to be pressed. */
import { useEffect, useSyncExternalStore } from "react";
import type { RefObject } from "react";

let stack: readonly HTMLDialogElement[] = [];
let openings = 0;
const listeners = new Set<() => void>();
const change = (next: readonly HTMLDialogElement[]): void => {
  stack = next;
  for (const listener of listeners) listener();
};

/** Keeps a dialog element open or closed. `onOpen` runs once each time it has just opened. */
export function useModal(ref: RefObject<HTMLDialogElement | null>, open: boolean, onOpen?: (dialog: HTMLDialogElement) => void): void {
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (!open) {
      if (dialog.open) dialog.close();
      return undefined;
    }
    if (!dialog.open) {
      dialog.showModal();
      openings += 1;
      onOpen?.(dialog);
    }
    change([...stack.filter((other) => other !== dialog), dialog]);
    return () => change(stack.filter((other) => other !== dialog));
    // Opening is what counts. What to do then may be a new function on every render.
  }, [open]);
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The dialog on top, or null when there is none. */
export const useTopDialog = (): HTMLDialogElement | null => useSyncExternalStore(subscribe, () => stack.at(-1) ?? null);

/** Goes up by one whenever a dialog opens. */
export const useOpenings = (): number => useSyncExternalStore(subscribe, () => openings);
