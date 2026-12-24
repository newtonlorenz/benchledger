/** Old parts lists: the current one becomes needs, earlier ones become a snapshot and, where there was more to say, a note. */
import type { Offer, Version } from "../contract/index.js";
import { convert, tidy } from "../rules/units.js";
import type { Codes, Ready } from "./carry.js";
import { group, moment, number, text, texts } from "./fields.js";
import type { Fields } from "./fields.js";
import { describeOffer } from "./items.js";
import { currencyCode, newUnit, webLink } from "./read.js";
import type { OldItem, OldLine, OldOffer, OldRecord, OldReservation, OldWorkshop } from "./read.js";
import { amount, bullets, capital, clip, lines, paragraphs, plain, price, sentence } from "./wording.js";

const MOST_OFFERS = 30;
const LABELS: Record<string, string> = { identity: "", current_or_load: "Current or load", power_rating: "Power rating" };

export class PartsLists {
  readonly #old: OldWorkshop;
  readonly #codes: Codes;
  readonly #items: ReadonlyMap<string, OldItem>;
  readonly #quotes = new Map<string, { offer: OldOffer; tax: string | null; chosen: boolean }[]>();
  /** Set-asides that could not be carried over as a number. */
  readonly unclear: string[] = [];

  constructor(old: OldWorkshop, codes: Codes, now: string) {
    this.#old = old;
    this.#codes = codes;
    this.#items = new Map(old.items.map((item) => [item.id, item]));
    const choices = new Set(old.records.filter((record) => record.kind === "offer_choice").map((record) => text(record.content, "offerId")));
    for (const record of old.records) {
      const lineId = text(record.content, "bomLineId");
      if (record.kind !== "requirement_offer" || !lineId) continue;
      this.#quotes.set(lineId, [...(this.#quotes.get(lineId) ?? []), { offer: quoteFrom(record, now), tax: text(record.content, "taxIncluded"), chosen: choices.has(record.id) }]);
    }
  }

  of(revisionId: string): OldLine[] {
    return this.#old.lines.filter((line) => line.revisionId === revisionId && !line.retired);
  }

