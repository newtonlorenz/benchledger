import { describe, expect, it } from "vitest";
import { workshop } from "../testing/bench.js";

describe("one answer counts everywhere", () => {
  const asked = async () => {
    const w = await workshop();
    await w.ai("save_project", { name: "Waterer", stage: "make", checks: [{ name: "Lid closes flush" }] });
    const { saved } = await w.ai("ask_maker", { project: "Waterer", questions: [{ title: "Does the lid close flush?", answer: "confirm", check: "lid closes flush" }] });
    expect(saved[0]).toMatchObject({ id: "T-1", checkId: "C-1", projectId: "P-1" });
    return { ...w, waterer: () => w.ai("get_project", { project: "Waterer" }) };
  };

  it("fails the check on a no and passes it on a yes, and undo takes both back", async () => {
    const { me, waterer } = await asked();
    const { notes } = await me("save_task", { task: "T-1", answer: "No, 1 mm gap at the back" });
    expect(notes).toEqual(["Lid closes flush (C-1) failed.", "Waterer is now in the testing stage."]);
    expect(await waterer()).toMatchObject({ stage: "test", checks: [{ result: "fail", note: "1 mm gap at the back" }], tasks: [{ status: "done" }] });
    await me("undo", {});
    expect(await waterer()).toMatchObject({ stage: "make", checks: [{ result: "pending", note: null }], tasks: [{ status: "open" }] });
    await me("save_task", { task: "T-1", answer: "Yes" });
    expect((await waterer()).checks[0]).toMatchObject({ result: "pass", note: null });
  });

  it("does not guess from an answer that is neither", async () => {
    const { me, waterer } = await asked();
    expect((await me("save_task", { task: "T-1", answer: "Nobody has looked yet" })).notes).toEqual([`"Nobody has looked yet" is neither yes nor no, so Lid closes flush (C-1) still has no result.`]);
    expect((await waterer()).checks[0]!.result).toBe("pending");
  });

  it("closes the question when the check gets its result first", async () => {
    const { ai, me, waterer } = await asked();
    const checks = [{ name: "Lid closes flush", result: "fail" as const }];
    expect((await me("save_project", { project: "Waterer", checks })).notes).toContain(`"Does the lid close flush?" (T-1) is answered with it.`);
    expect(await waterer()).toMatchObject({ forYou: 0, tasks: [{ status: "done", answer: "No", answeredBy: { name: "You" } }] });
    await me("undo", {});
    // An assistant did not hear it from the person, so it does not answer for them.
    expect((await ai("save_project", { project: "Waterer", checks })).notes).toContain(`"Does the lid close flush?" (T-1) no longer needs an answer.`);
    expect(await waterer()).toMatchObject({ forYou: 0, tasks: [{ status: "dropped", answer: null }] });
  });

  it("asks an open question about the next version once that is on the bench", async () => {
    const { ai, me, waterer } = await asked();
    await ai("save_version", { project: "Waterer", changes: "Deeper groove" });
    await me("save_task", { task: "T-1", answer: "Yes" });
    const { checks, currentVersion } = await waterer();
    expect(checks.map(({ id, result }) => [id, result])).toEqual([["C-1", "pending"], ["C-2", "pass"]]);
    expect(checks[1]!.versionId).toBe(currentVersion!.id);
  });

  it("keeps a number as what was measured, and leaves the judging to a person", async () => {
    const { ai, me, waterer } = await asked();
    await ai("ask_maker", { questions: [{ title: "How big is the gap?", answer: "number", unit: "mm", check: "C-1" }] });
    expect((await me("save_task", { task: "T-2", answer: "0.4" })).notes).toEqual(["Lid closes flush (C-1) now says 0.4 mm. Whether that passes is still open."]);
    expect((await waterer()).checks[0]).toMatchObject({ measured: "0.4 mm", result: "pending" });
  });

  it("writes on a photo what it was asked to show", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Waterer" });
    await ai("ask_maker", { project: "Waterer", questions: [{ title: "Show me the wiring", answer: "photo" }] });
    const { file } = await me("add_file", { project: "Waterer", name: "IMG_4022.png", base64: "iVBORw0KGgo=" });
    await me("save_task", { task: "T-1", answerFile: file!.id });
    expect((await ai("get_project", { project: "Waterer" })).files[0]!.note).toBe("Show me the wiring");
  });
});

