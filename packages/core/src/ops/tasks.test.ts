import { describe, expect, it } from "vitest";
import { workshop } from "../testing/bench.js";

describe("asking the person", () => {
  it("queues a question, takes the answer and shows it to the next assistant", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Lamp" });
    const { saved } = await ai("ask_maker", { project: "Lamp", questions: [{ title: "Does the lid close flush?", answer: "confirm" }, { title: "Which finish?", options: ["Matte", "Gloss"] }] });
    expect(saved).toMatchObject([{ id: "T-1", who: "you", status: "open", answerKind: "confirm", askedBy: { name: "Claude Code" } }, { answerKind: "choice", options: ["Matte", "Gloss"] }]);
    const twice = await ai("ask_maker", { project: "Lamp", questions: [{ title: "does the lid close flush" }] });
    expect(twice).toMatchObject({ saved: [{ id: "T-1" }], notes: [`"Does the lid close flush?" is already waiting for an answer (T-1).`] });
    expect((await ai("workshop_overview", {})).forYou.map((task) => task.id)).toEqual(["T-1", "T-2"]);
    await me("save_task", { task: "T-1", answer: "No, 1 mm gap at the back" });
    const overview = await ai("workshop_overview", {});
    expect(overview.forYou.map((task) => task.id)).toEqual(["T-2"]);
    expect(overview.answered).toMatchObject([{ id: "T-1", status: "done", answer: "No, 1 mm gap at the back", projectName: "Lamp" }]);
    expect(overview.recent[0]!.summary).toBe(`Answered "Does the lid close flush?": No, 1 mm gap at the back`);
    await expect(ai("ask_maker", { questions: [{ title: "Pick", answer: "choice", options: ["One"] }] })).rejects.toThrow(/at least two options/u);
  });

  it("turns a number answered at the shelf into a count", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 nut", estimate: 100 }] });
    await ai("ask_maker", { questions: [{ title: "How many M3 nuts are left?", answer: "number", unit: "pcs", item: "M3 nut" }] });
    await me("save_task", { task: "T-1", answer: "37" });
    expect((await ai("get_item", { item: "M3 nut" })).item).toMatchObject({ quantity: 37, confidence: "counted" });
    await me("undo", {});
    expect((await ai("get_item", { item: "M3 nut" })).item).toMatchObject({ quantity: 100, confidence: "estimated" });
    expect((await ai("workshop_overview", {})).forYou).toHaveLength(1);
  });

  it("reads what people type as a number, and counts nothing when it is not an amount", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Washer", count: 500 }, { name: "Resin", unit: "g", count: 700 }] });
    const answer = async (item: string, unit: string, typed: string) => {
      const { saved } = await ai("ask_maker", { questions: [{ title: `How much ${item} for "${typed}"?`, answer: "number", unit, item }] });
      const { task, notes } = await me("save_task", { task: saved[0]!.id, answer: typed });
      return [task.status, (await ai("get_item", { item })).item.quantity, notes];
    };
    expect(await answer("Washer", "pcs", "")).toEqual(["open", 500, []]);
    expect(await answer("Washer", "pcs", "1,250")).toEqual(["done", 1250, ["Washer is now counted as 1,250 pcs."]]);
    expect(await answer("Washer", "pcs", "2.5")).toEqual(["done", 1250, [`"2.5" is not a clear amount in pcs, so the stock of Washer was left alone. Save a count if it should change.`]]);
    expect(await answer("Resin", "g", "812,5")).toEqual(["done", 812.5, ["Resin is now counted as 812.5 g."]]);
    expect(await answer("Resin", "g", "1,250")).toEqual(["done", 1250, ["Resin is now counted as 1,250 g."]]);
    expect(await answer("Resin", "g", "1.2 kg")).toEqual(["done", 1200, ["Resin is now counted as 1,200 g."]]);
    expect(await answer("Resin", "g", "half")).toEqual(["done", 1200, [`"half" is not a clear amount in g, so the stock of Resin was left alone. Save a count if it should change.`]]);
  });

  it("keeps who answered, and says when an assistant passed it on", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Lamp" });
    await ai("ask_maker", { project: "Lamp", questions: [{ title: "Is the wiring insulated?", answer: "confirm" }, { title: "How hot does it get?", answer: "number", unit: "C" }, { title: "Tighten the lid" }] });
    const last = async () => (await ai("list_activity", { limit: 1 })).activity[0]!.summary;
    await expect(ai("save_project", { project: "Lamp", tasks: [{ id: "T-1", status: "done" }] })).rejects.toThrow(/T-1 is a question for the person/u);
    await expect(ai("save_task", { task: "T-1", status: "done" })).rejects.toThrow(/T-1 is a question for the person/u);
    expect((await me("save_task", { task: "T-1", answer: "Yes" })).task).toMatchObject({ status: "done", answeredBy: { kind: "person", name: "You" } });
    const passed = await ai("save_project", { project: "Lamp", tasks: [{ id: "T-2", answer: "41" }] });
    expect(passed.tasks[0]).toMatchObject({ status: "done", answer: "41", answeredBy: { kind: "agent", name: "Claude Code" } });
    expect(await last()).toBe(`Passed on your answer to "How hot does it get?" in Lamp: 41 C`);
    await ai("save_task", { task: "T-3", status: "done" });
    expect(await last()).toBe(`Passed on that "Tighten the lid" is done`);
    expect((await me("save_task", { task: "T-3", status: "open" })).task).toMatchObject({ answeredAt: null, answeredBy: null });
  });

  it("settles the part a question was about", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Shelf", stage: "source", parts: [{ name: "Wall screw", undecided: "What is the wall made of?" }] });
    const { saved } = await ai("ask_maker", { questions: [{ title: "What is the wall made of?", options: ["Brick", "Plaster"], need: "L-1" }] });
    expect(saved[0]).toMatchObject({ projectId: "P-1", needId: "L-1" });
    const state = async () => (await ai("get_project", { project: "Shelf" })).needs[0]!.state;
    expect(await state()).toBe("decide");
    expect((await me("save_task", { task: "T-1", answer: "Brick" })).notes).toEqual(["Wall screw (L-1) is no longer waiting for a decision."]);
    expect(await state()).toBe("buy");
    await me("undo", {});
    expect(await state()).toBe("decide");
    await me("save_task", { task: "T-1", status: "dropped" });
    expect(await state()).toBe("decide");
    await ai("save_project", { name: "Lamp" });
    await expect(ai("ask_maker", { project: "Lamp", questions: [{ title: "Which?", need: "L-1" }] })).rejects.toThrow(/L-1 belongs to another project/u);
  });

  it("adds, finishes, reopens and drops single tasks", async () => {
    const { me } = await workshop();
    const { task } = await me("save_task", { title: "Sharpen chisels" });
    expect(task).toMatchObject({ who: "you", projectId: null });
    expect((await me("save_task", { task: task.id, status: "done" })).task.answeredAt).not.toBeNull();
    expect((await me("save_task", { task: task.id, status: "open" })).task.answeredAt).toBeNull();
    await me("save_task", { task: task.id, status: "dropped" });
    expect((await me("list_activity", {})).activity.map((entry) => entry.summary)).toEqual([`Dropped "Sharpen chisels"`, `Reopened "Sharpen chisels"`, `Finished "Sharpen chisels"`, `Added the task "Sharpen chisels"`]);
    await expect(me("save_task", {})).rejects.toThrow(/needs a title/u);
  });
});

