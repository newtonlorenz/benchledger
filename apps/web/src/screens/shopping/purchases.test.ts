import type { ItemBrief, Offer, Order, ToBuy } from "@benchledger/core/contract";
import { describe, expect, it } from "vitest";
import { withPrice } from "./add-price.js";
import { readWish } from "./add-wish.js";
import { asText, bestOffer, byProject, byShop, commonShop, costOf, headline, inAmount, linesFor, priceOf, purchasesOf, sayCost, sayEach, sayGroupCost, sayLeft } from "./purchases.js";

const offer = (over: Partial<Offer>): Offer => ({ id: "x", supplier: "Bolt shop", url: null, price: 4, currency: "EUR", packSize: 1, shipping: null, chosen: false, seenAt: "2026-05-01T00:00:00.000Z", ...over }) as Offer;
const nuts = { id: "I-1", name: "M3 nut", unit: "pcs", quantity: 4, location: "Drawer 3" } as ItemBrief;
let next = 0;
const line = (over: Partial<ToBuy>): ToBuy => ({ id: `L-${(next += 1)}`, name: "Wood glue", quantity: 1, unit: "bottle", spec: null, item: null, projectId: "P-1", projectName: "Lamp", reason: "project", suggested: null, offers: [], supplier: null, url: null, unitCost: null, currency: null, ...over }) as ToBuy;
const wish = (over: Partial<ToBuy>): ToBuy => line({ projectId: null, projectName: null, reason: "wanted", ...over });
const buying = (...toBuy: ToBuy[]) => purchasesOf({ toBuy, open: [] });

describe("one purchase for one thing", () => {
  it("adds up what several projects need of the same item, with a reason each", () => {
    const [purchase, ...others] = buying(line({ item: nuts, name: "Nut M3", quantity: 10, unit: "pcs" }), line({ item: nuts, name: "M3 nut", quantity: 6, unit: "pcs", projectId: "P-2", projectName: "Shelf", spec: "Steel" }));
    expect(others).toEqual([]);
    expect(purchase).toMatchObject({ name: "M3 nut", quantity: 16, specs: ["Steel"], projects: [{ projectName: "Lamp", quantity: 10 }, { projectName: "Shelf", quantity: 6 }] });
  });

  it("joins things without a stock item only when name and spec agree", () => {
    expect(buying(line({}), line({ name: "Wood Glue", projectId: "P-2", projectName: "Shelf" }))).toHaveLength(1);
    expect(buying(line({ spec: "Waterproof" }), line({ projectId: "P-2" }))).toHaveLength(2);
  });

  it("does not buy a wish on top of what a project needs anyway", () => {
    expect(buying(line({ item: nuts, quantity: 10, unit: "pcs" }), wish({ item: nuts, quantity: 4, unit: "pcs" }))[0]).toMatchObject({ quantity: 10, wanted: true });
    expect(buying(line({ item: nuts, quantity: 10, unit: "pcs" }), wish({ item: nuts, quantity: 50, unit: "pcs" }))[0]!.quantity).toBe(50);
  });

  it("notices an open order that seems to bring it, unless that belongs to somebody", () => {
    const order = (needId: string | null) => ({ id: "O-1", supplier: "Bolt shop", lines: [{ id: "1", name: "Wood glue D3", itemId: null, needId, quantity: 2, unit: "bottle", received: 0 }] }) as unknown as Order;
    expect(purchasesOf({ toBuy: [line({})], open: [order(null)] })[0]!.coming?.order.id).toBe("O-1");
    expect(purchasesOf({ toBuy: [line({})], open: [order("L-99")] })[0]!.coming).toBeNull();
  });
});

