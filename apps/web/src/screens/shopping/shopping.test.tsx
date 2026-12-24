import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";
// The app loads screens when they are opened. Having them ready keeps the first test from timing out.
import "../../flows/order.js";
import "./shopping.js";

beforeEach(() => localStorage.clear());

const lamp = (run: TestApp["ai"]) => run("save_project", { name: "Bedside lamp", parts: [{ name: "Dimmer module", quantity: 1, unit: "pcs" }, { name: "Wood glue", quantity: 2, unit: "pcs" }] });
const shelf = (run: TestApp["ai"]) => run("save_project", { name: "Tool shelf", parts: [{ name: "Wood glue", quantity: 1, unit: "pcs" }] });
const both = async (run: TestApp["ai"]): Promise<void> => {
  await lamp(run);
  await shelf(run);
};
const rowOf = async (name: string): Promise<HTMLElement> => (await screen.findByRole("checkbox", { name })).closest("li")!;
const names = async (ai: TestApp["ai"]): Promise<string[]> => (await ai("get_shopping", {})).toBuy.map((line) => line.name);

describe("the shopping list", () => {
  it("explains itself when there is nothing to buy", async () => {
    await openApp("/shopping");
    expect(await screen.findByText("Nothing is missing right now.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Nothing to buy" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy list" })).toBeNull();
  });

  it("puts what was bought into stock, for both projects that waited for it, and can undo it", async () => {
    const { ai, user } = await openApp("/shopping", { seed: both });
    expect(await screen.findByText("Bedside lamp and Tool shelf are waiting for 2 things.")).toBeTruthy();
    expect(within(await rowOf("Wood glue")).getByText("2 pcs for Bedside lamp and 1 pc for Tool shelf")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "Wood glue" }));
    const amount = screen.getByRole("textbox", { name: "How many of Wood glue" });
    await user.clear(amount);
    await user.type(amount, "5");
    await user.click(screen.getByRole("button", { name: "I got these" }));
    await waitFor(async () => expect(await names(ai)).toEqual(["Dimmer module"]));
    const [glue] = (await ai("find_stock", { queries: ["Wood glue"] })).results[0]!.items;
    expect(glue).toMatchObject({ quantity: 5, confidence: "counted" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Ticked things" })).toBeNull());
    expect(localStorage.getItem("benchledger:ticked")).toBe("{}");
    expect(await screen.findByText("Bought in a shop")).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await names(ai)).filter((name) => name === "Wood glue")).toHaveLength(2));
  });

  it("points out what is on the shelf under a slightly different name, before it is bought twice", async () => {
    const { ai, user } = await openApp("/shopping", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "Hardwax oil, clear", unit: "ml", count: 250, location: "Shelf B" }] });
        await run("save_project", { name: "Desk tray", parts: [{ name: "Hardwax oil", quantity: 20, unit: "ml" }] });
      }
    });
    const row = await rowOf("Hardwax oil");
    expect(row.textContent).toMatch(/Hardwax oil, clear, 250\sml, Shelf B\. Is it this one\?/u);
    await user.click(within(row).getByRole("button", { name: "Yes, use Hardwax oil, clear for Hardwax oil" }));
    await waitFor(async () => expect(await names(ai)).toEqual([]));
    expect(await screen.findByText("Desk tray uses Hardwax oil, clear")).toBeTruthy();
    expect((await ai("get_project", { project: "Desk tray" })).needs[0]).toMatchObject({ state: "have", maybe: null });
  });

  it("uses it for every project that waits for it, and undoes that for every one of them", async () => {
    const waiting = { parts: [{ name: "Hardwax oil", quantity: 20, unit: "ml" }] };
    const { ai, user } = await openApp("/shopping", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "Hardwax oil, clear", unit: "ml", count: 250, location: "Shelf B" }] });
        await run("save_project", { name: "Desk tray", ...waiting });
        await run("save_project", { name: "Tool shelf", ...waiting });
      }
    });
    const states = async () => Promise.all(["Desk tray", "Tool shelf"].map(async (project) => (await ai("get_project", { project })).needs[0]!.state));
    await user.click(within(await rowOf("Hardwax oil")).getByRole("button", { name: "Yes, use Hardwax oil, clear for Hardwax oil" }));
    expect(await screen.findByText("Desk tray and Tool shelf use Hardwax oil, clear")).toBeTruthy();
    expect(await states()).toEqual(["have", "have"]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone: Desk tray and Tool shelf use Hardwax oil, clear")).toBeTruthy();
    expect(await states()).toEqual(["buy", "buy"]);
    await user.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(async () => expect(await states()).toEqual(["have", "have"]));
  });

  it("turns what is ticked into an order, and unticks it only once that is saved", async () => {
    const { ai, user } = await openApp("/shopping", { seed: both });
    await user.click(await screen.findByRole("checkbox", { name: "Dimmer module" }));
    await user.click(screen.getByRole("checkbox", { name: "Wood glue" }));
    await user.click(screen.getByRole("button", { name: "I ordered these" }));
    const dialog = await screen.findByRole("dialog", { name: "Add an order" });
    expect(within(dialog).getAllByRole<HTMLInputElement>("textbox", { name: /^Thing \d/u }).map((field) => field.value).sort()).toEqual(["Dimmer module", "Wood glue", "Wood glue"]);
    await user.click(within(dialog).getByRole("button", { name: "Save order" }));
    expect(await within(dialog).findByText("Which shop is it from?")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Ticked things", hidden: true })).toBeTruthy();
    await user.type(within(dialog).getByRole("combobox", { name: "Shop" }), "Volt & Wire");
    await user.click(within(dialog).getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect(await names(ai)).toEqual([]));
    const { open } = await ai("get_shopping", {});
    expect(open[0]).toMatchObject({ supplier: "Volt & Wire", status: "ordered" });
    expect(open[0]!.lines.map((line) => [line.name, line.quantity]).sort()).toEqual([["Dimmer module", 1], ["Wood glue", 1], ["Wood glue", 2]]);
    expect(open[0]!.lines.every((line) => line.needId)).toBe(true);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Ticked things" })).toBeNull());
  });

  it("says that a whole pack comes, and puts all of it into stock", async () => {
    const { ai, user } = await openApp("/shopping", { seed: (run) => run("save_project", { name: "Bedside lamp", parts: [{ name: "M3 nut", quantity: 20, offers: [{ supplier: "Bolt shop", price: 3, currency: "EUR", packSize: 100 }] }] }) });
    await user.click(await screen.findByRole("checkbox", { name: "M3 nut" }));
    expect(screen.getByRole("region", { name: "Ticked things" }).textContent).toMatch(/M3 nut \(100\spcs\)/u);
    await user.click(screen.getByRole("button", { name: "I got these" }));
    await waitFor(async () => expect((await ai("get_item", { item: "M3 nut" })).item).toMatchObject({ quantity: 100, setAside: 20, available: 80 }));
  });

  it("saves an order of a few cents that several projects share, just as it was filled in", async () => {
    const { ai, user } = await openApp("/shopping", {
      seed: async (run) => {
        for (const name of ["Lamp", "Shelf", "Tray"]) await run("save_project", { name, parts: [{ name: "Washer", quantity: 1, offers: [{ supplier: "Bolt shop", price: 0.01, currency: "EUR", packSize: 3 }] }] });
      }
    });
    await user.click(await screen.findByRole("checkbox", { name: "Washer" }));
    await user.click(screen.getByRole("button", { name: "I ordered these" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Add an order" })).getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await ai("get_shopping", {})).open[0]?.lines.map((line) => [line.quantity, line.price])).toEqual([[1, 0], [1, 0.01], [1, 0]]));
  });

  it("ticks a whole cart at once, and lets go of it again", async () => {
    const { user } = await openApp("/shopping", { seed: (run) => run("save_project", { name: "Bedside lamp", parts: ["Dimmer module", "Wood glue"].map((name) => ({ name, quantity: 1, unit: "pcs", offers: [{ supplier: "Volt & Wire", price: 5, currency: "EUR" }] })) }) });
    await user.click(await screen.findByRole("radio", { name: "By shop" }));
    const all = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Everything from Volt & Wire" });
    await user.click(screen.getByRole("checkbox", { name: "Wood glue" }));
    expect(all.indeterminate).toBe(true);
    await user.click(all);
    expect(screen.getByRole("region", { name: "Ticked things" }).textContent).toContain("2 things");
    await user.click(all);
    expect(screen.queryByRole("region", { name: "Ticked things" })).toBeNull();
    await user.click(all);
    await user.click(screen.getByRole("button", { name: "Untick everything" }));
    expect(screen.queryByRole("region", { name: "Ticked things" })).toBeNull();
  });

  it("remembers ticks when the phone reloads the page, and forgets those that left the list", async () => {
    localStorage.setItem("benchledger:ticked", JSON.stringify({ "clamp//pcs": "4", "gone//pcs": "1" }));
    await openApp("/shopping", { seed: (run) => run("save_project", { name: "Tool shelf", parts: [{ name: "Clamp", quantity: 2, unit: "pcs" }] }) });
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "How many of Clamp" })).value).toBe("4");
    expect(JSON.parse(localStorage.getItem("benchledger:ticked")!)).toEqual({ "clamp//pcs": "4" });
  });

  it("groups by shop, with the price, its age and a way there", async () => {
    const { user } = await openApp("/shopping", {
      seed: (run) => run("save_project", { name: "Bedside lamp", parts: [{ name: "Dimmer module", quantity: 2, unit: "pcs", offers: [{ supplier: "Volt & Wire", price: 6.9, currency: "EUR", url: "https://shop.example/dimmer" }] }, { name: "Clamp", quantity: 1, unit: "pcs" }] })
    });
    expect(await screen.findByText("Bedside lamp is waiting for 2 things. €13.80 for 1 of 2 things, 1 has no price yet.")).toBeTruthy();
    const row = within(await rowOf("Dimmer module"));
    expect(row.getByText("€13.80")).toBeTruthy();
    expect(row.getByText("price checked just now")).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "By shop" }));
    expect((await screen.findAllByRole("heading", { level: 3 })).map((heading) => heading.textContent)).toEqual(["Volt & Wire", "No shop yet"]);
    expect(within(await rowOf("Dimmer module")).getByRole<HTMLAnchorElement>("link", { name: /Open the shop/u }).href).toBe("https://shop.example/dimmer");
    // The choice stays on this device, wherever the page is opened from.
    cleanup();
    await openApp("/shopping");
    expect((await screen.findByRole<HTMLInputElement>("radio", { name: "By shop" })).checked).toBe(true);
  });
});

