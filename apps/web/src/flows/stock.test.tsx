import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openApp } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";

const seed = (run: TestApp["ai"]) => run("save_stock", {
  items: [
    { name: "M3x12 screw", count: 84, location: "Drawer 4", category: "Fasteners" },
    { name: "PETG orange", kind: "material", estimate: 400, unit: "g", location: "Dry box", brand: "Prusament", specs: { nozzle_c: 245, color_hex: "#f07c21" } },
    { name: "Servo", count: 2, location: "Box A" }
  ]
});
const item = async ({ ai }: TestApp, name: string) => (await ai("find_stock", { queries: [name], limit: 1 })).results[0]!.items.find((one) => one.name === name);
const dialog = () => screen.findByRole("dialog", { name: /^(?:Add|Edit)/u });
const open = async (app: TestApp) => {
  await app.user.click(await screen.findByRole("button", { name: "Add stock" }));
  return within(await dialog());
};
const typing = () => screen.getByLabelText<HTMLTextAreaElement>(/One thing per line/u);
const save = (app: TestApp) => app.user.click(within(screen.getByRole("dialog", { name: /^(?:Add|Edit)/u })).getByRole("button", { name: /^(?:Save|Add to|Add machine)/u }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog", { name: /^(?:Add|Edit)/u })).toBeNull());

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("adding many things at once", () => {
  it("shows how each line is understood and saves them together", async () => {
    const app = await openApp("/stock", { seed });
    const flow = await open(app);
    await app.user.type(screen.getByLabelText("Where do they go?"), "Shelf 2");
    await app.user.click(typing());
    await app.user.paste("50 M3x12 screw\n2 rolls PLA black, dry box\nsoldering iron");
    expect(flow.getByText("In stock already, 84 pcs. Makes 134 pcs")).toBeTruthy();
    expect(flow.getByText("Will be added as material")).toBeTruthy();
    expect(flow.getByRole("heading", { name: "Understood as 3 things" })).toBeTruthy();
    await app.user.click(flow.getByRole("button", { name: "Save 3 things" }));
    await closed();
    expect(await item(app, "M3x12 screw")).toMatchObject({ quantity: 134, location: "Drawer 4" });
    expect(await item(app, "PLA black")).toMatchObject({ kind: "material", quantity: 2000, unit: "g", confidence: "estimated", location: "Dry box" });
    expect(await item(app, "Soldering iron")).toMatchObject({ kind: "tool", quantity: null, location: "Shelf 2" });
    expect(app.sent.filter(([op]) => op === "save_stock")).toHaveLength(1);

    // Offered for the next things, but only a tap puts them there.
    const next = await open(app);
    expect(screen.getByLabelText<HTMLInputElement>("Where do they go?").value).toBe("");
    expect(typing().value).toBe("");
    await app.user.click(next.getByRole("button", { name: "Shelf 2" }));
    expect(screen.getByLabelText<HTMLInputElement>("Where do they go?").value).toBe("Shelf 2");
  });

  it("saves once, however often the keys are pressed", async () => {
    const app = await openApp("/stock", { seed });
    await open(app);
    await app.user.click(typing());
    await app.user.paste("20 M3x12 screw\n5 rubber feet");
    const answer = fetch;
    vi.stubGlobal("fetch", async (...asked: Parameters<typeof fetch>) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return answer(...asked);
    });
    await app.user.keyboard("{Control>}{Enter}{Enter}{Enter}{/Control}");
    await closed();
    expect(app.sent.filter(([op]) => op === "save_stock")).toHaveLength(1);
    expect(await item(app, "M3x12 screw")).toMatchObject({ quantity: 104 });
    expect(screen.getByRole("button", { name: "Say where it is" })).toBeTruthy();
  });

  it("names the one thing that was added, and where it is", async () => {
    const app = await openApp("/stock", { seed });
    await open(app);
    await app.user.click(typing());
    await app.user.paste("2 packs of 50 m2 x 6 screws, drawer 4");
    await save(app);
    expect(await screen.findByText("Added M2 x 6 screws: 100 pcs, Drawer 4")).toBeTruthy();
    await open(app);
    await app.user.click(typing());
    await app.user.paste("superglue, nearly empty");
    await save(app);
    expect(await screen.findByText("Added Superglue: running low")).toBeTruthy();
  });

  it("asks about a number that may have been left in the name", async () => {
    const app = await openApp("/stock", { seed });
    const flow = await open(app);
    await app.user.click(typing());
    await app.user.paste("Header 40\nEnder 3\n20 rubber feet");
    expect(flow.getByRole("heading", { name: "Understood as 3 things" })).toBeTruthy();
    expect(flow.getByText("Do you have 40 of these?")).toBeTruthy();
    await app.user.click(flow.getByRole("button", { name: "2 to look at" }));
    expect(document.activeElement).toBe(flow.getByRole("button", { name: "Yes, 40\u00a0pcs" }));
    await app.user.click(flow.getByRole("button", { name: "Yes, 40\u00a0pcs" }));
    await app.user.click(flow.getByRole("button", { name: "No, just the name" }));
    expect(flow.queryByRole("button", { name: /to look at$/u })).toBeNull();
    await save(app);
    await closed();
    expect(await item(app, "Header")).toMatchObject({ quantity: 40, confidence: "counted" });
    expect((await item(app, "Ender 3"))!.quantity).toBeNull();
  });

  it("lets a line be put right before saving", async () => {
    const app = await openApp("/stock", { seed });
    const flow = await open(app);
    await app.user.type(typing(), "10 rubber feat, drawer 4");
    await app.user.click(flow.getByRole("button", { name: /Rubber feat/u }));
    const fix = within(flow.getByRole("group", { name: "Change Rubber feat" }));
    await app.user.clear(fix.getByLabelText("How many"));
    await app.user.type(fix.getByLabelText("How many"), "twelve");
    expect(fix.getByText("Type a number, or “about 200”.")).toBeTruthy();
    await app.user.clear(fix.getByLabelText("How many"));
    await app.user.type(fix.getByLabelText("How many"), "about 12");
    await app.user.selectOptions(fix.getByLabelText("Unit"), "pack");
    await app.user.selectOptions(fix.getByLabelText("Kind"), "consumable");
    await app.user.clear(fix.getByLabelText("Place"));
    await app.user.clear(fix.getByLabelText("Name"));
    // Enter finishes the line, not the list.
    await app.user.type(screen.getByLabelText("Name"), "Rubber feet{Enter}");
    expect(document.activeElement).toBe(flow.getByRole("button", { name: /Rubber feet/u }));
    await save(app);
    await closed();
    expect(await item(app, "Rubber feet")).toMatchObject({ quantity: 12, unit: "pack", confidence: "estimated", kind: "consumable", location: null });
  });

  it("does not save a thing without the amount that was typed wrong", async () => {
    const app = await openApp("/stock", { seed });
    const flow = await open(app);
    await app.user.click(typing());
    await app.user.paste("20 rubber feet\n7 brass knobs");
    await app.user.click(flow.getByRole("button", { name: /Brass knobs/u }));
    await app.user.keyboard("8o");
    await app.user.click(flow.getByLabelText("Unit"));
    // Straight to the main button, and it leads back to what is wrong.
    await save(app);
    expect(app.sent.filter(([op]) => op === "save_stock")).toEqual([]);
    const amount = () => flow.getByLabelText<HTMLInputElement>("How many");
    expect(document.activeElement).toBe(amount());
    await app.user.keyboard("{Escape}");
    expect(flow.getByText("“8o” is not an amount.")).toBeTruthy();
    await app.user.click(flow.getByRole("button", { name: "1 to look at" }));
    expect(amount().value).toBe("8o");
    expect(document.activeElement).toBe(amount());
    await app.user.keyboard("{Backspace}{Backspace}80{Enter}");
    await save(app);
    await closed();
    expect(await item(app, "Brass knobs")).toMatchObject({ quantity: 80 });
  });

  it("asks before it guesses wrong, and opens the line that needs you", async () => {
    const app = await openApp("/stock", { seed: async (run) => { await seed(run); await run("save_stock", { items: [{ name: "Servo", count: 1, location: "Box B", separate: true }] }); } });
    const flow = await open(app);
    await app.user.click(typing());
    await app.user.paste("3 rolls M3x12 screw\n5 servo");
    await save(app);
    expect(flow.getByText("This is kept in pcs. How many pcs is that?")).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>("Unit").value).toBe("pcs");
    await app.user.type(screen.getByLabelText("How many"), "300");
    await app.user.click(flow.getByRole("button", { name: "Done" }));
    await save(app);
    expect(flow.getByText("There are 2 of these in stock. Which one is it?")).toBeTruthy();
    await app.user.selectOptions(screen.getByLabelText("Which one"), screen.getByRole("option", { name: "Servo, Box B, 1\u00a0pc" }));
    await app.user.click(flow.getByRole("radio", { name: "That is all there is" }));
    await save(app);
    await closed();
    expect((await item(app, "M3x12 screw"))!.quantity).toBe(384);
    const servos = (await app.ai("find_stock", { queries: ["servo"] })).results[0]!.items.filter((one) => one.name === "Servo");
    expect(servos.map((one) => [one.location, one.quantity]).sort()).toEqual([["Box A", 2], ["Box B", 5]]);
  });

  it("keeps the list and its corrections when saving fails, and through a closed dialog", async () => {
    let down = true;
    const app = await openApp("/stock", { seed, respond: (path) => (down && path === "/api/ops/save_stock" ? new Response('{"ok":false,"error":{"code":"internal","message":"Not saved."}}', { status: 500 }) : undefined) });
    const flow = await open(app);
    await app.user.type(typing(), "7 brass knobs");
    await app.user.keyboard("{Control>}{Enter}{/Control}");
    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(typing().value).toBe("7 brass knobs");
    await app.user.click(flow.getByRole("button", { name: /Brass knobs/u }));
    // The cursor is in the amount already, and typing replaces it.
    await app.user.keyboard("8");
    // Escape closes the correction, not the dialog around it.
    await app.user.keyboard("{Escape}");
    expect(flow.queryByRole("group", { name: /^Change/u })).toBeNull();
    await app.user.click(flow.getByRole("button", { name: "Close" }));
    await closed();
    await open(app);
    expect(typing().value).toBe("7 brass knobs");
    down = false;
    await save(app);
    await closed();
    expect((await item(app, "Brass knobs"))!.quantity).toBe(8);
    expect(sessionStorage.getItem("benchledger.stock.list")).toBe("");
  });
});

