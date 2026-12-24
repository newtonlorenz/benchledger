import { useState } from "react";
import type { ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { fillGapsInJsdom, openApp } from "../testing/app.js";
import { Dialog, useKeptFocus } from "./index.js";

beforeEach(fillGapsInJsdom);

function Screen({ children }: { children: ReactNode }) {
  useKeptFocus();
  return <main id="main" tabIndex={-1}>{children}</main>;
}

/** A list whose rows go away when they are answered. */
function Queue({ marked = false }: { marked?: boolean }) {
  const [left, setLeft] = useState(["one", "two", "three"]);
  return (
    <Screen>
      <ul>{left.map((name) => <li key={name}><b>{name}</b><button type="button" onClick={() => setLeft(left.filter((other) => other !== name))}>Yes to {name}</button></li>)}</ul>
      {marked && <h2 data-takes-focus>Next step</h2>}
      <p>The rest</p>
    </Screen>
  );
}
const press = async (name: string): Promise<void> => {
  screen.getByRole("button", { name }).focus();
  await userEvent.keyboard("{Enter}");
};
const focusIsOn = (text: string) => waitFor(() => expect(document.activeElement?.textContent).toContain(text));

describe("when the thing with the focus goes away", () => {
  it("goes to the row that stands there now, then to the one before, then to what is around", async () => {
    render(<Queue />);
    await press("Yes to two");
    await focusIsOn("three");
    expect(document.activeElement!.tagName).toBe("LI");
    await press("Yes to three");
    await focusIsOn("one");
    await press("Yes to one");
    await waitFor(() => expect(document.activeElement!.tagName).toBe("UL"));
    // From there the next Tab goes on in the page, and the list is no stop of its own afterwards.
    (document.activeElement as HTMLElement).blur();
    expect(document.querySelector("ul")!.hasAttribute("tabindex")).toBe(false);
  });

  it("goes to the place that asks for it", async () => {
    render(<Queue marked />);
    await press("Yes to one");
    await focusIsOn("Next step");
  });

  it("goes to what took its place in the same row", async () => {
    function Row() {
      const [done, setDone] = useState(false);
      return <Screen><b>Tape</b>{done ? <a href="/shopping">On the list</a> : <button type="button" onClick={() => setDone(true)}>Put it on the list</button>}<i>2 pcs</i></Screen>;
    }
    render(<Row />);
    await press("Put it on the list");
    await focusIsOn("On the list");
  });

  it("leaves somebody alone who pressed on an empty spot", async () => {
    const { rerender } = render(<Screen><button type="button">Old</button></Screen>);
    screen.getByRole("button", { name: "Old" }).focus();
    await userEvent.click(document.body);
    rerender(<Screen><p>New</p></Screen>);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).toBe(document.body);
  });

  it("goes on in the list when the row that opened a dialog is gone", async () => {
    function List() {
      const [left, setLeft] = useState(["one", "two"]);
      const [open, setOpen] = useState<string | null>(null);
      return (
        <Screen>
          <ul>{left.map((name) => <li key={name}><button type="button" onClick={() => setOpen(name)}>Edit {name}</button></li>)}</ul>
          <Dialog open={open !== null} onClose={() => setOpen(null)} title="Edit"><button type="button" onClick={() => { setLeft(left.filter((name) => name !== open)); setOpen(null); }}>Remove</button></Dialog>
        </Screen>
      );
    }
    render(<List />);
    await press("Edit one");
    await press("Remove");
    await focusIsOn("Edit two");
  });
});

describe("the focus in the app", () => {
  it("goes into the page that a link opens", async () => {
    await openApp("/projects", { seed: (run) => run("save_project", { name: "Lamp" }) });
    const main = await screen.findByRole("main");
    (await within(main).findByRole("link", { name: "Lamp" })).focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("heading", { level: 1, name: "Lamp" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("main")));
  });

  it("goes back to where it was when a message is closed", async () => {
    await openApp("/", { seed: (run) => run("ask_maker", { questions: [{ title: "Which tape?", answer: "choice", options: ["Red", "Blue"] }, { title: "Which glue?", answer: "choice", options: ["Hot", "Cold"] }] }) });
    (await screen.findByRole("button", { name: "Red" })).focus();
    await userEvent.keyboard("{Enter}");
    const close = await screen.findByRole("button", { name: "Close message", hidden: true });
    // The question that was answered is gone, so the next one has the focus.
    const next = screen.getByText("Which glue?").closest("li")!;
    await waitFor(() => expect(next.contains(document.activeElement)).toBe(true));
    const before = document.activeElement;
    close.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(document.activeElement).toBe(before));
  });
});
