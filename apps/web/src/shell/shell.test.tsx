import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openApp } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";

/** A page as long as it needs to be: jsdom draws nothing, so it never scrolls by itself. */
let y = 0;
const scroll = (to: number): void => {
  y = to;
  window.dispatchEvent(new Event("scroll"));
};
beforeEach(() => {
  y = 0;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => y });
});
/** After the app is open, because opening it stubs scrolling away. */
const canScroll = (): void => void (window.scrollTo = ((_: number, to: number) => scroll(to)) as typeof window.scrollTo);

const twoProjects = async (run: TestApp["ai"]): Promise<void> => {
  await run("save_project", { name: "Lamp", stage: "make", parts: [{ name: "M3 inserts", quantity: 4 }] });
  await run("save_project", { name: "Shelf", stage: "make", parts: [{ name: "M3 inserts", quantity: 8 }, { name: "Bracket", quantity: 2 }] });
};
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const card = async (name: string): Promise<HTMLElement> => within(await screen.findByRole("main")).findByRole("link", { name });
const travel = (by: number): void => act(() => window.history.go(by));

describe("how far down a page is", () => {
  it("starts a new place at the top, and keeps your place going back and forward", async () => {
    const { user } = await openApp("/projects", { seed: twoProjects });
    canScroll();
    await heading("Projects");
    const lamp = await card("Lamp");
    scroll(700);
    await user.click(lamp);
    await heading("Lamp");
    expect(y).toBe(0);
    scroll(400);
    travel(-1);
    await heading("Projects");
    await waitFor(() => expect(y).toBe(700));
    travel(1);
    await heading("Lamp");
    await waitFor(() => expect(y).toBe(400));
  });

  it("goes back to where the list was with the link above a page, too", async () => {
    const { user } = await openApp("/projects", { seed: twoProjects });
    canScroll();
    const lamp = await card("Lamp");
    scroll(700);
    await user.click(lamp);
    await heading("Lamp");
    await user.click(within(screen.getByRole("main")).getByRole("link", { name: "Projects" }));
    await heading("Projects");
    await waitFor(() => expect(y).toBe(700));
  });

  it("stays where it is when a tab changes", async () => {
    const { user } = await openApp("/projects/lamp", { seed: twoProjects });
    canScroll();
    await heading("Lamp");
    scroll(300);
    const tabs = vi.spyOn(document.querySelector("main [data-tabs]")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 60, 800, 44));
    await user.click(screen.getByRole("link", { name: /^Parts/u }));
    await waitFor(() => expect(window.location.pathname).toBe("/projects/lamp/parts"));
    expect(y).toBe(300);
    // Where there are no tabs to look at, as on a phone, it is another page and starts at its top.
    tabs.mockReturnValue(new DOMRect());
    await user.click(screen.getByRole("link", { name: /^Notes/u }));
    await waitFor(() => expect(window.location.pathname).toBe("/projects/lamp/notes"));
    expect(y).toBe(0);
  });
});

describe("the frame around every screen", () => {
  it("counts what there is to buy the way the list does", async () => {
    await openApp("/shopping", { seed: twoProjects });
    // The inserts are needed twice and bought once.
    const link = await waitFor(() => screen.getByRole("link", { name: /^Shopping\s*2\s*to buy$/u }));
    expect(link.getAttribute("href")).toBe("/shopping");
  });

  it("says that a sample does not last, on every screen but in one voice", async () => {
    const said = /This is a sample workshop/u;
    const { user } = await openApp("/projects", { seed: twoProjects, status: { demo: true } });
    await heading("Projects");
    // Once beside the desktop menu and once under the phone bar. A style sheet shows one of them.
    expect(screen.getAllByText(said).every((note) => !note.closest("main"))).toBe(true);
    expect(screen.getAllByText(said)).toHaveLength(2);
    for (const [link, title] of [["Connect an assistant", "Connect an assistant"], ["Settings", "Settings"]] as const) {
      await user.click(within(screen.getByRole("navigation", { name: "More" })).getByRole("link", { name: link }));
      await heading(title);
      const notes = await screen.findAllByText(said);
      expect(notes).toHaveLength(1);
      expect(notes[0]!.closest("main")).toBeTruthy();
    }
  });

  it("says nothing of the kind in a real workshop", async () => {
    await openApp("/projects", { seed: twoProjects });
    await heading("Projects");
    expect(screen.queryByText(/sample workshop/u)).toBeNull();
  });
});
