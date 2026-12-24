import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openApp } from "./testing/app.js";
import type { TestApp } from "./testing/app.js";

const here = (): string => window.location.pathname + window.location.search;
const workshop = async (run: TestApp["ai"]): Promise<void> => {
  await run("save_stock", { items: [{ name: "Small printer", kind: "machine" }] });
  await run("save_project", { name: "Lamp", stage: "make", checks: [{ name: "No hum" }, { name: "Collar fits" }], tasks: [{ title: "Redraw the collar" }, { title: "Measure the lamp", who: "you" }] });
  await run("save_run", { title: "Cable clips", process: "print", machine: "Small printer", status: "done", outcome: "good" });
  await run("save_run", { title: "Glue test", process: "other", status: "done", outcome: "good" });
  await run("save_run", { title: "Shade", project: "Lamp", process: "print", status: "done", outcome: "good" });
  await run("ask_maker", { questions: [{ title: "Which drawer are the springs in?", answer: "text" }] });
};

describe("a code from a label, a chat or a link", () => {
  it.each([
    ["a run on a machine", "R-1", "/machines/I-1?run=R-1", "Cable clips"],
    ["a run without a machine", "R-2", "/machines/what-worked?run=R-2", "Glue test"],
    ["a run of a project", "R-3", "/projects/lamp/runs/R-3", "Shade"]
  ])("opens %s", async (_, id, address, title) => {
    await openApp(`/go/${id}`, { seed: workshop });
    await waitFor(() => expect(here()).toBe(address));
    expect(await within(await screen.findByRole("main")).findByRole("heading", { name: title })).toBeTruthy();
  });

  it("opens a lesson that belongs to no project where lessons are kept", async () => {
    await openApp("/go/N-1", { seed: (run) => run("add_notes", { notes: [{ title: "Dry the PETG overnight", type: "lesson" }] }) });
    await waitFor(() => expect(here()).toBe("/machines/what-worked?note=N-1"));
    expect(await screen.findByRole("heading", { name: "Dry the PETG overnight" })).toBeTruthy();
  });

  it.each([
    ["a task for an assistant", "T-1", "/projects/lamp/tasks/T-1", "Redraw the collar"],
    ["a task for you", "T-2", "/projects/lamp/tasks/T-2", "Measure the lamp"],
    ["a check", "C-2", "/projects/lamp/checks/C-2", "Collar fits"],
    ["a question without a project", "T-3", "/?task=T-3", "Which drawer are the springs in?"]
  ])("points at %s", async (_, id, address, title) => {
    await openApp(`/go/${id}`, { seed: workshop });
    await waitFor(() => expect(here()).toBe(address));
    await waitFor(() => {
      const marked = [...document.querySelectorAll("main li[aria-current=true]")];
      expect(marked).toHaveLength(1);
      expect(marked[0]!.textContent).toContain(title);
    });
  });

  it("says so when the projects cannot be read, and does not wait for ever", async () => {
    const respond = (path: string) => (path === "/api/ops/list_projects" ? Response.json({ ok: false, error: { code: "forbidden", message: "Sign in again." } }, { status: 403 }) : undefined);
    await openApp("/go/R-3", { seed: workshop, respond });
    expect(await within(await screen.findByRole("main")).findByText("Sign in again.")).toBeTruthy();
  });
});

describe("counting", () => {
  it("takes the whole screen and has one way back", async () => {
    const { user } = await openApp("/stock/count", { seed: (run) => run("save_stock", { items: [{ name: "M3 inserts", count: 20, location: "Drawer 1" }] }) });
    expect(await screen.findByRole("heading", { level: 1, name: "Count stock" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.getAllByRole("main")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Stop counting" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Stock" })).toBeTruthy();
    expect(screen.getAllByRole("navigation", { name: "Main" })).not.toHaveLength(0);
  });
});
