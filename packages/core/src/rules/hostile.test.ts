/** Text from files, web pages and assistants can be any length and shape. Reading it must not keep the workshop waiting. */
import { describe, expect, it } from "vitest";
import { asCode } from "../store/tables.js";
import { worked } from "../testing/worked.js";
import { sameThing } from "./match.js";
import { readNumber } from "./units.js";
import { choicesIn } from "./words.js";

const LONG = 100_000;
const gap = "\t".repeat(LONG);

describe("very long text", () => {
  it.each<[string, () => unknown, unknown]>([
    ["a code", () => asCode(`a${gap}x`), null],
    ["a code with a dash", () => asCode(`a${gap}-${gap}x`), null],
    ["a number", () => readNumber(`1${gap}x`), null],
    ["a question with a gap", () => choicesIn(`a${gap}b`), null],
    ["a question full of quotes", () => choicesIn("\u2018".repeat(LONG)), null],
    ["a question that ends in a gap", () => choicesIn(`Red or blue${gap}!`), null],
    ["a name", () => sameThing(`5 V${"!".repeat(LONG)} to`, `5 V${"!".repeat(LONG)} to 12 V`), false]
  ])("is dealt with at once: %s", (_name, read, answer) => {
    const before = worked();
    expect(read()).toBe(answer);
    expect(worked() - before).toBeLessThan(1500);
  });

  it("still reads what people write with odd gaps and quotes", () => {
    expect([asCode(" i 12 "), asCode("I - 12"), asCode("i-12")]).toEqual(["I-12", "I-12", "I-12"]);
    expect([readNumber("2½"), readNumber("2 \u00bd"), readNumber("\u00bd")]).toEqual([2.5, 2.5, 0.5]);
    for (const question of ["Printed ,\n or  opal\tacrylic ?", "Printed, or opal acrylic?", " Printed\nOR\nopal acrylic"]) expect(choicesIn(question), question).toEqual(["Printed", "Opal acrylic"]);
    expect(choicesIn("The \u2018on or off\u2019 label or the plain one?")).toEqual(["The \u2018on or off\u2019 label", "The plain one"]);
    expect(sameThing("Converter 5 V to 12 V", "Converter 12 V to 5 V")).toBe(false);
  });
});
