import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { OpInput, Run } from "@benchledger/core/contract";
import { queryClient } from "../../api/hooks.js";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";
import { rowsFor } from "./runs-compare.js";
import { suggestName } from "./runs-recipe.js";

type Ai = TestApp["ai"];
const day = (ago: number): string => new Date(Date.now() - ago * 86_400_000).toISOString();
/** Two tries at the shade that differ in two settings, and one other part. */
const lamp = async (ai: Ai): Promise<void> => {
  await ai("save_stock", { items: [{ name: "PETG white", kind: "material", unit: "g", count: 800 }, { name: "Printer A1", kind: "machine", machine: { type: "3d_printer" } }] });
  await ai("save_project", { name: "Lamp" });
  const shared = { project: "Lamp", machine: "Printer A1", process: "print", materials: [{ item: "PETG white", amount: 155, unit: "g" }] } satisfies OpInput<"save_run">;
  await ai("save_run", { ...shared, title: "Shade v1", outcome: "failed", endedAt: day(9), problems: ["too thin"], settings: { nozzle_c: 235, outer_wall_mm_s: 120, bed_c: 70 } });
  await ai("save_run", { ...shared, title: "Collar ring", outcome: "good", endedAt: day(8), settings: { nozzle_c: 220 } });
  await ai("save_run", { ...shared, title: "Shade v2", outcome: "usable", endedAt: day(7), note: "Faint bands", settings: { nozzle_c: 245, outer_wall_mm_s: 90, bed_c: 70, seam: "rear" } });
};
const saved = async (ai: Ai, id: string): Promise<Run> => (await ai("fetch", { id })).data as Run;
const row = async (title: string) => within((await screen.findByRole("heading", { name: title, level: 3 })).closest("li")!);