describe("things that run low", () => {
  const low = (run: TestApp["ai"]) => run("save_stock", { items: [{ name: "Desoldering braid", level: "low", location: "Drawer 2" }, { name: "Hardwax oil", unit: "ml", estimate: 180, lowAt: 500 }] });

  it("take one tap each and one at the end, and say what is in stock then", async () => {
    const { ai, user } = await openApp("/shopping", { seed: low });
    expect(await screen.findByText("Low, about 180 ml left")).toBeTruthy();
    const amount = screen.getByRole<HTMLInputElement>("textbox", { name: "How many of Desoldering braid" });
    expect([amount.value, amount.placeholder]).toEqual(["", "How many?"]);
    // One of it is a fair guess, and it can be seen and changed.
    await user.click(screen.getByRole("checkbox", { name: "Desoldering braid" }));
    expect(amount.value).toBe("1");
    expect(screen.getByRole("region", { name: "Ticked things" }).textContent).toMatch(/Desoldering braid \(1\spc\)/u);
    await user.click(screen.getByRole("button", { name: "I got these" }));
    expect(await screen.findByText("Desoldering braid: 1 pc in stock")).toBeTruthy();
    expect((await ai("find_stock", { queries: ["Desoldering braid"] })).results[0]!.items[0]).toMatchObject({ quantity: 1 });
    // It has a place, so nothing more has to be done.
    expect(screen.queryByRole("button", { name: /^Say where/u })).toBeNull();
  });

  it("keep the amount that was typed just before the tick", async () => {
    const { ai, user } = await openApp("/shopping", { seed: low });
    await user.click(await screen.findByRole("textbox", { name: "How many of Desoldering braid" }));
    await user.keyboard("5");
    await user.click(screen.getByRole("checkbox", { name: "Desoldering braid" }));
    expect(screen.getByRole("region", { name: "Ticked things" }).textContent).toMatch(/Desoldering braid \(5\spcs\)/u);
    await user.click(screen.getByRole("button", { name: "I got these" }));
    await waitFor(async () => expect((await ai("find_stock", { queries: ["Desoldering braid"] })).results[0]!.items[0]).toMatchObject({ quantity: 5 }));
  });

  it("ask for an amount that was wiped out before anything is put in stock", async () => {
    const { user, sent } = await openApp("/shopping", { seed: low });
    await user.click(await screen.findByRole("checkbox", { name: "Hardwax oil" }));
    const amount = screen.getByRole<HTMLInputElement>("textbox", { name: "How many of Hardwax oil" });
    expect(amount.value).toBe("1000");
    await user.clear(amount);
    await user.click(screen.getByRole("button", { name: "I got these" }));
    expect(await screen.findByText("Type an amount")).toBeTruthy();
    expect(document.activeElement).toBe(amount);
    expect(sent.some(([op]) => op === "save_order")).toBe(false);
  });

  it("have an amount to start from, and keep the one that is typed", async () => {
    const { ai, user } = await openApp("/shopping", { seed: low });
    const oil = await screen.findByRole<HTMLInputElement>("textbox", { name: "How many of Hardwax oil" });
    expect(oil.value).toBe("1000");
    // Only looking at it changes nothing.
    await user.click(oil);
    await user.click(screen.getByRole("textbox", { name: "How many of Desoldering braid" }));
    await user.keyboard("3{Enter}");
    expect(await screen.findByText("Desoldering braid: 3 pcs to buy")).toBeTruthy();
    expect((await ai("get_shopping", {})).toBuy).toMatchObject([{ name: "Desoldering braid", quantity: 3 }, { name: "Hardwax oil", quantity: null }]);
    await user.click(oil);
    await user.keyboard("0.5 l{Enter}");
    expect(await screen.findByText("Hardwax oil: 500 ml to buy")).toBeTruthy();
    expect((await ai("get_shopping", {})).toBuy).toMatchObject([{ name: "Desoldering braid", quantity: 3 }, { name: "Hardwax oil", quantity: 500 }]);
    expect(screen.getByRole("heading", { name: "Running low" })).toBeTruthy();
  });
});

