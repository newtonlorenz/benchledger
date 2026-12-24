import { randomUUID } from "node:crypto";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { BenchError } from "../contract/index.js";
import { workshop } from "../testing/bench.js";
import type { Workshop } from "../testing/bench.js";
import { TABLE_NAMES } from "../store/tables.js";
import { migrateLegacy } from "./index.js";
import { bringOver } from "./testing/bring-over.js";
import { PRIVATE, WEBP, augustInstall, currentInstall, event, fingerprint, item, newFolder, sha } from "./testing/install.js";

const everything = (place: Workshop): string => JSON.stringify([
  TABLE_NAMES.map((table) => place.bench.store.list(table)), place.bench.store.listActivity(), place.bench.store.db.all("SELECT * FROM aliases"),
  place.bench.store.db.all("SELECT * FROM search_rows"), place.bench.store.db.all("SELECT * FROM settings")
]);

describe("a current installation", () => {
  it("counts what was found and what came over", async () => {
    const { report } = await bringOver(currentInstall());
    expect(report.dryRun).toBe(false);
    expect(report.counts).toEqual({
      items: { found: 10, imported: 10 }, "item photos": { found: 1, imported: 1 }, "stock changes": { found: 16, imported: 11 }, "items on order": { found: 1, imported: 1 },
      "saved products": { found: 1, imported: 1 }, projects: { found: 4, imported: 3 }, versions: { found: 5, imported: 4 }, parts: { found: 7, imported: 5 }, "supplier prices": { found: 2, imported: 2 },
      tasks: { found: 3, imported: 3 }, files: { found: 6, imported: 5 }, "print plans": { found: 2, imported: 2 }, "build guides": { found: 1, imported: 1 },
      "print settings": { found: 2, imported: 2 }, "checks and close-outs": { found: 3, imported: 3 }
    });
    expect(report.skipped).toEqual([
      "1 project you had removed: Mistake. Files in there: 1.",
      "1 part you had taken off a parts list.",
      "5 stock entries that only set parts aside or added a remark, so no amount changed.",
      "1 set of 3D positions from build guides. The steps themselves came over.",
      "1 link from an item to an order email. Order numbers came over where there were any.",
      "1 entry of the old activity log. The new one starts today.",
      "The setting for when bought things count as stock (\"on delivery\"). They now count when you mark an order as arrived.",
      "The old password and team accounts. Choose a new password when you first open the new BenchLedger.",
      "Access tokens for assistants and scripts. Connect each one again."
    ]);
  });

  it("leaves every byte of the old folder alone", async () => {
    const source = currentInstall().finish();
    const before = fingerprint(source);
    const { bench } = await workshop();
    await migrateLegacy({ source, bench });
    expect(fingerprint(source)).toBe(before);
  });

  it("gives each item its kind, amount and certainty", async () => {
    const { now } = await bringOver(currentInstall());
    const shown = (id: string): unknown[] => {
      const { kind, category, quantity, unit, confidence } = now("items", id);
      return [kind, category, quantity, unit, confidence];
    };
    expect(shown("printer-one")).toEqual(["machine", "Printers", 1, "pcs", "counted"]);
    expect(shown("petg")).toEqual(["material", "Filament", 680, "g", "counted"]);
    expect(shown("screws")).toEqual(["part", "Fasteners", 2, "set", "counted"]);
    expect(shown("leds")).toEqual(["part", "LED strips", 6, "m", "unverified"]);
    expect(shown("glue")).toEqual(["consumable", null, 250, "ml", "unverified"]);
    expect(shown("psu")).toEqual(["part", "Electrical", 0, "pcs", "unverified"]);
    expect(shown("caliper")).toEqual(["tool", "Tools", 1, "pcs", "counted"]);
    expect(shown("spools")).toEqual(["consumable", "Consumables", 3, "spool", "unverified"]);
    expect(now("items", "broken")).toMatchObject({ archivedAt: "2026-10-08T10:00:00.000Z", createdAt: "2026-10-01T10:00:00.000Z", updatedAt: "2026-10-02T10:00:00.000Z" });
    expect(now("items", "leds").tags).toEqual(["lighting"]);
  });

  it("keeps what is known about the exact product", async () => {
    const { now } = await bringOver(currentInstall());
    expect(now("items", "printer-one")).toMatchObject({
      brand: "Bambu Lab", model: "H2D", specs: { label: "Left bench" }, machine: { type: "3d_printer", volume: { x: 325, y: 320, z: 325 }, loaded: [], problem: "Needs repair" }
    });
    const petg = now("items", "petg");
    expect(petg).toMatchObject({ brand: "Acme", model: "PETG One", location: "Shelf A", tags: ["petg", "outdoor"], url: "https://example.com/petg", supplier: "Acme", unitCost: 0.02, currency: "GBP" });
    expect(petg.specs).toEqual({ sku: "PETG-1", material: "PETG", color: "Black", color_hex: "#111111", diameter_mm: 1.75, net_mass_g: 1000, lot: "L1", spool: "open" });
    expect(petg.notes).toContain("Prints well at 240");
    expect(petg.notes).toContain("- Other Shop, Cheaper in bulk, https://example.com/other");
    expect(petg.notes).toContain("- Acme Shop, PETG 1 kg, 19.99 GBP for 1,000 g, shipping 3.00 GBP, seen 4 Oct 2026, https://example.com/offer");
  });

  it("keeps products somebody saved, but not the ones the old app came with", async () => {
    const { bench, now } = await bringOver(currentInstall());
    expect(now("notes", "product-wanted")).toMatchObject({ title: "Product: Acme Resin One Pro", body: "Saved in the old catalogue, without anything in stock.\nVariant: Pro\nBuild volume: 120 x 68 x 150 mm" });
    expect(bench.store.list("notes").filter((note) => note.title.startsWith("Product:"))).toHaveLength(1);
  });

  it("turns the photo into a file of the item", async () => {
    const { bench, now } = await bringOver(currentInstall());
    const photo = now("files", "photo-1");
    expect(photo).toMatchObject({ name: "spool.webp", kind: "image", mediaType: "image/webp", itemId: now("items", "petg").id, note: "Front", sha256: sha(WEBP), size: WEBP.length });
    expect(now("items", "petg").photoIds).toEqual([photo.id]);
    expect(await bench.files.read(photo.sha256)).toEqual(WEBP);
  });

  it("rebuilds a stock history that adds up to what is there", async () => {
    const { bench, now } = await bringOver(currentInstall());
    for (const row of bench.store.list("items")) {
      const history = bench.store.list("stock_events", { where: `"itemId" = ?`, params: [row.id] });
      expect(history.reduce((sum, entry) => sum + entry.delta, 0), row.name).toBeCloseTo(row.quantity ?? 0);
      expect(history.at(-1)?.after ?? 0, row.name).toBe(row.quantity);
    }
    const petg = bench.store.list("stock_events", { where: `"itemId" = ?`, params: [now("items", "petg").id] });
    expect(petg.map(({ kind, delta, after, at, reason, projectId, actor }) => [kind, delta, after, at, reason, projectId, actor.name])).toEqual([
      ["count", 1000, 1000, "2026-10-01T10:00:00.000Z", "First recorded in the old BenchLedger", null, "You"],
      ["use", -100, 900, "2026-10-03T10:00:00.000Z", "Test print", null, "Assistant"],
      ["use", -150, 750, "2026-10-05T10:00:00.000Z", "Printed the body", now("projects", "lamp").id, "You"],
      ["use", -50, 700, "2026-10-06T10:00:00.000Z", "Used up, recorded when the project was closed out", now("projects", "lamp").id, "You"],
      ["use", -20, 680, "2026-10-06T11:00:00.000Z", "Tried something. For Mistake, since removed", null, "You"]
    ]);
  });

  it("puts what never arrived on an open order, not in stock", async () => {
    const { ai, bench, now } = await bringOver(currentInstall());
    const [order, ...others] = bench.store.list("orders");
    expect(others).toEqual([]);
    expect(order).toMatchObject({ supplier: "Parts Shop", number: "ORDER-1001", status: "ordered", orderedAt: "2026-10-03", currency: "GBP" });
    expect(order!.lines).toEqual([{ id: "1", name: "Power supply 24 V", itemId: now("items", "psu").id, needId: now("needs", "power-2").id, quantity: 2, unit: "pcs", received: 0, price: 25 }]);
    expect((await ai("get_item", { item: "psu" })).item).toMatchObject({ quantity: 0, onOrder: 2 });
    expect(now("items", "psu").notes).toContain("Shelf label: PSU 24.");
  });

  it("carries projects, stages and versions", async () => {
    const { bench, now, ai } = await bringOver(currentInstall());
    expect(now("projects", "lamp")).toMatchObject({
      slug: "desk-lamp", name: "Desk lamp", goal: "Why Desk lamp", stage: "design", archivedAt: null, createdAt: "2026-10-01T10:00:00.000Z", updatedAt: "2026-10-09T10:00:00.000Z",
      currentVersionId: now("versions", "lamp-2").id, coverId: now("files", "cover").id
    });
    expect(now("projects", "shelf")).toMatchObject({ stage: "done", archivedAt: null });
    expect(now("projects", "old-idea")).toMatchObject({ stage: "make", archivedAt: "2026-10-09T10:00:00.000Z" });
    expect(bench.store.aliasOf("mistake")).toBeUndefined();

    const lamp = await ai("get_project", { project: "lamp" });
    expect(lamp.allVersions.map(({ label, number, verdict, isCurrent, partsSnapshot }) => [label, number, verdict, isCurrent, partsSnapshot])).toEqual(expect.arrayContaining([
      ["R01", 1, "untested", false, [{ name: "Body filament", quantity: 180, unit: "g", itemId: now("items", "petg").id }]], ["R02", 2, "untested", true, null]
    ]));
    expect(now("versions", "lamp-2")).toMatchObject({ changes: expect.stringContaining("Notes of lamp-2"), learned: "Status in the old BenchLedger: CAD complete.", createdAt: "2026-10-03T10:00:00.000Z" });
    expect(now("versions", "shelf-1")).toMatchObject({ verdict: "works", learned: "Status in the old BenchLedger: fit/function verified.", changes: expect.stringContaining("ready-made") });
  });

  it("carries the current parts list with its choices, prices and what was set aside", async () => {
    const { bench, now, ai } = await bringOver(currentInstall());
    expect(bench.store.list("needs").map((need) => need.name)).toEqual(["Body filament", "M3 screws", "Calipers", "Power supply"]);
    expect(now("needs", "body-2")).toMatchObject({ quantity: 200, unit: "g", itemId: now("items", "petg").id, setAside: 100, reusable: false, optional: false });
    expect(now("needs", "body-2").offers).toMatchObject([{ supplier: "Acme Shop", price: 19.99, packSize: 1000, shipping: 3, chosen: false }]);
    expect(now("needs", "measure-2")).toMatchObject({ reusable: true, optional: true });
    expect(now("needs", "power-2").spec).toBe("Power rating: 60 W\nKind: electronic\nSKU: PSU-24");
    const screws = now("needs", "screws-2");
    expect(screws).toMatchObject({ spec: "M3x8", undecided: "Still to decide: head type", createdAt: "2026-10-03T10:00:00.000Z", updatedAt: "2026-10-04T10:00:00.000Z" });
    // Only the screw set was set aside for it, so that is what it uses: one set, enough for all eight.
    expect(screws).toMatchObject({ itemId: now("items", "screws").id, setAside: 8 });
    expect(screws.offers).toEqual([{ id: "1", supplier: "ScrewCo", url: "https://example.com/m3", price: 4.5, currency: "GBP", packSize: 50, shipping: null, seenAt: "2026-10-04T10:00:00.000Z", chosen: true }]);
    expect(screws.note).toContain("confirmed to fit, Same thread, one set gives 50 pcs");
    expect(screws.note).toContain("- ScrewCo: M3x8, box of 50, tax included");
    expect((await ai("get_item", { item: "petg" })).item).toMatchObject({ quantity: 680, setAside: 100, available: 580 });
    expect(bench.store.list("notes").find((note) => note.title === "Parts list of R01 in detail")?.body).toContain("**Body filament**, 180 g\nUsed: PETG black (I-2)\nAny colour");
  });

  it("makes editions of repeated uploads and never promotes a withdrawn one", async () => {
    const { bench, now } = await bringOver(currentInstall());
    const chain = bench.store.list("files", { where: `lower("name") = 'body.stl'`, orderBy: `"edition"` });
    expect(chain.map((file) => [file.edition, file.sha256, file.replacedBy])).toEqual([
      [1, sha("solid wrong"), chain[1]!.id], [2, sha("solid one"), chain[2]!.id], [3, sha("solid two"), null]
    ]);
    expect(chain[0]!.note).toMatch(/^Withdrawn in the old BenchLedger/u);
    expect(chain[2]).toMatchObject({ kind: "model", versionId: now("versions", "lamp-2").id, author: { kind: "agent", name: "Codex" }, note: `Made for printer I-1.\nPrint settings are in ${now("notes", "setup-2").id}.` });
    expect(now("files", "body").id).toBe(chain[2]!.id);
    expect(now("files", "upload-1").id).toBe(chain[1]!.id);
    expect((await bench.files.read(sha("solid two"))).toString()).toBe("solid two");
    expect(now("files", "shade")).toMatchObject({ projectId: now("projects", "lamp").id, versionId: null, note: "CAD source.\nPart of Shade." });
    expect(now("files", "cover")).toMatchObject({ kind: "image", note: "How it should look\nRendered picture.", author: { kind: "person", name: "You" } });
    expect(await bench.files.has(sha("of a removed project"))).toBe(false);
  });

  it("turns work items into tasks", async () => {
    const { now } = await bringOver(currentInstall());
    expect(now("tasks", "work-shade")).toMatchObject({ title: "Shade", status: "open", who: "you", answeredAt: null });
    expect(now("tasks", "work-shade").detail).toBe("Print the shade\n\nKind of work: part.\nBlocked when it was brought over.\nDue 1 Dec 2026.\n\nWaiting for white PETG\n\n- R01: concept, Try a thinner wall");
    expect(now("tasks", "work-shade-1").id).toBe(now("tasks", "work-shade").id);
    expect(now("tasks", "work-wiring")).toMatchObject({ status: "done", who: "agent", answeredAt: "2026-10-05T10:00:00.000Z" });
    expect(now("tasks", "work-shelf").status).toBe("done");
  });

  it("plans the prints that are still to come and keeps the rest as a record", async () => {
    const { bench, now } = await bringOver(currentInstall());
    expect(bench.store.list("runs")).toMatchObject([{
      title: "Bodies", process: "print", status: "planned", copies: 2, projectId: now("projects", "lamp").id, versionId: now("versions", "lamp-2").id, machineId: now("items", "printer-one").id,
      fileId: now("files", "body").id, materials: [{ itemId: now("items", "petg").id, name: "PETG black", amount: 180, unit: "g" }], estimateMinutes: 400, stockTaken: false,
      settings: { nozzle: "0.4 mm", plate: "textured PEI", profile: "0.2 strength", slicer: "Bambu Studio" }, startedAt: null, outcome: null
    }]);
    const body = (title: string): string | null | undefined => bench.store.list("notes").find((note) => note.title === title)?.body;
    expect(body("Print plan: Lamp plan")).toBe("Go slow\n\nNot on a plate yet:\n- 4 x Spacer");
    expect(body("Print plan: Shelf plan")).toBe("Plates:\n- Brackets: 1 x Bracket, 40 g PETG black, 60 min each");
  });

  it("carries build steps, print settings, inspections and close-outs", async () => {
    const { bench, now, ai } = await bringOver(currentInstall());
    expect(bench.store.list("steps").map(({ title, body, needIds, fileId, done }) => ({ title, body, needIds, fileId, done }))).toEqual([
      { title: "Fit the body", body: "Push until it clicks\n\nParts: Body (Matt side out)", needIds: [now("needs", "body-2").id], fileId: now("files", "body").id, done: false },
      { title: "Test it", body: null, needIds: [], fileId: null, done: false }
    ]);
    const settings = now("notes", "setup-2");
    expect(settings).toMatchObject({ type: "fact", itemId: now("items", "printer-one").id, supersededBy: null, title: "Print settings: Workshop printer, PETG black, profile 0.2 strength" });
    expect(settings.body).toBe("Printer: Workshop printer\nMaterial: PETG black (model)\nNozzle: 0.4 mm\nPlate: textured PEI\nProfile: 0.2 strength\nSlicer: Bambu Studio");
    expect(now("notes", "setup-1")).toMatchObject({ supersededBy: settings.id, body: expect.stringContaining("Not known: plate") });
    expect(now("notes", "inspection-1")).toMatchObject({ title: "Checked PETG black: counted 700 g", body: "With the spool taken off\nChecked by: Kitchen scale.\nOn 6 Oct 2026.", createdAt: "2026-10-06T10:00:00.000Z" });
    expect(now("notes", "close-1")).toMatchObject({ title: "Closed out R01: what was used", body: "- Body filament: 50 g used up, from PETG black, Weighed" });
    expect(now("notes", "draft-2")).toMatchObject({ title: "Unfinished close-out of R02", body: expect.stringContaining("it changed no stock") });
    expect((await ai("search", { query: "guide gloves" })).results.map((hit) => hit.title)).toContain("Build guide: Lamp guide");
  });

  it("finds things by their old IDs, and says which old IDs now mean something else", async () => {
    const { ai, now, report } = await bringOver(currentInstall());
    expect((await ai("get_item", { item: "petg" })).item.name).toBe("PETG black");
    expect((await ai("get_project", { project: "lamp" })).name).toBe("Desk lamp");
    expect(now("versions", "body-1").label).toBe("R01");
    expect([now("needs", "quote-1").name, now("needs", "hold-1").name, now("items", "offer-1").name]).toEqual(["M3 screws", "Body filament", "PETG black"]);
    expect((await ai("get_item", { item: "i-3" })).item.name).toBe("M3 screw set");
    expect(report.warnings).toContain("Some old IDs look just like the new codes, so typing one finds something else now: i-3 is now I-10.");
  });

  it("carries no password, account, address or email reference", async () => {
    const place = await bringOver(currentInstall());
    const all = everything(place) + JSON.stringify(place.report);
    for (const secret of Object.values(PRIVATE)) expect(all).not.toContain(secret);
    expect(all).not.toContain("Never owned");
  });

  it("goes on using the only currency the old prices had", async () => {
    const { bench } = await bringOver(currentInstall());
    expect(bench.store.getSetting("workshop")).toEqual({ currency: "GBP" });
  });

  it("says what happened in the activity feed, without offering to undo it", async () => {
    const { ai } = await bringOver(currentInstall());
    const { activity } = await ai("list_activity", {});
    expect(activity.map((entry) => entry.summary)).toEqual([
      "Brought 1 open order over from the old BenchLedger", expect.stringMatching(/^Brought 1 planned print and \d+ notes over/u), "Brought 6 files over from the old BenchLedger",
      "Brought 3 projects over from the old BenchLedger", "Brought 10 stock items over from the old BenchLedger"
    ]);
    expect(activity.every((entry) => !entry.undoable && entry.actor.name === "Migration")).toBe(true);
  });

  it("can be worked with straight away", async () => {
    const { ai } = await bringOver(currentInstall());
    await ai("save_stock", { items: [{ item: "petg", use: 80, project: "lamp" }] });
    expect((await ai("get_item", { item: "petg" })).item).toMatchObject({ quantity: 600 });
    const { version } = await ai("save_version", { project: "lamp", changes: "Thicker base" });
    expect(version).toMatchObject({ number: 3, isCurrent: true });
    expect((await ai("save_project", { name: "New thing" })).project.id).toBe("P-4");
  });
});

