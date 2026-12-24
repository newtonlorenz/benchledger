import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Bench, BenchFile } from "@benchledger/core";
import { openApp } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";

const YOU = { kind: "person", name: "You" } as const;
// jsdom's encoder makes arrays that Node does not recognise as its own, so they are copied.
const add = (bench: Bench, name: string, text = name, version?: string): Promise<BenchFile> => bench.addFile(Uint8Array.from(new TextEncoder().encode(text)), { name, project: "Lamp", ...(version ? { version } : {}) }, YOU);
/** Writes down what the server would have read from a file. */
const read = (bench: Bench, file: BenchFile, { meta = {}, thumb = false, status = "ready" }: { meta?: BenchFile["meta"]; thumb?: boolean; status?: string } = {}): unknown =>
  bench.store.db.run("INSERT INTO file_analysis (sha256, status, meta, hasThumb, viewable, analyser, at) VALUES (?, ?, ?, ?, 0, 1, '')", [file.sha256, status, JSON.stringify(meta), thumb ? 1 : 0]);

const at = "/projects/lamp/files";
const model = { model: { format: "stl", parts: 1, triangles: 12, size: { x: 92, y: 58, z: 26 } } };
async function lamp(bench: Bench, ai: TestApp["ai"]): Promise<void> {
  await ai("save_project", { name: "Lamp" });
  read(bench, await add(bench, "shade.stl"), { meta: model, thumb: true });
  read(bench, await add(bench, "wiring.md", "# Wiring"), { meta: { text: { lines: 1 } } });
}
const open = (path = at, seed: (ai: TestApp["ai"], bench: Bench) => Promise<unknown> = (ai, bench) => lamp(bench, ai)): Promise<TestApp> => openApp(path, { seed });
const saved = async ({ ai }: TestApp): Promise<BenchFile[]> => (await ai("get_project", { project: "Lamp" })).files;
/** The menu of a file. An open file has one too, in front of the one in the list. */
const menuOf = async (file: string): Promise<HTMLElement> => {
  const more = (await screen.findAllByRole("button", { name: `More for ${file}` })).at(-1)!;
  return document.getElementById(more.getAttribute("popovertarget")!)!;
};
const choose = async ({ user }: TestApp, file: string, item: string): Promise<void> => user.click(within(await menuOf(file)).getByRole("menuitem", { name: item, hidden: true }));

describe("a project's files", () => {
  it("shows what was read from each, and which one is still being read", async () => {
    await open(at, async (ai, bench) => {
      await lamp(bench, ai);
      read(bench, await add(bench, "base.stl"), { status: "pending" });
    });
    const card = (await screen.findByRole("link", { name: "shade.stl" })).closest("li")!;
    expect(card.textContent!.replaceAll("\u00a0", " ")).toContain("92 × 58 × 26 mm");
    expect(within(screen.getByRole("link", { name: "base.stl" }).closest("li")!).getByText("Reading the file")).toBeTruthy();
  });

  it("teaches what belongs here when there is nothing yet, and takes files", async () => {
    const app = await open(at, (ai) => ai("save_project", { name: "Lamp" }));
    expect(await screen.findByText("No files yet")).toBeTruthy();
    // Chosen first, so the dialog that follows has nothing left to ask.
    await app.user.upload(screen.getByLabelText("Files to add"), new File(["solid"], "knob.stl"));
    expect(await screen.findByRole("dialog", { name: "Add a photo or file" })).toBeTruthy();
    await waitFor(async () => expect((await saved(app)).map((file) => file.name)).toEqual(["knob.stl"]));
  });

  it("begins with the camera on a phone, as a page of its own", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: /coarse|width/.test(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await open();
    const title = await screen.findByRole("heading", { level: 1, name: "Files" });
    const top = within(title.closest("header")!);
    expect(top.getByRole("link", { name: "Lamp" }).getAttribute("href")).toBe("/projects/lamp");
    expect(top.getAllByRole("button").map((button) => button.textContent)).toEqual(["Take a photo", "Add a file"]);
  });

  it("calls a photo what it shows, and asks when nobody has said yet", async () => {
    const app = await open(at, async (ai, bench) => {
      await ai("save_project", { name: "Lamp" });
      await add(bench, "corner-lifted.gif", "GIF89a one");
      await add(bench, "IMG_4022.gif", "GIF89a two");
    });
    const card = async (name: string | RegExp) => (await screen.findByRole("link", { name })).closest("li")!;
    expect(within(await card("Corner lifted")).queryByRole("button", { name: "Say what it shows" })).toBeNull();
    await app.user.click(within(await card(/^Photo, /)).getByRole("button", { name: "Say what it shows" }));
    const field = screen.getByRole("textbox", { name: "What does it show?" });
    expect([document.activeElement, (field as HTMLInputElement).value]).toEqual([field, ""]);
    await app.user.type(field, "Wiring before the lid goes on{Enter}");
    expect(await card("Wiring before the lid goes on")).toBeTruthy();
    expect((await saved(app)).map((file) => file.name).sort()).toEqual(["Wiring before the lid goes on.gif", "corner-lifted.gif"]);
  });

  it("takes files dropped anywhere on the page", async () => {
    const app = await open();
    await screen.findByRole("link", { name: "shade.stl" });
    const dataTransfer = { types: ["Files"], items: [{ getAsFile: () => new File(["solid"], "knob.stl") }] };
    fireEvent.dragOver(window, { dataTransfer });
    expect(await screen.findByText("Drop to add to Lamp")).toBeTruthy();
    fireEvent.drop(window, { dataTransfer });
    await waitFor(async () => expect((await saved(app)).map((file) => file.name)).toContain("knob.stl"));
    expect(screen.queryByText("Drop to add to Lamp")).toBeNull();
  });

  it("folds away older editions and earlier versions, and finds among many", async () => {
    const app = await open(at, async (ai, bench) => {
      await ai("save_project", { name: "Lamp" });
      for (let n = 1; n <= 20; n += 1) await add(bench, `log ${n}.txt`);
      await add(bench, "log 1.txt", "again");
      await ai("save_version", { project: "Lamp", label: "v2" });
      await add(bench, "new.txt");
    });
    expect(await screen.findByRole("heading", { name: /v2/ })).toBeTruthy();
    const past = screen.getByText("20 files").closest("details")!;
    expect(past.open).toBe(false);
    // Fifteen rows, and the rest when asked for.
    await app.user.click(screen.getByRole("button", { name: "Show 5 more files", hidden: true }));
    expect(screen.getByText("1 older edition")).toBeTruthy();
    await app.user.type(screen.getByRole("searchbox", { name: "Find a file" }), "log 12");
    expect(await screen.findByText("1 of 21 files")).toBeTruthy();
    expect(window.location.search).toBe("?find=log+12");
    await app.user.type(screen.getByRole("searchbox", { name: "Find a file" }), "zzz");
    await app.user.click(await screen.findByRole("button", { name: "Show all files" }));
    expect(await screen.findByRole("link", { name: "new.txt" })).toBeTruthy();
  });
});

