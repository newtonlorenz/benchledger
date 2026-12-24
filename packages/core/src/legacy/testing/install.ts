/** Builds synthetic old installations on disk, one of each shape people may still have. */
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import { afterEach } from "vitest";
import { AUGUST, SINCE_AUGUST } from "./schema.js";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

export function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "benchledger-old-"));
  folders.push(folder);
  return folder;
}

export const sha = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

/** One hash over every name, byte and change time in a folder. */
export function fingerprint(dir: string): string {
  const hash = createHash("sha256");
  for (const name of readdirSync(dir, { recursive: true, encoding: "utf8" }).sort()) {
    const details = statSync(join(dir, name));
    hash.update(`${name}\n${details.mtimeMs}\n`);
    if (details.isFile()) hash.update(readFileSync(join(dir, name)));
  }
  return hash.digest("hex");
}

type Row = Record<string, unknown>;

export class Install {
  readonly dir = newFolder();
  readonly db: DatabaseSync;
  readonly #scratch = newFolder();

  constructor(...schema: string[]) {
    this.db = new DatabaseSync(join(this.#scratch, "benchledger.sqlite"));
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
    for (const part of schema) this.db.exec(part);
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }

  /** Adds rows. Objects are stored as JSON text, the way the old app did. */
  add(table: string, ...rows: Row[]): this {
    for (const row of rows) {
      const keys = Object.keys(row);
      const values = Object.values(row).map((value): SQLInputValue =>
        value === null || typeof value === "string" || typeof value === "number" || value instanceof Uint8Array ? value : JSON.stringify(value));
      this.db.prepare(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...values);
    }
    return this;
  }

  meta(type: string, id: string, payload: Row): this {
    return this.add("forge_runtime_metadata", { entity_type: type, entity_id: id, payload_json: payload });
  }

  record(kind: string, id: string, projectId: string, revisionId: string | null, payload: Row, at = "2026-10-05T10:00:00.000Z"): this {
    return this.add("maker_workflow_records", { kind, id, project_id: projectId, revision_id: revisionId, payload_json: payload, created_at: at, updated_at: at });
  }

  /** Puts an uploaded file where the old app kept it. */
  upload(name: string, bytes: string | Uint8Array, about: Row): this {
    const sha256 = sha(bytes);
    const id = String(about.artifactRevisionId ?? randomUUID());
    write(join(this.dir, "artifacts", "blobs", "sha256", sha256.slice(0, 2), sha256), bytes);
    write(join(this.dir, "artifacts", "records", "artifacts", `${id}.json`), JSON.stringify({
      version: 1, artifactId: `file-${id}`, artifactRevisionId: id, filename: name, bytes: Buffer.byteLength(bytes), sha256, createdAt: "2026-10-02T10:00:00.000Z", ...about
    }));
    return this;
  }

  /** Closes the database and puts it in place. With `running`, its last changes are still only in the log. */
  finish(options: { running?: boolean } = {}): string {
    const from = join(this.#scratch, "benchledger.sqlite");
    if (!options.running) this.db.close();
    for (const suffix of ["", "-wal"]) if (existsSync(from + suffix)) copyFileSync(from + suffix, join(this.dir, `benchledger.sqlite${suffix}`));
    if (options.running) this.db.close();
    return this.dir;
  }
}

function write(path: string, bytes: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
}

const DAY = (day: number, time = "10:00"): string => `2026-10-${String(day).padStart(2, "0")}T${time}:00.000Z`;

/** An item as the app itself saved it. */
export function item(id: string, name: string, category: string, quantity: number, unit: string, state: string, more: Row = {}, details: Row = {}): Row {
  const status: Record<string, string> = { commissioned: "commissioned_available", physically_counted: "physically_confirmed", delivered_uncounted: "delivered_uncounted", ordered_unverified: "ordered_unverified" };
  return {
    id, name, category, purchased_quantity: quantity, reported_quantity: quantity, unit, source_status: status[state] ?? "unknown", reuse_policy: "available", confidence: "unknown",
    source_json: { benchLedger: { tags: [], links: [], evidence: { state }, ...details } }, created_at: DAY(1), updated_at: DAY(2), ...more
  };
}

let events = 0;
export function event(itemId: string, kind: string, quantity: number, unit: string, at: string, more: Row = {}): Row {
  events += 1;
  const absolute = kind === "adjustment" && more.semantics === undefined;
  return {
    id: `event-${events}`, item_id: itemId, kind, semantics: absolute ? "absolute_count" : "delta", quantity, unit, reason: "Changed", actor_json: { type: "human" }, evidence_json: {},
    occurred_at: at, created_at: at, ...more
  };
}

const first = (itemId: string, quantity: number, unit: string): Row => event(itemId, "adjustment", quantity, unit, DAY(1), { evidence_json: { bootstrap: true } });
const project = (id: string, name: string, status: string, more: Row = {}): Row => ({
  id, name, slug: name.toLowerCase().replaceAll(" ", "-"), description: `Why ${name}`, status, visibility: "private", created_at: DAY(1), updated_at: DAY(9), ...more
});
const revision = (id: string, projectId: string, number: number, status: string, more: Row = {}): Row => ({
  id, project_id: projectId, revision_number: number, label: `R0${number}`, status, notes: `Notes of ${id}`, created_at: DAY(number + 1), ...more
});
const line = (id: string, revisionId: string, name: string, quantity: number, unit: string, more: Row = {}): Row => ({ id, revision_id: revisionId, name, quantity, unit, required: 1, optional: 0, ...more });

/** Never real: these stand in for what must stay behind. */
export const PRIVATE = { email: "maker@example.com", mailId: "MAILBOX-REFERENCE-1", hash: "scrypt-hash-that-stays", teammate: "Robin Example", username: "robin" };

export const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([20, 0, 0, 0]), Buffer.from("WEBPVP8L"), Buffer.alloc(12, 7)]);

/** The shape the last 0.x release left behind, with something in every area. Not finished, so a test can add to it. */
export function currentInstall(): Install {
  const old = new Install(AUGUST, SINCE_AUGUST);
  old.add("forge_meta", { key: "project_schema_version", value: "5" });

  old.add("inventory_categories", { id: "category-lighting", name: "Lighting" }, { id: "cat-leds", name: "LED strips", parent_id: "category-lighting" }, { id: "category-other", name: "Other" });
  old.add("inventory_items",
    item("printer-one", "Workshop printer", "printer", 1, "piece", "commissioned", {}, { condition: "needs_repair" }),
    item("petg", "PETG black", "filament", 1000, "gram", "physically_counted", { manufacturer: "Acme", dimensions_json: { diameter: 1.75, unit: "mm", kind: "nominal" } }, {
      kind: "filament", location: "Shelf A", sku: "PETG-1", description: "Prints well at 240", tags: ["petg", "outdoor"],
      links: [
        { supplier: "Acme", url: "https://example.com/petg", currentPriceMinor: 2000, currency: "GBP", packageQuantity: 1000 },
        { supplier: "Other Shop", url: "https://example.com/other", label: "Cheaper in bulk" }
      ]
    }),
    item("screws", "M3 screw set", "fastener", 2, "set", "physically_counted"),
    item("leds", "LED strip", "electronics", 5, "metre", "delivered_uncounted", {}, { kind: "electronic" }),
    item("glue", "Wood glue", "adhesive", 250, "millilitre", "unknown", { notes: "Half gone" }),
    item("psu", "Power supply 24 V", "electrical", 2, "piece", "ordered_unverified", {
      source_json: {
        vendor: "Parts Shop", order: "ORDER-1001", ordered: "2026-10-03", unit_price: 12.5, currency: "GBP", emailId: PRIVATE.mailId, contact: PRIVATE.email, shelf_label: "PSU 24",
        benchLedger: { evidence: { state: "ordered_unverified" } }
      }
    }),
    item("caliper", "Calipers", "tool", 1, "piece", "physically_counted"),
    item("broken", "Broken tool", "tool", 1, "piece", "physically_counted", { retired_at: DAY(8) }),
    item("spools", "Odd spools", "consumable", 3, "Spool", "allocated"),
    item("i-3", "Lamp cord", "electrical", 4, "millimetre", "consumed")
  );
  old.add("inventory_item_category_assignments", { item_id: "leds", category_node_id: "cat-leds" }, { item_id: "glue", category_node_id: "category-other" });
  old.add("catalog_products",
    { id: "product-printer", kind: "printer", payload_json: { manufacturer: "Bambu Lab", exactModel: "H2D", buildVolumeMm: { x: 325, y: 320, z: 325 } } },
    { id: "product-petg", kind: "filament", payload_json: { manufacturer: "Acme", productName: "PETG One", materialFamily: "PETG", colourName: "Black", colourCode: "#111111", diameterMm: 1.75, nominalNetMassG: 1000 } },
    { id: "starter-filament-one", kind: "filament", payload_json: { manufacturer: "Nobody", productName: "Never owned" } },
    { id: "product-wanted", kind: "printer", payload_json: { manufacturer: "Acme", exactModel: "Resin One", exactVariant: "Pro", buildVolumeMm: { x: 120, y: 68, z: 150 } } }
  );
  old.add("inventory_product_profiles",
    { id: "profile-1", item_id: "printer-one", catalog_product_id: "product-printer", profile_type: "printer_asset", link_state: "confirmed", details_json: { assetLabel: "Left bench" } },
    { id: "profile-2", item_id: "petg", catalog_product_id: "product-petg", profile_type: "filament_spool", link_state: "confirmed", details_json: { lot: "L1", openedState: "open" } }
  );
  old.add("inventory_images", {
    id: "photo-1", item_id: "petg", content: WEBP, metadata_json: { filename: "spool.png", caption: "Front", sourceKind: "item_photo", sha256: sha(WEBP), createdAt: DAY(2) }
  });
  old.add("suppliers", { id: "supplier-1", name: "Acme", created_at: DAY(1) });
  old.add("offer_snapshots", {
    id: "offer-1", item_id: "petg", supplier_id: "supplier-1", url: "https://example.com/offer", title: "PETG 1 kg", package_quantity: 1000, package_unit: "gram", price_minor: 1999, currency: "GBP", observed_at: DAY(4)
  });
  old.meta("offer", "offer-1", { supplier: "Acme Shop", name: "PETG 1 kg", shippingMinor: 300 });

  old.add("stock_events",
    first("printer-one", 1, "piece"), first("petg", 1000, "gram"), first("screws", 2, "set"), first("caliper", 1, "piece"), first("broken", 1, "piece"),
    event("petg", "consume", 100, "gram", DAY(3), { reason: "Test print", actor_json: { type: "agent" } }),
    event("leds", "adjustment", 4, "metre", DAY(3), { reason: "One was missing" }),
    event("leds", "receipt", 2, "metre", DAY(4), { reason: "Bought more" }),
    event("petg", "allocate", 150, "gram", DAY(4)),
    event("petg", "release", 150, "gram", DAY(5)),
    event("petg", "consume", 150, "gram", DAY(5), { reason: "Printed the body", evidence_json: { projectId: "lamp" } }),
    event("petg", "consume", 50, "gram", DAY(6), { reason: "Reconciled", evidence_json: { reconciliationRevisionId: "lamp-1", outcomeKind: "consumed" } }),
    event("petg", "consume", 20, "gram", DAY(6, "11:00"), { reason: "Tried something", evidence_json: { projectId: "mistake" } }),
    event("petg", "allocate", 100, "gram", DAY(7)),
    event("screws", "allocate", 1, "set", DAY(7)),
    event("caliper", "evidence", 1, "piece", DAY(7), { semantics: "informational" })
  );

  old.add("projects",
    project("lamp", "Desk lamp", "planned"), project("shelf", "Wall shelf", "complete"), project("old-idea", "Old idea", "archived", { retired_at: DAY(9) }),
    project("mistake", "Mistake", "idea", { removed_at: DAY(9) })
  );
  old.add("project_revisions",
    revision("lamp-2", "lamp", 2, "CAD complete", { fabrication_route: "printed", intended_printer_item_id: "printer-one" }), revision("lamp-1", "lamp", 1, "concept"),
    revision("shelf-1", "shelf", 1, "fit/function verified", { fabrication_route: "ready_made" }), revision("old-idea-1", "old-idea", 1, "slicer validated"), revision("mistake-1", "mistake", 1, "concept")
  );
  old.add("bom_lines",
    line("body-1", "lamp-1", "Body filament", 180, "gram", { item_id: "petg", role: "consumed", notes: "Any colour" }),
    line("body-2", "lamp-2", "Body filament", 200, "gram", { item_id: "petg", role: "consumed" }),
    line("screws-2", "lamp-2", "M3 screws", 8, "piece", { role: "consumed" }),
    line("measure-2", "lamp-2", "Calipers", 1, "piece", { item_id: "caliper", role: "reusable", required: 0, optional: 1 }),
    line("power-2", "lamp-2", "Power supply", 1, "piece", { item_id: "psu", constraints_json: { category: "electrical" } }),
    line("dropped-2", "lamp-2", "Dropped part", 1, "piece", { retired_at: DAY(5) }),
    line("lost-1", "mistake-1", "Lost part", 1, "piece")
  );
  old.meta("bom_line", "screws-2", {
    createdAt: DAY(3), updatedAt: DAY(4), constraints: { specification: { status: "partial", decisions: { identity: "M3x8" }, missingDecisions: ["head_type"] } },
    alternatives: [{ itemId: "screws", compatible: "confirmed", reason: "Same thread", quantityConversion: { inventory: { quantity: 1, unit: "set" }, requirement: { quantity: 50, unit: "piece" } } }]
  });
  old.meta("bom_line", "power-2", { constraints: { kind: "electronic", sku: "PSU-24", specification: { decisions: { power_rating: "60 W" } } } });
  old.add("reservations",
    { id: "hold-1", project_revision_id: "lamp-2", bom_line_id: "body-2", item_id: "petg", quantity: 100, status: "active", created_at: DAY(7) },
    { id: "hold-2", project_revision_id: "lamp-2", bom_line_id: "screws-2", item_id: "screws", quantity: 1, status: "active", created_at: DAY(7) },
    { id: "hold-3", project_revision_id: "lamp-1", bom_line_id: "body-1", item_id: "petg", quantity: 150, status: "released", created_at: DAY(4), released_at: DAY(5) }
  );
  old.record("requirement_offer", "quote-1", "lamp", "lamp-2", {
    bomLineId: "screws-2", supplier: "ScrewCo", title: "M3x8, box of 50", url: "https://example.com/m3", packageQuantity: 50, packageUnit: "piece", priceMinor: 450, currency: "GBP", taxIncluded: "yes", observedAt: DAY(4)
  });
  old.record("offer_choice", "screws-2", "lamp", "lamp-2", { offerId: "quote-1" });

  old.add("work_items",
    { id: "work-shade", project_id: "lamp", name: "Shade", kind: "part", description: "Print the shade", created_at: DAY(3), updated_at: DAY(3) },
    { id: "work-wiring", project_id: "lamp", name: "Wiring", kind: "electronics", created_at: DAY(3), updated_at: DAY(3) },
    { id: "work-shelf", project_id: "shelf", name: "Brackets", kind: "other", created_at: DAY(3), updated_at: DAY(3) }
  );
  old.add("work_item_revisions", { id: "work-shade-1", work_item_id: "work-shade", revision_number: 1, label: "R01", status: "concept", source_path: "Try a thinner wall", created_at: DAY(3) });
  old.record("work_assignment", "work-shade", "lamp", null, { status: "blocked", assigneeId: "member-1", dueDate: "2026-12-01", notes: "Waiting for white PETG" });
  old.record("work_assignment", "work-wiring", "lamp", null, { status: "done" });

  old.upload("body.stl", "solid one", { artifactId: "body", artifactRevisionId: "upload-1", projectId: "lamp", revisionId: "lamp-2", role: "stl", createdAt: DAY(2) });
  old.upload("body.stl", "solid two", { artifactId: "body", artifactRevisionId: "upload-2", projectId: "lamp", revisionId: "lamp-2", role: "stl", createdAt: DAY(4) });
  old.upload("Body.STL", "solid wrong", { artifactId: "body-wrong", artifactRevisionId: "upload-3", projectId: "lamp", revisionId: "lamp-2", role: "stl", createdAt: DAY(5) });
  old.upload("cover.png", Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), { artifactId: "cover", artifactRevisionId: "upload-4", projectId: "lamp", revisionId: "lamp-1", role: "photo" });
  old.upload("shade.step", "ISO-10303-21;", { artifactId: "shade", artifactRevisionId: "upload-5", projectId: "lamp", workItemId: "work-shade", revisionId: "work-shade-1", role: "cad_source" });
  old.upload("secret.txt", "of a removed project", { artifactId: "gone", artifactRevisionId: "upload-6", projectId: "mistake", role: "text" });
  old.meta("artifact", "body-wrong", { retired: true });
  old.meta("artifact", "body", { author: "Codex", machineBinding: { printerItemId: "printer-one" } });
  old.meta("artifact", "cover", { author: PRIVATE.email });
  old.record("project_presentation", "lamp-1", "lamp", "lamp-1", { coverArtifactId: "cover", imageKind: "render", caption: "How it should look" });