describe("a price that nobody wrote down", () => {
  it("is typed in on the line, and kept as an offer of the part for every project that needs it", async () => {
    const { ai, user } = await openApp("/shopping", { seed: both });
    const offers = async () => Promise.all(["Bedside lamp", "Tool shelf"].map(async (project) => (await ai("get_project", { project })).needs.find((need) => need.name === "Wood glue")!.offers.map(({ supplier, price, packSize }) => [supplier, price, packSize])));
    await user.click(await screen.findByRole("button", { name: "Add a price for Wood glue" }));
    const form = within(screen.getByRole("form", { name: "Price for Wood glue" }));
    expect(document.activeElement).toBe(form.getByRole("textbox", { name: "Price" }));
    await user.keyboard("6.90{Enter}");
    // A part keeps a price with the shop it was seen in.
    expect(await form.findByText("Which shop?")).toBeTruthy();
    await user.type(form.getByRole("combobox", { name: "Shop" }), "Volt & Wire{Enter}");
    expect(await screen.findByText(/^Wood glue: €6\.90 for 1\spc at Volt & Wire$/u)).toBeTruthy();
    expect(await offers()).toEqual([[["Volt & Wire", 6.9, 1]], [["Volt & Wire", 6.9, 1]]]);
    expect(await within(await rowOf("Wood glue")).findByText("€20.70")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await offers()).toEqual([[], []]));
  });

  it("is kept with the thing in stock when no project asked for it", async () => {
    const { ai, user } = await openApp("/shopping", { seed: (run) => run("save_stock", { items: [{ name: "PETG clear", unit: "g", count: 100, lowAt: 200 }] }) });
    await user.click(await screen.findByRole("button", { name: "Add a price for PETG clear" }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "For how many" }).value).toBe("1000");
    await user.keyboard("19.90{Enter}");
    expect(await within(await rowOf("PETG clear")).findByText("€19.90")).toBeTruthy();
    expect((await ai("find_stock", { queries: ["PETG clear"] })).results[0]!.items[0]).toMatchObject({ unitCost: 0.0199, currency: "EUR", quantity: 100 });
  });
});

