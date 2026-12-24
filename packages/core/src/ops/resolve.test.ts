import { describe, expect, it } from "vitest";
import { workshop } from "../testing/bench.js";

describe("names", () => {
  it("changes only what was named in full, and offers what comes close", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Black PETG-CF, Polymaker", count: 1000, unit: "g" }] });
    await ai("save_project", { name: "Lamp shade for the hall" });
    await expect(ai("save_stock", { items: [{ item: "black petg", use: 300 }] })).rejects.toMatchObject({
      code: "not_found", message: `There is no stock item called "black petg". Did you mean Black PETG-CF, Polymaker (I-1)?`, details: { candidates: [{ id: "I-1" }] }
    });
    await expect(ai("save_project", { project: "Lamp", archived: true })).rejects.toMatchObject({ code: "not_found", details: { candidates: [{ id: "P-1" }] } });
    expect((await ai("save_stock", { items: [{ item: "black PETG-CF polymaker", use: 300 }] })).saved[0]!.quantity).toBe(700);
    // Looking changes nothing, so part of a name is enough.
    expect((await ai("get_item", { item: "black petg" })).item.id).toBe("I-1");
    expect((await ai("get_project", { project: "Lamp" })).id).toBe("P-1");
  });

  it("does not read one size as another", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "M2.5x6 screws", count: 50 }, { name: "M20 bolts", count: 4 }] });
    const { needs, notes } = await ai("save_project", { name: "Box", parts: [{ name: "M2 screws" }, { name: "M2 bolts" }] });
    expect(needs.map((need) => need.itemId)).toEqual([null, null]);
    expect(notes).toEqual([]);
    await expect(ai("get_item", { item: "M2 screws" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("prefers something really called P1 over the code P-1", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    await ai("save_project", { name: "P1" });
    await ai("save_project", { project: "P1", where: "Belt replaced" });
    expect((await ai("get_project", { project: "P-2" })).where).toBe("Belt replaced");
    expect((await ai("get_project", { project: "P-1" })).where).toBeNull();
    expect((await ai("get_project", { project: "p2" })).id).toBe("P-2");
  });
});