  const printer = { itemId: "printer-one", exactModel: "H2D" };
  old.add("build_configuration_snapshots",
    { id: "setup-1", project_revision_id: "lamp-2", created_at: DAY(3), payload_json: { printerItemSnapshot: printer, filamentSelections: [{ itemId: "petg" }], nozzle: "0.6 mm", profile: "0.3 draft", explicitUnknowns: ["plate"] } },
    {
      id: "setup-2", project_revision_id: "lamp-2", supersedes_snapshot_id: "setup-1", created_at: DAY(4),
      payload_json: { printerItemSnapshot: printer, filamentSelections: [{ itemId: "petg", role: "model" }], nozzle: { diameterMm: 0.4 }, plate: "textured PEI", profile: "0.2 strength", slicer: "Bambu Studio" }
    }
  );
  old.add("artifact_build_configuration_bindings", { id: "binding-1", artifact_id: "body", build_configuration_snapshot_id: "setup-2", project_revision_id: "lamp-2" });
  old.record("build_plan", "lamp-2", "lamp", "lamp-2", {
    name: "Lamp plan", notes: "Go slow", parts: [{ id: "part-1", name: "Body", quantity: 2, artifactId: "body" }, { id: "part-2", name: "Spacer", quantity: 4 }],
    plates: [{ id: "plate-1", name: "Bodies", copies: 2, printerItemId: "printer-one", buildConfigurationId: "setup-2", parts: [{ partId: "part-1", quantity: 1 }], materials: [{ itemId: "petg", grams: 90, role: "model" }], minutes: 200 }]
  });
  old.record("build_plan", "shelf-1", "shelf", "shelf-1", { name: "Shelf plan", parts: [{ id: "p", name: "Bracket", quantity: 1 }], plates: [{ id: "q", name: "Brackets", copies: 1, parts: [{ partId: "p", quantity: 1 }], materials: [{ itemId: "petg", grams: 40 }], minutes: 60 }] });
  old.record("assembly", "lamp-2", "lamp", "lamp-2", {
    name: "Lamp guide", notes: "Wear gloves", parts: [{ id: "a", artifactId: "body", name: "Body", bomLineId: "body-2", notes: "Matt side out", position: [0, 0, 0] }],
    steps: [{ id: "s1", name: "Fit the body", partIds: ["a"], notes: "Push until it clicks" }, { id: "s2", name: "Test it", partIds: [], notes: "" }]
  });
  old.add("inspection_evidence", {
    id: "inspection-1", project_revision_id: "lamp-2", action_id: "action", item_id: "petg", kind: "physical_quantity", result: "confirmed", recorded_at: DAY(6),
    payload_json: { kind: "physical_quantity", result: "confirmed", quantity: 700, unit: "gram", source: "Kitchen scale", observedAt: DAY(6), note: "With the spool taken off" }
  });
  const outcome = (kind: string, quantity: number): Row => ({ bomLineId: "body-1", outcomes: [{ itemId: "petg", kind, quantity, unit: "gram", evidence: { note: "Weighed" } }] });
  old.add("reconciliation_commits", { id: "close-1", draft_id: "draft-1", project_id: "lamp", project_revision_id: "lamp-1", committed_at: DAY(6), payload_json: { status: "committed", lines: [outcome("consumed", 50)] } });
  old.add("reconciliation_drafts",
    { id: "draft-1", project_id: "lamp", project_revision_id: "lamp-1", status: "committed", updated_at: DAY(6), payload_json: { lines: [outcome("consumed", 50)] } },
    { id: "draft-2", project_id: "lamp", project_revision_id: "lamp-2", status: "draft", updated_at: DAY(7), payload_json: { status: "draft", lines: [outcome("damaged_lost", 5)] } }
  );

