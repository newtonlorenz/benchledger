/**
 * Understands a pasted order confirmation, cart or list, in the browser and without help.
 * Shops all write differently, so it only looks for evidence: a line is a thing somebody bought
 * when it has a price or an amount. Everything it finds can be edited, and nothing is saved here.
 */
import { datesIn } from "./order-dates.js";
import { WORD, linksIn, takeAmount, takeBare, takeMoney, together, withoutLinks } from "./order-read.js";
import type { Amount, Money } from "./order-read.js";
import { isMeasured } from "./order-match.js";
import { SIZE } from "./stock-sums.js";
import { readNumber } from "./stock-units.js";

export interface ParsedLine {
  name: string;
  quantity: number | null;
  unit: string | null;
  /** For the whole line. */
  price: number | null;
  /** "2 x Oil 375 ml" is 750 ml, or 2 of them that hold 375 ml each. What they are for tells which. */
  each?: { count: number | null; size: string } | undefined;
}
export interface ParsedOrder {
  supplier: string | null;
  number: string | null;
  orderedAt: string | null;
  expectedAt: string | null;
  shipping: number | null;
  total: number | null;
  currency: string | null;
  url: string | null;
  trackingUrl: string | null;
  lines: ParsedLine[];
  /** Whether the prices of the things make up what the order says it cost. Null when it does not say, or not for every thing. */
  addsUp: boolean | null;
  /** Lines with a price that could not be placed, so that nobody has to find out later. */
  unread: string[];
}

