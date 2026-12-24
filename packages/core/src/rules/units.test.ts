import { describe, expect, it } from "vitest";
import { readAmount, readNumber, say, spoken, writtenPrice } from "./units.js";

describe("amounts people type", () => {
  it.each([
    ["84", "pcs", 84], [" 1,5 ", "g", 1.5], [".5", "g", 0.5], ["30 g", "g", 30], ["1.2 kg", "g", 1200], ["250ml", "l", 0.25], ["2 1/2 kg", "kg", 2.5], ["½ l", "ml", 500],
    ["1,000", "pcs", 1000], ["1,250 kg", "g", 1250], ["12 pcs.", "pcs", 12], ["3x", "pcs", 3], ["10 Stk", "pcs", 10],
    ["€12.50", "money", 12.5], ["1,299", "money", 1299], ["4,90 €", "money", 4.9], ["EUR 5", "money", 5]
  ])("reads %j in %s as %s", (text, unit, value) => expect(readAmount(text, unit)).toBe(value));

  it.each([["", "g"], ["some", "g"], ["5 kg extra", "g"], ["3 m", "g"], ["-5", "pcs"], ["1,2,3", "pcs"], ["5 kg", "pcs"], ["cheap", "money"], ["5 kg", "money"]])("does not read %j in %s", (text, unit) => expect(readAmount(text, unit)).toBeNull());

  it("reads back what a field was filled with", () => {
    expect([1.125, 0.125, 24.99, 1299, 1.5].map((price) => readNumber(writtenPrice(price), "money"))).toEqual([1.125, 0.125, 24.99, 1299, 1.5]);
    expect([["2.375", "sheet"], ["31.234", "g"], ["2500", "pcs"]].map(([text, unit]) => readNumber(text!, unit))).toEqual([2.375, 31.234, 2500]);
  });
});

describe("amounts people read", () => {
  it("says less than a kilogram in grams, and less than a litre in millilitres", () => {
    expect([[0.03, "kg"], [0.97, "kg"], [-0.5, "kg"], [0.25, "l"], [0.4578, "kg"]].map(([amount, unit]) => say(amount as number, unit as string))).toEqual(["30 g", "970 g", "-500 g", "250 ml", "457.8 g"]);
    expect([[1, "kg"], [1.2, "kg"], [0, "kg"], [0.5, "m"], [0.5, "roll"], [970, "g"]].map(([amount, unit]) => say(amount as number, unit as string))).toEqual(["1 kg", "1.2 kg", "0 kg", "0.5 m", "0.5 rolls", "970 g"]);
    expect(spoken(0.002, "kg")).toEqual([2, "g"]);
  });
});
