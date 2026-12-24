/** The rarer things an old workshop may hold, and the words they turn into. */
import { describe, expect, it } from "vitest";
import { bringOver } from "./testing/bring-over.js";
import { WEBP, currentInstall, item, sha } from "./testing/install.js";
import type { Install } from "./testing/install.js";

const AT = "2026-10-06T10:00:00.000Z";
const setItem = (old: Install, id: string, details: object): void => {
  old.db.prepare("UPDATE inventory_items SET source_json = ? WHERE id = ?").run(JSON.stringify(details), id);
};

describe("items", () => {
  it("writes down whatever has no field of its own", async () => {
    const old = currentInstall();
    setItem(old, "caliper", {
      vendor: "Tool Shop", ordered: "last spring", unit_price: 30, currency: "EUR", note_to_self: "Battery is LR44",
      benchLedger: {
        condition: "worn", tags: ["a tag that goes on for far longer than any tag should ever go", "measuring"], evidence: { state: "physically_counted", source: "Bench check", note: "in its box", observedAt: AT },
        links: [{ supplier: "Tool Shop", url: "ftp://example.com/x", label: "Spare battery" }]
      }
    });
    old.db.exec(`UPDATE inventory_items SET reuse_policy = 'inspect_first', dimensions_json = '{"width":15,"height":2,"unit":"cm","kind":"measured","uncertainty":0.1,"source":"ruler"}' WHERE id = 'caliper'`);
    const row = (await bringOver(old)).now("items", "caliper");
    expect(row).toMatchObject({ unitCost: 30, currency: "EUR", tags: ["measuring"], specs: { condition: "worn", width_mm: 150, height_mm: 20 }, url: null, supplier: "Tool Shop", countedAt: AT });
    expect(row.notes?.split("\n")).toEqual(expect.arrayContaining([
      "Bought from Tool Shop, ordered last spring, 30.00 EUR each.", "Note to self: Battery is LR44.", "Stock record: Bench check, in its box (6 Oct 2026).",
      "Dimensions measured to within 0.1 cm.", "Size: ruler.", "Look it over before using it again.", "- Tool Shop, Spare battery, ftp://example.com/x",
      "Also tagged: a tag that goes on for far longer than any tag should ever go"
    ]));
  });

  it("only mentions a product nobody confirmed", async () => {
    const old = currentInstall();
    old.db.exec("UPDATE inventory_product_profiles SET link_state = 'suggested', details_json = '{\"openedAt\":\"2026-10-02\",\"dryingHistory\":\"6 h at 65\",\"currentPlacement\":\"Dry box\"}' WHERE item_id = 'petg'");
    const row = (await bringOver(old)).now("items", "petg");
    expect(row.model).toBeNull();
    expect(row.specs).toEqual({ sku: "PETG-1", diameter_mm: 1.75 });
    expect(row.notes).toContain("Kept at Dry box.\nOpened 2 Oct 2026.\nDrying: 6 h at 65.\nPossibly Acme PETG One PETG Black, but nobody confirmed it.");
  });

  it("puts things from one order together", async () => {
    const old = currentInstall();
    const bought = { vendor: "Parts Shop", order: "ORDER-1001", ordered: "2026-10-03", currency: "GBP", benchLedger: { evidence: { state: "ordered_unverified" } } };
    old.add("inventory_items",
      item("fuse", "Fuse", "electrical", 10, "piece", "ordered_unverified", { source_json: bought }),
      item("felt", "Felt pads", "consumable", 1, "pack", "ordered_unverified", {}, { links: [{ supplier: "Felt Shop", url: "https://example.com/felt" }] }),
      item("nothing", "Amount unknown", "tool", 0, "piece", "ordered_unverified")
    );
    const { bench, now } = await bringOver(old);
    expect(bench.store.list("orders").map((order) => [order.supplier, order.number, order.lines.map((line) => [line.name, line.quantity, line.unit])])).toEqual([
      ["Parts Shop", "ORDER-1001", [["Power supply 24 V", 2, "pcs"], ["Fuse", 10, "pcs"]]], ["Felt Shop", null, [["Felt pads", 1, "pack"]]]
    ]);
    expect(now("items", "nothing").notes).toContain("Marked as ordered, with no amount recorded.");
  });

  it("says when stock was in use outside any project", async () => {
    const old = currentInstall();
    old.db.exec("UPDATE reservations SET status = 'released' WHERE id = 'hold-1'");
    expect((await bringOver(old)).now("items", "petg").notes).toContain("100 g was marked as in use, outside any project.");
  });
});