describe("adding one thing with its details", () => {
  const one = async (app: TestApp) => {
    const flow = await open(app);
    await app.user.click(flow.getByRole("radio", { name: "One, with details" }));
    return flow;
  };

  it("needs only a name, and saves everything else that is given", async () => {
    const app = await openApp("/stock", { seed });
    const flow = await one(app);
    await save(app);
    expect(flow.getByText("Give it a name.")).toBeTruthy();
    await app.user.type(flow.getByLabelText("Name"), "PLA white");
    await app.user.type(flow.getByLabelText("How many"), "about 1.5");
    await app.user.selectOptions(flow.getByLabelText("Unit"), "kg");
    await app.user.selectOptions(flow.getByLabelText("Kind"), "material");
    await app.user.type(flow.getByLabelText("Warn me when fewer than"), "0.2");
    await app.user.type(flow.getByLabelText("Price"), "19.90");
    await app.user.type(flow.getByLabelText("Link"), "shop.example/pla");
    await app.user.click(flow.getByRole("button", { name: "Add a detail" }));
    await app.user.type(flow.getByPlaceholderText("Thread pitch"), "Diameter");
    await app.user.type(flow.getByLabelText("Value of Diameter"), "1.75");
    await save(app);
    await closed();
    expect(await item(app, "PLA white")).toMatchObject({ quantity: 1.5, unit: "kg", confidence: "estimated", kind: "material", lowAt: 0.2, unitCost: 19.9, currency: "EUR", url: "https://shop.example/pla", specs: { Diameter: 1.75 } });
  });

  it("starts from the line that was typed, and adds to what is in stock without moving it", async () => {
    localStorage.setItem("benchledger.stock.place", "Shelf 2");
    const app = await openApp("/stock", { seed });
    const flow = await open(app);
    await app.user.type(typing(), "16 M3x12 screw");
    await app.user.click(flow.getByRole("radio", { name: "One, with details" }));
    expect(flow.getByLabelText<HTMLInputElement>("Name").value).toBe("M3x12 screw");
    expect(flow.getByText("In stock already, 84 pcs. Makes 100 pcs.")).toBeTruthy();
    await app.user.type(flow.getByLabelText("Brand"), "Wera");
    expect(flow.getByText("Stays in Drawer 4.")).toBeTruthy();
    await app.user.click(flow.getByRole("button", { name: "Add to it" }));
    await closed();
    expect(await item(app, "M3x12 screw")).toMatchObject({ quantity: 100, brand: "Wera", location: "Drawer 4", category: "Fasteners" });
    await open(app);
    expect(typing().value).toBe("");
  });

  it("can be kept apart from its namesake", async () => {
    const app = await openApp("/stock", { seed });
    const flow = await one(app);
    await app.user.type(flow.getByLabelText("Name"), "servo");
    await app.user.click(flow.getByRole("radio", { name: "Keep it apart" }));
    await save(app);
    await closed();
    expect((await app.ai("find_stock", { queries: ["servo"] })).results[0]!.items).toHaveLength(2);
  });

  it("sends a photo after the thing is saved", async () => {
    const app = await openApp("/stock", { seed });
    URL.createObjectURL = () => "blob:photo";
    URL.revokeObjectURL = () => undefined;
    const flow = await one(app);
    await app.user.type(flow.getByLabelText("Name"), "Odd bracket");
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));
    await app.user.upload(flow.getByLabelText("Add a photo"), new File([png], "bracket.png", { type: "image/png" }));
    expect(flow.getByAltText("The photo you chose")).toBeTruthy();
    await save(app);
    await closed();
    await waitFor(async () => expect((await item(app, "Odd bracket"))!.photoIds).toHaveLength(1));
  });

  it("describes a machine by what it is, not by how many", async () => {
    const app = await openApp("/stock", { seed });
    const flow = await one(app);
    await app.user.type(flow.getByLabelText("Name"), "Small laser");
    await app.user.selectOptions(flow.getByLabelText("Kind"), "machine");
    expect(flow.queryByLabelText("How many")).toBeNull();
    expect(flow.getByRole("button", { name: "Add machine" })).toBeTruthy();
    await app.user.selectOptions(flow.getByLabelText("What it is"), "laser");
    // Nobody has to know how big it is, so that waits with the other details.
    const more = flow.getByText("Photo, working area, brand and other details").closest("details")!;
    expect(more.contains(flow.getByRole("group", { name: "Working area in mm", hidden: true }))).toBe(true);
    await app.user.type(flow.getByLabelText("Width"), "400");
    expect(more.open).toBe(false);
    await save(app);
    expect(more.open).toBe(true);
    expect(flow.getByText("Give all three sides in millimetres.")).toBeTruthy();
    await app.user.type(flow.getByLabelText("Depth"), "300");
    await app.user.type(flow.getByLabelText("Height"), "50");
    await save(app);
    await closed();
    expect((await item(app, "Small laser"))!.machine).toMatchObject({ type: "laser", volume: { x: 400, y: 300, z: 50 } });
  });
});

