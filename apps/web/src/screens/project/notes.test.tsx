import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { NoteType } from "@benchledger/core/contract";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";

const lamp = async (run: TestApp["ai"]): Promise<void> => {
  await run("save_project", { name: "Lamp", stage: "make" });
  await run("add_notes", { notes: [
    { project: "Lamp", type: "fact", title: "Collar", value: "42.4", unit: "mm", basis: "measured" },
    { project: "Lamp", type: "fact", title: "Driver height", value: "18", unit: "mm", basis: "assumed" },
    { project: "Lamp", type: "decision", title: "Inserts, not nuts", body: "Nuts turn in **soft** walls." },
    { project: "Lamp", type: "lesson", title: "Print slower", tags: ["petg"] }
  ] });
};
const notes = async (ai: TestApp["ai"]) => (await ai("get_project", { project: "Lamp" })).notes;
const row = (name: string): HTMLElement => screen.getByRole("rowheader", { name: new RegExp(`^${name}`, "u") }).closest("tr")!;
const cells = (name: string): (string | null)[] => within(row(name)).getAllByRole("cell").slice(0, 2).map((cell) => cell.textContent);

describe("the notes of a project", () => {
  it("shows measurements as a table and everything else by kind", async () => {
    await openApp("/projects/lamp/notes", { seed: lamp });
    expect(await screen.findByRole("table")).toBeTruthy();
    expect(cells("Collar")).toEqual(["42.4\u00a0mm", "Measured"]);
    expect(cells("Driver height")).toEqual(["18\u00a0mm", "Assumed"]);
    expect(screen.getByRole("heading", { level: 2, name: "Decisions" })).toBeTruthy();
    expect(screen.getByText("soft", { selector: "strong" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Problems" })).toBeNull();
  });

  it("writes the first note with one line", async () => {
    const { ai, user } = await openApp("/projects/lamp/notes", { seed: (run) => run("save_project", { name: "Lamp" }) });
    await user.click(await screen.findByRole("button", { name: "Write the first note" }));
    await user.type(await screen.findByLabelText("What do you want to remember?"), "Warm white, 2700 K{Enter}");
    expect(await screen.findByRole("heading", { level: 3, name: "Warm white, 2700 K" })).toBeTruthy();
    expect(await notes(ai)).toMatchObject([{ type: "note", title: "Warm white, 2700 K", body: null, value: null, basis: null }]);
  });

  it("asks a measurement for its value and how it is known, and nothing else", async () => {
    const { ai, user } = await openApp("/projects/lamp/notes", { seed: lamp });
    await user.click(await screen.findByRole("button", { name: "Add a measurement" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByLabelText("Why?")).toBeNull();
    await user.type(dialog.getByLabelText("What is it?"), "Shade height");
    await user.type(dialog.getByLabelText("How much?"), "160 ± 0.5 mm");
    await user.click(dialog.getByRole("radio", { name: "Datasheet or model" }));
    await user.click(dialog.getByRole("button", { name: "Add details" }));
    await user.type(dialog.getByLabelText("Tags"), "shade");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await screen.findByRole("rowheader", { name: "Shade height" });
    expect((await notes(ai)).find((note) => note.title === "Shade height")).toMatchObject({ type: "fact", value: "160 ± 0.5", unit: "mm", basis: "spec", tags: ["shade"], projectName: "Lamp" });
  });

  it.each<[label: string, type: NoteType, title: string, body: string]>([
    ["Decision", "decision", "What did you decide?", "Why?"],
    ["Problem", "problem", "What is wrong?", "What have you seen or tried?"]
  ])("asks the right questions for a %s", async (label, type, title, body) => {
    const { ai, user } = await openApp("/projects/lamp/notes", { seed: lamp });
    await user.click(await screen.findByRole("button", { name: "Add a note" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: label }));
    await user.type(dialog.getByLabelText(title), "Driver hums");
    await user.type(dialog.getByLabelText(body), "Below 10 percent");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await notes(ai)).find((note) => note.title === "Driver hums")).toMatchObject({ type, body: "Below 10 percent", value: null }));
  });

  it("keeps a lesson for the whole workshop unless somebody says what it is about", async () => {
    const { ai, user } = await openApp("/projects/lamp/notes", { seed: lamp });
    await user.click(await screen.findByRole("button", { name: "Add a note" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "Lesson" }));
    await user.type(dialog.getByLabelText("What did you learn?"), "Driver hums");
    await user.type(dialog.getByLabelText("When does it apply?"), "Below 10 percent");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await ai("recall", { query: "driver hums" })).lessons[0]).toMatchObject({ title: "Driver hums", body: "Below 10 percent", projectId: null }));
  });

  it("can be about a machine or a material, and then shows up there", async () => {
    const { ai, user } = await openApp("/projects/lamp/notes", { seed: async (run) => {
      await lamp(run);
      await run("save_stock", { items: [{ name: "Printer A1", kind: "machine", machine: { type: "3d_printer" } }, { name: "PETG white", kind: "material", unit: "g", count: 800 }] });
    } });
    await user.click(await screen.findByRole("button", { name: "Add a note" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "Lesson" }));
    // Typing can go on at once.
    expect(document.activeElement).toBe(dialog.getByLabelText("What did you learn?"));
    await user.type(dialog.getByLabelText("What did you learn?"), "PETG strings at 250");
    expect(dialog.getByLabelText("About")).toHaveProperty("value", "");
    await user.selectOptions(dialog.getByLabelText("About"), "PETG white");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Lesson saved: PETG strings at 250")).toBeTruthy();
    expect((await ai("get_item", { item: "PETG white" })).notes).toMatchObject([{ title: "PETG strings at 250", projectId: null, itemId: "I-2" }]);
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect((await screen.findByRole("heading", { name: "PETG strings at 250" })).closest("li")!.hasAttribute("data-open")).toBe(true);
    expect(window.location.pathname).toBe("/machines/what-worked");
  });

  it("keeps the earlier value on record when something is measured again", async () => {
    const app = await openApp("/projects/lamp/notes", { seed: lamp });
    const { ai, user } = app;
    await pick(app, "More for Collar", "Edit");
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByLabelText(/^Keep/u)).toBeNull();
    await user.clear(dialog.getByLabelText("How much?"));
    await user.type(dialog.getByLabelText("How much?"), "42.6 mm");
    expect(dialog.getByRole<HTMLInputElement>("switch", { name: /^Keep 42\.4 mm on record/u }).checked).toBe(true);
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("42.6 mm")).toBeTruthy();
    expect(screen.queryByText("42.4 mm")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show 1 replaced" }));
    expect(screen.getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(expect.arrayContaining(["Collar", "CollarReplaced"]));
    const saved = await notes(ai);
    expect(saved.find((note) => note.value === "42.4")?.supersededBy).toBe(saved.find((note) => note.value === "42.6")?.id);
  });

  it("corrects a typing mistake in place when the old value is not worth keeping", async () => {
    const app = await openApp("/projects/lamp/notes", { seed: lamp });
    const { ai, user } = app;
    await pick(app, "More for Collar", "Edit");
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("How much?"), "{Backspace}{Backspace}{Backspace}{Backspace}5 mm");
    await user.click(dialog.getByRole("switch", { name: /^Keep/u }));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await notes(ai)).filter((note) => note.title === "Collar")).toMatchObject([{ value: "42.5", supersededBy: null }]));
  });

  it("finds notes by words and by kind, and keeps the filter in the address", async () => {
    const { user } = await openApp("/projects/lamp/notes", { seed: async (run) => {
      await lamp(run);
      await run("add_notes", { notes: Array.from({ length: 6 }, (_, at) => ({ project: "Lamp", type: "problem" as const, title: `Hum ${at + 1}` })) });
    } });
    await user.type(await screen.findByRole("searchbox", { name: "Search these notes" }), "petg");
    await waitFor(() => expect(screen.getAllByRole("heading", { level: 3 }).map((title) => title.textContent)).toEqual(["Print slower"]));
    expect(window.location.search).toBe("?q=petg");
    await user.click(screen.getByRole("radio", { name: "Problems" }));
    expect(screen.getByRole("heading", { name: "No note matches" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show all notes" }));
    await user.click(screen.getByRole("radio", { name: "Problems" }));
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(6);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("opens a replaced note from a link, and puts it away again", async () => {
    const { user } = await openApp("/projects/lamp/notes/N-1", { seed: async (run) => {
      await lamp(run);
      await run("add_notes", { notes: [{ project: "Lamp", type: "fact", title: "Collar", value: "42.6", unit: "mm" }] });
    } });
    expect(await screen.findByText("42.4 mm")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Hide replaced notes" }));
    await waitFor(() => expect(screen.queryByText("42.4 mm")).toBeNull());
    expect(window.location.pathname).toBe("/projects/lamp/notes");
  });

  it("makes a lesson true for the whole workshop, and removes a note with a way back", async () => {
    const app = await openApp("/projects/lamp/notes", { seed: lamp });
    const { ai, user } = app;
    await pick(app, "More for Inserts, not nuts", "Remove");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Inserts, not nuts" })).toBeNull());
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("heading", { name: "Inserts, not nuts" })).toBeTruthy();
    await pick(app, "More for Print slower", "Keep for the whole workshop");
    await waitFor(async () => expect((await ai("fetch", { id: "N-4" })).data).toMatchObject({ projectId: null, title: "Print slower" }));
  });

  it("folds a long note until it is wanted, and links what it is about", async () => {
    const { user } = await openApp("/projects/lamp/notes", { seed: async (run) => {
      await run("save_project", { name: "Lamp" });
      await run("save_run", { project: "Lamp", title: "Shade", process: "print" });
      await run("add_notes", { notes: [{ project: "Lamp", type: "problem", title: "Bands", body: `${"The wall shows bands. ".repeat(50)}\n\nSee the photo.`, version: "v1", run: "R-1" }] });
    } });
    expect(await screen.findByRole("link", { name: "v1" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Shade" }).getAttribute("href")).toBe("/projects/lamp/runs/R-1");
    expect(screen.queryByText("See the photo.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show all of it" }));
    expect(screen.getByText("See the photo.")).toBeTruthy();
  });
});
