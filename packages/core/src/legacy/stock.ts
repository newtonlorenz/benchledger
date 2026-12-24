/** The whole stock side of an old workshop: items, how much there is, how it got that way and what is still on its way. */
import type { Codes, Ready, Tally } from "./carry.js";
import { convertItem } from "./items.js";
import { projectOfMovement, takeStock } from "./ledger.js";
import type { Movement } from "./ledger.js";
import type { OldEvent, OldItem, OldWorkshop } from "./read.js";
import { clip, lines, sentence } from "./wording.js";

export interface ConvertedStock {
  items: Ready<"items">[];
  events: Ready<"stock_events">[];
  onOrder: { item: OldItem; quantity: number }[];
  /** Old entries that moved nothing, so they are not in the history. */
  bookkeeping: number;
}

/** Item and project codes must have been handed out. */
export function convertStock(old: OldWorkshop, codes: Codes, tally: Tally): ConvertedStock {
  const projects = new Map(old.projects.map((project) => [project.id, project]));
  const projectOfRevision = new Map(old.revisions.map((revision) => [revision.id, revision.parentId]));
  const eventsOf = new Map<string, OldEvent[]>();
  for (const event of old.events) eventsOf.set(event.itemId, [...(eventsOf.get(event.itemId) ?? []), event]);

  const out: ConvertedStock = { items: [], events: [], onOrder: [], bookkeeping: 0 };
  const moved: { item: OldItem; movement: Movement }[] = [];
  for (const item of old.items) {
    const reserved = old.reservations.filter((held) => held.itemId === item.id && codes.find("revision", held.revisionId)).reduce((sum, held) => sum + held.quantity, 0);
    const shelf = takeStock(item, eventsOf.get(item.id) ?? [], reserved);
    out.items.push(convertItem(item, shelf, codes));
    out.bookkeeping += shelf.bookkeeping;
    if (shelf.onOrder > 0 && item.retiredAt === null) out.onOrder.push({ item, quantity: shelf.onOrder });
    for (const doubt of shelf.doubts) tally.warn(doubt);
    moved.push(...shelf.movements.map((movement) => ({ item, movement })));
  }
  // Codes follow time, so the history reads in order whichever way it is sorted.
  moved.sort((a, b) => Date.parse(a.movement.at) - Date.parse(b.movement.at));
  for (const { item, movement } of moved) {
    const oldProject = projectOfMovement(movement, (revisionId) => projectOfRevision.get(revisionId));
    const projectId = codes.find("project", oldProject);
    const lost = projectId === null && oldProject !== null && `For ${projects.get(oldProject)?.name ?? "a project"}, since removed`;
    const reason = lines(movement.reason && (lost ? sentence(movement.reason) : movement.reason), lost)?.replaceAll("\n", " ") ?? null;
    const { at, kind, delta, before, after, priorConfidence, priorCountedAt, unit, actor } = movement;
    out.events.push({
      id: movement.oldId ? codes.assign("event", movement.oldId, "stock_events") : codes.next("stock_events"), itemId: codes.find("item", item.id)!,
      at, kind, delta, before, after, priorConfidence, priorCountedAt, priorLevel: null, unit, reason: reason && clip(reason, 500), projectId, runId: null, orderId: null, orderLine: null, actor,
      createdAt: at, updatedAt: at
    });
  }
  return out;
}
