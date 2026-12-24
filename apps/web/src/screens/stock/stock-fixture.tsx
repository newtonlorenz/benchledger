/** The workshop the tests of this area open, and short ways to ask about it. */
import { screen, within } from "@testing-library/react";
import { vi } from "vitest";
import type { TestApp } from "../../testing/app.js";

export const seed = (run: TestApp["ai"]) => run("save_stock", {
  items: [
    { name: "M3x12 screw", count: 84, location: "Drawer 4", category: "Fasteners" },
    { name: "M3 nut", estimate: 30, location: "Drawer 4", category: "Fasteners", lowAt: 50 },
    { name: "PETG orange", kind: "material", estimate: 400, unit: "g", location: "Dry box", specs: { color_hex: "#f07c21" } },
    { name: "Heat gun", kind: "tool", location: "Main bench" },
    { name: "Rubber feet" }
  ]
});
export const item = async ({ ai }: TestApp, name: string) => (await ai("find_stock", { queries: [name], limit: 1 })).results[0]!.items[0]!;
export const rows = (): string[] => screen.getAllByRole("listitem").filter((row) => row.hasAttribute("data-item")).map((row) => within(row).getAllByRole("link")[0]!.textContent!);
/** Room for an item beside the list. */
export const onADesk = (): void => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("74rem"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
};
