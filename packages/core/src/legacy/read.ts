/**
 * Everything worth keeping from an old database, in one tidy shape.
 *
 * Old versions differ in which tables and columns they have, so nothing here
 * assumes more than an item and a project table. Where the same value was stored
 * twice, this file decides which copy the old app itself believed.
 */
import { normalUnit } from "../rules/units.js";
import { flag, group, groups, isFields, moment, number, parsed, parsedFields, text, texts } from "./fields.js";
import type { Fields } from "./fields.js";
import type { OldDb } from "./source.js";

export type OldKind = "printer" | "tool" | "accessory" | "consumable" | "electronic" | "fastener" | "filament" | "wire" | "adhesive" | "other";
export type OldState = "physically_counted" | "commissioned" | "delivered_uncounted" | "ordered_unverified" | "allocated" | "consumed" | "unknown";

export interface OldLink {
  supplier: string | null;
  url: string | null;
  label: string | null;
  priceMinor: number | null;
  currency: string | null;
  packSize: number | null;
  seenAt: string | null;
}

export interface OldOffer {
  id: string;
  title: string | null;
  supplier: string;
  url: string | null;
  priceMinor: number | null;
  currency: string | null;
  packSize: number;
  packUnit: string;
  shippingMinor: number | null;
  seenAt: string;
  note: string | null;
}

export interface OldImage {
  id: string;
  name: string;
  caption: string | null;
  source: string | null;
  sha256: string | null;
  createdAt: string;
}

export interface OldItem {
  id: string;
  name: string;
  kind: OldKind;
  category: string | null;
  parentCategory: string | null;
  state: OldState;
  sourceStatus: string;
  /** The amount somebody typed or an order said, before any stock movement. */
  claimed: number;
  unit: string;
  reusePolicy: string | null;
  brand: string | null;
  model: string | null;
  variant: string | null;
  sku: string | null;
  description: string | null;
  notes: string | null;
  location: string | null;
  condition: string | null;
  tags: string[];
  links: OldLink[];
  evidence: { source: string | null; note: string | null; observedAt: string | null };
  dimensions: Fields;
  purchase: { vendor: string | null; orders: string[]; ordered: string | null; unitPrice: number | null; currency: string | null; other: string[] };
  hadEmailReference: boolean;
  product: { link: string; facts: Fields; details: Fields } | null;
  offers: OldOffer[];
  images: OldImage[];
  createdAt: string;
  updatedAt: string;
  retiredAt: string | null;
}

/** A product somebody added to the old catalogue without linking it to anything in stock. */
export interface OldProduct {
  id: string;
  facts: Fields;
  at: string;
}

export interface OldEvent {
  id: string;
  itemId: string;
  kind: string;
  absolute: boolean;
  quantity: number;
  unit: string;
  reason: string | null;
  actor: string | null;
  evidence: Fields;
  at: string;
  createdAt: string;
}

export interface OldProject {
  id: string;
  name: string;
  slug: string | null;
  brief: string | null;
  /** idea, planned, ready, building, validating, complete or archived. */
  status: string;
  onHold: boolean;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  removed: boolean;
}

export interface OldRevision {
  id: string;
  parentId: string;
  number: number;
  label: string;
  status: string;
  route: string | null;
  printerId: string | null;
  machine: string | null;
  material: string | null;
  notes: string | null;
  createdAt: string;
}

export interface OldAlternative {
  itemId: string;
  fit: string;
  reason: string | null;
  /** How many of the needed unit one stock unit holds, when somebody worked it out. */
  each: number | null;
}