describe("an amount on a project's line", () => {
  it("is kept in the parts list", async () => {
    const { ai, user } = await openApp("/shopping", { seed: async (run) => {
      await lamp(run);
      await run("save_stock", { items: [{ name: "Wood glue", count: 1 }] });
    } });
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: "How many of Wood glue" }).value).toBe("1"));
    const amount = screen.getByRole("textbox", { name: "How many of Wood glue" });
    await user.clear(amount);
    await user.type(amount, "4{Enter}");
    expect(await screen.findByText("Bedside lamp needs 5 pcs of Wood glue now")).toBeTruthy();
    expect((await ai("get_shopping", {})).toBuy.find((line) => line.name === "Wood glue")).toMatchObject({ quantity: 4 });
  });
});

describe("an amount that was taken back", () => {
  it("does not come back by looking at the field", async () => {
    const { ai, user } = await openApp("/shopping", { seed: async (run) => {
      await lamp(run);
      await run("save_stock", { items: [{ name: "Wood glue", count: 1 }] });
    } });
    const amount = await screen.findByRole<HTMLInputElement>("textbox", { name: "How many of Wood glue" });
    const before = amount.value;
    await user.clear(amount);
    await user.type(amount, "50{Enter}");
    await screen.findByText(/^Bedside lamp needs/u);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText(/^Undone/u);
    await waitFor(() => expect(amount.value).toBe(before));
    await user.click(amount);
    await user.tab();
    expect((await ai("get_shopping", {})).toBuy.find((line) => line.name === "Wood glue")!.quantity).toBe(Number(before));
  });
});

