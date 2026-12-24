/** Turns what the workshop is short of into what a person would buy: one line for one thing, however many reasons it has. */
import type { ItemBrief, Offer, Order, OrderLine, Shopping, ToBuy } from "@benchledger/core/contract";
import { sameThing } from "@benchledger/core/match";
import type { GivenLine } from "../../flows/order-draft.js";
import { SOME_SHOP, SURE, inUnit, isMeasured, likeness, nameKey, unitsAgree } from "../../flows/order-match.js";
import { pricedPer } from "../../flows/stock-units.js";
import { say } from "../../kit/index.js";

export interface ProjectReason {
  needId: string;
  projectId: string;
  projectName: string;
  quantity: number;
  offers: readonly Offer[];
}
export interface Coming {
  order: Order;
  line: OrderLine;
}
export interface Purchase {
  key: string;
  name: string;
  /** Null while nobody knows how many to buy. */
  quantity: number | null;
  unit: string;
  item: ItemBrief | null;
  specs: string[];
  /** What was chosen for it: "SCD41, about 38 EUR". In the shop it says which one to take. */
  decided: string[];
  projects: ProjectReason[];
  /** Somebody put it on the list by hand, or said how many. */
  wanted: boolean;
  /** It stays under "Running low" when somebody says how many, so the row does not run away from the finger. */
  low: boolean;
  /** Under way for the shelf already. A wish in stock counts these too, the list does not. */
  incoming: number;
  offer: Priced | null;
  /** What one of it costs, as it is written down in stock. */
  each: { price: number; currency: string | null } | null;
  supplier: string | null;
  url: string | null;
  /** An open order that seems to bring this already, without anybody having said so. */
  coming: Coming | null;
  /** Something in stock that may be this very thing under another name. */
  maybe: ItemBrief | null;
}
export interface Priced {
  offer: Offer;
  packs: number;
  /** For all of it. Null when only the shop is known, or not how many. */
  price: number | null;
}

export const tidy = (amount: number): number => Math.round(amount * 1e6) / 1e6;

