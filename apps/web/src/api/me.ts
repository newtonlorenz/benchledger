/** Who sits at this browser. The name is kept here and signs what is changed from here. */
import { useSyncExternalStore } from "react";
import type { Actor } from "@benchledger/core/contract";

const KEY = "benchledger-name";
const watchers = new Set<() => void>();
const watch = (changed: () => void): (() => void) => {
  watchers.add(changed);
  return () => watchers.delete(changed);
};

export const readMe = (): string => localStorage.getItem(KEY) ?? "";

export function saveMe(name: string): void {
  if (name.trim()) localStorage.setItem(KEY, name.trim());
  else localStorage.removeItem(KEY);
  for (const changed of watchers) changed();
}

export const useMe = (): string => useSyncExternalStore(watch, readMe);

/** Whoever has not given a name is "You" to the server as well. */
export const isMe = (actor: Actor, me: string): boolean => actor.kind === "person" && (actor.name === "You" || actor.name === me);

/** Headers carry plain letters only, and people have names like Zoë. */
export const signature = (): Record<string, string> => (readMe() ? { "X-BenchLedger-Name": encodeURIComponent(readMe()) } : {});
