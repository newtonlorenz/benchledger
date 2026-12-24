import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ProjectDetail } from "@benchledger/core/contract";
import { queryClient } from "../../api/hooks.js";
import { openApp, pick } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";

const lamp = async (run: TestApp["ai"]): Promise<void> => {
  await run("save_project", {
    name: "Lamp", stage: "make", where: "Waits for the shade.", goal: "Warm light", parts: [{ name: "M3 insert", quantity: 4 }, { name: "Silicone sheet", undecided: "2 or 3 mm?" }],
    checks: [{ name: "Collar fits", expected: "42.4 mm" }, { name: "No hum" }], tasks: [{ title: "Redraw the collar" }]
  });
};
const secondVersion = async (run: TestApp["ai"]): Promise<void> => {
  await lamp(run);
  await run("save_run", { project: "Lamp", title: "Shade", process: "print", status: "done", outcome: "failed", note: "Bands" });
  await run("save_version", { project: "Lamp", version: "v1", verdict: "failed", learned: "Slower outer walls" });
  await run("save_version", { project: "Lamp", changes: "Outer walls at 40 mm/s", why: "The bands" });
  await run("save_project", { project: "Lamp", parts: [{ name: "M3 insert", quantity: 6 }] });
};
const onAPhone = (): void => void vi.stubGlobal("matchMedia", (media: string) => ({ matches: true, media, addEventListener: () => undefined, removeEventListener: () => undefined }));
const panel = (title: string | RegExp): HTMLElement => screen.getByRole("heading", { level: 2, name: title }).closest("section")!;
const saved = async (ai: TestApp["ai"]) => {
  const project = await ai("get_project", { project: "P-1" });
  return { ...project, current: project.allVersions.find((version) => version.isCurrent)! };
};

