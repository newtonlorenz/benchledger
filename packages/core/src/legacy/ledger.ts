/**
 * Works out what was really on the shelf.
 *
 * The old app never stored a balance. It replayed movements over a starting
 * amount that depended on what was known about the item, so the same rule is
 * repeated here and its result is what the new item starts with.
 */
import type { Actor, Confidence, StockEventKind } from "../contract/index.js";
import { say, tidy } from "../rules/units.js";
import { number, text } from "./fields.js";
import type { OldEvent, OldItem } from "./read.js";
import { capital, clip, sentence } from "./wording.js";

export const OLD_APP: Actor = { kind: "system", name: "Old BenchLedger" };

export interface Movement {
  /** The old event, or null for one that states where the record began or ended. */
  oldId: string | null;
  at: string;
  kind: StockEventKind;
  before: number | null;
  after: number;
  delta: number;
  priorConfidence: Confidence;
  priorCountedAt: string | null;
  unit: string;
  reason: string | null;
  evidence: OldEvent["evidence"];
  actor: Actor;
}

export interface Shelf {
  quantity: number;
  confidence: Confidence;
  countedAt: string | null;
  /** Still on its way, never part of `quantity`. */
  onOrder: number;
  movements: Movement[];
  /** Old entries that set stock aside or only recorded a remark. */
  bookkeeping: number;
  /** Stock marked as spoken for that no project claims. */
  heldLoose: number;
  /** Things the maker should look at. */
  doubts: string[];
}

/** For these the recorded amount was a claim, and the replay started from it. */
const NOT_COUNTED_STATUSES: ReadonlySet<string> = new Set(["delivered_uncounted", "shipped_available_baseline", "ordered_unverified"]);

const MOVES: Record<string, { kind: StockEventKind; sign: 1 | -1 }> = {
  receipt: { kind: "receive", sign: 1 }, return: { kind: "return", sign: 1 }, adjustment: { kind: "count", sign: 1 },
  consume: { kind: "use", sign: -1 }, loss: { kind: "lost", sign: -1 }
};

const OPENING: Partial<Record<OldItem["state"], string>> = {
  delivered_uncounted: "Recorded as delivered, not counted", unknown: "Amount on record, not counted", allocated: "Amount on record, all of it spoken for",
  ordered_unverified: "Recorded as ordered, then used"
};

