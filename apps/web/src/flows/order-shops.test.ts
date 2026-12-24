/** Orders the way shops really write them, with made-up things and numbers. */
import { describe, expect, it } from "vitest";
import { parseOrder } from "./order-parse.js";

const now = new Date(2026, 11, 23, 12);
const read = (text: string) => parseOrder(text, { now });
const things = (text: string) => read(text).lines.map(({ name, quantity, unit, price }) => [name, quantity, unit, price]);

const BIG_SHOP = `Hello,
Thank you for shopping with us. We'll send a confirmation when your items ship.

Order Confirmation
Order #204-112233-556677

Arriving:
Monday, December 28

Your order will be sent to:
A. Maker
Workshop Lane 1

Order Details
M3 Threaded Inserts for Plastic, 100 Pieces, M3x5.7 mm, Brass Knurled Nuts for 3D Printed Parts, Heat Set, Soldering Iron Fitting, Silver
Sold by Example Fasteners Ltd
Quantity: 2
€7.99

PETG Filament 1.75 mm, 1 kg Spool, Dimensional Accuracy +/- 0.03 mm, Fits Most FDM Printers, Transparent Blue
Eligible for return until 27 January 2027
€18.49

Item(s) Subtotal: €34.47
Shipping & Handling: €4.99
Total Before Tax: €31.86
Estimated Tax: €7.60
Order Total: €39.46

Customers who bought this also bought
Soldering Tip Set
€12.99`;

const FAR_SHOP = `Order ID: 8190112233445566
Order placed on Dec 18, 2026
Bolt World Store
M3 Screws Stainless Steel Button Head
M3x8, 50pcs
US $2.45 x2
USB-C Power Module 5V 3A
Black
US $1,120.00 x1
Subtotal
US $1,124.90
Shipping
US $3.10
Total
US $1,128.00`;

const GERMAN = `Vielen Dank für Ihre Bestellung bei Schrauben Muster!
Bestellnummer: SM-40771
Bestelldatum: 20.12.2026

Pos. Artikel Menge Einzelpreis Gesamtpreis
1 Zylinderschraube M3x10 DIN 912, 100 St. 2 3,45 € 6,90 €
2 Lötzinn 0,5 mm, 100 g 1 12,00 € 12,00 €
3 Holzleim 1 1.299,00 € 1.299,00 €

Zwischensumme 1.317,90 €
Versandkosten 4,90 €
Gesamtsumme 1.322,80 €
enthaltene MwSt. 19 % 211,20 €
Voraussichtliche Lieferung: 28.12.2026`;

const ENGLISH = `Order #1042 confirmed
Thank you for your purchase!

Order summary
3 × Rubber Feet Self Adhesive (Pack of 10)
£7.50
Birch Plywood 3 mm A4 × 5
Laser grade
£11.25
Subtotal
£18.75
Shipping
£3.95
Total
£22.70 GBP`;

const HARDWARE = `Your order with Example Tools
Order reference: ET-99812

Qty Description Price
2 Wood Screws 4 x 40mm 200 Pack £9.98
1 Combination Square 300mm £12.49
1 Epoxy Adhesive 25 ml £5.25

Goods total £27.72
Delivery £5.00
Total to pay £32.72
Collect in store or call us on 0100 000 0000.`;

const TABLE = `Artikelnr\tOmschrijving\tAantal\tPrijs\tTotaal
A-100\tKogellager 608ZZ\t10\t0,85\t8,50
A-233\tM4 moer (100 stk)\t2\t1,95\t3,90
A-240\tPLA filament wit 1 kg\t1\t19,95\t19,95
\t\t\tVerzendkosten\t4,95
\t\t\tTotaal\t37,30`;

const DUTCH = `Bedankt voor je bestelling bij Knutsel Voorbeeld
Bestelnummer 998-771
Besteld op 19 december 2026
Lijmklem 300 mm
Aantal: 2
€ 7,95
Schuurpapier korrel 120 (10 stuks)
Aantal: 1
€ 4,50
Subtotaal € 20,40
Verzendkosten € 3,95
Totaal € 24,35`;

const SWEDISH = `Orderbekräftelse nr 445566
Orderdatum 2026-12-20
2 st Skruv M4x20 100-pack 59,00 kr
1 st Trälim 750 ml 89,00 kr
Frakt 49,00 kr
Totalt 256,00 kr
Varav moms 51,20 kr`;

const NO_SIGNS = `Rechnung Nr. 2026-1188
Datum: 18.12.2026
Pos Bezeichnung Menge EP GP
1 Kabelbinder schwarz 200 mm 3 2,50 7,50
2 Lüsterklemme 12-polig 1 1,20 1,20
Summe netto 7,31
MwSt 19% 1,39
Gesamt 8,70`;

const FIELDS = `Order date: 12/20/2026
Product: Heat gun
Quantity: 1
Price: $29.99
Product: Nozzle 0.4 mm
Quantity: 5
Price: $1.99
Discount: -$3.00
Total: $36.94`;

