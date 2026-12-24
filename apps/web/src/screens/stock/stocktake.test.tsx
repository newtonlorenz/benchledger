import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openApp } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";

const seed = (run: TestApp["ai"]) => run("save_stock", {
  items: [
    { name: "Bolts", estimate: 20, location: "Drawer 1" },
    { name: "Nuts", location: "Drawer 1" },
    { name: "Washers", estimate: 9, location: "Drawer 1" },
    { name: "Glue", location: "Shelf 2" },
    { name: "Bench printer", kind: "machine", location: "Drawer 1" }
  ]
});
const stock = async ({ ai }: TestApp) => new Map((await ai("find_stock", { limit: 50 })).results[0]!.items.map((item) => [item.name, item]));
const number = (): HTMLInputElement => screen.getByRole("textbox", { name: /How many/u });

beforeEach(() => localStorage.clear());

describe("counting stock", () => {
  it("has nothing to do in an empty workshop", async () => {
    await openApp("/stock/count");
    expect(await screen.findByRole("heading", { name: "Nothing to count yet" })).toBeTruthy();
  });

  it("says in one way what nobody has counted", async () => {
    await openApp("/stock/count", { seed });
    expect((await screen.findByRole("link", { name: /^Not counted yet/u })).textContent).toBe("Not counted yet2 are only a guess, 2 have no number");
    expect(screen.getByRole("link", { name: /^Drawer 1/u }).textContent).toBe("Drawer 13 things2 only a guess, 1 without a number");
  });

  it("asks whether something that was low still is", async () => {
    const app = await openApp("/stock/count?place=Shelf%202", { seed: async (run) => {
      await seed(run);
      await run("save_stock", { items: [{ name: "Glue", level: "low" }, { name: "Tape", level: "low", location: "Shelf 2" }] });
    } });
    await screen.findByRole("heading", { name: "Glue" });
    await app.user.keyboard("18{Enter}");
    expect(await screen.findByText("18 pcs. Still low?")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Yes, still low" }));
    await app.user.keyboard("{Enter}");
    await screen.findByRole("heading", { name: "Tape" });
    expect((await stock(app)).get("Glue")).toMatchObject({ quantity: 18, status: "low", lowAt: 19 });
    await app.user.keyboard("40{Enter}");
    await app.user.click(await screen.findByRole("button", { name: "No, that is enough" }));
    await screen.findByRole("heading", { name: "Shelf 2: done" });
    expect((await stock(app)).get("Tape")).toMatchObject({ quantity: 40, status: "in_stock", lowAt: null });
  });

  it("goes past one place, one thing at a time, and says what came of it", async () => {
    const app = await openApp("/stock/count", { seed });
    await app.user.click(await screen.findByRole("link", { name: /^Drawer 1/u }));
    expect(await screen.findByRole("heading", { name: "Bolts" })).toBeTruthy();
    expect(screen.getByText("1 of 3")).toBeTruthy();
    expect(document.activeElement).toBe(number());
    await app.user.keyboard("17{Enter}");
    expect(await screen.findByRole("heading", { name: "Nuts" })).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Skip" }));
    await app.user.click(await screen.findByRole("button", { name: "Still 9\u00a0pcs" }));

    expect(await screen.findByRole("heading", { name: "Drawer 1: done" })).toBeTruthy();
    expect(screen.getByText("2 things counted. 1 was different from what we thought.")).toBeTruthy();
    const saved = await stock(app);
    expect(saved.get("Bolts")).toMatchObject({ quantity: 17, confidence: "counted" });
    expect(saved.get("Washers")).toMatchObject({ quantity: 9, confidence: "counted" });
    expect(saved.get("Nuts")!.quantity).toBeNull();

    // The one that was skipped comes back alone.
    await app.user.click(screen.getByRole("button", { name: "Count the one you skipped" }));
    expect(await screen.findByText("1 of 1")).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "None left" }));
    expect(await screen.findByText("1 thing counted. It had no number before.")).toBeTruthy();
    expect((await stock(app)).get("Nuts")).toMatchObject({ quantity: 0, status: "out" });
  });

  it("goes back to correct the one before", async () => {
    const app = await openApp("/stock/count?round=never", { seed });
    expect(await screen.findByRole("heading", { name: "Bolts" })).toBeTruthy();
    expect(screen.getByText("Drawer 1")).toBeTruthy();
    await app.user.keyboard("5{Enter}");
    await app.user.click(await screen.findByRole("button", { name: "Back to Bolts" }));
    expect(number().value).toBe("5");
    await app.user.clear(number());
    await app.user.keyboard("6{Enter}");
    await screen.findByRole("heading", { name: "Nuts" });
    expect((await stock(app)).get("Bolts")!.quantity).toBe(6);
  });

  it("has keys of its own under a thumb", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)", media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const app = await openApp("/stock/count?place=Shelf%202", { seed });
    await screen.findByRole("heading", { name: "Glue" });
    for (const key of ["1", ".", ".", "5", "2"]) await app.user.click(screen.getByRole("button", { name: key }));
    await app.user.click(screen.getByRole("button", { name: "Delete the last digit" }));
    expect(number().value).toBe("1.5");
    expect(number().inputMode).toBe("none");
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await stock(app)).get("Glue")!.quantity).toBe(1.5));
  });

  it("stays on the thing when saving fails", async () => {
    const app = await openApp("/stock/count?place=Shelf%202", { seed, respond: (path) => (path === "/api/ops/save_stock" ? new Response('{"ok":false,"error":{"code":"internal","message":"Not saved."}}', { status: 500 }) : undefined) });
    await screen.findByRole("heading", { name: "Glue" });
    await app.user.click(screen.getByRole("button", { name: "Plenty" }));
    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Glue" })).toBeTruthy();
  });

  it("ends with adding what was not listed, in the same place", async () => {
    const app = await openApp("/stock/count?place=Shelf%202", { seed });
    await app.user.click(await screen.findByRole("button", { name: "Plenty" }));
    await app.user.click(await screen.findByRole("button", { name: "Add something that was not listed" }));
    await app.user.click(await screen.findByRole("button", { name: "Shelf 2" }));
    expect((screen.getByLabelText("Where do they go?") as HTMLInputElement).value).toBe("Shelf 2");
    expect((await stock(app)).get("Glue")!.level).toBe("plenty");
  });

  it("is plain about a place with nothing in it", async () => {
    await openApp("/stock/count?place=Attic", { seed });
    expect(await screen.findByRole("heading", { name: "Nothing to count here" })).toBeTruthy();
  });
});