export function takeStock(item: OldItem, events: readonly OldEvent[], reserved: number): Shelf {
  const inOrder = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const moving = inOrder.filter((event) => event.kind !== "evidence" && (event.absolute || event.kind in MOVES));
  const held = inOrder.reduce((sum, event) => sum + (event.kind === "allocate" ? event.quantity : event.kind === "release" ? -event.quantity : 0), 0);
  const doubts: string[] = [];

  const firstCount = moving.find((event) => event.absolute);
  const start = NOT_COUNTED_STATUSES.has(item.sourceStatus) ? item.claimed : Math.max(0, firstCount ? number(firstCount.evidence, "claimedBaseline") ?? 0 : 0);
  const shelf = (rest: Pick<Shelf, "quantity" | "confidence" | "countedAt" | "movements"> & { onOrder?: number }): Shelf => ({
    onOrder: 0, ...rest, bookkeeping: inOrder.length - moving.length, heldLoose: Math.max(0, tidy(held - reserved)), doubts
  });

  if (item.state === "ordered_unverified" && moving.length === 0) {
    return shelf({ quantity: 0, confidence: "unverified", countedAt: null, onOrder: item.claimed, movements: [] });
  }
  if (item.state === "ordered_unverified") doubts.push(`${item.name} was still marked as ordered, but some had been used. It is now in stock as not counted, so check how much is there.`);

  const now: { quantity: number | null; confidence: Confidence; countedAt: string | null } = { quantity: null, confidence: "unverified", countedAt: null };
  const movements: Movement[] = [];
  let wentNegative = false;
  const move = (change: Pick<Movement, "oldId" | "at" | "kind" | "unit" | "reason" | "evidence" | "actor"> & { after: number }): void => {
    const after = tidy(change.after);
    movements.push({ ...change, before: now.quantity, after, delta: tidy(after - (now.quantity ?? 0)), priorConfidence: now.confidence, priorCountedAt: now.countedAt });
    now.quantity = after;
  };
  const note = (kind: StockEventKind, at: string, after: number, reason: string): void =>
    move({ oldId: null, at, kind, after, unit: item.unit, reason, evidence: {}, actor: OLD_APP });

  const opening = OPENING[item.state] ?? "Recorded before it was counted";
  if (start > 0) note("add", firstTime(item, moving), start, opening);
  for (const event of moving) {
    const step = event.absolute ? undefined : MOVES[event.kind];
    const after = step ? (now.quantity ?? 0) + step.sign * event.quantity : event.quantity;
    if (tidy(after) < 0) wentNegative = true;
    move({
      oldId: event.id, at: event.at, kind: step?.kind ?? "count", after: Math.max(0, after), unit: event.unit, reason: reasonFor(event),
      evidence: event.evidence, actor: actorOf(event.actor)
    });
    if (event.absolute) {
      now.confidence = "counted";
      if (!isFirstRecord(event)) now.countedAt = event.at;
    }
  }

  const counted = item.state === "physically_counted" || item.state === "commissioned";
  if (item.state === "consumed") {
    if (now.quantity === null && item.claimed > 0) note("add", item.createdAt, item.claimed, "Amount on record");
    if (now.quantity) note("use", item.updatedAt, 0, "Marked as used up in the old BenchLedger");
  } else if (item.state === "allocated" || item.state === "unknown") {
    // The old app showed the recorded amount for these and ignored the replay.
    if (now.quantity === null && item.claimed > 0) note("add", item.createdAt, item.claimed, opening);
    else if ((now.quantity ?? 0) !== item.claimed) note("count", item.updatedAt, item.claimed, opening);
  } else if (counted && moving.length === 0 && item.claimed > 0) {
    doubts.push(`${item.name} says ${say(item.claimed, item.unit)} was counted, but the old stock history has nothing for it, so the old app showed none. Count it again.`);
  }
  const quantity = now.quantity ?? 0;
  if (wentNegative) doubts.push(`The old stock history of ${item.name} used more than was there. It now shows ${say(quantity, item.unit)}, so count it again.`);

  const sure = counted && !wentNegative && moving.length > 0;
  return shelf({
    quantity, confidence: sure ? "counted" : "unverified",
    countedAt: sure ? now.countedAt ?? item.evidence.observedAt ?? item.createdAt : null, movements
  });
}

/** The first movement may carry an earlier date than the item itself. */
function firstTime(item: OldItem, moving: readonly OldEvent[]): string {
  const first = moving[0]?.at;
  return first && first < item.createdAt ? first : item.createdAt;
}

function isFirstRecord(event: OldEvent): boolean {
  return event.evidence.bootstrap === true;
}

function reasonFor(event: OldEvent): string | null {
  if (isFirstRecord(event)) return "First recorded in the old BenchLedger";
  const remark = text(event.evidence, "note");
  const outcomes: Record<string, string> = {
    consumed: "Used up, recorded when the project was closed out", damaged_lost: "Damaged or lost, recorded when the project was closed out",
    converted_asset: "Turned into something else when the project was closed out"
  };
  const imported = event.reason !== null && /^Imported \S+ stock evidence/u.test(event.reason);
  const reason = outcomes[text(event.evidence, "outcomeKind") ?? ""] ?? (imported ? "Brought in by an import" : event.reason);
  if (reason === null || remark === null || remark === reason) return reason ?? remark;
  return clip(`${sentence(reason)} ${capital(remark)}`, 500);
}

function actorOf(type: string | null): Actor {
  if (type === "human") return { kind: "person", name: "You" };
  // The old app knew agents only by the token they used, which is not carried over.
  if (type === "agent") return { kind: "agent", name: "Assistant" };
  return OLD_APP;
}

/** The project a movement was for, by whichever route the old app recorded it. */
export function projectOfMovement(movement: Pick<Movement, "evidence">, projectOfRevision: (revisionId: string) => string | undefined): string | null {
  const direct = text(movement.evidence, "projectId");
  const revision = text(movement.evidence, "reconciliationRevisionId");
  return direct ?? (revision ? projectOfRevision(revision) ?? null : null);
}
