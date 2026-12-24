/** Works out what an ordered thing is for: a part some project waits for, or something already in stock. */
import type { ItemBrief, OrderLineView, ProjectSummary, ToBuy } from "@benchledger/core/contract";
import { convert } from "@benchledger/core/units";

export { convert as inUnit, isMeasured } from "@benchledger/core/units";
export { SOME_SHOP } from "@benchledger/core/words";

/** The words of a name, so that "M3 x 8" and "m3x8", or "0.4 mm" and "0.4mm", are the same. */
export function wordsOf(name: string): string[] {
  return name
    .normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[×✕]/gu, "x").replace(/(\d)\s*x\s*(?=\d)/gu, "$1x").replace(/(\d)\s+(mm|cm|m|g|kg|v|a|w|ma|ohm|ml|l)\b/gu, "$1$2").replace(/(\d),(?=\d)/gu, "$1.")
    .split(/[^\p{L}\p{N}.]+|\.(?!\d)/gu).filter(Boolean);
}
export const nameKey = (name: string): string => wordsOf(name).join(" ");

/** How alike two names are, from 0 to 1. Above `SURE` they are taken for the same thing. */
export function likeness(a: string, b: string): number {
  const [one, two] = [new Set(wordsOf(a)), new Set(wordsOf(b))];
  if (one.size === 0 || two.size === 0) return 0;
  const shared = [...one].filter((word) => two.has(word)).length;
  if (shared === one.size && shared === two.size) return 1;
  // One name spells out more than the other: "USB-C dimmer module" and "USB-C dimmer module 5 V".
  if (shared >= 2 && shared === Math.min(one.size, two.size)) return 0.5 + (0.5 * shared) / Math.max(one.size, two.size);
  return (0.7 * shared) / Math.max(one.size, two.size);
}
export const SURE = 0.8;

const sizesIn = (name: string): string[] => wordsOf(name).filter((word) => /^\d[\d.]*(?:kg|g|ml|l|m)$/u.test(word));
/** Oil in a 250 ml can is not oil in a 500 ml can. A name without a size may be any of them. */
export const sizeFits = (name: string, size: string): boolean => sizesIn(name).every((other) => other === nameKey(size));

export interface Purpose {
  needId: string | null;
  itemId: string | null;
  projectId: string | null;
  /** The name it goes by here. Empty for a project that has not asked for it. */
  name: string;
  /** What else tells it apart: "300 x 150 x 22 mm". */
  spec: string | null;
  projectName: string | null;
  location: string | null;
  /** How many are still wanted. Null when nobody asked for it. */
  quantity: number | null;
  unit: string;
  /** What the shelf counts in, when it is on a shelf. */
  stockUnit: string | null;
  /** On the shopping list, for a project or to have some again. */
  toBuy?: true;
}
/** What is chosen for a line. All empty is stock, as something new. */
export type Link = Pick<Purpose, "needId" | "itemId" | "projectId"> & {
  /** Somebody was asked, and said that it is none of the parts the project waits for. */
  extra?: true;
};

export const purposeKey = (link: Link): string => link.needId ?? link.itemId ?? link.projectId ?? "";

interface Known {
  toBuy: readonly ToBuy[];
  stock: readonly ItemBrief[];
  projects?: readonly Pick<ProjectSummary, "id" | "name">[];
  /** What the order says already. Nobody is short of those parts any more, so they are not on the shopping list. */
  lines?: readonly OrderLineView[];
}

/** Everything a line could be for, what somebody waits for first. */
export function purposes({ toBuy, stock, projects = [], lines = [] }: Known): Purpose[] {
  const waiting = toBuy.map((line): Purpose => ({
    needId: line.projectId ? line.id : null, itemId: line.item?.id ?? null, projectId: line.projectId, name: line.name, spec: line.spec, projectName: line.projectName, location: line.item?.location ?? null, quantity: line.quantity, unit: line.unit, stockUnit: line.item?.unit ?? null, toBuy: true
  }));
  const ordered = lines.filter((line) => line.needId && !toBuy.some((other) => other.id === line.needId)).map((line): Purpose => ({
    needId: line.needId, itemId: line.itemId, projectId: line.projectId, name: line.name, spec: null, projectName: line.projectName, location: null, quantity: line.quantity, unit: line.unit, stockUnit: null
  }));
  const asked = new Set(waiting.filter((purpose) => !purpose.needId).map((purpose) => purpose.itemId));
  const shelves = stock.filter((item) => item.kind !== "machine" && !asked.has(item.id));
  return [
    ...ordered, ...waiting,
    ...shelves.map((item): Purpose => ({ needId: null, itemId: item.id, projectId: null, name: item.name, spec: null, projectName: null, location: item.location, quantity: null, unit: item.unit, stockUnit: item.unit })),
    ...projects.map((project): Purpose => ({ needId: null, itemId: null, projectId: project.id, name: "", spec: null, projectName: project.name, location: null, quantity: null, unit: "", stockUnit: null }))
  ];
}

/** The most likely ones, best first. The order given breaks ties, so a waiting project wins over a shelf. */
export function matches(name: string, all: readonly Purpose[], limit = 4): { purpose: Purpose; score: number }[] {
  return all.map((purpose) => ({ purpose, score: likeness(name, purpose.name) })).filter(({ score }) => score >= 0.3).sort((a, b) => b.score - a.score).slice(0, limit);
}

export function sureMatch(name: string, all: readonly Purpose[]): Purpose | null {
  const [best] = matches(name, all, 1);
  if (!best || best.score < SURE) return null;
  const { needId, itemId } = best.purpose;
  // A project may wait for this very item under a name of its own.
  return (needId === null && itemId !== null && all.find((other) => other.needId !== null && other.itemId === itemId)) || best.purpose;
}

/** Alike enough to ask, and not enough to be sure. */
const ALIKE = 0.5;

/** "Walnut blank, 300 x 150 x 22 mm". A name that has its size in it says enough. */
export const sayPart = ({ name, spec }: Purpose): string => (spec && !/\d/u.test(name) ? `${name}, ${spec}` : name);

/** A board and a blank of walnut, both 300 x 150 x 22 mm: a shop has its own word for the same thing. */
function sameSize(a: string, b: string): boolean {
  const known = new Set(wordsOf(b));
  const shared = wordsOf(a).filter((word) => known.has(word));
  return shared.some((word) => /\dx\d/u.test(word)) && shared.some((word) => !/\d/u.test(word));
}

/**
 * What somebody still has to buy that this line may be. Something that stays on the shopping list is bought twice,
 * so it is asked, and never decided for anybody.
 */
export function mayBe(name: string, purpose: Purpose | null, chosen: "auto" | Link, all: readonly Purpose[], taken: ReadonlySet<string>): Purpose[] {
  const waiting = all.filter((other) => (other.needId !== null || other.toBuy) && !taken.has(purposeKey(other)));
  if (purpose) return purpose.projectId && !purpose.needId && (chosen === "auto" || !chosen.extra) ? waiting.filter((other) => other.projectId === purpose.projectId) : [];
  if (chosen !== "auto") return [];
  const [best] = waiting.map((other) => {
    const part = `${other.name} ${other.spec ?? ""}`;
    return { other, score: Math.max(likeness(name, other.name), likeness(name, part), sameSize(name, part) ? ALIKE : 0) };
  }).sort((a, b) => b.score - a.score);
  return best && best.score >= ALIKE ? [best.other] : [];
}

export const unitsAgree = (a: string, b: string): boolean => convert(1, a, b) !== null;