describe("the first public version", () => {
  it("comes over without the tables and columns it never had", async () => {
    const { bench, now, report } = await bringOver(augustInstall());
    expect(report.counts).toMatchObject({ items: { found: 2, imported: 2 }, projects: { found: 4, imported: 4 }, parts: { found: 2, imported: 1 }, files: { found: 1, imported: 1 }, tasks: { found: 0, imported: 0 } });
    expect(now("items", "petg")).toMatchObject({ kind: "material", category: "Filament", quantity: 800, unit: "g", confidence: "unverified", notes: "From the first import" });
    expect(now("items", "printer-one")).toMatchObject({ kind: "machine", quantity: 1, unit: "pcs", confidence: "counted", machine: { type: "3d_printer", volume: null }, notes: "Bought from Printer Shop." });
    expect(now("files", "notes")).toMatchObject({ kind: "document", note: "Design record." });
    expect(bench.store.list("projects").map(({ name, stage, archivedAt }) => [name, stage, archivedAt !== null])).toEqual(
      expect.arrayContaining([["Desk lamp", "make", false], ["Wall shelf", "idea", false], ["Box", "idea", true], ["Hook", "done", false]])
    );
    expect(now("projects", "shelf").standing).toContain("It was on hold.");
    expect(now("versions", "lamp-1").changes).toBe("Notes of lamp-1\n\nMachine: Bench printer.\nMaterial: PETG.");
  });

  it("gives a project that never had a revision a first version", async () => {
    const { bench, now } = await bringOver(augustInstall());
    const shelf = now("projects", "shelf");
    expect(bench.store.get("versions", shelf.currentVersionId)).toMatchObject({ projectId: shelf.id, label: "v1", number: 1, learned: null });
  });
});

