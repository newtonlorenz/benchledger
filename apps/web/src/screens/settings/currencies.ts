/** Currencies to choose from, and the one a person most likely uses. */

/** The ones most people here need, so that nobody scrolls past a hundred others. */
export const COMMON = ["EUR", "USD", "GBP", "SEK", "NOK", "DKK", "CHF", "PLN", "CZK", "CAD", "AUD", "NZD", "JPY", "INR", "BRL"];

const EURO = ["AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"];
const BY_REGION: Record<string, string> = {
  ...Object.fromEntries(EURO.map((region) => [region, "EUR"])),
  US: "USD", GB: "GBP", SE: "SEK", NO: "NOK", DK: "DKK", CH: "CHF", PL: "PLN", CZ: "CZK", CA: "CAD", AU: "AUD", NZ: "NZD", JP: "JPY", IN: "INR", BR: "BRL",
  HU: "HUF", RO: "RON", IS: "ISK", UA: "UAH", TR: "TRY", IL: "ILS", ZA: "ZAR", MX: "MXN", AR: "ARS", CL: "CLP", CO: "COP", CN: "CNY", TW: "TWD", HK: "HKD", KR: "KRW", SG: "SGD", MY: "MYR", TH: "THB", ID: "IDR", PH: "PHP", VN: "VND"
};

/** From the browser's languages: "sv-SE" is kronor. Plain "sv" is taken to mean the country most speakers live in. */
export function guessCurrency(languages: readonly string[]): string {
  for (const language of languages) {
    try {
      const { region } = new Intl.Locale(language).maximize();
      if (region && BY_REGION[region]) return BY_REGION[region];
    } catch {
      // Some browsers list things that are not languages.
    }
  }
  return "EUR";
}

const names = new Intl.DisplayNames("en-GB", { type: "currency" });
export const currencyName = (code: string): string => `${code}, ${names.of(code) ?? code}`;

/** Everything the browser knows, without the common ones and those of the past. `current` is always there, whatever it is. */
export function otherCurrencies(current: string): string[] {
  const inUse = Intl.supportedValuesOf("currency").filter((code) => !/\d{4}/u.test(currencyName(code)));
  return [...new Set([...inUse, current])].filter((code) => !COMMON.includes(code)).sort();
}