describe("versions", () => {
  it("takes a verdict with one press, then asks what it taught", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: lamp });
    await user.click(await screen.findByRole("button", { name: "Say how v1 turned out" }));
    expect(screen.getByRole("dialog", { name: "Does v1 do its job?" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Needs work" }));
    await user.type(await screen.findByLabelText("What went wrong, and what would you change?"), "Collar 0.2 mm wider");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Collar 0.2 mm wider")).toBeTruthy();
    expect((await saved(ai)).current).toMatchObject({ verdict: "needs_work", learned: "Collar 0.2 mm wider" });
  });

  it("finishes the print that was still running when somebody judges the version", async () => {
    const { ai, sent, user } = await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_run", { project: "Lamp", title: "Shade", process: "print", status: "running" });
    } });
    await user.click(await screen.findByRole("button", { name: "Say how v1 turned out" }));
    await user.click(screen.getByRole("button", { name: "Works" }));
    expect(await screen.findByText("v1 works. Its print is finished too: Shade came out good.")).toBeTruthy();
    expect((await saved(ai)).runs[0]).toMatchObject({ status: "done", outcome: "good" });
    expect(sent.filter(([op]) => op.startsWith("save_"))).toHaveLength(1);
    // One press takes back all of it.
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await saved(ai)).runs[0]).toMatchObject({ status: "running", outcome: null }));
    expect((await saved(ai)).current.verdict).toBe("untested");
  });

  it("does not lose what it taught to a press beside the dialog", async () => {
    const { user } = await openApp("/projects/lamp", { seed: lamp });
    await user.click(await screen.findByRole("button", { name: "Say how v1 turned out" }));
    await user.click(screen.getByRole("button", { name: "Failed" }));
    const field = await screen.findByLabelText("What went wrong, and what would you change?");
    await user.type(field, "Collar 0.2 mm wider");
    fireEvent.pointerDown(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toHaveProperty("open", true);
    expect(field).toHaveProperty("value", "Collar 0.2 mm wider");
  });

  it("sorts what was said about a print into what changes and why", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_project", { project: "Lamp", checks: [{ name: "Collar fits", measured: "42.9 mm", result: "fail" }] });
      await run("save_run", { project: "Lamp", title: "Shade", process: "print", outcome: "usable", problems: ["weak or broke", "layer shift"], note: "Four walls instead of two", verdict: "needs_work" });
    } });
    await user.click(await screen.findByRole("button", { name: "Start v2" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Start v2" }));
    expect(dialog.getByLabelText("What changes in v2?")).toHaveProperty("value", "Four walls instead of two");
    expect(dialog.getByLabelText("Why?")).toHaveProperty("value", "Weak or broke, layers slipped.\nFailed check: Collar fits, 42.9 mm");
    await user.click(dialog.getByRole("button", { name: "Start v2" }));
    await waitFor(() => expect(screen.getAllByText("Four walls instead of two").length).toBeGreaterThan(0));
    expect(screen.queryByText("Nobody wrote down what changed.")).toBeNull();
    expect((await saved(ai)).current).toMatchObject({ label: "v2", changes: "Four walls instead of two" });
  });

  it("asks how a version did when the next one starts, with the failed check filled in", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_project", { project: "Lamp", checks: [{ name: "Collar fits", measured: "42.9 mm", result: "fail" }] });
    } });
    await user.click(await screen.findByRole("button", { name: "Start v2" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Start v2" }));
    expect(dialog.getByRole<HTMLInputElement>("radio", { name: "Needs work" }).checked).toBe(true);
    expect(dialog.getByLabelText<HTMLTextAreaElement>("Why?").value).toBe("Failed check: Collar fits, 42.9 mm");
    await user.type(dialog.getByLabelText("What changes in v2?"), "Collar 0.5 mm wider");
    await user.click(dialog.getByRole("button", { name: "Start v2" }));
    expect(await screen.findByText(/^Started v2\./u)).toBeTruthy();
    const { allVersions } = await saved(ai);
    expect(allVersions.map(({ label, verdict, why }) => [label, verdict, why])).toEqual([["v1", "needs_work", null], ["v2", "untested", "Failed check: Collar fits, 42.9 mm"]]);
  });

  it("asks for a measurement nobody wrote down, and mentions checks only where there are some", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: (run) => run("save_project", { name: "Lamp", parts: [{ name: "Shade" }], checks: [{ name: "Lid is flush", expected: "0.2 mm at most", result: "fail" }] }) });
    await user.click(await screen.findByRole("button", { name: "Start v2" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Start v2" }));
    expect(dialog.getByText("v1 stays as it is, with its parts list. The checks begin again.")).toBeTruthy();
    await user.type(dialog.getByLabelText("What did you measure? Lid is flush"), "0.8 mm");
    await user.click(dialog.getByRole("button", { name: "Start v2" }));
    expect(await screen.findByText(/^Started v2\./u)).toBeTruthy();
    expect((await saved(ai)).checks.map((check) => check.measured)).toEqual(["0.8 mm", null]);
  });

  it("says nothing about checks to somebody who has none", async () => {
    const { user } = await openApp("/projects/lamp", { seed: async (run) => {
      await run("save_project", { name: "Lamp", parts: [{ name: "Shade" }] });
      await run("save_version", { project: "Lamp", version: "v1", verdict: "needs_work" });
    } });
    await user.click(await screen.findByRole("button", { name: "Start v2" }));
    expect(within(await screen.findByRole("dialog")).getByText("v1 stays as it is, with its parts list.")).toBeTruthy();
  });

  it("carries what was learned into the reason for the next version", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_version", { project: "Lamp", version: "v1", verdict: "failed", learned: "Slower outer walls" });
    } });
    await user.click(await screen.findByRole("button", { name: "Start v2" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByLabelText<HTMLTextAreaElement>("Why?").value).toBe("Slower outer walls");
    await user.type(dialog.getByLabelText("What changes in v2?"), "Outer walls at 40 mm/s");
    await user.click(dialog.getByRole("button", { name: "Start v2" }));
    // It is only an idea yet, so the question waits quietly until someone wants to answer it.
    expect(await screen.findByRole("button", { name: "Say how v2 turned out" })).toBeTruthy();
    const project = await saved(ai);
    expect(project.current).toMatchObject({ label: "v2", changes: "Outer walls at 40 mm/s", why: "Slower outer walls" });
    expect(project.checks.filter((check) => check.versionId === project.current.id)).toHaveLength(2);
  });

  it("offers to finish the project when a version works", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: (run) => run("save_project", { name: "Lamp", stage: "test", checks: [{ name: "No hum", result: "pass" }] }) });
    await user.click(await screen.findByRole("button", { name: "How did v1 turn out?" }));
    // One is not "all 1".
    expect(screen.getByText("1 passed")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Works" }));
    await screen.findByLabelText("What made it work?");
    await user.click(screen.getByRole("button", { name: "Not now" }));
    await user.click(await screen.findByRole("button", { name: "Mark as finished" }));
    await waitFor(async () => expect((await saved(ai)).stage).toBe("done"));
    await user.click(await screen.findByRole("button", { name: "Add what you learned" }));
    expect(await screen.findByLabelText("What made it work?")).toBeTruthy();
  });

  it("asks how it did when somebody calls it finished without saying so", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: lamp });
    await pick({ user }, "Stage: Making. Change it", "Done");
    expect(await screen.findByText("Finished. Did v1 do its job?")).toBeTruthy();
    await user.click(screen.getAllByRole("button", { name: "Say how v1 turned out" })[0]!);
    await user.click(await screen.findByRole("button", { name: "Works" }));
    expect(await screen.findByText("Finished. v1 works.")).toBeTruthy();
    expect((await saved(ai)).stage).toBe("done");
  });

  it("says what is still built into the version before, and moves it over with one press", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "LED driver", count: 1 }] });
      await run("save_project", { name: "Lamp", parts: [{ name: "LED driver" }] });
      await run("save_run", { project: "Lamp", title: "Assembly", process: "assemble", outcome: "usable", note: "Driver gets hot", materials: [{ item: "LED driver", amount: 1 }] });
    } });
    await user.click(await screen.findByRole("button", { name: "Start v2" }));
    // What somebody said about the last job is the reason for the next version, also when nobody judged it.
    expect(screen.getByLabelText("Why?")).toHaveProperty("value", "Driver gets hot");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Start v2" }));
    expect(await screen.findByText("Started v2. LED driver is still in v1, so v2 needs another one.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Move it to v2" }));
    expect(await screen.findByText("LED driver is moved to v2")).toBeTruthy();
    expect((await saved(ai)).needs[0]).toMatchObject({ state: "have", wentInto: null });
  });

  it("keeps the picture of the version before until the new one has its own, and says whose it is", async () => {
    let project: ProjectDetail | undefined;
    await openApp("/projects/lamp", {
      seed: async (run, bench) => {
        await run("save_project", { name: "Lamp" });
        await bench.addFile(new Uint8Array([1]), { name: "shade.stl", project: "Lamp" }, { kind: "person", name: "You" });
        await run("save_version", { project: "Lamp" });
        // Files are not read in tests, so the project answers as if this one had been.
        const read = await run("get_project", { project: "Lamp" });
        project = { ...read, files: read.files.map((file) => ({ ...file, hasThumb: true })) };
      },
      respond: (path) => (path.endsWith("/get_project") && project ? { ok: true, result: project } : undefined)
    });
    expect((await screen.findByRole("link", { name: "Open shade.stl" })).textContent).toBe("shade.stlfrom v1");
    expect(screen.getByText("v2 has no file yet.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add the v2 file" })).toBeTruthy();
  });

  it("keeps the keyboard on the version that was picked", async () => {
    const { user } = await openApp("/projects/lamp", { seed: secondVersion });
    const button = await screen.findByRole("button", { name: /^v1/u });
    button.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("link", { name: "Back to v2, the current one" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^v1/u }));
  });

  it("shows on a phone what was said about the last print", async () => {
    onAPhone();
    await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_run", { project: "Lamp", title: "Shade", process: "print", outcome: "good" });
      await run("save_run", { project: "Lamp", title: "Shade again", process: "print", outcome: "usable", problems: ["rough surface"], note: "Collar is tight" });
    } });
    expect((await screen.findByRole("link", { name: "Shade again: usable. Collar is tight" })).getAttribute("href")).toBe("/projects/lamp/runs/R-2");
  });

  it("shows on a phone what changes in the version that is being tried, and folds it once it is judged", async () => {
    onAPhone();
    const { ai } = await openApp("/projects/lamp", { seed: secondVersion });
    expect((await screen.findByText("Outer walls at 40 mm/s")).closest("details")).toBeNull();
    await ai("save_version", { project: "Lamp", version: "v2", verdict: "works" });
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(screen.getByText("Outer walls at 40 mm/s").closest("details")).toBeTruthy());
  });

  it("says nothing on a phone about a first version nobody wrote about", async () => {
    onAPhone();
    await openApp("/projects/lamp", { seed: lamp });
    await screen.findByRole("heading", { level: 1, name: "Lamp" });
    expect(screen.queryByText(/The first version|Nobody wrote down/u)).toBeNull();
  });

  it("says that it is printed and not tried, not that there is no result", async () => {
    await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_run", { project: "Lamp", title: "Shade", process: "print", outcome: "good" });
    } });
    expect(await screen.findByText("Printed, not tried yet")).toBeTruthy();
    expect(screen.queryByText("No result yet")).toBeNull();
  });

  it("opens an old version by its address, with its own runs and the parts it had", async () => {
    const { user } = await openApp("/projects/lamp/versions/V-1", { seed: secondVersion });
    expect(await screen.findByText("Slower outer walls")).toBeTruthy();
    expect(within(panel("Prints of v1")).getByRole("link", { name: "Shade" })).toBeTruthy();
    expect(within(panel("Parts in v1")).getByText("4 pcs")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: /^To do/u })).toBeNull();
    await user.click(screen.getByRole("link", { name: "Back to v2, the current one" }));
    expect(await screen.findByText("Outer walls at 40 mm/s")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^v1/u }));
    expect(window.location.pathname).toBe("/projects/lamp/versions/V-1");
  });

  it("corrects what was written, goes back to an old version and removes one", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: secondVersion });
    await pick({ user }, "More for v2", "Edit v2");
    const dialog = within(await screen.findByRole("dialog"));
    await user.clear(dialog.getByLabelText("Name"));
    await user.type(dialog.getByLabelText("Name"), "slow walls");
    await user.click(dialog.getByRole("radio", { name: "Works" }));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await screen.findByLabelText("More for slow walls", { selector: "[role=menu]" });
    expect((await saved(ai)).current).toMatchObject({ label: "slow walls", verdict: "works", changes: "Outer walls at 40 mm/s" });

    await user.click(screen.getByRole("button", { name: /^v1/u }));
    await pick({ user }, "More for v1", "Go back to this version");
    await waitFor(async () => expect((await saved(ai)).current.label).toBe("v1"));
    await user.click(await screen.findByRole("button", { name: /^slow walls/u }));
    await pick({ user }, "More for slow walls", "Remove");
    await waitFor(async () => expect((await saved(ai)).versions).toHaveLength(1));
  });
});