describe("what it costs", () => {
  it("buys whole packs, takes the cheapest with its shipping, and respects a choice", () => {
    const bag = offer({ supplier: "Bag shop", price: 3, packSize: 100 });
    const loose = offer({ supplier: "Loose shop", price: 0.5 });
    expect(bestOffer([loose, bag], 20)).toMatchObject({ offer: { supplier: "Bag shop" }, packs: 1, price: 3 });
    expect(bestOffer([loose, { ...bag, shipping: 9 }], 20)).toMatchObject({ offer: { supplier: "Loose shop" }, packs: 20, price: 10 });
    expect(bestOffer([{ ...loose, chosen: true }, bag], 20)!.offer.supplier).toBe("Loose shop");
    expect(bestOffer([], 1)).toBeNull();
  });

  it("takes what one costs in stock when no shop is written down, and says that much when nobody knows how many", () => {
    const [known, open] = buying(wish({ name: "Nozzle", quantity: 2, unit: "pcs", unitCost: 17.9, currency: "EUR" }), wish({ name: "PETG", quantity: null, unit: "g", unitCost: 0.0199, currency: "EUR" }));
    expect(priceOf(known!)).toEqual({ value: 35.8, currency: "EUR" });
    expect(priceOf(open!)).toBeNull();
    expect([sayEach(known!), sayEach(open!)]).toEqual(["€17.90 each", "€19.90 per kg"]);
    expect(headline([known!, open!])).toBe("2 things to buy. No project is waiting for them. €35.80 for 1 of 2 things, 1 has no price yet.");
  });

  it("fills in the price of the shop it is for, and leaves the other shops as they are", () => {
    const [bolt, bag] = [offer({ price: null, url: "https://shop.example/m3", chosen: true }), offer({ id: "y", supplier: "Bag shop", price: 3 })];
    expect(withPrice([bolt, bag], { supplier: "bolt shop", price: 5, currency: "EUR", packSize: 10 })).toMatchObject([{ supplier: "Bag shop", price: 3, seenAt: bag.seenAt, chosen: false }, { supplier: "bolt shop", price: 5, packSize: 10, url: "https://shop.example/m3", chosen: true }]);
    expect(withPrice([], { supplier: "Bolt shop", price: 5, currency: "EUR", packSize: 1 })).toEqual([{ supplier: "Bolt shop", price: 5, currency: "EUR", packSize: 1, chosen: false }]);
  });

  it("does not call another currency cheaper", () => {
    const dollars = offer({ supplier: "Far shop", price: 1, currency: "USD", seenAt: "2026-01-01T00:00:00.000Z" });
    expect(bestOffer([dollars, offer({ price: 4 })], 1)!.offer.supplier).toBe("Bolt shop");
  });

  it("never adds two currencies together", () => {
    const cost = costOf(buying(line({ offers: [offer({ price: 12.4 })] }), line({ name: "Clamp", offers: [offer({ price: 8.8 })] }), line({ name: "Fuse", offers: [offer({ price: 7.5, currency: "USD" })] }), line({ name: "Tape", offers: [offer({ price: null })] })));
    expect(cost).toEqual({ sums: [{ currency: "EUR", value: expect.closeTo(21.2) }, { currency: "USD", value: 7.5 }], unpriced: 1 });
    expect(sayCost(cost)).toMatch(/^€21\.20 and (US)?\$7\.50$/u);
    expect(sayCost(costOf([]))).toBeNull();
    expect([sayGroupCost(buying(line({ offers: [offer({ price: 12.4 })] }))), sayGroupCost(buying(line({ offers: [offer({ price: 12.4 })] }), line({ name: "Tape" }), line({ name: "Fuse" }))), sayGroupCost(buying(line({})))]).toEqual(["€12.40", "€12.40 for 1 of 3", null]);
  });
});

describe("the sentence under the title", () => {
  it("says what is stuck, and what it costs as far as that is known", () => {
    expect(headline(buying(line({ offers: [offer({ price: 21 })] })))).toBe("Lamp is waiting for 1 thing. €21.00 in all.");
    expect(headline(buying(line({ offers: [offer({ price: 21 })] }), line({ name: "Clamp", projectId: "P-2", projectName: "Shelf" })))).toBe("Lamp and Shelf are waiting for 2 things. €21.00 for 1 of 2 things, 1 has no price yet.");
    expect(headline(buying(...["A", "B", "C"].map((name) => line({ name, projectId: name, projectName: name }))))).toBe("3 projects are waiting for 3 things.");
    expect(headline(buying(wish({})))).toBe("1 thing to buy. No project is waiting for it.");
  });
});

