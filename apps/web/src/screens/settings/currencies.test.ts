import { describe, expect, it } from "vitest";
import { COMMON, currencyName, guessCurrency, otherCurrencies } from "./currencies.js";

describe("currencies", () => {
  it.each([
    [["de-AT"], "EUR"], [["sv"], "SEK"], [["en-GB", "de-DE"], "GBP"], [["en"], "USD"],
    [["not a language", "pl-PL"], "PLN"], [["en-AQ", "nb-NO"], "NOK"], [[], "EUR"]
  ])("guesses %j to be %s", (languages, currency) => {
    expect(guessCurrency(languages)).toBe(currency);
  });

  it("lists every other currency once, and always the one in use", () => {
    const others = otherCurrencies("XTS");
    expect(others).toContain("XTS");
    expect(others.filter((code) => COMMON.includes(code))).toEqual([]);
    expect(otherCurrencies("EUR")).not.toContain("EUR");
    expect(currencyName("SEK")).toBe("SEK, Swedish Krona");
  });
});
