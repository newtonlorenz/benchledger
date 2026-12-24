import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openApp } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";

const start = async (run: TestApp["ai"], ...names: string[]): Promise<void> => {
  for (const name of names) await run("save_project", { name, stage: "make" });
};
const shelf = (name: string): HTMLElement => screen.getByRole("region", { name });

describe("the list of projects", () => {
  it("starts the first project with nothing but a name and opens it", async () => {
    const { ai, user } = await openApp("/projects");
    expect(await screen.findByRole("heading", { name: "No projects yet" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.type(await screen.findByLabelText("What are you making?"), "Coat hook{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Coat hook" })).toBeTruthy();
    expect(window.location.pathname).toBe("/projects/coat-hook");
    expect(await ai("get_project", { project: "coat-hook" })).toMatchObject({ name: "Coat hook", stage: "idea", goal: null });
  });

  it("offers the project that already has the name instead of making a second one", async () => {
    const { user, sent } = await openApp("/projects", { seed: (run) => start(run, "Lamp") });
    await user.click(await screen.findByRole("button", { name: "New project" }));
    await user.type(await screen.findByLabelText("What are you making?"), "lamp{Enter}");
    await user.click(await screen.findByRole("link", { name: "Open it" }));
    expect(window.location.pathname).toBe("/projects/lamp");
    expect(sent.some(([op]) => op === "save_project")).toBe(false);
  });

  it("keeps the shelves apart and says how much waits for you", async () => {
    await openApp("/projects", {
      seed: async (run) => {
        await start(run, "Lamp");
        await run("save_project", { name: "Birdhouse" });
        await run("save_project", { name: "Tray", stage: "done" });
        await run("ask_maker", { project: "Lamp", questions: [{ title: "Which colour?" }] });
      }
    });
    expect(await screen.findByText("Lamp is waiting for you.")).toBeTruthy();
    expect(within(shelf("On the go")).getByText("1 for you")).toBeTruthy();
    expect(within(shelf("Ideas")).getByText("Birdhouse")).toBeTruthy();
    expect(within(shelf("Finished")).getByText("Tray")).toBeTruthy();
    // Four are quicker to look at than to filter.
    expect(screen.queryByRole("searchbox", { name: "Filter projects" })).toBeNull();
  });

  it("says on each card what comes next, and nothing old about what is finished", async () => {
    await openApp("/projects", {
      seed: async (run) => {
        await run("save_project", { name: "Lamp", stage: "make", where: "Waits for the shade." });
        await run("save_run", { project: "Lamp", title: "Shade", process: "print", status: "running" });
        await run("save_project", { name: "Hook", stage: "source", where: "Nearly there.", parts: [{ name: "Wall screw" }] });
        await run("save_project", { name: "Tray", stage: "done", where: "Sand the edges next." });
      }
    });
    expect(await screen.findByText("v1 is printing.")).toBeTruthy();
    expect(screen.getByText("1 part to buy.")).toBeTruthy();
    expect(within(shelf("Finished")).getByText("Finished.")).toBeTruthy();
    for (const old of [/Waits for/u, /Nearly/u, /Sand the edges/u]) expect(screen.queryByText(old)).toBeNull();
  });

  it("filters a long list and finds what was archived too", async () => {
    const names = ["Lamp", "Jig", "Node", "Planter", "Hook", "Tray", "Box", "Stand"];
    const { user } = await openApp("/projects", {
      seed: async (run) => {
        await start(run, ...names, "Kite");
        await run("save_project", { project: "Kite", archived: true });
      }
    });
    const filter = await screen.findByRole("searchbox", { name: "Filter projects" });
    await user.type(filter, "pla");
    await waitFor(() => expect(within(shelf("On the go")).getAllByRole("listitem")).toHaveLength(1));
    expect(window.location.search).toBe("?q=pla");

    await user.clear(filter);
    await user.type(filter, "kite");
    await user.click(await screen.findByRole("button", { name: "Show 1 archived" }));
    expect(within(shelf("Archived")).getByText("Kite")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Hide archived" }));
    await user.click(screen.getByRole("button", { name: "Clear the filter" }));
    expect(within(shelf("On the go")).getAllByRole("listitem")).toHaveLength(names.length);
  });

  it("shows a long shelf a part at a time", async () => {
    const { user } = await openApp("/projects", { seed: (run) => start(run, ...Array.from({ length: 27 }, (_, at) => `Project ${at + 1}`)) });
    await user.click(await screen.findByRole("button", { name: "Show 3 more" }));
    expect(within(shelf("On the go")).getAllByRole("listitem")).toHaveLength(27);
  });

  it("says what is true when everything is archived", async () => {
    const { user } = await openApp("/projects", {
      seed: async (run) => {
        await start(run, "Lamp");
        await run("save_project", { project: "Lamp", archived: true });
      }
    });
    expect(await screen.findByRole("heading", { name: "Everything is archived" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show 1 archived" }));
    expect(within(shelf("Archived")).getByText("Lamp")).toBeTruthy();
  });
});
