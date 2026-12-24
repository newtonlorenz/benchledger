import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { openApp, pick } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";
import { dayOf } from "./order-dates.js";
// The app loads screens when they are opened. Having them ready keeps the first test from timing out.
import "../screens/bench/bench.js";
import "../screens/shopping/shopping.js";
import "./order.js";

beforeEach(() => localStorage.clear());

const MAIL = `Thank you for your order at Volt & Wire
Order number: VW-20931
Expected delivery: tomorrow

2 x USB-C dimmer module 5V      €13.80
4 x Cell holder 18650           €7.60

Shipping  €4.90
Total     €26.30
Track your parcel: https://post.example/t/99`;

const open = async (user: TestApp["user"]) => {
  await user.click(await screen.findByRole("button", { name: "Add an order" }));
  return within(await screen.findByRole("dialog", { name: "Add an order" }));
};
const paste = (field: HTMLElement, text: string): void => void fireEvent.paste(field, { clipboardData: { getData: () => text } });
const purposeOf = (name: string): Promise<HTMLSelectElement> => screen.findByRole("combobox", { name: `What ${name} is for` });
const lastSaved = (sent: TestApp["sent"]) => sent.filter(([op]) => op === "save_order").at(-1)?.[1];

describe("adding an order", () => {
  it("fills itself in from a pasted confirmation and knows what a thing is for", async () => {
    const { ai, user } = await openApp("/shopping", { seed: (run) => run("save_project", { name: "Bedside lamp", parts: [{ name: "USB-C dimmer module", quantity: 1, unit: "pcs" }] }) });
    const dialog = await open(user);
    const box = dialog.getByRole("textbox", { name: "Paste the confirmation email or your cart" });
    expect(document.activeElement).toBe(box);
    paste(box, MAIL);
    expect(await dialog.findByText("Found 2 things, and the prices add up.")).toBeTruthy();
    expect((await purposeOf("USB-C dimmer module 5V")).value).toBe("Bedside lamp: USB-C dimmer module");
    expect((await purposeOf("Cell holder 18650")).value).toBe("Stock");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await ai("get_shopping", {})).open[0]).toMatchObject({
      supplier: "Volt & Wire", number: "VW-20931", total: 26.3, shipping: 4.9, trackingUrl: "https://post.example/t/99",
      lines: [{ name: "USB-C dimmer module 5V", quantity: 2, price: 13.8, needId: "L-1" }, { name: "Cell holder 18650", quantity: 4, price: 7.6, needId: null }]
    }));
    expect((await ai("get_shopping", {})).toBuy).toEqual([]);
    expect(await screen.findByText("Order saved. 1 thing is for Bedside lamp.")).toBeTruthy();
  });

  it("takes a can of oil for one can when the shelf counts cans", async () => {
    const { ai, user } = await openApp("/shopping", { seed: (run) => run("save_stock", { items: [{ name: "Hardwax oil, clear", count: 1, location: "Shelf A" }] }) });
    const dialog = await open(user);
    paste(dialog.getByRole("textbox", { name: "Paste the confirmation email or your cart" }), "Thank you for your order from Oak and Ember!\n1 x Hardwax oil, clear 375 ml   €31.00\nTotal €31.00");
    expect((await purposeOf("Hardwax oil, clear 375 ml")).value).toBe("Stock: Hardwax oil, clear, Shelf A");
    expect(dialog.queryByText(/give the amount in/u)).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await ai("get_shopping", {})).open[0]?.lines).toMatchObject([{ name: "Hardwax oil, clear 375 ml", itemId: "I-1", quantity: 1, unit: "pcs", price: 31 }]));
  });

  const desk = (run: TestApp["ai"]) => run("save_project", { name: "Desk tray", stage: "source", parts: [{ name: "Walnut blank", spec: "300 x 150 x 22 mm", quantity: 1, unit: "pcs" }] });
  const board = async (user: TestApp["user"]) => {
    const dialog = await open(user);
    await user.type(dialog.getByRole("combobox", { name: "Shop" }), "Timber yard");
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "Walnut board 400 x 200 x 20 mm");
    await user.selectOptions(await purposeOf("Walnut board 400 x 200 x 20 mm"), "Desk tray");
    return dialog;
  };

  it("asks whether it is what the project waits for, so that nobody buys it twice", async () => {
    const { ai, user } = await openApp("/shopping", { seed: desk });
    const dialog = await board(user);
    const asked = within(dialog.getByRole("group", { name: "Is Walnut board 400 x 200 x 20 mm the Walnut blank?" }));
    expect(asked.getByText(/^Is this the/u).textContent).toBe("Is this the Walnut blank, 300 x 150 x 22 mm, which Desk tray is waiting for?");
    await user.click(asked.getByRole("button", { name: "Yes" }));
    expect(dialog.queryByText(/^Is this the/u)).toBeNull();
    expect((await purposeOf("Walnut board 400 x 200 x 20 mm")).value).toBe("Desk tray: Walnut blank");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await ai("get_shopping", {})).toBuy).toEqual([]));
    expect((await ai("get_project", { project: "Desk tray" })).needs.map((need) => [need.name, need.state])).toEqual([["Walnut blank", "ordered"]]);
  });

  it("takes no for an answer, and keeps both", async () => {
    const { ai, user, sent } = await openApp("/shopping", { seed: desk });
    const dialog = await board(user);
    await user.click(dialog.getByRole("button", { name: "No, something else" }));
    expect(dialog.queryByText(/^Is this the/u)).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(lastSaved(sent)).toMatchObject({ lines: [{ project: "P-1", need: null }] }));
    await waitFor(async () => expect((await ai("get_project", { project: "Desk tray" })).needs.map((need) => [need.name, need.state])).toEqual([["Walnut blank", "buy"], ["Walnut board 400 x 200 x 20 mm", "ordered"]]));
  });

  it("lets you choose when the project waits for several things, each only once", async () => {
    const { ai, user } = await openApp("/shopping", { seed: async (run) => { await desk(run); await run("save_project", { project: "Desk tray", parts: [{ name: "Felt", quantity: 1, unit: "pcs" }] }); } });
    const dialog = await board(user);
    await user.selectOptions(dialog.getByRole("combobox", { name: "Desk tray is waiting for 2 things. Is this one of them?" }), "Walnut blank, 300 x 150 x 22 mm");
    await user.click(dialog.getByRole("button", { name: "Add a thing" }));
    await user.type(dialog.getByRole("textbox", { name: "Thing 2" }), "Wool sheet");
    await user.selectOptions(await purposeOf("Wool sheet"), "Desk tray");
    await user.click(within(dialog.getByRole("group", { name: "Is Wool sheet the Felt?" })).getByRole("button", { name: "Yes" }));
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await ai("get_shopping", {})).toBuy).toEqual([]));
  });

  it("asks about a name that is nearly the same, before it ends up as something new", async () => {
    const { user } = await openApp("/shopping", { seed: (run) => run("save_project", { name: "Bedside lamp", stage: "source", parts: [{ name: "Dimmer module", quantity: 1, unit: "pcs" }] }) });
    const dialog = await open(user);
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "Dimmer module 12V blue");
    const asked = within(await dialog.findByRole("group", { name: "Is Dimmer module 12V blue the Dimmer module?" }));
    await user.click(asked.getByRole("button", { name: "No, something else" }));
    expect((await purposeOf("Dimmer module 12V blue")).value).toBe("Stock");
    expect(dialog.queryByText(/^Is this the/u)).toBeNull();
  });

  it("asks about the same size of the same stuff, which a shop calls by a word of its own", async () => {
    const { user } = await openApp("/shopping", { seed: async (run) => {
      await desk(run);
      await run("save_stock", { items: [{ name: "M4 x 30 socket head screws", count: 2, lowAt: 10, location: "Drawer 1" }] });
    } });
    const dialog = await open(user);
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "Walnut board 300x150x22mm planed");
    expect((await dialog.findByText(/^Is this the/u)).textContent).toBe("Is this the Walnut blank, 300 x 150 x 22 mm, which Desk tray is waiting for?");
    // Another size of it is another thing.
    await user.clear(dialog.getByRole("textbox", { name: "Thing 1" }));
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "Walnut board 500x90x20mm planed");
    expect(dialog.queryByText(/^Is this the/u)).toBeNull();
  });

  it("asks about what is on the shopping list for no project in particular", async () => {
    const { ai, user } = await openApp("/shopping", { seed: (run) => run("save_stock", { items: [{ name: "M4 x 30 socket head screws", count: 2, lowAt: 10, location: "Drawer 1" }, { name: "M4 x 30 threaded rod, brass", count: 60 }] }) });
    const dialog = await open(user);
    await user.type(dialog.getByRole("combobox", { name: "Shop" }), "Bolt shop");
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "M4 x 30 screws");
    expect((await dialog.findByText(/^Is this the/u)).textContent).toBe("Is this the M4 x 30 socket head screws on your shopping list?");
    await user.click(dialog.getByRole("button", { name: "Yes" }));
    expect(dialog.queryByText(/^Is this the/u)).toBeNull();
    // Nobody is asked twice about the same thing.
    await user.click(dialog.getByRole("button", { name: "Add a thing" }));
    await user.type(dialog.getByRole("textbox", { name: "Thing 2" }), "M4 x 30 black screws");
    expect(dialog.queryByText(/^Is this the/u)).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await ai("get_shopping", {})).open[0]?.lines).toMatchObject([{ name: "M4 x 30 screws", itemId: "I-1" }, { name: "M4 x 30 black screws", itemId: null }]));
  });

  it("says so when the text holds nothing, and lets you write instead", async () => {
    const { ai, user } = await openApp("/shopping");
    const dialog = await open(user);
    await user.type(dialog.getByRole("textbox", { name: "Paste the confirmation email or your cart" }), "hello");
    await user.click(dialog.getByRole("button", { name: "Fill in the order" }));
    expect(await dialog.findByText("No things were found in this. Write them below.")).toBeTruthy();
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(document.activeElement).toBe(dialog.getByRole("combobox", { name: "Shop" })));
    await user.keyboard("Bolt shop");
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "M3 washer{Enter}");
    await waitFor(() => expect(document.activeElement).toBe(dialog.getByRole("textbox", { name: "Thing 2" })));
    await user.keyboard("Clamp");
    await user.type(dialog.getByRole("textbox", { name: "How many of Clamp" }), "2");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await ai("get_shopping", {})).open[0]?.lines).toMatchObject([{ name: "M3 washer", quantity: 1 }, { name: "Clamp", quantity: 2 }]));
  });

  it("points at numbers and links it cannot read, and forgets the complaint once they are changed", async () => {
    const { user, sent } = await openApp("/shopping");
    const dialog = await open(user);
    await user.type(dialog.getByRole("combobox", { name: "Shop" }), "Bolt shop");
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "Clamp");
    await user.type(dialog.getByRole("textbox", { name: "How many of Clamp" }), "some");
    await user.type(dialog.getByRole("textbox", { name: "Price of Clamp" }), "cheap");
    await user.type(dialog.getByRole("textbox", { name: "Total" }), "lots");
    await user.type(dialog.getByRole("textbox", { name: "Link to the order", hidden: true }), "not a link");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    expect(await dialog.findAllByText("Use a number")).toHaveLength(3);
    expect(dialog.getByText("This is not a link")).toBeTruthy();
    expect(lastSaved(sent)).toBeUndefined();
    await user.type(dialog.getByRole("textbox", { name: "How many of Clamp" }), "{Backspace}{Backspace}{Backspace}{Backspace}3");
    await user.type(dialog.getByRole("textbox", { name: "Total" }), "{Backspace}{Backspace}{Backspace}{Backspace}");
    expect(dialog.queryByText("Use a number")).toBeNull();
  });

  it("asks how much of something that is weighed, and says what the shelf counts in", async () => {
    const { user } = await openApp("/shopping", { seed: (run) => run("save_stock", { items: [{ name: "PLA black", unit: "g", count: 500, location: "Dry box" }] }) });
    const dialog = await open(user);
    await user.type(dialog.getByRole("combobox", { name: "Shop" }), "Filament shop");
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "PLA black");
    expect((await purposeOf("PLA black")).value).toBe("Stock, Dry box");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    expect(await dialog.findByText("How many g?")).toBeTruthy();
    await user.type(dialog.getByRole("combobox", { name: "Unit of PLA black" }), "roll");
    expect(await dialog.findByText("In stock it is counted in g, so give the amount in g.")).toBeTruthy();
  });

  it("lets somebody say it is for something else, or take a line out", async () => {
    const { user, sent } = await openApp("/shopping", { seed: (run) => run("save_stock", { items: [{ name: "Clamp", count: 1, location: "Wall" }] }) });
    const dialog = await open(user);
    await user.type(dialog.getByRole("combobox", { name: "Shop" }), "Bolt shop");
    paste(dialog.getByRole("textbox", { name: "Thing 1" }), "2 Clamp\n3 Washer\n");
    await user.selectOptions(await purposeOf("Clamp"), "Stock, as something new");
    await user.click(dialog.getByRole("button", { name: "Remove Washer" }));
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(lastSaved(sent)).toEqual({ supplier: "Bolt shop", lines: [{ name: "Clamp", unit: "pcs", price: null, quantity: 2, need: null, item: null }] }));
  });

  it("can say that a thing is for a project that has not asked for it", async () => {
    const { ai, user } = await openApp("/shopping", { seed: (run) => run("save_project", { name: "Walnut desk tray" }) });
    const dialog = await open(user);
    await user.type(dialog.getByRole("combobox", { name: "Shop" }), "Oak and Ember");
    const arrives = dialog.getByRole<HTMLSelectElement>("combobox", { name: "Arrives" });
    expect([...arrives.options].slice(0, 3).map((option) => option.text)).toEqual(["No date yet", "Today", "Tomorrow"]);
    // "Monday 28 Dec", whatever today is.
    const monday = [...arrives.options].find((option) => option.value && new Date(`${option.value}T00:00`).getDay() === 1)!;
    await user.selectOptions(arrives, monday);
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "Felt pads");
    await user.type(dialog.getByRole("textbox", { name: "How many of Felt pads" }), "8");
    await user.type(dialog.getByRole("textbox", { name: "Price of Felt pads" }), "3.20");
    await user.selectOptions(await purposeOf("Felt pads"), "Walnut desk tray");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    expect(await screen.findByText("Order saved. 1 thing is for Walnut desk tray.")).toBeTruthy();
    expect((await ai("get_shopping", {})).open[0]).toMatchObject({ total: 3.2, expectedAt: monday.value, lines: [{ name: "Felt pads", quantity: 8, projectName: "Walnut desk tray" }] });
    expect((await ai("get_project", { project: "P-1" })).needs).toMatchObject([{ name: "Felt pads", quantity: 8 }]);
    await user.click(await screen.findByRole("button", { name: "Show" }));
    await pick({ user }, "More for Oak and Ember", "Edit");
    expect((await purposeOf("Felt pads")).value).toBe("Walnut desk tray");
  });

  it("takes any day, and says when a total does not fit the prices", async () => {
    const { user } = await openApp("/shopping");
    const dialog = await open(user);
    await user.selectOptions(dialog.getByRole("combobox", { name: "Arrives" }), "Another day");
    expect(dialog.getByLabelText<HTMLInputElement>("Arrives").type).toBe("date");
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "Clamp");
    await user.type(dialog.getByRole("textbox", { name: "Price of Clamp" }), "9.30");
    await user.type(dialog.getByRole("textbox", { name: "Total" }), "12");
    expect(dialog.getByText("The prices add up to €9.30")).toBeTruthy();
  });

  it("asks for a name instead of leaving out a line with a price", async () => {
    const { user, sent } = await openApp("/shopping");
    const dialog = await open(user);
    await user.type(dialog.getByRole("combobox", { name: "Shop" }), "Bolt shop");
    await user.type(dialog.getByRole("textbox", { name: "How many of thing 1" }), "3");
    expect(dialog.getByRole<HTMLInputElement>("textbox", { name: "Price of thing 1" }).placeholder).toBe("For all 3");
    await user.type(dialog.getByRole("textbox", { name: "Price of thing 1" }), "12.50");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    expect(await dialog.findByText("What is it?")).toBeTruthy();
    expect(document.activeElement).toBe(dialog.getByRole("textbox", { name: "Thing 1" }));
    expect(lastSaved(sent)).toBeUndefined();
    await user.keyboard("Clamp");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(lastSaved(sent)).toMatchObject({ total: 12.5, lines: [{ name: "Clamp", quantity: 3, price: 12.5 }] }));
    expect(await screen.findByText("Order saved.")).toBeTruthy();
  });

  it("says when a pasted order does not add up, and what it did not understand", async () => {
    const { user } = await openApp("/shopping");
    const dialog = await open(user);
    paste(dialog.getByRole("textbox", { name: "Paste the confirmation email or your cart" }), "2 x Clamp €5.00\n€99.00 goes back on your card for the other parcel, as you asked us!\nTotal €30.00");
    expect(await dialog.findByText("Found 1 thing, but the prices do not add up to the total. Look them over.")).toBeTruthy();
    expect(dialog.getByText(/^Not understood: "€99.00 goes back on your card for the other parcel/u)).toBeTruthy();
  });

  it("keeps what was typed when saving fails", async () => {
    let down = true;
    const { ai, user } = await openApp("/shopping", { respond: (path) => (down && path === "/api/ops/save_order" ? new Response(JSON.stringify({ ok: false, error: { code: "internal", message: "The disk is full." } }), { status: 500 }) : undefined) });
    const dialog = await open(user);
    await user.type(dialog.getByRole("combobox", { name: "Shop" }), "Bolt shop");
    await user.type(dialog.getByRole("textbox", { name: "Thing 1" }), "Clamp");
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    expect(await screen.findByText("The disk is full.")).toBeTruthy();
    expect(dialog.getByRole<HTMLInputElement>("textbox", { name: "Thing 1" }).value).toBe("Clamp");
    down = false;
    await user.click(dialog.getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await ai("get_shopping", {})).open).toHaveLength(1));
  });
});

describe("opening an order from elsewhere", () => {
  it("starts a new one from Add", async () => {
    const { user } = await openApp("/shopping");
    await pick({ user }, "Add something", "Something I ordered");
    expect(await screen.findByRole("dialog", { name: "Add an order" })).toBeTruthy();
  });

  it("leads from the Bench to where the amounts can be given", async () => {
    const { user } = await openApp("/", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "Vice" }] });
      await run("save_order", { supplier: "Bolt shop", expectedAt: dayOf(new Date()), lines: [{ name: "Clamp", quantity: 2, unit: "pcs" }] });
    } });
    await user.click(await screen.findByRole("button", { name: "Not all of it" }));
    expect(await screen.findByRole("heading", { name: "How many came?" })).toBeTruthy();
    expect(window.location.pathname + window.location.search).toBe("/shopping/O-1?receive");
  });
});