describe("files", () => {
  it("keeps two photos with one name apart and says which are not the real thing", async () => {
    const old = currentInstall();
    const photo = (id: string, sourceKind: string, bytes: Uint8Array): object => ({ id, item_id: "petg", content: bytes, metadata_json: { filename: "spool.png", sourceKind } });
    old.add("inventory_images", { ...photo("photo-2", "reference", Buffer.concat([WEBP, WEBP])) }, { ...photo("photo-3", "generated", WEBP) }, { ...photo("photo-4", "item_photo", WEBP), content: null });
    const { now, report } = await bringOver(old);
    expect([now("files", "photo-1").name, now("files", "photo-2").name, now("files", "photo-3").name]).toEqual(["spool.webp", "spool 2.webp", "spool 3.webp"]);
    expect(now("files", "photo-2").note).toBe("A reference picture, not a photo of this one.");
    expect(now("items", "petg").photoIds).toHaveLength(3);
    expect(report.warnings).toContain("A photo of PETG black could not be brought over: it is missing from the old database.");
  });

  it("keeps one file when the same bytes were sent twice, with everything said about it", async () => {
    const old = currentInstall();
    const plan = { projectId: "lamp", revisionId: "lamp-2" };
    old.upload("plan.pdf", "%PDF-1.7", { ...plan, artifactId: "plan-a", artifactRevisionId: "plan-1", role: "drawing", description: "First print", source: "CAD export", createdAt: AT });
    old.upload("plan.pdf", "%PDF-1.7", { ...plan, artifactId: "plan-b", artifactRevisionId: "plan-2", role: "brief", description: "Sent again", createdAt: "2026-10-07T10:00:00.000Z" });
    const { bench, now } = await bringOver(old);
    expect(bench.store.list("files", { where: `"name" = 'plan.pdf'` })).toHaveLength(1);
    expect(now("files", "plan-a")).toMatchObject({ kind: "drawing", edition: 1, note: "Drawing.\nFirst print\nSource: CAD export.\nBrief.\nSent again" });
    expect(now("files", "plan-b").id).toBe(now("files", "plan-a").id);
  });

  it("trusts an old label only where the name says nothing", async () => {
    const old = currentInstall();
    old.upload("part.unknownformat", "cad", { artifactId: "odd-cad", projectId: "lamp", role: "cad" });
    old.upload("mystery.unknownformat", "x", { artifactId: "odd-photo", projectId: "lamp", role: "photo" });
    old.upload("orphan.txt", "orphan", { artifactId: "orphan", projectId: "never-existed" });
    const { now } = await bringOver(old);
    expect(now("files", "odd-cad").kind).toBe("model");
    expect(now("files", "odd-photo").kind).toBe("other");
    expect(now("files", "orphan")).toMatchObject({ projectId: null, note: "Its old project no longer exists." });
  });

  it("picks a cover when nobody chose one", async () => {
    const old = currentInstall();
    old.db.exec("DELETE FROM maker_workflow_records WHERE kind = 'project_presentation'");
    old.upload("bracket.stl", "solid bracket", { artifactId: "bracket", projectId: "shelf", revisionId: "shelf-1" });
    const { now } = await bringOver(old);
    expect(now("projects", "lamp").coverId).toBe(now("files", "cover").id);
    expect(now("projects", "shelf").coverId).toBe(now("files", "bracket").id);
    expect(now("files", "bracket").sha256).toBe(sha("solid bracket"));
  });
});

