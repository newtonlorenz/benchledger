import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openApp } from "../../testing/app.js";

const HOUR = 3600e3;
const ago = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString();
const panel = async (title: string | RegExp): Promise<HTMLElement> => (await screen.findByRole("heading", { level: 2, name: title })).closest("section")!;

describe("the Bench", () => {
  it("shows a new workshop how to begin", async () => {
    await openApp("/");
    const main = within((await screen.findByRole("heading", { name: "Your workshop is empty" })).closest("main")!);
    // What works without an assistant comes first.
    expect(main.getAllByRole("listitem").map((way) => way.querySelector("h2")?.textContent)).toEqual(["Add what you own", "Start a project", "Connect an assistant"]);
    expect(main.getByText(/^Your printer or other machine/u)).toBeTruthy();
    expect(main.getByRole("link", { name: "Name your workshop" }).getAttribute("href")).toBe("/settings");
  });

  it("is not empty once something is on its way", async () => {
    await openApp("/", { seed: (run) => run("save_order", { supplier: "Bolt and Barrow", status: "ordered", lines: [{ name: "M3 inserts", quantity: 100 }] }) });
    expect(within(await panel("On its way")).getByRole("link", { name: /Bolt and Barrow/u })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your workshop is empty" })).toBeNull();
  });

  it("does not forget a parcel nobody has looked into, and does not call it on its way", async () => {
    const { user } = await openApp("/", { seed: (run) => run("save_order", { supplier: "Bolt and Barrow", status: "arrived", lines: [{ name: "M3 inserts", quantity: 100 }] }) });
    const came = within(await panel("Came lately")).getByRole("link", { name: /Bolt and Barrow.*Came .+, not counted/u });
    expect(screen.queryByRole("heading", { name: "On its way" })).toBeNull();
    await user.click(came);
    await user.click(await screen.findByRole("button", { name: "I counted, it is right" }));
    await waitFor(() => expect(screen.queryByText("Not counted yet.")).toBeNull());
    await user.click(screen.getAllByRole("link", { name: "Bench" })[0]!);
    expect(await panel("Lately")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Came lately" })).toBeNull();
  });

  it("names what is still missing from a parcel of which some came", async () => {
    await openApp("/", {
      seed: async (run) => {
        await run("save_order", { supplier: "Bolt and Barrow", status: "shipped", lines: [{ name: "Gasket cord", quantity: 2, unit: "m" }, { name: "Moisture sensor", quantity: 2 }] });
        await run("save_order", { order: "O-1", received: [{ line: "1", quantity: 2 }, { line: "2", quantity: 1 }] });
      }
    });
    expect(within(await panel("On its way")).getByText("Still missing: 1 pc of Moisture sensor")).toBeTruthy();
  });

  it("leads from its first line to the machine and the order it speaks of", async () => {
    const tomorrow = new Date(Date.now() + 24 * HOUR);
    const expectedAt = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
    await openApp("/", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "Small printer", kind: "machine" }] });
        await run("save_run", { title: "Clamp", process: "print", machine: "Small printer", status: "running", startedAt: ago(1), estimateMinutes: 90 });
        await run("save_order", { supplier: "Bolt and Barrow", status: "ordered", expectedAt, lines: [{ name: "M3 inserts", quantity: 100 }] });
      }
    });
    const line = await screen.findByText(/^Nothing to answer/u);
    expect(line.textContent).toBe("Nothing to answer. Small printer has about 30 min left. An order should come tomorrow. Your assistants changed 3 things today.");
    expect(within(line).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/machines/I-1", "/shopping/O-1", "/activity?who=agents"]);
  });

  it("ends its first line with what assistants did today, and leads there", async () => {
    const { user } = await openApp("/", {
      seed: async (run, bench) => {
        await run("save_project", { name: "Lamp" });
        await run("save_project", { name: "Mistake" });
        await run("undo", {});
        // Neither what was undone nor what a person did is meant.
        await bench.run("save_project", { name: "Mine" }, { actor: { kind: "person", name: "You" } });
        await run("save_stock", { items: [{ name: "Glue" }] });
        bench.store.db.run("UPDATE activity SET at = ? WHERE id = 'A-1'", [ago(30)]);
        await run("save_stock", { items: [{ name: "Tape" }] });
      }
    });
    const line = await screen.findByText(/^Nothing is waiting for you/u);
    expect(line.textContent).toBe("Nothing is waiting for you. Your assistants changed 2 things today.");
    await user.click(within(line).getByRole("link", { name: "changed 2 things" }));
    expect((await screen.findByRole<HTMLInputElement>("radio", { name: "Assistants" })).checked).toBe(true);
  });

  it("does not say that nothing is waiting while there are parts to buy", async () => {
    const { user } = await openApp("/", {
      seed: async (_, bench) => {
        const me = { actor: { kind: "person", name: "You" } } as const;
        await bench.run("save_project", { name: "Wall hook", stage: "source", parts: [{ name: "Felt pad" }] }, me);
        await bench.run("save_project", { name: "Only an idea", stage: "idea", parts: [{ name: "Motor" }] }, me);
      }
    });
    const line = await screen.findByText(/^Nothing to answer/u);
    expect(line.textContent).toBe("Nothing to answer. 1 part to buy for Wall hook.");
    await user.click(within(line).getByRole("link", { name: "1 part to buy" }));
    expect(window.location.pathname).toBe("/shopping");
  });

  it("offers a button for each of two answers, and the words for anything else", async () => {
    const { ai, user } = await openApp("/", {
      seed: (run) => run("save_project", { name: "Lamp", parts: [{ name: "Shade", quantity: 1, undecided: "Printed or opal acrylic?" }, { name: "Cord", quantity: 1, undecided: "Black, or a red one with cloth?" }] })
    });
    const shade = await screen.findByRole("group", { name: "Shade: Printed or opal acrylic?" });
    await user.click(within(shade).getByRole("button", { name: "Opal acrylic" }));
    expect(await screen.findByText("Your answer is saved. Shade: Opal acrylic")).toBeTruthy();
    await user.click(within(screen.getByRole("group", { name: "Cord: Black, or a red one with cloth?" })).getByRole("button", { name: "Something else" }));
    const field = screen.getByRole("textbox", { name: "Cord: Black, or a red one with cloth?" });
    expect(document.activeElement).toBe(field);
    await user.type(field, "White{Enter}");
    expect(await screen.findByText("Your answer is saved. Cord: White")).toBeTruthy();
    expect((await ai("get_project", { project: "Lamp" })).needs.map((need) => need.decided)).toEqual(["Opal acrylic", "White"]);
  });

  it("says nothing about assistants on a day without them", async () => {
    await openApp("/", { seed: (_, bench) => bench.run("save_project", { name: "Mine" }, { actor: { kind: "person", name: "You" } }) });
    expect((await screen.findByText(/^Nothing is waiting for you/u)).textContent).toBe("Nothing is waiting for you.");
  });

  it("asks for a part nobody has decided, once", async () => {
    await openApp("/", {
      seed: async (run) => {
        await run("save_project", { name: "Lamp", parts: [{ name: "Socket", quantity: 1, undecided: "E14 or E27?" }, { name: "Cord", quantity: 1, undecided: "Which colour?" }] });
        await run("ask_maker", { project: "Lamp", questions: [{ title: "Which colour should the cord have?", answer: "text", need: "Cord" }] });
      }
    });
    const needs = await panel(/^Needs you/u);
    expect(within(needs).getAllByRole("heading", { level: 3 }).map((title) => title.textContent)).toEqual(["Which colour should the cord have?", "Socket: E14 or E27?"]);
  });

  it("takes the decision about a part in place", async () => {
    const { ai, user } = await openApp("/", { seed: (run) => run("save_project", { name: "Lamp", parts: [{ name: "Socket", quantity: 1, undecided: "Which socket?" }] }) });
    await user.type(await screen.findByRole("textbox", { name: "Socket: Which socket?" }), "E27{Enter}");
    expect(await screen.findByText("Your answer is saved. Socket: E27")).toBeTruthy();
    expect((await ai("get_project", { project: "Lamp" })).needs[0]).toMatchObject({ undecided: null, decided: "E27" });
    expect(window.location.pathname).toBe("/");
    await waitFor(() => expect(screen.queryByRole("heading", { name: /^Needs you/u })).toBeNull());
  });

  it("reads a number with or without its unit, and does not save what is none", async () => {
    const { ai, user } = await openApp("/", { seed: (run) => run("ask_maker", { questions: [{ title: "How deep is the drawer?", answer: "number", unit: "mm" }] }) });
    const field = await screen.findByRole("textbox", { name: "How deep is the drawer?" });
    await user.type(field, "deep{Enter}");
    expect(await screen.findByText("Not a number")).toBeTruthy();
    expect((await ai("workshop_overview", {})).forYou).toHaveLength(1);
    await user.clear(field);
    await user.type(field, "12,5 mm{Enter}");
    expect(await screen.findByText("Your answer is saved: 12.5 mm.")).toBeTruthy();
    expect((await ai("workshop_overview", {})).answered[0]).toMatchObject({ answer: "12.5" });
  });

  it.each([["m", "800 mm", "0.8"], ["m", "50 cm", "0.5"], ["g", "1.2 kg", "1200"], ["°C", "23.5 °C", "23.5"], ["m", "0,8", "0.8"]])("reads a number of %s from %s", async (unit, typed, answer) => {
    const { ai, user } = await openApp("/", { seed: (run) => run("ask_maker", { questions: [{ title: "How much is left?", answer: "number", unit }] }) });
    await user.type(await screen.findByRole("textbox", { name: "How much is left?" }), `${typed}{Enter}`);
    expect(await screen.findByText(/^Your answer is saved/u)).toBeTruthy();
    expect((await ai("workshop_overview", {})).answered[0]).toMatchObject({ answer });
  });

  it("never cuts the words that say when the answer is no", async () => {
    await openApp("/", { seed: (run) => run("ask_maker", { questions: [{ title: "Does the lid close?", answer: "confirm", detail: "If you see light, the answer is no." }, { title: "Take a photo of the lid", answer: "photo", detail: "From above." }] }) });
    // A phone cuts off after three lines whatever is not marked as open.
    expect((await screen.findByText("If you see light, the answer is no.")).dataset.open).toBe("true");
    expect(screen.getByText("From above.").dataset.open).toBeUndefined();
  });

  it("says where a photo went, and leads there", async () => {
    const { ai, user } = await openApp("/", {
      seed: async (run) => {
        await run("save_project", { name: "Planter" });
        await run("ask_maker", { project: "Planter", questions: [{ title: "Take a photo of the wiring", answer: "photo" }] });
      }
    });
    await screen.findByRole("button", { name: "Add a photo" });
    await user.upload(document.querySelector<HTMLInputElement>("main input[type=file]")!, new File(["png"], "IMG_4021.png", { type: "image/png" }));
    expect(await screen.findByText("Photo added to Planter")).toBeTruthy();
    expect((await ai("get_project", { project: "Planter" })).files.map((file) => file.name)).toEqual(["The wiring.png"]);
    await user.click(screen.getByRole("button", { name: "Show" }));
    await waitFor(() => expect(window.location.pathname).toBe("/projects/planter/files/F-1"));
  });

  it("says what an answer changed", async () => {
    const { ai, user } = await openApp("/", {
      seed: async (run) => {
        await run("save_project", { name: "Planter", stage: "make", checks: [{ name: "Lid closes flush" }] });
        await run("ask_maker", { project: "Planter", questions: [{ title: "Does the lid close?", answer: "confirm", check: "Lid closes flush" }] });
      }
    });
    await user.click(await screen.findByRole("button", { name: "No" }));
    expect(await screen.findByText(/^Your answer is saved: No\. Lid closes flush failed\./u)).toBeTruthy();
    expect((await ai("get_project", { project: "Planter" })).checks[0]).toMatchObject({ result: "fail" });
  });

  it("finishes what is running, on a machine or by hand", async () => {
    const { user } = await openApp("/", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "Small printer", kind: "machine" }] });
        await run("save_run", { title: "Clamp", process: "print", machine: "Small printer", status: "running", startedAt: ago(1), estimateMinutes: 90 });
        await run("save_run", { title: "Sanding", process: "other", status: "running", startedAt: ago(1) });
      }
    });
    const machines = within(await panel("Machines"));
    expect(machines.getByRole("link", { name: "By hand" }).getAttribute("href")).toBe("/go/R-2");
    // Nobody can answer this before the time is up. Without a time it may be any moment.
    expect(machines.getByRole("button", { name: "Done or failed: Clamp" }).className).toMatch(/plain/u);
    expect(machines.getByRole("button", { name: "Done or failed: Sanding" }).className).toMatch(/main/u);
    await user.click(machines.getByRole("button", { name: "Done or failed: Clamp" }));
    expect(await screen.findByRole("dialog", { name: /come out/u })).toBeTruthy();
  });

  it("does not call a print handwork when its machine is not known, or was put away", async () => {
    await openApp("/", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "Old printer", kind: "machine" }] });
        await run("save_run", { title: "Vase", process: "print", machine: "Old printer", status: "running", startedAt: ago(1) });
        await run("save_run", { title: "Sign", process: "mill", status: "running", startedAt: ago(1) });
        await run("save_stock", { items: [{ item: "Old printer", archived: true }] });
      }
    });
    const machines = within(await panel("Under way"));
    expect(machines.getAllByRole("link").map((link) => link.textContent)).toEqual(expect.arrayContaining(["Old printer", "Milling"]));
    expect(machines.queryByText("By hand")).toBeNull();
  });

  it("says in one line what comes next in a project, and leaves out words that are no longer true", async () => {
    await openApp("/", {
      seed: async (run) => {
        await run("save_project", { name: "Planter", stage: "make", where: "Waiting for the printer." });
        await run("save_run", { title: "Box", project: "Planter", process: "print", status: "running", startedAt: ago(1) });
      }
    });
    const card = (await within(await screen.findByRole("main")).findByRole("link", { name: "Planter" })).closest("article")!;
    expect(within(card).getByText(/is printing\.$/u)).toBeTruthy();
  });

  it("keeps the last three changes, and the rest on their own page", async () => {
    await openApp("/", { seed: async (run) => { for (const name of ["Lamp", "Shelf", "Hook", "Tray"]) await run("save_project", { name }); } });
    const lately = within(await panel("Lately"));
    expect(lately.getAllByRole("listitem")).toHaveLength(3);
    expect(lately.getByRole("link", { name: "All changes" }).getAttribute("href")).toBe("/activity");
  });

  it("counts parts only while a project still needs them", async () => {
    await openApp("/", { seed: (run) => run("save_project", { name: "Finished shelf", stage: "done", parts: [{ name: "Bracket", quantity: 4 }] }) });
    const shelf = (await screen.findByRole("link", { name: "Finished shelf" })).closest("article")!;
    expect(within(shelf).queryByText(/parts? ready|to buy/u)).toBeNull();
  });

  it("keeps the parts of a project that is under way", async () => {
    await openApp("/", { seed: (run) => run("save_project", { name: "Shelf", stage: "make", parts: [{ name: "Bracket", quantity: 4 }] }) });
    const shelf = (await within(await screen.findByRole("main")).findByRole("link", { name: "Shelf" })).closest("article")!;
    expect(within(shelf).getByText(/1 to buy/u)).toBeTruthy();
  });

  it("marks the question an address names, even far down the queue", async () => {
    await openApp("/?task=T-6", { seed: (run) => run("ask_maker", { questions: Array.from({ length: 6 }, (_, at) => ({ title: `Question ${at + 1}`, answer: "text" as const })) }) });
    const row = (await screen.findByRole("heading", { name: "Question 6" })).closest("li")!;
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(document.querySelectorAll("main li[aria-current]")).toHaveLength(1);
  });

  it("answers an assistant's question in place, with one press, and can take it back", async () => {
    const { ai, user } = await openApp("/", {
      seed: async (run) => {
        await run("save_project", { name: "Planter" });
        await run("ask_maker", { project: "Planter", questions: [{ title: "Which way of watering?", answer: "choice", options: ["Wick", "Float valve"] }] });
      }
    });
    await user.click(await screen.findByRole("button", { name: "Wick" }));
    await waitFor(async () => expect((await ai("workshop_overview", {})).answered[0]).toMatchObject({ title: "Which way of watering?", answer: "Wick" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Float valve" })).toBeNull());
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "Float valve" })).toBeTruthy();
  });

  it("asks how a finished print came out and saves the verdict", async () => {
    const { ai, user } = await openApp("/", {
      seed: (run) => run("save_run", { title: "Lamp shade", process: "print", status: "running", startedAt: new Date(Date.now() - 3 * 3600e3).toISOString(), estimateMinutes: 60 })
    });
    const row = (await screen.findByRole("heading", { name: "How did Lamp shade come out?" })).closest("li")!;
    await user.click(within(row).getByRole("button", { name: "Good" }));
    await waitFor(async () => expect((await ai("fetch", { id: "R-1" })).data).toMatchObject({ outcome: "good", status: "done" }));
  });

  it("ends a late print when it should have ended, and says what that took from stock", async () => {
    const startedAt = ago(30);
    const { ai, user } = await openApp("/", {
      seed: async (run) => {
        // Whoever counts or estimates it after the run has the run in the number already, so it is only added here.
        await run("save_stock", { items: [{ name: "PETG orange", kind: "material", unit: "g", add: 1000 }] });
        await run("save_run", { title: "Lid", process: "print", status: "running", startedAt, estimateMinutes: 60, materials: [{ item: "PETG orange", amount: 31, unit: "g" }] });
      }
    });
    await user.click(await screen.findByRole("button", { name: "Good" }));
    expect(await screen.findByText(/^Lid came out good\. PETG orange: 31\sg used/u)).toBeTruthy();
    const { data } = await ai("fetch", { id: "R-1" });
    expect(Date.parse((data as { endedAt: string }).endedAt)).toBe(Date.parse(startedAt) + HOUR);
  });

  it("asks what went wrong when a run failed, with that already chosen", async () => {
    const { ai, user } = await openApp("/", { seed: (run) => run("save_run", { title: "Lid", process: "print", status: "done", endedAt: ago(1) }) });
    await user.click(await screen.findByRole("button", { name: "Failed" }));
    const dialog = within(await screen.findByRole("dialog"));
    // Nothing is saved until the form is.
    expect((await ai("fetch", { id: "R-1" })).data).toMatchObject({ outcome: null });
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await ai("fetch", { id: "R-1" })).data).toMatchObject({ outcome: "failed" }));
  });

  it("says once that everything low is on the shopping list already", async () => {
    const { ai } = await openApp("/", {
      seed: (run) => run("save_stock", { items: [{ name: "M3 inserts", count: 0 }, { name: "Glue", count: 1, lowAt: 2 }] })
    });
    const low = within(await panel("Running low"));
    expect(low.getByRole("link", { name: "All of them are on the shopping list" }).getAttribute("href")).toBe("/shopping");
    // Nothing has to be pressed for it, and what the line says is true.
    expect(low.queryByRole("button")).toBeNull();
    expect((await ai("get_shopping", {})).toBuy.map((line) => line.name).sort()).toEqual(["Glue", "M3 inserts"]);
  });

  it("says that something is low when nobody has counted it", async () => {
    await openApp("/", { seed: (run) => run("save_stock", { items: [{ name: "Hardwax oil", level: "low" }] }) });
    const row = within(await panel("Running low")).getByRole("link", { name: "Hardwax oil" }).closest("li")!;
    expect(row.textContent).toBe("Hardwax oilLow");
  });

  it("shows the machine that runs first, and when it is done", async () => {
    await openApp("/", {
      seed: async (run) => {
        await run("save_stock", { items: [{ name: "Bench mill", kind: "machine" }, { name: "Small printer", kind: "machine" }] });
        await run("save_run", { title: "Clamp", process: "print", machine: "Small printer", status: "running", startedAt: ago(1), estimateMinutes: 90 });
      }
    });
    const machines = await panel("Machines");
    expect([...machines.querySelectorAll("li > a")].map((link) => link.textContent)).toEqual(["Small printer", "Bench mill"]);
    expect(within(machines).getByText(/done around/u).textContent).toMatch(/^About 30 min left, done around (tomorrow )?\d\d:\d\d$/u);
    expect(within(machines).getByRole("link", { name: "One other is free" }).getAttribute("href")).toBe("/machines");
  });

  describe("the first steps", () => {
    const nobody = { respond: (path: string) => (path === "/api/tokens" ? { ok: true, result: { tokens: [] } } : undefined) };
    const by = { actor: { kind: "person", name: "You" } } as const;
    const left = async (): Promise<(string | null)[]> => [...(await panel("First steps")).querySelectorAll("li")].map((step) => step.querySelector("b")!.textContent);

    it("stay until each is done", async () => {
      const { bench, user } = await openApp("/", { ...nobody, seed: (_, bench) => bench.run("save_stock", { items: [{ name: "Small printer", kind: "machine" }] }, by) });
      await waitFor(async () => expect(await left()).toEqual(["Add what you own", "Connect an assistant"]));
      expect(within(await panel("Projects")).getByRole("button", { name: "Start a project" })).toBeTruthy();
      await bench.run("save_stock", { items: [{ name: "Superglue" }] }, by);
      // Any change of one's own reads the page again.
      await user.click(screen.getByRole("button", { name: /^Undo: /u }));
      await waitFor(async () => expect(await left()).toEqual(["Connect an assistant"]));
    });

    it("go away for good on this device when they are closed", async () => {
      const { user } = await openApp("/", { ...nobody, seed: (_, bench) => bench.run("save_project", { name: "Lamp" }, by) });
      await panel("First steps");
      await user.click(screen.getByRole("button", { name: "Close the first steps" }));
      expect(screen.queryByRole("heading", { name: "First steps" })).toBeNull();
      await user.click(within(screen.getAllByRole("navigation", { name: "Main" })[0]!).getByRole("link", { name: /^Stock/u }));
      await user.click(within(screen.getAllByRole("navigation", { name: "Main" })[0]!).getByRole("link", { name: /^Bench/u }));
      await screen.findByRole("heading", { level: 1, name: "Bench" });
      expect(screen.queryByRole("heading", { name: "First steps" })).toBeNull();
    });

    it("say nothing about assistants once one has ever written here", async () => {
      await openApp("/", {
        ...nobody,
        seed: async (run, bench) => {
          await run("save_project", { name: "Lamp" });
          for (let at = 0; at < 20; at += 1) await bench.run("save_stock", { items: [{ name: `Bin ${at}` }] }, by);
        }
      });
      await screen.findByRole("heading", { level: 2, name: "Lamp" });
      expect(screen.queryByRole("heading", { name: "First steps" })).toBeNull();
    });

    it("say nothing about assistants when one is at work here", async () => {
      await openApp("/", { ...nobody, seed: async (run) => { await run("save_project", { name: "Lamp" }); await run("save_stock", { items: [{ name: "Glue" }] }); } });
      await screen.findByRole("heading", { level: 2, name: "Lamp" });
      expect(screen.queryByRole("heading", { name: "First steps" })).toBeNull();
    });
  });
});