export function purchasesOf({ toBuy, open }: Pick<Shopping, "toBuy" | "open">): Purchase[] {
  const groups = new Map<string, ToBuy[]>();
  for (const line of toBuy) {
    // Without a stock item only the same words in name, spec and decision make it the same thing.
    const key = `${line.item?.id ?? `${nameKey(line.name)}/${nameKey([line.spec, line.decided].filter(Boolean).join(" "))}`}/${line.unit}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  return [...groups].map(([key, lines]) => {
    const [first] = lines as [ToBuy];
    const projects = lines.flatMap((line) => (line.projectId ? [{ needId: line.id, projectId: line.projectId, projectName: line.projectName ?? "a project", quantity: line.quantity ?? 0, offers: line.offers }] : []));
    const own = Math.max(0, ...lines.filter((line) => !line.projectId).map((line) => line.quantity ?? line.suggested ?? 0));
    // What arrives for a project also counts towards the wish, so the two are not added up.
    const quantity = Math.max(own, tidy(projects.reduce((sum, reason) => sum + reason.quantity, 0))) || null;
    const offer = bestOffer(lines.flatMap((line) => line.offers), quantity);
    const name = first.item?.name ?? first.name;
    return {
      key, name, quantity, unit: first.unit, item: first.item, projects, offer, each: first.unitCost === null ? null : { price: first.unitCost, currency: first.currency },
      specs: [...new Set(lines.flatMap((line) => line.spec ?? []))], decided: [...new Set(lines.flatMap((line) => (line.decided && !sameThing(line.decided, name) ? [line.decided] : [])))],
      wanted: lines.some((line) => line.reason === "wanted"), low: first.item?.status === "low" || first.item?.status === "out", incoming: first.item ? incomingFor(first.item, open) : 0,
      supplier: offer?.offer.supplier ?? lines.find((line) => line.supplier && line.supplier !== SOME_SHOP)?.supplier ?? null, url: offer ? offer.offer.url : (lines.find((line) => line.url)?.url ?? null),
      coming: comingFor(first, open), maybe: lines.find((line) => line.maybe)?.maybe ?? null
    };
  });
}

/** What all of it costs: from the shop chosen for it, or else what one costs as written down in stock. Null when nobody knows, or not how many. */
export function priceOf({ offer, each, quantity }: Pick<Purchase, "offer" | "each" | "quantity">): { value: number; currency: string | null } | null {
  if (offer && offer.price !== null) return { value: offer.price, currency: offer.offer.currency };
  return each && quantity !== null ? { value: tidy(each.price * quantity), currency: each.currency } : null;
}
/** "€0.06 each", "€19.90 per kg", for as long as nobody knows how many. */
export function sayEach({ each, unit }: Pick<Purchase, "each" | "unit">): string | null {
  const [per, amount] = pricedPer(unit);
  return each && `${say.money(each.price * amount, each.currency)} ${unit === "pcs" ? "each" : `per ${per}`}`;
}

/** The same thing in another amount, from the same shop: a row does not jump to another shop while somebody types. */
export function inAmount(purchase: Purchase, quantity: number | null): Purchase {
  return quantity === purchase.quantity ? purchase : { ...purchase, quantity, offer: purchase.offer && pricedFor(purchase.offer.offer, quantity) };
}

function pricedFor(offer: Offer, quantity: number | null): Priced {
  const packs = Math.max(1, Math.ceil(tidy((quantity ?? 1) / offer.packSize)));
  return { offer, packs, price: offer.price === null || quantity === null ? null : tidy(packs * offer.price) };
}

/** The chosen offer, or else the cheapest for this many. Prices in other currencies are not compared. */
export function bestOffer(offers: readonly Offer[], quantity: number | null): Priced | null {
  const priced = offers.map((offer) => pricedFor(offer, quantity ?? 1));
  const newest = priced.filter(({ price }) => price !== null).sort((a, b) => b.offer.seenAt.localeCompare(a.offer.seenAt))[0];
  const cost = ({ offer, price }: Priced): number => (price === null || offer.currency !== newest?.offer.currency ? Infinity : price + (offer.shipping ?? 0));
  const best = priced.find(({ offer }) => offer.chosen) ?? [...priced].sort((a, b) => cost(a) - cost(b))[0];
  return best ? pricedFor(best.offer, quantity) : null;
}

/** How many are on their way to the shelf, in what the shelf counts in. */
export function incomingFor(item: Pick<ItemBrief, "id" | "unit">, open: readonly Order[]): number {
  const lines = open.flatMap((order) => order.lines).filter((line) => line.itemId === item.id);
  return tidy(lines.reduce((sum, line) => sum + (inUnit(Math.max(0, line.quantity - line.received), line.unit, item.unit) ?? 0), 0));
}

/** A line that belongs to nobody yet, on an order that is still under way, and has this name. */
function comingFor(line: ToBuy, open: readonly Order[]): Coming | null {
  for (const order of open) {
    const match = order.lines.find((other) => !other.needId && other.itemId !== (line.item?.id ?? "") && (!other.itemId || line.projectId) && other.received < other.quantity && unitsAgree(other.unit, line.unit) && likeness(other.name, line.name) >= SURE);
    if (match) return { order, line: match };
  }
  return null;
}

export interface Group {
  key: string;
  title: string;
  /** Where the title leads. */
  href: string | null;
  kind: "shared" | "project" | "wanted" | "low" | "shop";
  purchases: Purchase[];
}

/** Projects first, because they are stuck; then wishes; then what runs low. */
export function byProject(purchases: readonly Purchase[]): Group[] {
  const groups = new Map<string, Group>();
  const put = (key: string, kind: Group["kind"], title: string, href: string | null, purchase: Purchase): void => {
    if (!groups.has(key)) groups.set(key, { key, kind, title, href, purchases: [] });
    groups.get(key)!.purchases.push(purchase);
  };
  for (const purchase of purchases) {
    const names = new Set(purchase.projects.map((reason) => reason.projectId));
    const [reason] = purchase.projects;
    if (names.size > 1) put("shared", "shared", "For more than one project", null, purchase);
    else if (reason) put(reason.projectId, "project", reason.projectName, `/go/${reason.projectId}`, purchase);
    else if (purchase.low) put("low", "low", "Running low", null, purchase);
    else put("wanted", "wanted", "Added by hand", null, purchase);
  }
  const RANK = { shared: 0, project: 1, wanted: 2, low: 3, shop: 4 };
  return [...groups.values()].sort((a, b) => RANK[a.kind] - RANK[b.kind]);
}

/** The shop with the most on the list first, and last what nobody has found a shop for. */
export function byShop(purchases: readonly Purchase[]): Group[] {
  const groups = new Map<string, Group>();
  for (const purchase of purchases) {
    const key = purchase.supplier ? nameKey(purchase.supplier) : "";
    if (!groups.has(key)) groups.set(key, { key: key || "none", kind: "shop", title: purchase.supplier ?? "No shop yet", href: null, purchases: [] });
    groups.get(key)!.purchases.push(purchase);
  }
  return [...groups.values()].sort((a, b) => Number(a.key === "none") - Number(b.key === "none") || b.purchases.length - a.purchases.length || a.title.localeCompare(b.title));
}

export interface Cost {
  /** One sum for each currency, never added together. */
  sums: { currency: string | null; value: number }[];
  unpriced: number;
}
export function costOf(purchases: readonly Purchase[]): Cost {
  const sums = new Map<string | null, number>();
  let unpriced = 0;
  for (const price of purchases.map(priceOf)) {
    if (price) sums.set(price.currency, (sums.get(price.currency) ?? 0) + price.value);
    else unpriced += 1;
  }
  return { sums: [...sums].map(([currency, value]) => ({ currency, value })), unpriced };
}
/** "€32.20", or "€32.20 and $8.00". */
export const sayCost = ({ sums }: Cost): string | null => (sums.length ? list(sums.map(({ currency, value }) => say.money(value, currency))) : null);

/** "€50.10 in all", or "€50.58 for 4 of 9 things" while some have no price. Never "so far", which reads like money already spent. */
function sayTotal(purchases: readonly Purchase[]): { said: string; unpriced: number } | null {
  const cost = costOf(purchases);
  const sum = sayCost(cost);
  if (!sum) return null;
  const all = purchases.length;
  return { said: cost.unpriced === 0 ? `${sum} in all` : `${sum} for ${all - cost.unpriced} of ${say.plural(all, "thing")}`, unpriced: cost.unpriced };
}

/** The same for one group, where there is only room for the numbers: "€17.90 for 1 of 7". */
export function sayGroupCost(purchases: readonly Purchase[]): string | null {
  const cost = costOf(purchases);
  const sum = sayCost(cost);
  return sum && (cost.unpriced === 0 ? sum : `${sum} for ${purchases.length - cost.unpriced} of ${purchases.length}`);
}

export const list = (parts: readonly string[]): string => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** What matters about the list, in a sentence or two. */
export function headline(purchases: readonly Purchase[]): string {
  const stuck = purchases.filter((purchase) => purchase.projects.length > 0);
  const projects = [...new Set(stuck.flatMap((purchase) => purchase.projects.map((reason) => reason.projectName)))];
  const total = sayTotal(purchases);
  const first = stuck.length === 0
    ? `${say.plural(purchases.length, "thing")} to buy. No project is waiting for ${purchases.length === 1 ? "it" : "them"}.`
    : `${projects.length < 3 ? list(projects) : `${projects.length} projects`} ${projects.length === 1 ? "is" : "are"} waiting for ${say.plural(stuck.length, "thing")}.`;
  if (!total) return first;
  return `${first} ${total.said}${total.unpriced ? `, ${total.unpriced} ${total.unpriced === 1 ? "has" : "have"} no price yet` : ""}.`;
}

/** "Low, 180 ml left". The reason to buy it, and never a number nobody meant. What was never here has nothing left. */
export function sayLeft(item: ItemBrief | null): string | null {
  if (!item || item.status === "wanted") return null;
  if (item.quantity === 0 || item.level === "out") return "None left";
  const left = item.quantity === null ? null : `${item.confidence === "estimated" ? "about " : ""}${say.amount(item.quantity, item.unit)} left`;
  const said = [item.status === "low" ? "low" : null, left].filter(Boolean).join(", ");
  return said ? said.charAt(0).toUpperCase() + said.slice(1) : null;
}

/** What to ask when nobody said an amount. */
export const howMany = (unit: string): string => (isMeasured(unit) ? "How much?" : "How many?");

/** Who it is for, where the group above does not say so already. */
export function sayFor({ projects, unit, wanted, low }: Purchase, within: Group["kind"]): string | null {
  const shares = new Map<string, number>();
  for (const reason of projects) shares.set(reason.projectName, (shares.get(reason.projectName) ?? 0) + reason.quantity);
  if (shares.size > 1) return list([...shares].map(([project, amount]) => `${say.amount(amount, unit)} for ${project}`));
  if (within !== "shop") return null;
  return projects[0] ? `For ${projects[0].projectName}` : wanted && !low ? "Added by hand" : null;
}

/** The list for a message, a note or a piece of paper: the same groups, amounts and prices as on screen. */
export function asText(groups: readonly Group[]): string {
  const total = sayTotal(groups.flatMap((group) => group.purchases));
  const end = total && (total.unpriced ? `${total.said}. ${total.unpriced === 1 ? "The other has" : "The others have"} no price yet.` : total.said);
  const line = (purchase: Purchase, within: Group["kind"]): string => {
    const { name, quantity, unit, specs, decided, item, supplier, url } = purchase;
    const cost = priceOf(purchase);
    const price = cost && say.money(cost.value, cost.currency);
    return `- ${[quantity === null ? name : `${name}: ${say.amount(quantity, unit)}`, ...specs, ...decided, sayFor(purchase, within), sayLeft(item), within === "shop" ? null : supplier, price, url].filter(Boolean).join(", ")}`;
  };
  return [...groups.map((group) => [group.title, ...group.purchases.map((purchase) => line(purchase, group.kind))].join("\n")), end].filter(Boolean).join("\n\n");
}

/** How much really comes: whole packs, where the shop sells it so. */
export const boughtIn = ({ offer, quantity }: Pick<Purchase, "offer" | "quantity">): number | null => (offer && quantity !== null ? tidy(offer.packs * offer.offer.packSize) : quantity);

/**
 * Order lines for one purchase. Each project gets its share, and what is bought beyond that is
 * free stock on the last line. Each has its part of the price, and together they cost what the list says.
 */
export function linesFor(purchase: Purchase): GivenLine[] {
  const { name, unit, item, projects } = purchase;
  const all = boughtIn(purchase);
  const cost = priceOf(purchase);
  let [given, paid] = [0, 0];
  // Rounded as a running sum, so that whole cents are shared out and the last line never has to give any back.
  const line = (quantity: number): GivenLine => {
    given = tidy(given + quantity);
    const upTo = !cost || !all || given >= all ? (cost?.value ?? 0) : Math.min(cost.value, Math.round((100 * cost.value * given) / all) / 100);
    const price = tidy(upTo - paid);
    paid = upTo;
    return { name, unit, quantity, ...(item ? { itemId: item.id } : {}), ...(cost ? { price, currency: cost.currency } : {}) };
  };
  if (projects.length === 0) return [line(all ?? 0)];
  return shares({ ...purchase, quantity: all }).filter((share) => share.quantity > 0).map(({ needId, quantity }) => ({ ...line(quantity), needId }));
}

/** Who gets how many, first come, first served. */
export function shares({ projects, quantity }: Purchase): ProjectReason[] {
  let left = quantity ?? 0;
  return projects.map((reason, at) => {
    const share = at === projects.length - 1 ? left : Math.min(left, reason.quantity);
    left = tidy(left - share);
    return { ...reason, quantity: share };
  });
}

/** The shop they all come from, if there is one. */
export function commonShop(purchases: readonly Purchase[]): string | undefined {
  const shops = new Set(purchases.map((purchase) => purchase.supplier));
  return shops.size === 1 ? ([...shops][0] ?? undefined) : undefined;
}
