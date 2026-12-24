/** Keeps every open screen current while assistants and other devices make changes. */
import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";

let connected = true;
const watchers = new Set<() => void>();
const subscribe = (watch: () => void): (() => void) => {
  watchers.add(watch);
  return () => watchers.delete(watch);
};

export const useConnected = (): boolean => useSyncExternalStore(subscribe, () => connected);

/** How often each file was read by the workshop while this page was open. */
const reads = new Map<string, number>();
/** Changes when the workshop has read a file. Only then is there a picture of it, a moment after the file is here. */
export const useReads = (file: string | null): number => useSyncExternalStore(subscribe, () => (file === null ? 0 : (reads.get(file) ?? 0)));

function noteReads(data: unknown): void {
  let event: { op?: string; refs?: string[] };
  try {
    event = JSON.parse(String(data)) as typeof event;
  } catch {
    return;
  }
  if (event.op !== "file_analysis") return;
  for (const file of event.refs ?? []) reads.set(file, (reads.get(file) ?? 0) + 1);
  for (const watch of watchers) watch();
}

export function useLiveUpdates(enabled: boolean): void {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let source: EventSource | undefined;
    let refresh: number | undefined;
    let lost: number | undefined;
    let before = false;
    const stale = (): void => {
      window.clearTimeout(refresh);
      refresh = window.setTimeout(() => void client.invalidateQueries(), 120);
    };
    const settle = (up: boolean): void => {
      if (connected === up) return;
      connected = up;
      for (const watch of watchers) watch();
    };
    const open = (): void => {
      source?.close();
      source = new EventSource("/api/events");
      source.onopen = () => {
        window.clearTimeout(lost);
        lost = undefined;
        // Whatever changed while the line was down was never announced.
        if (before) stale();
        before = true;
        settle(true);
      };
      source.addEventListener("change", (event) => {
        noteReads((event as MessageEvent).data);
        stale();
      });
      source.onerror = () => {
        // A short blip is not worth mentioning. The browser tries every few seconds, and only the first try starts the clock.
        lost ??= window.setTimeout(() => settle(false), 4000);
        if (source?.readyState === EventSource.CLOSED) window.setTimeout(open, 5000);
      };
    };
    const onVisible = (): void => {
      if (document.visibilityState === "visible" && source?.readyState === EventSource.CLOSED) open();
    };
    open();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(refresh);
      window.clearTimeout(lost);
      document.removeEventListener("visibilitychange", onVisible);
      source?.close();
    };
  }, [client, enabled]);
}
