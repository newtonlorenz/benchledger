import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../kit/index.js";
import { fillGapsInJsdom, openApp } from "../testing/app.js";
import { queryClient, useAct } from "./hooks.js";

/** Sends changes to a workshop that answers as `answer` says, and keeps the key of each. */
function sender(answer: (tries: number) => Response) {
  const keys: (string | null)[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    keys.push(new Headers(init.headers).get("Idempotency-Key"));
    return answer(keys.length);
  });
  const { result } = renderHook(() => useAct("save_task"), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}><ToastProvider>{children}</ToastProvider></QueryClientProvider> });
  return { keys, save: (title: string, times = 1) => act(() => Promise.all(Array.from({ length: times }, () => result.current.mutateAsync({ title }).catch(() => undefined)))) };
}
const fine = (): Response => Response.json({ ok: true, result: {} });
const refused = (): Response => Response.json({ ok: false, error: { code: "invalid", message: "No" } }, { status: 400 });

describe("the key that tells one change from the next", () => {
  beforeEach(fillGapsInJsdom);
  afterEach(() => vi.unstubAllGlobals());

  it("stays the same when only the answer got lost, so that Save pressed again saves it once", async () => {
    const { keys, save } = sender((tries) => {
      if (tries === 1) throw new TypeError("Failed to fetch");
      return tries === 2 ? new Response("<html>", { status: 502 }) : fine();
    });
    for (let tries = 0; tries < 4; tries += 1) await save("Sand it");
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    expect(keys[3]).not.toBe(keys[0]);
  });

  it("is a new one for something else, after a refusal, and for two quick presses", async () => {
    const { keys, save } = sender((tries) => {
      if (tries === 1) throw new TypeError("Failed to fetch");
      return tries === 2 ? refused() : fine();
    });
    await save("Sand it");
    await save("Oil it");
    await save("Oil it");
    await save("Oil it", 2);
    expect(new Set(keys).size).toBe(5);
  });
});

describe("a device that thinks it is offline", () => {
  afterEach(() => {
    act(() => void window.dispatchEvent(new Event("online")));
  });

  it("still asks the workshop, which may be on this very computer", async () => {
    const { user } = await openApp("/", { seed: (run) => run("ask_maker", { questions: [{ title: "Is the glue dry?", answer: "confirm" }] }) });
    const button = await screen.findByRole("button", { name: "Yes" });
    act(() => void window.dispatchEvent(new Event("offline")));
    await user.click(button);
    await waitFor(() => expect(within(screen.getByRole("status", { name: "Messages", hidden: true })).getByText("Your answer is saved: Yes.")).toBeTruthy());
  });
});
