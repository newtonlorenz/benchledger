import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { openApp } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";

beforeEach(() => localStorage.removeItem("benchledger-opened"));

const workshop = async (run: TestApp["ai"]): Promise<void> => {
  await run("save_project", { name: "Bike light mount", stage: "make", parts: [{ name: "M3 nuts", quantity: 2 }] });
  await run("save_project", { name: "Lamp" });
  await run("save_stock", { items: [{ name: "M3 nyloc nuts", count: 60, location: "Drawer 2" }, { name: "Label clips for a drawer", count: 24, location: "Shelf B" }, { name: "Superglue", location: "Drawer 2" }, { name: "Small printer", kind: "machine" }] });
  await run("add_notes", { notes: [{ title: "Dry the PETG overnight", type: "lesson" }] });
};
const here = (): string => window.location.pathname + window.location.search;
const options = (): (string | null)[] => screen.queryAllByRole("option").map((option) => option.textContent);

async function look(words: string, path = "/"): Promise<TestApp> {
  const app = await openApp(path, { seed: workshop });
  await app.user.click((await screen.findAllByRole("button", { name: /^Search/u }))[0]!);
  if (words) await app.user.type(screen.getByRole("combobox", { name: "Search everything" }), words);
  return app;
}

describe("the search", () => {
  it("opens with a key, but not over a form that is open", async () => {
    const { user } = await openApp("/", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Add" }));
    await user.click(await screen.findByRole("button", { name: /^Something to do/u }));
    await user.type(await screen.findByRole("textbox", { name: "What needs doing?" }), "Sand it");
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("combobox", { name: "Search everything" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("combobox", { name: "Search everything" })).toBeTruthy();
  });

  it("shows a place before the things that only sound like it, and opens it", async () => {
    const { user } = await look("drawer 2");
    await waitFor(() => expect(options()[0]).toBe("Drawer 22 things"));
    expect(options().join()).not.toMatch(/to stock/u);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(here()).toBe("/stock?place=Drawer%202"));
  });

  it("says how many there are and where, and which project needs a part", async () => {
    await look("m3");
    await waitFor(() => expect(options()).toEqual(expect.arrayContaining(["M3 nyloc nuts60 pcs, Drawer 2", "M3 nutsNeeded for Bike light mount"])));
  });

  it("leaves out what only shares a number or a unit, and says what has no place yet", async () => {
    const { user } = await openApp("/", { seed: (run) => run("save_stock", { items: [{ name: "Allen key", count: 3 }, { name: "Drill bit 2.5 mm", count: 1, location: "Drawer 1" }, { name: "Hex key set", count: 1 }] }) });
    await user.click((await screen.findAllByRole("button", { name: /^Search/u }))[0]!);
    await user.type(screen.getByRole("combobox", { name: "Search everything" }), "2.5 mm hex key");
    await waitFor(() => expect(options()).toContain("Hex key set1 pc, no place yet"));
    expect(options().join()).not.toContain("Drill bit");
  });

  it("says that what it shows only comes close when nothing is called that", async () => {
    const { user } = await look("steel nuts");
    expect(await screen.findByText("Nothing is called that. Is it one of these?")).toBeTruthy();
    expect(options()).toEqual(expect.arrayContaining(["M3 nyloc nuts60 pcs, Drawer 2"]));
    await user.clear(screen.getByRole("combobox", { name: "Search everything" }));
    await user.type(screen.getByRole("combobox", { name: "Search everything" }), "nyloc");
    await waitFor(() => expect(screen.queryByText("Nothing is called that. Is it one of these?")).toBeNull());
  });

  it("goes to the thing, with the keyboard on it", async () => {
    const { user } = await look("dry the petg");
    await user.click(await screen.findByRole("option", { name: /Dry the PETG/u }));
    await waitFor(() => expect(here()).toBe("/machines/what-worked?note=N-1"));
    await waitFor(() => expect(document.activeElement?.textContent).toContain("Dry the PETG overnight"));
  });

  it("offers to write down what is not here yet", async () => {
    const { ai, user } = await look("servo horn");
    expect(await screen.findByText('Nothing here is called "servo horn".')).toBeTruthy();
    expect(options()).toEqual(['Add "servo horn" to stock', 'Put "servo horn" on the shopping list', "Removed by mistake? Look in All changes"]);
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(async () => expect((await ai("get_shopping", {})).toBuy).toContainEqual(expect.objectContaining({ name: "servo horn", quantity: 1 })));
  });

  it("shows the way to what was removed, and only when nothing is called that", async () => {
    const { ai, user } = await look("");
    await ai("remove", { id: "I-3" });
    await user.type(screen.getByRole("combobox", { name: "Search everything" }), "superglue");
    await user.click(await screen.findByRole("option", { name: "Removed by mistake? Look in All changes" }));
    await waitFor(() => expect(here()).toBe("/activity"));
    expect((await screen.findAllByText(/Superglue/u)).length).toBeGreaterThan(0);
  });

  it("begins with what was opened last on this device", async () => {
    await look("", "/projects/lamp");
    await waitFor(() => expect(options()).toEqual(["LampProject, idea", "Bike light mountProject, making"]));
    const under = (heading: string): (string | null)[] => within(screen.getByRole("group", { name: heading })).getAllByRole("option").map((option) => option.textContent);
    expect(under("Opened lately")).toEqual(["LampProject, idea"]);
    expect(under("Projects")).toEqual(["Bike light mountProject, making"]);
  });

  it("does not say that somebody new here opened anything", async () => {
    await look("");
    await waitFor(() => expect(options()).toHaveLength(2));
    expect(screen.getAllByRole("group").map((group) => group.getAttribute("aria-label"))).toEqual(["Projects"]);
  });
});
