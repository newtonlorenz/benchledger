import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MachineView, OpInput, Run } from "@benchledger/core/contract";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";

type Ai = TestApp["ai"];
const at = (minutesAgo: number): string => new Date(Date.now() - minutesAgo * 60_000).toISOString();
/** Codes: I-1 and I-2 are spools, I-3 the printer, I-4 the mill. */
const workshop = async (ai: Ai): Promise<void> => {
  await ai("save_stock", { items: [
    { name: "PETG orange", kind: "material", unit: "g", count: 400, location: "Shelf 2" },
    { name: "PLA black", kind: "material", unit: "g", count: 90, lowAt: 100 }
  ] });
  await ai("save_stock", { items: [
    { name: "Printer A1", kind: "machine", location: "Main bench", machine: { type: "3d_printer", volume: { x: 256, y: 256, z: 256 }, loaded: [{ slot: "AMS 1", item: "PLA black", label: "PLA black", color: "#1d1f20" }, { slot: "AMS 2", label: "Empty" }] } },
    { name: "Desktop mill", kind: "machine", machine: { type: "cnc", problem: "Collet is worn" } }
  ] });
};
const machine = async (ai: Ai, id: string): Promise<MachineView> => (await ai("list_machines", {})).machines.find((view) => view.item.id === id)!;
const card = async (name: string) => within((await screen.findByRole("heading", { name, level: 2 })).closest("section")!);
describe("the machines", () => {
  it("shows what each one is doing, holds and needs", async () => {
    const { ai, user } = await openApp("/machines", {
      seed: async (run) => {
        await workshop(run);
        await run("save_run", { title: "Planter", machine: "Printer A1", process: "print", status: "running", startedAt: at(30), estimateMinutes: 60 });
      }
    });
    const printer = await card("Printer A1");
    expect(printer.getByText("Busy")).toBeTruthy();
    expect(printer.getByText(/^About 30 min left, done around/u)).toBeTruthy();
    expect(await printer.findByRole("button", { name: "AMS 1: PLA black, 90\u00a0g, low. Change it" })).toBeTruthy();
    const mill = await card("Desktop mill");
    expect(mill.getByText("Needs repair")).toBeTruthy();
    await user.click(mill.getByRole("button", { name: "It is fixed" }));
    expect(await screen.findByText("Desktop mill is fixed")).toBeTruthy();
    expect((await machine(ai, "I-4")).machine.problem).toBeNull();
  });

  it("adds the first one from nothing but a name", async () => {
    const { ai, user } = await openApp("/machines");
    await user.click(await screen.findByRole("button", { name: "Add a machine" }));
    await user.type(await screen.findByLabelText("What do you call it?"), "Little printer");
    await user.click(screen.getByText("Size, place and what it holds"));
    await user.type(screen.getByLabelText("Width"), "180");
    await user.click(screen.getByRole("button", { name: "Add machine" }));
    // Half a size is not a size, and nothing is lost by saying so.
    expect(screen.getByRole("alert").textContent).toContain("all three sizes");
    await user.type(screen.getByLabelText("Depth"), "180");
    await user.type(screen.getByLabelText("Height"), "170,5");
    await user.click(screen.getByRole("button", { name: "Add a spool holder" }));
    await user.click(screen.getByRole("button", { name: "Add machine" }));
    expect(await screen.findByRole("heading", { name: "Little printer", level: 1 })).toBeTruthy();
    expect((await machine(ai, "I-1")).machine).toMatchObject({ type: "3d_printer", volume: { x: 180, y: 180, z: 170.5 }, loaded: [{ slot: "Spool", itemId: null }] });
  });
});

