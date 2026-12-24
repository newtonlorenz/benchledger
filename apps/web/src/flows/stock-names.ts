/** Names compared the way the workshop compares them when it saves, so "already in stock" on screen is what will really happen. */
export { properly, sameNameKey as nameKey, words } from "@benchledger/core/words";

/** Drawer 2 before Drawer 10, M3 x 8 before M3 x 12. */
const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export const byName = (a: string, b: string): number => natural.compare(a, b);