describe("what was decided", () => {
  it("stands on the line, for whoever is in the shop", async () => {
    const { user } = await openApp("/shopping", { seed: (run) => run("save_project", { name: "Air monitor", parts: [{ name: "Air sensor", quantity: 1, unit: "pcs", decided: "SCD41, about 38 EUR" }] }) });
    expect(within(await rowOf("Air sensor")).getByText("Decided: SCD41, about 38 EUR")).toBeTruthy();
    const written = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(screen.getByRole("button", { name: "Copy list" }));
    expect(written).toHaveBeenCalledWith("Air monitor\n- Air sensor: 1 pc, SCD41, about 38 EUR");
  });
});

describe("adding and taking off", () => {
  it("adds something in one line", async () => {
    const { ai, user } = await openApp("/shopping");
    const field = await screen.findByRole<HTMLInputElement>("combobox", { name: "Add something to buy" });
    await user.type(field, "3 rolls masking tape{Enter}");
    await waitFor(async () => expect((await ai("get_shopping", {})).toBuy[0]).toMatchObject({ name: "Masking tape", quantity: 3, reason: "wanted" }));
    await waitFor(() => expect(field.value).toBe(""));
    expect(await screen.findByRole("heading", { name: "Added by hand" })).toBeTruthy();
  });

  it("takes a wish off, but a project's part only becomes optional", async () => {
    const { ai, user } = await openApp("/shopping", {
      seed: async (run) => {
        await lamp(run);
        await run("save_stock", { items: [{ name: "Masking tape", want: 2 }] });
      }
    });
    await pick({ user }, "More for Masking tape", "Take off my list");
    await waitFor(async () => expect(await names(ai)).not.toContain("Masking tape"));
    await pick({ user }, "More for Dimmer module", "Not needed");
    await waitFor(async () => expect(await names(ai)).toEqual(["Wood glue"]));
    expect(await screen.findByText("Dimmer module is optional in Bedside lamp now")).toBeTruthy();
  });

  it("stops warning about something there is enough of", async () => {
    const { ai, user } = await openApp("/shopping", { seed: (run) => run("save_stock", { items: [{ name: "M3 nut", count: 2, lowAt: 10 }, { name: "Solder", level: "low" }] }) });
    await pick({ user }, "More for M3 nut", "There is enough");
    await waitFor(async () => expect(await names(ai)).toEqual(["Solder"]));
    await pick({ user }, "More for Solder", "There is enough");
    await waitFor(async () => expect(await names(ai)).toEqual([]));
  });

  it("puts what has run out for good out of the way", async () => {
    const { ai, user } = await openApp("/shopping", { seed: (run) => run("save_stock", { items: [{ name: "Odd screws", count: 0 }] }) });
    await pick({ user }, "More for Odd screws", "Not buying it again");
    expect(await screen.findByText("Odd screws is archived")).toBeTruthy();
    expect(await names(ai)).toEqual([]);
  });

  it("asks whether an order that is on its way already brings it", async () => {
    const { ai, user } = await openApp("/shopping", {
      seed: async (run) => {
        await run("save_order", { supplier: "Volt & Wire", lines: [{ name: "Dimmer module 5V", quantity: 1, unit: "pcs" }] });
        await lamp(run);
      }
    });
    await user.click(await screen.findByRole("button", { name: "Yes, Dimmer module is on its way from Volt & Wire" }));
    await waitFor(async () => expect(await names(ai)).toEqual(["Wood glue"]));
  });
});

