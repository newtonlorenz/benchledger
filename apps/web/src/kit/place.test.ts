import { describe, expect, it } from "vitest";
import { pageOf, placeOf } from "./place.js";

type Address = [path: string, search: string];

describe("what counts as the same place, and as the same page of it", () => {
  it.each<[what: string, one: Address, other: Address, samePlace: boolean, samePage: boolean]>([
    ["the tabs of a project", ["/projects/lamp", ""], ["/projects/lamp/parts", ""], true, false],
    ["a task and the overview it is on", ["/projects/lamp", ""], ["/projects/lamp/tasks/T-1", ""], true, true],
    ["a version and the overview it is on", ["/projects/lamp", ""], ["/projects/lamp/versions/v2", ""], true, true],
    ["a file and the list it lies on", ["/projects/lamp/files", ""], ["/projects/lamp/files/F-1", ""], true, true],
    ["two projects", ["/projects/lamp", ""], ["/projects/shelf", ""], false, false],
    ["a list and one thing in it", ["/stock", ""], ["/stock/I-1", ""], false, false],
    ["a filter on a list", ["/stock", ""], ["/stock", "?status=low"], true, true],
    ["a project and its build", ["/projects/lamp", ""], ["/projects/lamp/build", ""], false, false],
    ["the runs and one of them", ["/projects/lamp/runs", ""], ["/projects/lamp/runs/R-1", ""], false, false],
    ["a machine and one of its runs", ["/machines/I-4", ""], ["/machines/I-4", "?run=R-1"], false, false]
  ])("%s", (_, one, other, samePlace, samePage) => {
    expect(placeOf(...one) === placeOf(...other)).toBe(samePlace);
    expect(pageOf(...one) === pageOf(...other)).toBe(samePage);
  });

  it("knows the way up from a page to the one above it", () => {
    for (const path of ["/projects/lamp/parts", "/projects/lamp/runs/R-1", "/projects/lamp/build"]) expect(pageOf(path, "")).toMatch(/^projects\/lamp\//u);
  });
});