describe("one file", () => {
  it("opens large at its own address, steps to the next, and goes back to the list", async () => {
    const { user } = await open(`${at}/F-1`);
    const file = await screen.findByRole("dialog", { name: "shade.stl" });
    expect((within(file).getByRole("button", { name: "Previous file" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(file).getByRole("button", { name: "Next file" }));
    expect(await screen.findByRole("dialog", { name: "wiring.md" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Wiring" })).toBeTruthy();
    expect(window.location.pathname).toBe(`${at}/F-2`);
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(window.location.pathname).toBe(at));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leads back to the page it was opened from", async () => {
    vi.stubGlobal("navigation", { canGoBack: true });
    try {
      const { user } = await open("/projects/lamp");
      await user.click(await screen.findByRole("link", { name: /shade\.stl/u }));
      await screen.findByRole("dialog", { name: "shade.stl" });
      await user.click(screen.getByRole("button", { name: "Next file" }));
      await screen.findByRole("dialog", { name: "wiring.md" });
      await user.click(screen.getByRole("button", { name: "Close" }));
      await waitFor(() => expect(window.location.pathname).toBe("/projects/lamp"));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says so when it is not there any more", async () => {
    await open(`${at}/F-99`);
    expect(await screen.findByText(/F-99 is not one of this project's files/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "shade.stl" })).toBeTruthy();
  });

  it("points from an old edition to the newest, and folds a long note", async () => {
    const { user } = await open(`${at}/F-1`, async (ai, bench) => {
      await ai("save_project", { name: "Lamp" });
      await add(bench, "notes.txt", "one");
      await add(bench, "notes.txt", "two");
      await ai("save_file", { file: "F-1", note: `Start. ${"And then some more. ".repeat(20)}The end.` });
    });
    expect(screen.queryByText(/The end\./)).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Show all" }));
    expect(screen.getByText(/The end\./)).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Open the newest" }));
    await waitFor(() => expect(window.location.pathname).toBe(`${at}/F-2`));
  });

  it("makes something from a toolpath", async () => {
    const { user } = await open(`${at}/F-1`, async (ai, bench) => {
      await ai("save_project", { name: "Lamp" });
      await add(bench, "shade.gcode", "G28");
    });
    await user.click(await screen.findByRole("button", { name: "I am making it" }));
    const run = await screen.findByRole("dialog", { name: /^Write down/ });
    // The run knows which file it is for.
    expect(await within(run).findByText(/shade\.gcode/)).toBeTruthy();
  });
});

describe("changing a file", () => {
  it("renames it where the name stands, without its ending", async () => {
    const app = await open();
    await choose(app, "shade.stl", "Rename");
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    expect([document.activeElement, name.value]).toEqual([name, "shade"]);
    await app.user.type(name, "x{Escape}");
    expect(await screen.findByRole("link", { name: "shade.stl" })).toBeTruthy();
    await choose(app, "shade.stl", "Rename");
    // Pressing somewhere else keeps what was typed, too.
    await app.user.keyboard("tall shade");
    await app.user.click(document.body);
    expect(await screen.findByRole("link", { name: "tall shade.stl" })).toBeTruthy();
    expect(app.sent.filter(([op]) => op === "save_file")).toEqual([["save_file", { file: "F-1", name: "tall shade.stl" }]]);
  });

  it("renames an open file, and only the field closes on Escape", async () => {
    const app = await open(`${at}/F-1`);
    await screen.findByRole("dialog", { name: "shade.stl" });
    await choose(app, "shade.stl", "Rename");
    expect(screen.getAllByRole("textbox", { name: "Name" })).toHaveLength(1);
    await app.user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    await choose(app, "shade.stl", "Rename");
    await app.user.keyboard("dome{Enter}");
    expect(await screen.findByRole("dialog", { name: "dome.stl" })).toBeTruthy();
  });

  it("saves only what was changed", async () => {
    const app = await open();
    await choose(app, "shade.stl", "Note and version");
    await app.user.selectOptions(await screen.findByRole("combobox", { name: "Belongs to" }), "The whole project");
    // Meanwhile an assistant writes a note. It has to survive.
    await app.ai("save_file", { file: "F-1", note: "Print with a brim." });
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await saved(app)).find((file) => file.id === "F-1")).toMatchObject({ versionId: null, note: "Print with a brim." });
  });

  it("moves it to the whole project with a note, and does nothing when nothing changed", async () => {
    const app = await open();
    await choose(app, "wiring.md", "Note and version");
    await app.user.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(app.sent.some(([op]) => op === "save_file")).toBe(false);
    await choose(app, "wiring.md", "Note and version");
    await app.user.type(await screen.findByRole("textbox", { name: "Note" }), "Red is 5 V");
    await app.user.selectOptions(screen.getByRole("combobox", { name: "Belongs to" }), "The whole project");
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await saved(app)).find((file) => file.id === "F-2")).toMatchObject({ note: "Red is 5 V", versionId: null }));
    expect(await screen.findByRole("heading", { name: "Whole project" })).toBeTruthy();
  });

  it("keeps what was typed when saving fails", async () => {
    let broken = true;
    const app = await openApp(at, { seed: (ai, bench) => lamp(bench, ai), respond: (path) => (broken && path === "/api/ops/save_file" ? new Response(JSON.stringify({ ok: false, error: { code: "internal", message: "The disk is full." } }), { status: 500 }) : undefined) });
    await choose(app, "shade.stl", "Note and version");
    await app.user.type(await screen.findByRole("textbox", { name: "Note" }), "Fits the E27 ring");
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The disk is full.")).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement).value).toBe("Fits the E27 ring");
    broken = false;
    await app.user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await saved(app)).find((file) => file.id === "F-1")!.note).toBe("Fits the E27 ring"));
  });

  it("stops being the project's picture, and becomes it again", async () => {
    const app = await open();
    const cover = async (): Promise<string | null> => (await app.ai("get_project", { project: "Lamp" })).coverId;
    // The first model of a project stands for it until somebody chooses.
    await choose(app, "shade.stl", "Stop using as the project's picture");
    await waitFor(async () => expect(await cover()).toBeNull());
    await waitFor(() => expect(screen.queryByText("Project picture")).toBeNull());
    await choose(app, "shade.stl", "Use as the project's picture");
    await waitFor(async () => expect(await cover()).toBe("F-1"));
    expect(await screen.findByText("Project picture")).toBeTruthy();
    // A page of text cannot stand for a project.
    expect((await menuOf("wiring.md")).textContent).toBe("RenameNote and versionDownloadRemove");
  });

  it("is removed at once, goes back to the list, and can be brought back", async () => {
    const app = await open(`${at}/F-1`);
    await screen.findByRole("dialog", { name: "shade.stl" });
    await choose(app, "shade.stl", "Remove");
    // Over an open file nobody could press Undo.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await saved(app)).map((one) => one.id)).toEqual(["F-2"]);
    await app.user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await saved(app)).toHaveLength(2));
  });

  it("is downloaded under its own name", async () => {
    const app = await open();
    const clicked: string[] = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      clicked.push(`${this.download} ${new URL(this.href).pathname}`);
    };
    try {
      await choose(app, "shade.stl", "Download");
    } finally {
      HTMLAnchorElement.prototype.click = click;
    }
    expect(clicked).toEqual(["shade.stl /api/files/F-1/content"]);
  });
});
