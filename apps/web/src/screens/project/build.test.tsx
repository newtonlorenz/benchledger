import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectDetail, Step } from "@benchledger/core/contract";
import { queryClient } from "../../api/hooks.js";
import type { TestApp } from "../../testing/app.js";
import { openApp } from "../../testing/app.js";
import { minutesFor, stepAfter, stepToSkipTo } from "./build-plan.js";

const lamp = async (ai: TestApp["ai"]): Promise<ProjectDetail> => ai("get_project", { project: "Lamp" });
const doneSteps = async (ai: TestApp["ai"]): Promise<boolean[]> => (await lamp(ai)).steps.map((step) => step.done);
const title = (name: string): Promise<HTMLElement> => screen.findByRole("heading", { level: 1, name });
/** What comes next is later, also on a computer that does both in the same millisecond. */
const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
/** Presses closer together than this count as one, so a test has to take its time like a person does. */
const breathe = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 310)));

const guide = async (run: TestApp["ai"]): Promise<void> => {
  await run("save_stock", { items: [{ name: "M3 insert", count: 20, location: "Drawer 4" }, { name: "Soldering iron", kind: "tool", location: "Main bench" }, { name: "PETG white", kind: "material", unit: "g", count: 500 }] });
  await run("save_project", {
    name: "Lamp",
    parts: [{ name: "Inserts", quantity: 8, item: "M3 insert" }, { name: "Soldering iron", item: "Soldering iron", reusable: true }, { name: "Shade filament", quantity: 100, unit: "g", item: "PETG white" }, { name: "Dimmer", item: null }],
    steps: [{ title: "Press the inserts", body: "At **230 °C**", minutes: 10, needs: ["Inserts", "Soldering iron", "Dimmer"] }, { title: "Mount the driver", minutes: 5 }, { title: "Drop the shade on", minutes: 1 }]
  });
};
/** The three answers only choose. Save at the bottom saves. */
const answer = async (user: TestApp["user"], name: RegExp): Promise<void> => {
  await user.click(await screen.findByRole("button", { name }));
  await user.click(screen.getByRole("button", { name: "Save" }));
};
const leaveAndComeBack = async (user: TestApp["user"]): Promise<void> => {
  const { pathname } = window.location;
  await user.click(screen.getByRole("button", { name: "Leave the build" }));
  await waitFor(() => expect(window.location.pathname).not.toBe(pathname));
  await act(async () => window.history.pushState(null, "", pathname));
};
const begun = async (run: TestApp["ai"], done = ["Press the inserts"]): Promise<void> => {
  await guide(run);
  await run("save_project", { project: "Lamp", steps: done.map((name) => ({ title: name, done: true })) });
};

afterEach(() => {
  localStorage.clear();
  Reflect.deleteProperty(navigator, "wakeLock");
});

describe("the plan of a build", () => {
  const step = (id: string, done: boolean, minutes: number | null = 1) => ({ id, done, minutes }) as Step;
  it("goes on to the next step that is not done, and at the end back to one that was skipped", () => {
    const steps = [step("a", false), step("b", true), step("c", false)];
    expect(stepAfter(steps, "a")?.id).toBe("c");
    expect(stepAfter(steps, "c")?.id).toBe("a");
    expect(stepAfter([step("a", true), step("b", false)], "b")).toBeNull();
    // Reading on from one that is done turns one page at a time.
    expect(stepAfter([step("a", true), step("b", true), step("c", false)], "a")?.id).toBe("b");
  });
  it("skips down the list only, past what is done", () => {
    const steps = [step("a", false), step("b", false), step("c", true), step("d", false)];
    expect(stepToSkipTo(steps, "b")?.id).toBe("d");
    expect(stepToSkipTo(steps, "d")).toBeNull();
  });
  it("adds up the time only when every step has one", () => {
    expect(minutesFor([step("a", true, 10), step("b", false, 5)])).toBe(15);
    expect(minutesFor([step("a", true, 10), step("b", false, null)])).toBeNull();
  });
});