describe("damage", () => {
  it("reports missing and damaged files and brings the rest", async () => {
    const old = currentInstall();
    rmSync(join(old.dir, "artifacts/blobs/sha256", sha("ISO-10303-21;").slice(0, 2), sha("ISO-10303-21;")));
    writeFileSync(join(old.dir, "artifacts/blobs/sha256", sha("solid two").slice(0, 2), sha("solid two")), "solid 2wo");
    writeFileSync(join(old.dir, "artifacts/records/artifacts/half.json"), "{\"artifactId\":");
    old.db.exec("UPDATE inventory_images SET content = X'00'");
    const { bench, now, report } = await bringOver(old);
    expect(report.warnings).toEqual(expect.arrayContaining([
      "The file shade.step of Desk lamp could not be brought over: it is missing from the old folder.",
      "The file body.stl of Desk lamp could not be brought over: it is damaged: its content no longer matches its checksum.",
      "An old file could not be brought over, because its record half.json is damaged.",
      "A photo of PETG black could not be brought over: it is damaged: its content no longer matches its checksum."
    ]));
    expect(report.counts).toMatchObject({ files: { found: 7, imported: 3 }, "item photos": { found: 1, imported: 0 } });
    expect(now("items", "petg").photoIds).toEqual([]);
    expect(now("files", "body").sha256).toBe(sha("solid one"));
    expect(await bench.files.has(sha("solid 2wo"))).toBe(false);
  });

  it("never follows a hash out of the folder", async () => {
    const old = currentInstall();
    old.upload("sneaky.txt", "x", { artifactId: "sneaky", artifactRevisionId: "sneaky-1", projectId: "lamp", sha256: "../../../../etc/hosts" });
    const { report } = await bringOver(old);
    expect(report.warnings).toContain("An old file could not be brought over, because its record sneaky-1.json is damaged.");
  });

  it("skips files over the size limit and says so", async () => {
    const source = currentInstall().upload("big.bin", Buffer.alloc(3000), { projectId: "lamp" }).finish();
    const { bench } = await workshop({ maxFileBytes: 1000 });
    const report = await migrateLegacy({ source, bench });
    expect(report.warnings.filter((warning) => warning.startsWith("The file big.bin of Desk lamp could not be brought over:"))).toHaveLength(1);
    expect(report.counts.files).toEqual({ found: 7, imported: 5 });
  });

  it("survives details that are not valid JSON", async () => {
    const old = currentInstall();
    old.db.exec("UPDATE inventory_items SET source_json = '{broken' WHERE id = 'caliper'; UPDATE maker_workflow_records SET payload_json = 'nope' WHERE kind = 'build_plan'");
    const { now, report } = await bringOver(old);
    expect(now("items", "caliper")).toMatchObject({ kind: "tool", quantity: 1 });
    expect(report.warnings).toContain("Some old details were damaged and could not be read: the details of \"Calipers\", a saved build plan. Everything else about them came over.");
  });

  it("never brings a negative amount over", async () => {
    const old = currentInstall();
    old.add("stock_events", event("screws", "consume", 5, "set", "2026-10-08T10:00:00.000Z"));
    const { now, report } = await bringOver(old);
    expect(now("items", "screws")).toMatchObject({ quantity: 0, confidence: "unverified", countedAt: null });
    expect(report.warnings).toContain("The old stock history of M3 screw set used more than was there. It now shows 0 sets, so count it again.");
  });
});