describe("what is left to do", () => {
  it("adds a line for yourself and one for an assistant without leaving the field", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: lamp });
    const field = await screen.findByLabelText<HTMLInputElement>("Add something to do");
    await user.type(field, "Buy silicone{Enter}");
    expect(await screen.findByRole("heading", { name: "Buy silicone" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(field));
    await user.type(field, "Draw a jig");
    await user.click(screen.getByRole("radio", { name: "An assistant" }));
    await user.click(within(panel(/^To do/u)).getByRole("button", { name: "Add" }));
    expect(await screen.findByText("2 for an assistant")).toBeTruthy();
    expect((await saved(ai)).tasks.map((task) => [task.title, task.who])).toEqual([["Redraw the collar", "agent"], ["Buy silicone", "you"], ["Draw a jig", "agent"]]);
  });

  it("keeps what was typed when it cannot be saved", async () => {
    let broken = true;
    const { user } = await openApp("/projects/lamp", { seed: lamp, respond: (path) => (broken && path === "/api/ops/save_task" ? new Response("", { status: 502 }) : undefined) });
    const field = await screen.findByLabelText<HTMLInputElement>("Add something to do");
    await user.type(field, "Buy silicone{Enter}");
    expect(await screen.findByText(/Something went wrong on the server/u)).toBeTruthy();
    expect(field.value).toBe("Buy silicone");
    broken = false;
    await user.click(within(panel(/^To do/u)).getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("heading", { name: "Buy silicone" })).toBeTruthy();
  });

  it("takes over, finishes, drops and reopens what an assistant was going to do", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_project", { project: "Lamp", tasks: [{ title: "Slice the shade" }, { title: "Weigh it" }] });
    } });
    await user.click(await screen.findByText("3 for an assistant"));
    await pick({ user }, "More for Redraw the collar", "I will do it");
    expect(await screen.findByRole("heading", { name: "Redraw the collar" })).toBeTruthy();
    await pick({ user }, "More for Weigh it", "Not needed");
    await user.click(screen.getByRole("button", { name: "Mark done: Slice the shade" }));
    await user.click(await screen.findByText("1 finished"));
    const status = async (): Promise<Record<string, string>> => Object.fromEntries((await saved(ai)).tasks.map((task) => [task.title, `${task.who} ${task.status}`]));
    await waitFor(async () => expect(await status()).toMatchObject({ "Redraw the collar": "you open", "Slice the shade": "agent done" }));
    await pick({ user }, "More for Slice the shade", "Open it again");
    await waitFor(async () => expect(await status()).toMatchObject({ "Slice the shade": "agent open" }));
  });

  it("keeps the answers to earlier questions, with their unit", async () => {
    await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("ask_maker", { project: "Lamp", questions: [{ title: "How wide is the collar?", answer: "number", unit: "mm" }] });
      await run("save_task", { task: "T-2", answer: "42.4" });
    } });
    expect(await screen.findByText("1 answered")).toBeTruthy();
    expect(screen.getByText("42.4 mm", { selector: "b" })).toBeTruthy();
  });

  it("counts a part to decide with the questions", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: lamp });
    expect(await screen.findByRole("link", { name: /^Overview\s*1/u })).toBeTruthy();
    const todo = within(panel(/^To do/u));
    expect(todo.getByRole("link", { name: "See the part" }).getAttribute("href")).toBe("/go/L-2");
    await user.type(todo.getByLabelText("Silicone sheet: 2 or 3 mm?"), "3 mm{Enter}");
    await waitFor(async () => expect((await saved(ai)).needs[1]).toMatchObject({ undecided: null, decided: "3 mm" }));
  });

  // It used to stop at forty, and nothing said so.
  it("lists everything that was ever finished", async () => {
    const tasks = Array.from({ length: 45 }, (_, at) => ({ title: `Job ${at + 1}`, status: "done" as const }));
    const { user } = await openApp("/projects/lamp", { seed: (run) => run("save_project", { name: "Lamp", tasks }) });
    await user.click(await screen.findByText("45 finished"));
    expect(screen.getAllByRole("button", { name: /^More for Job/u })).toHaveLength(45);
  });

  it("shows a long list a part at a time", async () => {
    const { user } = await openApp("/projects/lamp", { seed: (run) => run("save_project", { name: "Lamp", tasks: Array.from({ length: 9 }, (_, at) => ({ title: `Job ${at + 1}`, who: at < 6 ? "you" as const : "agent" as const })) }) });
    await user.click(await screen.findByRole("button", { name: "Show 2 more" }));
    expect(screen.getByRole("heading", { name: "Job 6" })).toBeTruthy();
  });
});

