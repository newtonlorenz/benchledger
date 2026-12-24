import { afterEach, describe, expect, it } from "vitest";
import { Bench } from "@benchledger/core";
import type { OpInput, OpName, OpOutput, ProjectDetail } from "@benchledger/core";
import { nextLabel, nextLine, nextStep, standing } from "./next-step.js";

let bench: Bench | undefined;
afterEach(() => bench?.close());

type Change = { [N in OpName]: [op: N, input: OpInput<N>] }[OpName];
type Run = OpOutput<"save_run">["run"];

/** A real workshop with one project, the lamp, and what comes next in it. */
async function lamp(...changes: Change[]) {
  bench = await Bench.open({ analyse: false });
  const run = <N extends OpName>(op: N, input: OpInput<N>): Promise<OpOutput<N>> => bench!.run(op, input, { actor: { kind: "agent", name: "Claude Code" } });
  for (const [op, input] of changes) await run(op, input as never);
  const project = await run("get_project", { project: "Lamp" });
  return { project, ...nextStep(project, Date.now()) };
}
const save = (input: OpInput<"save_project"> = {}): Change => ["save_project", { ...(input.project ? {} : { name: "Lamp" }), ...input }];
const again = (input: OpInput<"save_project">): Change => save({ project: "Lamp", ...input });
const job = (input: OpInput<"save_run"> = {}): Change => ["save_run", { project: "Lamp", title: "Shade", process: "print", ...input }];
const judged = (verdict: "works" | "needs_work" | "failed"): Change => ["save_version", { project: "Lamp", version: "v1", verdict }];
const v2: Change = ["save_version", { project: "Lamp" }];
const minutesAgo = (n: number): string => new Date(Date.now() - n * 60_000).toISOString();

type File = ProjectDetail["files"][number];
/** Files and what was made of them, without sending any: what comes next only looks at their names. */
const withFiles = (project: ProjectDetail, ...files: [name: string, kind: File["kind"], version?: string][]): ProjectDetail => ({
  ...project,
  files: files.map(([name, kind, label]) => ({ id: `F-${name}`, name, kind, replacedBy: null, versionId: project.allVersions.find((one) => one.label === label)?.id ?? project.currentVersion!.id }) as File)
});
const nextWith = (project: ProjectDetail, ...files: Parameters<typeof withFiles>[1][]) => nextStep(withFiles(project, ...files), Date.now());

const stock: Change = ["save_stock", { items: [{ name: "Insert", count: 9 }, { name: "Bambu Lab P1S", kind: "machine" }] }];
const [INSERT, GLAND, CABLE] = [{ name: "Insert", quantity: 4 }, { name: "Gland" }, { name: "Cable", undecided: "White or black?" }];
const STEPS = [{ title: "Press the inserts", needs: ["Insert"] }, { title: "Fit the gland", needs: ["Gland"] }];
const BEGUN = [{ ...STEPS[0]!, done: true }, STEPS[1]!];
const day = new Date(Date.now() + 86_400_000);
const tomorrow = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
const ordered: Change = ["save_order", { supplier: "Bolt and Barrow", expectedAt: tomorrow, lines: [{ name: "Gland", need: "L-2" }] }];
const question: Change = ["ask_maker", { project: "Lamp", questions: [{ title: "Does the shade fit?", answer: "confirm" }] }];

