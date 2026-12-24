/** Turns a parts list and the shelves into: have, check, on order, make, buy, or decide. */
import type { NeedState } from "../contract/index.js";
import type { ItemRow, NeedRow } from "../store/tables.js";
import { convert, say, tidy } from "./units.js";

export interface Shelf {
  item(id: string): ItemRow | undefined;
  /** Held by other projects, in the item's unit. */
  heldElsewhere(itemId: string, projectId: string): number;
  /** What this version of the project has already used up, in the item's unit. */
  usedHere(itemId: string, projectId: string): number;
  /** The latest earlier version of the project that this item went into: "v3". */
  usedBefore(itemId: string, projectId: string): string | null;
  /** Still to arrive for this item and more than the lines it was ordered for need, in the item's unit. */
  incoming(itemId: string): number;
  /** Still to arrive for this exact line, in the line's unit. */
  incomingFor(needId: string): number;
  /** Still to arrive of this very tool, but ordered for somebody else, in the line's unit. */
  incomingToLend(need: NeedRow): number;
}

export interface Readiness {
  state: NeedState;
  because: string;
  /** Still to be found, in the line's unit. */
  short: number;
  /** In this version of the project already, in the line's unit. */
  used: number;
  /** The stock item this verdict is about. */
  itemId: string | null;
  /** The earlier version that has it, when there is none left. */
  wentInto?: string | undefined;
}

/** What earlier lines have already claimed, so two lines that share an item do not both count the last one. */
export interface Claims {
  shelf: Map<string, number>;
  used: Map<string, number>;
}

export const newClaims = (): Claims => ({ shelf: new Map(), used: new Map() });

const claim = (claims: Map<string, number>, itemId: string, amount: number): void => {
  if (amount > 0) claims.set(itemId, tidy((claims.get(itemId) ?? 0) + amount));
};

/** The build does not wait for an optional extra, so that only gets what the other parts leave. */
export const requiredFirst = <T extends { optional: boolean }>(parts: readonly T[]): T[] => [...parts.filter((part) => !part.optional), ...parts.filter((part) => part.optional)];

/** Judges a whole list, what is needed first and then in order. A finished project has found all it needed. */
export function judgeNeeds(needs: readonly NeedRow[], shelf: Shelf, finished = false): Map<string, Readiness> {
  return withDeliveries(needs, onShelves(needs, shelf, finished), shelf);
}

/** What the shelves alone can give. */
export function onShelves(needs: readonly NeedRow[], shelf: Shelf, finished = false, claims: Claims = newClaims()): Map<string, Readiness> {
  return new Map(requiredFirst(needs).map((need) => {
    const verdict = judge(need, shelf, claims);
    return [need.id, finished && !need.undecided ? { state: "have", because: "The project is finished", short: 0, used: verdict.used, itemId: need.itemId } : verdict];
  }));
}

/** Then what is on its way: first to the line it was ordered for, and what is left over to the others. */
export function withDeliveries(needs: readonly NeedRow[], found: ReadonlyMap<string, Readiness>, shelf: Shelf, taken = new Map<string, number>()): Map<string, Readiness> {
  return new Map(requiredFirst(needs).map((need) => {
    const verdict = found.get(need.id)!;
    return [need.id, verdict.state === "buy" ? deliver(need, verdict, shelf, taken) : verdict];
  }));
}

function deliver(need: NeedRow, verdict: Readiness, shelf: Shelf, taken: Map<string, number>): Readiness {
  // A tool is not used up, so what comes for one project serves the others as well.
  let short = tidy(Math.max(0, verdict.short - shelf.incomingFor(need.id) - (need.reusable ? shelf.incomingToLend(need) : 0)));
  for (const id of need.reusable ? [] : [need.itemId, ...need.alternativeIds]) {
    const item = id ? shelf.item(id) : undefined;
    const wanted = item && short > 0 ? convert(short, need.unit, item.unit) : null;
    if (!item || wanted === null) continue;
    const share = Math.min(wanted, Math.max(0, shelf.incoming(item.id) - (taken.get(item.id) ?? 0)));
    claim(taken, item.id, share);
    short = convert(tidy(wanted - share), item.unit, need.unit) ?? short;
  }
  return short <= 0 && verdict.short > 0 ? { ...verdict, state: "ordered", because: onItsWay(need, tidy(need.quantity - verdict.short)), short: 0 } : { ...verdict, short };
}

/** Somebody who has just written down that one of two came wants to see that it was heard. */
function onItsWay({ quantity, unit }: NeedRow, here: number): string {
  if (here <= 0) return "On its way";
  if (unit !== "pcs") return `${here} of ${say(quantity, unit)}, the rest is on its way`;
  return `${here} of ${quantity}, ${quantity - here === 1 ? "the other is on its way" : "the others are on their way"}`;
}

function judge(need: NeedRow, shelf: Shelf, claims: Claims): Readiness {
  if (need.undecided) return { state: "decide", because: need.undecided, short: need.quantity, used: 0, itemId: need.itemId };
  if (need.quantity <= 0) return { state: "have", because: "None needed", short: 0, used: 0, itemId: need.itemId };
  const found = onShelf(need, shelf, claims);
  if (!need.make || found.state !== "buy") return found;
  const made = tidy(need.quantity - found.short);
  return { ...found, state: "make", because: made > 0 ? `${say(made, need.unit)} made, ${say(found.short, need.unit)} to go` : "You make this yourself" };
}

