import type { ItemBrief, Need, ProjectDetail, Run } from "@benchledger/core/contract";
import { describe, expect, it } from "vitest";
import { toGather } from "./build-plan.js";

const screws = { id: "I-1", name: "M3 screw", kind: "part", unit: "pcs", quantity: 4 } as ItemBrief;
const need = (over: Partial<Need>): Need => ({ id: "L-1", name: "Screw", quantity: 4, unit: "pcs", item: screws, use: screws, alternatives: [], optional: false, reusable: false, setAside: 0, used: 0, state: "have", because: "4 pcs in stock", ...over }) as Need;
const project = (used: number, ...needs: Need[]): ProjectDetail => ({
  needs, currentVersion: { id: "V-1" }, runs: [{ id: "R-1", versionId: "V-1", status: "done", outcome: "success", process: "assemble", stockTaken: true, createdAt: "2026-05-01", materials: [{ itemId: "I-1", amount: used, unit: "pcs" }] } as unknown as Run]
}) as ProjectDetail;
const left = (from: ProjectDetail, since?: string) => toGather(from, since).map(({ id, quantity }) => [id, quantity]);

describe("what still has to be fetched", () => {
  it("is what is not in yet, whichever way the rest got there", () => {
    expect(left(project(0, need({ used: 4 }), need({ id: "L-2", used: 1 }), need({ id: "L-3" })))).toEqual([["L-2", 3], ["L-3", 4]]);
    // A tool, or a part of which none is needed, stays on the list.
    expect(left(project(0, need({ quantity: 0 }), need({ id: "L-2", reusable: true })))).toEqual([["L-1", 0], ["L-2", 4]]);
  });

  it("begins again for another one, and takes what went into that for the parts that are needed first", () => {
    const [extra, screw] = [need({ id: "L-0", optional: true, used: 4 }), need({ used: 4 })];
    const another = (used: number) => left(project(used, extra, screw), "2026-04-01");
    expect(another(0)).toEqual([["L-0", 4], ["L-1", 4]]);
    expect(another(4)).toEqual([["L-0", 4]]);
    expect(another(6)).toEqual([["L-0", 2]]);
    expect(another(3)).toEqual([["L-0", 4], ["L-1", 1]]);
    expect(toGather(project(0, screw), "2026-04-01")[0]).toMatchObject({ used: 0 });
  });
});
