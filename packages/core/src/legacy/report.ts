/** What the person is told afterwards: how much came over, and what stayed behind on purpose. */
import type { Ready, Tally } from "./carry.js";
import type { KeptFiles } from "./keep.js";
import type { Converted } from "./projects.js";
import type { OldWorkshop } from "./read.js";
import type { ConvertedStock } from "./stock.js";
import { plain } from "./wording.js";

export interface Written extends ConvertedStock, Converted {
  files: Ready<"files">[];
  orders: Ready<"orders">[];
}

/** Old revisions that belong to a project that came over. */
function carriedRevisions(old: OldWorkshop): ReadonlySet<string> {
  const projects = new Set(old.projects.filter((project) => !project.removed).map((project) => project.id));
  return new Set(old.revisions.filter((revision) => projects.has(revision.parentId)).map((revision) => revision.id));
}

/** `found` counts what was in the old workshop, `imported` how many of those have a place in the new one. */
export function countUp(old: OldWorkshop, files: KeptFiles, written: Written): Record<string, { found: number; imported: number }> {
  const revisions = carriedRevisions(old);
  const lines = new Map(old.lines.filter((line) => !line.retired && revisions.has(line.revisionId)).map((line) => [line.id, line]));
  const records = (kind: string): typeof old.records => old.records.filter((record) => record.kind === kind);
  const carried = (entries: readonly { revisionId: string | null }[]): number => entries.filter((entry) => revisions.has(entry.revisionId ?? "")).length;
  const kinds = { quotes: records("requirement_offer"), plans: records("build_plan"), guides: records("assembly") };
  const itemOffers = old.items.reduce((sum, item) => sum + item.offers.length, 0);
  const inspected = [...old.inspections, ...old.closeOuts];
  return {
    items: { found: old.items.length, imported: written.items.length },
    "item photos": { found: old.items.reduce((sum, item) => sum + item.images.length, 0), imported: files.photos.size },
    "stock changes": { found: old.events.length, imported: old.events.length - written.bookkeeping },
    "items on order": { found: written.onOrder.length, imported: written.orders.reduce((sum, order) => sum + order.lines.length, 0) },
    "saved products": { found: old.looseProducts.length, imported: old.looseProducts.length },
    projects: { found: old.projects.length, imported: written.projects.length },
    versions: { found: old.revisions.length, imported: revisions.size },
    parts: { found: old.lines.length, imported: lines.size },
    "supplier prices": { found: itemOffers + kinds.quotes.length, imported: itemOffers + kinds.quotes.filter((quote) => lines.has(String(quote.content.bomLineId))).length },
    tasks: { found: old.works.length, imported: written.tasks.length },
    files: { found: files.found, imported: files.uploads.length },
    "print plans": { found: kinds.plans.length, imported: carried(kinds.plans) },
    "build guides": { found: kinds.guides.length, imported: carried(kinds.guides) },
    "print settings": { found: old.setups.length, imported: carried(old.setups) },
    "checks and close-outs": { found: inspected.length, imported: carried(inspected) }
  };
}

export function explainLeftOut(old: OldWorkshop, files: KeptFiles, written: Written, tally: Tally): void {
  const removed = old.projects.filter((project) => project.removed);
  const guides = old.records.filter((record) => record.kind === "assembly").length;
  const emails = old.items.filter((item) => item.hadEmailReference).length;
  const names = removed.map((project) => project.name).join(", ");
  tally.leftOut(removed.length, "project", "projects", `you had removed: ${names}. ${files.ofRemoved > 0 ? `Files in there: ${files.ofRemoved}.` : "No files were in there."}`);
  tally.leftOut(old.lines.filter((line) => line.retired).length, "part", "parts", "you had taken off a parts list.");
  tally.leftOut(written.bookkeeping, "stock entry", "stock entries", "that only set parts aside or added a remark, so no amount changed.");
  tally.leftOut(guides, "set", "sets", "of 3D positions from build guides. The steps themselves came over.");
  tally.leftOut(emails, "link", "links", "from an item to an order email. Order numbers came over where there were any.");
  tally.leftOut(old.auditEntries, "entry", "entries", "of the old activity log. The new one starts today.");
  if (old.receiving) tally.skipped.push(`The setting for when bought things count as stock ("${plain(old.receiving)}"). They now count when you mark an order as arrived.`);
  if (old.hadAccounts) tally.skipped.push("The old password and team accounts. Choose a new password when you first open the new BenchLedger.");
  tally.skipped.push("Access tokens for assistants and scripts. Connect each one again.");
  if (old.unreadable.length > 0) tally.warn(`Some old details were damaged and could not be read: ${[...new Set(old.unreadable)].join(", ")}. Everything else about them came over.`);
}
