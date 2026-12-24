/** Old inventory items become stock items, machines and, for things that never arrived, open orders. */
import type { ItemKind, MachineInfo, Specs } from "../contract/index.js";
import { convert, tidy } from "../rules/units.js";
import type { Fields } from "./fields.js";
import { group, number, text } from "./fields.js";
import type { Codes, Ready } from "./carry.js";
import type { Shelf } from "./ledger.js";
import { noteRow } from "./making.js";
import type { OldItem, OldKind, OldLink, OldOffer, OldProduct } from "./read.js";
import { amount, bullets, capital, clip, day, lines, money, paragraphs, plain, price, sentence } from "./wording.js";

const KIND: Record<OldKind, ItemKind> = {
  printer: "machine", tool: "tool", filament: "material", adhesive: "consumable", consumable: "consumable", accessory: "part",
  electronic: "part", fastener: "part", wire: "part", other: "part"
};

const PRODUCT_FACTS = [
  ["Variant", "exactVariant", ""], ["SKU", "sku", ""], ["Colour code", "colourCode", ""], ["Diameter", "diameterMm", " mm"], ["Net weight", "nominalNetMassG", " g"],
  ["Length", "nominalLengthM", " m"], ["Density", "densityGcm3", " g/cm3"]
] as const;

export function convertItem(item: OldItem, shelf: Shelf, codes: Codes): Ready<"items"> {
  const known = item.product && item.product.link !== "suggested" ? item.product : null;
  const facts = known?.facts ?? {};
  const details = item.product?.details ?? {};
  const kind = KIND[item.kind];
  const condition = item.condition ?? text(details, "condition");
  const place = item.location ?? text(details, "location") ?? text(details, "currentPlacement");
  const main = item.links.find((link) => link.url) ?? null;
  const offer = item.offers.at(-1);
  const { tags, extra } = tidyTags(item);
  const cost = unitCost(item, main, offer);
  const name = clip(item.name, 200);

  return {
    id: codes.find("item", item.id)!,
    name, kind, category: item.category && clip(item.category, 80),
    quantity: shelf.quantity, unit: item.unit, level: null, confidence: shelf.confidence, countedAt: shelf.countedAt,
    location: place && clip(place, 200), lowAt: null, want: null,
    brand: item.brand ?? text(facts, "manufacturer"),
    model: item.model ?? text(facts, "exactModel") ?? text(facts, "productName"),
    specs: specsOf(item, facts, details, condition),
    tags,
    notes: notesFor(item, shelf, details, place, main, name === item.name ? null : `Full name: ${item.name}`, extra),
    url: main?.url ?? offer?.url ?? null, supplier: main?.supplier ?? item.purchase.vendor ?? offer?.supplier ?? null,
    unitCost: cost?.amount ?? null, currency: cost?.currency ?? null,
    photoIds: item.images.flatMap((image) => codes.find("image", image.id) ?? []),
    machine: kind === "machine" ? machineFrom(facts, condition) : null,
    archivedAt: item.retiredAt, createdAt: item.createdAt, updatedAt: item.updatedAt
  };
}

function machineFrom(facts: Fields, condition: string | null): MachineInfo {
  const size = group(facts, "buildVolumeMm");
  const [x, y, z] = [number(size, "x"), number(size, "y"), number(size, "z")];
  return { type: "3d_printer", volume: x && y && z ? { x, y, z } : null, loaded: [], problem: condition === "needs_repair" ? "Needs repair" : null };
}

function tidyTags(item: OldItem): { tags: string[]; extra: string | null } {
  const wanted = [...new Set([...item.tags, ...(item.parentCategory ? [item.parentCategory.toLowerCase()] : [])])];
  const tags = wanted.filter((tag) => tag.length <= 40).slice(0, 30);
  const rest = wanted.filter((tag) => !tags.includes(tag));
  return { tags, extra: rest.length ? `Also tagged: ${rest.join(", ")}` : null };
}

