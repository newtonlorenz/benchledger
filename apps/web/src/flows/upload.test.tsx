import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BenchFile } from "@benchledger/core";
import { openApp } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";
import { withOwnName } from "./upload-incoming.js";
import { toMove } from "./upload-place.js";

beforeEach(() => void Object.assign(URL, { createObjectURL: () => "blob:picture", revokeObjectURL: () => undefined }));

const file = (name: string, text = name, type = ""): File => new File([text], name, { type });
const dialog = (): Promise<HTMLElement> => screen.findByRole("dialog", { name: "Add a photo or file" });
const give = async ({ user }: TestApp, ...files: File[]): Promise<void> => user.upload(within(await dialog()).getByLabelText("Files to add"), files);
const press = async ({ user }: TestApp, name: string): Promise<void> => user.click(await within(await dialog()).findByRole("button", { name }));
const row = async (name: string): Promise<HTMLElement> => (await within(await dialog()).findByText(name)).closest("li")!;
const says = (words: string): Promise<void> => waitFor(async () => expect((await dialog()).textContent).toContain(words));
const filesOf = async ({ ai }: TestApp, project = "Lamp"): Promise<BenchFile[]> => (await ai("get_project", { project })).files;

/** The Files tab of a project, with the dialog open. */
async function fromProject(options: Parameters<typeof openApp>[1] = {}): Promise<TestApp> {
  const app = await openApp("/projects/lamp/files", { ...options, seed: async (ai, bench) => {
    await ai("save_project", { name: "Lamp" });
    await options.seed?.(ai, bench);
  } });
  // The button on the page opens the list of files on this computer at once. What is chosen there comes first.
  await screen.findByRole("button", { name: /^Add (?:a file|files)$/ });
  await app.user.click(within(document.getElementById(screen.getAllByRole("button", { name: "Add something" })[0]!.getAttribute("popovertarget")!)!).getByRole("menuitem", { name: "Photo or file", hidden: true }));
  await dialog();
  return app;
}
/** Opened with the Add button in the menu, which knows nothing about where files should go. */
async function fromMenu(path: string, seed: NonNullable<Parameters<typeof openApp>[1]>["seed"]): Promise<TestApp> {
  const app = await openApp(path, seed ? { seed } : {});
  const [add] = await screen.findAllByRole("button", { name: "Add something" });
  await app.user.click(within(document.getElementById(add!.getAttribute("popovertarget")!)!).getByRole("menuitem", { name: "Photo or file", hidden: true }));
  return app;
}
/** Lets uploads fail until told otherwise, the way a lost connection does. */
function losesConnection(): { back(): void } {
  const Works = globalThis.XMLHttpRequest;
  let gone = true;
  vi.stubGlobal("XMLHttpRequest", class extends Works {
    override send(body: XMLHttpRequestBodyInit): void {
      if (gone) this.onerror?.(new ProgressEvent("error"));
      else super.send(body);
    }
  });
  return { back: () => void (gone = false) };
}