describe("parts", () => {
  it("explains stock that was set aside in another unit", async () => {
    const old = currentInstall();
    old.add("bom_lines", { id: "strip-2", revision_id: "lamp-2", name: "Light", quantity: 2, unit: "piece", required: 1, optional: 0, item_id: "leds", alternative_item_ids_json: ["petg", "missing"] });
    old.add("reservations", { id: "hold-6", project_revision_id: "lamp-2", bom_line_id: "strip-2", item_id: "leds", quantity: 1.5, status: "active", created_at: AT });
    old.record("requirement_offer", "quote-2", "lamp", "lamp-2", { bomLineId: "strip-2", supplier: "Light Shop", packageQuantity: 1, packageUnit: "roll", currency: "pounds", taxIncluded: "no", notes: "Two weeks" });
    const { now, report } = await bringOver(old);
    const need = now("needs", "strip-2");
    expect(need).toMatchObject({ setAside: 0, alternativeIds: [now("items", "petg").id] });
    expect(need.offers).toMatchObject([{ supplier: "Light Shop", price: null, currency: null, packSize: 1 }]);
    expect(need.note).toBe("Could also use:\n- PETG black (I-2): might fit, check first\n\n1.5 m of LED strip (I-4) was set aside for this.\n\nQuoted:\n- Light Shop: sold as 1 roll, tax not included, Two weeks");
    expect(report.warnings.find((warning) => warning.startsWith("Some stock was set aside"))).toContain("1.5 m of LED strip (I-4) for Light");
  });

  it("keeps the details of an earlier parts list", async () => {
    const old = currentInstall();
    old.add("bom_lines", { id: "jig-1", revision_id: "lamp-1", name: "Jig", quantity: 1, unit: "piece", role: "reusable", required: 0, optional: 1, constraints_json: { category: "tool", tags: ["wood"], nameIncludes: "clamp" } });
    old.meta("bom_line", "jig-1", { alternatives: [{ itemId: "caliper", compatible: "unknown" }, { compatible: "confirmed" }] });
    old.record("requirement_offer", "quote-3", "lamp", "lamp-1", { bomLineId: "jig-1", supplier: "Jig Shop", packageQuantity: 1, packageUnit: "piece", priceMinor: 900, currency: "EUR", observedAt: AT });
    const { bench } = await bringOver(old);
    const body = bench.store.list("notes").find((note) => note.title === "Parts list of R01 in detail")?.body;
    expect(body).toContain("**Jig**, 1 pc (optional, not used up)\nKind: tool\nName includes: clamp\nTagged: wood\nCould also use:\n- Calipers (I-7): not checked yet\n- Jig Shop, 9.00 EUR for 1 pc, seen 6 Oct 2026");
  });
});

