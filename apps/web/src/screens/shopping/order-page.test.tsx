import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { Order } from "@benchledger/core/contract";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";
import { dayOf } from "../../flows/order-dates.js";
// The app loads screens when they are opened. Having them ready keeps the first test from timing out.
import "../../flows/order.js";
import "../bench/bench.js";
import "./shopping.js";

beforeEach(() => localStorage.clear());

const inDays = (days: number): string => dayOf(new Date(Date.now() + days * 86_400_000));
const parcel = (over: object = {}) => (run: TestApp["ai"]) => run("save_order", { supplier: "Bolt shop", number: "B-77", expectedAt: inDays(1), currency: "EUR", total: 12.5, lines: [{ name: "M3 nut", quantity: 100, unit: "pcs", price: 3.2 }, { name: "Clamp", quantity: 2, unit: "pcs", price: 9.3 }], ...over });
const MORE = "More for Bolt shop";
const orderIn = async (ai: TestApp["ai"], id = "O-1"): Promise<Order> => (await ai("fetch", { id })).data as Order;
const stockOf = async (ai: TestApp["ai"], name: string) => (await ai("find_stock", { queries: [name] })).results[0]!.items[0];

describe("orders beside the shopping list", () => {
  it("says at the top what is due, and leads there", async () => {
    const { user } = await openApp("/shopping", { seed: async (run) => {
      await parcel({ expectedAt: inDays(-3) })(run);
      await run("save_order", { supplier: "Volt & Wire", expectedAt: inDays(1), lines: Array.from({ length: 6 }, (_, at) => ({ name: `Fuse ${at}`, quantity: 1, unit: "pcs" })) });
    } });
    const line = await screen.findByRole("link", { name: "The Bolt shop order is 3 days late" });
    expect(line.getAttribute("href")).toBe("/shopping/O-1");
    await user.click(line);
    expect(await screen.findByRole("heading", { name: "What came?" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Shopping", current: false }));
    const coming = within((await screen.findByRole("heading", { name: /On its way/u })).closest("section")!);
    expect(await coming.findByText("tomorrow")).toBeTruthy();
    expect(coming.getByText("3 days late")).toBeTruthy();
    expect(coming.getByRole("link", { name: "and 2 more" })).toBeTruthy();
  });

  it("counts them when nothing is due", async () => {
    await openApp("/shopping", { seed: async (run) => {
      await parcel({ expectedAt: inDays(5) })(run);
      await run("save_order", { supplier: "Volt & Wire", expectedAt: inDays(1) });
    } });
    expect((await screen.findByRole("link", { name: "2 orders on the way, the next one tomorrow" })).getAttribute("href")).toBe("#on-its-way");
  });

  it("puts everything in stock with one press, not as counted, and takes it back just as easily", async () => {
    const { ai, user } = await openApp("/shopping", { seed: parcel() });
    await user.click(await screen.findByRole("button", { name: "It all came" }));
    expect(await screen.findByText("M3 nut: 100 pcs in stock. Clamp: 2 pcs in stock")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Came lately" })).toBeTruthy();
    expect(await stockOf(ai, "M3 nut")).toMatchObject({ quantity: 100, confidence: "unverified" });
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await orderIn(ai)).toMatchObject({ status: "ordered" }));
    expect((await stockOf(ai, "M3 nut"))?.quantity ?? null).toBeNull();
  });

  it("keeps the older ones out of the way", async () => {
    const { user } = await openApp("/shopping", {
      seed: async (run) => {
        for (const shop of ["One", "Two", "Three", "Four", "Five"]) await run("save_order", { supplier: shop, status: "arrived", lines: [{ name: `From ${shop}`, quantity: 1, unit: "pcs" }] });
      }
    });
    await user.click(await screen.findByRole("button", { name: "Show 1 more" }));
    expect(screen.getAllByRole("link", { name: /From/u })).toHaveLength(5);
  });
});

describe("one order", () => {
  it("says when it comes, what is in it and what each thing is for", async () => {
    await openApp("/shopping/O-1", {
      seed: async (run) => {
        await run("save_project", { name: "Tool shelf", parts: [{ name: "Clamp", quantity: 2, unit: "pcs" }] });
        await run("save_order", { supplier: "Bolt shop", expectedAt: inDays(1), trackingUrl: "https://post.example/1", url: "https://shop.example/1", shipping: 0, total: 9.3, currency: "EUR", note: "Ring twice", lines: [{ name: "Clamp", quantity: 2, unit: "pcs", price: 9.3, need: "L-1" }] });
      }
    });
    expect(await screen.findByText("It should arrive tomorrow.")).toBeTruthy();
    expect(within((await screen.findByRole("heading", { name: /What is in it/u })).closest("section")!).getByRole("link", { name: "Tool shelf" }).getAttribute("href")).toBe("/go/L-1");
    expect(screen.getByRole<HTMLAnchorElement>("link", { name: "Track the parcel" }).href).toBe("https://post.example/1");
    expect(screen.getByRole<HTMLAnchorElement>("link", { name: "Open at the shop" }).href).toBe("https://shop.example/1");
    expect(screen.getByText("Free")).toBeTruthy();
    expect(screen.getByText("Ring twice")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What happened" })).toBeTruthy();
  });

  it("asks how many when not all of it came, says what is missing and drops the old date", async () => {
    const { ai, user } = await openApp("/shopping/O-1", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "M3 nut", unit: "pcs", count: 5, location: "Drawer 3" }] });
        await parcel({ expectedAt: inDays(0) })(run);
      }
    });
    expect(await screen.findByRole("heading", { name: "What came?" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Not all of it" }));
    const nuts = await screen.findByRole<HTMLInputElement>("textbox", { name: "How many of M3 nut came" });
    expect(document.activeElement).toBe(nuts);
    expect(nuts.value).toBe("100");
    await user.clear(nuts);
    await user.click(screen.getByRole("button", { name: "Save what came" }));
    expect(await screen.findByText("How many?")).toBeTruthy();
    await user.type(nuts, "60");
    expect(screen.getByText("40 pcs missing")).toBeTruthy();
    await user.keyboard("{Enter}{Enter}");
    expect(await screen.findByText("M3 nut: 60 pcs came, 65 pcs in stock. Clamp: 2 pcs in stock")).toBeTruthy();
    expect(await screen.findByText("Still missing: 40 pcs of M3 nut.")).toBeTruthy();
    expect(await orderIn(ai)).toMatchObject({ status: "ordered", expectedAt: null, lines: [{ received: 60, counted: true }, { received: 2 }] });
    expect(window.location.search).toBe("");
  });

  it("adds a second delivery to the first", async () => {
    const { ai, user } = await openApp("/shopping/O-1?receive", {
      seed: async (run) => {
        await parcel()(run);
        await run("save_order", { order: "O-1", received: [{ line: "1", quantity: 60 }, { line: "2", quantity: 2 }] });
      }
    });
    const nuts = await screen.findByRole<HTMLInputElement>("textbox", { name: "How many of M3 nut came" });
    expect(nuts.value).toBe("40");
    expect(screen.queryByRole("textbox", { name: "How many of Clamp came" })).toBeNull();
    await user.clear(nuts);
    await user.type(nuts, "30{Enter}");
    await waitFor(async () => expect((await orderIn(ai)).lines[0]).toMatchObject({ received: 90 }));
    await user.click(await screen.findByRole("button", { name: "The rest came" }));
    await waitFor(async () => expect(await orderIn(ai)).toMatchObject({ status: "arrived", lines: [{ received: 100 }, { received: 2 }] }));
  });

  it("closes with what came when the shop will not send the rest", async () => {
    const { ai, user } = await openApp("/shopping/O-1", {
      seed: async (run) => {
        await parcel()(run);
        await run("save_order", { order: "O-1", received: [{ line: "1", quantity: 60 }] });
      }
    });
    expect(await screen.findByText("60 pcs came, 40 pcs missing")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "It is not coming" }));
    expect(await screen.findByText("The Bolt shop order is closed. M3 nut and Clamp did not come")).toBeTruthy();
    expect(await orderIn(ai)).toMatchObject({ status: "arrived", lines: [{ name: "M3 nut", received: 60 }, { name: "Clamp", received: 0 }] });
    expect(await screen.findByText("Only 60 pcs came")).toBeTruthy();
    expect(screen.getByText("Did not come")).toBeTruthy();
    expect(await stockOf(ai, "M3 nut")).toMatchObject({ quantity: 60 });
  });

  it("leads from the message to putting away what has no place yet", async () => {
    const { ai, user } = await openApp("/shopping", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "M3 nut", unit: "pcs", count: 5, location: "Drawer 3" }] });
        await parcel()(run);
      }
    });
    await user.click(await screen.findByRole("button", { name: "It all came" }));
    await user.click(await screen.findByRole("button", { name: "Say where it is" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Where is it?" }));
    expect(await dialog.findByText("Clamp")).toBeTruthy();
    await user.click(await dialog.findByRole("button", { name: /Drawer 3/u }));
    await waitFor(async () => expect(await stockOf(ai, "Clamp")).toMatchObject({ location: "Drawer 3" }));
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.queryByText(/no place yet/u)).toBeNull();
  });

  it("does not offer it when everything has a place", async () => {
    const { user } = await openApp("/shopping", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "M3 nut", location: "Drawer 3" }, { name: "Clamp", location: "Wall" }] });
        await parcel()(run);
      }
    });
    await user.click(await screen.findByRole("button", { name: "It all came" }));
    expect(await screen.findByRole("button", { name: "Undo" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Say where/u })).toBeNull();
  });

  it("says when nobody counted, and takes a word for it", async () => {
    const { ai, user } = await openApp("/shopping/O-1", { seed: parcel({ status: "arrived", checked: false }) });
    expect(await screen.findByText("Not counted yet.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "I counted, it is right" }));
    await waitFor(() => expect(screen.queryByText("Not counted yet.")).toBeNull());
    expect(await stockOf(ai, "M3 nut")).toMatchObject({ confidence: "counted" });
  });

  it("names what is not counted yet when the rest is", async () => {
    await openApp("/shopping/O-1", {
      seed: async (run) => {
        await parcel()(run);
        await run("save_order", { order: "O-1", checked: true, received: [{ line: "1", quantity: 100 }] });
        await run("save_order", { order: "O-1", status: "arrived", checked: false });
      }
    });
    expect(await screen.findByText("Not counted yet: Clamp.")).toBeTruthy();
  });

  it("puts right what was booked in when something is different", async () => {
    const { ai, user } = await openApp("/shopping/O-1", { seed: parcel({ status: "arrived", checked: false }) });
    await user.click(await screen.findByRole("link", { name: "Something is different" }));
    const nuts = await screen.findByRole<HTMLInputElement>("textbox", { name: "How many of M3 nut came" });
    expect(document.activeElement).toBe(nuts);
    expect(nuts.value).toBe("100");
    await user.clear(nuts);
    await user.type(nuts, "96");
    expect(screen.getByText("4 pcs missing")).toBeTruthy();
    await user.keyboard("{Enter}");
    await user.clear(screen.getByRole("textbox", { name: "How many of Clamp came" }));
    await user.keyboard("0{Enter}");
    expect(await screen.findByText("M3 nut: 96 pcs in stock")).toBeTruthy();
    expect(await orderIn(ai)).toMatchObject({ status: "arrived", lines: [{ received: 96, counted: true }, { received: 0 }] });
    expect(await stockOf(ai, "M3 nut")).toMatchObject({ quantity: 96, confidence: "counted" });
    expect(await screen.findByText("Only 96 pcs came")).toBeTruthy();
    expect(screen.getByText("Did not come")).toBeTruthy();
    expect(window.location.search).toBe("");
  });

  it("does not call something bought in a shop an order, and leaves the page when that is taken back", async () => {
    const { user } = await openApp("/shopping/O-1", { seed: async (run) => {
      const at = new Date().toISOString();
      await run("save_order", { supplier: "Bought in a shop", orderedAt: at, status: "arrived", checked: true, lines: [{ name: "Clamp", quantity: 2, unit: "pcs" }] });
    } });
    expect(await screen.findByRole("heading", { name: "Bought in a shop" })).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: /^Undo/u }));
    expect(await screen.findByRole("heading", { name: "Nothing to buy" })).toBeTruthy();
  });

  it("follows the parcel: shipped, not after all, cancelled", async () => {
    const { ai, user } = await openApp("/shopping/O-1", { seed: parcel({ expectedAt: null }) });
    expect(await screen.findByText("Ordered, without a delivery date.")).toBeTruthy();
    await pick({ user }, MORE, "It has shipped");
    expect(await screen.findByText("On its way, without a delivery date.")).toBeTruthy();
    await pick({ user }, MORE, "It has not shipped yet");
    expect(await screen.findByText("Ordered, without a delivery date.")).toBeTruthy();
    await pick({ user }, MORE, "It was cancelled");
    expect(await screen.findByText("Cancelled. Nothing more is coming.")).toBeTruthy();
    expect((await orderIn(ai)).status).toBe("cancelled");
  });

  it("can be edited, and only the change is sent", async () => {
    const { ai, user, sent } = await openApp("/shopping/O-1", { seed: parcel() });
    await pick({ user }, MORE, "Edit");
    const dialog = within(await screen.findByRole("dialog", { name: "Edit order" }));
    const amount = dialog.getByRole("textbox", { name: "How many of Clamp" });
    await user.clear(amount);
    await user.type(amount, "3");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await orderIn(ai)).lines[1]).toMatchObject({ name: "Clamp", quantity: 3 }));
    expect(sent.filter(([op]) => op === "save_order")).toEqual([["save_order", { order: "O-1", lines: [{ id: "2", name: "Clamp", unit: "pcs", price: 9.3, quantity: 3 }] }]]);
  });

  it("can be removed, and brings you back to the list", async () => {
    const { user } = await openApp("/shopping/O-1", { seed: parcel() });
    await pick({ user }, MORE, "Remove this order");
    expect(await screen.findByRole("heading", { name: "Nothing to buy" })).toBeTruthy();
    expect(window.location.pathname).toBe("/shopping");
  });

  it("offers to write down what is in it when nobody did", async () => {
    const { user } = await openApp("/shopping/O-1", { seed: (run) => run("save_order", { supplier: "Paper shop", total: 8, currency: "EUR" }) });
    await user.click(await screen.findByRole("button", { name: "Write it down" }));
    expect(await screen.findByRole("dialog", { name: "Edit order" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Not all of it" })).toBeNull();
    expect(screen.getByRole("button", { name: "It is here" })).toBeTruthy();
  });

  it("says so when there is no such order, or the code belongs to something else", async () => {
    await openApp("/shopping/O-9");
    expect(await screen.findByText(/There is no order called/u)).toBeTruthy();
  });

  it("points at what else has this code", async () => {
    await openApp("/shopping/P-1", { seed: (run) => run("save_project", { name: "Tool shelf" }) });
    expect((await screen.findByRole("link", { name: "Open it" })).getAttribute("href")).toBe("/go/P-1");
  });
});