describe("what is loaded", () => {
  it("changes in two presses, and can be taken back", async () => {
    const { ai, user } = await openApp("/machines", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "AMS 2: empty. Change it" }));
    await user.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: /^PETG orange/u }));
    expect(await screen.findByText("PETG orange is in AMS 2")).toBeTruthy();
    expect((await machine(ai, "I-3")).machine.loaded).toMatchObject([{ slot: "AMS 1", itemId: "I-2" }, { slot: "AMS 2", itemId: "I-1", color: "#ef7a1f" }]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "AMS 2: empty. Change it" })).toBeTruthy();
  });

  it("takes something that is not in stock, empties and renames a slot, and removes it", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Another spool holder" }));
    expect(await screen.findByLabelText("What do you call this place?")).toHaveProperty("value", "AMS 3");
    await user.type(screen.getByLabelText("Search your stock"), "sample blue");
    await user.click(await screen.findByRole("button", { name: /^sample blue/u }));
    const blue = await screen.findByRole("button", { name: "AMS 3: sample blue. Change it" });
    expect((await machine(ai, "I-3")).machine.loaded[2]).toEqual({ slot: "AMS 3", itemId: null, label: "sample blue", color: "#2c62b5" });
    await user.click(blue);
    await user.click(await screen.findByRole("button", { name: "Nothing, it is empty" }));
    await user.click(await screen.findByRole("button", { name: "AMS 3: empty. Change it" }));
    await user.click(await screen.findByText("Rename or remove AMS 3"));
    const name = screen.getByLabelText("What do you call this place?");
    await user.clear(name);
    await user.type(name, "AMS 1");
    expect(screen.getByText("There is already one with this name")).toBeTruthy();
    await user.clear(name);
    await user.type(name, "External");
    await user.click(screen.getByRole("button", { name: "Rename" }));
    await user.click(await screen.findByRole("button", { name: "External: empty. Change it" }));
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(async () => expect((await machine(ai, "I-3")).machine.loaded).toHaveLength(2));
  });

  it("does not overwrite a spool someone else loaded in the meantime", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "AMS 2: empty. Change it" }));
    const orange = await within(await screen.findByRole("dialog")).findByRole("button", { name: /^PETG orange/u });
    await ai("save_stock", { items: [{ item: "I-3", machine: { loaded: [{ slot: "AMS 1", item: "PETG orange", label: "PETG orange" }] } }] });
    await user.click(orange);
    expect(await screen.findByText(/changed/iu)).toBeTruthy();
    expect((await machine(ai, "I-3")).machine.loaded).toMatchObject([{ slot: "AMS 1", itemId: "I-1" }]);
  });
});

