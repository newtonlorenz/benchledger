import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { openApp, pick } from "../testing/app.js";

it("adds something to do and corrects it, and names it each time", async () => {
  const { ai, user } = await openApp("/projects/lamp", { seed: (run) => run("save_project", { name: "Lamp", stage: "make" }) });
  await user.click(await screen.findByRole("button", { name: "Add" }));
  await user.click(screen.getByRole("button", { name: /^Something to do/u }));
  const adding = within(await screen.findByRole("dialog", { name: "Something to do" }));
  await user.type(adding.getByLabelText("What needs doing?"), "Buy silicone");
  await user.click(adding.getByRole("button", { name: "Add task" }));
  expect(await screen.findByText("On your list: Buy silicone")).toBeTruthy();
  // It was started from the page of the lamp, so it belongs to the lamp.
  expect((await ai("get_project", { project: "Lamp" })).tasks[0]).toMatchObject({ title: "Buy silicone", who: "you" });

  await pick({ user }, "More for Buy silicone", "Edit");
  const editing = within(await screen.findByRole("dialog", { name: "Edit task" }));
  await user.click(editing.getByRole("radio", { name: "An assistant" }));
  await user.click(editing.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Saved: Buy silicone")).toBeTruthy();
  await waitFor(async () => expect((await ai("get_project", { project: "Lamp" })).tasks[0]!.who).toBe("agent"));
});

it("does not lose what was typed when somebody presses beside the form", async () => {
  const { user } = await openApp("/");
  await pick({ user }, "Add something", "Something to do");
  const task = await screen.findByRole("dialog", { name: "Something to do" });
  await user.type(within(task).getByLabelText("Details"), "The long one");
  fireEvent.pointerDown(task);
  expect(within(task).getByLabelText<HTMLTextAreaElement>("Details").value).toBe("The long one");
  await user.click(within(task).getByRole("button", { name: "Cancel" }));

  await pick({ user }, "Add something", "Note or lesson");
  const note = await screen.findByRole("dialog", { name: "Write it down" });
  await user.click(within(note).getByRole("radio", { name: "Measurement" }));
  await user.type(within(note).getByLabelText("How much?"), "42.4 mm");
  fireEvent.pointerDown(note);
  expect(within(note).getByLabelText<HTMLInputElement>("How much?").value).toBe("42.4 mm");
});