describe("what comes next in a project", () => {
  // Every state once: what the page says, its main button, and the second one.
  it.each<[state: string, line: string, action: string | null, also: string | null, changes: Change[]]>([
    ["archived, whatever is open", "Archived just now.", "Bring it back", null, [save({ checks: [{ name: "No hum", result: "fail" }] }), again({ archived: true })]],
    ["running", "v1 is printing on Bambu Lab P1S, about 17 min left.", "Done or failed", null, [stock, save({ checks: [{ name: "No hum", result: "fail" }] }), job({ machine: "Bambu Lab P1S", status: "running", startedAt: minutesAgo(13), estimateMinutes: 30 })]],
    ["running for too long, beside another", "v1 should be done by now. One more is under way.", "Done or failed", null, [save(), job({ process: "mill", status: "running", startedAt: minutesAgo(90), estimateMinutes: 30 }), job({ title: "Lid", status: "running" })]],
    ["finished and works", "Finished. v1 works.", null, null, [save(), judged("works"), again({ stage: "done" })]],
    ["finished, and nobody said how it did", "Finished. Did v1 do its job?", "Say how v1 turned out", null, [save(), job({ outcome: "good" }), again({ stage: "done" })]],
    ["finished, not that well", "Finished.", null, null, [save(), judged("needs_work"), again({ stage: "done" })]],
    ["only a name", "Nothing is planned yet.", null, null, [save()]],
    ["a failed check, whatever else is open", "v1 failed 1 check: No hum.", "Start v2", null, [save({ parts: [CABLE], checks: [{ name: "No hum", result: "fail" }, { name: "Stays cool" }] })]],
    ["a failed check in a version that needs work", "v1 needs work. Failed: No hum.", "Start v2", null, [save({ checks: [{ name: "No hum", result: "fail" }] }), judged("needs_work")]],
    ["somebody says it works, against a check", "v1 works.", "Mark as finished", null, [save({ checks: [{ name: "No hum", result: "fail" }] }), judged("works")]],
    ["a question", "Waiting for you: Does the shade fit? And 1 more thing.", "Answer it", null, [save({ parts: [CABLE] }), question]],
    ["a question in the middle of building", "Waiting for you: Does the shade fit?", "Answer it", "Carry on building", [stock, save({ parts: [INSERT, GLAND], steps: BEGUN }), question]],
    ["a part to decide", "Still to decide: Cable. White or black?", "Decide", null, [save({ parts: [CABLE] })]],
    ["a print that is planned", "Shade is planned.", "It is printing now", null, [save(), job({ status: "planned" })]],
    ["a print that failed", "Shade failed.", "I am printing it again", null, [save(), job({ outcome: "failed" })]],
    ["a job by hand that failed", "Board failed.", "I am soldering it again", null, [save(), job({ title: "Board", process: "solder", outcome: "failed" })]],
    ["everything here, nothing begun", "v1 is ready to be built, in 1 step.", "Build it", null, [stock, save({ parts: [INSERT], steps: [STEPS[0]!] })]],
    ["parts to buy, and the first step can be done", "Still to buy: Gland.", "Get the parts", "Build it", [stock, save({ parts: [INSERT, GLAND], steps: STEPS })]],
    ["parts to buy for the first step", "Still to buy: Gland.", "Get the parts", null, [stock, save({ parts: [INSERT, GLAND], steps: STEPS.toReversed() })]],
    ["parts to buy, and nobody said which step takes what", "Still to buy: Gland.", "Get the parts", null, [stock, save({ parts: [INSERT, GLAND], steps: [{ title: "Put it together" }] })]],
    ["a part to make", "Still to make: Gland.", "Print or job", "Build it", [stock, save({ parts: [INSERT, { ...GLAND, make: true }], steps: STEPS })]],
    ["building, and a step can be done", "1 of 3 steps are done. Next: Close the lid.", "Carry on building", null, [stock, save({ parts: [INSERT, GLAND], steps: [...BEGUN, { title: "Close the lid" }] })]],
    ["building, and the rest waits for a part", "Still to buy: Gland.", "Get the parts", "Carry on building", [stock, save({ parts: [INSERT, GLAND], steps: BEGUN })]],
    ["ordered, nothing to do until then", `Waiting for Gland, expected tomorrow.`, null, null, [stock, save({ parts: [INSERT, GLAND], steps: STEPS.toReversed() }), ordered]],
    ["ordered, and the first step can be done", "Waiting for Gland, expected tomorrow. The first step can be done already.", "Build it", null, [stock, save({ parts: [INSERT, GLAND], steps: STEPS }), ordered]],
    ["ordered in the middle of building", "Waiting for Gland, expected tomorrow.", null, "Carry on building", [stock, save({ parts: [INSERT, GLAND], steps: BEGUN }), ordered]],
    ["printed", "v1 is printed. Try it out.", "How did v1 turn out?", null, [save(), job({ outcome: "good" })]],
    ["milled, and not tried in every way", "v1 is milled. 1 check is left.", "How did v1 turn out?", null, [save({ checks: [{ name: "No hum" }] }), job({ process: "mill", outcome: "usable" })]],
    ["built", "v1 is built. Try it out.", "How did v1 turn out?", null, [stock, save({ parts: [INSERT], steps: [BEGUN[0]!] })]],
    ["something for an assistant", "Next for an assistant: Draw it.", null, null, [save({ tasks: [{ title: "Draw it" }] })]],
    ["all parts here and nothing made", "Nothing has been made of v1 yet.", "Print or job", null, [stock, save({ parts: [INSERT] })]],
    ["a new version of next to nothing", "Nothing has been made of v2 yet.", "Add its files", null, [save(), judged("failed"), v2]]
  ])("%s", async (_, line, action, also, changes) => {
    const next = await lamp(...changes);
    expect([next.line, next.action?.label ?? null, next.also?.label ?? null]).toEqual([line, action, also]);
  });

  it("leads to the right place", async () => {
    expect((await lamp(save({ parts: [CABLE] }), question)).action).toMatchObject({ href: "/projects/lamp/tasks/T-1" });
    expect((await lamp(save({ parts: [CABLE] }))).action).toMatchObject({ href: "/projects/lamp/parts/L-1" });
    expect(await lamp(stock, save({ parts: [INSERT, GLAND], steps: BEGUN }))).toMatchObject({ action: { href: "/projects/lamp/parts" }, also: { href: "/projects/lamp/build" } });
    expect((await lamp(save(), job({ status: "running" }))).action).toMatchObject({ kind: "finish", run: { title: "Shade" } });
  });

  it("asks for the result only once the time of a print is over, or when nobody knows how long it takes", async () => {
    const early = async (input: OpInput<"save_run">) => (await lamp(save(), job({ status: "running", ...input }))).action;
    expect([await early({ startedAt: minutesAgo(13), estimateMinutes: 30 }), await early({ startedAt: minutesAgo(90), estimateMinutes: 30 }), await early({})]).toMatchObject([{ early: true }, { early: false }, { early: false }]);
  });

  it("calls a photo a photo", async () => {
    expect((await lamp(save(), ["ask_maker", { project: "Lamp", questions: [{ title: "Show me the wiring", answer: "photo" }] }])).action).toMatchObject({ label: "Add the photo" });
  });

  // C6: the stage says "making" as soon as anything was started, also when nothing came of it.
  it("does not ask how it turned out when all that was made has failed", async () => {
    const next = await lamp(save({ stage: "make", checks: [{ name: "No hum" }] }), job({ outcome: "failed" }));
    expect(next).toMatchObject({ project: { stage: "make" }, line: "Shade failed." });
    expect((await lamp(save({ stage: "make", checks: [{ name: "No hum" }] }))).line).toBe("Nothing has been made of v1 yet.");
  });
});

