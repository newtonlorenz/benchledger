import { describe, expect, it } from "vitest";
import { datesIn } from "./order-dates.js";
import { parseOrder } from "./order-parse.js";
import { takeAmount, takeMoney, toLink } from "./order-read.js";

const now = new Date(2026, 11, 23, 12);
const read = (text: string, suppliers?: string[]) => parseOrder(text, { now, ...(suppliers ? { suppliers } : {}) });
const brief = (text: string) => read(text).lines.map(({ name, quantity, unit, price }) => [name, quantity, unit, price]);

describe("numbers and prices", () => {
  it("finds prices whichever side the currency is on, and leaves out what was taken off", () => {
    expect(takeMoney("PLA matte €19.90 each, 2 345,00 kr, EUR 5").money).toEqual([{ value: 19.9, currency: "EUR", each: true }, { value: 2345, currency: null, each: false }, { value: 5, currency: "EUR", each: false }]);
    expect(takeMoney("Voucher -€5.00")).toMatchObject({ money: [], off: 5 });
    expect(takeMoney("PLA 750 g 14,99 € (19,99 €/kg)").money.map(({ value }) => value)).toEqual([14.99]);
    expect(takeMoney("Frame 40 mm US$1,200.00")).toMatchObject({ money: [{ value: 1200, currency: "USD", each: false }], rest: "Frame 40 mm" });
  });

  it.each([
    ["M3 nuts 100 €5.00", "M3 nuts 100", 5, "EUR"],
    ["PETG black Qty 2 €43.98", "PETG black Qty 2", 43.98, "EUR"],
    ["Qty: 3 $60.00", "Qty: 3", 60, "USD"],
    ["Rail 4,90 € 2 pcs", "Rail 2 pcs", 4.9, "EUR"],
    ["Rod 1 299,00 €", "Rod", 1299, "EUR"],
    ["Module US $2.45", "Module", 2.45, "USD"],
    ["Fan $12.00 CAD", "Fan", 12, "CAD"],
    ["Total EUR €60.97", "Total", 60.97, "EUR"]
  ])("does not take the amount in %j for the price", (text, rest, value, currency) => {
    expect(takeMoney(text)).toMatchObject({ money: [{ value, currency }], rest });
  });

  it("completes a link that was typed by hand", () => {
    expect([toLink("example.com/order/1"), toLink("https://example.com"), toLink("not a link"), toLink("")]).toEqual(["https://example.com/order/1", "https://example.com", null, null]);
  });
});

describe("prices without a currency sign", () => {
  const TIMBER = "Timber yard\nWalnut board 400 x 200 x 20 mm  1 x 14.50\nDanish oil 250 ml  1 x 7.40\n";

  it.each([["no currency", "Shipping 3.00\nTotal 24.90", null], ["one at the total", "Shipping 3.00\nTotal 24.90 EUR", "EUR"], ["one below the word", "Shipping\n€3.00\nTotal\n€24.90", "EUR"], ["an advert below", "Shipping €3.00\nTotal €24.90\nYou may also like\nGlue €4.00", "EUR"]])("are prices with %s", (_, end, currency) => {
    const order = read(TIMBER + end);
    expect(order).toMatchObject({ total: 24.9, shipping: 3, currency, addsUp: true, unread: [] });
    expect(order.lines.map(({ name, price }) => [name, price])).toEqual([["Walnut board 400 x 200 x 20 mm", 14.5], ["Danish oil", 7.4]]);
  });

  it("is the price of one after a times sign, and enough for a single thing when the total agrees", () => {
    expect(brief("Clamp  2 x 9.50\nScrews 3.20\nTotal €22.20")).toEqual([["Clamp", 2, null, 19], ["Screws", null, null, 3.2]]);
    expect(brief("Walnut board 400 x 200 x 20 mm  1 x 14.50\nTotal €14.50")).toEqual([["Walnut board 400 x 200 x 20 mm", 1, null, 14.5]]);
  });

  it("leaves sizes and article numbers alone", () => {
    expect(brief("2 x PLA matte 1.75\n1 x Nozzle 0.40\nTotal €45.00")).toEqual([["PLA matte 1.75", 2, null, null], ["Nozzle 0.40", 1, null, null]]);
    expect(brief("2 x Dimmer module €13.80\n1 x Nozzle 0.40\nTotal €13.80")).toEqual([["Dimmer module", 2, null, 13.8], ["Nozzle 0.40", 1, null, null]]);
    expect(brief("1 x M3 screws, art. 12.40\nTotal €4.00")).toEqual([["M3 screws, art. 12.40", 1, null, null]]);
  });
});