describe("one machine", () => {
  const history = async (ai: Ai): Promise<void> => {
    await workshop(ai);
    await ai("save_run", { title: "Collar", machine: "Printer A1", process: "print", outcome: "good", startedAt: at(200), endedAt: at(140), recipe: "Tight PETG", settings: { nozzle_c: 245 }, materials: [{ item: "PETG orange", amount: 11, unit: "g" }] });
    await ai("save_run", { title: "Hook", machine: "Printer A1", process: "print", outcome: "failed", startedAt: at(130), endedAt: at(100), problems: ["stringing"] });
    await ai("save_run", { title: "Hook again", machine: "Printer A1", process: "print", outcome: "failed", endedAt: at(90), problems: ["stringing"] });
    await ai("save_run", { title: "Forgotten", machine: "Printer A1", process: "print", status: "running", startedAt: at(300), estimateMinutes: 60 });
    await ai("save_run", { title: "Later", machine: "Printer A1", process: "print", status: "planned" });
  };

  it("counts results honestly and asks for the result that is missing", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: history });
    const results = within((await screen.findByRole("heading", { name: "How it has been doing" })).closest("section")!);
    expect(results.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Good1", "Failed2", "Time spent1 h 30 min"]);
    expect(results.getByText("Keeps coming back: stringing (2 times).")).toBeTruthy();
    expect(screen.getByText("256 × 256 × 256 mm")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Usable" }));
    await user.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await ai("fetch", { id: "R-4" })).data).toMatchObject({ outcome: "usable" }));
    // Nobody stood beside it: it ended when it should have, not when the button was pressed.
    const run = (await ai("fetch", { id: "R-4" })).data as Run;
    expect(Date.parse(run.endedAt!) - Date.parse(run.startedAt!)).toBe(3_600_000);
    await user.click(await screen.findByRole("button", { name: "It is printing now" }));
    await waitFor(async () => expect((await ai("fetch", { id: "R-5" })).data).toMatchObject({ status: "running" }));
  });

  it("asks loudly for the result only when nobody knows how long it takes", async () => {
    await openApp("/machines", { seed: async (run) => {
      await workshop(run);
      await run("save_run", { title: "Planter", machine: "Printer A1", process: "print", status: "running", startedAt: at(30), estimateMinutes: 60 });
      await run("save_run", { title: "Tray", machine: "Desktop mill", process: "mill", status: "running" });
    } });
    expect((await screen.findByRole("button", { name: "Done or failed: Planter" })).className).toMatch(/plain/u);
    expect(screen.getByRole("button", { name: "Done or failed: Tray" }).className).toMatch(/main/u);
  });

  it("opens a print that belongs to no project", async () => {
    const { user } = await openApp("/machines/I-3", { seed: history });
    await user.click(await screen.findByRole("link", { name: "Hook" }));
    expect(await screen.findByRole("heading", { name: "Hook", level: 1 })).toBeTruthy();
    expect(within(screen.getByRole("main")).getAllByRole("link", { name: "Printer A1" })[0]!.getAttribute("href")).toBe("/machines/I-3");
    expect(window.location.search).toBe("?run=R-2");
  });

  it("is corrected, reported broken, put away and brought back", async () => {
    const app = await openApp("/machines/I-3", { seed: history });
    const { ai, user } = app;
    await pick(app, "More for Printer A1", "Edit");
    const place = await screen.findByLabelText("Where is it?");
    await user.clear(place);
    await user.type(screen.getByLabelText("Anything to remember about it"), "Hardened nozzle");
    await user.click(screen.getByRole("button", { name: "Remove AMS 2" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await machine(ai, "I-3")).item).toMatchObject({ location: null, notes: "Hardened nozzle", machine: { loaded: [{ slot: "AMS 1", itemId: "I-2" }] } }));
    await pick(app, "More for Printer A1", "Something is wrong with it");
    await user.type(await screen.findByLabelText("In a sentence"), "Belt is loose");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Noted. Printer A1 now shows as needing repair.")).toBeTruthy();
    expect(await screen.findByText("Belt is loose")).toBeTruthy();
    await pick(app, "More for Printer A1", "I no longer have it");
    await waitFor(() => expect(window.location.pathname).toBe("/machines"));
    expect((await ai("list_machines", {})).machines.map((view) => view.item.id)).toEqual(["I-4"]);
  });

  it("still opens what a machine made after it is gone", async () => {
    const seed = async (ai: Ai): Promise<void> => {
      await workshop(ai);
      await ai("save_run", { title: "Planter", machine: "Printer A1", process: "print", outcome: "good" });
      await ai("save_stock", { items: [{ item: "I-3", archived: true }, { item: "I-4", archived: true }] });
    };
    await openApp("/machines/I-3?run=R-1", { seed });
    expect(await screen.findByRole("heading", { level: 1, name: "Planter" })).toBeTruthy();
  });

  it.each([["I-3", "What it made is kept, with its recipes."], ["I-4", "Nothing was made on it."]])("says what is left of %s", async (id, words) => {
    await openApp(`/machines/${id}`, { seed: async (ai) => {
      await workshop(ai);
      await ai("save_run", { title: "Planter", machine: "Printer A1", process: "print", outcome: "good" });
      await ai("save_stock", { items: [{ item: "I-3", archived: true }, { item: "I-4", archived: true }] });
    } });
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("shows what was learned about it, wherever it was written down", async () => {
    await openApp("/machines/I-3", {
      seed: async (ai) => {
        await workshop(ai);
        await ai("save_project", { name: "Lamp" });
        await ai("add_notes", { notes: [{ title: "Belt changed in May", item: "I-3" }, { type: "lesson", title: "Printer A1 wants a brim", project: "Lamp" }, { type: "lesson", title: "Solder at 330", project: "Lamp" }] });
      }
    });
    const notes = within((await screen.findByRole("heading", { name: "Notes and lessons" })).closest("section")!);
    await waitFor(() => expect(notes.getAllByRole("heading", { level: 3 }).map((title) => title.textContent)).toEqual(["Belt changed in May", "Printer A1 wants a brim"]));
  });

  it("offers an old machine back, and knows what is not a machine", async () => {
    const { user } = await openApp("/machines/I-4", { seed: async (ai) => { await workshop(ai); await ai("save_stock", { items: [{ item: "I-4", archived: true }] }); } });
    await user.click(await screen.findByRole("button", { name: "Bring it back" }));
    expect(await screen.findByText("Collet is worn")).toBeTruthy();
  });

  it("sends someone looking for a spool to stock", async () => {
    await openApp("/machines/I-1", { seed: workshop });
    expect(await screen.findByText("This is not a machine")).toBeTruthy();
  });
});