describe("build mode", () => {
  it("starts with gathering the parts, place by place, and ticks them off", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: guide });
    await title("First, gather the parts");
    expect(screen.getByText("3 things to fetch from 2 places. 1 part is not here yet, but you can begin.")).toBeTruthy();
    const drawer = screen.getByRole("region", { name: "Drawer 4" });
    await user.click(within(drawer).getByRole("checkbox", { name: /M3 insert/u }));
    expect(await screen.findByText(/^2 things to fetch\./u)).toBeTruthy();
    expect((await lamp(ai)).needs[0]!.setAside).toBe(8);
    await user.click(screen.getByRole("button", { name: "Start building" }));
    await title("Press the inserts");
  });

  it("goes through the steps, saves each one, and takes the outcome, the parts and a note", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: (run) => begun(run) });
    // Someone who comes back carries on where they stopped.
    await title("Mount the driver");
    expect(screen.getByRole("button", { name: "Step 2 of 3" })).toBeTruthy();
    expect(screen.getByText("about 6 min left")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Done, next" }));
    await title("Drop the shade on");
    await waitFor(async () => expect(await doneSteps(ai)).toEqual([true, true, false]));
    // A finger that bounces does not skip a step.
    await user.click(screen.getByRole("button", { name: "Done, that was all" }));
    await title("Drop the shade on");
    await breathe();
    await user.click(screen.getByRole("button", { name: "Done, that was all" }));

    await title("How did the build come out?");
    // The answer only chooses. What it uses is there to be looked at, and one button at the bottom saves it all.
    expect(screen.queryByRole("button", { name: "Back to the project" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Good" }));
    expect((await lamp(ai)).runs).toEqual([]);
    await user.type(screen.getByLabelText("Anything worth remembering?"), "Warm the glue first");
    expect(within(screen.getByRole("group", { name: "Material 1" })).getByDisplayValue("M3 insert")).toBeTruthy();
    await user.type(screen.getByLabelText("Used"), "o");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Used"));
    await user.type(screen.getByLabelText("Used"), "{Backspace}");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await title("Well done");
    await waitFor(async () => {
      const { runs, needs } = await lamp(ai);
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({ process: "assemble", outcome: "good", status: "done", estimateMinutes: 16, stockTaken: true, note: "Warm the glue first" });
      // The filament went into the shade when it was printed, and the iron is still an iron.
      expect(runs[0]!.materials).toEqual([expect.objectContaining({ name: "M3 insert", amount: 8 })]);
      expect(needs[0]!.item!.quantity).toBe(12);
    });

    await user.click(screen.getByText("Taken out of stock"));
    await user.click(await screen.findByRole("button", { name: "Leave them in stock" }));
    expect(await screen.findByText("Still counted as in stock")).toBeTruthy();
    // Changing your mind changes the same run, in the form every print has.
    await user.click(screen.getByRole("button", { name: "Change the answer" }));
    const form = within(await screen.findByRole("dialog"));
    await user.click(form.getByRole("button", { name: "Usable" }));
    await user.click(form.getByRole("button", { name: "Save" }));
    await title("Built, with flaws");
    const [run, ...others] = (await lamp(ai)).runs;
    expect(others).toEqual([]);
    expect(run).toMatchObject({ outcome: "usable", note: "Warm the glue first", stockTaken: false });
    await user.click(screen.getByRole("button", { name: "Back to the project" }));
    await waitFor(() => expect(window.location.pathname).toBe("/projects/lamp"));
  });

  it("says once when the parts leave the stock", async () => {
    const { user } = await openApp("/projects/lamp/build", { seed: async (run) => {
      await guide(run);
      await run("save_project", { project: "Lamp", steps: [{ title: "Press the inserts", needs: ["Inserts"] }, { title: "Mount the driver", needs: ["Shade filament"] }] });
    } });
    await user.click(await screen.findByRole("button", { name: /^(?:All here, start|Start) building$/u }));
    await breathe();
    await user.click(await screen.findByRole("button", { name: "Done, next" }));
    expect(await screen.findByText("Parts come off your stock when the build is finished.")).toBeTruthy();
    await breathe();
    await user.click(await screen.findByRole("button", { name: "Done, next" }));
    await screen.findByText("Step 2 is done.");
    expect(screen.queryByText(/come off your stock/u)).toBeNull();
  });

  it("builds it once when Save is pressed twice, and stays to say so", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: (run) => begun(run, ["Press the inserts", "Mount the driver", "Drop the shade on"]) });
    await user.click(await screen.findByRole("button", { name: "Good" }));
    const form = document.querySelector("form")!;
    // A busy computer can need longer for this than a double click takes, so the clock stands still.
    const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now());
    try {
      act(() => {
        fireEvent.submit(form);
        fireEvent.submit(form);
      });
      // The second half of a double click lands on the button that took the place of Save.
      fireEvent.click(await screen.findByRole("button", { name: "Back to the project" }));
    } finally {
      clock.mockRestore();
    }
    await title("Well done");
    expect(window.location.pathname).toBe("/projects/lamp/build");
    const { runs, needs } = await lamp(ai);
    expect([runs.length, needs[0]!.item!.quantity]).toEqual([1, 12]);
  });

  it("takes all of it back in one press, also what it only let go", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: async (run) => {
      await begun(run, ["Press the inserts", "Mount the driver", "Drop the shade on"]);
      await run("save_project", { project: "Lamp", parts: [{ name: "Inserts", setAside: 8 }] });
    } });
    await title("How did the build come out?");
    await user.click(screen.getByText("What did it use?"));
    await user.click(screen.getByRole("button", { name: "Remove M3 insert" }));
    await answer(user, /^Good/u);
    await title("Well done");
    await waitFor(async () => expect((await lamp(ai)).needs[0]!.setAside).toBe(0));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await title("How did the build come out?");
    await waitFor(async () => expect(await lamp(ai)).toMatchObject({ runs: [], needs: [{ setAside: 8 }, {}, {}, {}] }));
  });

  it("asks in the same breath whether the version does its job", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: (run) => begun(run, ["Press the inserts", "Mount the driver"]) });
    await title("Drop the shade on");
    await user.click(screen.getByRole("button", { name: "Done, that was all" }));
    const usable = await screen.findByRole("button", { name: "Usable" });
    // Without an answer there is nothing to save, and the button says so.
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    await user.click(usable);
    await user.click(screen.getByLabelText("does not fit"));
    await user.click(within(screen.getByRole("group", { name: "Does v1 do its job?" })).getByRole("radio", { name: "Needs work" }));
    await user.type(screen.getByLabelText("What would you change next time?"), "A wider ring");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await title("Built, with flaws");
    const { runs, currentVersion, allVersions } = await lamp(ai);
    expect(runs[0]).toMatchObject({ outcome: "usable", problems: ["does not fit"], note: "A wider ring" });
    expect(currentVersion?.verdict).toBe("needs_work");
    expect(allVersions[0]!.learned).toBe("A wider ring");
  });

  it("puts what needs a count first, and says the rest once", async () => {
    const { user } = await openApp("/projects/lamp/build", { seed: async (run) => {
      await begun(run, ["Press the inserts", "Mount the driver", "Drop the shade on"]);
      await run("save_project", { project: "Lamp", parts: [{ name: "Inserts", setAside: 8 }] });
      await run("save_stock", { items: [{ item: "M3 insert", count: 3 }] });
    } });
    await title("How did the build come out?");
    await answer(user, /^Good/u);
    await title("Well done");
    const [link] = screen.getAllByRole("link", { name: "Count it" });
    expect(link!.closest("p")!.textContent).toMatch(/^This used 5\spcs more M3 insert than was on record\./u);
    expect(link!.getAttribute("href")).toBe("/stock/I-1");
    expect(screen.getAllByText(/M3 insert/u)).toHaveLength(2);
  });

  it("takes a step back that was marked by a press too many", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: (run) => begun(run) });
    await title("Mount the driver");
    await user.click(screen.getByRole("button", { name: "Done, next" }));
    await title("Drop the shade on");
    await waitFor(async () => expect(await doneSteps(ai)).toEqual([true, true, false]));
    expect(screen.getByText(/^Step 2 is done\./u)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await title("Mount the driver");
    await waitFor(async () => expect(await doneSteps(ai)).toEqual([true, false, false]));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("offers to skip a step whose part is not here, and stops when nothing else can be done", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: async (run) => {
      await begun(run);
      await run("save_project", { project: "Lamp", steps: [{ title: "Drop the shade on", needs: ["Dimmer"] }, { title: "Wire the dimmer", needs: ["Dimmer"] }] });
    } });
    await title("Mount the driver");
    await user.click(screen.getByRole("button", { name: "Done, next" }));
    await title("Drop the shade on");
    expect(screen.getByText("Dimmer: not in stock.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    await breathe();
    await user.click(screen.getByRole("button", { name: "Skip for now" }));
    await title("Wire the dimmer");
    await breathe();
    await user.click(screen.getByRole("button", { name: "Stop here for now" }));
    await waitFor(() => expect(window.location.pathname).toBe("/projects/lamp"));
    expect(await doneSteps(ai)).toEqual([true, true, false, false]);
  });

  it("comes back to the step that can be done, and says which one it passed over", async () => {
    const { user } = await openApp("/projects/lamp/build", { seed: async (run) => {
      await begun(run);
      await run("save_project", { project: "Lamp", steps: [{ title: "Mount the driver", needs: ["Dimmer"] }] });
    } });
    await title("Drop the shade on");
    // Holding a box with an open hole under the tap is what this is here to prevent.
    await user.click(screen.getByRole("button", { name: "Step 2 is not done: 1 part is missing." }));
    await title("Mount the driver");
    expect(screen.queryByRole("button", { name: /is not done/u })).toBeNull();
  });

  it("says how many of a part have come so far, and gives it the name it has on the shelf", async () => {
    await openApp("/projects/lamp/build", { seed: async (run) => {
      await begun(run);
      await run("save_project", { project: "Lamp", parts: [{ name: "Probes", quantity: 2, item: null }], steps: [{ title: "Mount the driver", needs: ["Probes", "Inserts"] }, { title: "Drop the shade on", needs: ["Probes"] }] });
      await run("save_order", { supplier: "Parts shop", lines: [{ name: "Soil sensor", quantity: 2, need: (await lamp(run)).needs.at(-1)!.id }] });
      const [order] = (await lamp(run)).orders;
      await run("save_order", { order: order!.id, received: [{ line: order!.lines[0]!.id, quantity: 1 }] });
      await run("save_stock", { items: [{ item: "Soil sensor", location: "Drawer 5" }] });
    } });
    await title("Mount the driver");
    expect(screen.getByText("Soil sensor: 1 of 2, the other is on its way.")).toBeTruthy();
    const list = within(screen.getByRole("list", { name: "Parts and tools for this step" }));
    // The one that came lies in a drawer.
    expect(list.getByText("1 of 2, the other is on its way")).toBeTruthy();
    expect(list.getByText("Drawer 5")).toBeTruthy();
    expect(list.getByText("for Probes")).toBeTruthy();
    // "M3 insert" says it all, so nothing is added to it.
    expect(list.getByText("M3 insert")).toBeTruthy();
    expect(list.queryByText("for Inserts")).toBeNull();
  });

  it("does not ask twice, and can start again from the parts", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", {
      seed: async (run) => {
        await begun(run, ["Press the inserts", "Mount the driver", "Drop the shade on"]);
        await run("save_project", { project: "Lamp", parts: [{ name: "Inserts", setAside: 8 }] });
        await run("save_run", { project: "Lamp", process: "assemble", outcome: "failed", note: "The cable was too short" });
      }
    });
    await title("Not this time");
    expect(screen.getByText("The cable was too short")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Build another one" }));
    await title("First, gather the parts");
    expect(await doneSteps(ai)).toEqual([false, false, false]);
    expect((await lamp(ai)).needs[0]!.setAside).toBe(0);
  });

  describe("a version that took some of its parts already", () => {
    /** Both the board and four of the inserts went in when a first try was put together. Then one more step came. */
    const tried = async (run: TestApp["ai"]): Promise<void> => {
      await run("save_stock", { items: [{ name: "M3 insert", count: 20, location: "Drawer 4" }, { name: "Pump", count: 2, location: "Shelf B" }, { name: "Feet", count: 4, location: "Box C" }] });
      await run("save_project", {
        name: "Lamp", parts: [{ name: "Inserts", quantity: 10, item: "M3 insert" }, { name: "Pump", item: "Pump" }, { name: "Feet", quantity: 4, item: "Feet" }],
        steps: [{ title: "Press the inserts" }, { title: "Fit the pump", needs: ["Pump"] }, { title: "Add the feet" }]
      });
      await run("save_run", { project: "Lamp", process: "assemble", title: "First try", outcome: "good", materials: [{ item: "M3 insert", amount: 4 }, { item: "Pump", amount: 1 }] });
      await run("save_project", { project: "Lamp", steps: [{ title: "Press the inserts", done: true }, { title: "Fit the pump", done: true }] });
    };
    const left = async (ai: TestApp["ai"]): Promise<(number | null)[]> => (await ai("find_stock", { queries: ["M3 insert", "Pump", "Feet"] })).results.map((found) => found.items[0]!.quantity);

    it("takes only what is still missing in it", async () => {
      const { ai, user } = await openApp("/projects/lamp/build", { seed: tried });
      expect(await left(ai)).toEqual([16, 1, 4]);
      await title("Add the feet");
      await user.click(screen.getByRole("button", { name: "Done, that was all" }));
      await title("How did the build come out?");
      await answer(user, /^Good/u);
      await title("Well done");
      await waitFor(async () => expect(await left(ai)).toEqual([10, 1, 0]));
      expect((await lamp(ai)).runs[0]!.materials.map((use) => [use.name, use.amount])).toEqual([["M3 insert", 6], ["Feet", 4]]);
    });

    it("still asks when the rest was built on another device", async () => {
      await openApp("/projects/lamp/build", { seed: async (run) => {
        await tried(run);
        await later();
        await run("save_project", { project: "Lamp", steps: [{ title: "Add the feet", done: true }] });
      } });
      await title("How did the build come out?");
    });

    it("does not fetch it a second time", async () => {
      const { user } = await openApp("/projects/lamp/build", { seed: tried });
      await title("Add the feet");
      await user.click(screen.getByRole("button", { name: "Step 3 of 3" }));
      await user.click(await screen.findByRole("button", { name: /Gather the parts/u }));
      await title("First, gather the parts");
      expect(screen.getByText("2 things to fetch from 2 places.")).toBeTruthy();
      expect(screen.getByText("6 pcs")).toBeTruthy();
      expect(screen.queryByText("Pump")).toBeNull();
    });

    it("does not ask how it came out once more when the guide changes afterwards", async () => {
      const { ai, user } = await openApp("/projects/lamp/build", { seed: async (run) => {
        await tried(run);
        await run("save_project", { project: "Lamp", steps: [{ title: "Add the feet", done: true }] });
        await run("save_run", { project: "Lamp", process: "assemble", outcome: "good", materials: [{ item: "M3 insert", amount: 6 }, { item: "Feet", amount: 4 }] });
        await later();
        // Better words for every step, and one that nobody thought of.
        await run("save_project", { project: "Lamp", steps: [{ title: "Press the inserts", body: "At 230 °C" }, { title: "Fit the pump", body: "Barbs up" }, { title: "Add the feet", body: "Peel them first" }, { title: "Oil the axle" }] });
      } });
      await title("Oil the axle");
      await user.click(screen.getByRole("button", { name: "Done, that was all" }));
      await title("Well done");
      expect((await lamp(ai)).runs).toHaveLength(2);
      expect(await left(ai)).toEqual([10, 1, 0]);
    });

    it("takes everything again for another one, also after a break", async () => {
      const { ai, user } = await openApp("/projects/lamp/build", { seed: async (run) => {
        await tried(run);
        await run("save_stock", { items: [{ item: "Feet", count: 9 }, { item: "Pump", count: 1 }] });
        await run("save_project", { project: "Lamp", steps: [{ title: "Add the feet", done: true }] });
        await run("save_run", { project: "Lamp", process: "assemble", outcome: "good", materials: [{ item: "M3 insert", amount: 6 }, { item: "Feet", amount: 4 }] });
      } });
      await title("Well done");
      await user.click(screen.getByRole("button", { name: "Build another one" }));
      await title("First, gather the parts");
      expect(screen.getByText("10 pcs")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Start building" }));
      await title("Press the inserts");
      await leaveAndComeBack(user);
      for (const [name, done] of [["Press the inserts", "Done, next"], ["Fit the pump", "Done, next"], ["Add the feet", "Done, that was all"]] as const) {
        await title(name);
        await user.click(screen.getByRole("button", { name: done }));
        await breathe();
      }
      await title("How did the build come out?");
      await waitFor(async () => expect(await doneSteps(ai)).toEqual([true, true, true]));
      await leaveAndComeBack(user);
      await title("How did the build come out?");
      await answer(user, /^Good/u);
      await title("Well done");
      await waitFor(async () => expect(await left(ai)).toEqual([0, 0, 1]));
    });
  });

  it("takes everything again when somebody starts over on the page with the steps", async () => {
    const { user } = await openApp("/projects/lamp/steps", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "Pump", count: 3, location: "Shelf B" }] });
      await run("save_project", { name: "Lamp", stage: "make", parts: [{ name: "Pump", quantity: 1, item: "Pump" }], steps: [{ title: "Fit the pump", done: true }] });
      await run("save_run", { project: "Lamp", process: "assemble", outcome: "good", materials: [{ item: "Pump", amount: 1 }] });
    } });
    await user.click(await screen.findByRole("button", { name: "Start over" }));
    await user.click(await screen.findByRole("link", { name: "Build it" }));
    await title("First, gather the parts");
    expect(screen.getByText("Shelf B")).toBeTruthy();
  });

  it("opens where somebody stopped, and goes on to what is not done", async () => {
    const { user } = await openApp("/projects/lamp/build", { seed: async (run) => {
      await guide(run);
      await run("save_project", { project: "Lamp", steps: [{ title: "Press the inserts", done: true }, { title: "Drop the shade on", done: true }, { title: "Hang it up" }, { title: "Plug it in" }] });
    } });
    await title("Mount the driver");
    await user.click(screen.getByRole("button", { name: "Step 2 of 5" }));
    await user.click(await screen.findByRole("button", { name: /Plug it in/u }));
    await title("Plug it in");
    await leaveAndComeBack(user);
    await title("Plug it in");
    await user.click(screen.getByRole("button", { name: "Steps 2 and 4 are not done." }));
    await title("Mount the driver");
    await user.click(screen.getByRole("button", { name: "Done, on to step 4" }));
    await title("Hang it up");
  });

  it("moves with the arrow keys and a page turner, and never while a list is open", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: (run) => begun(run) });
    await title("Mount the driver");
    await user.keyboard("{ArrowLeft}");
    await title("Press the inserts");
    expect(within(screen.getByRole("list", { name: "Parts and tools for this step" })).getByText("Drawer 4")).toBeTruthy();
    expect(screen.getByText("To buy")).toBeTruthy();
    await user.keyboard("{PageDown}");
    await title("Mount the driver");
    await breathe();
    await user.keyboard("{ArrowRight}");
    await title("Drop the shade on");
    await waitFor(async () => expect(await doneSteps(ai)).toEqual([true, true, false]));

    await user.click(screen.getByRole("button", { name: "Step 3 of 3" }));
    const list = await screen.findByRole("dialog", { name: "Lamp" });
    await breathe();
    within(list).getByRole("button", { name: /Gather the parts/u }).focus();
    await user.keyboard("{ArrowRight}");
    expect(await doneSteps(ai)).toEqual([true, true, false]);
    await user.click(within(list).getByRole("button", { name: /Gather the parts/u }));
    await title("First, gather the parts");
  });

  it("follows a finger sideways, and lets a scrolling one go", async () => {
    await openApp("/projects/lamp/build", { seed: (run) => begun(run) });
    const heading = await title("Mount the driver");
    const swipe = (across: number, down: number): void => {
      const at = (x: number, y: number) => ({ pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 200 + x, clientY: 300 + y });
      const target = screen.getByRole("heading", { level: 1 });
      fireEvent.pointerDown(target, at(0, 0));
      fireEvent.pointerMove(target, at(across / 2, down / 2));
      fireEvent.pointerMove(target, at(across, down));
      fireEvent.pointerUp(target, at(across, down));
    };
    swipe(-20, 0);
    swipe(-200, 180);
    expect(screen.getByRole("heading", { level: 1 })).toBe(heading);
    swipe(200, 10);
    await title("Press the inserts");
    swipe(-200, 10);
    await title("Mount the driver");
  });

  it("goes on when the workshop cannot be reached, and saves the step as soon as it can", async () => {
    let offline = false;
    const { ai, user } = await openApp("/projects/lamp/build", {
      seed: (run) => begun(run),
      respond: (path) => {
        if (offline && path.endsWith("/save_project")) throw new TypeError("offline");
        return undefined;
      }
    });
    await title("Mount the driver");
    offline = true;
    await user.click(screen.getByRole("button", { name: "Done, next" }));
    await title("Drop the shade on");
    expect(await screen.findByText("Not saved yet")).toBeTruthy();
    expect(screen.getByRole("img", { name: "2 of 3 steps done" })).toBeTruthy();
    expect(await doneSteps(ai)).toEqual([true, false, false]);
    offline = false;
    await waitFor(async () => expect(await doneSteps(ai)).toEqual([true, true, false]), { timeout: 3000 });
    await waitFor(() => expect(screen.queryByText("Not saved yet")).toBeNull());
  });

  it("opens a done step again, and leads back to it at the end", async () => {
    const { ai, user } = await openApp("/projects/lamp/build", { seed: (run) => begun(run, ["Press the inserts", "Mount the driver"]) });
    await title("Drop the shade on");
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(await screen.findByRole("button", { name: "Not done after all" }));
    await waitFor(async () => expect(await doneSteps(ai)).toEqual([true, false, false]));
    await user.click(screen.getByRole("button", { name: "Step 2 of 3" }));
    await user.click(await screen.findByRole("button", { name: /Drop the shade on/u }));
    await user.click(await screen.findByRole("button", { name: "Done, back to step 2" }));
    await title("Mount the driver");
  });

  it("follows along when the guide is rewritten meanwhile", async () => {
    const { ai } = await openApp("/projects/lamp/build", { seed: (run) => begun(run) });
    await title("Mount the driver");
    await ai("remove", { id: "G-2" });
    await act(() => queryClient.invalidateQueries());
    await title("Drop the shade on");
    expect(screen.getByRole("button", { name: "Step 2 of 2" })).toBeTruthy();
  });

  it("keeps the screen on, again after a break, and lets go at the end", async () => {
    const release = vi.fn();
    const request = vi.fn(async () => ({ released: false, release }));
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
    const { user } = await openApp("/projects/lamp/build", { seed: (run) => begun(run) });
    await title("Mount the driver");
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/lets the screen go dark/u)).toBeNull();
    // The browser drops it while another tab is in front.
    (await request.mock.results[0]!.value).released = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Leave the build" }));
    await waitFor(() => expect(release).toHaveBeenCalled());
  });

  it("says so when the screen cannot be kept on", async () => {
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async () => { throw new Error("low battery"); } } });
    const { user } = await openApp("/projects/lamp/build", { seed: guide });
    await user.click(await title("First, gather the parts"));
    expect(await screen.findByText(/^This browser lets the screen go dark/u)).toBeTruthy();
  });

  it("sends somebody without steps, or with a wrong address, the right way", async () => {
    await openApp("/projects/clip/build", { seed: (run) => run("save_project", { name: "Clip" }) });
    expect((await screen.findByRole("link", { name: "Write the steps" })).getAttribute("href")).toBe("/projects/clip/steps");
    await act(async () => {
      window.history.pushState(null, "", "/projects/nothing/build");
    });
    expect(await screen.findByRole("heading", { name: "Not here" })).toBeTruthy();
  });
});