describe("amounts", () => {
  it.each([
    ["2 x USB-C dimmer module", "USB-C dimmer module", 2, null],
    ["Dimmer module ×3", "Dimmer module", 3, null],
    ["10xM3 washer", "M3 washer", 10, null],
    ["Screw M3 x 8", "Screw M3 x 8", null, null],
    ["2 x PLA matte 1 kg", "PLA matte", 2, "kg"],
    ["2x M3 heat-set insert (100 pcs)", "M3 heat-set insert", 200, "pcs"],
    ["USB-C cable 1 m, Qty: 4", "USB-C cable 1 m", 4, null],
    ["- 500 g PETG black", "PETG black", 500, "g"],
    ["18650 cell holder", "18650 cell holder", null, null],
    ["Brass inserts M3 1,000 pcs", "Brass inserts M3", 1000, "pcs"],
    ["M3 screws x 1,000", "M3 screws", 1000, null],
    ["Brass powder 1.000 g", "Brass powder", 1000, "g"],
    ["2 Kabelschuhe 10er Pack", "2 Kabelschuhe", 10, "pcs"]
  ])("reads a shop's %j", (text, name, quantity, unit) => {
    expect(takeAmount(text)).toMatchObject({ name, quantity, unit });
  });

  it.each([
    ["20 M3 nuts", "M3 nuts", 20, null],
    ["2 rolls of solder", "Solder", 2, "roll"],
    ["pla black 2kg", "PLA black", 2, "kg"],
    ["2 packs of 50 m2 x 6 screws", "M2 x 6 screws", 100, null],
    ["a couple of clamps", "Clamps", 2, null],
    ["- [ ] usb-c cable x2", "USB-C cable", 2, null],
    ["m3x8 screws 100", "M3x8 screws", 100, null],
    ["Clamp, wall", "Clamp, Wall", null, null],
    ["Cotton wick 5 m", "Cotton wick", 5, "m"],
    ["40 mm fan", "40 mm fan", null, null],
    ["16 pin socket", "16 pin socket", null, null],
    ["Solder", "Solder", null, null]
  ])("reads a typed %j", (text, name, quantity, unit) => {
    expect(takeAmount(text, true)).toMatchObject({ name, quantity, unit });
  });
});

describe("dates", () => {
  it.each([
    ["2026-12-24", false, ["2026-12-24"]],
    ["24.12.2026", false, ["2026-12-24"]],
    ["12/24/26", false, ["2026-12-24"]],
    ["Thu 24. Dezember", true, ["2026-12-24"]],
    ["between 28 December and 4 January", true, ["2026-12-28", "2027-01-04"]],
    ["December 24 - 27", true, ["2026-12-27"]],
    ["20 joulukuuta", false, ["2026-12-20"]],
    ["28 December", false, ["2025-12-28"]],
    ["Arriving tomorrow", true, ["2026-12-24"]],
    ["Arriving Monday", true, ["2026-12-28"]],
    ["2 marble tiles, 45.13.", true, []]
  ])("%s", (text, ahead, expected) => {
    expect(datesIn(text, now, ahead)).toEqual(expected);
  });
});