describe("where a project stands", () => {
  it("says who wrote it and when, and when it is older than the work", async () => {
    const { ai, me, later } = await workshop();
    await ai("save_project", { name: "Lamp", where: "Waiting for the first print." });
    const standing = async () => (({ where, whereAt, whereBy, whereStale }) => ({ where, whereAt, whereBy, whereStale }))((await ai("list_projects", {})).projects[0]!);
    expect(await standing()).toEqual({ where: "Waiting for the first print.", whereAt: expect.stringMatching(/^2026-12-01T09:00/u), whereBy: { kind: "agent", name: "Claude Code" }, whereStale: false });
    later(60);
    await me("save_run", { project: "Lamp", title: "Shade", outcome: "good" });
    expect((await standing()).whereStale).toBe(true);
    later(1);
    await me("save_version", { project: "Lamp", version: "v1", verdict: "works", where: "It lights the desk." });
    expect(await standing()).toMatchObject({ where: "It lights the desk.", whereBy: { name: "You" }, whereStale: false });
    await me("save_project", { project: "Lamp", where: null });
    expect(await standing()).toEqual({ where: null, whereAt: null, whereBy: null, whereStale: false });
  });
});

describe("parts the person makes", () => {
  it("are never on the shopping list, and are there once they are made", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Tray", stage: "source", parts: [{ name: "Printed feet", quantity: 4, make: true }, { name: "Felt" }] });
    const tray = async () => ai("get_project", { project: "Tray" });
    expect(await tray()).toMatchObject({ parts: { total: 2, make: 1, buy: 1 }, needs: [{ state: "make", because: "You make this yourself", short: 4 }, { state: "buy" }] });
    expect((await ai("get_shopping", {})).toBuy.map(({ name }) => name)).toEqual(["Felt"]);
    await me("save_stock", { items: [{ name: "Printed feet", need: "L-1", count: 1 }] });
    expect((await tray()).needs[0]).toMatchObject({ state: "make", because: "1 pc made, 3 pcs to go", short: 3 });
    await me("save_stock", { items: [{ item: "Printed feet", add: 3 }] });
    expect((await tray()).needs[0]!.state).toBe("have");
  });
});

describe("a decision", () => {
  const sensor = async () => {
    const w = await workshop();
    await w.ai("save_project", { name: "Air sensor", stage: "source", parts: [{ name: "Carbon dioxide sensor", undecided: "SCD41 or S8?", note: "Needs 3.3 V" }] });
    const part = async () => (await w.ai("get_project", { project: "Air sensor" })).needs[0]!;
    return { ...w, part, change: (line: object) => w.me("save_project", { project: "Air sensor", parts: [{ id: "L-1", ...line }] }) };
  };

  it("stays with the part once a question about it is answered, on the shopping list and in the next version too", async () => {
    const { ai, me, part } = await sensor();
    await ai("ask_maker", { questions: [{ title: "Which sensor?", answer: "text", need: "L-1" }] });
    await me("save_task", { task: "T-1", answer: "SCD41, about 38 EUR" });
    expect(await part()).toMatchObject({ state: "buy", undecided: null, decided: "SCD41, about 38 EUR", note: "Needs 3.3 V" });
    expect((await ai("get_shopping", {})).toBuy).toMatchObject([{ name: "Carbon dioxide sensor", decided: "SCD41, about 38 EUR", maybe: null }]);
    expect((await ai("search", { query: "SCD41", types: ["need"] })).results.map(({ id }) => id)).toEqual(["L-1"]);
    await ai("save_version", { project: "Air sensor", changes: "Smaller case" });
    expect((await part()).decided).toBe("SCD41, about 38 EUR");
    // Somebody may correct an answer.
    await me("save_task", { task: "T-1", answer: "S8" });
    expect((await part()).decided).toBe("S8");
  });

  it("can be written on the part itself, which answers the question that waits", async () => {
    const { ai, part, change } = await sensor();
    await ai("ask_maker", { questions: [{ title: "Which sensor?", answer: "text", need: "L-1" }] });
    expect((await change({ decided: "SCD41" })).notes).toEqual([`"Which sensor?" (T-1) is answered with it.`]);
    expect(await part()).toMatchObject({ state: "buy", undecided: null, decided: "SCD41" });
    expect((await ai("get_project", { project: "Air sensor" })).tasks[0]).toMatchObject({ status: "done", answer: "SCD41" });
    // A new question makes it void. Anything else about the part does not.
    await change({ quantity: 2 });
    expect((await part()).decided).toBe("SCD41");
    await change({ undecided: "With or without the breakout board?" });
    expect(await part()).toMatchObject({ state: "decide", decided: null });
  });

  it("is open again as soon as an assistant asks which one to take", async () => {
    const { ai, me, part, change } = await sensor();
    await change({ decided: "SCD41" });
    await ai("ask_maker", { questions: [{ need: "L-1", title: "Is it here?", answer: "confirm" }] });
    expect((await part()).decided).toBe("SCD41");
    await ai("ask_maker", { questions: [{ need: "L-1", title: "Would an S8 be better after all?", answer: "text" }] });
    expect((await part()).decided).toBeNull();
    await me("save_task", { task: "T-2", answer: "S8" });
    expect((await part()).decided).toBe("S8");
    // Not asked, nothing was opened.
    await me("undo", {});
    await ai("undo", {});
    expect((await part()).decided).toBe("SCD41");
  });

  it("comes from a count as well, when the question was how many are left", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 nut" }] });
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "M3 nut", quantity: 4, undecided: "Are there enough good ones?" }] });
    await ai("ask_maker", { questions: [{ title: "How many good M3 nuts are left?", answer: "number", unit: "pcs", item: "I-1", need: "L-1" }] });
    expect((await me("save_stock", { items: [{ item: "I-1", count: 6 }] })).notes).toEqual([`"How many good M3 nuts are left?" (T-1) is answered by your count: 6 pcs.`, "M3 nut (L-1) is no longer waiting for a decision."]);
    expect((await ai("get_project", { project: "Lamp" })).needs[0]).toMatchObject({ state: "have", undecided: null, decided: "6 pcs" });
  });

  it("reads without its question", async () => {
    const { ai, me, part, change } = await sensor();
    const answered = async (question: object, answer: string) => {
      const { saved } = await ai("ask_maker", { questions: [{ need: "L-1", title: "Take the SCD41?", ...question }] });
      await me("save_task", { task: saved[0]!.id, answer });
      return (await part()).decided;
    };
    expect(await answered({ answer: "confirm" }, "Yes")).toBe("Take the SCD41? Yes");
    // With nothing left to decide, a yes or a number about the part is not a choice.
    expect(await answered({ title: "Is it here?", answer: "confirm" }, "No")).toBe("Take the SCD41? Yes");
    await change({ undecided: "How long a cable?" });
    expect(await answered({ title: "How long?", answer: "number", unit: "m" }, "3")).toBe("3 m");
    expect(await answered({ title: "Which colour?", options: ["Red", "Blue"] }, "Red")).toBe("Red");
  });
});

