import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { openApp } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";
import * as say from "./words.js";

const messages = (): HTMLElement => document.querySelector<HTMLElement>('[aria-label="Messages"]')!;
const buttons = (): (string | null)[] => within(messages()).getAllByRole("button", { hidden: true }).map((button) => button.getAttribute("aria-label") ?? button.textContent);
const asked = (run: TestApp["ai"]) => run("ask_maker", { questions: [{ title: "Which tape?", answer: "choice", options: ["Red", "Blue"] }, { title: "Which glue?", answer: "choice", options: ["Hot", "Cold"] }] });

describe("a message", () => {
  it("makes room for the next one, and undoes with the words for that", async () => {
    const { ai, user } = await openApp("/", { seed: asked });
    await user.click(await screen.findByRole("button", { name: "Red" }));
    await within(messages()).findByText("Your answer is saved: Red.");
    await user.click(await screen.findByRole("button", { name: "Hot" }));
    await within(messages()).findByText("Your answer is saved: Hot.");
    expect(within(messages()).queryByText(/Red/u)).toBeNull();
    expect(buttons()).toEqual(["Undo", "Close message"]);
    await user.click(within(messages()).getByRole("button", { name: "Undo", hidden: true }));
    expect(await within(messages()).findByText(/^Undone: /u)).toBeTruthy();
    await waitFor(async () => expect((await ai("workshop_overview", {})).answered.map((task) => task.answer)).toEqual(["Red"]));
  });

  it("lets a slip on Undo be put back, and that be undone, and so on", async () => {
    const { ai, user } = await openApp("/", { seed: asked });
    const open = async () => (await ai("workshop_overview", {})).forYou.length;
    const press = async (name: string): Promise<void> => user.click(within(messages()).getByRole("button", { name, hidden: true }));
    await user.click(await screen.findByRole("button", { name: "Red" }));
    await within(messages()).findByText("Your answer is saved: Red.");
    await press("Undo");
    await within(messages()).findByText(/^Undone: /u);
    expect(await open()).toBe(2);
    expect(buttons()).toEqual(["Redo", "Close message"]);
    await press("Redo");
    await within(messages()).findByText(/^Done again: /u);
    expect(await open()).toBe(1);
    expect(buttons()).toEqual(["Undo", "Close message"]);
    await press("Undo");
    await within(messages()).findByText(/^Undone: /u);
    expect(await open()).toBe(2);
    expect(buttons()).toEqual(["Redo", "Close message"]);
  });

  it("stays for twenty seconds when it can be undone", async () => {
    await openApp("/", { seed: asked });
    const button = await screen.findByRole("button", { name: "Red" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      fireEvent.pointerDown(button);
      fireEvent.click(button);
      await within(messages()).findByText("Your answer is saved: Red.");
      act(() => void vi.advanceTimersByTime(18_000));
      expect(messages().textContent).toContain("Your answer is saved: Red.");
      act(() => void vi.advanceTimersByTime(3000));
      expect(messages().textContent).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes when somebody goes on: to another page, or to a change of another kind", async () => {
    const { ai, user } = await openApp("/", { seed: async (run) => {
      await asked(run);
      await run("save_stock", { items: [{ name: "M3 nut", count: 4 }] });
    } });
    const clock = vi.spyOn(performance, "now");
    const later = (ms: number): void => void clock.mockReturnValue(performance.now() + ms);
    try {
      await user.click(await screen.findByRole("button", { name: "Red" }));
      await within(messages()).findByText("Your answer is saved: Red.");
      // What the same press leads to comes at once, and the message stays with it.
      later(200);
      act(() => window.history.pushState(null, "", "/projects"));
      await screen.findByRole("heading", { level: 1, name: "Projects" });
      expect(messages().textContent).toContain("Your answer is saved: Red.");
      later(3000);
      act(() => window.history.pushState(null, "", "/stock"));
      await waitFor(() => expect(messages().textContent).toBe(""));

      act(() => window.history.pushState(null, "", "/"));
      await user.click(await screen.findByRole("button", { name: "Hot" }));
      await within(messages()).findByText("Your answer is saved: Hot.");
      later(3000);
      const { run } = await import("../api/client.js");
      await act(async () => void (await run("save_stock", { items: [{ item: "M3 nut", count: 5 }] })));
      expect(messages().textContent).toBe("");
      expect((await ai("get_item", { item: "M3 nut" })).item.quantity).toBe(5);
    } finally {
      clock.mockRestore();
    }
  });

  it("offers what comes next before the way back", async () => {
    const { user } = await openApp("/", { seed: asked });
    await user.click((await screen.findAllByRole("button", { name: /^Search/u }))[0]!);
    await user.type(screen.getByRole("combobox", { name: "Search everything" }), "servo horn");
    await user.click(await screen.findByRole("option", { name: 'Put "servo horn" on the shopping list' }));
    await within(messages()).findByText("servo horn is on the shopping list");
    expect(buttons()).toEqual(["Show", "Undo", "Close message"]);
    await user.click(within(messages()).getByRole("button", { name: "Show", hidden: true }));
    expect(window.location.pathname).toBe("/shopping");
    expect(messages().textContent).toBe("");
  });

  it("moves above the button that was just pressed, so it can be pressed again", async () => {
    const { user } = await openApp("/", { seed: asked });
    const button = await screen.findByRole("button", { name: "Red" });
    const at = (top: number, height: number) => new DOMRect(0, top, 300, height);
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(at(700, 44));
    vi.spyOn(messages(), "getBoundingClientRect").mockReturnValue(at(680, 70));
    await user.click(button);
    await within(messages()).findByText("Your answer is saved: Red.");
    expect(messages().style.bottom).toBe(`${window.innerHeight - 700 + 8}px`);
  });

  it("does not step aside for its own buttons, so it stays where it is through Undo and Redo", async () => {
    const { user } = await openApp("/", { seed: asked });
    await user.click(await screen.findByRole("button", { name: "Red" }));
    await within(messages()).findByText("Your answer is saved: Red.");
    const undo = within(messages()).getByRole("button", { name: "Undo", hidden: true });
    const at = (top: number, height: number) => new DOMRect(0, top, 300, height);
    vi.spyOn(undo, "getBoundingClientRect").mockReturnValue(at(690, 44));
    vi.spyOn(messages(), "getBoundingClientRect").mockReturnValue(at(680, 70));
    await user.click(undo);
    await within(messages()).findByText(/^Undone: /u);
    expect(messages().style.bottom).toBe("");
  });

  it("goes away when something opens over it", async () => {
    const { user } = await openApp("/", { seed: asked });
    await user.click(await screen.findByRole("button", { name: "Red" }));
    await within(messages()).findByText("Your answer is saved: Red.");
    await user.click((await screen.findAllByRole("button", { name: /^Search/u }))[0]!);
    await waitFor(() => expect(messages().textContent).toBe(""));
  });

  it("has a place of its own in the dialog it comes from, above the buttons, and outlives that dialog", async () => {
    const { user } = await openApp("/", { seed: asked, respond: (path) => (path === "/api/ops/save_project" ? new Response("{}", { status: 500 }) : undefined) });
    await user.click(await screen.findByRole("button", { name: "Start a project" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getAllByRole("textbox")[0]!, "Lamp{Enter}");
    await within(messages()).findByText(/went wrong/u);
    expect(messages().closest("dialog")).toBe(dialog);
    expect(messages().hasAttribute("popover")).toBe(false);
    expect(messages().closest("[data-message-place]")!.nextElementSibling!.tagName).toBe("FOOTER");
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(messages().closest("dialog")).toBeNull());
    expect(messages().textContent).toContain("went wrong");
  });

  it("is one key away, and waits for somebody who uses only keys", async () => {
    await openApp("/", { seed: asked });
    const button = await screen.findByRole("button", { name: "Red" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      button.focus();
      fireEvent.keyDown(button, { key: "Enter" });
      fireEvent.click(button);
      await within(messages()).findByText("Your answer is saved: Red.");
      act(() => void vi.advanceTimersByTime(60_000));
      expect(messages().textContent).toContain("Your answer is saved: Red.");
      fireEvent.keyDown(document.activeElement!, { key: "F6" });
      expect(document.activeElement!.textContent).toBe("Undo");
      act(() => (document.activeElement as HTMLElement).blur());
      fireEvent(window, new Event("pointermove"));
      act(() => void vi.advanceTimersByTime(21_000));
      expect(messages().textContent).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays off whatever asks to be kept clear", async () => {
    const { user } = await openApp("/", { seed: asked });
    const bar = document.createElement("div");
    bar.dataset.keepClear = "";
    document.body.append(bar);
    const at = (top: number, height: number) => new DOMRect(0, top, 300, height);
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue(at(650, 60));
    vi.spyOn(messages(), "getBoundingClientRect").mockReturnValue(at(680, 70));
    await user.click(await screen.findByRole("button", { name: "Red" }));
    await within(messages()).findByText("Your answer is saved: Red.");
    expect(messages().style.bottom).toBe(`${window.innerHeight - 650 + 8}px`);
    // The page that brought the bar is left, and the message comes down again.
    bar.remove();
    await waitFor(() => expect(messages().style.bottom).toBe(""));
  });
});

it("says what came of an undo in the words of a person", () => {
  expect(["Undone: Added blue tape", "Undone: Removed Blue tape from stock", "Undone: Removed what was bought in a shop from the orders", "Done again: Removed Blue tape from stock", "Added a lamp"].map(say.takenBack))
    .toEqual(["Undone: Added blue tape", "Brought back: Blue tape", "Brought back: what was bought in a shop", "Done again: Removed Blue tape from stock", "Added a lamp"]);
});

it("keeps codes and advice for assistants to itself", () => {
  expect(say.forPeople(["Lid closes flush (C-28) passed.", "Amounts are not counted. Send checked: true if the person has seen them."])).toBe("Lid closes flush passed. Amounts are not counted.");
});
