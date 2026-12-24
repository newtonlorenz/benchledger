/** Finds dates in the ways shops write them, in the languages their emails come in. */

const MONTHS = [
  "january januar januari janvier enero tammikuuta", "february februar februari fevrier febrero helmikuuta", "march marz mars maart marzo maaliskuuta",
  "april avril abril huhtikuuta", "may mai maj mei mayo toukokuuta", "june juni juin junio kesakuuta", "july juli juillet julio heinakuuta",
  "august augusti augustus aout agosto elokuuta", "september septembre septiembre syyskuuta", "october oktober octobre octubre lokakuuta",
  "november novembre noviembre marraskuuta", "december dezember decembre diciembre joulukuuta"
].map((names) => names.split(" "));
const WEEKDAYS = [["sunday", "sonntag"], ["monday", "montag"], ["tuesday", "dienstag"], ["wednesday", "mittwoch"], ["thursday", "donnerstag"], ["friday", "freitag"], ["saturday", "samstag"]];
const SOON: Record<string, number> = { today: 0, heute: 0, tomorrow: 1, morgen: 1, huomenna: 1, imorgon: 1 };

const plain = (word: string): string => word.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
/** "Dec", "Dezember" and "déc." are all the twelfth month. "Marble" is not the third. */
const monthOf = (word: string): number => (word.length < 3 ? 0 : MONTHS.findIndex((names) => names.some((name) => name.startsWith(plain(word)))) + 1);

/** The calendar day of a moment, where the person is. */
export const dayOf = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/**
 * Every date in a line, in the order written, as 2026-12-24. When the year is left out it is the
 * nearest one that makes sense: `ahead` for deliveries, otherwise for things that have happened.
 */
export function datesIn(text: string, now: Date, ahead = false): string[] {
  const found: [at: number, day: string][] = [];
  const add = (at: number, year: number | null, month: number, day: number): void => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return;
    found.push([at, dayOf(new Date(year ?? nearestYear(month, day, now, ahead), month - 1, day))]);
  };
  const yearOf = (digits: string | undefined): number | null => (digits ? (digits.length === 2 ? 2000 + Number(digits) : Number(digits)) : null);

  for (const match of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/gu)) add(match.index, Number(match[1]), Number(match[2]), Number(match[3]));
  for (const match of text.matchAll(/(?<![\d./-])(\d{1,2})([./])(\d{1,2})(?:\2(\d{4}|\d{2})\b|\.(?!\d))/gu)) {
    const [first, second] = [Number(match[1]), Number(match[3])];
    // Day first, as in most of the world, unless that cannot be.
    add(match.index, yearOf(match[4]), second > 12 ? first : second, second > 12 ? second : first);
  }
  for (const match of text.matchAll(/(?<![\d.,])(\d{1,2})(?:st|nd|rd|th|\.)?\s+(?:of\s+)?(\p{L}{3,})\.?,?(?:\s+(\d{4})\b)?/giu)) add(match.index, yearOf(match[3]), monthOf(match[2]!), Number(match[1]));
  for (const match of text.matchAll(/(\p{L}{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*[-–]\s*(\d{1,2}))?(?!\d)(?:,?\s+(\d{4})\b)?/giu)) add(match.index, yearOf(match[4]), monthOf(match[1]!), Number(match[3] ?? match[2]));
  if (found.length === 0 && ahead) {
    for (const match of text.matchAll(/\p{L}+/gu)) {
      const word = plain(match[0]);
      const weekday = WEEKDAYS.findIndex((names) => names.includes(word));
      const days = SOON[word] ?? (weekday < 0 ? null : (weekday - now.getDay() + 7) % 7);
      if (days !== null) found.push([match.index, dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days))]);
    }
  }
  return found.sort(([a], [b]) => a - b).map(([, day]) => day);
}

function nearestYear(month: number, day: number, now: Date, ahead: boolean): number {
  const year = now.getFullYear();
  const days = (new Date(year, month - 1, day).getTime() - now.getTime()) / 86_400_000;
  // A parcel can be a month late, and a clock can be a day out.
  if (ahead) return days < -31 ? year + 1 : year;
  return days > 1 ? year - 1 : year;
}
