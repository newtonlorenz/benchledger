/** Reads a parts list copied from a spreadsheet, a CSV file, or a KiCad bill of materials. */
import { normalUnit, readNumber } from "../../flows/stock-units.js";
import { UNIT, mergeSame, readLines, shopOf } from "./parts-read.js";
import type { ReadList, ReadPart } from "./parts-read.js";

export type Role = "name" | "value" | "quantity" | "unit" | "spec" | "note" | "refs" | "footprint" | "number" | "supplier" | "url" | "price" | "dnp" | "optional";
export type Columns = Partial<Record<Role, number>>;

export interface Table {
  /** What to call each column when asking which is which. */
  heads: string[];
  rows: string[][];
  columns: Columns;
}

/** Headings as programs and people write them, without spaces or punctuation. */
const HEADS: Record<Role, readonly string[]> = {
  name: ["name", "part", "partname", "parts", "item", "items", "component", "material", "product", "title"],
  value: ["value", "val", "designation", "comment"],
  quantity: ["qty", "quantity", "quant", "amount", "count", "qnty", "pcs", "pieces", "needed", "required", "howmany", "qtypcb", "quantityperpcb"],
  unit: ["unit", "units", "uom"],
  spec: ["spec", "specs", "specification", "description", "desc", "details", "detail", "size", "type"],
  note: ["note", "notes", "remark", "remarks", "comments"],
  refs: ["reference", "references", "ref", "refs", "refdes", "designator", "designators"],
  footprint: ["footprint", "package", "case"],
  number: ["mpn", "partnumber", "partno", "manufacturerpartnumber", "mfrpartnumber", "mfrpart", "sku", "ordernumber", "lcsc", "lcscpart", "lcscpartnumber"],
  supplier: ["supplier", "vendor", "shop", "store", "seller", "supplierandref"],
  url: ["url", "link", "links", "producturl", "web"],
  price: ["price", "unitprice", "cost", "unitcost"],
  dnp: ["dnp", "donotpopulate"],
  optional: ["optional"]
};
const roleOf = (head: string): Role | undefined => {
  const key = head.toLowerCase().replace(/[^a-z]/gu, "");
  return (Object.keys(HEADS) as Role[]).find((role) => HEADS[role].includes(key));
};

/** Splits text into cells, honouring quotes, so a comma inside "C1,C2" is not a column. */
function split(text: string, mark: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const next = (): void => {
    rows.at(-1)!.push(cell.trim());
    cell = "";
  };
  for (let at = 0; at < text.length; at += 1) {
    const letter = text[at]!;
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text[at + 1] === '"') cell += text[(at += 1)]!;
      else quoted = false;
    } else if (letter === '"' && !cell.trim()) [quoted, cell] = [true, ""];
    else if (letter === mark) next();
    else if (letter === "\n") {
      next();
      rows.push([]);
    } else cell += letter;
  }
  next();
  return rows.map((row) => (mark === "|" && row[0] === "" ? row.slice(1, row.at(-1) === "" ? -1 : undefined) : row)).filter((row) => row.some(Boolean) && !row.every((entry) => /^:?-{2,}:?$/u.test(entry)));
}

const amountCell = (cell: string, unit = ""): { quantity: number; unit: string | null } | null => {
  const [, digits = "", own = ""] = /^([\d.,\s]+?)\s*(\p{L}*)$/u.exec(cell.trim()) ?? [];
  const quantity = readNumber(digits, own || unit || "pcs");
  return quantity === null ? null : { quantity, unit: own ? normalUnit(own) : null };
};
/** "1,000 M3 nuts" and "wick, 1,5 m" hold a number with a comma in it, not two columns. */
const COMMA_IN_NUMBER = new RegExp(`(?:^|[\\s,])(?:\\d{1,3},\\d{3}(?!\\d)|\\d+,\\d+\\s?${UNIT}(?!\\p{L}))`, "mu");

