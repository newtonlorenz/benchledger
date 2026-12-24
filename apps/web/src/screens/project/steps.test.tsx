import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Bench } from "@benchledger/core";
import type { Need, Step } from "@benchledger/core/contract";
import type { TestApp } from "../../testing/app.js";
import { openApp } from "../../testing/app.js";
import { leftBehind, missingFor, partSaid, progressOf, readSteps } from "./steps-sense.js";

const steps = async (ai: TestApp["ai"]): Promise<Step[]> => (await ai("get_project", { project: "Lamp" })).steps;
const titles = async (ai: TestApp["ai"]): Promise<string[]> => (await steps(ai)).map((step) => step.title);
const guide = (run: TestApp["ai"]): Promise<unknown> =>
  run("save_project", {
    name: "Lamp", parts: [{ name: "M3 insert", quantity: 8 }, { name: "Soldering iron", reusable: true }],
    steps: [{ title: "Press the inserts", body: "At **230 °C**", minutes: 10, needs: ["M3 insert"] }, { title: "Mount the driver", minutes: 5 }, { title: "Drop the shade on" }]
  });

describe("reading steps", () => {
  it("takes one step per line and drops numbers and bullets", () => {
    expect(readSteps("1. Cut it\n2) Glue it\n\n- [ ] Let it dry\nStep 4: Sand it\n3 mm holes first\n---")).toEqual(["Cut it", "Glue it", "Let it dry", "Sand it", "3 mm holes first"]);
  });

  it("says how far it is, and only what is known about the time", () => {
    const step = (done: boolean, minutes: number | null) => ({ done, minutes }) as Step;
    expect(progressOf([step(false, 10), step(false, 5)])).toBe("2 steps, about 15 min.");
    expect(progressOf([step(true, 10), step(false, 70), step(false, null)])).toBe("1 of 3 steps done, at least 1 h 10 min left.");
    expect(progressOf([step(false, null)])).toBe("1 step.");
    expect(progressOf([step(true, 1), step(true, 1)])).toBe("All 2 steps are done.");
    expect(progressOf([step(true, 1)])).toBe("All of it is done.");
  });

  it("says what one step takes, and what of that is not here", () => {
    const need = (id: string, state: Need["state"], quantity = 1): Need => ({ id, name: id, state, quantity, unit: "pcs", optional: false, reusable: false }) as Need;
    const needs = [need("Screws", "have", 10), need("Gland", "buy"), need("Cord", "ordered"), need("Hose", "check")];
    expect(missingFor({ needIds: ["Screws", "Gland", "Hose"] } as Step, needs).map(({ name }) => name)).toEqual(["Gland"]);
    // Ten screws for two steps are not ten screws for each.
    expect([partSaid(needs[0]!, false), partSaid(needs[0]!, true), partSaid(needs[1]!, false)]).toEqual(["10\u00a0pcs Screws", "Screws", "Gland"]);
    // The shelf name only when it is another thing: a longer one with a comma in it would read as two.
    const linked = (name: string) => partSaid({ ...needs[1]!, item: { name } } as Need, false);
    expect([linked("Gland, PG7"), linked("Grommet")]).toEqual(["Gland", "Grommet"]);
  });

  it("says which steps were passed over on the way to this one", () => {
    const step = (id: string, done: boolean, needIds: string[] = []) => ({ id, done, needIds }) as unknown as Step;
    const needs = [{ id: "Gland", state: "buy" }, { id: "Supply", state: "ordered" }] as Need[];
    const said = (...steps: Step[]) => leftBehind(steps, steps.at(-1)!, needs)?.said;
    expect(said(step("a", true), step("b", false))).toBeUndefined();
    expect(said(step("a", false, ["Gland", "Supply"]), step("b", false))).toBe("Step 1 is not done: 2 parts are missing.");
    expect(said(step("a", true), step("b", false), step("c", true), step("d", false))).toBe("Step 2 is not done.");
    expect(said(step("a", false), step("b", true), step("c", false), step("d", false))).toBe("Steps 1 and 3 are not done.");
    expect(said(step("a", false), step("b", false), step("c", false), step("d", false))).toBe("3 steps before this one are not done.");
    // What is done already is only being looked at again.
    expect(said(step("a", false), step("b", true))).toBeUndefined();
  });
});