  snapshot(revisionId: string): NonNullable<Version["partsSnapshot"]> {
    return this.of(revisionId).map((line) => ({ name: clip(line.name, 200), quantity: line.quantity, unit: line.unit, itemId: this.#codes.find("item", line.itemId) }));
  }

  need(line: OldLine, projectId: string, position: number, at: string): Ready<"needs"> {
    const held = this.#old.reservations.filter((reservation) => reservation.lineId === line.id);
    // Setting one item aside is as clear a choice as naming it.
    const heldItems = new Set(held.map((reservation) => reservation.itemId));
    const chosen = line.itemId ?? (heldItems.size === 1 ? [...heldItems][0]! : null);
    const { setAside, remarks } = this.#holds(line, chosen, held);
    const { offers, remarks: quoteRemarks } = this.#offers(line, chosen);
    return {
      id: this.#codes.find("line", line.id)!, projectId, name: clip(line.name, 200), quantity: line.quantity, unit: line.unit, spec: specOf(line.constraints),
      itemId: this.#codes.find("item", chosen),
      alternativeIds: [...new Set(line.alternatives.flatMap(({ itemId }) => (itemId === chosen ? [] : this.#codes.find("item", itemId) ?? [])))].slice(0, 20),
      optional: line.optional, reusable: line.reusable, make: false, setAside, undecided: undecidedIn(line.constraints), decided: null, offers,
      note: paragraphs(line.notes, this.#alternatives(line), lines(...remarks), quoteRemarks), position,
      createdAt: line.createdAt ?? at, updatedAt: line.updatedAt ?? line.createdAt ?? at
    };
  }

  /** One line of an earlier parts list, with everything a snapshot has no room for. */
  describe(line: OldLine): string {
    const item = this.#name(line.itemId);
    const details = lines(
      item && `Used: ${item}`, specOf(line.constraints), undecidedIn(line.constraints), line.notes, this.#alternatives(line),
      bullets((this.#quotes.get(line.id) ?? []).map(describeQuote))
    );
    const about = [line.optional && "optional", line.reusable && "not used up"].filter(Boolean).join(", ");
    return `**${line.name}**, ${amount(line.quantity, line.unit)}${about ? ` (${about})` : ""}${details ? `\n${details}` : ""}`;
  }

  hasMore(line: OldLine): boolean {
    return line.notes !== null || line.optional || line.reusable || line.alternatives.length > 0 || Object.keys(line.constraints).length > 0 || this.#quotes.has(line.id);
  }

  #name(itemId: string | null): string | null {
    const item = itemId ? this.#items.get(itemId) : undefined;
    return item ? `${item.name} (${this.#codes.find("item", item.id)})` : null;
  }

  #alternatives(line: OldLine): string | null {
    const said = line.alternatives.flatMap(({ itemId, fit, reason, each }) => {
      const name = this.#name(itemId);
      if (!name) return [];
      const verdict = fit === "confirmed" ? "confirmed to fit" : fit === "conditional" ? "might fit, check first" : "not checked yet";
      const pack = each === null ? null : `one ${this.#items.get(itemId)!.unit} gives ${amount(each, line.unit)}`;
      return [[`${name}: ${verdict}`, reason, pack].filter(Boolean).join(", ")];
    });
    return said.length ? `Could also use:\n${bullets(said)!}` : null;
  }

  #holds(line: OldLine, chosen: string | null, held: readonly OldReservation[]): { setAside: number; remarks: string[] } {
    let setAside = 0;
    const remarks: string[] = [];
    for (const { itemId, quantity } of held) {
      const unit = this.#items.get(itemId)?.unit ?? line.unit;
      const each = line.alternatives.find((entry) => entry.itemId === itemId)?.each ?? null;
      const exact = convert(quantity, unit, line.unit);
      const usable = exact ?? (each === null ? null : Math.min(line.quantity, quantity * each));
      if (itemId === chosen && usable !== null) setAside = tidy(setAside + usable);
      if (itemId === chosen && exact !== null) continue;
      const what = `${amount(quantity, unit)} of ${this.#name(itemId) ?? "something no longer on record"}`;
      remarks.push(sentence(`${capital(what)} was set aside for this`));
      this.unclear.push(`${what} for ${line.name}`);
    }
    return { setAside, remarks };
  }

  #offers(line: OldLine, chosen: string | null): { offers: Offer[]; remarks: string | null } {
    const quotes = this.#quotes.get(line.id) ?? [];
    // A price seen for the linked item is a price for this line too, if the packs can be compared.
    const seen = (chosen ? this.#items.get(chosen)?.offers ?? [] : []).filter((offer) => convert(offer.packSize, offer.packUnit, line.unit) !== null);
    const all = [...quotes, ...seen.map((offer) => ({ offer, tax: null, chosen: false }))];
    const offers = all.slice(0, MOST_OFFERS).map(({ offer, chosen: picked }, index): Offer => ({
      id: String(index + 1), supplier: clip(offer.supplier, 200), url: offer.url, price: offer.priceMinor === null ? null : price(offer.priceMinor), currency: offer.currency,
      packSize: convert(offer.packSize, offer.packUnit, line.unit) || 1, shipping: offer.shippingMinor === null ? null : price(offer.shippingMinor), seenAt: offer.seenAt, chosen: picked
    }));
    // Prices have a place of their own. What was quoted, and on what terms, does not.
    const terms = quotes.flatMap(({ offer, tax }) => {
      const perPack = convert(offer.packSize, offer.packUnit, line.unit) === null && `sold as ${amount(offer.packSize, offer.packUnit)}`;
      const said = [offer.title, perPack, taxed(tax), offer.note].filter(Boolean).join(", ");
      return said ? [`${offer.supplier}: ${said}`] : [];
    });
    return { offers, remarks: terms.length ? `Quoted:\n${bullets(terms)!}` : null };
  }
}

function quoteFrom({ id, content, createdAt }: OldRecord, now: string): OldOffer {
  return {
    id, title: text(content, "title"), supplier: text(content, "supplier") ?? "Supplier not recorded", url: webLink(text(content, "url")), priceMinor: number(content, "priceMinor"),
    currency: currencyCode(content), packSize: number(content, "packageQuantity") ?? 1, packUnit: newUnit(text(content, "packageUnit")),
    shippingMinor: number(content, "shippingMinor"), seenAt: moment(content, "observedAt") ?? createdAt ?? now, note: text(content, "notes")
  };
}

function describeQuote({ offer, tax, chosen }: { offer: OldOffer; tax: string | null; chosen: boolean }): string {
  return [describeOffer(offer), taxed(tax), chosen && "chosen"].filter(Boolean).join(", ");
}

function taxed(answer: string | null): string | null {
  return answer === "yes" ? "tax included" : answer === "no" ? "tax not included" : null;
}

/** What the part has to be, one property per line. */
function specOf(constraints: Fields): string | null {
  const decisions = group(group(constraints, "specification"), "decisions");
  const say = (label: string, value: string | null): string | null => value && (label ? `${label}: ${value}` : value);
  const kind = text(constraints, "kind") ?? text(constraints, "category");
  return lines(
    ...Object.keys(decisions).map((key) => say(LABELS[key] ?? capital(plain(key)), text(decisions, key))),
    say("Kind", kind && plain(kind)), say("Brand", text(constraints, "manufacturer")), say("Model", text(constraints, "model")), say("SKU", text(constraints, "sku")),
    say("Name includes", text(constraints, "nameIncludes") ?? text(constraints, "variantIncludes")),
    say("Tagged", [...texts(constraints, "tag"), ...texts(constraints, "tags")].join(", "))
  );
}

function undecidedIn(constraints: Fields): string | null {
  const missing = texts(group(constraints, "specification"), "missingDecisions").map(plain);
  return missing.length ? `Still to decide: ${missing.join(", ")}` : null;
}
