import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { ItemDetail, StockEvent } from "@benchledger/core/contract";
import { anItem } from "../../flows/stock-fixture.js";
import { focusOpened } from "../../shell/opened.js";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";
import { consequence } from "./amount.js";
import { whatHappened } from "./history.js";
import { purpose, trust } from "./item-amount.js";
import { item, onADesk, rows, seed } from "./stock-fixture.js";

beforeEach(() => localStorage.clear());

describe("one item", () => {
  it("shows beside the list on a desk, and closing keeps the search", async () => {
    onADesk();
    const app = await openApp("/stock?q=m3", { seed });
    await app.user.click(await screen.findByRole("link", { name: "M3x12 screw" }));
    const pane = await screen.findByRole("region", { name: "M3x12 screw" });
    expect(within(pane).getByRole("heading", { name: "M3x12 screw" })).toBeTruthy();
    expect(rows()).toEqual(["M3 nut", "M3x12 screw"]);
    await app.user.click(within(pane).getByRole("link", { name: "Close" }));
    await waitFor(() => expect(location.pathname + location.search).toBe("/stock?q=m3"));
  });

  it("counts with a reason that ends up in the history", async () => {
    const app = await openApp("/stock/I-1", { seed });
    await app.user.click(await screen.findByRole("button", { name: "Used some" }));
    await app.user.keyboard("4");
    await app.user.type(screen.getByLabelText("Why, or what for"), "Lamp foot");
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Used 4 pcs")).toBeTruthy();
    expect(screen.getByText("Lamp foot")).toBeTruthy();
    expect((await item(app, "M3x12 screw")).quantity).toBe(80);
  });

  it("answers the question about how many are left, and says so without a code", async () => {
    const app = await openApp("/stock/I-1", { seed: async (run) => {
      await seed(run);
      await run("ask_maker", { questions: [{ title: "How many M3x12 screws are left?", answer: "number", unit: "pcs", item: "I-1" }] });
    } });
    await app.user.click(await screen.findByRole("button", { name: "Count" }));
    await app.user.keyboard("80");
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText('M3x12 screw: 80 pcs. "How many M3x12 screws are left?" is answered by your count: 80 pcs')).toBeTruthy();
    expect((await app.ai("workshop_overview", {})).forYou).toEqual([]);
  });

  it("moves to a new place and out of any place", async () => {
    const app = await openApp("/stock/I-1", { seed });
    await app.user.click(await screen.findByRole("button", { name: "Move" }));
    await app.user.type(screen.getByLabelText("Where does it go?"), "Shelf 9{Enter}");
    await waitFor(async () => expect((await item(app, "M3x12 screw")).location).toBe("Shelf 9"));
    await waitFor(() => expect(screen.queryByLabelText("Where does it go?")).toBeNull());
    await app.user.click(screen.getByRole("button", { name: "Move" }));
    await app.user.click(screen.getByRole("button", { name: "It has no place any more" }));
    // Ready to type, without another tap.
    await app.user.click(await screen.findByRole("button", { name: "Give it a place" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Where does it go?"));
  });

  it("goes on the shopping list and off again", async () => {
    const app = await openApp("/stock/I-2", { seed });
    await app.user.click(await screen.findByRole("button", { name: "Buy more" }));
    // Enough to have twice what the warning asks for, as on the shopping list.
    expect((screen.getByLabelText("How many do you want to buy?") as HTMLInputElement).value).toBe("70");
    await app.user.click(screen.getByRole("button", { name: "Put on the list" }));
    await app.user.click(await screen.findByRole("button", { name: "Buying 70\u00a0pcs" }));
    await app.user.click(screen.getByRole("button", { name: "Take off the list" }));
    await waitFor(async () => expect((await item(app, "M3 nut")).want).toBeNull());
  });

  it("is archived and removed without a question, with a way back", async () => {
    const app = await openApp("/stock/I-4", { seed });
    await pick(app, "More for Heat gun", "Archive, keep its history");
    expect(await screen.findByText("Archived, so the stock list leaves it out.")).toBeTruthy();
    // Nothing would be printed for it.
    await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Print a label", hidden: true })).toBeNull());
    await pick(app, "More for Heat gun", "Remove, it was a mistake");
    await waitFor(() => expect(location.pathname).toBe("/stock"));
    await app.user.click((await screen.findAllByRole("button", { name: "Undo" })).at(-1)!);
    await waitFor(async () => expect((await app.ai("get_item", { item: "I-4" })).item.name).toBe("Heat gun"));
  });

  it("tells what it is for, how it is known and what else is written down", async () => {
    await openApp("/stock/I-3", {
      seed: async (run) => {
        await seed(run);
        await run("save_project", { name: "Lamp", parts: [{ name: "PETG orange", quantity: 120, unit: "g", item: "I-3", setAside: 120 }] });
        await run("save_order", { supplier: "Filament shop", lines: [{ name: "PETG orange", item: "I-3", quantity: 1000, unit: "g" }] });
        await run("save_run", { title: "Lamp foot", materials: [{ item: "I-3", amount: 30, unit: "g" }] });
        await run("add_notes", { notes: [{ item: "I-3", title: "Prints best at 245" }] });
      }
    });
    expect(await screen.findByText(/A guess from just now, by Claude Code/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Lamp120\sg/u })).toBeTruthy();
    expect(screen.getByText("120 g reserved for Lamp, so 280 g free.")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /Filament shop/u }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /^Lamp foot30\sg/u })).toBeTruthy();
    expect(screen.getByText("Prints best at 245")).toBeTruthy();
    expect(screen.getByText("#f07c21")).toBeTruthy();
  });

  it("is where the keyboard lands after a search, with Count as the first stop", async () => {
    const { user } = await openApp("/stock/I-1", { seed });
    await screen.findByRole("button", { name: "Count" });
    act(focusOpened);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("M3x12 screw, 84\u00a0pcs, Drawer 4");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Count" }));
    await user.keyboard("{Enter}80{Enter}");
    expect(await screen.findByText(/^M3x12 screw: 80\spcs$/u)).toBeTruthy();
  });

  it("takes photos and lets you choose the first one", async () => {
    const app = await openApp("/stock/I-1", { seed });
    await screen.findByRole("button", { name: "Add a photo" });
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));
    // The camera of a phone calls every one of them the same.
    await app.user.upload(screen.getByLabelText("Photo"), [new File([png], "image.png", { type: "image/png" }), new File([png, new Uint8Array(1)], "image.png", { type: "image/png" })]);
    expect(await screen.findByText("M3x12 screw: 2 photos added")).toBeTruthy();
    const [first, second] = (await item(app, "M3x12 screw")).photoIds;
    await app.user.click(await screen.findByRole("button", { name: "Show first" }));
    await waitFor(async () => expect((await item(app, "M3x12 screw")).photoIds).toEqual([second, first]));
  });

  it("sends machines to their own page", async () => {
    await openApp("/stock/I-1", { seed: (run) => run("save_stock", { items: [{ name: "Bench printer", kind: "machine" }] }) });
    await waitFor(() => expect(location.pathname).toBe("/machines/I-1"));
  });

  it("is plain about a code nobody knows", async () => {
    await openApp("/stock/I-99", { seed });
    expect(await screen.findByRole("heading", { name: "I-99 is not in stock any more" })).toBeTruthy();
  });
});

