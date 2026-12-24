const MAX_NAME = 160;

/** A name from inside a file, made safe to show, or the fallback when it is empty. */
export function cleanName(value: unknown, fallback: string): string {
  const text = typeof value === "string" ? value.replace(/[\p{Cc}\s]+/gu, " ").trim() : "";
  return shorten(text || fallback);
}

/** A readable label from a file name: "DEMO_R03_01_cover_single.step" becomes "Cover". */
export function labelFromFile(filename: string): string {
  const label = cleanName(filename, "")
    .replace(/\.[^.]+$/u, "")
    .replace(/^(?:[a-z]{1,8}_)?(?:r|rev)\d+_\d+_/iu, "")
    .replace(/_single$/iu, "")
    .replace(/[_-]+/gu, " ")
    .trim();
  return shorten(label.charAt(0).toUpperCase() + label.slice(1)) || "Part";
}

/** The names of the assemblies above a part, outermost first. */
export function groupPath(names: readonly string[]): string {
  return shorten(names.join(" / "));
}

export function shorten(text: string): string {
  return text.length > MAX_NAME ? text.slice(0, MAX_NAME).trimEnd() : text;
}