describe("recipes and lessons", () => {
  const shared = { machine: "Printer A1", process: "print", materials: [{ item: "PETG orange", amount: 11, unit: "g" }] } satisfies OpInput<"save_run">;
  const past = async (ai: Ai): Promise<void> => {
    await workshop(ai);
    await ai("save_run", { ...shared, title: "Collar", outcome: "good", recipe: "Tight PETG", settings: { nozzle_c: 245 }, endedAt: at(140) });
    await ai("save_run", { ...shared, title: "Base", outcome: "usable", settings: { nozzle_c: 240 }, endedAt: at(130) });
    await ai("save_run", { ...shared, title: "Hook", outcome: "failed", problems: ["stringing"], endedAt: at(120) });
    await ai("save_run", { title: "Pocket", machine: "Desktop mill", process: "mill", outcome: "good", settings: { spindle_rpm: 9000 }, endedAt: at(110) });
    await ai("add_notes", { notes: [{ type: "lesson", title: "PETG strings at 250" }, { type: "lesson", title: "Birch needs a sharp bit" }] });
  };
  const titles = (): (string | null)[] => screen.getAllByRole("heading", { level: 2 }).map((title) => title.textContent);

  it("shows a few without anything to fill in", async () => {
    await openApp("/machines/what-worked", { seed: past });
    expect(await screen.findByRole("heading", { name: "Tight PETG" })).toBeTruthy();
    expect(titles()).toEqual(["Recipes", "Lessons", "Went well 2", "Did not work 1"]);
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("finds what is about a material and a machine when there are many", async () => {
    const { user } = await openApp("/machines/what-worked", { seed: async (ai) => { await past(ai); for (const size of [1, 2, 3]) await ai("save_run", { ...shared, title: `Clip ${size}`, outcome: "good", endedAt: at(100) }); } });
    await user.selectOptions(await screen.findByLabelText("Material"), await screen.findByRole("option", { name: "PETG" }));
    await waitFor(() => expect(screen.queryByText("Birch needs a sharp bit")).toBeNull());
    expect(window.location.search).toBe("?material=PETG");
    expect(screen.getByText("PETG strings at 250")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Machine"), "Desktop mill");
    expect(await screen.findByText("PETG strings at 250")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Tight PETG")).toBeNull());
    await user.selectOptions(screen.getByLabelText("Material"), "");
    expect(await screen.findByRole("link", { name: "Pocket" })).toBeTruthy();
  });

  it("answers a question asked the way people ask it, and can be shared", async () => {
    const { user } = await openApp("/machines/what-worked?machine=I-4", { seed: past });
    await user.selectOptions(await screen.findByLabelText("Machine"), "");
    await user.type(screen.getByRole("searchbox", { name: "Search" }), "PETG on the A1");
    await waitFor(() => expect(window.location.search).toBe("?q=PETG+on+the+A1"));
    await waitFor(() => expect(screen.queryByText("Pocket")).toBeNull());
    expect(screen.getByLabelText("Machine")).toHaveProperty("value", "I-3");
    // The machine in the question is a guess, so it can be let go of.
    await user.selectOptions(screen.getByLabelText("Machine"), "");
    expect(screen.getByLabelText("Machine")).toHaveProperty("value", "");
  });

  it("marks the recipe or lesson a link is about", async () => {
    await openApp("/machines/what-worked?run=R-1&note=N-1", { seed: past });
    expect((await screen.findByRole("heading", { name: "Tight PETG" })).closest("article")!.hasAttribute("data-open")).toBe(true);
    expect(screen.getByRole("heading", { name: "PETG strings at 250" }).closest("li")!.hasAttribute("data-open")).toBe(true);
  });

  it("shows a plain note that a link is about, and lets go of it", async () => {
    const app = await openApp("/go/N-3", { seed: async (ai) => { await past(ai); await ai("add_notes", { notes: [{ title: "The hall is dark" }] }); } });
    expect(await screen.findByRole("heading", { name: "The hall is dark" })).toBeTruthy();
    await pick(app, "More for The hall is dark", "Edit");
    expect(await screen.findByLabelText("What do you want to remember?")).toHaveProperty("value", "The hall is dark");
  });

  it("has a place for work done by hand, for no project", async () => {
    const { user } = await openApp("/machines/what-worked", { seed: (ai) => ai("save_run", { title: "Oil the hinges", process: "other", outcome: "good", settings: { oil: "Linseed" } }) });
    await user.click(await screen.findByRole("link", { name: "Oil the hinges" }));
    expect(await screen.findByRole("row", { name: "Oil Linseed" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Recipes and lessons" }));
    expect(await screen.findByRole("heading", { name: "Recipes and lessons", level: 1 })).toBeTruthy();
  });
});