describe("checks", () => {
  const check = async (ai: TestApp["ai"], name: string) => (await saved(ai)).checks.find((row) => row.name === name);

  it("saves the number and the verdict together", async () => {
    const { ai, user, sent } = await openApp("/projects/lamp", { seed: lamp });
    await user.type(await screen.findByLabelText("Measured: Collar fits"), "42.5 mm");
    await user.click(screen.getByRole("button", { name: "Pass: Collar fits" }));
    // Passed ones are folded away, so that what is left stands alone.
    expect(await screen.findByText("1 passed")).toBeTruthy();
    expect(await check(ai, "Collar fits")).toMatchObject({ measured: "42.5 mm", result: "pass", expected: "42.4 mm" });
    expect(sent.filter(([op]) => op === "save_project")).toHaveLength(1);
    expect(within(panel(/^Checks/u)).getByText("1 to do")).toBeTruthy();
  });

  it("asks once when a question speaks of a check, and the answer settles both", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("ask_maker", { project: "Lamp", questions: [{ title: "Does the collar fit?", answer: "confirm", check: "Collar fits" }] });
    } });
    expect(await screen.findByRole("heading", { name: "Does the collar fit?" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Collar fits" })).toBeNull();
    expect(within(panel(/^Checks/u)).getByText("1 to do, 1 asked above")).toBeTruthy();
    await user.click(within(panel(/^To do/u)).getByRole("button", { name: /^No/u }));
    expect(await screen.findByRole("button", { name: "Start v2" })).toBeTruthy();
    expect((await check(ai, "Collar fits"))?.result).toBe("fail");
  });

  it("keeps a number that was typed before walking away", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: lamp });
    await user.type(await screen.findByLabelText("Measured: Collar fits"), "42.5 mm");
    await user.click(screen.getByLabelText("Add something to do"));
    await waitFor(async () => expect(await check(ai, "Collar fits")).toMatchObject({ measured: "42.5 mm", result: "pending" }));
    await user.click(screen.getByRole("button", { name: "Fail: No hum" }));
    await waitFor(async () => expect(await check(ai, "No hum")).toMatchObject({ measured: null, result: "fail" }));
    await pick({ user }, "More for No hum", "Check it again");
    await waitFor(async () => expect((await check(ai, "No hum"))?.result).toBe("pending"));
  });

  it("adds a check, corrects one and removes one", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_project", { project: "Lamp", checks: [{ name: "No hum", result: "fail" }] });
    } });
    await user.click(await screen.findByRole("button", { name: "Add a check" }));
    await user.type(await screen.findByLabelText("What must be true?"), "Shade stays cool{Enter}");
    expect(await screen.findByRole("heading", { name: "Shade stays cool" })).toBeTruthy();

    await pick({ user }, "More for No hum", "Edit");
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Remarks"), "At 10 percent");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await check(ai, "No hum")).toMatchObject({ note: "At 10 percent", result: "fail" }));

    await pick({ user }, "More for Collar fits", "Remove");
    await waitFor(async () => expect((await saved(ai)).checks.map((row) => row.name)).toEqual(["No hum", "Shade stays cool"]));
  });
});