describe("what comes first on the page of an item", () => {
  it("is a place, where there is none, before anybody counts", async () => {
    const { user } = await openApp("/stock/I-5", { seed });
    const place = await screen.findByRole("button", { name: "Give it a place" });
    expect(place.compareDocumentPosition(screen.getByRole("button", { name: "Count" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/Nobody has said/u)).toBeNull();
    await user.click(place);
    await user.keyboard("Kitchen drawer{Enter}");
    // The keyboard is back at the button, which is called Move now.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move" })));
  });

  it("is only what is being changed, once something is", async () => {
    const { user } = await openApp("/stock/I-1", { seed });
    await user.click(await screen.findByRole("button", { name: "Count" }));
    expect(["Used some", "Got more", "Move", "Buy more"].filter((name) => screen.queryByRole("button", { name }))).toEqual([]);
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(await screen.findByRole("button", { name: "Count" }));
    await user.click(screen.getByRole("button", { name: "Move" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(await screen.findByRole("button", { name: "Move" }));
  });

  it("is where to put it and buying another, for a single tool, with counting in the menu", async () => {
    const app = await openApp("/stock/I-4", { seed });
    expect(await screen.findByRole("button", { name: "Move" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Buy more" })).toBeTruthy();
    expect(["Count", "Used some", "Got more"].filter((name) => screen.queryByRole("button", { name }))).toEqual([]);
    expect(await screen.findByRole("heading", { name: "Details" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "How the amount changed" })).toBeNull();
    await pick(app, "More for Heat gun", "Got more");
    await app.user.keyboard("2{Enter}");
    await waitFor(async () => expect(await item(app, "Heat gun")).toMatchObject({ quantity: 2 }));
    // Two of them can be counted.
    expect(await screen.findByRole("button", { name: "Count" })).toBeTruthy();
  });

  it("is that it went into a project, for what nobody is short of", async () => {
    await openApp("/stock/I-6", { seed: async (run) => {
      await seed(run);
      await run("save_project", { name: "Waterer", stage: "make", parts: [{ name: "Pump", quantity: 1, unit: "pcs" }] });
      await run("save_stock", { items: [{ name: "Pump", count: 1, location: "Shelf B" }] });
      await run("save_stock", { items: [{ item: "Pump", use: 1, project: "Waterer" }] });
    } });
    expect(await screen.findByText("Built into Waterer.")).toBeTruthy();
  });

  it("is that it came, or is not wanted any more, for what was only ever on the shopping list", async () => {
    const wished = (run: TestApp["ai"]) => run("save_stock", { items: [{ name: "Oscilloscope", kind: "tool", want: 1 }] });
    const app = await openApp("/stock/I-1", { seed: wished });
    expect(await screen.findByText(/^1\spc on the shopping list\.$/u)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Used some" })).toBeNull();
    await app.user.click(screen.getByRole("button", { name: "Take off my list" }));
    expect(await screen.findByText("Oscilloscope is off your list")).toBeTruthy();
    expect(location.pathname).toBe("/stock");
    await app.user.click(screen.getByRole("button", { name: "Undo" }));
    await app.user.click(await screen.findByRole("link", { name: "Oscilloscope" }));
    await app.user.click(await screen.findByRole("button", { name: "I got it" }));
    expect(await screen.findByRole("button", { name: "Give it a place" })).toBeTruthy();
    expect(await item(app, "Oscilloscope")).toMatchObject({ quantity: 1, confidence: "counted", want: null });
  });

  it("is a field for the warning, when the menu was asked for it", async () => {
    const app = await openApp("/stock/I-3", { seed });
    await pick(app, "More for PETG orange", "Warn me when low");
    expect(document.activeElement).toBe(await screen.findByLabelText("Warn me when fewer than"));
    await app.user.keyboard("500{Enter}");
    expect(await screen.findByText(/^You will be warned when less than 500\sg of PETG orange is left$/u)).toBeTruthy();
    expect(await item(app, "PETG orange")).toMatchObject({ lowAt: 500, status: "low" });
    expect(await screen.findByText("Low", { ignore: "[aria-hidden] *" })).toBeTruthy();
    await pick(app, "More for PETG orange", "Warn me when low");
    await app.user.click(await screen.findByRole("button", { name: "Do not warn me" }));
    await waitFor(async () => expect((await item(app, "PETG orange")).lowAt).toBeNull());
  });
});

describe("the ledger", () => {
  const event = (more: Partial<StockEvent>): StockEvent => ({ id: "E-1", itemId: "I-1", at: "2026-06-01T10:00:00.000Z", kind: "count", delta: 0, after: 10, unit: "pcs", actor: { kind: "person", name: "You" }, reason: null, projectId: null, runId: null, orderId: null, ...more } as StockEvent);

  it("says in words what each entry did", () => {
    expect([
      whatHappened(event({ delta: 10 }), true), whatHappened(event({ delta: 0 }), false), whatHappened(event({ delta: -3 }), false), whatHappened(event({ delta: 2 }), false), whatHappened(event({ after: null }), false),
      whatHappened(event({ kind: "add", delta: 5 }), false), whatHappened(event({ kind: "receive", delta: 5 }), false), whatHappened(event({ kind: "return", delta: 1 }), false), whatHappened(event({ kind: "lost", delta: -2 }), false), whatHappened(event({ kind: "reversal" }), false), whatHappened(event({ kind: "estimate", after: 400, unit: "g" }), false)
    ]).toEqual(["Counted 10\u00a0pcs", "Counted, still the same", "Counted, 3\u00a0pcs fewer than thought", "Counted, 2\u00a0pcs more than thought", "Counted", "Got 5\u00a0pcs more", "5\u00a0pcs arrived", "1\u00a0pc came back", "Lost 2\u00a0pcs", "Put back as it was", "Roughly 400\u00a0g"]);
  });

  it("says how far a number can be trusted", () => {
    const now = new Date().toISOString();
    const counted = anItem("I-1", "Nut", { quantity: 10, confidence: "counted", countedAt: now });
    expect(trust({ ...counted, sinceCount: -1 }, [event({ id: "E-2", kind: "use", delta: -1 }), event({})])).toBe("Counted just now. 1\u00a0pc used since.");
    // Only a name says anything about who it was.
    const byKim = [event({ at: now, actor: { kind: "person", name: "Kim" } })];
    expect([trust(counted, byKim), trust(counted, byKim, "Kim")]).toEqual(["Counted just now by Kim.", "Counted just now by you."]);
    // A later count that was undone does not take the credit.
    expect(trust(counted, [event({ id: "E-3", kind: "reversal" }), event({ id: "E-2", at: "2026-06-02T10:00:00.000Z", actor: { kind: "agent", name: "Claude" } }), ...byKim])).toBe("Counted just now by Kim.");
    expect(trust({ ...counted, confidence: "unverified" }, [])).toBe("Nobody has checked this number. Count it when you are next to it.");
    expect(trust(anItem("I-1", "Ties", { level: "plenty" }), [])).toBe("Nobody counts these. It is only a rough idea.");
    expect(trust(anItem("I-1", "Ties"), [])).toBe("");
    expect(trust(anItem("I-1", "Ties", { level: "out", want: 1, status: "wanted" }), [])).toBe("1\u00a0pc on the shopping list.");
    expect(trust(anItem("I-1", "Saw", { kind: "tool" }), [])).toBe("");
  });

  it("says who is holding on to it, and what it went into", () => {
    const pump = anItem("I-1", "Pump", { quantity: 3, setAside: 1, available: 2 });
    const use = (projectName: string, need: object) => ({ projectName, need: { itemId: "I-1", reusable: false, setAside: 0, state: "have", wentInto: null, ...need } }) as unknown as ItemDetail["usedIn"][number];
    expect(purpose(pump, [use("Waterer", { setAside: 1 }), use("Lamp", {})])).toEqual(["1\u00a0pc reserved for Waterer, so 2\u00a0pcs free."]);
    expect(purpose({ ...pump, quantity: 0, setAside: 0 }, [use("Waterer", {}), use("Lamp", { state: "buy" })])).toEqual(["Built into Waterer."]);
  });

  it("says what using or getting some will come to", () => {
    const nuts = { quantity: 10, unit: "pcs" };
    expect([consequence(nuts, "use", 12), consequence(nuts, "add", null), consequence({ quantity: null, unit: "pcs" }, "use", 2), consequence({ quantity: null, unit: "pcs" }, "add", 2), consequence(nuts, "count", 10)]).toEqual([
      "More than the 10\u00a0pcs on record. It will show none left and ask for a count.", "10\u00a0pcs now", "Nobody has counted these, so it will still say so.", "Makes 2\u00a0pcs", "Still 10\u00a0pcs"
    ]);
    const flour = { quantity: 1500, unit: "g" };
    expect([consequence(flour, "count", 1200), consequence(flour, "count", 200), consequence({ quantity: 3, unit: "roll" }, "count", 1), consequence({ quantity: null, unit: "pcs" }, "count", 4), consequence({ quantity: 4, unit: "pcs" }, "count", 0)]).toEqual([
      "Sets it to 1.2\u00a0kg. It was 1.5.", "Sets it to 200\u00a0g. It was 1.5\u00a0kg.", "Sets it to 1\u00a0roll. It was 3\u00a0rolls.", "Sets it to 4\u00a0pcs.", "Sets it to 0\u00a0pcs. It was 4."
    ]);
  });
});