describe("editing", () => {
  it("changes only what was changed", async () => {
    const app = await openApp("/stock/I-2", { seed });
    await app.user.click(await screen.findByRole("button", { name: "Edit" }));
    const flow = within(await dialog());
    expect(flow.queryByRole("radio", { name: "Many at once" })).toBeNull();
    expect(flow.getByLabelText<HTMLInputElement>("How many").value).toBe("about 400");
    await app.user.clear(flow.getByLabelText("Brand"));
    await app.user.clear(flow.getByLabelText("Nozzle"));
    await app.user.type(flow.getByLabelText("Nozzle"), "250");
    await save(app);
    await closed();
    expect(app.sent.findLast(([op]) => op === "save_stock")![1]).toEqual({ items: [{ item: "I-2", brand: null, specs: { nozzle_c: 250 } }] });
    expect(await screen.findByText("250 °C")).toBeTruthy();
  });

  it("says from when it warns", async () => {
    const app = await openApp("/stock/I-1", { seed });
    await app.user.click(await screen.findByRole("button", { name: "Edit" }));
    await app.user.type(within(await dialog()).getByLabelText("Warn me when fewer than"), "20");
    await save(app);
    expect(await screen.findByText("M3x12 screw: you are warned when there are fewer than 20 pcs")).toBeTruthy();
    expect((await item(app, "M3x12 screw"))!.lowAt).toBe(20);
  });

  it("saves nothing when nothing was changed", async () => {
    const app = await openApp("/stock/I-2", { seed });
    await app.user.click(await screen.findByRole("button", { name: "Edit" }));
    await dialog();
    await save(app);
    await closed();
    expect(app.sent.some(([op]) => op === "save_stock")).toBe(false);
  });
});
