import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openApp } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";

const lamp = async (run: TestApp["ai"]): Promise<void> => void (await run("save_project", { name: "Lamp" }));

describe("adding from anywhere", () => {
  it("asks in plain words, one line each, and stands aside for the form", async () => {
    const { user } = await openApp("/", { seed: lamp });
    await user.click(await screen.findByRole("button", { name: "Add" }));
    const sheet = within(await screen.findByRole("dialog", { name: "What do you want to add?" }));
    expect(sheet.getAllByRole("listitem").map((row) => row.querySelector("b")?.textContent)).toEqual(["Something I own", "Something I used", "Photo or file", "Note or lesson", "Something to do", "Print or job", "Something I ordered", "Project", "Machine"]);
    await user.click(sheet.getByRole("button", { name: /^Project/u }));
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect(screen.queryByRole("dialog", { name: "What do you want to add?" })).toBeNull();
  });

  it("leads to the list to say what was used, where a press on an amount takes away from it", async () => {
    const { ai, user } = await openApp("/", { seed: (run) => run("save_stock", { items: [{ name: "Wood glue", count: 3 }, { name: "M3 nut", count: 80 }] }) });
    await user.click(await screen.findByRole("button", { name: "Add" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Something I used/u }));
    expect(await screen.findByText("What did you use? Tap its amount.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Search stock" })));
    await user.keyboard("glue");
    await waitFor(() => expect(screen.queryByRole("link", { name: "M3 nut" })).toBeNull());
    await user.click(screen.getByRole("button", { name: /^Wood glue: 3/u }));
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Used" }).checked).toBe(true);
    await user.keyboard("1{Enter}");
    await waitFor(async () => expect((await ai("find_stock", { queries: ["Wood glue"] })).results[0]!.items[0]).toMatchObject({ quantity: 2 }));
  });

  it("puts what is added on the page of a project into that project", async () => {
    const { ai, user } = await openApp("/projects/lamp", { seed: lamp });
    await screen.findByRole("heading", { level: 1, name: "Lamp" });
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.click(await screen.findByRole("button", { name: /^Something to do/u }));
    const form = within(await screen.findByRole("dialog"));
    await user.type(form.getAllByRole("textbox")[0]!, "Sand the shade{Enter}");
    await waitFor(async () => expect((await ai("get_project", { project: "Lamp" })).tasks).toContainEqual(expect.objectContaining({ title: "Sand the shade" })));
  });
});