describe("odd but real cases", () => {
  it("keeps the last parts list when a new revision never got one", async () => {
    const old = currentInstall();
    old.db.exec("UPDATE bom_lines SET revision_id = 'lamp-1' WHERE revision_id = 'lamp-2'; UPDATE reservations SET project_revision_id = 'lamp-1'");
    const { now, report } = await bringOver(old);
    expect(now("needs", "screws-2").setAside).toBe(8);
    expect(now("versions", "lamp-1").partsSnapshot).toHaveLength(5);
    expect(now("projects", "lamp").standing).toContain("The parts list is the one from R01.");
    expect(report.warnings).toContain("Desk lamp (P-1) had no parts list for R02, so it keeps the one from R01. Check that it still fits.");
  });

  it("moves stock held by an earlier revision to the same item now, and frees the rest", async () => {
    const old = currentInstall();
    old.add("reservations",
      { id: "hold-4", project_revision_id: "lamp-1", bom_line_id: "body-1", item_id: "petg", quantity: 60, status: "active", created_at: "2026-10-04T10:00:00.000Z" },
      { id: "hold-5", project_revision_id: "lamp-1", bom_line_id: "body-1", item_id: "leds", quantity: 1, status: "active", created_at: "2026-10-04T10:00:00.000Z" }
    );
    const { now, report } = await bringOver(old);
    expect(now("needs", "body-2").setAside).toBe(160);
    expect(report.warnings).toContain("Desk lamp (P-1) had stock set aside that its current parts list does not use. It is free again: 1 m of LED strip.");
  });

  it("keeps labels and links apart when the old ones collide", async () => {
    const old = currentInstall();
    old.db.exec("UPDATE project_revisions SET label = 'r 01' WHERE id = 'lamp-2'; UPDATE project_revisions SET label = 'r-01' WHERE id = 'lamp-1'; UPDATE projects SET slug = 'desk_lamp' WHERE id = 'shelf'");
    const { bench, now, ai } = await bringOver(old);
    expect([now("versions", "lamp-1").label, now("versions", "lamp-2").label]).toEqual(["r-01", "r 01 (2)"]);
    expect(bench.store.list("projects").map((row) => row.slug).sort()).toEqual(["desk-lamp", "desk-lamp-2", "old-idea"]);
    expect((await ai("get_project", { project: "desk_lamp" })).name).toBe("Wall shelf");
  });

  it("prefers a printed revision's plan as history over printing it again", async () => {
    const old = currentInstall();
    old.db.exec("UPDATE project_revisions SET status = 'test printed' WHERE id = 'lamp-2'");
    const { bench } = await bringOver(old);
    expect(bench.store.list("runs")).toEqual([]);
    expect(bench.store.list("notes").find((note) => note.title === "Print plan: Lamp plan")?.body).toContain("- Bodies: 1 x Body, 2 copies, on Workshop printer, 90 g PETG black, 200 min each");
  });

  it("calls an archived project done only when something shows it", async () => {
    const old = currentInstall();
    old.db.exec("UPDATE project_revisions SET status = 'production approved' WHERE id = 'old-idea-1'");
    const { now, report } = await bringOver(old);
    expect(now("projects", "old-idea").stage).toBe("done");
    expect(report.warnings.join()).not.toContain("archived projects");
  });

  it("keeps an item that was deleted while on order out of the open orders", async () => {
    const old = currentInstall();
    old.db.exec("UPDATE inventory_items SET retired_at = '2026-10-08T10:00:00.000Z' WHERE id = 'psu'");
    const { bench, now } = await bringOver(old);
    expect(bench.store.list("orders")).toEqual([]);
    expect(now("items", "psu").notes).toContain("2 pcs had been ordered when it was deleted.");
  });

  it("reads changes a stopped or running server had not tidied away yet", async () => {
    const old = currentInstall();
    old.add("inventory_items", item("late", "Late arrival", "fastener", 7, "piece", "unknown"));
    const source = old.finish({ running: true });
    const before = fingerprint(source);
    const { bench } = await workshop();
    const report = await migrateLegacy({ source, bench });
    expect(bench.store.list("items").map((row) => row.name)).toContain("Late arrival");
    expect(report.warnings[0]).toMatch(/^The old BenchLedger was still running or did not stop cleanly/u);
    expect(fingerprint(source)).toBe(before);
  });
});