describe("what to make next", () => {
  it("is the file of this version, in the words of the machine", async () => {
    const { project } = await lamp(save({ parts: [{ name: "Wall screw" }] }));
    expect(nextWith(project, ["hook.stl", "model"])).toMatchObject({ line: "v1 has not been printed yet.", action: { kind: "make", label: "I am printing it", fileId: "F-hook.stl" } });
    expect(nextWith(project, ["tray.nc", "gcode"]).action).toMatchObject({ label: "I am milling it" });
    // A picture of the whole thing is only for looking at.
    expect(nextWith(project, ["assembly.glb", "model"]).action).toMatchObject({ label: "Get the parts" });
    // Two models could be meant, so the form asks which.
    expect(nextWith(project, ["box.stl", "model"], ["lid.stl", "model"]).action).toEqual({ kind: "make", label: "I am printing it" });
  });

  it("is the same again after a failure, or the newer file", async () => {
    const { project } = await lamp(save(), job({ outcome: "failed" }));
    const [run] = project.runs as [Run];
    expect(nextStep(project, Date.now()).action).toMatchObject({ kind: "make", like: { id: run.id } });
    const of = (fileId: string): ProjectDetail => ({ ...project, runs: [{ ...run, fileId }] });
    expect(nextWith(of("F-shade.stl"), ["shade.stl", "model"]).action).toMatchObject({ like: { id: run.id } });
    expect(nextWith(of("F-old"), ["shade.stl", "model"])).toMatchObject({ line: "Shade failed.", action: { label: "I am printing it again", fileId: "F-shade.stl" } });
  });

  it("is the other half, once one half is printed", async () => {
    const { project } = await lamp(save(), job({ outcome: "good" }));
    const made = (fileId: string | null): ProjectDetail => ({ ...project, runs: project.runs.map((run) => ({ ...run, fileId })) });
    const files: Parameters<typeof withFiles>[1][] = [["shade.stl", "model"], ["base-plate.stl", "model"], ["shade.step", "model"], ["whole-lamp.step", "model"]];
    expect(nextWith(made("F-shade.stl"), ...files)).toMatchObject({ line: "Base plate has not been printed yet.", action: { fileId: "F-base-plate.stl" } });
    // Nobody wrote down which file it was, so nothing is claimed.
    expect(nextWith(made(null), ...files).line).toBe("v1 is printed. Try it out.");
  });

  it("is the file itself, when a new version has none and the one before did", async () => {
    const { project } = await lamp(save({ parts: [GLAND] }), judged("needs_work"), v2);
    expect(nextWith(project, ["shade.stl", "model", "v1"])).toMatchObject({ line: "v2 has no file yet.", action: { kind: "upload", label: "Add the v2 file" }, also: { label: "Get the parts" } });
    expect(nextWith(project, ["shade.stl", "model", "v1"], ["shade-2.stl", "model"]).line).toBe("v2 has not been printed yet.");
    // A photo is no model, and there was none before either.
    expect(nextWith(project, ["photo.jpg", "image", "v1"]).line).toBe("Still to buy: Gland.");
  });
});