describe("the rest of the page", () => {
  it("names the parts that hold it up, the undecided one first", async () => {
    await openApp("/projects/lamp", { seed: lamp });
    await screen.findByRole("heading", { level: 2, name: "Parts" });
    expect(within(panel("Parts")).getAllByRole("listitem").map((row) => row.textContent)).toEqual([expect.stringContaining("2 or 3 mm?"), expect.stringContaining("M3 insert")]);
  });

  it("helps a project that is only a name to begin", async () => {
    const { ai, user } = await openApp("/projects/hook", { seed: (run) => run("save_project", { name: "Hook" }) });
    expect(await screen.findByRole("heading", { name: "Plan it with an assistant" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /turn out/u })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Write down the goal" }));
    await user.type(within(await screen.findByRole("dialog")).getByLabelText("Goal"), "Holds two coats");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Goal" })).toBeTruthy();
    expect((await ai("get_project", { project: "hook" })).goal).toBe("Holds two coats");
  });

  it("shows who wrote where it stands, and warns when things have changed since", async () => {
    await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_project", { project: "Lamp", checks: [{ name: "No hum", result: "pass" }] });
    } });
    const note = (await screen.findByText("Waits for the shade.")).closest("section")!;
    expect(within(note).getByText("Claude Code")).toBeTruthy();
    expect(within(note).getByText("Older than the latest changes")).toBeTruthy();
  });

  it("offers what nobody has written down yet", async () => {
    const { ai, user } = await openApp("/projects/hook", { seed: (run) => run("save_project", { name: "Hook", stage: "design", tasks: [{ title: "Draw it" }] }) });
    const worth = within((await screen.findByRole("heading", { name: "Worth adding" })).closest("section")!);
    expect(worth.getByRole("link", { name: "The parts it needs" }).getAttribute("href")).toBe("/projects/hook/parts");
    await user.click(worth.getByRole("button", { name: "What to test, for example: holds the headphones for a day" }));
    await user.type(await screen.findByLabelText("What must be true?"), "Holds 5 kg{Enter}");
    await waitFor(async () => expect((await ai("get_project", { project: "hook" })).checks.map((row) => row.name)).toEqual(["Holds 5 kg"]));
  });

  it("shows what is running now and what happened lately, without repeating the name", async () => {
    const { user } = await openApp("/projects/lamp", { seed: async (run) => {
      await secondVersion(run);
      await run("save_run", { project: "Lamp", title: "Base", process: "mill", status: "running", startedAt: new Date(Date.now() - 60_000).toISOString(), estimateMinutes: 90 });
    } });
    await screen.findByRole("heading", { level: 2, name: "Latest prints and jobs" });
    expect(within(panel("Latest prints and jobs")).getAllByRole("listitem")[0]!.textContent).toMatch(/Base.*1 h 29 min left/u);
    await user.click(screen.getByText("Lately"));
    expect(await screen.findByText(/^Finished print "?Shade/u)).toBeTruthy();
    expect(screen.queryByText(/for Lamp/u)).toBeNull();
  });
});