describe("a real order", () => {
  it("from a big shop: long titles, a price for one, and adverts below", () => {
    expect(things(BIG_SHOP)).toEqual([
      ["M3 Threaded Inserts for Plastic, M3x5.7 mm, Brass Knurled Nuts for 3D Printed Parts, Heat Set, Soldering Iron Fitting, Silver", 200, "pcs", 15.98],
      ["PETG Filament 1.75 mm, Dimensional Accuracy +/- 0.03 mm, Fits Most FDM Printers, Transparent Blue", 1, "kg", 18.49]
    ]);
    expect(read(BIG_SHOP)).toMatchObject({ number: "204-112233-556677", expectedAt: "2026-12-28", shipping: 4.99, total: 39.46, currency: "EUR", addsUp: true, unread: [] });
  });

  it("from far away: a price times how many, and the size on a line of its own", () => {
    expect(things(FAR_SHOP)).toEqual([["M3 Screws Stainless Steel Button Head", 100, "pcs", 4.9], ["USB-C Power Module 5V 3A", 1, null, 1120]]);
    expect(read(FAR_SHOP)).toMatchObject({ number: "8190112233445566", orderedAt: "2026-12-18", shipping: 3.1, total: 1128, currency: "USD", addsUp: true, unread: [] });
  });

  it("from Germany: numbers in front are positions, and the amount stands before the prices", () => {
    expect(things(GERMAN)).toEqual([["Zylinderschraube M3x10 DIN 912", 200, "pcs", 6.9], ["Lötzinn 0,5 mm", 100, "g", 12], ["Holzleim", 1, null, 1299]]);
    expect(read(GERMAN)).toMatchObject({ supplier: "Schrauben Muster", number: "SM-40771", orderedAt: "2026-12-20", expectedAt: "2026-12-28", shipping: 4.9, total: 1322.8, addsUp: true, unread: [] });
  });

  it("from England: how many in front or behind, and the price below", () => {
    expect(things(ENGLISH)).toEqual([["Rubber Feet Self Adhesive", 30, "pcs", 7.5], ["Birch Plywood 3 mm A4", 5, null, 11.25]]);
    expect(read(ENGLISH)).toMatchObject({ number: "1042", shipping: 3.95, total: 22.7, currency: "GBP", addsUp: true, unread: [] });
  });

  it("from a hardware shop: amounts in front, under a heading that says so", () => {
    expect(things(HARDWARE)).toEqual([["Wood Screws 4 x 40mm", 400, "pcs", 9.98], ["Combination Square 300mm", 1, null, 12.49], ["Epoxy Adhesive", 25, "ml", 5.25]]);
    expect(read(HARDWARE)).toMatchObject({ supplier: "Example Tools", number: "ET-99812", shipping: 5, total: 32.72, currency: "GBP", addsUp: true });
  });

  it("copied out of a table", () => {
    expect(things(TABLE)).toEqual([["Kogellager 608ZZ", 10, null, 8.5], ["M4 moer", 200, "pcs", 3.9], ["PLA filament wit", 1, "kg", 19.95]]);
    expect(read(TABLE)).toMatchObject({ shipping: 4.95, total: 37.3, addsUp: true });
  });

  it("from the Netherlands and Sweden", () => {
    expect(things(DUTCH)).toEqual([["Lijmklem 300 mm", 2, null, 15.9], ["Schuurpapier korrel 120", 10, "pcs", 4.5]]);
    expect(read(DUTCH)).toMatchObject({ supplier: "Knutsel Voorbeeld", number: "998-771", orderedAt: "2026-12-19", shipping: 3.95, total: 24.35, addsUp: true });
    expect(things(SWEDISH)).toEqual([["Skruv M4x20", 200, "pcs", 118], ["Trälim", 750, "ml", 89]]);
    expect(read(SWEDISH)).toMatchObject({ number: "445566", orderedAt: "2026-12-20", shipping: 49, total: 256, addsUp: true });
  });

  it("without a currency anywhere, or with a name for every part", () => {
    expect(things(NO_SIGNS)).toEqual([["Kabelbinder schwarz 200 mm", 3, null, 7.5], ["Lüsterklemme 12-polig", 1, null, 1.2]]);
    expect(read(NO_SIGNS)).toMatchObject({ number: "2026-1188", orderedAt: "2026-12-18", total: 8.7, addsUp: true });
    expect(things(FIELDS)).toEqual([["Heat gun", 1, null, 29.99], ["Nozzle 0.4 mm", 5, null, 9.95]]);
    expect(read(FIELDS)).toMatchObject({ total: 36.94, currency: "USD", addsUp: true });
    expect(things("Name;Qty;Price\nDimmer module;2;13.80\nCable gland M16;1,000;45.00")).toEqual([["Dimmer module", 2, null, 13.8], ["Cable gland M16", 1000, null, 45]]);
    expect(things("| Item | Qty | Price |\n|---|---|---|\n| M4 x 20 bolt | 25 | €3.75 |\n| **Total** | | €3.75 |")).toEqual([["M4 x 20 bolt", 25, null, 3.75]]);
  });

  it("does not take long for a long mail", () => {
    const started = performance.now();
    read(Array.from({ length: 4000 }, (_, at) => `Line ${at} of a mail with 12,5 and 1.234,50 € and ${"word ".repeat(12)}`).join("\n"));
    expect(performance.now() - started).toBeLessThan(10_000);
  });
});