function onShelf(need: NeedRow, shelf: Shelf, claims: Claims): Readiness {
  const linked = need.itemId ? shelf.item(need.itemId) : undefined;
  const others = need.alternativeIds.map((id) => shelf.item(id)).filter((item): item is ItemRow => item !== undefined);
  if (!linked && others.length === 0) return { state: "buy", because: "Not in stock", short: need.quantity, used: 0, itemId: null };

  const verdicts = [...(linked ? [linked] : []), ...others].map((item) => ({ item, ...offerFrom(item, need, shelf, claims) }));
  const best = verdicts.find((verdict) => verdict.state === "have") ?? verdicts.find((verdict) => verdict.state === "check") ?? verdicts[0]!;
  const { item, state, because } = best;
  const swapped = linked !== undefined && item.id !== linked.id ? `Use ${item.name} (${item.id}) instead. ` : "";
  claim(claims.shelf, item.id, best.claim);
  claim(claims.used, item.id, best.used);
  const used = convert(best.used, item.unit, need.unit) ?? 0;
  return state === "buy" ? { state, because, short: best.short, used, itemId: item.id, wentInto: best.wentInto } : { state, because: `${swapped}${because}`, short: 0, used, itemId: item.id };
}

interface Offered {
  state: "have" | "check" | "buy";
  because: string;
  short: number;
  /** Taken from the shelf, and taken from what was used already. Both in the item's unit. */
  claim: number;
  used: number;
  wentInto?: string | undefined;
}

/** Only ever on the shopping list, so there was never one here. Whoever says that something is used up is sure of more than that. */
export const isOnlyWanted = (item: Pick<ItemRow, "confidence" | "quantity" | "level" | "location">): boolean =>
  item.confidence === "unverified" && item.quantity === null && item.level === "out" && item.location === null;

function offerFrom(item: ItemRow, need: NeedRow, shelf: Shelf, claims: Claims): Offered {
  const place = item.location ? `, ${item.location}` : "";
  const wanted = convert(need.quantity, need.unit, item.unit);
  // The pump that is already built in is not missing, even though the shelf is empty.
  const used = need.reusable || wanted === null ? 0 : Math.min(wanted, tidy(Math.max(0, shelf.usedHere(item.id, need.projectId) - (claims.used.get(item.id) ?? 0))));
  if (wanted !== null && wanted > 0 && used >= wanted) return { state: "have", because: "Already used", short: 0, claim: 0, used };

  // Half of them are in already, so what is said next is about the other half.
  const about = (rest: string): string => (used > 0 ? `${say(used, item.unit)} used already, ${rest.charAt(0).toLowerCase()}${rest.slice(1)}` : rest);
  const no = (because: string, lacking = tidy((wanted ?? 0) - used)): Offered => ({ state: "buy", because: about(because), short: convert(lacking, item.unit, need.unit) ?? need.quantity, claim: 0, used });
  const unsure = (because: string): Offered => ({ state: "check", because: about(because), short: 0, claim: 0, used });
  const yes = (because: string, claimed = 0): Offered => ({ state: "have", because: about(because), short: 0, claim: claimed, used });

  if (item.quantity === null) {
    if (item.level === "plenty") return yes(`Plenty${place}`);
    if (item.level === "low") return unsure("Running low. Check there is enough");
    if (item.level === "out") return no(isOnlyWanted(item) ? "Not in stock" : used > 0 ? "None left" : "Used up");
    return item.kind === "machine" || item.kind === "tool" ? yes(`In the workshop${place}`) : unsure("Never counted");
  }

  // Lent to one project, a tool is still there for the next, so it does not matter what the others need.
  if (need.reusable) {
    if (item.quantity <= 0) return no("Not in the workshop");
    // Nobody can say how many keys are in a set.
    if (wanted === null || item.quantity >= wanted) return yes(`In the workshop${place}`);
    return no(`Only ${say(item.quantity, item.unit)} in the workshop`, tidy(wanted - item.quantity));
  }

  if (wanted === null) return unsure(`Stock is in ${item.unit}, this list is in ${need.unit}`);
  const elsewhere = shelf.heldElsewhere(item.id, need.projectId);
  const held = elsewhere + (claims.shelf.get(item.id) ?? 0);
  const free = tidy(Math.max(0, item.quantity - held));
  const more = tidy(wanted - used);
  if (free < more) {
    const short = (because: string): Offered => ({ ...no(because, tidy(more - free)), claim: free });
    if (item.quantity <= 0) {
      const wentInto = shelf.usedBefore(item.id, need.projectId) ?? undefined;
      return { ...short(wentInto ? `None left, it went into ${wentInto}` : "None left"), wentInto };
    }
    if (held <= 0) return short(`Only ${say(free, item.unit)}`);
    return short(`${say(free, item.unit)} free, the rest is ${elsewhere > 0 ? "reserved" : "needed for another part"}`);
  }
  if (item.confidence === "unverified") return unsure(`${say(item.quantity, item.unit)} on record, not counted`);
  return yes(`${say(free, item.unit)} ${held > 0 ? "free" : "in stock"}${place}`, more);
}