describe("the same on a card", () => {
  const card = async (...changes: Parameters<typeof lamp>): Promise<string> => nextLine((await lamp(...changes)).project);

  it("never repeats what was written before", async () => {
    expect(await card(save({ where: "Waits for the shade." }))).toBe("An idea so far.");
    expect(await card(stock, save({ stage: "idea", parts: [INSERT] }))).toBe("An idea, and all its parts are here.");
    // Bought once and not counted since: nobody knows.
    expect(await card(["save_order", { supplier: "Bolt and Barrow", status: "arrived", lines: [{ name: "Hinge", quantity: 2 }] }], save({ stage: "idea", parts: [{ name: "Hinge", quantity: 2 }, { name: "Foil", optional: true }] }))).toBe("An idea so far.");
    expect(await card(save({ where: "Waits for the shade.", stage: "done" }))).toBe("Finished.");
    expect(await card(save({ where: "Waits for the shade.", stage: "make", parts: [{ name: "Gland" }] }))).toBe("1 part to buy.");
    expect(await card(save(), ["save_version", { project: "Lamp", version: "v1", verdict: "failed" }])).toBe("v1 failed. Next is v2.");
    expect(await card(save(), ["ask_maker", { project: "Lamp", questions: [{ title: "White or black?", answer: "text" }] }])).toBe("White or black?");
  });

  it("says what is running", async () => {
    const { project } = await lamp(save(), job({ status: "running" }));
    expect(nextLine(project, project.runs)).toBe("v1 is printing.");
  });

  it("says what came out last, and nothing of what failed", async () => {
    const made = async (...changes: Change[]): Promise<string> => {
      const { project } = await lamp(...changes);
      return nextLine(project, project.runs);
    };
    expect(await made(save(), job({ outcome: "good" }))).toBe("v1 is printed. Try it out.");
    // There are parts to put in first, and the card does not know the steps.
    expect(await made(stock, save({ parts: [INSERT] }), job({ outcome: "good" }))).toBe("v1 is printed.");
    expect(await made(save(), job({ outcome: "failed" }))).toBe("v1 has no result yet.");
  });
});

describe("where a version stands", () => {
  const stands = async (...changes: Change[]): Promise<string | null> => {
    const { project } = await lamp(...changes);
    return standing(project, project.allVersions.at(-1)!);
  };

  it("is said when something came out well and nobody tried it yet", async () => {
    expect(await stands(save(), job({ outcome: "good" }))).toBe("Printed, not tried yet");
    expect(await stands(save(), job({ process: "mill", outcome: "good" }))).toBe("Milled, not tried yet");
    expect(await stands(save(), job({ outcome: "good" }), job({ title: "Lamp", process: "assemble", outcome: "good" }))).toBe("Built, not tried yet");
  });

  it("is left to the verdict otherwise", async () => {
    expect([await stands(save()), await stands(save(), job({ outcome: "failed" })), await stands(save(), job({ outcome: "usable" })), await stands(save(), job({ outcome: "good" }), judged("works")), await stands(save(), job({ outcome: "good" }), v2)]).toEqual([null, null, null, null, null]);
  });

  it("does not take a trial for the thing itself, and claims nothing right after a failure", async () => {
    expect(await stands(save(), job({ title: "Test pocket in an offcut", process: "mill", outcome: "good" }))).toBeNull();
    expect(await stands(save(), job({ outcome: "good" }), job({ title: "Lid", outcome: "failed" }))).toBeNull();
  });

  it("does not call half of it built, or tried when half of the checks are done", async () => {
    const put = job({ title: "Lamp", process: "assemble", outcome: "good" });
    expect(await stands(stock, save({ parts: [INSERT, GLAND], steps: BEGUN }), put)).toBe("Partly built, not tried yet");
    expect(await stands(save({ checks: [{ name: "No hum", result: "pass" }, { name: "Stays cool" }] }), put)).toBe("Built, 1 check left");
  });

  it("does not call half of it printed", async () => {
    const { project } = await lamp(save(), job({ outcome: "good" }));
    const made = { ...project, runs: project.runs.map((run) => ({ ...run, fileId: "F-shade.stl" })) };
    expect(standing(withFiles(made, ["shade.stl", "model"], ["lid.stl", "model"]), project.allVersions[0]!)).toBe("Partly printed, not tried yet");
  });
});

it("counts versions the way the workshop does", () => {
  expect(nextLabel([{ label: "v1", number: 1 }])).toBe("v2");
  expect(nextLabel([{ label: "Tall", number: 1 }, { label: "v3", number: 2 }])).toBe("v4");
});
