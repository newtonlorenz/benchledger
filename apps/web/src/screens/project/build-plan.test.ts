import type { ItemBrief, Need, ProjectDetail, Run } from "@benchledger/core/contract";
import { describe, expect, it } from "vitest";
import { toGather } from "./build-plan.js";

const screws = { id: "I-1", name: "M3 screw", kind: "part", unit: "pcs", quantity: 4 } as ItemBrief;
const need = (over: Partial<Need>): Need => ({ id: "L-1", name: "Screw", quantity: 4, unit: "pcs", item: screws, use: screws, alternatives: [], optional: false, reusable: false, setAside: 0, state: "have", because: "4 pcs in stock", ...over }) as Need;
const project = (used: number, ...needs: Need[]): ProjectDetail => ({
  needs, currentVersion: { id: "V-1" }, runs: [{ id: "R-1", versionId: "V-1", status: "done", outcome: "success", process: "assemble", stockTaken: true, createdAt: "2026-05-01", materials: [{ itemId: "I-1", amount: used, unit: "pcs" }] } as unknown as Run]
}) as ProjectDetail;
const left = (from: ProjectDetail) => toGather(from).map(({ id, quantity }) => [id, quantity]);

describe("what still has to be fetched", () => {
  it("takes what was used for the parts that are needed, before the optional ones", () => {
    const extra = need({ id: "L-0", optional: true });
    expect(left(project(4, extra, need({})))).toEqual([["L-0", 4]]);
    expect(left(project(6, extra, need({})))).toEqual([["L-0", 2]]);
    expect(left(project(3, extra, need({})))).toEqual([["L-0", 4], ["L-1", 1]]);
  });

  it("does not count the same screws for two parts", () => {
    expect(left(project(4, need({ because: "Already used" }), need({ id: "L-2" })))).toEqual([["L-2", 4]]);
    expect(left(project(8, need({ because: "Already used" }), need({ id: "L-2", because: "Already used" })))).toEqual([]);
  });
});
