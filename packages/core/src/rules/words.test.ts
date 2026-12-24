import { describe, expect, it } from "vitest";
import { choicesIn } from "./words.js";

describe("the two answers that a question names", () => {
  it.each<[question: string, answers: [string, string]]>([
    ["A weatherproof one outside, or an indoor one with its cable through the window frame?", ["A weatherproof one outside", "An indoor one with its cable through the window frame"]],
    ["Printed or opal acrylic?", ["Printed", "Opal acrylic"]],
    ["M3 x 8 or M3 x 10", ["M3 x 8", "M3 x 10"]],
    ["0.4 mm brass or 0.6 mm steel?", ["0.4 mm brass", "0.6 mm steel"]],
    ['The one called "now or never" or the plain one?', ['The one called "now or never"', "The plain one"]]
  ])("%s", (question, answers) => expect(choicesIn(question)).toEqual(answers));

  it.each([
    "Which size, 5 or 6 mm?", "Is it 5 or 6 mm?", "Should it be brass or steel?", "10 or 12 mm?", "Red, green or blue?", "SCD41, SCD40 or S8? They differ in price.", "Brass or steel? Steel rusts.",
    "Painted or not?", "E14 or E27 or GU10?", "The lid: brass or steel?", "A or B?", `${"A very long way of saying it ".repeat(3)}or a short one?`, "Colour?", ""
  ])("leaves the words to the person: %s", (question) => expect(choicesIn(question)).toBeNull());
});