  old.add("maker_team_members", { id: "member-1", username: PRIVATE.username, public_json: { displayName: PRIVATE.teammate }, password_hash: PRIVATE.hash });
  old.add("forge_workspace_security", { singleton_id: 1, mode: "password", password_hash: PRIVATE.hash });
  old.add("forge_workspace_preferences", { singleton_id: 1, stock_receiving_policy: "on_delivery" });
  old.add("audit_log", { id: "audit-1", action: "create", entity_type: "project", entity_id: "lamp", actor_json: { type: "human", id: PRIVATE.username }, occurred_at: DAY(1) });
  return old;
}

/** The shape of the first public version: fewer tables and columns, and other words for a project's status. */
export function augustInstall(): Install {
  const old = new Install(AUGUST);
  old.add("inventory_items",
    item("petg", "PETG black", "filament", 1000, "gram", "delivered_uncounted", { source_json: null, reported_quantity: null, notes: "From the first import" }),
    item("printer-one", "Workshop printer", "printer", 1, "printer", "commissioned", { source_json: { vendor: "Printer Shop" } })
  );
  old.add("stock_events", event("printer-one", "adjustment", 1, "printer", DAY(1)), event("petg", "consume", 200, "gram", DAY(2), { evidence_json: { projectId: "lamp" } }));
  old.add("projects", project("lamp", "Desk lamp", "active"), project("shelf", "Wall shelf", "on_hold"), project("box", "Box", "retired"), project("hook", "Hook", "complete"));
  old.meta("project", "lamp", { status: "in_progress", currentRevisionId: "lamp-1" });
  old.add("project_revisions", revision("lamp-1", "lamp", 1, "test printed", { machine_id: "Bench printer", material: "PETG" }));
  old.add("bom_lines", line("body-1", "lamp-1", "Body filament", 200, "gram", { item_id: "petg" }), line("dropped-1", "lamp-1", "Dropped part", 1, "piece", { alternative_item_ids_json: ["petg"] }));
  old.meta("bom_line", "dropped-1", { retired: true });
  old.upload("notes.md", "# Lamp", { artifactId: "notes", artifactRevisionId: "upload-1", projectId: "lamp", revisionId: "lamp-1", role: "design_record" });
  return old;
}