describe("groups", () => {
  const all = buying(
    wish({ name: "Solder", reason: "low", item: { ...nuts, id: "I-2", name: "Solder", status: "low" } }), wish({ name: "Tape", supplier: "Paper shop" }), line({ name: "Clamp", supplier: "Bolt shop" }), line({ item: nuts, supplier: "Bolt shop" }), line({ item: nuts, projectId: "P-2", projectName: "Shelf" })
  );

  it("puts what holds up a project first, then wishes, then what runs low", () => {
    expect(byProject(all).map((group) => [group.title, group.purchases.map((purchase) => purchase.name)])).toEqual([
      ["For more than one project", ["M3 nut"]], ["Lamp", ["Clamp"]], ["Added by hand", ["Tape"]], ["Running low", ["Solder"]]
    ]);
  });

  it("puts the shop with the most first and what has no shop last", () => {
    expect(byShop(all).map((group) => [group.title, group.purchases.length])).toEqual([["Bolt shop", 2], ["Paper shop", 1], ["No shop yet", 1]]);
  });

  it("knows whether everything ticked comes from one shop", () => {
    expect(commonShop(all.filter((purchase) => purchase.supplier === "Bolt shop"))).toBe("Bolt shop");
    expect(commonShop(all)).toBeUndefined();
  });
});

describe("taking the list along", () => {
  it("writes one plain line for each thing", () => {
    const groups = byProject(buying(line({ quantity: 2, unit: "pcs", name: "Clamp", spec: "50 mm", offers: [offer({ price: 4, url: "https://shop.example/clamp" })] }), wish({ name: "Tape", unit: "roll" })));
    expect(asText(groups)).toBe("Lamp\n- Clamp: 2\u00a0pcs, 50 mm, Bolt shop, €8.00, https://shop.example/clamp\n\nAdded by hand\n- Tape: 1\u00a0roll\n\n€8.00 for 1 of 2 things. The other has no price yet.");
    expect(asText(byShop(buying(line({ name: "Clamp", unit: "pcs", supplier: "Bolt shop" }))))).toBe("Bolt shop\n- Clamp: 1\u00a0pc, For Lamp");
  });

  it("names what was decided, which tells one part from another in the shop", () => {
    const purchases = buying(line({ name: "Air sensor", unit: "pcs", spec: "I2C", decided: "SCD41, about 38 EUR" }), line({ name: "Air sensor", unit: "pcs", spec: "I2C", decided: "MH-Z19", projectId: "P-2", projectName: "Shelf" }), line({ name: "Clamp", unit: "pcs", decided: "clamps" }));
    expect(purchases.map((purchase) => purchase.decided)).toEqual([["SCD41, about 38 EUR"], ["MH-Z19"], []]);
    expect(asText(byProject(purchases))).toContain("Lamp\n- Air sensor: 1\u00a0pc, I2C, SCD41, about 38 EUR\n- Clamp: 1\u00a0pc\n");
  });

  it("says what is left, and never zero, with as many as last time when nobody said how many", () => {
    const wax = purchasesOf({ toBuy: [wish({ id: "I-7", name: "Hardwax oil", unit: "ml", reason: "low", quantity: null, suggested: 1000, item: { ...nuts, id: "I-7", name: "Hardwax oil", unit: "ml", quantity: 180, status: "low" } })], open: [] });
    expect(wax[0]).toMatchObject({ quantity: 1000, low: true });
    expect(asText(byProject(wax))).toBe("Running low\n- Hardwax oil: 1\u00a0l, Low, 180\u00a0ml left");
    const braid = buying(wish({ name: "Desoldering braid", unit: "pcs", reason: "low", quantity: null }));
    expect(braid[0]!.quantity).toBeNull();
    expect(asText(byProject(braid))).toBe("Added by hand\n- Desoldering braid");
    expect(sayLeft({ ...nuts, quantity: 0, status: "out" })).toBe("None left");
    expect(sayLeft({ ...nuts, quantity: 12, status: "low", confidence: "estimated" })).toBe("Low, about 12\u00a0pcs left");
    expect(sayLeft({ ...nuts, quantity: null, level: "low", status: "low" })).toBe("Low");
    // It was only ever on the list, so nothing was used up.
    expect(sayLeft({ ...nuts, quantity: null, level: "out", status: "wanted" })).toBeNull();
  });
});