export interface OldLine {
  id: string;
  revisionId: string;
  name: string;
  quantity: number;
  unit: string;
  reusable: boolean;
  optional: boolean;
  itemId: string | null;
  alternatives: OldAlternative[];
  constraints: Fields;
  notes: string | null;
  retired: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OldReservation {
  id: string;
  revisionId: string;
  lineId: string | null;
  itemId: string;
  quantity: number;
}

export interface OldWork {
  id: string;
  projectId: string;
  name: string;
  kind: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  retired: boolean;
}

export interface OldRecord {
  kind: string;
  id: string;
  projectId: string;
  revisionId: string | null;
  content: Fields;
  createdAt: string;
  updatedAt: string;
}

export interface OldPayload {
  id: string;
  revisionId: string;
  itemId: string | null;
  content: Fields;
  at: string;
}

export interface OldCloseOut extends OldPayload {
  /** False for one that was started and never confirmed. */
  finished: boolean;
}

export interface OldWorkshop {
  items: OldItem[];
  looseProducts: OldProduct[];
  events: OldEvent[];
  projects: OldProject[];
  revisions: OldRevision[];
  works: OldWork[];
  workRevisions: OldRevision[];
  lines: OldLine[];
  /** Only the ones still holding stock. */
  reservations: OldReservation[];
  records: OldRecord[];
  setups: OldPayload[];
  replacedSetups: Map<string, string>;
  setupOfFile: Map<string, string>;
  inspections: OldPayload[];
  closeOuts: OldCloseOut[];
  /** Author, machine and retired state per artifact ID. */
  fileDetails: Map<string, Fields>;
  hadAccounts: boolean;
  auditEntries: number;
  /** The old choice of when bought things counted as stock, if somebody changed it. */
  receiving: string | null;
  /** Plain descriptions of details that were not valid JSON. */
  unreadable: string[];
}

const KIND_OF_CATEGORY: Record<string, OldKind> = {
  printer: "printer", tool: "tool", printer_accessory: "accessory", printer_part: "accessory", workshop: "accessory", filament: "filament",
  fastener: "fastener", adhesive: "adhesive", electronics: "electronic", electrical: "wire", consumable: "consumable", finish: "consumable"
};
const KINDS: ReadonlySet<string> = new Set(["printer", "tool", "accessory", "consumable", "electronic", "fastener", "filament", "wire", "adhesive", "other"]);

const CATEGORY_NAMES: Record<string, string> = {
  printer: "Printers", printer_accessory: "Printer accessories", printer_part: "Printer parts", filament: "Filament", tool: "Tools",
  workshop: "Workshop", fastener: "Fasteners", adhesive: "Adhesives", finish: "Finishes", lighting: "Lighting", electronics: "Electronics",
  electrical: "Electrical", consumable: "Consumables"
};

const STATE_OF_STATUS: Record<string, OldState> = {
  commissioned_available: "commissioned", physically_confirmed: "physically_counted", delivered_uncounted: "delivered_uncounted",
  shipped_available_baseline: "delivered_uncounted", ordered_unverified: "ordered_unverified"
};
const STATES: ReadonlySet<string> = new Set([
  "physically_counted", "commissioned", "delivered_uncounted", "ordered_unverified", "allocated", "consumed", "unknown"
]);

const PROJECT_STATUS: Record<string, string> = {
  idea: "idea", planned: "planned", ready: "ready", building: "building", validating: "validating", complete: "complete", archived: "archived",
  active: "idea", on_hold: "idea", planning: "planned", in_progress: "building", validation: "validating", retired: "archived"
};

const PURCHASE_KEYS: ReadonlySet<string> = new Set(["benchLedger", "vendor", "order", "orders", "ordered", "unit_price", "unitPrice", "unitPriceMinor", "currency"]);
/** Never carried over, whatever they were called. */
const PRIVATE_KEY = /e-?mail|message|thread|token|secret|password|credential/iu;

/** Unit names only the old importer used. */
const OLD_UNITS: Record<string, string> = { printer: "pcs" };
export const newUnit = (unit: string | null): string => normalUnit(OLD_UNITS[unit?.toLowerCase() ?? ""] ?? unit ?? "").slice(0, 24);

const optionalId = (row: Fields, key: string): string | null => text(row, key);

export function readWorkshop(db: OldDb, now: string): OldWorkshop {
  const unreadable: string[] = [];
  const broken = (what: string) => (): void => void unreadable.push(what);
  const metadata = new Map<string, Fields>();
  for (const row of db.rows("forge_runtime_metadata")) metadata.set(`${text(row, "entity_type")}:${text(row, "entity_id")}`, parsedFields(row, "payload_json"));
  const extra = (type: string, id: string): Fields => metadata.get(`${type}:${id}`) ?? {};
  const settings = new Map(db.rows("forge_meta").map((row) => [text(row, "key"), text(row, "value")]));

  const createdAt = (row: Fields): string => moment(row, "created_at") ?? now;
  const updatedAt = (row: Fields): string => moment(row, "updated_at") ?? createdAt(row);
  const idOf = (row: Fields): string => String(row.id);

  // ---------------------------------------------------------------- stock

  const categories = new Map(db.rows("inventory_categories").map((row) => [idOf(row), row]));
  const categoryOfItem = new Map(db.rows("inventory_item_category_assignments").map((row) => [text(row, "item_id"), text(row, "category_node_id")]));
  const products = new Map(db.rows("catalog_products").map((row) => [idOf(row), parsedFields(row, "payload_json", broken("a catalogue product"))]));
  const linked = new Set(db.rows("inventory_product_profiles").map((row) => text(row, "catalog_product_id")));
  // The old app filled its catalogue with a starter set nobody chose.
  const looseProducts = db.rows("catalog_products").filter((row) => !linked.has(idOf(row)) && !idOf(row).startsWith("starter-"))
    .map((row): OldProduct => ({ id: idOf(row), facts: products.get(idOf(row)) ?? {}, at: moment(row, "created_at") ?? now }));
  const profiles = new Map(db.rows("inventory_product_profiles").map((row) => [text(row, "item_id"), row]));
  const suppliers = new Map(db.rows("suppliers").map((row) => [idOf(row), text(row, "name")]));
  const offers = db.rows("offer_snapshots").map((row): OldOffer & { itemId: string } => {
    const more = extra("offer", idOf(row));
    return {
      id: idOf(row), itemId: String(row.item_id), title: text(more, "name") ?? text(row, "title"),
      supplier: text(more, "supplier") ?? suppliers.get(String(row.supplier_id)) ?? "Supplier not recorded", url: webLink(text(row, "url")),
      priceMinor: number(row, "price_minor"), currency: currencyCode(row), packSize: number(row, "package_quantity") ?? 1,
      packUnit: newUnit(text(row, "package_unit")), shippingMinor: number(more, "shippingMinor"), seenAt: moment(row, "observed_at") ?? now, note: text(row, "notes")
    };
  });
  const images = db.rows("inventory_images", ["content"]).map((row): OldImage & { itemId: string } => {
    const details = parsedFields(row, "metadata_json", broken("a photo's details"));
    return {
      id: idOf(row), itemId: String(row.item_id), name: text(details, "filename") ?? "photo", caption: text(details, "caption"),
      source: text(details, "sourceKind"), sha256: text(details, "sha256"), createdAt: moment(details, "createdAt") ?? now
    };
  });

  const items = db.rows("inventory_items").map((row): OldItem => {
    const id = idOf(row);
    const name = text(row, "name") ?? id;
    const source = parsedFields(row, "source_json", broken(`the details of "${name}"`));
    const details = group(source, "benchLedger");
    const evidence = group(details, "evidence");
    const rawCategory = text(row, "category");
    const filed = categories.get(categoryOfItem.get(id) ?? "");
    const parent = filed && categories.get(text(filed, "parent_id") ?? "");
    const kind = text(details, "kind") ?? "";
    const state = text(evidence, "state") ?? "";
    const profile = profiles.get(id);
    const product = profile && products.get(text(profile, "catalog_product_id") ?? "");
    const sourceStatus = text(row, "source_status") ?? "unknown";
    return {
      id, name,
      kind: KINDS.has(kind) ? (kind as OldKind) : KIND_OF_CATEGORY[rawCategory ?? ""] ?? "other",
      category: filed ? categoryName(text(filed, "name")) : rawCategoryName(rawCategory),
      parentCategory: parent ? categoryName(text(parent, "name")) : null,
      state: STATES.has(state) ? (state as OldState) : STATE_OF_STATUS[sourceStatus] ?? "unknown",
      sourceStatus,
      claimed: Math.max(0, number(row, "reported_quantity") ?? number(row, "purchased_quantity") ?? 0),
      unit: newUnit(text(row, "unit")),
      reusePolicy: text(row, "reuse_policy"),
      brand: text(row, "manufacturer"), model: text(row, "model"), variant: text(row, "variant"), sku: text(details, "sku"),
      description: text(details, "description"), notes: text(row, "notes"), location: text(details, "location"), condition: text(details, "condition"),
      tags: texts(details, "tags"),
      links: groups(details, "links").map((link) => {
        const url = text(link, "url");
        return {
          supplier: text(link, "supplier"), url: webLink(url), label: [text(link, "label"), webLink(url) ? null : url].filter(Boolean).join(", ") || null, priceMinor: number(link, "currentPriceMinor"),
          currency: currencyCode(link), packSize: number(link, "packageQuantity"), seenAt: moment(link, "observedAt")
        };
      }),
      evidence: { source: text(evidence, "source"), note: text(evidence, "note"), observedAt: moment(evidence, "observedAt") },
      dimensions: parsedFields(row, "dimensions_json", broken(`the dimensions of "${name}"`)),
      purchase: {
        vendor: text(source, "vendor"),
        orders: [...new Set([...texts(source, "order"), ...texts(source, "orders")])],
        ordered: text(source, "ordered"),
        unitPrice: number(source, "unit_price") ?? number(source, "unitPrice") ?? hundredth(number(source, "unitPriceMinor")),
        currency: currencyCode(source),
        other: Object.entries(source).flatMap(([key, value]) => otherDetail(key, value))
      },
      hadEmailReference: Object.keys(source).some((key) => /e-?mail/iu.test(key)),
      product: profile && product ? { link: text(profile, "link_state") ?? "reported", facts: product, details: parsedFields(profile, "details_json") } : null,
      offers: offers.filter((offer) => offer.itemId === id),
      images: images.filter((image) => image.itemId === id),
      createdAt: createdAt(row), updatedAt: updatedAt(row), retiredAt: moment(row, "retired_at")
    };
  });

  const events = db.rows("stock_events").map((row): OldEvent => {
    const occurred = moment(row, "occurred_at") ?? moment(row, "created_at") ?? now;
    return {
      id: idOf(row), itemId: String(row.item_id), kind: text(row, "kind") ?? "evidence", absolute: row.semantics === "absolute_count",
      quantity: number(row, "quantity") ?? 0, unit: newUnit(text(row, "unit")), reason: text(row, "reason"),
      actor: text(parsedFields(row, "actor_json"), "type"), evidence: parsedFields(row, "evidence_json"),
      at: occurred, createdAt: moment(row, "created_at") ?? occurred
    };
  });

  // ---------------------------------------------------------------- projects

  // Before version 2 the finer status lived beside the project, not in it.
  const statusInMetadata = !(Number(settings.get("project_schema_version")) >= 2);
  const projects = db.rows("projects").map((row): OldProject => {
    const more = extra("project", idOf(row));
    const raw = (statusInMetadata ? text(more, "status") : null) ?? text(row, "status") ?? "idea";
    const status = PROJECT_STATUS[raw] ?? "idea";
    return {
      id: idOf(row), name: text(row, "name") ?? idOf(row), slug: text(row, "slug"), brief: text(row, "description"),
      status, onHold: raw === "on_hold" || row.status === "on_hold",
      createdAt: createdAt(row), updatedAt: updatedAt(row),
      archivedAt: status === "archived" ? moment(row, "retired_at") ?? updatedAt(row) : null,
      removed: text(row, "removed_at") !== null
    };
  });

  const revision = (row: Fields, parent: string, notes: string): OldRevision => ({
    id: idOf(row), parentId: String(row[parent]), number: number(row, "revision_number") ?? 1, label: text(row, "label") ?? `R${String(row.revision_number)}`,
    status: text(row, "status") ?? "concept", route: text(row, "fabrication_route"), printerId: optionalId(row, "intended_printer_item_id"),
    machine: text(row, "machine_id"), material: text(row, "material"), notes: text(row, notes), createdAt: createdAt(row)
  });
  const inOrder = (a: OldRevision, b: OldRevision): number => a.number - b.number || (a.id < b.id ? -1 : 1);

  const lines = db.rows("bom_lines").map((row): OldLine => {
    const more = extra("bom_line", idOf(row));
    const listed = Array.isArray(more.alternatives) ? groups(more, "alternatives") : null;
    const stored = parsed(row, "alternative_item_ids_json");
    return {
      id: idOf(row), revisionId: String(row.revision_id), name: text(row, "name") ?? "Part", quantity: number(row, "quantity") ?? 1, unit: newUnit(text(row, "unit")),
      reusable: row.role === "reusable", optional: flag(row, "optional") || row.required === 0, itemId: optionalId(row, "item_id"),
      alternatives: listed
        ? listed.flatMap(alternative)
        : (Array.isArray(stored) ? stored : []).map((itemId) => ({ itemId: String(itemId), fit: "conditional", reason: null, each: null })),
      constraints: isFields(more.constraints) ? more.constraints : parsedFields(row, "constraints_json"),
      notes: text(row, "notes"), retired: text(row, "retired_at") !== null || more.retired === true,
      createdAt: moment(more, "createdAt"), updatedAt: moment(more, "updatedAt")
    };
  });

  const reservations = db.rows("reservations").filter((row) => row.status === "active").map((row): OldReservation => ({
    id: idOf(row), revisionId: String(row.project_revision_id), lineId: optionalId(row, "bom_line_id"), itemId: String(row.item_id), quantity: number(row, "quantity") ?? 0
  }));

  const works = db.rows("work_items").map((row): OldWork => ({
    id: idOf(row), projectId: String(row.project_id), name: text(row, "name") ?? "Work", kind: text(row, "kind"), description: text(row, "description"),
    createdAt: createdAt(row), updatedAt: updatedAt(row), retired: text(row, "retired_at") !== null
  }));

  const records = db.rows("maker_workflow_records").map((row): OldRecord => ({
    kind: text(row, "kind") ?? "", id: idOf(row), projectId: String(row.project_id), revisionId: text(row, "revision_id"),
    content: parsedFields(row, "payload_json", broken(`a saved ${(text(row, "kind") ?? "record").replaceAll("_", " ")}`)), createdAt: createdAt(row), updatedAt: updatedAt(row)
  }));

  const payload = (row: Fields, at: string): OldPayload => ({
    id: idOf(row), revisionId: String(row.project_revision_id), itemId: text(row, "item_id"),
    content: parsedFields(row, "payload_json", broken("a saved record")), at: moment(row, at) ?? now
  });
  const setups = db.rows("build_configuration_snapshots");
  const drafts = db.rows("reconciliation_drafts").filter((row) => row.status !== "committed");

  return {
    items, looseProducts, events, projects,
    revisions: db.rows("project_revisions").map((row) => revision(row, "project_id", "notes")).sort(inOrder),
    works,
    // The old app kept a workstream's notes in a column named for something else.
    workRevisions: db.rows("work_item_revisions").map((row) => revision(row, "work_item_id", "source_path")).sort(inOrder),
    lines, reservations, records,
    setups: setups.map((row) => payload(row, "created_at")),
    replacedSetups: new Map(setups.flatMap((row) => (text(row, "supersedes_snapshot_id") ? [[String(row.supersedes_snapshot_id), idOf(row)] as const] : []))),
    setupOfFile: new Map(db.rows("artifact_build_configuration_bindings").map((row) => [String(row.artifact_id), String(row.build_configuration_snapshot_id)])),
    inspections: db.rows("inspection_evidence").map((row) => payload(row, "recorded_at")),
    closeOuts: [
      ...db.rows("reconciliation_commits").map((row) => ({ ...payload(row, "committed_at"), finished: true })),
      ...drafts.map((row) => ({ ...payload(row, "updated_at"), finished: false }))
    ],
    fileDetails: new Map([...metadata].filter(([key]) => key.startsWith("artifact:")).map(([key, value]) => [key.slice("artifact:".length), value])),
    hadAccounts: db.rows("maker_team_members", ["password_hash"]).length > 0 || db.rows("forge_workspace_security", ["password_hash"]).some((row) => row.mode === "password"),
    auditEntries: db.rows("audit_log", ["metadata_json"]).length,
    receiving: db.rows("forge_workspace_preferences").map((row) => text(row, "stock_receiving_policy")).find((policy) => policy !== "on_receipt") ?? null,
    unreadable
  };
}

function alternative(entry: Fields): OldAlternative[] {
  const itemId = text(entry, "itemId");
  if (!itemId) return [];
  const conversion = group(entry, "quantityConversion");
  const stock = number(group(conversion, "inventory"), "quantity");
  const needed = number(group(conversion, "requirement"), "quantity");
  return [{ itemId, fit: text(entry, "compatible") ?? "unknown", reason: text(entry, "reason"), each: stock && needed ? needed / stock : null }];
}

/** A category somebody can rename. "Other" says nothing, so it becomes no category. */
function categoryName(name: string | null): string | null {
  if (!name || name.toLowerCase() === "other") return null;
  return Object.values(CATEGORY_NAMES).find((known) => known.toLowerCase() === name.toLowerCase()) ?? name;
}

/** The fixed word older versions stored on the item itself. */
function rawCategoryName(raw: string | null): string | null {
  return raw === null ? null : CATEGORY_NAMES[raw] ?? categoryName(raw.replace(/[_-]+/gu, " ").replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()));
}

export function currencyCode(from: Fields): string | null {
  const code = text(from, "currency")?.toUpperCase() ?? "";
  return /^[A-Z]{3}$/u.test(code) ? code : null;
}

function hundredth(minor: number | null): number | null {
  return minor === null ? null : minor / 100;
}

export function webLink(url: string | null): string | null {
  return url && /^https?:\/\//iu.test(url) && url.length <= 2000 ? url : null;
}

/** Anything else an import recorded about where an item came from, except private references. */
function otherDetail(key: string, value: unknown): string[] {
  if (PURCHASE_KEYS.has(key) || PRIVATE_KEY.test(key)) return [];
  if (typeof value !== "string" && typeof value !== "number") return [];
  const words = String(value).trim();
  if (words === "" || words.includes("@")) return [];
  const label = key.replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/[_-]+/gu, " ").toLowerCase();
  return [`${label.charAt(0).toUpperCase()}${label.slice(1)}: ${words}`];
}