describe("the prints of a project", () => {
  it("shows each try with what changed since the last one of the same part", async () => {
    await openApp("/projects/lamp/runs", { seed: lamp });
    const second = await row("Shade v2");
    expect(second.getByText("Since Shade v1")).toBeTruthy();
    expect(second.getByText("245 °C").parentElement!.textContent).toContain("Nozzle 235");
    expect(second.getByText("90 mm/s").parentElement!.textContent).toContain("Outer wall 120");
    expect(second.queryByText(/Bed/u)).toBeNull();
    // Nothing to compare with, so it says what its settings were.
    expect((await row("Collar ring")).getByText("220 °C")).toBeTruthy();
    expect((await row("Shade v1")).getByText("Too thin.")).toBeTruthy();
    expect(screen.getByText("3 finished: 1 good, 1 usable, 1 failed.")).toBeTruthy();
  });

  it("explains itself when nothing has been made", async () => {
    const { user } = await openApp("/projects/lamp/runs", { seed: (ai) => ai("save_project", { name: "Lamp" }) });
    expect(await screen.findByText("Nothing has been made yet")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Print or job" }));
    expect(await screen.findByRole("heading", { name: "Lamp v1" })).toBeTruthy();
  });

  it("keeps a long history out of the way until it is asked for", async () => {
    const { user } = await openApp("/projects/lamp/runs", {
      seed: async (ai) => {
        await ai("save_project", { name: "Lamp" });
        for (let index = 0; index < 45; index += 1) await ai("save_run", { title: `Clip ${index}`, project: "Lamp", process: "print", outcome: "good", endedAt: day(index + 1) });
      }
    });
    await row("Clip 0");
    expect(screen.queryByRole("heading", { name: "Clip 44" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show 5 older" }));
    expect(screen.getByRole("heading", { name: "Clip 44" })).toBeTruthy();
  });
});

describe("one print", () => {
  it("sets it beside the previous try, or beside any other", async () => {
    const { user } = await openApp("/projects/lamp/runs", { seed: lamp });
    await user.click(await screen.findByRole("link", { name: "Shade v2" }));
    // What differs is open. What does not, or is known for one only, is folded away.
    const [first] = await screen.findAllByRole("table", { hidden: true });
    const lines = (table: HTMLElement): (string | null)[] => within(table).getAllByRole("rowheader", { hidden: true }).map((name) => name.textContent);
    expect(lines(first!)).toEqual(["Nozzle", "Outer wall", "Went wrong"]);
    expect(screen.getByRole("row", { name: "Nozzle 235 °C 245 °C" })).toBeTruthy();
    expect(screen.getByRole("row", { name: "Went wrong too thin Nothing" })).toBeTruthy();
    const folded = (title: RegExp): HTMLElement => within(screen.getByText(title).closest("details")!).getByRole("table", { hidden: true });
    expect(lines(folded(/^Written down for only one/u))).toEqual(["Seam"]);
    expect(lines(folded(/^The same both times/u))).toContain("Bed");
    await user.selectOptions(screen.getByLabelText("Compare with"), "Collar ring, good");
    expect(await screen.findByRole("row", { name: "Nozzle 220 °C 245 °C" })).toBeTruthy();
    expect(window.location.search).toBe("?with=R-2");
    await user.selectOptions(screen.getByLabelText("Compare with"), "none");
    expect(await screen.findByRole("row", { name: "Nozzle 245 °C" })).toBeTruthy();
  });

  it("says that nothing is written down, also when others are there to compare with", async () => {
    await openApp("/projects/lamp/runs/R-5", { seed: async (run) => { await lamp(run); await run("save_run", { project: "Lamp", title: "Bare", process: "print", outcome: "good" }); await run("save_run", { project: "Lamp", title: "Hook", process: "print", outcome: "good" }); } });
    expect(await screen.findByText(/^No settings are written down\./u)).toBeTruthy();
    expect(screen.getByLabelText("Compare with")).toBeTruthy();
  });

  it("copies the settings of any, and keeps those of a good one as a recipe until told otherwise", async () => {
    const app = await openApp("/projects/lamp/runs/R-3", { seed: lamp });
    const { ai, user } = app;
    await user.click(await screen.findByRole("button", { name: "Copy Shade v2 settings" }));
    expect(await screen.findByText("Copied Shade v2 settings")).toBeTruthy();
    expect(await navigator.clipboard.readText()).toContain("Nozzle: 245 °C\nBed: 70 °C\nOuter wall: 90 mm/s\nSeam: rear\nResult: usable\nNote: Faint bands");
    expect(screen.queryByRole("button", { name: "Keep as a recipe" })).toBeNull();
    await ai("save_run", { run: "R-3", outcome: "good" });
    await queryClient.invalidateQueries();
    await user.click(await screen.findByRole("button", { name: "Keep as a recipe" }));
    expect(await screen.findByLabelText("What is it good for?")).toHaveProperty("value", "PETG shade");
    await user.type(screen.getByLabelText("What is it good for?"), " with light{Enter}");
    expect(await screen.findByText("Kept in Recipes: PETG shade with light")).toBeTruthy();
    expect((await saved(ai, "R-3")).recipe).toBe("PETG shade with light");
    await pick(app, "More for Shade v2", "Stop keeping it as a recipe");
    await waitFor(async () => expect((await saved(ai, "R-3")).recipe).toBeNull());
  });

  it("copies on a phone that reached the workshop over plain http", async () => {
    const { user } = await openApp("/projects/lamp/runs/R-3", { seed: lamp });
    const button = await screen.findByRole("button", { name: "Copy Shade v2 settings" });
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("not allowed"));
    const old = Object.assign(document, { execCommand: vi.fn(() => true) }).execCommand;
    await user.click(button);
    expect(await screen.findByText("Copied Shade v2 settings")).toBeTruthy();
    old.mockReturnValue(false);
    await user.click(button);
    expect(await screen.findByText(/did not allow copying/u)).toBeTruthy();
  });

  it("makes it once more, now or later, and answers how it came out", async () => {
    const { ai, user } = await openApp("/projects/lamp/runs/R-3", { seed: lamp });
    await user.click(await screen.findByRole("button", { name: "I am printing it again" }));
    await user.click(await screen.findByRole("radio", { name: "Later" }));
    await user.click(screen.getByRole("button", { name: "Plan it" }));
    await user.click(await screen.findByRole("button", { name: "Close message" }));
    await user.click(screen.getByRole("link", { name: "Prints" }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Shade v2" })).toHaveLength(2));
    await user.click(screen.getAllByRole("link", { name: "Shade v2" })[0]!);
    // On its own page, and as the next thing for the project.
    await user.click((await screen.findAllByRole("button", { name: "It is printing now" }))[0]!);
    await waitFor(async () => expect(await saved(ai, "R-4")).toMatchObject({ title: "Shade v2", status: "running", outcome: null, note: null, settings: { nozzle_c: 245 } }));
    await user.click(await screen.findByRole("button", { name: "Good" }));
    expect(await screen.findByText(/^Shade v2 came out good\. PETG white: 155\sg used, 645\sg left\./u)).toBeTruthy();
    expect((await ai("get_item", { item: "PETG white" })).item.quantity).toBe(645);
  });

  it("does not ask how it came out while it is still at it", async () => {
    const { user } = await openApp("/projects/lamp/runs/R-4", { seed: async (ai) => {
      await lamp(ai);
      await ai("save_run", { project: "Lamp", title: "Shade v3", process: "print", status: "running", estimateMinutes: 60 });
    } });
    await user.click(await screen.findByRole("button", { name: "Done or failed: Shade v3" }));
    expect(await screen.findByRole("dialog", { name: "How did the print come out?" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Good" })).toHaveLength(1);
  });

  it("says what is missing in the words of the job", async () => {
    const { user } = await openApp("/projects/lamp/runs", { seed: async (ai) => {
      await ai("save_project", { name: "Lamp" });
      await ai("save_run", { project: "Lamp", title: "Base", process: "mill", outcome: "good" });
      await ai("save_run", { project: "Lamp", title: "Shade", process: "print", outcome: "good" });
    } });
    await user.click(await screen.findByRole("link", { name: "Base" }));
    expect(await screen.findByText("No settings are written down. Add them with Edit.")).toBeTruthy();
    expect(screen.queryByText(/sliced/u)).toBeNull();
  });

  it("adds photos, shows them large, and goes back to the list when removed", async () => {
    const app = await openApp("/projects/lamp/runs/R-3", { seed: lamp });
    const { ai, user } = app;
    await screen.findByRole("button", { name: "Add photos" });
    const photo = (name: string) => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, name.length])], name, { type: "image/jpeg" });
    await user.upload(screen.getByLabelText("Photos"), [photo("lit.jpg"), photo("unlit.jpg")]);
    expect(await screen.findByText("2 photos added")).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Picture 2 of 2" }));
    expect(screen.getByRole("button", { name: "Picture 2 of 2" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "See the picture of Shade v2 larger" }));
    expect(screen.getByRole("img", { name: "Shade v2, enlarged" }).getAttribute("src")).toContain((await saved(ai, "R-3")).photoIds[1]);
    await user.click(screen.getByRole("button", { name: "Close" }));
    await pick(app, "More for Shade v2", "Remove");
    await waitFor(() => expect(window.location.pathname).toBe("/projects/lamp/runs"));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Shade v2" })).toBeNull());
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("heading", { name: "Shade v2" })).toBeTruthy();
  });

  it("says so when there is no such print", async () => {
    await openApp("/projects/lamp/runs/R-99", { seed: lamp });
    expect(await screen.findByRole("link", { name: "Prints" })).toBeTruthy();
    expect(await screen.findByText(/R-99/u)).toBeTruthy();
  });
});

describe("the comparison", () => {
  const run = (settings: Run["settings"]): Run => ({ id: "R-1", title: "Lid", status: "done", outcome: "good", machineName: null, materials: [], problems: [], startedAt: null, endedAt: null, estimateMinutes: null, minutes: null, settings } as unknown as Run);

  it("reads two names of one setting as one", () => {
    expect(rowsFor(run({ brim: "outer only" }), run({ brim_mm: 5 })).filter((row) => row.label === "Brim")).toMatchObject([{ here: "outer only", there: "5 mm" }]);
    // Written down both ways in one of them, they stay apart.
    expect(rowsFor(run({ brim: "outer only", brim_mm: 5 }), run({ brim_mm: 3 })).filter((row) => row.label === "Brim")).toHaveLength(2);
  });
});

it("suggests a name for a recipe that says what it is for", () => {
  const named = (title: string, name = "PETG white"): string => suggestName({ title, materials: [{ itemId: null, name, amount: null, unit: "g" }] });
  expect([named("Clamp and shoe v2"), named("PETG tower"), named("A1 spool holder"), named("Lid", "Solder wire")]).toEqual(["PETG clamp and shoe", "PETG tower", "PETG A1 spool holder", "Solder lid"]);
});