function specsOf(item: OldItem, facts: Fields, details: Fields, condition: string | null): Specs {
  const specs: Specs = {};
  const put = (key: string, value: string | number | null): void => {
    if (value !== null && specs[key] === undefined) specs[key] = typeof value === "string" ? clip(value, 500) : value;
  };
  const colour = text(facts, "colourCode");
  const isHex = colour !== null && /^#[0-9a-f]{6}$/iu.test(colour);
  put("sku", item.sku ?? text(facts, "sku"));
  if (text(facts, "sku") !== specs.sku) put("product_sku", text(facts, "sku"));
  put("variant", item.variant ?? text(facts, "exactVariant"));
  if (item.model) put("product", text(facts, "exactModel") ?? text(facts, "productName"));
  put("material", [text(facts, "materialFamily"), text(facts, "materialSubtype")].filter(Boolean).join(" ") || null);
  put("color", text(facts, "colourName"));
  put(isHex ? "color_hex" : "color_code", colour);
  for (const [side, key] of [["width", "width_mm"], ["depth", "length_mm"], ["height", "height_mm"], ["diameter", "diameter_mm"]] as const) {
    put(key, inMillimetres(item.dimensions, side));
  }
  const nominal = number(facts, "diameterMm");
  if (nominal !== specs.diameter_mm) put(specs.diameter_mm === undefined ? "diameter_mm" : "nominal_diameter_mm", nominal);
  put("net_mass_g", number(facts, "nominalNetMassG"));
  put("length_m", number(facts, "nominalLengthM"));
  put("density_g_cm3", number(facts, "densityGcm3"));
  put("empty_spool_g", number(details, "tareMassG"));
  const lots = [text(details, "lot"), text(details, "batch"), text(details, "lotCode")].filter((lot) => lot !== null);
  put("lot", [...new Set(lots)].join(", ") || null);
  const opened = text(details, "openedState");
  put("spool", opened === "unknown" ? null : opened);
  put("condition", condition === "unknown" || condition === null ? null : plain(condition));
  put("label", text(details, "assetLabel"));
  return specs;
}

function inMillimetres(dimensions: Fields, side: string): number | null {
  const value = number(dimensions, side);
  return value === null ? null : convert(value, text(dimensions, "unit") ?? "mm", "mm");
}

function notesFor(item: OldItem, shelf: Shelf, details: Fields, place: string | null, main: OldLink | null, ...extras: (string | null)[]): string | null {
  const { purchase, evidence, dimensions } = item;
  const bought = [
    purchase.vendor && `from ${purchase.vendor}`, purchase.orders.length > 0 && `order ${purchase.orders.join(", ")}`,
    purchase.ordered && `ordered ${dayOrText(purchase.ordered)}`, purchase.unitPrice !== null && `${money(purchase.unitPrice * 100, purchase.currency)} each`
  ].filter((part) => typeof part === "string");
  const otherLinks = item.links.filter((link) => link !== main || link.label !== null || link.priceMinor !== null).map(describeLink);
  const suggestion = item.product?.link === "suggested" ? describeProduct(item.product.facts) : null;
  const uncertainty = number(dimensions, "uncertainty");
  const measured = text(dimensions, "kind");
  const size = measured && measured !== "nominal" ? `Dimensions ${measured}${uncertainty === null ? "" : ` to within ${uncertainty} ${text(dimensions, "unit") ?? "mm"}`}` : null;
  const placement = text(details, "currentPlacement");
  const opened = text(details, "openedAt");
  const commissioned = text(details, "commissionedAt");

  return paragraphs(
    ...extras.slice(0, 1),
    item.description ?? item.notes,
    item.description && item.notes !== item.description ? item.notes : null,
    lines(
      bought.length > 0 && sentence(`Bought ${bought.join(", ")}`),
      ...purchase.other.map(sentence),
      (evidence.source || evidence.note) && sentence(`Stock record: ${[evidence.source, evidence.note].filter(Boolean).join(", ")}${evidence.observedAt ? ` (${day(evidence.observedAt)})` : ""}`),
      lines(size && sentence(size), text(dimensions, "source") && sentence(`Size: ${text(dimensions, "source")!}`)),
      placement && placement !== place && sentence(`Kept at ${placement}`),
      opened && sentence(`Opened ${dayOrText(opened)}`),
      commissioned && sentence(`In use since ${dayOrText(commissioned)}`),
      text(details, "dryingHistory") && sentence(`Drying: ${text(details, "dryingHistory")!}`),
      suggestion && sentence(`Possibly ${suggestion}, but nobody confirmed it`),
      item.reusePolicy === "machine_specific" && "Only fits one machine.",
      item.reusePolicy === "inspect_first" && shelf.confidence === "counted" && "Look it over before using it again.",
      item.state === "allocated" && "The old record said all of it was already spoken for.",
      shelf.heldLoose > 0 && `${capital(amount(shelf.heldLoose, item.unit))} was marked as in use, outside any project.`,
      item.state === "ordered_unverified" && item.claimed === 0 && "Marked as ordered, with no amount recorded.",
      shelf.onOrder > 0 && item.retiredAt !== null && `${capital(amount(shelf.onOrder, item.unit))} had been ordered when it was deleted.`
    ),
    ...shelf.doubts,
    otherLinks.length > 0 && `Where to buy:\n${bullets(otherLinks)!}`,
    item.offers.length > 0 && `Prices seen:\n${bullets(item.offers.map(describeOffer))!}`,
    ...extras.slice(1)
  );
}

function dayOrText(value: string): string {
  return /^\d{4}-\d{2}-\d{2}/u.test(value) && !Number.isNaN(Date.parse(value)) ? day(value) : value;
}