describe("remembering", () => {
  it("keeps one current value for a fact and the old one on record", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    await ai("add_notes", { notes: [{ type: "fact", title: "Socket diameter", value: "42.9", unit: "mm", basis: "spec", project: "Lamp" }] });
    const second = await ai("add_notes", { notes: [{ type: "fact", title: "Socket diameter", value: "42.4", unit: "mm", basis: "measured", project: "Lamp" }, { type: "decision", title: "Use PETG", body: "PLA softens near the bulb", project: "Lamp", version: "v1" }] });
    expect(second.notes).toEqual(["N-2 replaces N-1, which said 42.9 mm, from a data sheet."]);
    const { notes } = await ai("get_project", { project: "Lamp" });
    expect(notes.map(({ id, supersededBy, versionId }) => ({ id, supersededBy, versionId }))).toEqual([{ id: "N-3", supersededBy: null, versionId: "V-1" }, { id: "N-2", supersededBy: null, versionId: null }, { id: "N-1", supersededBy: "N-2", versionId: null }]);
    expect((await ai("add_notes", { notes: [{ type: "decision", title: "use petg", body: "PLA softens near the bulb", project: "Lamp" }] })).notes).toEqual([`"Use PETG" was already saved (N-3).`]);
    await ai("remove", { id: "N-2" });
    expect((await ai("get_project", { project: "Lamp" })).notes.find((note) => note.id === "N-1")!.supersededBy).toBeNull();
  });

  it("knows a measurement again after somebody links the part to it", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Hose", count: 2, unit: "m" }] });
    await ai("save_project", { name: "Waterer" });
    const hose = { type: "fact", title: "Hose diameter", unit: "mm", project: "Waterer" } as const;
    await ai("add_notes", { notes: [{ ...hose, value: "8.0" }] });
    expect((await ai("add_notes", { notes: [{ ...hose, value: "8.1", item: "Hose" }] })).notes).toEqual(["N-2 replaces N-1, which said 8.0 mm."]);
    // Outside a project, the width of one thing says nothing about the width of another.
    expect((await ai("add_notes", { notes: [{ type: "fact", title: "Width", value: "10" }, { type: "fact", title: "Width", value: "12", item: "Hose" }] })).notes).toEqual([]);
    expect((await ai("list_activity", { limit: 1 })).activity[0]!.summary).toBe("Saved 2 notes: Width, and 1 more");
  });

  it("takes a better source or another unit for the same value as news", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    const fact = { type: "fact", title: "Socket diameter", value: "42.4", project: "Lamp" } as const;
    await ai("add_notes", { notes: [{ ...fact, unit: "cm", basis: "assumed" }] });
    const measured = await ai("add_notes", { notes: [{ ...fact, unit: "mm", basis: "measured" }] });
    expect(measured).toMatchObject({ saved: [{ id: "N-2", unit: "mm", basis: "measured" }], notes: ["N-2 replaces N-1, which said 42.4 cm, assumed."] });
    expect((await ai("add_notes", { notes: [fact] })).notes).toEqual([`"Socket diameter" was already saved (N-2).`]);
    const tagged = await ai("add_notes", { notes: [{ ...fact, tags: ["fit"] }] });
    expect(tagged).toMatchObject({ saved: [{ id: "N-2", basis: "measured", tags: ["fit"] }], notes: [`"Socket diameter" was already saved (N-2). Its links or tags were updated.`] });
    expect((await ai("add_notes", { notes: [{ ...fact, title: "Board thickness", value: "12", unit: "mm", basis: "told" }] })).saved[0]!.basis).toBe("told");
  });

  it("edits, links to a run, and replaces on request", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    await ai("save_run", { project: "Lamp", title: "Collar" });
    const { saved } = await ai("add_notes", { notes: [{ type: "problem", title: "Collar split", run: "R-1" }] });
    expect(saved[0]).toMatchObject({ projectId: "P-1", versionId: "V-1", runId: "R-1", projectName: "Lamp" });
    expect((await ai("add_notes", { notes: [{ id: "N-1", body: "Along the layer line" }] })).saved[0]).toMatchObject({ type: "problem", title: "Collar split", body: "Along the layer line" });
    await ai("add_notes", { notes: [{ type: "lesson", title: "Print collars flat", replaces: "N-1" }] });
    expect((await ai("fetch", { id: "N-1" })).data).toMatchObject({ supersededBy: "N-2" });
    await expect(ai("add_notes", { notes: [{ body: "no title" }] })).rejects.toThrow(/needs a title/u);
    await expect(ai("add_notes", { notes: [{ title: "x", version: "v1" }] })).rejects.toThrow(/which project/u);
  });
});
