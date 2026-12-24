import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TestApp } from "../../testing/app.js";
import { openApp } from "../../testing/app.js";

const stand = (run: TestApp["ai"]): Promise<unknown> => run("save_project", { name: "Stand", goal: "Holds the headphones", checks: [{ name: "Axle fits", expected: "8 mm", measured: "8.1" }] });

describe("the checks of a version", () => {
  it("keeps what was typed when somebody presses beside the form", async () => {
    const { ai, user } = await openApp("/projects/stand", { seed: stand });
    await user.click(await screen.findByRole("button", { name: "Add a check" }));
    await user.type(await screen.findByLabelText("What must be true?"), "Holds for a day");
    fireEvent.pointerDown(screen.getByRole("dialog"));
    await user.click(screen.getByRole("button", { name: "Add check" }));
    await waitFor(async () => expect((await ai("get_project", { project: "Stand" })).checks.map((check) => check.name)).toEqual(["Axle fits", "Holds for a day"]));
  });

  it("says how it came out, not only that it is saved", async () => {
    const { user } = await openApp("/projects/stand", { seed: stand });
    const field = await screen.findByLabelText("Measured: Axle fits");
    await user.clear(field);
    await user.type(field, "0.8 mm gap");
    await user.click(screen.getByRole("button", { name: "Fail: Axle fits" }));
    expect(await screen.findByText("Axle fits: failed, 0.8 mm gap")).toBeTruthy();
  });

  it("says in words that a measurement is gone", async () => {
    const { user } = await openApp("/projects/stand", { seed: stand });
    const field = await screen.findByLabelText("Measured: Axle fits");
    await user.clear(field);
    await user.type(field, "{Enter}");
    expect(await screen.findByText("Axle fits: no measurement now")).toBeTruthy();
    await user.type(await screen.findByLabelText("Measured: Axle fits"), "8.0{Enter}");
    expect(await screen.findByText("Axle fits: measured 8.0")).toBeTruthy();
  });
});
