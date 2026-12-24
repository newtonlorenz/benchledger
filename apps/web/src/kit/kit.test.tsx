import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VersionBrief } from "@benchledger/core/contract";
import { saveMe } from "../api/me.js";
import { fillGapsInJsdom, pick } from "../testing/app.js";
import { applyTheme } from "../theme.js";
import { Choice, CopyButton, Dialog, Facts, Laps, Markdown, Menu, PartsBar, TextArea, TextField, ToastProvider, Who, copyText } from "./index.js";

beforeEach(fillGapsInJsdom);

describe("a dialog", () => {
  function Form({ first }: { first: boolean }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Open</button>
        <Dialog open={open} onClose={() => setOpen(false)} title="Add a note"><TextField label="Title" autoFocus={first} /><TextArea label="Text" autoFocus={!first} /></Dialog>
      </>
    );
  }

  it.each([[true, "Title"], [false, "Text"]])("starts in the field that asked for it", async (first, label) => {
    // The browser puts the focus on the first control, which is the close button.
    const shown = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
      this.querySelector("button")!.focus();
    });
    const user = userEvent.setup();
    render(<Form first={first} />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(document.activeElement).toBe(screen.getByLabelText(label));
    shown.mockRestore();
  });
});

describe("a menu", () => {
  it("shows which one of a few holds now, and picks another", async () => {
    const picked = vi.fn();
    const user = userEvent.setup();
    render(<Menu label="Stage" items={["Idea", "Making"].map((label) => ({ label, current: label === "Idea", onSelect: () => picked(label) }))} />);
    await user.click(screen.getByRole("button", { name: "Stage" }));
    expect(screen.getAllByRole("menuitemradio").map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([["Idea", "true"], ["Making", "false"]]);
    await user.click(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    await pick({ user }, "Stage", "Making");
    expect(picked).toHaveBeenCalledWith("Making");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("jumps to its two ends", async () => {
    const user = userEvent.setup();
    render(<Menu label="More" items={["Rename", "Copy", "Remove"].map((label) => ({ label, onSelect: () => undefined }))} />);
    await user.click(screen.getByRole("button", { name: "More" }));
    screen.getByRole("menuitem", { name: "Copy" }).focus();
    await user.keyboard("{End}");
    expect(document.activeElement?.textContent).toBe("Remove");
    await user.keyboard("{Home}");
    expect(document.activeElement?.textContent).toBe("Rename");
  });
});

describe("a choice", () => {
  it("names an option by its label and describes it with its hint", async () => {
    const change = vi.fn();
    render(<Choice label="Who can open it?" value="open" onChange={change} options={[{ value: "open", label: "Anyone here", hint: "No password." }, { value: "password", label: "Only with a password", hint: "You sign in once." }]} />);
    const option = screen.getByRole("radio", { name: "Only with a password" });
    expect(document.getElementById(option.getAttribute("aria-describedby")!)!.textContent).toBe("You sign in once.");
    await userEvent.click(screen.getByText("You sign in once."));
    expect(change).toHaveBeenCalledWith("password");
  });
});

it("keeps two facts of the same name apart", () => {
  const complained = vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(<Facts rows={[["Nozzle", "0.4 mm"], ["Nozzle", "0.6 mm"]]} />);
  expect(screen.getAllByRole("definition").map((fact) => fact.textContent)).toEqual(["0.4 mm", "0.6 mm"]);
  expect(complained).not.toHaveBeenCalled();
  complained.mockRestore();
});

describe("the attempts so far", () => {
  const versions = ["v1", "v2", "v3"].map((label, at) => ({ id: `V-${at + 1}`, label, verdict: at === 2 ? "untested" : "failed" }) as VersionBrief);

  it("keeps the version being looked at apart from the one the project is at", () => {
    render(<Laps versions={versions} currentId="V-3" shownId="V-1" onPick={() => undefined} />);
    expect(screen.getAllByRole("button").map((lap) => [lap.textContent, lap.getAttribute("aria-current")])).toEqual([["v1Failed", "true"], ["v2Failed", null], ["v3No result yet, current", null]]);
  });
});

it("says what you make yourself apart from what you buy", () => {
  render(<PartsBar parts={{ total: 4, have: 1, check: 0, ordered: 0, make: 2, buy: 1, decide: 0 }} />);
  expect(screen.getByText(/parts ready/u).textContent).toBe("1 of 4 parts ready, 1 to buy, 2 to make");
});

it("counts parts in words that are true for one of them, and in numbers that add up", () => {
  const none = { have: 0, check: 0, ordered: 0, make: 0, buy: 0, decide: 0 };
  const said = (parts: Partial<typeof none> & { total: number }): string | null => render(<PartsBar parts={{ ...none, ...parts }} />).container.querySelector("p")!.textContent;
  expect(said({ total: 1, have: 1 })).toBe("The one part is ready");
  expect(said({ total: 1, buy: 1 })).toBe("0 of 1 part ready, 1 to buy");
  expect(said({ total: 14, have: 14 })).toBe("All 14 parts ready");
  expect(said({ total: 14, have: 9, buy: 2, make: 1, decide: 2 })).toBe("9 of 14 parts ready, 5 still open");
});

it("calls people by their name, and you You", () => {
  const { rerender } = render(<Who actor={{ kind: "person", name: "Mika" }} />);
  expect(screen.getByText("Mika")).toBeTruthy();
  act(() => saveMe("Mika"));
  expect(screen.getByText("You")).toBeTruthy();
  rerender(<Who actor={{ kind: "person", name: "Noor" }} />);
  expect(screen.getByText("Noor")).toBeTruthy();
  act(() => saveMe(""));
});

it("cuts a long name with the whole of it at hand, or shows it all", () => {
  const actor = { kind: "agent" as const, name: "The assistant in the shed that never sleeps" };
  const { rerender } = render(<Who actor={actor} />);
  expect(screen.getByTitle(actor.name)).toBeTruthy();
  rerender(<Who actor={actor} whole />);
  expect(screen.queryByTitle(actor.name)).toBeNull();
  expect(screen.getByText(actor.name)).toBeTruthy();
});

it("leads from a code in a text to the thing itself", () => {
  render(<Markdown>{"Glue it with I-7."}</Markdown>);
  expect(screen.getByRole("link", { name: "I-7" }).getAttribute("href")).toBe("/go/I-7");
});

describe("copying", () => {
  afterEach(() => void vi.restoreAllMocks());
  const show = (button: React.ReactNode): ReturnType<typeof userEvent.setup> => {
    const user = userEvent.setup();
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider>{button}</ToastProvider></QueryClientProvider>);
    return user;
  };

  it("says that it worked, and leaves no-break spaces behind", async () => {
    const user = show(<CopyButton text={"Nozzle: 245\u00a0°C"} what="the settings" />);
    await user.click(screen.getByRole("button", { name: "Copy the settings" }));
    expect(await screen.findByText("Copied the settings")).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe("Nozzle: 245 °C");
  });

  it("says so honestly when nothing helped", async () => {
    const user = show(<CopyButton text="x" what="the settings" />);
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("not allowed"));
    Object.assign(document, { execCommand: () => false });
    await user.click(screen.getByRole("button", { name: "Copy the settings" }));
    expect(await screen.findByText(/did not allow copying/u)).toBeTruthy();
    expect(screen.queryByText("Copied the settings")).toBeNull();
  });

  it("uses the older way inside an open dialog, where the rest of the page cannot be reached", async () => {
    show(<dialog open><button type="button">Here</button></dialog>);
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("no https"));
    const button = screen.getByRole("button", { name: "Here" });
    button.focus();
    let inside = false;
    Object.assign(document, { execCommand: () => ((inside = Boolean(document.querySelector("dialog > textarea"))), true) });
    expect(await copyText("x")).toBe(true);
    expect(inside).toBe(true);
    expect(document.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

describe("the theme", () => {
  it("gives the bar of the browser the colour of the theme that was chosen", () => {
    document.head.innerHTML = `<meta name="theme-color" content="#eee" data-scheme="light" /><meta name="theme-color" content="#111" data-scheme="dark" />`;
    const media = (): string[] => [...document.querySelectorAll("meta")].map((bar) => bar.media);
    applyTheme("dark");
    expect([document.documentElement.dataset.theme, ...media()]).toEqual(["dark", "not all", "all"]);
    applyTheme("light");
    expect(media()).toEqual(["all", "not all"]);
    applyTheme("auto");
    expect([document.documentElement.dataset.theme, ...media()]).toEqual([undefined, "(prefers-color-scheme: light)", "(prefers-color-scheme: dark)"]);
  });
});