describe("safety", () => {
  it("undoes a change the old server was cut off in the middle of, without touching the original", async () => {
    const source = currentInstall().finish();
    const path = join(source, "benchledger.sqlite");
    const cutOff = newFolder();
    const db = new DatabaseSync(path);
    db.exec("PRAGMA journal_mode = DELETE; PRAGMA cache_size = 1; BEGIN; UPDATE inventory_items SET name = 'Half done', notes = hex(randomblob(40000));");
    for (const suffix of ["", "-journal"]) copyFileSync(path + suffix, join(cutOff, `benchledger.sqlite${suffix}`));
    db.exec("ROLLBACK");
    db.close();
    const before = fingerprint(cutOff);
    expect(readFileSync(join(cutOff, "benchledger.sqlite")).includes("Half done")).toBe(true);
    const { bench } = await workshop();
    await migrateLegacy({ source: cutOff, bench });
    expect(bench.store.list("items").map((row) => row.name)).not.toContain("Half done");
    expect(bench.store.count("items")).toBe(10);
    expect(fingerprint(cutOff)).toBe(before);
  });

  it("stops at a full disk instead of leaving files out", async () => {
    const source = currentInstall().finish();
    const { bench } = await workshop();
    bench.files.put = () => Promise.reject(new BenchError("busy", "The disk is full."));
    await expect(migrateLegacy({ source, bench })).rejects.toThrow("The disk is full, so nothing was brought over.");
    expect(bench.store.count("items")).toBe(0);
  });

  it("only looks when it is a trial run", async () => {
    const source = currentInstall().finish();
    const { bench } = await workshop();
    const messages: string[] = [];
    const trial = await migrateLegacy({ source, bench, dryRun: true, onProgress: (message) => messages.push(message) });
    expect(TABLE_NAMES.every((table) => bench.store.count(table) === 0)).toBe(true);
    expect(await bench.files.usage()).toEqual({ bytes: 0, files: 0 });
    expect(bench.store.listActivity()).toEqual([]);
    expect(messages).toEqual(["Reading the old workshop", "Checking 6 files", "Trying it out without saving"]);
    const real = await migrateLegacy({ source, bench });
    expect({ ...trial, dryRun: false }).toEqual(real);
  });

  it("refuses a workshop that already has something in it", async () => {
    const source = currentInstall().finish();
    const { bench, ai } = await workshop();
    await ai("save_project", { name: "Mine" });
    await expect(migrateLegacy({ source, bench })).rejects.toThrow("already has items or projects in it");
    expect(bench.store.list("projects").map((row) => row.name)).toEqual(["Mine"]);
    expect((await migrateLegacy({ source, bench, dryRun: true })).warnings[0]).toContain("the real run would stop here");
  });

  it("cannot be run twice into the same workshop", async () => {
    const { bench, source } = await bringOver(currentInstall());
    await expect(migrateLegacy({ source, bench })).rejects.toThrow("Choose an empty data folder");
    expect(bench.store.count("items")).toBe(10);
  });

  it("refuses to put the new workshop inside the old folder", async () => {
    const source = currentInstall().finish();
    const { bench } = await workshop({ dir: join(source, "new") });
    await expect(migrateLegacy({ source, bench })).rejects.toThrow("The new data folder is inside the old one.");
  });

  it("leaves the workshop empty when it fails part-way, and works the next time", async () => {
    const source = currentInstall().finish();
    const { bench } = await workshop();
    bench.store.db.exec("CREATE TRIGGER stop BEFORE INSERT ON orders BEGIN SELECT RAISE(ABORT, 'no room at the inn'); END");
    await expect(migrateLegacy({ source, bench })).rejects.toThrow(/failed part-way, so nothing was added.*no room at the inn/u);
    expect(TABLE_NAMES.map((table) => bench.store.count(table))).toEqual(TABLE_NAMES.map(() => 0));
    expect(bench.store.db.all("SELECT * FROM aliases")).toEqual([]);
    expect(bench.store.db.all("SELECT * FROM counters")).toEqual([]);
    expect(bench.store.search("lamp")).toEqual([]);
    bench.store.db.exec("DROP TRIGGER stop");
    await migrateLegacy({ source, bench });
    expect(bench.store.list("items")[0]!.id).toBe("I-1");
  });

  it("brings an empty old workshop over without complaint", async () => {
    const old = augustInstall();
    for (const table of ["inventory_items", "stock_events", "projects", "project_revisions", "bom_lines"]) old.db.exec(`DELETE FROM ${table}`);
    rmSync(join(old.dir, "artifacts"), { recursive: true });
    const { bench, report } = await bringOver(old);
    expect(report.warnings).toEqual([]);
    expect(bench.store.listActivity()).toEqual([]);
  });

  it("queues every file to be read", async () => {
    const source = currentInstall().finish();
    const { bench } = await workshop();
    const queued: string[] = [];
    const add = bench.analysis.add.bind(bench.analysis);
    bench.analysis.add = (sha256) => {
      queued.push(sha256);
      add(sha256);
    };
    await migrateLegacy({ source, bench });
    expect(new Set(queued)).toEqual(new Set(bench.store.list("files").map((file) => file.sha256)));
    expect(queued).toHaveLength(new Set(queued).size);
  });
});

