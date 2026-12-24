import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";
import { item, rows, seed } from "./stock-fixture.js";

beforeEach(() => localStorage.clear());

describe("the stock list", () => {
  it("invites you to begin when nothing is in stock", async () => {
    const { user } = await openApp("/stock");
    await screen.findByRole("heading", { name: "Nothing in stock yet" });
    await user.click(screen.getByRole("button", { name: "Add stock" }));
    expect(await screen.findByRole("dialog", { name: "Add stock" })).toBeTruthy();
  });

  it("answers what there is, how many and where, by place", async () => {
    await openApp("/stock", { seed });
    const drawer = await screen.findByRole("region", { name: "Drawer 4" });
    expect(within(drawer).getByRole("button", { name: "M3x12 screw: 84\u00a0pcs. Change" })).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "M3 nut: About 30\u00a0pcs, low. Change" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rubber feet: Not counted. Change" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Heat gun: Have it. Change" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "No place yet" })).toBeTruthy();
  });

  it("finds as you type and keeps the search in the address", async () => {
    const { user } = await openApp("/stock", { seed });
    await user.type(await screen.findByLabelText("Search stock"), "m3 x 12");
    await waitFor(() => expect(rows()).toEqual(["M3x12 screw"]));
    await waitFor(() => expect(location.search).toBe("?q=m3+x+12"));
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(rows()).toHaveLength(5));
    await waitFor(() => expect(location.search).toBe(""));
  });

  it("opens with the filters a link asks for, and changes them", async () => {
    const { user } = await openApp("/stock?place=Drawer%204&status=low", { seed });
    await screen.findByRole("button", { name: /^M3 nut/u });
    expect(rows()).toEqual(["M3 nut"]);
    await user.click(screen.getByRole("button", { name: /^Low or out/u }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    await user.selectOptions(screen.getByLabelText("Place"), "Dry box");
    await waitFor(() => expect(rows()).toEqual(["PETG orange"]));
    expect(location.search).toBe("?place=Dry+box");
    await user.selectOptions(screen.getByLabelText("What"), "Tools");
    expect(await screen.findByRole("heading", { name: "Nothing here" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show everything" }));
    await waitFor(() => expect(rows()).toHaveLength(5));
  });

  it("arranges by category and remembers it", async () => {
    const app = await openApp("/stock", { seed });
    await pick(app, "More for stock", "By category");
    expect(await screen.findByRole("region", { name: "Fasteners" })).toBeTruthy();
    expect(localStorage.getItem("benchledger.stock.grouping")).toBe("category");
  });

  it("shows what is on its way, also when it was never in stock", async () => {
    const { user } = await openApp("/stock", { seed: async (run) => {
      await seed(run);
      await run("save_order", { supplier: "Bolt shop", status: "ordered", lines: [{ name: "M3 nut", item: "I-2", quantity: 100 }, { name: "Gasket cord", quantity: 3 }] });
    } });
    expect(within(await screen.findByRole("region", { name: "Drawer 4" })).getByText(/^100\spcs on the way$/u)).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "On its way" })).getByText(/^3\spcs on the way$/u)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^On its way/u }));
    await waitFor(() => expect(rows()).toEqual(["M3 nut"]));
    await user.type(screen.getByLabelText("Search stock"), "gasket");
    await waitFor(() => expect(rows()).toEqual([]));
    expect(screen.getByRole("link", { name: "Gasket cord" })).toBeTruthy();
    expect(screen.queryByText(/Nothing called/u)).toBeNull();
  });

  it("keeps machines out of the way until they are asked for", async () => {
    const { user } = await openApp("/stock", { seed: async (run) => {
      await seed(run);
      await run("save_stock", { items: [{ name: "Bench printer", kind: "machine", location: "Main bench" }] });
    } });
    expect(await screen.findByText("5 things in 3 places, 1 low or out.")).toBeTruthy();
    expect(rows()).not.toContain("Bench printer");
    await user.type(screen.getByLabelText("Search stock"), "printer");
    await waitFor(() => expect(rows()).toEqual(["Bench printer"]));
  });

  it("offers what comes close, or adding it, when nothing matches", async () => {
    const { user } = await openApp("/stock", { seed });
    await user.type(await screen.findByLabelText("Search stock"), "m3 screwz");
    // Whole lines with their place and amount, above the button that adds one more.
    const near = await screen.findByRole("region", { name: "Nothing is called that. Is it one of these?" });
    expect(within(near).getByRole("link", { name: "M3 nut" })).toBeTruthy();
    expect(within(near).getAllByText("Drawer 4")[0]).toBeTruthy();
    const add = screen.getByRole("button", { name: "Add it to stock" });
    expect(near.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link", { name: "All changes" }).getAttribute("href")).toBe("/activity");
    await user.click(add);
    expect(((await screen.findByLabelText(/One thing per line/u)) as HTMLTextAreaElement).value).toBe("m3 screwz");
  });

  it("does not call it near when only the size is the same", async () => {
    const { user } = await openApp("/stock", { seed: (run) => run("save_stock", { items: [{ name: "Drill bit, 2.5 mm", count: 3 }] }) });
    await user.type(await screen.findByLabelText("Search stock"), "2.5 mm hex key");
    expect(await screen.findByRole("heading", { name: 'Nothing called "2.5 mm hex key"' })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Drill bit, 2.5 mm" })).toBeNull();
  });

  it("shows what was just added, whatever the list was narrowed to", async () => {
    const { user } = await openApp("/stock?place=Dry%20box&q=petg", { seed });
    await user.click(await screen.findByRole("button", { name: "Add stock" }));
    await user.type(await screen.findByLabelText(/One thing per line/u), "3 corks, drawer 4{Enter}felt");
    await user.click(screen.getByRole("button", { name: "Save 2 things" }));
    await waitFor(() => expect(rows()).toHaveLength(7));
    expect(screen.getAllByText("Just added")).toHaveLength(2);
    expect((screen.getByLabelText("Search stock") as HTMLInputElement).value).toBe("");
    expect(location.search).toBe("?new=I-6,I-7");
  });

  it("keeps what is only on the shopping list apart from what you have", async () => {
    const app = await openApp("/stock", { seed: async (run) => {
      await seed(run);
      await run("save_stock", { items: [{ name: "Hex key", kind: "tool", want: 1 }, { name: "Braid", want: 1 }] });
      await run("save_order", { supplier: "Shop", lines: [{ item: "Braid", quantity: 1 }] });
    } });
    const wished = within(await screen.findByRole("region", { name: "Not here yet" }));
    expect(wished.getByRole("button", { name: "Hex key: To buy. Change" })).toBeTruthy();
    expect(wished.getByRole("button", { name: "Braid: Not here yet. Change" })).toBeTruthy();
    expect(screen.getByText("5 things in 3 places, 1 low or out.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Low or out 1" })).toBeTruthy();
    await app.user.click(wished.getByRole("button", { name: /^Hex key/u }));
    await app.user.keyboard("1{Enter}");
    expect(await screen.findByText("6 things in 3 places, 1 low or out.")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "No place yet" })).getByRole("button", { name: "Hex key: 1\u00a0pc. Change" })).toBeTruthy();
  });

  it("calls low what somebody has to do something about, with what is on its way apart, and keeps the numbers whatever is chosen", async () => {
    const { user } = await openApp("/stock", { seed: async (run) => {
      await seed(run);
      await run("save_stock", { items: [{ name: "Pump", count: 0, location: "Shelf B" }] });
      await run("save_order", { supplier: "Pump shop", lines: [{ item: "Pump", quantity: 1 }, { name: "Gasket cord", quantity: 3 }] });
    } });
    await user.click(await screen.findByRole("button", { name: "Low or out 1" }));
    await waitFor(() => expect(rows()).toEqual(["M3 nut", "Pump"]));
    expect(within(screen.getByRole("region", { name: "Low, but more is on its way" })).getByText(/^1\spc on the way$/u)).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Place"), "Dry box");
    await screen.findByRole("heading", { name: "Nothing here" });
    expect(screen.getByRole("button", { name: "Low or out 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "On its way 2" })).toBeTruthy();
  });

  it("says the same number of low things as the Bench and the shopping list, without what was built in", async () => {
    const { user } = await openApp("/stock?status=low", { seed: async (run) => {
      await seed(run);
      await run("save_project", { name: "Waterer", stage: "make", parts: [{ name: "Pump", quantity: 1, unit: "pcs" }] });
      await run("save_stock", { items: [{ name: "Pump", count: 1, location: "Shelf B" }, { name: "Fuse", count: 0 }, { name: "Solder", level: "low" }] });
      await run("save_stock", { items: [{ item: "Pump", use: 1, project: "Waterer" }] });
    } });
    await screen.findByRole("button", { name: "Low or out 3" });
    const low = ["Fuse", "M3 nut", "Solder"];
    expect(rows().sort()).toEqual(low);
    await user.click(screen.getByRole("button", { name: "Low or out 3" }));
    expect(within((await screen.findByRole("link", { name: "Pump" })).closest("li")!).getByText("Built into Waterer")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pump: None left. Change" })).toBeTruthy();
    await user.click(screen.getAllByRole("link", { name: /^Shopping/u })[0]!);
    const list = within(await screen.findByRole("region", { name: "Running low" }));
    expect(list.getAllByRole("listitem").map((row) => within(row).getByRole("checkbox").closest("label")!.textContent).sort()).toEqual(low);
    await user.click(screen.getAllByRole("link", { name: /^Bench/u })[0]!);
    const bench = within((await screen.findByRole("heading", { name: "Running low" })).closest("section")!);
    expect(bench.getAllByRole("listitem").map((row) => within(row).getByRole("link").textContent).sort()).toEqual(low);
  });

  it("gives every low thing the same mark, and what has run out the stronger one", async () => {
    await openApp("/stock", { seed: (run) => run("save_stock", { items: [{ name: "Ties", level: "low" }, { name: "Nut", count: 2, lowAt: 5 }, { name: "Fuse", count: 0 }, { name: "Glue", level: "out" }, { name: "Cork", count: 9 }] }) });
    const mark = async (name: RegExp): Promise<string | undefined> => (await screen.findByRole("button", { name })).dataset.low;
    expect([await mark(/^Ties/u), await mark(/^Nut/u), await mark(/^Fuse/u), await mark(/^Glue/u), await mark(/^Cork/u)]).toEqual(["low", "low", "out", "out", undefined]);
    expect(document.querySelectorAll("[data-low] svg")).toHaveLength(4);
  });

  it("starts counting at the place whose name it stands beside", async () => {
    const { user } = await openApp("/stock", { seed });
    await user.click(await screen.findByRole("link", { name: "Count Drawer 4" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Drawer 4" })).toBeTruthy();
    // Its other number is fresh, so it is not asked for again.
    expect(await screen.findByRole("heading", { name: "M3 nut" })).toBeTruthy();
  });

  it("walks through the rows with the arrow keys and opens the first match with Enter", async () => {
    const { user } = await openApp("/stock", { seed });
    await user.click(await screen.findByLabelText("Search stock"));
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(document.activeElement?.textContent).toBe(rows()[1]);
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement?.textContent).toBe(rows()[0]);
    await user.type(screen.getByLabelText("Search stock"), "heat{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Heat gun" })).toBeTruthy();
  });
});

describe("changing an amount in its row", () => {
  it("counts, with the keyboard alone", async () => {
    const app = await openApp("/stock", { seed });
    await app.user.click(await screen.findByRole("button", { name: /^M3x12 screw: 84/u }));
    await app.user.keyboard("80");
    expect(screen.getByText("Sets it to 80 pcs. It was 84.")).toBeTruthy();
    expect(screen.queryByText(/Did you use/u)).toBeNull();
    await app.user.keyboard("{Enter}");
    expect(await screen.findByRole("button", { name: "M3x12 screw: 80\u00a0pcs. Change" })).toBeTruthy();
    expect(await item(app, "M3x12 screw")).toMatchObject({ quantity: 80, confidence: "counted" });
  });

  it("asks whether a much smaller number is what was used, and switches over", async () => {
    const app = await openApp("/stock", { seed });
    await app.user.click(await screen.findByRole("button", { name: /^M3x12 screw: 84/u }));
    await app.user.keyboard("4");
    expect(screen.getByText("Sets it to 4 pcs. It was 84.")).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Yes, used 4" }));
    expect((screen.getByRole("radio", { name: "Used" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("Leaves 80 pcs")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Yes, used 4" })).toBeNull();
    await app.user.keyboard("{Enter}");
    await waitFor(async () => expect((await item(app, "M3x12 screw")).quantity).toBe(80));
  });

  it("takes some away and adds some, a step at a time", async () => {
    const app = await openApp("/stock", { seed });
    await app.user.click(await screen.findByRole("button", { name: /^PETG orange: About 400/u }));
    await app.user.click(screen.getByRole("radio", { name: "Used" }));
    await app.user.click(screen.getByRole("button", { name: "10 more" }));
    await app.user.click(screen.getByRole("button", { name: "10 more" }));
    expect(screen.getByText("Leaves 380 g")).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await item(app, "PETG orange")).quantity).toBe(380));

    await app.user.click(await screen.findByRole("button", { name: /^PETG orange: About 380/u }));
    await app.user.click(screen.getByRole("radio", { name: "Got more" }));
    await app.user.type(screen.getByLabelText("Added, in g"), "1 kg");
    expect(screen.getByText("Makes 1.38 kg")).toBeTruthy();
    await app.user.keyboard("{Enter}");
    await waitFor(async () => expect((await item(app, "PETG orange")).quantity).toBe(1380));
  });

  it.each([["Counted", "12", "Sets it to 12 pcs. It was 84."], ["Roughly", "12", "Sets it to about 12 pcs. It was 84."], ["Used", "12", "Leaves 72 pcs"], ["Got more", "12", "Makes 96 pcs"]])("takes a number at once at %s", async (mode, typed, says) => {
    const app = await openApp("/stock", { seed });
    await app.user.click(await screen.findByRole("button", { name: /^M3x12 screw: 84/u }));
    if (mode !== "Counted") await app.user.click(screen.getByRole("radio", { name: mode }));
    await app.user.keyboard(typed);
    expect(screen.getByText(says)).toBeTruthy();
  });

  it("never offers a nought", async () => {
    const app = await openApp("/stock", { seed: (run) => run("save_stock", { items: [{ name: "Fuse", count: 0 }] }) });
    await app.user.click(await screen.findByRole("button", { name: /^Fuse: None left/u }));
    expect((screen.getByLabelText("Counted, in pcs") as HTMLInputElement).value).toBe("");
    await app.user.click(screen.getByRole("radio", { name: "Used" }));
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Type a number of pcs, such as 12.")).toBeTruthy();
  });

  it("asks whether something that was low still is", async () => {
    const app = await openApp("/stock", { seed: (run) => run("save_stock", { items: [{ name: "Ties", level: "low" }] }) });
    await app.user.click(await screen.findByRole("button", { name: /^Ties: Running low/u }));
    await app.user.keyboard("18{Enter}");
    expect(await screen.findByText(/^Ties: 18\spcs\. Still low\?$/u)).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Yes, still low" }));
    await waitFor(async () => expect(await item(app, "Ties")).toMatchObject({ quantity: 18, status: "low", lowAt: 19 }));
  });

  it("takes a rough answer for what nobody counts", async () => {
    const app = await openApp("/stock", { seed });
    await app.user.click(await screen.findByRole("button", { name: /^Rubber feet/u }));
    await app.user.keyboard("{Enter}");
    expect(screen.getByText("Type a number of pcs, such as 12.")).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Plenty" }));
    expect(await screen.findByRole("button", { name: "Rubber feet: Plenty. Change" })).toBeTruthy();
  });

  it("keeps what was typed when saving fails, and closes with Escape", async () => {
    let down = true;
    const app = await openApp("/stock", { seed, respond: (path) => (down && path === "/api/ops/save_stock" ? new Response('{"ok":false,"error":{"code":"internal","message":"The workshop did not answer."}}', { status: 500 }) : undefined) });
    await app.user.click(await screen.findByRole("button", { name: /^M3x12 screw/u }));
    await app.user.keyboard("79{Enter}");
    expect(await screen.findByText("The workshop did not answer.")).toBeTruthy();
    expect((screen.getByLabelText("Counted, in pcs") as HTMLInputElement).value).toBe("79");
    down = false;
    await app.user.keyboard("{Escape}");
    expect(screen.queryByLabelText("Counted, in pcs")).toBeNull();
    expect((await item(app, "M3x12 screw")).quantity).toBe(84);
  });

  it("shows a change made by an assistant without losing the search", async () => {
    const app = await openApp("/stock?q=nut", { seed });
    await screen.findByRole("button", { name: /^M3 nut: About 30/u });
    await app.ai("save_stock", { items: [{ name: "M3 nut", count: 12 }] });
    const { queryClient } = await import("../../api/hooks.js");
    await queryClient.invalidateQueries();
    expect(await screen.findByRole("button", { name: "M3 nut: 12\u00a0pcs, low. Change" })).toBeTruthy();
    expect(rows()).toEqual(["M3 nut"]);
  });
});

describe("the menu of a row", () => {
  it("moves, labels, edits and puts on the shopping list", async () => {
    const app = await openApp("/stock", { seed });
    await pick(app, "More for Rubber feet", "Put on the shopping list");
    expect(await screen.findByText(/^Rubber feet: 1\spc on the shopping list$/u)).toBeTruthy();
    await pick(app, "More for Rubber feet", "Move");
    await app.user.click(within(await screen.findByRole("dialog", { name: "Move Rubber feet" })).getByRole("button", { name: "Drawer 4" }));
    expect(await screen.findByText("Rubber feet moved to Drawer 4")).toBeTruthy();
    expect(await item(app, "Rubber feet")).toMatchObject({ want: 1, location: "Drawer 4" });
    await pick(app, "More for Rubber feet", "Edit details");
    await app.user.click(within(await screen.findByRole("dialog", { name: "Edit Rubber feet" })).getByRole("button", { name: "Close" }));
    await pick(app, "More for Rubber feet", "Print a label");
    const printed = within(await screen.findByRole("region", { name: "What will be printed" })).getAllByRole("listitem");
    expect(printed).toHaveLength(1);
    expect(printed[0]!.textContent).toContain("Rubber feet");
  });
});

describe("a warning, from the menu of a row", () => {
  it("opens the field for it right there", async () => {
    const app = await openApp("/stock", { seed });
    await pick(app, "More for M3x12 screw", "Warn me when low");
    expect(document.activeElement).toBe(await screen.findByLabelText("Warn me when fewer than"));
    await app.user.keyboard("20{Enter}");
    expect(await screen.findByText(/^You will be warned when fewer than 20\spcs of M3x12 screw are left$/u)).toBeTruthy();
    expect(await item(app, "M3x12 screw")).toMatchObject({ lowAt: 20, status: "in_stock" });
    // There is nothing to run low of.
    expect(within(screen.getByRole("link", { name: "Heat gun" }).closest("li")!).queryByRole("menuitem", { name: "Warn me when low", hidden: true })).toBeNull();
  });
});

describe("things without a place", () => {
  it("are put away one after the other", async () => {
    const app = await openApp("/stock", { seed: async (run) => {
      await seed(run);
      await run("save_stock", { items: [{ name: "Cork", count: 3 }, { name: "Felt", count: 2 }] });
    } });
    expect(screen.queryByRole("button", { name: "Say where it is" })).toBeNull();
    await app.user.click(await screen.findByRole("button", { name: "Say where they are" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Where is it?" }));
    expect(dialog.getByText("1 of 3")).toBeTruthy();
    expect(dialog.getAllByRole("listitem").map((place) => place.textContent)).toEqual(["Drawer 4", "Dry box", "Main bench"]);
    await app.user.click(dialog.getByRole("button", { name: "Drawer 4" }));
    expect(await dialog.findByText("Felt")).toBeTruthy();
    await app.user.type(dialog.getByLabelText("Where does it go?"), "New shelf{Enter}");
    expect(await dialog.findByText("Rubber feet")).toBeTruthy();
    await app.user.click(dialog.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Where is it?" })).toBeNull());
    expect(location.search).toBe("");
    expect([(await item(app, "Cork")).location, (await item(app, "Felt")).location, (await item(app, "Rubber feet")).location]).toEqual(["Drawer 4", "New shelf", null]);
  });
});

describe("several things at once", () => {
  const choose = async (app: TestApp, ...names: string[]) => {
    await pick(app, "More for stock", "Choose several");
    for (const name of names) await app.user.click(screen.getByRole("checkbox", { name }));
  };

  it("moves them to a place in use", async () => {
    const app = await openApp("/stock", { seed });
    await choose(app, "M3 nut", "Rubber feet");
    const bar = screen.getByRole("region", { name: "Selected things" });
    expect(within(bar).getByText("2 chosen")).toBeTruthy();
    await app.user.click(within(bar).getByRole("button", { name: "Move" }));
    await app.user.click(within(await screen.findByRole("dialog", { name: "Move 2 things" })).getByRole("button", { name: "Dry box" }));
    await waitFor(async () => expect((await item(app, "Rubber feet")).location).toBe("Dry box"));
    expect((await item(app, "M3 nut")).location).toBe("Dry box");
    expect(screen.queryByRole("region", { name: "Selected things" })).toBeNull();
  });

  it("puts them on the shopping list, and labels them", async () => {
    const app = await openApp("/stock", { seed });
    await choose(app, "M3 nut", "PETG orange");
    await app.user.click(screen.getByRole("button", { name: "Buy more" }));
    await waitFor(async () => expect((await item(app, "PETG orange")).want).toBe(1000));
    // It is low, so it is on the list already, with more than one.
    expect((await item(app, "M3 nut")).want).toBeNull();
    expect((await app.ai("get_shopping", {})).toBuy.map((line) => [line.name, line.quantity ?? line.suggested])).toEqual([["M3 nut", 70], ["PETG orange", 1000]]);
    await choose(app, "M3 nut", "PETG orange");
    await app.user.click(screen.getByRole("button", { name: "Labels" }));
    expect(within(await screen.findByRole("region", { name: "What will be printed" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("archives them, keeps them findable, and brings one back", async () => {
    const app = await openApp("/stock", { seed });
    await choose(app);
    await app.user.click(screen.getByRole("button", { name: "Choose all 5" }));
    await app.user.click(screen.getByRole("button", { name: "Archive" }));
    expect(await screen.findByRole("heading", { name: "Nothing in stock yet" })).toBeTruthy();
    await app.user.click(await screen.findByRole("button", { name: "Show 5 archived things" }));
    await app.user.click(within(screen.getByText("Heat gun").closest("li")!).getByRole("button", { name: "Bring back" }));
    await waitFor(() => expect(rows()).toEqual(["Heat gun"]));
  });
});
