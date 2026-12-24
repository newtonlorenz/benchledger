import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openApp } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";

const person = { actor: { kind: "person", name: "You" } } as const;
const seed: NonNullable<Parameters<typeof openApp>[1]>["seed"] = async (run, bench) => {
  await bench.run("save_stock", { items: [{ name: "Blue tape", count: 3 }] }, person);
  await run("save_project", { name: "Lamp", steps: [{ title: "Cut the shade" }] });
  await run("save_project", { project: "Lamp", stage: "make", steps: [{ id: "G-1", done: true }] });
};
const lines = async (): Promise<HTMLElement[]> => {
  const list = within(await screen.findByRole("main"));
  await list.findAllByRole("listitem");
  return [...document.querySelectorAll<HTMLElement>("main ul > li:has(> span)")];
};
const go = async (app: TestApp, whose: string): Promise<void> => app.user.click(await screen.findByRole("radio", { name: whose }));

describe("all changes", () => {
  it("can be only yours, or only those of the assistants", async () => {
    const app = await openApp("/activity", { seed });
    await waitFor(async () => expect(await lines()).toHaveLength(3));
    await go(app, "Assistants");
    await waitFor(async () => expect(await lines()).toHaveLength(2));
    expect(window.location.search).toBe("?who=agents");
    await go(app, "You");
    await waitFor(async () => expect((await lines()).map((line) => line.textContent)).toEqual([expect.stringContaining("Blue tape")]));
  });

  it("puts back what was undone by a slip, also long after the message is gone", async () => {
    const { ai, user } = await openApp("/activity", { seed });
    const stage = async () => (await ai("get_project", { project: "Lamp" })).stage;
    await user.click(await screen.findByRole("button", { name: /^Undo: Updated Lamp/u }));
    await waitFor(async () => expect(await stage()).toBe("design"));
    await user.click(await screen.findByRole("button", { name: "Close message" }));
    await user.click(await screen.findByRole("button", { name: /^Redo: Updated Lamp/u }));
    await waitFor(async () => expect(await stage()).toBe("make"));
    // Now that stands again, and is the one that can be undone. The undo that was taken back itself has nothing left to say.
    await waitFor(async () => expect((await lines()).slice(0, 3).map((line) => [...line.children].slice(2).map((part) => part.textContent))).toEqual([["just now", "Undo"], ["Undone"], ["just now", "Undo"]]));
    expect(screen.queryByRole("button", { name: /^Redo/u })).toBeNull();
  });

  it("leads from an undo that is refused to the change that is in the way", async () => {
    const { ai, user } = await openApp("/activity", { seed: async (run, bench) => {
      await bench.run("save_stock", { items: [{ name: "Gasket cord", count: 3 }] }, person);
      await bench.run("save_stock", { items: [{ item: "I-1", location: "Drawer 5" }] }, person);
      await bench.run("save_stock", { items: [{ name: "Blue tape", count: 1 }] }, person);
    } });
    await user.click(await screen.findByRole("button", { name: /^Undo: Added Gasket cord/u }));
    expect(await screen.findByText("Undo this first: Moved Gasket cord to Drawer 5. It builds on this change.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show it", hidden: true }));
    await waitFor(() => expect(document.querySelector("main li[aria-current=true]")?.textContent).toContain("Moved Gasket cord to Drawer 5"));
    await user.click(within(document.querySelector<HTMLElement>("main li[aria-current=true]")!).getByRole("button", { name: /^Undo/u }));
    await screen.findAllByText("Undone: Moved Gasket cord to Drawer 5");
    await user.click(await screen.findByRole("button", { name: /^Undo: Added Gasket cord/u }));
    await waitFor(async () => expect((await ai("find_stock", {})).results[0]!.items.map(({ name }) => name)).toEqual(["Blue tape"]));
  });

  it("unfolds a line into what was changed", async () => {
    const { user } = await openApp("/activity", { seed });
    const [newest] = await lines();
    await user.click(newest!.querySelector("summary")!);
    expect(within(newest!).getByText("Cut the shade: done")).toBeTruthy();
    expect(within(newest!).getByRole("link", { name: "Open it" }).getAttribute("href")).toBe("/go/P-1");
  });

  it("marks and unfolds the change a code points at", async () => {
    await openApp("/go/A-3", { seed });
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/activity?change=A-3"));
    await waitFor(() => expect(document.querySelectorAll("main li[aria-current=true]")).toHaveLength(1));
    const marked = document.querySelector<HTMLElement>("main li[aria-current=true]")!;
    expect(marked.querySelector("details")!.open).toBe(true);
    expect(screen.getByRole("link", { name: "Show the newest changes" }).getAttribute("href")).toBe("/activity");
  });

  it("finds an old change of somebody behind many of the others", async () => {
    const app = await openApp("/activity?who=me", {
      seed: async (run, bench) => {
        await bench.run("save_project", { name: "Mine" }, person);
        for (let at = 0; at < 55; at += 1) await run("save_project", { name: `Project ${at}` });
      }
    });
    await waitFor(async () => expect((await lines()).map((line) => line.textContent)).toEqual([expect.stringContaining("Mine")]));
    expect(app.sent.filter(([op]) => op === "list_activity")).toEqual([["list_activity", { limit: 50, by: "people" }]]);
  });
});