describe("an address that names one thing", () => {
  const marked = (): (string | null)[] => [...document.querySelectorAll("main li[aria-current=true] h3, main li[aria-current=true] p")].map((part) => part.textContent);

  it("opens the finished tasks when it is one of them", async () => {
    const seed = async (run: TestApp["ai"]): Promise<void> => {
      await lamp(run);
      await run("save_task", { task: "T-1", status: "done" });
    };
    await openApp("/projects/lamp/tasks/T-1", { seed });
    await waitFor(() => expect(marked()).toEqual(["Redraw the collar"]));
    expect(document.querySelector("main li[aria-current=true]")!.closest("details")!.open).toBe(true);
  });

  it("leaves them folded otherwise", async () => {
    await openApp("/projects/lamp", { seed: async (run) => {
      await lamp(run);
      await run("save_task", { task: "T-1", status: "done" });
    } });
    expect((await screen.findByText("1 finished")).closest("details")!.open).toBe(false);
    expect(marked()).toEqual([]);
  });

  it("shows the version that an older check belongs to", async () => {
    await openApp("/projects/lamp/checks/C-1", { seed: secondVersion });
    await waitFor(() => expect(marked()[0]).toBe("Collar fits"));
    // The check of v1 can only be read. The same check of v2 asks for a measurement.
    expect(screen.queryByRole("button", { name: "Pass: Collar fits" })).toBeNull();
  });
});
