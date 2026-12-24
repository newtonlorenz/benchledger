import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openApp } from "../../testing/app.js";
import type { TestApp } from "../../testing/app.js";
import { addressOf } from "./label-address.js";
import { codeFor } from "./label-code.js";
import { LAYOUTS } from "./label-layouts.js";
import { measures } from "./label.js";

const seed = (run: TestApp["ai"]) => run("save_stock", {
  items: [
    { name: "M3 nut", count: 30, location: "Drawer 4" },
    { name: "Heat gun", kind: "tool", location: "Main bench" },
    { name: "Rubber feet" }
  ]
});
const sheets = () => within(screen.getByRole("region", { name: "What will be printed" })).getAllByRole("listitem");
const small = LAYOUTS[0]!;
const ADDRESS = "The address you type on your phone to open BenchLedger";
/** The code drawn for an item, for telling which address it carries. */
const drawn = (base: string): string => codeFor(addressOf({ kind: "item", id: "I-1", name: "M3 nut", place: null }, base), measures(small, true).code).path;

beforeEach(() => localStorage.clear());
const paper = (): string => (document.adoptedStyleSheets as unknown as { text: string }[]).map((sheet) => sheet.text).join("");

describe("printing labels", () => {
  it("starts with what it was opened for, and prints it", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { user } = await openApp("/stock/labels?places=Drawer%204&items=I-1,I-77", { seed });
    await user.click(await screen.findByRole("button", { name: "Print 2 labels" }));
    expect(print).toHaveBeenCalledOnce();
    expect(sheets()).toHaveLength(2);
    expect(within(sheets()[1]!).getByText("M3 nut")).toBeTruthy();
    expect(within(sheets()[1]!).getByText("Drawer 4")).toBeTruthy();
    expect(within(sheets()[1]!).getByText("I-1")).toBeTruthy();
    expect(paper()).toBe("@page { size: 50mm 30mm; margin: 0; }");
  });

  it("takes places by tapping them on and off, in the order of the shelves", async () => {
    const { user } = await openApp("/stock/labels", { seed: (run) => run("save_stock", { items: ["Drawer 10", "Drawer 2", "Bench"].map((location) => ({ name: `Nut from ${location}`, location })) }) });
    const tags = within(await screen.findByRole("region", { name: "Places" })).getAllByRole("listitem");
    expect(tags.map((tag) => tag.textContent)).toEqual(["Bench", "Drawer 2", "Drawer 10"]);
    for (const name of ["Drawer 2", "Drawer 10", "Bench", "Drawer 10"]) await user.click(screen.getByRole("button", { name }));
    expect(screen.getByRole("button", { name: "Print 2 labels" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Drawer 2" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Drawer 10" }).getAttribute("aria-pressed")).toBe("false");
    await user.click(screen.getByRole("button", { name: "All 3" }));
    expect(screen.getByRole("button", { name: "Print 3 labels" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "None" }));
    expect(screen.getByRole("button", { name: "Print" })).toBeTruthy();
  });

  it("finds things by name, beside the places", async () => {
    const { user } = await openApp("/stock/labels", { seed });
    await user.click(await screen.findByRole("button", { name: "Main bench" }));
    await user.type(screen.getByLabelText("Or type a name"), "rub");
    await user.click(screen.getByRole("button", { name: /Rubber feet/u }));
    await user.type(screen.getByLabelText("Or type a name"), "m3{Enter}");
    expect(await screen.findByRole("button", { name: "Print 3 labels" })).toBeTruthy();
    expect(location.search).toBe("?places=Main+bench&items=I-3%2CI-1");
    await user.click(screen.getByRole("button", { name: "No label for Rubber feet" }));
    expect(await screen.findByRole("button", { name: "Print 2 labels" })).toBeTruthy();
  });

  it("makes a label for a box that has nothing in it yet", async () => {
    const { user } = await openApp("/stock/labels", { seed });
    await user.type(await screen.findByLabelText("Or type a name"), "Box 7");
    await user.click(screen.getByRole("button", { name: "Make a label for Box 7" }));
    expect(await screen.findByRole("button", { name: "Print 1 label" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Box 7", pressed: true })).toBeTruthy();
    // A place that is there already keeps its own spelling, and is not offered twice.
    await user.type(screen.getByLabelText("Or type a name"), "main BENCH{Enter}");
    expect(await screen.findByRole("button", { name: "Print 2 labels" })).toBeTruthy();
    await user.type(screen.getByLabelText("Or type a name"), "box 7");
    expect(screen.getByText("That one has its label already.")).toBeTruthy();
  });

  it("prints names alone when nobody wants to scan, and remembers it", async () => {
    const { user } = await openApp("/stock/labels?places=Drawer%204", { seed });
    await user.click(await screen.findByRole("switch", { name: "A code to scan", checked: true }));
    expect(screen.queryByText(/only works on this computer/u)).toBeNull();
    expect(sheets()[0]!.querySelector("svg")).toBeNull();
    expect(sheets()[0]!.textContent).toBe("Drawer 4");
    expect(localStorage.getItem("benchledger.stock.code")).toBe("no");
  });

  it("fills sheets of stickers after the ones that are used, and remembers the size", async () => {
    const { user } = await openApp("/stock/labels?items=I-1,I-2,I-3", { seed });
    await user.selectOptions(await screen.findByLabelText("Size"), "a4-21");
    expect(sheets().map((sheet) => sheet.getAttribute("aria-label"))).toEqual(["Sheet 1 of 1"]);
    await user.type(screen.getByLabelText("Stickers already used"), "20");
    expect(sheets()).toHaveLength(2);
    expect(paper()).toBe("@page { size: 210mm 297mm; margin: 0; }");
    expect(localStorage.getItem("benchledger.stock.label")).toBe("a4-21");
  });

  it("does not print an address that only this computer can open", async () => {
    const { user } = await openApp("/stock/labels?items=I-1", { seed, status: { lanUrls: ["http://192.0.2.10:8792", "http://bench.example:8792"] } });
    expect(await screen.findByText(/an address that only works on this computer/u)).toBeTruthy();
    const path = () => sheets()[0]!.querySelector("path")!.getAttribute("d");
    await waitFor(() => expect(path()).toBe(drawn("http://192.0.2.10:8792")));
    await user.selectOptions(screen.getByLabelText("The codes open"), "http://bench.example:8792");
    expect(path()).toBe(drawn("http://bench.example:8792"));
    await user.selectOptions(screen.getByLabelText("The codes open"), "Another address");
    await user.clear(screen.getByLabelText(ADDRESS));
    await user.type(screen.getByLabelText(ADDRESS), "localhost:9");
    expect(screen.getByText("Your phone cannot open that.")).toBeTruthy();
    await user.clear(screen.getByLabelText(ADDRESS));
    await user.type(screen.getByLabelText(ADDRESS), "192.0.2.77:8793");
    expect(path()).toBe(drawn("http://192.0.2.77:8793"));
  });

  it("asks for an address only when somebody wants codes and none is known", async () => {
    const { user } = await openApp("/stock/labels?items=I-1", { seed, status: { lanUrls: [] } });
    const codes = await screen.findByRole<HTMLInputElement>("switch", { name: "A code to scan" });
    expect(codes.checked).toBe(false);
    await screen.findByRole("button", { name: "Print 1 label" });
    expect(sheets()[0]!.querySelector("svg")).toBeNull();
    await user.click(codes);
    expect(await screen.findByText(/The codes would only open on this computer/u)).toBeTruthy();
    expect(screen.getByLabelText(ADDRESS)).toBeTruthy();
    expect(screen.getByText("How do I find this?")).toBeTruthy();
  });

  it("warns when a code gets too fine to scan", async () => {
    const long = "Garage, long rack behind the bandsaw, third shelf from the top, blue crate with the broken lid, on the left hand side";
    const { user } = await openApp(`/stock/labels?places=${encodeURIComponent(long)}`, { seed });
    expect(await screen.findByRole("button", { name: "Print 1 label" })).toBeTruthy();
    expect(screen.queryByText(/too fine to scan/u)).toBeNull();
    await user.selectOptions(screen.getByLabelText("Size"), "tape12");
    expect(screen.getByText(/too fine to scan/u)).toBeTruthy();
  });
});