describe("the wrong folder", () => {
  const attempt = async (source: string): Promise<unknown> => migrateLegacy({ source, bench: (await workshop()).bench }).catch((error: unknown) => error);

  it("explains what to give instead", async () => {
    const empty = newFolder();
    expect(await attempt(join(empty, randomUUID()))).toMatchObject({ code: "not_found", message: expect.stringContaining("There is nothing at") });
    expect(await attempt(empty)).toMatchObject({ code: "invalid", message: expect.stringContaining("is not an old BenchLedger data folder or backup") });
    writeFileSync(join(empty, "photo.jpg"), "x");
    expect(await attempt(join(empty, "photo.jpg"))).toMatchObject({ code: "invalid", message: expect.stringContaining("is a file") });
    writeFileSync(join(empty, "benchledger.db"), "x");
    expect(await attempt(empty)).toMatchObject({ code: "invalid", message: expect.stringContaining("already belongs to the new BenchLedger") });
    writeFileSync(join(empty, "benchledger.sqlite"), "not a database, just some text that is long enough to look at");
    expect(await attempt(empty)).toMatchObject({ code: "invalid", message: expect.stringContaining("may be damaged") });
  });

  it("points to a backup when the database is damaged inside", async () => {
    const source = currentInstall().finish();
    const path = join(source, "benchledger.sqlite");
    const bytes = readFileSync(path);
    writeFileSync(path, Buffer.concat([bytes.subarray(0, 24_576), Buffer.alloc(bytes.length - 24_576, 0xff)]));
    expect(await attempt(source)).toMatchObject({ code: "invalid", message: expect.stringMatching(/^The old database cannot be read.*Try one of its backups instead/u) });
  });

  it("does not take another program's database for an old workshop", async () => {
    const old = augustInstall();
    old.db.exec("DROP TABLE projects");
    expect(await attempt(old.finish())).toMatchObject({ code: "invalid", message: expect.stringContaining("was not made by BenchLedger") });
  });

  it("accepts the database file itself", async () => {
    const source = augustInstall().finish();
    const { bench } = await workshop();
    expect((await migrateLegacy({ source: join(source, "benchledger.sqlite"), bench })).source).toBe(source);
  });
});