describe("a project's build steps", () => {
  it("adds steps one after another, and a pasted list at once", async () => {
    const { ai, user } = await openApp("/projects/lamp/steps", { seed: (run) => run("save_project", { name: "Lamp" }) });
    expect(await screen.findByRole("heading", { name: "No build steps yet" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("First step"));
    await user.type(screen.getByLabelText("First step"), "Glue the base{Enter}");
    const next = await screen.findByLabelText("Next step");
    await waitFor(() => expect(document.activeElement).toBe(next));
    fireEvent.paste(next, { clipboardData: { getData: () => "1. Let it dry\n2. Sand it" } });
    expect(await screen.findByText("Added 2 steps")).toBeTruthy();
    expect(await titles(ai)).toEqual(["Glue the base", "Let it dry", "Sand it"]);
    await user.type(screen.getByLabelText("Next step"), "Let it dry{Enter}");
    await waitFor(async () => expect(await titles(ai)).toEqual(["Glue the base", "Let it dry", "Sand it", "Let it dry"]));
  });

  it("says that an idea is one no longer, and what that puts on the shopping list", async () => {
    const { user } = await openApp("/projects/lamp/steps", { seed: (run) => run("save_project", { name: "Lamp", stage: "idea", parts: [{ name: "Shade" }, { name: "Dimmer" }, { name: "Cable", quantity: 2, unit: "m" }] }) });
    await user.type(await screen.findByLabelText("First step"), "Glue the base{Enter}");
    expect(await screen.findByText("Now in Designing. 3 parts are on the shopping list.")).toBeTruthy();
  });

  it("marks steps as done, and starts over once all of them are", async () => {
    const { ai, user } = await openApp("/projects/lamp/steps", { seed: guide });
    await user.click(await screen.findByRole("button", { name: "Step 1 is done" }));
    expect(await screen.findByText("1 of 3 steps done, at least 5 min left.")).toBeTruthy();
    expect((await steps(ai)).map((step) => step.done)).toEqual([true, false, false]);
    expect(screen.queryByRole("button", { name: "Start over" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Step 2 is done" }));
    await user.click(screen.getByRole("button", { name: "Step 3 is done" }));
    await user.click(await screen.findByRole("button", { name: "Start over" }));
    expect(await screen.findByText("3 steps, at least 15 min.")).toBeTruthy();
  });

  it("names what a step still waits for", async () => {
    await openApp("/projects/lamp/steps", { seed: guide });
    const row = (await screen.findByRole("link", { name: "Press the inserts" })).closest("li")!;
    expect(within(row).getByText("M3 insert").textContent).toBe("To buyM3 insert");
    expect(within((screen.getByRole("link", { name: "Mount the driver" })).closest("li")!).queryByText(/M3 insert/u)).toBeNull();
  });

  it("moves a step that is dragged by its grip", async () => {
    const { ai, user } = await openApp("/projects/lamp/steps", { seed: guide });
    await user.click(await screen.findByRole("button", { name: "Change the order" }));
    const rows = screen.getAllByRole("listitem").filter((row) => row.dataset.step);
    // The page has no sizes here, so each row gets one: 50 pixels, below each other.
    rows.forEach((row, at) => (row.getBoundingClientRect = () => ({ top: 200 + at * 50, height: 50 }) as DOMRect));
    const grip = rows[2]!.firstElementChild as HTMLElement;
    grip.setPointerCapture = () => undefined;
    fireEvent.pointerDown(grip, { pointerId: 1, button: 0, clientY: 325 });
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: 210 });
    // The others make room.
    expect([rows[0]!.style.translate, rows[1]!.style.translate]).toEqual(["0 50px", "0 50px"]);
    fireEvent.pointerUp(grip, { pointerId: 1, clientY: 210 });
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByText("Steps moved")).toBeTruthy();
    expect(await titles(ai)).toEqual(["Drop the shade on", "Press the inserts", "Mount the driver"]);
  });

  it("changes the order with buttons, keeps the focus, and saves it once", async () => {
    const { ai, user, sent } = await openApp("/projects/lamp/steps", { seed: guide });
    await user.click(await screen.findByRole("button", { name: "Change the order" }));
    await user.click(screen.getByRole("button", { name: "Move up: Drop the shade on" }));
    expect(screen.getByText("Drop the shade on is now step 2 of 3")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move up: Drop the shade on" }));
    await user.keyboard("{Enter}");
    // At the top there is only one way to go.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move down: Drop the shade on" }));
    expect(sent.filter(([op]) => op === "save_project")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(async () => expect(await titles(ai)).toEqual(["Drop the shade on", "Press the inserts", "Mount the driver"]));
    expect(sent.filter(([op]) => op === "save_project")).toHaveLength(1);
    expect(await screen.findByRole("button", { name: "Change the order" })).toBeTruthy();
  });

  it("edits a step: words, time, parts and a new photo", async () => {
    const { ai, user } = await openApp("/projects/lamp/steps", { seed: guide });
    await user.click(await screen.findByRole("link", { name: "Mount the driver" }));
    const dialog = await screen.findByRole("dialog", { name: "Step 2" });
    await user.type(within(dialog).getByLabelText("How"), "Cable to the back");
    const time = within(dialog).getByLabelText("How long it takes");
    await user.clear(time);
    await user.type(time, "soon");
    expect(within(dialog).getByText("Not a number")).toBeTruthy();
    await user.clear(time);
    await user.type(time, "8");
    await user.click(within(dialog).getByRole("checkbox", { name: "Soldering iron" }));
    await user.upload(dialog.querySelector<HTMLInputElement>("input[type=file]")!, new File([PIXEL], "driver.png", { type: "image/png" }));
    expect(await within(dialog).findByRole("button", { name: "Another photo" })).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await steps(ai))[1]).toMatchObject({ title: "Mount the driver", body: "Cable to the back", minutes: 8, needIds: ["L-2"], fileId: "F-1" }));
    expect(window.location.pathname).toBe("/projects/lamp/steps");
  });

  it("leaves the picture of one step alone when another gets a photo of the same name", async () => {
    const seed = async (run: TestApp["ai"], bench: Bench): Promise<void> => {
      await run("save_project", { name: "Lamp" });
      await bench.addFile(PIXEL, { name: "image.png", project: "Lamp" }, { kind: "person", name: "You" });
      await run("save_project", { project: "Lamp", steps: [{ title: "Cut it", file: "F-1" }, { title: "Glue it" }] });
    };
    const { ai, user } = await openApp("/projects/lamp/steps", { seed });
    await user.click(await screen.findByRole("link", { name: "Glue it" }));
    const dialog = await screen.findByRole("dialog", { name: "Step 2" });
    await user.upload(dialog.querySelector<HTMLInputElement>("input[type=file]")!, new File([PIXEL, new Uint8Array(1)], "image.png", { type: "image/png" }));
    await within(dialog).findByRole("button", { name: "Another photo" });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await steps(ai)).map((step) => step.fileId)).toEqual(["F-1", "F-2"]));
  });

  it("shows a plan or a datasheet as a link, because there is no picture of it", async () => {
    const seed = async (run: TestApp["ai"], bench: Bench): Promise<void> => {
      await run("save_project", { name: "Lamp" });
      await bench.addFile(Uint8Array.from(new TextEncoder().encode("# Cutting plan")), { name: "cut-plan.md", project: "Lamp" }, { kind: "person", name: "You" });
      await run("save_project", { project: "Lamp", steps: [{ title: "Cut it", file: "cut-plan.md" }] });
    };
    const { user } = await openApp("/projects/lamp/steps", { seed });
    const plan = await screen.findByRole("link", { name: "cut-plan.md" });
    expect(plan.getAttribute("href")).toBe("/projects/lamp/files/F-1");
    expect(plan.closest("li")!.querySelector("img")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Cut it" }));
    const dialog = await screen.findByRole("dialog", { name: "Step 1" });
    expect(within(dialog).getByText("cut-plan.md")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Add a photo" })).toBeTruthy();
    cleanup();
    await openApp("/projects/lamp/build", { seed });
    expect((await screen.findByRole("link", { name: "cut-plan.md" })).getAttribute("href")).toBe("/projects/lamp/files/F-1");
    expect(document.querySelector("img")).toBeNull();
  });

  it("removes a step, and brings it back", async () => {
    const { ai, user } = await openApp("/projects/lamp/steps", { seed: guide });
    await user.click(await screen.findByRole("link", { name: "Drop the shade on" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Step 3" })).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await titles(ai)).toEqual(["Press the inserts", "Mount the driver"]));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await titles(ai)).toHaveLength(3));
  });
});

const PIXEL = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));