describe("work, plans and records", () => {
  it("keeps every stage of a work item and drops what was given up", async () => {
    const old = currentInstall();
    old.add("work_item_revisions", { id: "work-shade-2", work_item_id: "work-shade", revision_number: 2, label: "R02", status: "CAD complete", created_at: AT });
    old.db.exec(`UPDATE work_items SET retired_at = '${AT}' WHERE id = 'work-wiring'; UPDATE maker_workflow_records SET payload_json = '{"status":"in_progress","dueDate":"soon"}' WHERE id = 'work-shade'`);
    old.upload("shade.step", "ISO-10303-21; v2", { artifactId: "shade", artifactRevisionId: "upload-7", projectId: "lamp", workItemId: "work-shade", revisionId: "work-shade-2", createdAt: AT });
    const { now } = await bringOver(old);
    expect(now("tasks", "work-wiring").status).toBe("dropped");
    expect(now("tasks", "work-shade")).toMatchObject({ who: "agent", detail: "Print the shade\n\nKind of work: part.\nIn progress when it was brought over.\nDue soon.\n\n- R01: concept, Try a thinner wall\n- R02: CAD complete" });
    expect(now("files", "shade")).toMatchObject({ edition: 2, note: "Part of Shade, R02." });
  });

  it("keeps plans and guides of earlier revisions as notes", async () => {
    const old = currentInstall();
    old.record("build_plan", "lamp-1", "lamp", "lamp-1", { name: "First plan", plates: [{ name: "Empty plate" }] });
    old.record("assembly", "lamp-1", "lamp", "lamp-1", { name: "First guide", parts: [{ id: "a", name: "Body", material: "PLA" }], steps: [{ name: "Glue it", partIds: ["a"], notes: "Hold for a minute" }, {}] });
    const { bench } = await bringOver(old);
    const body = (title: string): string | null | undefined => bench.store.list("notes").find((note) => note.title === title)?.body;
    expect(bench.store.list("runs")).toHaveLength(1);
    expect(bench.store.list("steps")).toHaveLength(2);
    expect(body("Print plan: First plan")).toBe("Plates:\n- Empty plate: nothing yet");
    expect(body("Build guide: First guide")).toBe("1. Glue it\nHold for a minute\n\nParts: Body (PLA)\n\n2. Step");
  });

  it("says what each inspection found", async () => {
    const old = currentInstall();
    const seen = (id: string, kind: string, result: string, more: object): object => ({
      id, project_revision_id: "lamp-2", action_id: "a", item_id: "screws", kind, result, recorded_at: AT, payload_json: { kind, result, source: "Looked", observedAt: AT, ...more }
    });
    old.add("inspection_evidence",
      { ...seen("fits", "compatibility", "confirmed", {}) }, { ...seen("unsure", "compatibility", "inconclusive", { note: "Thread looks odd" }) },
      { ...seen("units", "unit_conversion", "confirmed", { conversion: { inventory: { quantity: 1, unit: "set" }, requirement: { quantity: 50, unit: "piece" } } }) }
    );
    const { now } = await bringOver(old);
    expect(now("notes", "fits").title).toBe("Checked M3 screw set: confirmed to fit");
    expect(now("notes", "unsure")).toMatchObject({ title: "Checked M3 screw set: could not be settled", body: "Thread looks odd\nChecked by: Looked.\nOn 6 Oct 2026." });
    expect(now("notes", "units")).toMatchObject({ title: "Checked M3 screw set: 1 set is 50 pcs", body: "Checked by: Looked.\nOn 6 Oct 2026." });
  });

  it("says what became of each part in a close-out", async () => {
    const old = currentInstall();
    const outcomes = [
      { itemId: "screws", kind: "returned", quantity: 1, unit: "set" }, { itemId: "petg", kind: "usable_leftover", quantity: 30, unit: "gram" }, { itemId: "petg", kind: "reviewed_no_change" },
      { itemId: "petg", kind: "converted_asset", quantity: 5, unit: "gram", convertedAsset: { name: "Test bracket" } }
    ];
    old.db.prepare("UPDATE reconciliation_commits SET payload_json = ?").run(JSON.stringify({ lines: [{ bomLineId: "body-1", outcomes }, { bomLineId: "unknown", outcomes: [{ kind: "damaged_lost", quantity: 1, unit: "piece" }] }] }));
    expect((await bringOver(old)).now("notes", "close-1").body?.split("\n")).toEqual([
      "- Body filament: 1 set put back, from M3 screw set", "- Body filament: 30 g left over and usable, from PETG black", "- Body filament: checked, nothing changed, from PETG black",
      "- Body filament: 5 g turned into Test bracket, from PETG black", "- A part: 1 pc damaged or lost"
    ]);
  });

  it("describes print settings however they were recorded", async () => {
    const old = currentInstall();
    old.add("build_configuration_snapshots", {
      id: "setup-3", project_revision_id: "lamp-1", created_at: AT, payload_json: {
        printerItemSnapshot: { name: "Borrowed printer" }, activeHotend: { side: "left", material: "brass" }, accessories: ["Enclosure", { name: "Riser", quantity: 2 }, {}],
        filamentSelections: [{ physicalLabel: "Blue roll", materialFamily: "PLA", colourName: "Blue", quantity: 40 }]
      }
    });
    expect((await bringOver(old)).now("notes", "setup-3")).toMatchObject({
      itemId: null, title: "Print settings: Borrowed printer, Blue roll", body: "Printer: Borrowed printer\nMaterial: Blue roll (PLA, Blue, 40 g)\nHotend: left brass\nAccessories: Enclosure, Riser x 2"
    });
  });
});