/** Understands the text as a table, or gives null when it is just lines of words. */
export function readTable(text: string): Table | null {
  const source = text.replaceAll("\r\n", "\n").trim();
  for (const mark of ["\t", ";", "|", ","]) {
    if (!source.includes(mark)) continue;
    const cells = split(source, mark);
    const headAt = cells.slice(0, 12).findIndex((row) => row.length > 1 && row.filter(roleOf).length >= Math.min(2, row.length));
    if (headAt >= 0) {
      const heads = cells[headAt]!;
      const columns: Columns = {};
      heads.forEach((head, column) => {
        const role = roleOf(head);
        if (role) columns[role] ??= column;
      });
      return { heads: heads.map((head, column) => head || `Column ${column + 1}`), rows: cells.slice(headAt + 1).filter((row) => row.filter(Boolean).length > 1 || row[columns.name ?? columns.value ?? 0]), columns };
    }
    if (mark === "," && COMMA_IN_NUMBER.test(source)) continue;
    const width = cells[0]!.length;
    if (width < 2 || cells.some((row) => row.length !== width)) continue;
    const amounts = (rows: string[][]): number => cells[0]!.findIndex((_, at) => rows.every((row) => amountCell(row[at]!) !== null));
    // Words above a column of numbers are headings, even when nobody here knows what they mean.
    const titled = amounts(cells) < 0 && cells.length > 2 && amounts(cells.slice(1)) >= 0;
    const rows = titled ? cells.slice(1) : cells;
    const quantity = amounts(rows);
    // Without headings, commas and semicolons are only columns when one of them is clearly the amounts.
    if (quantity < 0 && (mark === "," || mark === ";")) continue;
    const words = cells[0]!.map((_, at) => at).filter((at) => at !== quantity && rows.some((row) => /\p{L}/u.test(row[at]!)));
    if (words.length === 0) continue;
    return {
      heads: cells[0]!.map((cell, at) => (titled && cell ? cell : `Column ${at + 1}${cell ? ` (${cell.slice(0, 24)})` : ""}`)), rows,
      columns: { name: words[0]!, ...(quantity >= 0 ? { quantity } : {}), ...(words[1] === undefined ? {} : { spec: words[1] }) }
    };
  }
  return null;
}

const KINDS: Record<string, string> = { R: "resistor", C: "capacitor", L: "inductor", D: "diode", LED: "LED", F: "fuse", Y: "crystal" };
const sizeOf = (footprint: string): string => /(?:^|_|\b)(0201|0402|0603|0805|1206|1210|2010|2512)(?:_|\b)/u.exec(footprint)?.[1] ?? "";

/** "100n" in an 0805 footprint for C3 is a "100nF capacitor 0805": the way it is written on the drawer. */
function boardPart(value: string, footprint: string, refs: string): string {
  const kind = KINDS[/^[A-Z]+/u.exec(refs)?.[0] ?? ""];
  if (!kind || value.toLowerCase().includes(kind.toLowerCase())) return value;
  const full = kind === "capacitor" ? value.replace(/^([\d.]+)\s*([pnuµm])$/iu, "$1$2F") : value;
  return [full, kind, sizeOf(footprint)].filter(Boolean).join(" ");
}

export function partsFrom({ rows }: Pick<Table, "rows">, columns: Columns): ReadList {
  const skipped: string[] = [];
  const parts = rows.flatMap((row): ReadPart[] => {
    const cell = (role: Role): string => (columns[role] === undefined ? "" : (row[columns[role]] ?? "").trim());
    const [value, refs, footprint, spec, url] = [cell("value"), cell("refs"), cell("footprint"), cell("spec"), cell("url")];
    const name = cell("name") || (value && value !== "~" ? boardPart(value, footprint, refs) : "") || spec || cell("number");
    if (!/[\p{L}\d]/u.test(name) || /^(?:sub)?total\b/iu.test(name)) {
      skipped.push(row.filter(Boolean).join(", "));
      return [];
    }
    const amount = amountCell(cell("quantity"), cell("unit"));
    const link = /^https?:\/\//iu.test(url) ? url : null;
    const supplier = cell("supplier") || (link ? shopOf(link) : "");
    const size = sizeOf(footprint);
    const about = [spec, size && name.includes(size) ? "" : footprint.replace(/^.*:/u, ""), cell("number"), refs, cell("note")].filter((words) => words && words !== name);
    return [{
      name: name.slice(0, 200), quantity: amount?.quantity ?? (refs ? refs.split(/[\s,]+/u).filter(Boolean).length : 1),
      unit: cell("unit") ? normalUnit(cell("unit")) : (amount?.unit ?? "pcs"), spec: about.join(", ") || null,
      optional: /^(?:1|x|y|yes|true|dnp|optional)$/iu.test(cell("dnp") || cell("optional")),
      offer: supplier ? { supplier, url: link, price: readNumber(cell("price").replace(/[^\d.,]/gu, ""), "money") } : null
    }];
  });
  return { parts: mergeSame(parts), skipped };
}

/** Whatever was pasted, as parts. The table is kept so the person can correct which column is which. */
export function readParts(text: string): ReadList & { table: Table | null } {
  const table = readTable(text);
  return table ? { ...partsFrom(table, table.columns), table } : { ...readLines(text), table: null };
}