it("shows the line that was put on the list a moment ago", async () => {
  const { user } = await openApp("/stock", { seed: (run) => run("save_stock", { items: [{ name: "M3 nut", count: 80 }, { name: "Solder", want: 1 }] }) });
  await pick({ user }, "More for M3 nut", "Put on the shopping list");
  const seen = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
  await user.click(await screen.findByRole("button", { name: "Show" }));
  await rowOf("M3 nut");
  expect(location.pathname + location.search).toBe("/shopping?new=I-1");
  expect(seen.mock.contexts.map((row) => (row as Element).getAttribute("data-key"))).toEqual(["I-1/pcs"]);
});

describe("what came lately", () => {
  it("says what is left to do with it, and leads there", async () => {
    const { ai, user } = await openApp("/shopping", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "Fuse", location: "Drawer 3" }] });
        await run("save_order", { supplier: "Volt & Wire", status: "arrived", checked: false, lines: [{ name: "Fuse", quantity: 2, unit: "pcs" }, { name: "Dimmer module", quantity: 1, unit: "pcs" }] });
        await run("save_order", { supplier: "Bolt shop", status: "arrived", checked: true, lines: [{ name: "Fuse", quantity: 1, unit: "pcs" }] });
      }
    });
    const row = within((await screen.findByRole("link", { name: /^Volt & Wire/u })).closest("li")!);
    // Said, and not asked: whoever wants to count does it on the page of the order.
    expect(row.getByText("just now, not counted")).toBeTruthy();
    expect(screen.getAllByText(/not counted/u)).toHaveLength(1);
    await user.click(await row.findByRole("link", { name: "1 has no place yet" }));
    expect(await within(await screen.findByRole("dialog", { name: "Where is it?" })).findByText("Dimmer module")).toBeTruthy();
    expect((await ai("find_stock", { queries: ["Dimmer module"] })).results[0]!.items[0]).toMatchObject({ location: null });
  });
});

describe("taking the list along", () => {
  it("copies it as text, also without a secure connection", async () => {
    const { user } = await openApp("/shopping", { seed: shelf });
    const written = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(await screen.findByRole("button", { name: "Copy list" }));
    expect(written).toHaveBeenCalledWith("Tool shelf\n- Wood glue: 1 pc");
    expect(await screen.findByText("The list is copied")).toBeTruthy();
    written.mockRejectedValue(new Error("not allowed"));
    let selected = "";
    Object.assign(document, { execCommand: () => ((selected = (document.activeElement as HTMLTextAreaElement).value), true) });
    await user.click(screen.getByRole("button", { name: "Copy list" }));
    await waitFor(() => expect(selected).toContain("Wood glue"));
    Object.assign(document, { execCommand: () => false });
    await user.click(screen.getByRole("button", { name: "Copy list" }));
    expect(await screen.findByText("This browser did not allow copying")).toBeTruthy();
  });

  it("has both under the three dots on a phone, so that the list starts on the first screen", async () => {
    const app = await openApp("/shopping", { seed: both });
    const copied = vi.spyOn(navigator.clipboard, "writeText");
    await pick(app, "More for the list", "Copy list");
    expect(copied).toHaveBeenCalledWith(expect.stringContaining("Dimmer module"));
    await pick(app, "More for the list", "Add an order");
    expect(await screen.findByRole("dialog", { name: "Add an order" })).toBeTruthy();
  });

  it("hands it to another app on a phone", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("coarse"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const { user } = await openApp("/shopping", { seed: shelf });
    await user.click(await screen.findByRole("button", { name: "Send list" }));
    expect(share).toHaveBeenCalledWith({ title: "Shopping list", text: "Tool shelf\n- Wood glue: 1 pc" });
    Reflect.deleteProperty(navigator, "share");
  });
});
