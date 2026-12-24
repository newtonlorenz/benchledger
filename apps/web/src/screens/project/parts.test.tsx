import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Need, ProjectDetail } from "@benchledger/core/contract";
import type { TestApp } from "../../testing/app.js";
import { openApp, pick } from "../../testing/app.js";

const lamp = async (ai: TestApp["ai"]): Promise<ProjectDetail> => ai("get_project", { project: "Lamp" });
const line = async (ai: TestApp["ai"], name: string): Promise<Need> => (await lamp(ai)).needs.find((need) => need.name === name)!;
const group = async (title: RegExp): Promise<HTMLElement> => (await screen.findByRole("heading", { name: title })).closest("section")!;

/** A bit of everything: enough screws, too few inserts, uncounted shrink tube, nothing to connect it with. */
const workshop = async (run: TestApp["ai"]): Promise<void> => {
  await run("save_stock", {
    items: [
      { name: "M3x12 screw", count: 20, location: "Drawer 4" }, { name: "M3 insert", count: 6, location: "Drawer 4" }, { name: "Heat shrink" , location: "Box C" },
      { name: "Soldering iron", kind: "tool", location: "Main bench" }, { name: "Barrel jack", count: 3 }, { name: "Screw terminal", count: 5 }
    ]
  });
  await run("save_project", {
    name: "Lamp",
    parts: [
      { name: "Shade screws", quantity: 8, item: "M3x12 screw" }, { name: "M3 insert", quantity: 8, item: "M3 insert" }, { name: "Heat shrink", quantity: 2, item: "Heat shrink" },
      { name: "Soldering iron", item: "Soldering iron", reusable: true }, { name: "Power input", undecided: "Jack or terminal?", item: null, alternatives: ["Barrel jack", "Screw terminal"] },
      { name: "Dimmer", item: null, offers: [{ supplier: "Parts shop", url: "https://shop.example/dimmer", price: 6.9, currency: "EUR" }] }, { name: "Cable colour", item: null, undecided: "White or black?" }
    ]
  });
};