function describeLink(link: OldLink): string {
  const cost = link.priceMinor === null ? null : `${money(link.priceMinor, link.currency)}${link.packSize ? ` for ${link.packSize}` : ""}${link.seenAt ? ` on ${day(link.seenAt)}` : ""}`;
  return [link.supplier, link.label, cost, link.url].filter(Boolean).join(", ");
}

export function describeOffer(offer: OldOffer): string {
  const cost = offer.priceMinor === null ? null : `${money(offer.priceMinor, offer.currency)} for ${amount(offer.packSize, offer.packUnit)}`;
  const shipping = offer.shippingMinor === null ? null : `shipping ${money(offer.shippingMinor, offer.currency)}`;
  return [offer.supplier, offer.title, cost, shipping, `seen ${day(offer.seenAt)}`, offer.note, offer.url].filter(Boolean).join(", ");
}

function describeProduct(facts: Fields): string | null {
  const words = ["manufacturer", "productName", "exactModel", "exactVariant", "materialFamily", "materialSubtype", "colourName"].map((key) => text(facts, key)).filter(Boolean);
  return words.length ? words.join(" ") : null;
}

/** Products saved for later, which the new app has no separate list for. */
export function convertSavedProduct({ id, facts, at }: OldProduct, codes: Codes): Ready<"notes"> {
  const size = group(facts, "buildVolumeMm");
  const said = PRODUCT_FACTS.flatMap(([label, key, unit]) => {
    const value = text(facts, key) ?? number(facts, key);
    return value === null ? [] : [`${label}: ${value}${unit}`];
  });
  const note = noteRow(codes, { projectId: null, versionId: null }, at, `Product: ${describeProduct(facts) ?? "no name"}`, lines(
    "Saved in the old catalogue, without anything in stock.", ...said, number(size, "x") !== null && `Build volume: ${["x", "y", "z"].map((side) => number(size, side)).join(" x ")} mm`
  ));
  codes.alias(id, note.id);
  return note;
}

/** What one stock unit cost, only when the old record makes that certain. */
function unitCost(item: OldItem, main: OldLink | null, offer: OldOffer | undefined): { amount: number; currency: string | null } | null {
  const { purchase } = item;
  if (purchase.unitPrice !== null) return { amount: purchase.unitPrice, currency: purchase.currency };
  // A price without a pack size means one thing for a screwdriver and nothing certain for a kilo of filament.
  if (main?.priceMinor != null && (main.packSize || item.unit === "pcs")) return { amount: tidy(price(main.priceMinor) / (main.packSize ?? 1)), currency: main.currency };
  const inUnits = offer ? convert(offer.packSize, offer.packUnit, item.unit) : null;
  if (offer?.priceMinor != null && inUnits) return { amount: tidy(price(offer.priceMinor) / inUnits), currency: offer.currency };
  return null;
}

/** Things that were ordered and never marked as arrived, one order per supplier and order number. */
export function convertOrders(ordered: readonly { item: OldItem; quantity: number }[], needOf: (itemId: string) => string | null, codes: Codes): Ready<"orders">[] {
  const batches = new Map<string, { item: OldItem; quantity: number }[]>();
  for (const entry of ordered) {
    const key = JSON.stringify([supplierOf(entry.item), entry.item.purchase.orders, entry.item.purchase.ordered]);
    batches.set(key, [...(batches.get(key) ?? []), entry]);
  }
  return [...batches.values()].map((batch) => {
    const first = batch[0]!.item;
    const { purchase } = first;
    const orderedAt = purchase.ordered && !Number.isNaN(Date.parse(purchase.ordered)) ? purchase.ordered : first.evidence.observedAt;
    const currencies = new Set(batch.map(({ item }) => item.purchase.currency).filter((currency) => currency !== null));
    return {
      id: codes.next("orders"),
      supplier: supplierOf(first), number: purchase.orders.length ? clip(purchase.orders.join(", "), 120) : null, status: "ordered",
      orderedAt, expectedAt: null, arrivedAt: null, url: null, trackingUrl: null, total: null, shipping: null,
      currency: currencies.size === 1 ? [...currencies][0]! : null,
      lines: batch.map(({ item, quantity }, index) => ({
        id: String(index + 1), name: clip(item.name, 200), itemId: codes.find("item", item.id), needId: needOf(item.id), quantity, unit: item.unit, received: 0,
        price: item.purchase.unitPrice === null ? null : tidy(item.purchase.unitPrice * quantity)
      })),
      note: "The old BenchLedger never saw this arrive. If it has, mark it as arrived.",
      createdAt: batch.map(({ item }) => item.createdAt).sort()[0]!, updatedAt: batch.map(({ item }) => item.updatedAt).sort().at(-1)!
    };
  });
}

function supplierOf(item: OldItem): string {
  return clip(item.purchase.vendor ?? item.links.find((link) => link.supplier)?.supplier ?? "Supplier not recorded", 200);
}