describe("turning a purchase into order lines", () => {
  const [shared] = buying(line({ id: "L-A", quantity: 1 }), line({ id: "L-B", quantity: 2, projectId: "P-2" }));

  it("gives each project its share and the rest to the last", () => {
    expect(linesFor(inAmount(shared!, 5)).map((share) => [share.needId, share.quantity])).toEqual([["L-A", 1], ["L-B", 4]]);
    expect(linesFor(inAmount(shared!, 1)).map((share) => [share.needId, share.quantity])).toEqual([["L-A", 1]]);
  });

  it("shares the price as well, down to the last cent", () => {
    const [priced] = buying(...["P-1", "P-2", "P-3"].map((projectId) => line({ id: `L-${projectId}`, projectId, offers: [offer({ price: 10, packSize: 3 })] })));
    expect(linesFor(priced!).map((share) => [share.price, share.currency])).toEqual([[3.33, "EUR"], [3.34, "EUR"], [3.33, "EUR"]]);
  });

  it("never gives a share a price below nothing, however little there is to share", () => {
    const shared = (price: number, ...amounts: number[]) => {
      const lines = linesFor(buying(...amounts.map((quantity, at) => line({ id: `L-${at}`, projectId: `P-${at}`, quantity, offers: [offer({ price, packSize: amounts.reduce((sum, one) => sum + one, 0) })] })))[0]!);
      return lines.map((one) => one.price!);
    };
    expect(shared(0.06, ...Array.from({ length: 10 }, () => 1))).toEqual([0.01, 0, 0.01, 0, 0.01, 0.01, 0, 0.01, 0, 0.01]);
    for (const price of [0.06, 0.008, 0.01, 1, 2.99, 10]) {
      for (const amounts of [[9, 1], [1, 1, 1], [3, 7, 11, 1], [0.4, 0.35, 0.25]]) {
        const prices = shared(price, ...amounts);
        expect(Math.min(...prices)).toBeGreaterThanOrEqual(0);
        expect(prices.reduce((sum, one) => sum + one, 0)).toBeCloseTo(price, 6);
      }
    }
  });

  it("orders whole packs, as the price says, and leaves the rest of the pack to the last", () => {
    const pack = offer({ price: 3, packSize: 100 });
    const of = (...lines: ToBuy[]) => linesFor(buying(...lines)[0]!).map(({ quantity, price }) => [quantity, price]);
    expect(of(line({ quantity: 20, offers: [pack] }))).toEqual([[100, 3]]);
    expect(of(line({ id: "L-A", quantity: 20, offers: [pack] }), line({ id: "L-B", quantity: 30, projectId: "P-2" }))).toEqual([[20, 0.6], [80, 2.4]]);
    expect(of(line({ quantity: 120, offers: [pack] }))).toEqual([[200, 6]]);
    // A shop is known to sell them so, and only the price is not.
    expect(of(line({ quantity: 20, offers: [{ ...pack, price: null }] }))).toEqual([[100, undefined]]);
  });

  it("points a wish at its item", () => {
    expect(linesFor(inAmount(buying(wish({ item: nuts, unit: "pcs" }))[0]!, 50))).toEqual([{ name: "M3 nut", unit: "pcs", itemId: "I-1", quantity: 50 }]);
  });
});

describe("a wish in one line", () => {
  const stock = [{ id: "I-1", name: "M3 nut", unit: "pcs" }, { id: "I-2", name: "PLA black", unit: "g" }];

  it("reads amount, unit and link", () => {
    expect(readWish("20 M3 washers https://shop.example/w", stock)).toEqual({ name: "M3 washers", want: 20, url: "https://shop.example/w" });
    expect(readWish("masking tape", stock)).toEqual({ name: "Masking tape", want: 1 });
  });

  it("finds what is in stock and counts the way the shelf does", () => {
    expect(readWish("m3 nut", stock)).toEqual({ item: "I-1", want: 1 });
    expect(readWish("1.5 kg PLA black", stock)).toEqual({ item: "I-2", want: 1500 });
  });

  it("takes what people usually buy at once when nobody said how much, on top of what is on its way", () => {
    expect(readWish("PLA black", stock)).toEqual({ item: "I-2", want: 1000 });
    const open = [{ lines: [{ itemId: "I-2", quantity: 1, received: 0.25, unit: "kg" }] }] as unknown as Order[];
    expect(readWish("500 g PLA black", stock, open)).toEqual({ item: "I-2", want: 1250 });
  });

  it("asks for a name with a link", () => {
    expect(readWish("https://shop.example/w", stock)).toMatch(/name/u);
  });
});