type Label = "shipping" | "total" | "other";
const LABELS: [Label, RegExp][] = [
  ["other", /\bsub-?\s?total|zwischensumme|v[aä]lisumma|delsumma|subtotaal|sous-total|^items?\b(?: total\b|[^a-z]*$)|^total (?:items|weight|quantity)\b|warenwert|artikelsumme|^tuotteet yhteens|^(?:merchandise|products?|goods)\s+total\b|^(?:handling|service)\s+fee\b|^total before tax\b/iu],
  ["other", /^(?:(?:incl\w*|inkl\w*|enth\w*|sis|plus|zzgl|davon|varav|estimated|sales|total)\.?\s+|[\d.,]+\s?%\s*|\()*(?:vat|tax|taxes|mwst|ust|alv|moms|btw|tva|iva)\b|^(?:discount|coupon|voucher|promotion|rabatt|gutschein|alennus|you saved?|savings|payment|paid|credit|visa|mastercard|paypal)\b/iu],
  ["shipping", /^(?:(?:free|standard|express|economy|tracked|uk)\s+)*(?:shipping|delivery|postage|p&p|versand|toimitus|frakt|verzend|frais de port|(?:frais de )?livraison|env[ií]o)/iu],
  ["total", /^(?:(?:grand|order|invoice|estimated)\s+)?total\b(?!\s+(?:sav|discount|weight))|^(?:gesamt|summe\b|summa\b|endbetrag|rechnungsbetrag|yhteens[aä]|loppusumma|att betala|totaal|totalt)/iu]
];
const NUMBER_WORDS = "(?:(?<!\\p{L})(?:order|invoice)|bestell?|auftrags|tilaus|commande|pedido|rechnungs?)\\p{L}*[\\s-]*(?:(?:confirmation|reference|number|nummer|numero|num[eé]ro|no\\.?|nr\\.?|id)\\s*)*[:#]?\\s*#?\\s*";
const NUMBER = new RegExp(`${NUMBER_WORDS}(?=[\\w/-]*\\d)([a-z0-9][\\w/-]{2,30})`, "iu");
const NUMBER_BELOW = new RegExp(`^${NUMBER_WORDS}$`, "iu");
const EXPECTED = /(?<!\p{L})(?:deliver(?:y|ed by)|arriv(?:es|ing|al)|expected|lieferung|liefertermin|zustellung|voraussichtlich|toimitus(?:aika|p[aä]iv[aä])?|leverans|levering|bezorg\w*|livraison|entrega)(?!\p{L})/iu;
const ORDERED = /(?<!\p{L})(?:order(?:ed|dat(?:um|o))?|placed|purchase[d]?|bestell(?:t|datum|ung)|tilattu|tilausp[aä]iv[aä]|best[aä]lld|besteld|command[eé]e?|date|datum|p[aä]iv[aä]m[aä][aä]r[aä])(?!\p{L})/iu;
const TRACKING = /track|sendung|parcel|\b(?:dhl|dpd|gls|ups|fedex|posti|postnord|hermes)\b/iu;
const ABOUT_THE_THING = /^(?:colou?r|size|farbe|gr[oö][sß]+e|style|variant|sold by|verkauf|seller|dispatched|fulfilled|eligible|condition|in stock|auf lager|sku|art(?:ikel)?\.?\s?-?(?:no|nr)|item (?:no|number)|product (?:no|code|id)|mpn|ean|transaction|return|gift (?:message|option|receipt)|buy it again|write a)\b/iu;
const PROSE = /[!?]$|^(?:hi|hey|hello|(?:can|could|would) you|i (?:need|want)|dear|hallo|hei|moi|hej|bonjour|thanks?|thank you|danke|bedankt|vielen dank|kiitos|tack|merci|your?|we|our|if|please|bitte|view|see|visit|track|manage|need|regards|kind|best regards|ship(?:ped)? to|bill|address|phone|order(?:ed)? (?:placed|confirm|summary|details?|from|received|shipped|at)|shopping|cart|basket|warenkorb|bestell[uü]bersicht|unsubscribe|copyright|©)\b|@|\bwww\.|:$/iu;
/** Below this line are adverts. */
const ADVERTS = /^(?:you (?:may|might) also (?:like|need)|recommended|customers (?:who|also)|frequently bought|related (?:items|products)|das k[oö]nnte|kunden(?:,? die| kauften))/iu;
/** "Price: €4.90" and "Unit price" say what a number is, not what was bought. */
const PRICE_WORD = /^(?:(?:unit|item|line|single|your)\s+)?(?:price|total|each|preis|einzelpreis|st[uü]ckpreis|gesamtpreis|pris|prijs|hinta|prix)(?:\s+(?:each|per (?:unit|piece)|pro st[uü]ck))?\s*[:=]?$/iu;

/** "Item: Clamp  Price: €4.90 incl. VAT  Qty: 2": what each part of the line is called. */
const NAMED = /^(?:item|product|name|artikel|produkt|tuote)\s*:/iu;
const CAPTION = /\b(?:incl|excl|inkl|exkl|zzgl)\.?\s+(?:vat|tax|mwst|ust|moms|btw)\.?|^(?:item|product|name|artikel|produkt|tuote)\s*:|(?<!\p{L})(?:unit |item )?(?:price|preis|einzelpreis|pris|prijs|hinta)\s*:/giu;

const hasWords = (text: string): boolean => /\p{L}{2}/u.test(text);
/** "M3x8" says something about a thing, but "x2" and "5" do not. */
const isName = (text: string): boolean => /\p{L}{2}|\p{L}\d/u.test(text) && !PRICE_WORD.test(text);
/** Shops write titles as long as a sentence, but these have numbers and commas in them, and no full stop. */
const isProse = (text: string): boolean =>
  PROSE.test(text) || text.length > 300 || (text.split(" ").length > 16 && !/[\d,]/u.test(text)) || (/\.$/u.test(text) && text.split(" ").length > 5);

/** What a person typed has no packs: the weight is all there is. */
const eachOf = ({ packs, size, unit }: Pick<Amount, "packs" | "size" | "unit">): ParsedLine["each"] =>
  unit === null || !isMeasured(unit) ? undefined : size === null ? { count: null, size: `${packs} ${unit}` } : { count: packs, size: `${size} ${unit}` };

const emptyOrder = (): ParsedOrder => ({ supplier: null, number: null, orderedAt: null, expectedAt: null, shipping: null, total: null, currency: null, url: null, trackingUrl: null, lines: [], addsUp: null, unread: [] });

export function parseOrder(text: string, { now = new Date(), suppliers = [] }: { now?: Date; suppliers?: readonly string[] } = {}): ParsedOrder {
  // Forwarded mail has marks in front of every line, and what an assistant wrote has some around the words.
  const rows = text.split(/\r?\n/u).map((row) => row.replace(/^[\s>|]+|[\s|]+$|\*\*/gu, "")).filter(Boolean);
  const order: ParsedOrder = { ...emptyOrder(), ...readLinks(rows) };
  let adverts = false;
  /** What the last line announced, when its value stands in the next one. */
  let waiting: Label | "number" | "expected" | null = null;
  const others: number[] = [];
  /** Discounts and vouchers. */
  let off = 0;
  let priced = false;
  const things = new Things(hasPlainPrices(rows));
  const keep = (label: Label, amount: number): void => {
    if (label !== "shipping") things.start();
    if (label === "other") others.push(amount);
    if (label === "shipping") order.shipping = amount;
    if (label === "total") {
      if (amount !== order.total) things.close();
      order.total = amount;
    }
  };
  for (const row of rows) {
    const signed = takeMoney(withoutLinks(row));
    const { money, rest } = signed.money.length || signed.off ? signed : takeBare(signed.rest, things.typed || labelOf(signed.rest) !== null);
    priced ||= money.length > 0;
    off += signed.off;
    order.currency ??= money.find((price) => price.currency)?.currency ?? null;
    const amount = money.at(-1)?.value ?? null;
    const announced = waiting;
    waiting = null;
    adverts ||= things.found && ADVERTS.test(rest);
    if (announced === "number" && /^#?[a-z0-9][\w/-]*\d[\w/-]*$/iu.test(rest)) {
      order.number ??= rest.replace("#", "");
      continue;
    }
    if (announced === "expected" && !money.length && datesIn(rest, now, true).length) {
      order.expectedAt ??= datesIn(rest, now, true).at(-1)!;
      continue;
    }
    const fact = readFacts(rest, order, now);
    if (fact === "number") things.start();
    if (fact === "number" || (fact && amount === null)) continue;
    if (!money.length && things.heading(rest)) continue;
    const label = labelOf(rest);
    if (label) {
      const free = label === "shipping" && /\b(?:free|kostenlos|gratis|ilmainen)\b/iu.test(rest);
      if (amount !== null || free) keep(label, free ? 0 : amount!);
      waiting = amount === null && !free && !signed.off && !/\d/u.test(rest.replace(/\d+ items?/iu, "")) ? (EXPECTED.test(rest) && /:$/u.test(rest) ? "expected" : label) : null;
      continue;
    }
    if (announced && announced !== "number" && announced !== "expected" && amount !== null && !hasWords(rest)) keep(announced, amount);
    else if (!money.length && NUMBER_BELOW.test(rest)) waiting = "number";
    else if (!money.length && EXPECTED.test(rest) && isProse(rest)) waiting = "expected";
    else if (!adverts) things.read(row, rest, money);
  }
  if (priced || things.priced) Object.assign(order, things.settled(order, others, off));
  else order.lines = plainList(rows, now);
  order.supplier = findSupplier(text, suppliers);
  return order;
}

const labelOf = (text: string): Label | null => LABELS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;

/**
 * "Glue 4,50" may be a size. Several of them in a text without any currency are prices, and so are those that come to
 * what the order cost. Where one thing has a price with a currency, the others would have one too.
 */
function hasPlainPrices(rows: readonly string[]): boolean {
  let [signs, plain, sum] = [0, 0, 0];
  let total: number | null = null;
  let above: Label | null = null;
  for (const row of rows) {
    const signed = takeMoney(withoutLinks(row));
    const { money, rest } = signed.money.length ? signed : takeBare(signed.rest, true);
    // "Total" may stand on one line and what it came to on the next.
    const label: Label | null = labelOf(rest) ?? (hasWords(rest) ? null : above);
    above = label;
    if (sum > 0 && ADVERTS.test(rest)) break;
    signs += signed.money.length;
    if (!label && signed.money.length) return false;
    if (money.length === 0) continue;
    // Two of them are the price of one and of all, which needs no guessing.
    if (money.length > 1) return false;
    plain += 1;
    if (label === "total") total = money[0]!.value;
    if (!label) sum += money[0]!.value * (money[0]!.each ? Number(/(\d+)\s*[x×✕]$/iu.exec(rest)?.[1] ?? 1) : 1);
  }
  return (signs === 0 && plain > 1) || (total !== null && sum > total / 2 && sum < total + 0.015);
}

/** Without a price anywhere it is somebody's own list, with one thing on each line. */
function plainList(rows: readonly string[], now: Date): ParsedLine[] {
  const marked = rows.filter((row) => /^[-–—•*]\s/u.test(row));
  return (marked.length ? marked : rows)
    .map(withoutLinks)
    .filter((row) => hasWords(row) && !isProse(row) && !labelOf(row) && !readFacts(row, emptyOrder(), now))
    .map((row) => {
      const read = takeAmount(row, true);
      return { name: read.name, quantity: read.quantity, unit: read.unit, price: null, each: eachOf(read) };
    })
    .filter((line) => line.name);
}

/** Order number and dates. Says which it found: a line about one of these is not a thing. */
function readFacts(text: string, order: ParsedOrder, now: Date): "number" | "date" | null {
  const dates = datesIn(text, now);
  const said = NUMBER.exec(text)?.[1];
  // "Ordered 2026-12-20" is a day.
  const number = said && datesIn(said, now).length === 0 ? said : undefined;
  if (number) order.number ??= number;
  // The day it arrives is the last one named: "between 24 and 28 December".
  const expected = EXPECTED.test(text) ? datesIn(text, now, true).at(-1) : undefined;
  if (expected) order.expectedAt ??= expected;
  else if (dates.length && ORDERED.test(text)) order.orderedAt ??= dates[0]!;
  return number ? "number" : expected || (dates.length && ORDERED.test(text)) ? "date" : null;
}

/** What a link is for shows in the link itself, or else in the words in front of it. */
function readLinks(rows: readonly string[]): Pick<ParsedOrder, "url" | "trackingUrl"> {
  const words = rows.map(withoutLinks);
  const links = rows.flatMap((row, at) => linksIn(row).map((link) => ({ link, about: hasWords(words[at]!) ? words[at]! : (words[at - 1] ?? "") })));
  const trackingUrl = (links.find(({ link }) => TRACKING.test(link)) ?? links.find(({ about }) => TRACKING.test(about)))?.link ?? null;
  return { trackingUrl, url: links.find(({ link, about }) => link !== trackingUrl && /order|bestell|tilaus|commande|invoice/iu.test(`${link} ${about}`))?.link ?? null };
}

const NOT_A_SHOP = /^(?:google|gmail|outlook|hotmail|yahoo|icloud|paypal|klarna|dhl|dpd|gls|ups|fedex|facebook|instagram|youtube|twitter|x|linkedin|apple|example)$/iu;

/** "Thank you for your order from X", "Your X order", "From: X <mail@x>". */
const SAID = [
  /(?:order|shopping|purchase|bestellung|bestelling|einkauf)\s+(?:at|with|from|bei|bij)\s+([\p{L}\d][\p{L}\d&.' -]{1,40}?)(?=[!,;:]|\.\s|\.?$|\s+(?:is|has|on|was)\b)/imu,
  /^your\s+([\p{L}\d][\p{L}\d&.' -]{1,30}?)\s+order\b/imu,
  /^from:\s*"?([^"<\n@]{2,40}?)"?\s*(?:<|$)/imu
];

function findSupplier(text: string, suppliers: readonly string[]): string | null {
  const lower = text.toLowerCase();
  const known = [...suppliers].sort((a, b) => b.length - a.length).find((name) => name.length > 2 && lower.includes(name.toLowerCase()));
  if (known) return known;
  for (const pattern of SAID) {
    const name = pattern.exec(text)?.[1]?.trim();
    if (name && /^[\p{Lu}\d]/u.test(name)) return name;
  }
  for (const [, host] of text.matchAll(/(?:https?:\/\/|www\.|@)([\w.-]+\.[a-z]{2,})/giu)) {
    const parts = host!.toLowerCase().split(".");
    const name = (/^(?:co|com|org)$/u.test(parts.at(-2)!) ? parts.at(-3) : parts.at(-2)) ?? "";
    if (name && !NOT_A_SHOP.test(name)) return name.charAt(0).toUpperCase() + name.slice(1);
  }
  return null;
}

interface Thing extends Pick<Amount, "name" | "packs" | "size" | "unit"> {
  money: Money[];
}

const LEADING = new RegExp(`^(\\d{1,4})\\s+(?!${SIZE}|(?:${WORD})(?!\\p{L}))(?=\\p{L})`, "iu");
const TRAILING = /\s(\d{1,4})(\s?[x×✕@])?$/iu;
const QUANTITY_HEAD = /\b(?:qty|quantity|menge|anzahl|anz|antal|aantal|m[aä][aä]r[aä]|kpl)\b/iu;
const OTHER_HEAD = /\b(?:description|product|article|item|artikel|bezeichnung|beschreibung|produkt|tuote|price|preis|einzelpreis|gesamtpreis|betrag|amount|pris|prijs|hinta)\b/iu;

/** Collects things from lines that may hold everything at once, or a name, an amount and a price one below the other. */
class Things {
  constructor(readonly typed: boolean) {}

  #things: Thing[] = [];
  /** Lines with a price that belongs to nothing. */
  #unread: string[] = [];
  /** What had been found at the last total. What comes after it is an advert, unless another total follows. */
  #closed: { things: Thing[]; unread: string[] } | null = null;
  /** Text lines since the last thing, any of which may turn out to be the name of the next one. */
  #names: string[] = [];
  /** Which numbers without a word are the amount, when the headings of a list say so. */
  #first: "amount" | "position" | null = null;
  #last = false;

  get priced(): boolean {
    return this.#things.some((thing) => thing.money.length > 0);
  }
  get found(): boolean {
    return this.#things.length > 0;
  }

  /** Nothing above this line is the name of a thing. */
  start(): void {
    this.#names = [];
  }

  /** Some mails start with the total, and some give one for every thing. */
  close(): void {
    this.start();
    if (this.found) this.#closed = { things: this.#things.map((thing) => ({ ...thing, money: [...thing.money] })), unread: [...this.#unread] };
  }

  /** "Pos. Article Qty Price": the headings of a list that lost its columns when it was copied. */
  heading(row: string): boolean {
    const amount = QUANTITY_HEAD.exec(row);
    const other = OTHER_HEAD.exec(row);
    if (!amount || !other || /\d/u.test(row)) return false;
    this.#first = amount.index < other.index ? "amount" : /^(?:pos|nr|no|#|line)\b/iu.test(row) ? "position" : null;
    this.#last = amount.index > other.index;
    return true;
  }

  read(row: string, rest: string, money: Money[]): void {
    if (!this.#take(row, rest, money)) this.#unread.push(row);
  }

  /** False when there is a price in it and nothing it could belong to. */
  #take(row: string, rest: string, money: Money[]): boolean {
    const cells = row.split((row.match(/;/gu)?.length ?? 0) > 1 ? ";" : /\t|\s\|\s|\s{3,}/u).map((cell) => cell.trim()).filter(Boolean);
    if (cells.length > 1 && this.#row(cells)) return true;
    // "Item: Clamp" begins a new thing, whatever was written above it.
    if (NAMED.test(rest)) this.#names = [];
    const bare = rest.replace(CAPTION, " ").trim();
    const { text, packs: listed } = this.#listed(bare, money);
    const shop = takeAmount(text);
    // Without a capital, or without a currency anywhere, a person wrote it: "2 clamps 9,90".
    const typed = listed === null && money.length === 1 && isName(shop.name) && (this.typed || rest === rest.toLowerCase());
    const read = typed ? takeAmount(text, true) : shop;
    const packs = listed ?? read.packs;
    const alone = /^\d{1,4}$/u.test(rest) ? Number(rest) : null;
    // "3 x €2.50" on a line of its own: with the price gone, only "3 x" is left of it.
    const times = money.length ? /^(\d{1,4})\s*[x×✕@]$|^[x×✕]\s?(\d{1,4})$/iu.exec(rest) : null;
    if (times || !isName(read.name)) {
      const count = packs ?? alone ?? (times ? Number(times[1] ?? times[2]) : null) ?? (read.unit === "pcs" ? read.size : null);
      const size = packs === null && read.unit === "pcs" ? null : read.size;
      return count === null && size === null && money.length === 0 ? true : this.#attach({ packs: count, size, unit: read.unit, money });
    }
    if (ABOUT_THE_THING.test(read.name) || isProse(read.name)) return money.length === 0;
    // A size alone may be the variant of the thing above: "100pcs, M3x5.7".
    if (money.length || packs !== null) this.#add({ ...read, packs, money });
    else this.#names.push(bare);
    return true;
  }

  /** "1 Screw M3x10 2 3,45 € 6,90 €": the number whose product with one price is the other one is the amount. */
  #listed(rest: string, money: readonly Money[]): { text: string; packs: number | null } {
    const [each, all] = money.slice(-2);
    const makes = (count: string | undefined): boolean => all !== undefined && count !== undefined && same(each!.value * Number(count), all.value);
    const last = TRAILING.exec(rest);
    if (last && money.length && (last[2] || makes(last[1]) || this.#last)) return { text: rest.slice(0, last.index), packs: Number(last[1]) };
    const first = LEADING.exec(rest);
    if (first && makes(first[1]) && this.#first !== "position" && Number(first[1]) > 1) return { text: rest.slice(first[0].length), packs: Number(first[1]) };
    return { text: rest, packs: null };
  }

  /** One row of a table. The amount is the whole number after the name; what stands before it is a position. */
  #row(cells: readonly string[]): boolean {
    const read = cells.map((cell) => ({ ...takeMoney(cell), whole: /^(?:\d{1,5}|\d{1,3}(?:[.,]\d{3})+)$/u.test(cell) ? readNumber(cell, "pcs") : null, decimal: /^\d[\d.,' ]*[.,]\d{2}$/u.test(cell) ? readNumber(cell, "money") : null }));
    const text = read.filter((cell) => cell.whole === null && cell.decimal === null && hasWords(cell.rest));
    const amounts = text.map((cell) => takeAmount(cell.rest));
    const named = text[amounts.reduce((best, amount, at) => (amount.name.length > (amounts[best]?.name.length ?? 0) ? at : best), 0)];
    const money = read.flatMap((cell) => (cell.decimal === null ? cell.money : [{ value: cell.decimal, currency: null, each: false }]));
    // Words only: the headings of the table.
    if (!named || (money.length === 0 && !read.some((cell) => cell.whole !== null))) return text.length > 1;
    const at = read.indexOf(named);
    const count = read.slice(at + 1).find((cell) => cell.whole !== null) ?? read.slice(0, at).findLast((cell) => cell.whole !== null);
    const own = takeAmount(named.rest);
    const beside = amounts.find((amount) => !amount.name);
    const pieces = beside?.unit === "pcs" ? beside.size : null;
    this.#add({ name: own.name, packs: count?.whole ?? beside?.packs ?? own.packs ?? pieces, size: own.size ?? (pieces === null ? (beside?.size ?? null) : null), unit: own.unit ?? beside?.unit ?? null, money });
    return true;
  }

  #add(thing: Thing): void {
    this.#things.push(thing);
    this.#names = [];
  }

  /** An amount or a price on a line of its own belongs to the name above it. */
  #attach({ packs, size, unit, money }: Omit<Thing, "name">): boolean {
    const near = this.#names.slice(-4).map((text) => ({ text, ...takeAmount(text) }));
    // "Black" or "100pcs-5.7mm" under the name is a variant. The title of a thing is the longest of them.
    const words = (text: string): number => text.replace(/ \/ .*/u, "").split(" ").filter((word) => /\p{L}{2}/u.test(word)).length;
    const title = near.toSorted((a, b) => words(b.name) - words(a.name))[0];
    const variant = near.find((line) => line !== title && line.size !== null);
    // A thing that gave its amount and not its price is still waiting for one, whatever is written under it.
    const waits = money.length > 0 && this.#things.at(-1)?.money.length === 0;
    if (title && !waits) this.#add({ name: title.name, packs: title.packs, size: title.size ?? variant?.size ?? null, unit: title.unit ?? variant?.unit ?? null, money: [] });
    const thing = this.#things.at(-1);
    if (!thing) return money.length === 0;
    thing.money.push(...money);
    thing.packs = packs ?? thing.packs;
    thing.size ??= size;
    thing.unit ??= unit;
    return true;
  }

  /** Decides together what no line says by itself: which numbers in front are amounts, and which prices are for one. */
  settled({ total, shipping }: Pick<ParsedOrder, "total" | "shipping">, others: readonly number[], off: number): Pick<ParsedOrder, "lines" | "addsUp" | "unread"> {
    const { things, unread } = this.#closed ?? { things: this.#things, unread: this.#unread };
    const leads = things.map(({ name }) => LEADING.exec(name));
    if (this.#first || (leads.length > 1 && leads.every(Boolean))) {
      const counting = leads.every((lead, at) => Number(lead?.[1]) === at + 1);
      things.forEach((thing, at) => {
        const lead = leads[at];
        if (!lead) return;
        if (this.#first === "amount" || (!this.#first && !counting)) thing.packs ??= Number(lead[1]);
        thing.name = thing.name.slice(lead[0].length);
      });
    }
    const goods = total === null ? others : [...others, total, ...[0, off].flatMap((less) => [0, ...others].flatMap((other) => [-other, other].map((more) => total - (shipping ?? 0) + less + more)))];
    const prices = (one: boolean): (number | null)[] => things.map(({ money, packs, size, unit }) => linePrice(money, packs ?? (unit === "pcs" ? size : null) ?? 1, one));
    const fits = (all: readonly (number | null)[]): boolean => all.length > 0 && !all.includes(null) && goods.some((sum) => same(sum, all.reduce<number>((so, price) => so + price!, 0)));
    const [forAll, forOne] = [prices(false), prices(true)];
    const chosen = !fits(forAll) && fits(forOne) ? forOne : forAll;
    return {
      unread,
      lines: things.map(({ name, packs, size, unit }, at) => ({ name, quantity: together(packs, size), unit, price: chosen[at]!, each: eachOf({ packs, size, unit }) })),
      addsUp: goods.length === 0 || chosen.length === 0 || chosen.includes(null) ? null : fits(chosen)
    };
  }
}

const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.015;

/** Shops show the price for one, for all, or both. The line's own price is the one for all. When nothing says which it is, `one` decides. */
function linePrice(money: readonly Money[], packs: number, one: boolean): number | null {
  const last = money.at(-1);
  if (!last) return null;
  const both = packs > 1 && money.find((price) => money.some((each) => each !== price && same(each.value * packs, price.value)));
  const forAll = both || (one ? undefined : money.findLast((price) => !price.each));
  return forAll ? forAll.value : Math.round(last.value * packs * 100) / 100;
}
