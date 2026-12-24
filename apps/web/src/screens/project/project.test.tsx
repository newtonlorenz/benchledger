import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ProjectDetail } from "@benchledger/core/contract";
import { queryClient } from "../../api/hooks.js";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";

const lamp = (run: TestApp["ai"]) =>
  run("save_project", { name: "Bedside lamp", stage: "make", where: "Waits for the shade.", goal: "Warm light", steps: [{ title: "Press the inserts" }, { title: "Fit the driver" }], checks: [{ name: "No hum" }] });
const latest = (sent: TestApp["sent"], op: string): unknown => sent.filter(([name]) => name === op).at(-1)?.[1];
/** Narrow enough for the bar at the bottom, where each page of a project stands alone. */
const onAPhone = (): void => void vi.stubGlobal("matchMedia", (media: string) => ({ matches: true, media, addEventListener: () => undefined, removeEventListener: () => undefined }));
/** The assistants that are connected, as the server lists them. */
const connected = (...names: string[]) => (path: string): unknown =>
  path === "/api/tokens" ? { ok: true, result: { tokens: names.map((name, at) => ({ id: `K-${at}`, name, client: "claude-code", scope: "write", via: "token", createdAt: "2026-01-01T00:00:00.000Z", lastUsedAt: "2026-01-02T00:00:00.000Z", expiresAt: null })) } } : undefined;