describe("open decisions", () => {
  it("wait for the person until somebody asks about them", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Waterer", stage: "design", parts: [{ name: "Power supply", undecided: "Inside or outside?" }] });
    await ai("save_project", { name: "Someday", stage: "idea", parts: [{ name: "Sensor", undecided: "Which one?" }] });
    const open = async () => (await ai("workshop_overview", {})).toDecide;
    const waiting = async () => Object.fromEntries((await ai("list_projects", {})).projects.map(({ name, forYou }) => [name, forYou]));
    expect(await open()).toEqual([{ needId: "L-1", name: "Power supply", undecided: "Inside or outside?", projectId: "P-1", projectName: "Waterer" }]);
    expect(await waiting()).toEqual({ Waterer: 1, Someday: 0 });
    await ai("ask_maker", { questions: [{ title: "Inside or outside?", need: "L-1", options: ["Inside", "Outside"] }] });
    expect(await open()).toEqual([]);
    // Asked about, it is one question, not two things.
    expect(await waiting()).toEqual({ Waterer: 1, Someday: 0 });
  });

  it("are settled by choosing the part or ordering it, and the question goes with them", async () => {
    const { ai, me } = await workshop();
    const part = async () => (await ai("get_project", { project: "Waterer" })).needs[0]!;
    await ai("save_project", { name: "Waterer", stage: "design", parts: [{ name: "Power supply", undecided: "Inside or outside?" }] });
    await ai("ask_maker", { questions: [{ title: "Which power supply?", need: "L-1", options: ["Inside", "Outside"] }] });
    const { notes } = await me("save_order", { supplier: "Shop", lines: [{ name: "Outdoor supply 12 V", need: "L-1", quantity: 1 }] });
    expect(notes).toEqual(["Power supply (L-1) is no longer waiting for a decision.", `"Which power supply?" (T-1) is answered with it.`]);
    expect(await part()).toMatchObject({ state: "ordered", undecided: null, decided: "Outdoor supply 12 V", note: null });
    await me("undo", {});
    expect(await part()).toMatchObject({ state: "decide" });
    await me("save_project", { project: "Waterer", parts: [{ id: "L-1", undecided: null }] });
    expect((await ai("workshop_overview", {})).forYou).toEqual([]);
  });
});