describe("a pasted order", () => {
  it("understands a confirmation email with one thing on each line", () => {
    expect(read(`Hi there,
Thank you for your order from Volt & Wire!
Order number: VW-20931
Order date: 20 December 2026

2 x USB-C dimmer module    €13.80
4 x 18650 cell holder      €7.60
1 x Isopropyl alcohol 1 l  €10.00

Subtotal €31.40
Shipping €4.90
VAT included €5.80
Total €36.30

Estimated delivery: 24 - 28 December
Track your parcel: https://parcels.example.com/track/123
See your order: https://shop.example.com/order/20931
You may also like: Soldering iron €49.00`)).toEqual({
      supplier: "Volt & Wire", number: "VW-20931", orderedAt: "2026-12-20", expectedAt: "2026-12-28", shipping: 4.9, total: 36.3, currency: "EUR",
      url: "https://shop.example.com/order/20931", trackingUrl: "https://parcels.example.com/track/123",
      lines: [
        { name: "USB-C dimmer module", quantity: 2, unit: null, price: 13.8 }, { name: "18650 cell holder", quantity: 4, unit: null, price: 7.6 },
        { name: "Isopropyl alcohol", quantity: 1, unit: "l", price: 10, each: { count: 1, size: "1 l" } }
      ],
      addsUp: true, unread: []
    });
  });

  it("puts a name, an amount and a price from separate lines together", () => {
    expect(brief(`Shopping cart
PLA Matte Charcoal 1 kg
Sold by: Example Trading
Colour: Charcoal
€19.90
Quantity: 2

M3 Heat Set Insert
100pcs-5.7mm
$3.49 x2

Solder
€7
Order total
€53.78`)).toEqual([["PLA Matte Charcoal", 2, "kg", 39.8], ["M3 Heat Set Insert", 200, "pcs", 6.98], ["Solder", null, null, 7]]);
  });

  it("reads a table, with headings, positions and a price for one", () => {
    const table = "Pos\tDescription\tQty\tUnit price\tAmount\n1\tUSB-C dimmer module\t2\t6.90\t13.80\n2\tM3 nut 100 pcs\t3\t1.10\t3.30\nShipping\t\t\t\t€4.90";
    expect(brief(table)).toEqual([["USB-C dimmer module", 2, null, 13.8], ["M3 nut", 300, "pcs", 3.3]]);
    expect(read(table).shipping).toBe(4.9);
    expect(brief("Fan 40 mm | 2 pcs | €3.50 each")).toEqual([["Fan 40 mm", 2, "pcs", 7]]);
  });

  it("reads a German one, with free shipping and a total above the things", () => {
    const order = read(`Gesamtsumme: 25,80 €
Bestellnummer: 4711-22
Bestelldatum: 3. Dezember 2026
Lieferung voraussichtlich 9.12.2026
2x Dimmer Modul 6,90 € pro Stück
Lötzinn 0,5 mm 12,00 €
Versand kostenlos
kontakt@bauteile-laden.de`);
    expect(order).toMatchObject({ supplier: "Bauteile-laden", number: "4711-22", orderedAt: "2026-12-03", expectedAt: "2026-12-09", total: 25.8, shipping: 0, currency: "EUR" });
    expect(order.lines.map(({ name, price }) => [name, price])).toEqual([["Dimmer Modul", 13.8], ["Lötzinn 0,5 mm", 12]]);
  });

  it("takes a list without prices as one thing on each line", () => {
    expect(brief("Things to get:\n20 M3 nuts\nWood glue\n2 rolls solder\nThanks!")).toEqual([["M3 nuts", 20, null, null], ["Wood glue", null, null, null], ["Solder", 2, "roll", null]]);
    expect(brief("To buy\n\nBedside lamp\n- 2 pcs M3 insert\n- 1 pc Dimmer")).toEqual([["M3 insert", 2, null, null], ["Dimmer", 1, null, null]]);
  });

  it("reads prices that somebody typed without a currency, and does not take a dash for a minus", () => {
    expect(brief("2 clamps 9,90\nm3 nuts 100 pcs 4,50\nTotal 14,40")).toEqual([["Clamps", 2, null, 9.9], ["M3 nuts", 100, null, 4.5]]);
    expect(brief("2 clamps €9.90\nm3 nuts (100) $3")).toEqual([["Clamps", 2, null, 9.9], ["M3 nuts", 100, null, 3]]);
    expect(brief("Clamp - 5 €\nGlue 2x 4 €")).toEqual([["Clamp", null, null, 5], ["Glue", 2, null, 8]]);
    expect(brief("Oak strip 1,50\nBrass rod")).toEqual([["Oak strip 1,50", null, null, null], ["Brass rod", null, null, null]]);
  });

  it("leaves sums, fees and what somebody else says about a price out of the things", () => {
    for (const label of ["Item(s) Subtotal:", "Order subtotal", "Cart subtotal", "Merchandise Total", "Product total", "Artikelsumme", "Handling fee", "Service fee", "Summa", "Tuotteet yhteensä", "Item total", "enthaltene MwSt. 19 %", "Estimated Tax:", "Discount"]) {
      expect(brief(`Clamp €5.00\n${label} €4.00`), label).toEqual([["Clamp", null, null, 5]]);
    }
    expect(brief("Module €6.90 incl. VAT\nResin 500 g 14,99 € (29,98 €/kg)")).toEqual([["Module", null, null, 6.9], ["Resin", 500, "g", 14.99]]);
  });

  it("multiplies a price that is for one, wherever how many stands", () => {
    expect(brief("M3 washers stainless\n3 x €2.50\nFelt pads\n10 @ €0.20\nModule\nUS $2.45 x2\nRail\n€7.00\nQuantity: 1\nUnit price: €7.00")).toEqual([["M3 washers stainless", 3, null, 7.5], ["Felt pads", 10, null, 2], ["Module", 2, null, 4.9], ["Rail", 1, null, 7]]);
  });

  it("checks with the total what no line says: whether a price is for one or for all", () => {
    const cart = "2 x Clamp\n€5.00\n3 x Glue\n€4.00\nShipping: €2.00\nDiscount -€1.00\nTotal: ";
    expect(read(`${cart}€10.00`)).toMatchObject({ lines: [{ price: 5 }, { price: 4 }], addsUp: true });
    expect(read(`${cart}€23.00`)).toMatchObject({ lines: [{ price: 10 }, { price: 12 }], addsUp: true });
    expect(read(`${cart}€30.00`)).toMatchObject({ lines: [{ price: 5 }, { price: 4 }], addsUp: false });
    expect(read("2 x Clamp €5.00").addsUp).toBeNull();
  });

  it("says which prices it could not place", () => {
    expect(read("Clamp €5.00\n€99.00 back on your card for the other parcel!\nTotal €5.00")).toMatchObject({ lines: [{ name: "Clamp" }], unread: ["€99.00 back on your card for the other parcel!"] });
  });

  it("does not take a thing with order in its name for the order number", () => {
    const order = read("Recorder 3000mAh battery €12.00\nLED border 5050 strip €9.00\nWebbestellung 88123");
    expect(order.lines.map(({ name }) => name)).toEqual(["Recorder 3000mAh battery", "LED border 5050 strip"]);
    expect(order.number).toBe("88123");
    expect(read("Order number\n77-812\nClamp €4.00\nArriving:\ntomorrow")).toMatchObject({ number: "77-812", expectedAt: "2026-12-24", lines: [{ name: "Clamp" }] });
  });

  it("tells links apart by what is written before them when the link itself says nothing", () => {
    expect(read("Track your parcel:\nhttps://post.example/t/99\nSee your order: https://shop.example/a/1\nhttps://shop.example/news")).toMatchObject({ trackingUrl: "https://post.example/t/99", url: "https://shop.example/a/1" });
  });

  it("knows the shops you have used before, and does not take a courier for one", () => {
    expect(read("Your parcel from reichelt is here", ["Reichelt"]).supplier).toBe("Reichelt");
    expect(read("Your Bolt Shop order has shipped\nhttps://www.dhl.com/track/1").supplier).toBe("Bolt Shop");
    expect(read("your new order from us\nhttps://www.dhl.com/track/1\nhttps://www.boltshop.co.uk/x").supplier).toBe("Boltshop");
    expect(read("nothing here").supplier).toBeNull();
  });
});