describe("adding files to a project", () => {
  it("sends them at once, because it is clear where they go", async () => {
    const app = await fromProject();
    await says("Goes to Lamp, v1.");
    await give(app, file("shade.stl"), file("notes.txt"), file("base.stl"));
    await waitFor(async () => expect((await filesOf(app)).map((one) => one.name).sort()).toEqual(["base.stl", "notes.txt", "shade.stl"]));
    expect(await within(await dialog()).findByText(/3 files added to/)).toBeTruthy();
    expect(within(await dialog()).getAllByRole("img", { name: "Added" })).toHaveLength(3);
    await press(app, "Done");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("3 files added to Lamp, v1")).toBeTruthy();
    expect(await screen.findByRole("link", { name: "shade.stl" })).toBeTruthy();
  });

  it("says when a file is a new edition, and offers to make it", async () => {
    const app = await fromProject({ seed: (_, bench) => bench.addFile(new Uint8Array([71]), { name: "shade.gcode", project: "Lamp" }, { kind: "person", name: "You" }) });
    await give(app, file("shade.gcode", "G28"));
    await says("edition 2, the one before is kept");
    await press(app, "I am making it");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add a photo or file" })).toBeNull());
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("keeps a file that failed, and tries it again", async () => {
    const app = await fromProject();
    const connection = losesConnection();
    await give(app, file("shade.stl"));
    const failed = await row("shade.stl");
    expect(await within(failed).findByRole("alert")).toHaveProperty("textContent", "This file was not sent. Check your connection and try again.");
    await says("1 file could not be added.");
    expect(within(await dialog()).getByRole("button", { name: "Done" })).toBeTruthy();
    connection.back();
    await press(app, "Try again");
    await waitFor(async () => expect(await filesOf(app)).toHaveLength(1));
  });

  it("refuses what cannot work before sending it", async () => {
    const app = await fromProject({ status: { maxUploadBytes: 1000 } });
    await give(app, file("scan.stl", "x".repeat(2000)), file("export.step", ""));
    expect((await row("scan.stl")).textContent).toContain("This is 2\u00a0kB. Files can be up to 1\u00a0kB.");
    expect((await row("export.step")).textContent).toContain("This file is empty.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await press(app, "Leave out export.step");
    expect(within(await dialog()).queryByText("export.step")).toBeNull();
    expect(await filesOf(app)).toEqual([]);
  });

  it("moves what was added when the place was wrong", async () => {
    const app = await fromProject({ seed: (ai) => ai("save_project", { name: "Planter" }) });
    await give(app, file("pot.stl"));
    await press(app, "Put it somewhere else");
    await app.user.selectOptions(await screen.findByRole("combobox", { name: "Project" }), "Planter");
    await waitFor(async () => expect((await filesOf(app, "Planter")).map((one) => one.name)).toEqual(["pot.stl"]));
    expect(await filesOf(app)).toEqual([]);
    await says("File added to Planter, v1.");
  });

  it("takes pasted pictures, each under a name of its own", async () => {
    const app = await fromProject();
    await dialog();
    fireEvent.paste(window, { clipboardData: { files: [file("image.png", "one", "image/png"), file("image.png", "two", "image/png")] } });
    await waitFor(async () => expect(await filesOf(app)).toHaveLength(2));
    expect((await filesOf(app)).every((one) => /^Photo \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d(?: 2)?\.png$/.test(one.name) && one.edition === 1)).toBe(true);
    // Pasted words are not files, and stay with whatever has the focus.
    expect(fireEvent.paste(window, { clipboardData: { files: [] } })).toBe(true);
  });

  it("takes a photo, asks what it shows, and says where it went", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("coarse"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const app = await fromProject();
    const camera = within(await dialog()).getByLabelText("Photo to add");
    const click = vi.spyOn(camera as HTMLInputElement, "click");
    await press(app, "Take a photo");
    expect(click).toHaveBeenCalled();
    fireEvent.change(camera, { target: { files: [file("IMG_4022.gif", "GIF89a", "image/gif")] } });
    await says("Photo added to Lamp, v1.");
    // The keyboard of a phone would cover the photo, so the field waits to be pressed.
    const words = within(await dialog()).getByRole("textbox", { name: "What does it show?" });
    expect(document.activeElement).not.toBe(words);
    await app.user.type(words, "Wiring before the lid goes on{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("Photo added to Lamp, v1")).toBeTruthy();
    expect((await filesOf(app)).map((one) => one.name)).toEqual(["Wiring before the lid goes on.gif"]);

    // It was added and then named. One press takes back both.
    await app.user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone: Photo added")).toBeTruthy();
    expect(await filesOf(app)).toEqual([]);
    // And one press does both again.
    await app.user.click(screen.getByRole("button", { name: "Redo" }));
    expect(await screen.findByText("Done again: Photo added")).toBeTruthy();
    expect((await filesOf(app)).map((one) => one.name)).toEqual(["Wiring before the lid goes on.gif"]);
  });

  it("offers the way to one that has nothing more to say, beside the way back", async () => {
    const app = await fromProject();
    await give(app, file("shade.stl"));
    await says("File added to Lamp, v1.");
    await press(app, "Done");
    expect(await screen.findByRole("button", { name: "Show" })).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await filesOf(app)).toEqual([]));
  });

  it("does not take back a file that was there before", async () => {
    const app = await fromProject({ seed: (_, bench) => bench.addFile(new Uint8Array([71]), { name: "shade.stl", project: "Lamp" }, { kind: "person", name: "You" }) });
    await give(app, file("shade.stl", "G"));
    await says("File added to Lamp, v1.");
    await press(app, "Done");
    expect(await screen.findByRole("button", { name: "Show" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("calls a picture what somebody says it shows, also when its file has a name", async () => {
    const app = await fromProject();
    await give(app, file("lamp-on.gif", "GIF89a", "image/gif"));
    await says("Photo added to Lamp, v1.");
    const words = within(await dialog()).getByRole("textbox", { name: "What does it show?" });
    expect(within(await dialog()).getByText("lamp-on.gif")).toBeTruthy();
    await app.user.type(words, "On/off switch, first evening{Enter}");
    await screen.findByText("Photo added to Lamp, v1");
    expect(await filesOf(app)).toMatchObject([{ name: "On-off switch, first evening.gif", note: null }]);
    expect(await screen.findByRole("link", { name: /^On.off switch, first evening$/ })).toBeTruthy();
  });

  it("opens the files of the device at once when the button said file, and does not lead with the camera", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("coarse"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const opened = vi.spyOn(HTMLInputElement.prototype, "click");
    const app = await openApp("/projects/lamp", { seed: async (ai, bench) => {
      await ai("save_project", { name: "Lamp" });
      await bench.addFile(new Uint8Array([71]), { name: "shade.stl", project: "Lamp" }, { kind: "person", name: "You" });
      await ai("save_version", { project: "Lamp", changes: "A wider shade" });
    } });
    await app.user.click((await screen.findAllByRole("button", { name: "Add the v2 file" }))[0]!);
    const ways = within(await dialog()).getAllByRole("button", { name: /photo|file/i }).map((one) => one.textContent);
    expect(ways).toEqual(["Add a file", "Take a photo"]);
    expect(opened.mock.contexts).toEqual([within(await dialog()).getByLabelText("Files to add")]);
    await give(app, file("shade.stl"));
    await says("File added to Lamp, v2.");
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("leaves a picture as it is when nobody says anything", async () => {
    const app = await fromProject();
    await give(app, file("lamp-on.jpg", "x", "image/jpeg"), file("IMG_1.jpg", "y", "image/jpeg"));
    await says("2 photos added to Lamp, v1.");
    expect(within(await dialog()).getAllByRole("textbox", { name: "What does it show?" })).toHaveLength(2);
    await press(app, "Done");
    await screen.findByText("2 photos added to Lamp, v1");
    expect((await filesOf(app)).map((one) => one.name).sort()).toEqual(["IMG_1.jpg", "lamp-on.jpg"]);
    expect(app.sent.some(([op]) => op === "save_file")).toBe(false);
  });

  it("goes on after it is closed, and then says how it went", async () => {
    const app = await fromProject();
    const Works = globalThis.XMLHttpRequest;
    const held: (() => void)[] = [];
    vi.stubGlobal("XMLHttpRequest", class extends Works {
      override send(body: XMLHttpRequestBodyInit): void {
        this.upload.onprogress?.call(this, new ProgressEvent("progress", { lengthComputable: true, loaded: 1, total: 4 }));
        held.push(() => super.send(body));
      }
    });
    await give(app, file("a.stl"), file("b.stl"), file("c.stl"));
    expect(await screen.findByRole("progressbar", { name: "Sending a.stl" })).toHaveProperty("value", 0.25);
    expect(held).toHaveLength(2);
    // Done waits for them. Closing it does not.
    await press(app, "Done");
    await app.user.click(within(await dialog()).getByRole("button", { name: "Close" }));
    held.splice(0).forEach((go) => go());
    await waitFor(() => expect(held).toHaveLength(1));
    held[0]!();
    expect(await screen.findByText("3 files added to Lamp, v1")).toBeTruthy();
    expect(await filesOf(app)).toHaveLength(3);
  });
});

describe("adding files from anywhere", () => {
  const workshop = async (ai: TestApp["ai"]): Promise<void> => {
    await ai("save_project", { name: "Lamp" });
    await ai("save_project", { name: "Planter" });
    await ai("save_stock", { items: [{ name: "Digital caliper", count: 1 }] });
    await ai("save_run", { title: "Lamp test ring", process: "print", project: "Lamp" });
  };

  it("asks nothing on the page of a project", async () => {
    const app = await fromMenu("/projects/planter/notes", workshop);
    await give(app, file("pot.stl"));
    await waitFor(async () => expect(await filesOf(app, "Planter")).toHaveLength(1));
    expect(screen.queryByRole("combobox", { name: "Project" })).toBeNull();
  });

  it("guesses the project worked on last elsewhere, and asks before sending", async () => {
    const app = await fromMenu("/stock", workshop);
    await give(app, file("ring.jpg", "x", "image/jpeg"));
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Project" }) as HTMLSelectElement).selectedOptions[0]!.textContent).not.toBe("Choose one"));
    await app.user.selectOptions(screen.getByRole("combobox", { name: "Project" }), "Lamp");
    expect(await filesOf(app)).toEqual([]);
    await app.user.type(screen.getByRole("textbox", { name: "What does it show?" }), "The ring is on");
    await press(app, "Add photo");
    await waitFor(async () => expect(await filesOf(app)).toMatchObject([{ name: "The ring is on.jpg" }]));
    // The words were there before the photo went, so this is one change.
    expect(await screen.findByRole("button", { name: "Undo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show" })).toBeTruthy();
    expect(app.sent.some(([op]) => op === "save_file")).toBe(false);
  });

  it("keeps two photos that show the same, because the second is no new edition of the first", async () => {
    const app = await fromMenu("/stock", workshop);
    await give(app, file("IMG_7.jpg", "x", "image/jpeg"), file("IMG_8.jpg", "y", "image/jpeg"));
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Project" }) as HTMLSelectElement).value).not.toBe(""));
    await app.user.selectOptions(screen.getByRole("combobox", { name: "Project" }), "Lamp");
    for (const field of screen.getAllByRole("textbox", { name: "What does it show?" })) await app.user.type(field, "Wiring");
    await press(app, "Add 2 photos");
    await screen.findByText("2 photos added to Lamp, v1");
    expect((await filesOf(app)).map((one) => [one.name, one.edition, one.replacedBy]).sort()).toEqual([["Wiring 2.jpg", 1, null], ["Wiring.jpg", 1, null]]);
  });

  it("stays open with a photo that could not be sent, because it is nowhere else", async () => {
    const app = await fromMenu("/stock", workshop);
    const connection = losesConnection();
    await give(app, file("IMG_7.jpg", "x", "image/jpeg"));
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Project" }) as HTMLSelectElement).value).not.toBe(""));
    await app.user.type(screen.getByRole("textbox", { name: "What does it show?" }), "Ring on the lamp");
    await press(app, "Add photo");
    expect(await within(await dialog()).findByRole("alert")).toBeTruthy();
    connection.back();
    await press(app, "Try again");
    // What was typed before is still there.
    expect(await within(await dialog()).findByDisplayValue("Ring on the lamp")).toBeTruthy();
    await press(app, "Done");
    await waitFor(async () => expect([...(await filesOf(app)), ...(await filesOf(app, "Planter"))].map((one) => one.name)).toEqual(["Ring on the lamp.jpg"]));
  });

  it("puts them with something in stock", async () => {
    const app = await fromMenu("/stock", workshop);
    await give(app, file("manual.pdf"));
    await app.user.click(screen.getByRole("radio", { name: "Something in stock" }));
    await press(app, "Add file");
    expect(await screen.findByText("Choose an item first.")).toBeTruthy();
    await app.user.selectOptions(await screen.findByRole("combobox", { name: "Stock item" }), await screen.findByRole("option", { name: "Digital caliper" }));
    await press(app, "Add file");
    await waitFor(async () => expect((await app.ai("fetch", { id: "I-1" })).data).toMatchObject({ files: [{ name: "manual.pdf" }] }));
  });

  it("puts a photo with a print", async () => {
    const app = await fromMenu("/", workshop);
    await give(app, file("ring.jpg", "x", "image/jpeg"));
    await app.user.click(screen.getByRole("radio", { name: "A print or job" }));
    await app.user.selectOptions(await screen.findByRole("combobox", { name: "Print or job" }), await screen.findByRole("option", { name: /Lamp test ring/ }));
    await press(app, "Add photo");
    await waitFor(async () => expect((await app.ai("read_file", { file: "F-1", image: false })).file).toMatchObject({ name: "ring.jpg", runId: "R-1" }));
    // Nothing is left to say here, so it closes by itself.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("Photo added to Lamp test ring")).toBeTruthy();
  });
});

describe("names and places", () => {
  it("gives a name to what a phone or the clipboard calls image", () => {
    const now = new Date(2026, 2, 4, 9, 5, 7);
    const named = (name: string, type: string, taken: string[] = []): string => withOwnName(file(name, "x", type), now, new Set(taken)).name;
    expect(named("image.jpg", "image/jpeg")).toBe("Photo 2026-03-04 09.05.07.jpg");
    expect(named("blob", "image/jpeg", ["Photo 2026-03-04 09.05.07.jpg"])).toBe("Photo 2026-03-04 09.05.07 2.jpg");
    expect(named("", "")).toBe("Photo 2026-03-04 09.05.07.bin");
    expect(named("lid.stl", "")).toBe("lid.stl");
  });

  it("leaves the old place when a file moves", () => {
    const place = { project: "P-1", version: "V-2", item: "I-1", run: "R-1" };
    expect(toMove({ kind: "project", ...place }, [])).toEqual({ project: "P-1", version: "V-2", item: null, run: null });
    expect(toMove({ kind: "item", ...place }, [])).toEqual({ project: null, version: null, item: "I-1", run: null });
    expect(toMove({ kind: "run", ...place }, [{ id: "R-1", projectId: "P-9" }])).toEqual({ project: "P-9", item: null, run: "R-1" });
    expect(toMove({ kind: "run", ...place }, [])).toEqual({ project: null, item: null, run: "R-1" });
  });
});