describe("the frame of a project", () => {
  it("says what comes next in one sentence, with one button for it", async () => {
    await openApp("/projects/bedside-lamp", { seed: lamp });
    expect(await screen.findByRole("heading", { level: 1, name: "Bedside lamp" })).toBeTruthy();
    expect(screen.getByText("v1 is ready to be built, in 2 steps.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Build it" }).getAttribute("href")).toBe("/projects/bedside-lamp/build");
    // What somebody wrote about it is on the page, signed, and not in the header.
    expect(within(screen.getByRole("main")).getByText("Waits for the shade.").closest("section")).toBeTruthy();
  });

  it("goes from building to judging as the work goes on", async () => {
    const { ai } = await openApp("/projects/bedside-lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_project", { project: "Bedside lamp", steps: [{ title: "Press the inserts", done: true }] });
    } });
    expect(await screen.findByRole("link", { name: "Carry on building" })).toBeTruthy();
    expect(screen.getByText("1 of 2 steps are done. Next: Fit the driver.")).toBeTruthy();
    await ai("save_project", { project: "Bedside lamp", steps: [{ title: "Fit the driver", done: true }] });
    await queryClient.invalidateQueries();
    expect(await screen.findByRole("button", { name: "How did v1 turn out?" })).toBeTruthy();
    await ai("save_project", { project: "Bedside lamp", checks: [{ name: "No hum", result: "fail" }] });
    await queryClient.invalidateQueries();
    expect(await screen.findByRole("button", { name: "Start v2" })).toBeTruthy();
  });

  it("has a second button for what can be done while parts are on their way", async () => {
    await openApp("/projects/bedside-lamp", { seed: (run) => run("save_project", { name: "Bedside lamp", stage: "source", parts: [{ name: "Shade" }], steps: [{ title: "Press the inserts" }, { title: "Fit the shade", needs: ["Shade"] }] }) });
    expect(await screen.findByText("Still to buy: Shade.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Get the parts" }).getAttribute("href")).toBe("/projects/bedside-lamp/parts");
    expect(screen.getByRole("link", { name: "Build it" }).getAttribute("href")).toBe("/projects/bedside-lamp/build");
  });

  it("closes a print that is done, from any tab", async () => {
    const { ai, user } = await openApp("/projects/bedside-lamp/parts", { seed: async (run) => {
      await lamp(run);
      await run("save_run", { project: "Bedside lamp", title: "Shade", process: "print", status: "running" });
    } });
    expect(await screen.findByText("v1 is printing.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Done or failed" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: /^Good/u }));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await ai("get_project", { project: "P-1" })).runs[0]).toMatchObject({ status: "done", outcome: "good" }));
  });

  it("asks what it taught also when the answer was all a finished project was waiting for", async () => {
    const { ai, user } = await openApp("/projects/bedside-lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_project", { project: "Bedside lamp", stage: "done" });
    } });
    expect(await screen.findByText("Finished. Did v1 do its job?")).toBeTruthy();
    await user.click(screen.getAllByRole("button", { name: "Say how v1 turned out" })[0]!);
    await user.click(await screen.findByRole("button", { name: "Works" }));
    // The button that opened this is gone by now.
    expect(await screen.findByText("Finished. v1 works.")).toBeTruthy();
    await user.type(await screen.findByLabelText("What made it work?"), "Slow outer walls");
    fireEvent.pointerDown(screen.getByRole("dialog"));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await ai("get_project", { project: "P-1" })).allVersions[0]).toMatchObject({ verdict: "works", learned: "Slow outer walls" }));
  });

  it("gives each part of a project a page of its own on a phone, with a title and a way back", async () => {
    onAPhone();
    const { user } = await openApp("/projects/bedside-lamp", { seed: lamp });
    await screen.findByRole("heading", { level: 1, name: "Bedside lamp" });
    expect(screen.queryByRole("link", { name: "Overview" })).toBeNull();
    await user.click(screen.getByRole("link", { name: /^Build steps/u }));
    expect(await screen.findByRole("heading", { level: 1, name: "Build steps" })).toBeTruthy();
    await user.click(within(screen.getByRole("main")).getByRole("link", { name: "Bedside lamp" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Bedside lamp" })).toBeTruthy();
  });

  it("changes the stage in two presses and can take it back", async () => {
    const { ai, user } = await openApp("/projects/bedside-lamp", { seed: lamp });
    await pick({ user }, "Stage: Making. Change it", "Testing");
    expect(await screen.findByRole("button", { name: "Stage: Testing. Change it" })).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await ai("get_project", { project: "P-1" })).stage).toBe("make"));
  });

  it("saves only the details that were changed, so nothing written elsewhere is lost", async () => {
    const { ai, user, sent } = await openApp("/projects/bedside-lamp", { seed: lamp });
    await pick({ user }, "More for Bedside lamp", "Edit details");
    const dialog = within(await screen.findByRole("dialog"));
    await user.clear(dialog.getByLabelText("Where does it stand?"));
    await user.type(dialog.getByLabelText("Where does it stand?"), "The shade fits.");
    await user.type(dialog.getByLabelText("Tags"), "light, #gift");
    await ai("save_project", { project: "P-1", goal: "Warm light, no hum" });
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The shade fits.")).toBeTruthy();
    expect(latest(sent, "save_project")).toEqual({ project: "P-1", where: "The shade fits.", tags: ["light", "gift"] });
    expect(await ai("get_project", { project: "P-1" })).toMatchObject({ name: "Bedside lamp", goal: "Warm light, no hum", tags: ["light", "gift"] });
  });

  it("keeps the address working after a new name, and asks nothing when nothing changed", async () => {
    const { user, sent } = await openApp("/projects/bedside-lamp", { seed: lamp });
    await pick({ user }, "More for Bedside lamp", "Edit details");
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(latest(sent, "save_project")).toBeUndefined();

    await pick({ user }, "More for Bedside lamp", "Edit details");
    const name = within(await screen.findByRole("dialog")).getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Reading lamp{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Reading lamp" })).toBeTruthy();
  });

  it("uses an added picture as the cover", async () => {
    const { ai, user } = await openApp("/projects/bedside-lamp", { seed: lamp });
    await pick({ user }, "More for Bedside lamp", "Edit details");
    const dialog = within(await screen.findByRole("dialog"));
    await user.upload(dialog.getByLabelText("Picture of the project"), new File([new Uint8Array([1, 2, 3])], "lamp.png", { type: "image/png" }));
    await waitFor(() => expect(dialog.getByRole<HTMLInputElement>("radio", { name: /lamp\.png/u }).checked).toBe(true));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => {
      const project = await ai("get_project", { project: "P-1" });
      expect(project.coverId).toBe(project.files[0]!.id);
    });
  });

  // It used to stop at eleven, and nothing said so.
  it("offers every picture as the cover", async () => {
    let project: ProjectDetail | undefined;
    const { user } = await openApp("/projects/bedside-lamp", {
      seed: async (run, bench) => {
        await lamp(run);
        for (let at = 1; at <= 14; at++) await bench.addFile(new Uint8Array([at]), { name: `shade-${at}.stl`, project: "Bedside lamp" }, { kind: "person", name: "You" });
        // Files are not read in tests, so the project answers as if these had been.
        const read = await run("get_project", { project: "Bedside lamp" });
        project = { ...read, files: read.files.map((file) => ({ ...file, hasThumb: true })) };
      },
      respond: (path) => (path.endsWith("/get_project") && project ? { ok: true, result: project } : undefined)
    });
    await pick({ user }, "More for Bedside lamp", "Edit details");
    expect(within(await screen.findByRole("group", { name: "Picture" })).getAllByRole("radio")).toHaveLength(14);
  });

  it.each([["the hand", [], "Write down what you know"], ["the assistant", ["Claude Code"], "Plan it with an assistant"]])("begins an empty project with %s first", async (_, assistants, title) => {
    await openApp("/projects/shelf", { seed: (run) => run("save_project", { name: "Shelf" }), respond: connected(...assistants) });
    expect(await screen.findByRole("heading", { level: 2, name: title })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Write down the goal" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Copy for an assistant" })).toHaveLength(1);
  });

  it("archives, brings back and removes, each with a way back", async () => {
    const { ai, user } = await openApp("/projects/bedside-lamp", { seed: lamp });
    await pick({ user }, "More for Bedside lamp", "Archive");
    await user.click(await screen.findByRole("button", { name: "Bring it back" }));
    expect(await screen.findByRole("link", { name: "Build it" })).toBeTruthy();
    expect((await ai("get_project", { project: "P-1" })).archivedAt).toBeNull();

    await pick({ user }, "More for Bedside lamp", "Remove");
    expect(await screen.findByRole("heading", { name: "No projects yet" })).toBeTruthy();
    expect(window.location.pathname).toBe("/projects");
    const message = (await screen.findByText("Removed Bedside lamp")).parentElement!;
    await user.click(within(message).getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("region", { name: "On the go" })).toBeTruthy();
  });

  it("copies a sentence that any assistant can start from, and shows it", async () => {
    const { user } = await openApp("/projects/bedside-lamp", { seed: lamp, respond: connected("Claude Code") });
    await user.click(await screen.findByRole("button", { name: "Copy for an assistant" }));
    const words = 'Continue with "Bedside lamp" (P-1) in BenchLedger. Read the project first.';
    expect(await screen.findByText(`Copied: ${words}`)).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe(words);
  });

  it("says so when no assistant is connected, and leads to where that is done", async () => {
    const { user } = await openApp("/projects/bedside-lamp", { seed: lamp, respond: connected() });
    await user.click(await screen.findByRole("button", { name: "Copy for an assistant" }));
    expect(await screen.findByText(/No assistant is connected right now\.$/u)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Connect one" }));
    expect(window.location.pathname).toBe("/connect");
  });

  it("shows the sentence to copy by hand when the browser refuses the clipboard", async () => {
    const { user } = await openApp("/projects/bedside-lamp", { seed: lamp });
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("Not allowed"));
    await user.click(await screen.findByRole("button", { name: "Copy for an assistant" }));
    expect((await screen.findByLabelText<HTMLTextAreaElement>("What to say")).value).toContain('"Bedside lamp" (P-1)');
  });

  it("folds a page of text about where it stands", async () => {
    const { user } = await openApp("/projects/bedside-lamp", { seed: async (run) => run("save_project", { name: "Bedside lamp", where: `${"The shade fits now. ".repeat(20)}The end.` }) });
    const main = within(await screen.findByRole("main"));
    await main.findByRole("button", { name: "Show all" });
    expect(main.queryByText(/The end\./u)).toBeNull();
    await user.click(main.getByRole("button", { name: "Show all" }));
    expect(main.getByText(/The end\./u)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show less" }));
    expect(main.queryByText(/The end\./u)).toBeNull();
  });

  it("offers a way on when there is no such project", async () => {
    const { user } = await openApp("/projects/nope", { seed: lamp });
    expect(await screen.findByRole("heading", { name: 'There is no project called "nope".' })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "See all projects" }));
    expect(await screen.findByRole("heading", { name: "Projects" })).toBeTruthy();
  });
});
