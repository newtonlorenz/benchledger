import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Cover } from "../kit/index.js";
import { useConnected, useLiveUpdates } from "./live.js";

/** A line to the workshop that a test can cut. */
class Line {
  static CLOSED = 2;
  static now: Line;
  readyState = 1;
  onopen?: () => void;
  onerror?: () => void;
  constructor() {
    Line.now = this;
  }
  heard?: (event: { data: string }) => void;
  addEventListener(_: string, heard: (event: { data: string }) => void): void {
    this.heard = heard;
  }
  close(): void {}
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", Line);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function listen() {
  const client = new QueryClient();
  const refreshed = vi.spyOn(client, "invalidateQueries");
  const { result } = renderHook(() => {
    useLiveUpdates(true);
    return useConnected();
  }, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  act(() => Line.now.onopen!());
  return { result, refreshed };
}

it("says that it is not connected although the browser keeps trying every two seconds", () => {
  const { result } = listen();
  for (let tries = 0; tries < 3; tries += 1) act(() => {
    Line.now.onerror!();
    vi.advanceTimersByTime(2000);
  });
  expect(result.current).toBe(false);
  act(() => Line.now.onopen!());
  expect(result.current).toBe(true);
});

it("reads everything again after a break too short to mention", () => {
  const { result, refreshed } = listen();
  act(() => vi.advanceTimersByTime(500));
  expect(refreshed).not.toHaveBeenCalled();
  act(() => Line.now.onerror!());
  act(() => Line.now.onopen!());
  act(() => vi.advanceTimersByTime(500));
  expect(result.current).toBe(true);
  expect(refreshed).toHaveBeenCalledTimes(1);
});

it("asks for a picture again once the workshop has drawn it", () => {
  listen();
  const { container } = render(<Cover id="F-7" name="Lamp" />);
  const picture = (): HTMLImageElement | null => container.querySelector("img");
  fireEvent.error(picture()!);
  expect(picture()).toBeNull();
  // Another file, and another kind of change, say nothing about this one.
  act(() => Line.now.heard!({ data: JSON.stringify({ op: "file_analysis", refs: ["F-8"] }) }));
  act(() => Line.now.heard!({ data: JSON.stringify({ op: "save_project", refs: ["F-7"] }) }));
  expect(picture()).toBeNull();
  act(() => Line.now.heard!({ data: JSON.stringify({ op: "file_analysis", refs: ["F-7"] }) }));
  expect(picture()).not.toBeNull();
  // A file nobody can draw is not asked for over and over.
  fireEvent.error(picture()!);
  expect(picture()).toBeNull();
});