describe("a project's parts list", () => {
  it("says what stops the build and groups the parts by what to do", async () => {
    await openApp("/projects/lamp/parts", { seed: workshop });
    expect(await screen.findByText("2 parts to decide, 2 to buy and 1 to check before you can build this.")).toBeTruthy();
    expect(within(await group(/^To buy/u)).getByText("Only 6 pcs, 2 pcs short")).toBeTruthy();
    expect(within(await group(/^Ready/u)).getByText("Drawer 4")).toBeTruthy();
    expect(within(await group(/^Tools/u)).getByText("Soldering iron")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Dimmer at Parts shop, €6.90" }).getAttribute("href")).toBe("https://shop.example/dimmer");
  });

  it("shows the name that is on the shelf, and what the list calls it", async () => {
    await openApp("/projects/lamp/parts", { seed: workshop });
    const row = (await screen.findByRole("link", { name: "M3x12 screw" })).closest("li")!;
    expect(within(row).getByText("for Shade screws")).toBeTruthy();
    expect(screen.queryByText("for M3 insert")).toBeNull();
  });

  it("settles parts with one press: enough of one, a new item for another, a count for a third", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "I have it: M3 insert" }));
    await waitFor(async () => expect((await line(ai, "M3 insert")).item).toMatchObject({ quantity: 8, confidence: "estimated" }));
    await user.click(await screen.findByRole("button", { name: "I have it: Dimmer" }));
    await waitFor(async () => expect(await line(ai, "Dimmer")).toMatchObject({ state: "have", item: { name: "Dimmer", quantity: 1, confidence: "estimated" } }));
    await user.click(await screen.findByRole("button", { name: "Count Heat shrink" }));
    await user.type(await screen.findByLabelText("How many Heat shrink are there?"), "12{Enter}");
    await waitFor(async () => expect((await line(ai, "Heat shrink")).item).toMatchObject({ quantity: 12, confidence: "counted" }));
  });

  it("says that it put a part in the stock, and swaps it for one that was there under another name", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "Drag chain 10x10", count: 30, location: "Box C" }] });
      await run("save_project", { name: "Lamp", parts: [{ name: "Cable links", quantity: 12 }, { name: "Crimp tool", reusable: true }] });
    } });
    await user.click(await screen.findByRole("button", { name: "I have it: Crimp tool" }));
    expect(await screen.findByText("Added to your stock: Crimp tool")).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "I have it: Cable links" }));
    expect((await screen.findByText(/^Added to your stock: 12/u)).textContent).toBe("Added to your stock: 12\u00a0pcs Cable links");
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Pick from stock instead" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Pick from stock" }));
    expect(document.activeElement).toBe(dialog.getByLabelText("Search your stock"));
    // One press on it settles the part, and nothing that was made up stays behind.
    await user.click(await dialog.findByRole("button", { name: /^Drag chain/u }));
    await waitFor(async () => expect(await line(ai, "Cable links")).toMatchObject({ state: "have", item: { name: "Drag chain 10x10", quantity: 30 } }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await ai("find_stock", { queries: ["Cable links"] })).results[0]!.items).toEqual([]);
  });

  it("settles open questions by choosing an item or in words", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Use Screw terminal" }));
    await waitFor(async () => expect(await line(ai, "Power input")).toMatchObject({ state: "have", undecided: null, decided: "Screw terminal", item: { name: "Screw terminal" }, alternatives: [{ name: "Barrel jack" }] }));
    await user.click(within(await screen.findByRole("group", { name: "Cable colour: White or black?" })).getByRole("button", { name: "Black" }));
    await waitFor(async () => expect(await line(ai, "Cable colour")).toMatchObject({ undecided: null, decided: "Black", note: null }));
    // The answer stands where the question was, also in the shop.
    const row = (await screen.findByText("Decided: Black")).closest("li")!;
    expect(within(row).getByRole("link", { name: "Cable colour" })).toBeTruthy();
  });

  it("answers and changes a decision on the part itself", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("link", { name: "Cable colour" }));
    await user.type(within(await screen.findByRole("dialog", { name: "Cable colour" })).getByLabelText("White or black?"), "Black");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    await screen.findByText("Decided: Black");
    await user.click(screen.getByRole("link", { name: "Cable colour" }));
    await user.type(within(await screen.findByRole("dialog", { name: "Cable colour" })).getByLabelText("Decided"), " and flat");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await line(ai, "Cable colour")).toMatchObject({ undecided: null, decided: "Black and flat", state: "buy" }));
  });

  describe("something in stock with nearly the same name", () => {
    const oil = async (run: TestApp["ai"]): Promise<void> => {
      await run("save_stock", { items: [{ name: "Hardwax oil, clear", count: 2, location: "Cabinet B" }] });
      await run("save_project", { name: "Lamp", parts: [{ name: "Hardwax oil" }] });
    };
    it("asks whether it is this one, and shows its real name from then on", async () => {
      const { ai, user } = await openApp("/projects/lamp/parts", { seed: oil });
      const question = (await screen.findByText(/Is it this one\?$/u)).textContent;
      expect(question).toBe("Hardwax oil, clear, 2\u00a0pcs, Cabinet B. Is it this one?");
      await user.click(screen.getByRole("button", { name: "Yes, use Hardwax oil, clear for Hardwax oil" }));
      expect(await screen.findByRole("link", { name: "Hardwax oil, clear" })).toBeTruthy();
      // The longer name says it already.
      expect(screen.queryByText("for Hardwax oil")).toBeNull();
      expect(await line(ai, "Hardwax oil")).toMatchObject({ state: "have", item: { name: "Hardwax oil, clear" }, decided: null });
    });

    it("asks first when somebody says that they have it, so nothing is on record twice", async () => {
      const { ai, user, sent } = await openApp("/projects/lamp/parts", { seed: oil });
      await user.click(await screen.findByRole("button", { name: "I have it: Hardwax oil" }));
      expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Yes, use/u }));
      expect(sent.some(([op]) => op === "save_stock")).toBe(false);
      await user.click(screen.getByRole("button", { name: "No, I have another Hardwax oil" }));
      await waitFor(async () => expect(await line(ai, "Hardwax oil")).toMatchObject({ state: "have", item: { name: "Hardwax oil", quantity: 1 } }));
    });

    it("offers it on the part as well", async () => {
      const { ai, user } = await openApp("/projects/lamp/parts", { seed: oil });
      await user.click(await screen.findByRole("link", { name: "Hardwax oil" }));
      const dialog = within(await screen.findByRole("dialog", { name: "Hardwax oil" }));
      await user.click(dialog.getByRole("button", { name: "Yes, use it" }));
      await user.click(dialog.getByRole("button", { name: "Save" }));
      await waitFor(async () => expect((await line(ai, "Hardwax oil")).item?.name).toBe("Hardwax oil, clear"));
    });
  });

  it("says when nothing in stock matches, with advice only where it helps", async () => {
    const { user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("link", { name: "Dimmer" }));
    await user.click(await screen.findByRole("button", { name: "Find it in stock" }));
    const search = screen.getByLabelText("Search your stock");
    await user.clear(search);
    await user.type(search, "zebra");
    expect(await screen.findByText("Nothing in stock matches zebra.")).toBeTruthy();
    await user.type(search, " cable");
    expect(await screen.findByText("Nothing in stock matches zebra cable. Try fewer words.")).toBeTruthy();
  });

  it("lists what is in a finished project, and does not claim that any of it is there", async () => {
    const { user } = await openApp("/projects/lamp/parts?by=place", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "Pump", count: 4, location: "Box C" }] });
      await run("save_project", { name: "Lamp", stage: "done", parts: [{ name: "Pump" }, { name: "Hose" }] });
    } });
    // Once above the list, and not again on every line.
    expect(await screen.findAllByText(/The project is finished/u)).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Parts in it" })).toBeTruthy();
    // Nobody ever said that there is a hose.
    expect(screen.queryByText(/ready/iu)).toBeNull();
    expect(screen.queryByText("Box C")).toBeNull();
    expect(screen.queryByRole("img", { name: /2 parts/u })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reserve all" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "More for Pump" }));
    expect(screen.queryByRole("menuitem", { name: "Reserve for this project" })).toBeNull();
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeTruthy();
    await user.type(screen.getByLabelText("Add a part"), "2 clips{Enter}");
    expect(await screen.findByText("clips: 2 pcs.")).toBeTruthy();
  });

  it("takes a part from stock that goes by another name there", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await pick({ user }, "More for Dimmer", "Find it in stock");
    const dialog = within(await screen.findByRole("dialog"));
    const search = dialog.getByLabelText("Search your stock");
    await user.clear(search);
    await user.type(search, "barrel");
    await user.click(await dialog.findByRole("button", { name: /Barrel jack/u }));
    await waitFor(async () => expect((await line(ai, "Dimmer")).item?.name).toBe("Barrel jack"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("holds parts back for this project, and lets go of them again", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await pick({ user }, "More for Shade screws", "Reserve for this project");
    expect(await screen.findByText("Reserved for Lamp: Shade screws")).toBeTruthy();
    expect((await line(ai, "Shade screws")).setAside).toBe(8);
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await line(ai, "Shade screws")).setAside).toBe(0));
  });

  it("holds back only what still has to go in", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: async (run) => {
      await workshop(run);
      await run("save_stock", { items: [{ item: "Barrel jack", use: 1, project: "Lamp" }] });
      await run("save_stock", { items: [{ item: "M3x12 screw", use: 3, project: "Lamp" }] });
      await run("save_project", { project: "Lamp", parts: [{ name: "Plug", item: "Barrel jack" }] });
    } });
    // One plug is in already, so there is nothing to hold back.
    const plug = (await screen.findByRole("link", { name: "Barrel jack" })).closest("li")!;
    expect(within(plug).getByText("Already used")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reserve all" })).toBeNull();
    expect(screen.getByText("3 pcs used already, 17 pcs in stock")).toBeTruthy();
    await pick({ user }, "More for Shade screws", "Reserve for this project");
    expect(await screen.findByText(/in stock, reserved for Lamp/u)).toBeTruthy();
    expect(await line(ai, "Shade screws")).toMatchObject({ quantity: 8, used: 3, setAside: 5 });
    await user.click(screen.getByRole("radio", { name: "Where it is" }));
    const [screws, jack] = [await screen.findByRole("checkbox", { name: /Shade screws/u }), screen.getByRole("checkbox", { name: /Barrel jack/u })] as HTMLInputElement[];
    expect([screws!.checked, screws!.disabled, jack!.checked, jack!.disabled]).toEqual([true, false, true, true]);
    expect(screws!.closest("li")!.textContent).toMatch(/5\spcs$/u);
  });

  it("shows the line itself to somebody who comes by a link, with its answers", async () => {
    await openApp("/projects/lamp/parts/L-7", { seed: workshop });
    const row = (await screen.findByRole("link", { name: "Cable colour" })).closest("li")!;
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(row).getAllByRole("button").slice(0, 3).map((button) => button.textContent)).toEqual(["White", "Black", "Something else"]);
  });

  it("takes a part off the list to buy when somebody makes it, and says when it is made", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "I make it myself: Dimmer" }));
    expect(await screen.findByText("Dimmer: you make it yourself")).toBeTruthy();
    expect(within(await group(/^To make/u)).getByText("Dimmer")).toBeTruthy();
    expect((await line(ai, "Dimmer")).state).toBe("make");
    await user.click(screen.getByRole("button", { name: "It is made: Dimmer" }));
    await waitFor(async () => expect((await line(ai, "Dimmer")).state).toBe("have"));
  });

  it("asks how much one takes when the list counts pieces and the shelf grams", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "PETG white", kind: "material", unit: "g", count: 500 }] });
      await run("save_project", { name: "Lamp", parts: [{ name: "Clips", quantity: 4, unit: "pcs", item: "PETG white" }] });
    } });
    await user.type(await screen.findByLabelText("How many g for one?"), "15{Enter}");
    await waitFor(async () => expect(await line(ai, "Clips")).toMatchObject({ quantity: 60, unit: "g", state: "have" }));
  });

  it("needs one press for that when the part says it already", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "PETG white", kind: "material", unit: "g", count: 500 }] });
      await run("save_project", { name: "Lamp", parts: [{ name: "Clips", spec: "15 g each", quantity: 4, unit: "pcs", item: "PETG white" }] });
    } });
    expect((await screen.findByLabelText<HTMLInputElement>("How many g for one?")).value).toBe("15");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await line(ai, "Clips")).toMatchObject({ quantity: 60, unit: "g", state: "have" }));
  });

  it("moves what went into the version before on to this one", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "Pump", count: 1 }] });
      await run("save_project", { name: "Lamp", stage: "test", parts: [{ name: "Pump", item: "Pump" }] });
      await run("save_run", { project: "Lamp", process: "assemble", outcome: "good", materials: [{ item: "Pump", amount: 1 }], takeStock: true });
      await run("save_version", { project: "Lamp", changes: "Rounder" });
    } });
    expect(await screen.findByText("Built into v1")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Move it to v2: Pump" }));
    expect(await screen.findByText("Pump is moved to v2")).toBeTruthy();
    await waitFor(async () => expect((await line(ai, "Pump")).state).toBe("have"));
  });

  it("puts what an idea needs on the shopping list when asked to", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: (run) => run("save_project", { name: "Lamp", stage: "idea", parts: [{ name: "Dimmer" }] }) });
    await user.click(await screen.findByRole("button", { name: "Put on the shopping list" }));
    await waitFor(async () => expect((await lamp(ai)).stage).toBe("source"));
    expect(await screen.findByRole("button", { name: "I ordered this" })).toBeTruthy();
  });

  it("ticks parts off while walking from place to place", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("radio", { name: "Where it is" }));
    const drawer = await screen.findByRole("region", { name: "Drawer 4" });
    expect(screen.getAllByRole("region").map((place) => place.getAttribute("aria-label"))).toEqual(["Box C", "Drawer 4", "Main bench", "Not here yet"]);
    await user.click(within(drawer).getByRole("checkbox", { name: /Shade screws/u }));
    await waitFor(async () => expect((await line(ai, "Shade screws")).setAside).toBe(8));
  });

  it("adds a typed part with its amount and link, and finds it in stock", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: (run) => run("save_project", { name: "Lamp" }) });
    expect(await screen.findByRole("heading", { name: "No parts yet" })).toBeTruthy();
    await user.type(screen.getByLabelText("Add a part"), "4x M4 nut{Enter}");
    expect(await screen.findByText("M4 nut: 4 pcs, to buy.")).toBeTruthy();
    expect(await line(ai, "M4 nut")).toMatchObject({ quantity: 4, unit: "pcs" });
    expect((screen.getByLabelText("Add a part") as HTMLInputElement).value).toBe("");
  });

  it("keeps the cursor in the field for the next part, from the very first one on", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: (run) => run("save_project", { name: "Lamp" }) });
    const field = await screen.findByLabelText("Add a part");
    const add = (): HTMLElement => within(field.closest("form")!).getByRole("button", { name: "Add" });
    expect(screen.getByRole("button", { name: "Paste a list" })).toBeTruthy();
    await user.type(field, "4x M4 nut");
    await user.click(add());
    await screen.findByRole("link", { name: "M4 nut" });
    // The same field, so a phone keeps its keyboard open, and the same button under the thumb.
    expect(document.activeElement).toBe(field);
    expect(screen.queryByRole("button", { name: "Paste a list" })).toBeNull();
    await user.keyboard("Hose");
    await user.click(add());
    await waitFor(async () => expect((await lamp(ai)).needs.map((need) => need.name)).toEqual(["M4 nut", "Hose"]));
    await waitFor(() => expect((field as HTMLInputElement).value).toBe(""));
    expect(document.activeElement).toBe(field);
    await user.tab();
    expect(await screen.findByRole("button", { name: "Paste a list" })).toBeTruthy();
  });

  it("shows what it understood of a pasted list, and saves it as corrected", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: (run) => run("save_project", { name: "Lamp", parts: [{ name: "M3 nut", quantity: 2 }] }) });
    fireEvent.paste(await screen.findByLabelText("Add a part"), { clipboardData: { getData: () => "Reference,Value,Footprint,Qty\n\"R1,R2\",10k,R_0805,2\nC1,100nF,C_0603,1\nD1,LED,LED_0603,1" } });
    expect(await screen.findByRole("heading", { name: "3 parts" })).toBeTruthy();
    const first = screen.getByLabelText("Amount of part 1");
    await user.clear(first);
    await user.type(first, "x");
    expect(screen.getByText("Not a number")).toBeTruthy();
    await user.clear(first);
    await user.type(first, "5");
    await user.click(screen.getByRole("button", { name: /^Leave out LED/u }));
    await user.click(screen.getByRole("button", { name: "Add 2 parts" }));
    await waitFor(async () => expect((await lamp(ai)).needs.map(({ name, quantity }) => [name, quantity])).toEqual([["M3 nut", 2], ["10k resistor 0805", 5], ["100nF capacitor 0603", 1]]));
    expect(window.location.pathname).toBe("/projects/lamp/parts");
  });

  it("lets the person say which column is which", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts/paste", { seed: (run) => run("save_project", { name: "Lamp" }) });
    fireEvent.paste(await screen.findByRole("textbox", { name: "Parts list" }), { clipboardData: { getData: () => "Bauteil,Wie viele,Fach\nM3 nut,4,A-17\nM3 washer,8,A-18" } });
    await user.selectOptions(await screen.findByLabelText("Name comes from"), "Fach");
    await user.click(screen.getByRole("button", { name: "Add 2 parts" }));
    await waitFor(async () => expect((await lamp(ai)).needs.map(({ name, quantity, spec }) => [name, quantity, spec])).toEqual([["A-17", 4, null], ["A-18", 8, null]]));
  });

  it("explains when a pasted text has no parts in it, and keeps the text", async () => {
    const { user } = await openApp("/projects/lamp/parts/paste", { seed: (run) => run("save_project", { name: "Lamp" }) });
    const box = await screen.findByRole("textbox", { name: "Parts list" });
    await user.type(box, "- -");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("No parts were found in this. Put one part on each line.")).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Parts list" }) as HTMLTextAreaElement).value).toBe("- -");
  });

  it("edits a line and sends only what changed", async () => {
    const { ai, user, sent } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("link", { name: "Dimmer" }));
    const dialog = await screen.findByRole("dialog", { name: "Dimmer" });
    expect(within(dialog).getByText("Code L-6, to name it to an assistant")).toBeTruthy();
    // An assistant changes the same line while the dialog is open.
    await ai("save_project", { project: "Lamp", parts: [{ name: "Dimmer", spec: "5 V, touch" }] });
    await user.clear(within(dialog).getByLabelText("How many"));
    await user.type(within(dialog).getByLabelText("How many"), "2");
    await user.click(within(dialog).getByRole("button", { name: "Find it in stock" }));
    const search = within(dialog).getByLabelText("Search your stock");
    await user.clear(search);
    await user.type(search, "barrel");
    await user.click(await within(dialog).findByRole("button", { name: /Barrel jack/u }));
    await user.click(within(dialog).getByRole("switch", { name: "Optional" }));
    await user.clear(within(dialog).getByLabelText("Price"));
    await user.type(within(dialog).getByLabelText("Price"), "7,50");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await line(ai, "Dimmer")).toMatchObject({ quantity: 2, optional: true, spec: "5 V, touch", item: { name: "Barrel jack" }, offers: [{ supplier: "Parts shop", price: 7.5, currency: "EUR" }] }));
    const [, input] = sent.findLast(([op]) => op === "save_project")!;
    expect(Object.keys((input as { parts: object[] }).parts[0]!).sort()).toEqual(["id", "item", "offers", "optional", "quantity"]);
  });

  it("shows what a pack holds in the new unit, and says when a price means nothing in it", async () => {
    const offers = [{ supplier: "Filament shop", price: 20, currency: "EUR", packSize: 1000 }, { supplier: "Other shop", price: 1, currency: "EUR", packSize: 50 }];
    const { ai, user } = await openApp("/projects/reel/parts", { seed: (run) => run("save_project", { name: "Reel", parts: [{ name: "PETG", quantity: 2000, unit: "g", offers }] }) });
    const edit = async (unit: string, quantity: string) => {
      await user.click(await screen.findByRole("link", { name: "PETG" }));
      const dialog = await screen.findByRole("dialog", { name: "PETG" });
      for (const [label, text] of [["Unit", unit], ["How many", quantity]] as const) {
        await user.clear(within(dialog).getByLabelText(label));
        await user.type(within(dialog).getByLabelText(label), text);
      }
      const packs = within(dialog).getAllByLabelText<HTMLInputElement>("In a pack").map((field) => field.value);
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      return packs;
    };
    const saved = async () => (await ai("get_project", { project: "Reel" })).needs[0]!.offers.map(({ price, packSize }) => [price, packSize]);
    expect(await edit("kg", "2")).toEqual(["", "0.05"]);
    await waitFor(async () => expect(await saved()).toEqual([[20, 1], [1, 0.05]]));
    expect(await edit("mm", "5")).toEqual(["", "0.05"]);
    expect(await screen.findByText(/^Saved PETG\. The price at Filament shop was for 1 kg of PETG, so it was taken off\. The list is in mm now\. The price at Other shop/u)).toBeTruthy();
    expect(await saved()).toEqual([[null, 1], [null, 1]]);
  });

  it("adds something that could be used instead, and a shop from its link alone", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("link", { name: "Heat shrink" }));
    const dialog = await screen.findByRole("dialog", { name: "Heat shrink" });
    await user.click(within(dialog).getByText("Could be used instead"));
    await user.click(within(dialog).getByRole("button", { name: "Find something that would do" }));
    const search = within(dialog).getByLabelText("Search your stock");
    await user.clear(search);
    await user.type(search, "terminal");
    await within(dialog).findByRole("button", { name: /Screw terminal/u });
    await user.keyboard("{Enter}");
    await user.click(within(dialog).getByText("Where to buy it"));
    await user.click(within(dialog).getByRole("button", { name: "Add a shop" }));
    await user.type(within(dialog).getByLabelText("Link"), "nonsense");
    expect(within(dialog).getByText("This does not look like a link")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Link"));
    await user.type(within(dialog).getByLabelText("Link"), "www.shop.example/tube");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await line(ai, "Heat shrink")).toMatchObject({ item: { name: "Heat shrink" }, alternatives: [{ name: "Screw terminal" }], offers: [{ supplier: "shop.example", url: "https://www.shop.example/tube", price: null }] }));
  });

  it("keeps what was typed when saving fails", async () => {
    let broken = false;
    const { user } = await openApp("/projects/lamp/parts", {
      seed: workshop,
      respond: (path) => (broken && path.endsWith("/save_project") ? new Response(JSON.stringify({ ok: false, error: { code: "internal", message: "The disk is full." } }), { status: 500 }) : undefined)
    });
    await user.click(await screen.findByRole("link", { name: "Dimmer" }));
    const dialog = await screen.findByRole("dialog", { name: "Dimmer" });
    broken = true;
    await user.type(within(dialog).getByLabelText("Size or type"), "Touch");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The disk is full.")).toBeTruthy();
    expect((within(dialog).getByLabelText("Size or type") as HTMLInputElement).value).toBe("Touch");
  });

  it("takes the missing parts along to a new order", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "I ordered these" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByDisplayValue("Dimmer")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Shop"), "Parts shop");
    await user.click(within(dialog).getByRole("button", { name: "Save order" }));
    await waitFor(async () => expect((await lamp(ai)).orders[0]?.lines.map((one) => [one.name, one.quantity])).toEqual([["M3 insert", 2], ["Dimmer", 1]]));
    expect(await screen.findByRole("heading", { name: /^On its way/u })).toBeTruthy();
  });

  it("removes a line, and brings it back", async () => {
    const { ai, user } = await openApp("/projects/lamp/parts", { seed: workshop });
    await pick({ user }, "More for Dimmer", "Remove");
    await waitFor(async () => expect(await line(ai, "Dimmer")).toBeUndefined());
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await line(ai, "Dimmer")).toBeTruthy());
  });
});
