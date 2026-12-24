/** What each change did, in words for a person: "White PETG: amount 400 g, now 370 g". */
import { BenchError } from "../contract/index.js";
import type { CheckResult, Level, Offer, Stage, Verdict } from "../contract/index.js";
import { convert, say } from "../rules/units.js";
import type { ActivityRow, Change, Tx } from "../store/store.js";
import { activityView } from "../store/store.js";
import { asCode, tableOf } from "../store/tables.js";
import type { CheckRow, NeedRow, StepRow, TableName, TaskRow } from "../store/tables.js";
import type { Handler } from "./context.js";
import { resolve } from "./resolve.js";
import { Views, readSettings } from "./views.js";
import { STAGE_WORD, VERDICT_WORD, brief, count, list } from "./words.js";

/** Enough to see what happened. A whole parts list is read in the project. */
const MOST = 12;

export const list_activity: Handler<"list_activity"> = (ctx, input) => {
  const { store } = ctx;
  const views = new Views(store);
  const limit = input.limit ?? 50;
  const projectId = input.project ? resolve(store, "projects", input.project).id : undefined;
  if (input.before && !/^A-\d+$/u.test(input.before)) throw new BenchError("invalid", "Continue from an activity code such as A-120.");
  const rows = store.listActivity({ limit: limit + 1, ...(projectId ? { projectId } : {}), ...(input.by ? { by: input.by === "people" ? "person" : "agent" } : {}), ...(input.before ? { before: input.before } : {}) });
  return { activity: rows.slice(0, limit).map((row) => ({ ...activityView(row, views.projectName), changes: changesInWords(views, row) })), more: rows.length > limit };
};

// ------------------------------------------------------------ one save of a project

/** What a save did to one of a project's lists, by name. */
export interface ListSaved {
  one: string;
  added: string[];
  changed: string[];
  removed: string[];
}

const LISTS = ["needs", "steps", "checks", "tasks"] as const;

/** Reads from the saved rows what really happened. A line that was sent again just as it was is left out. */
export function listsSaved(tx: Tx, projectId: string, saved: { needs: readonly NeedRow[]; steps: readonly StepRow[]; checks: readonly CheckRow[]; tasks: readonly TaskRow[] }): ListSaved[] {
  const nameOf = (row: { name: string } | { title: string }): string => ("name" in row ? row.name : row.title);
  return LISTS.map((table) => {
    const rows = [...new Map(saved[table].map((row) => [row.id, row])).values()].filter((row) => row.updatedAt === tx.at);
    const gone = tx.list(table, { includeDeleted: true, where: `"projectId" = ? AND "deletedAt" = ?`, params: [projectId, tx.at] });
    return { one: NOUN[table], added: rows.filter((row) => tx.isNew(row.id)).map(nameOf), changed: rows.filter((row) => !tx.isNew(row.id)).map(nameOf), removed: gone.map(nameOf) };
  });
}

/** "Added 2 tasks to Lamp: Shade and Base", or "Updated Lamp: goal and 2 tasks added" when `others` changed too. */
export function sayProjectSaved(project: string, others: readonly string[], lists: readonly ListSaved[]): string {
  const did = (["added", "changed", "removed"] as const)
    .map((verb) => ({ verb, lists: lists.filter((one) => one[verb].length).map((one) => ({ amount: count(one[verb].length, one.one), names: one[verb] })) }))
    .filter((one) => one.lists.length);
  if (others.length || !did.length) {
    const all = [...others, ...did.flatMap(({ verb, lists }) => lists.map(({ amount }) => `${amount} ${verb}`))];
    return `Updated ${project}${all.length ? `: ${list(all)}` : ""}`;
  }
  const said = list(did.map(({ verb, lists }) => `${verb} ${list(lists.map(({ amount }) => amount))}`));
  const joint = did.length > 1 || did[0]!.verb === "changed" ? "in" : did[0]!.verb === "added" ? "to" : "from";
  // The names say more than the number, as long as they can be read at a glance.
  const names = did.length === 1 && did[0]!.lists.length === 1 ? list(did[0]!.lists[0]!.names) : "";
  return `${said[0]!.toUpperCase()}${said.slice(1)} ${joint} ${project}${names && names.length <= 60 ? `: ${names}` : ""}`;
}

// ------------------------------------------------------------ the details

type Fields = NonNullable<Change["fields"]>;
type Row = Record<string, unknown>;

const NOUN: Record<TableName, string> = {
  needs: "part", steps: "step", checks: "check", tasks: "task", runs: "print or job", notes: "note", orders: "order", files: "file", items: "thing in the workshop", stock_events: "amount", projects: "project", versions: "version"
};
const VERB = { insert: "New", remove: "Removed", restore: "Brought back" };

/** What a field is called on the page. A field that is not here changes along with another one, so it is left out. */
const FIELD: Record<string, string> = {
  name: "name", title: "title", label: "name", kind: "kind", category: "category", unit: "unit", quantity: "amount", location: "place", lowAt: "warning below", want: "to buy", brand: "brand", model: "model",
  specs: "details", tags: "tags", notes: "notes", note: "note", url: "link", supplier: "shop", unitCost: "price", photoIds: "photos", machine: "machine settings", goal: "goal", stage: "stage",
  standing: "summary", coverId: "picture", currentVersionId: "current version", changes: "what is different", why: "reason", verdict: "result", learned: "what was learned", spec: "size or type",
  itemId: "stock item", optional: "optional", reusable: "not used up", make: "made here", setAside: "reserved", undecided: "open question", decided: "decision", offers: "prices", body: "text", fileId: "file", needIds: "parts",
  minutes: "minutes", done: "done", expected: "target", measured: "measured", result: "result", detail: "details", who: "who does it", status: "status", options: "choices", answer: "answer", answerFileId: "photo",
  machineId: "machine", copies: "copies", settings: "settings", materials: "material", estimateMinutes: "expected minutes", outcome: "result", problems: "problems", recipe: "recipe", value: "value", basis: "how it is known",
  supersededBy: "replaced by a newer one", number: "order number", expectedAt: "expected", total: "total", shipping: "shipping", lines: "things ordered", trackingUrl: "tracking link", currency: "currency",
  about: "about this workshop", autoUseMaterial: "taking material out of stock"
};
const AMOUNTS: ReadonlySet<string> = new Set(["quantity", "lowAt", "want", "setAside"]);
const PRICES: ReadonlySet<string> = new Set(["unitCost", "total", "shipping"]);
const LEVEL: Record<Level, string> = { plenty: "plenty", low: "running low", out: "none left" };
const WHO: Record<TaskRow["who"], string> = { you: "you", agent: "an assistant" };

function changesInWords(views: Views, entry: ActivityRow): string[] {
  const things = new Map<string, { change: Change; fields: Fields }>();
  for (const change of entry.changes) {
    if (change.table === "stock_events") continue;
    const known = things.get(change.id);
    if (!known) things.set(change.id, { change, fields: { ...change.fields } });
    // One thing written twice in one go changed once: from the first value to the last. What came or went says more than what changed.
    else if (change.kind !== "update") known.change = known.change.kind === "update" ? change : known.change;
    else for (const [field, [before, after]] of Object.entries(change.fields ?? {})) known.fields[field] = [known.fields[field]?.[0] ?? before, after];
  }
  const units = views.store.unitChanges();
  const at = Number(entry.id.slice(2));
  // What was written down before a thing got another unit still means the one it had.
  const unitThen = (id: string): string | undefined => units.get(id)?.find(({ n }) => n > at)?.from;
  const lines = [...things.values()].slice(0, MOST + 1).flatMap(({ change, fields }) => describe(views, change, fields, unitThen(change.id)) ?? []);
  return things.size > MOST ? [...lines.slice(0, MOST), `and ${count(things.size - MOST, "more thing")}`] : lines;
}

function describe(views: Views, change: Change, fields: Fields, unitThen: string | undefined): string | null {
  if (change.table === "settings") return "Workshop settings";
  const row = views.store.get(change.table, change.id, { includeDeleted: true }) as unknown as Row | undefined;
  const title = brief(String(row?.name ?? row?.title ?? row?.supplier ?? row?.label ?? change.id), 60);
  const owner = change.table === "versions" ? views.projectName(row?.projectId as string | null) : null;
  const what = owner ? `${owner} ${title}` : title;
  if (change.kind !== "update") return `${VERB[change.kind]} ${NOUN[change.table]}: ${what}`;
  const { level, ...others } = fields;
  // A rough level takes the place of a number, and a number that of a level. Together they are one amount.
  if (level && !others.quantity) others.quantity = [null, null];
  // Another unit has another price for one of it, and still nothing costs more.
  const [cost, one] = [others.unitCost, fields.unit && convert(1, String(fields.unit[0]), String(fields.unit[1]))];
  if (cost && one && Math.abs(Number(cost[0]) - Number(cost[1]) * one) < 1e-4) delete others.unitCost;
  // A price is said with its currency.
  if (Object.keys(others).some((field) => PRICES.has(field))) delete others.currency;
  const unit = unitThen ?? (row?.unit as string | null | undefined) ?? "";
  const currency = (row?.currency as string | null | undefined) ?? readSettings(views.store).currency;
  const sides = ([0, 1] as const).map((side): Side => ({
    unit: String(fields.unit?.[side] ?? unit), currency: String(fields.currency?.[side] ?? currency), level: (level?.[side] ?? null) as Level | null
  })) as [Side, Side];
  const said = Object.entries(others).flatMap(([field, [before, after]]) => sayField(views, field, [before, after], sides) ?? []);
  return said.length ? `${what}: ${said.join(", ")}` : null;
}

/** What a value means together with others, before the change and after it. */
interface Side {
  unit: string;
  currency: string;
  level: Level | null;
}

function sayField(views: Views, field: string, [before, after]: [unknown, unknown], sides: [Side, Side]): string | null {
  const word = FIELD[field];
  if (!word || (JSON.stringify(before) === JSON.stringify(after) && sides[0].level === sides[1].level)) return null;
  if (typeof after === "boolean") return after ? word : `no longer ${word}`;
  if (field === "result") return { pass: "passed", fail: "failed", pending: "open again" }[after as CheckResult];
  if (field === "stage") return `now ${STAGE_WORD[after as Stage]}`;
  if (field === "verdict") return VERDICT_WORD[after as Verdict];
  // The question itself is gone, and what was decided stands next to this.
  if (field === "undecided" && !after) return "open question settled";
  if (field === "supersededBy") return after ? word : "counts again";
  if (field === "offers") return sayOffers(before as Offer[], after as Offer[]);
  const [was, is] = [valueOf(views, field, before, sides[0]), valueOf(views, field, after, sides[1])];
  if (is === "") return was && was.length <= SHORT ? `${word} ${was}, now none` : `${word} removed`;
  // Settings and the like are looked up on the page. That they changed says enough.
  if (is === null || (was === is && Array.isArray(after))) return `${word} changed`;
  // The same amount in another unit is no news.
  if (was === is) return null;
  if (is.length > SHORT) return `${word} ${was === "" ? "" : "now "}"${brief(is, 60)}"`;
  return was === "" ? `${word} ${is}` : was === null || was.length > SHORT ? `${word} now ${is}` : `${word} ${was}, now ${is}`;
}

/** What fits into a line twice, before and after. */
const SHORT = 40;

/** A value the way a person says it, an empty text for nothing at all, and null for what does not fit into words. */
function valueOf(views: Views, field: string, raw: unknown, side: Side): string | null {
  if (field === "quantity" && typeof raw !== "number") return side.level ? LEVEL[side.level] : "not counted";
  if (raw === null || raw === undefined || raw === "") return "";
  if (typeof raw === "number") return AMOUNTS.has(field) ? say(raw, side.unit || "pcs") : PRICES.has(field) ? price(raw, side.currency) : String(raw);
  if (Array.isArray(raw)) {
    const all = raw.map((one: unknown) => (typeof one === "string" ? valueOf(views, field, one, side) : thing(one as Partial<Thing>)));
    return all.includes(null) ? null : list(all as string[]);
  }
  if (typeof raw !== "string") return null;
  if (field === "who") return WHO[raw as TaskRow["who"]];
  if (field === "expectedAt") return new Date(raw.slice(0, 10)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  if (field === "value" && side.unit) return `${raw} ${side.unit}`;
  return asCode(raw) === raw ? nameOf(views, raw) : raw.replaceAll("_", " ");
}

function nameOf(views: Views, code: string): string | null {
  const table = tableOf(code);
  const row = table && (views.store.get(table, code, { includeDeleted: true }) as unknown as Row | undefined);
  const name = row?.name ?? row?.title ?? row?.label;
  return typeof name === "string" ? name : null;
}

interface Thing {
  name: string;
  quantity: number;
  amount: number | null;
  unit: string;
}

/** A line of an order, or what a print used: "2 pcs of Fuse". */
function thing({ name, quantity, amount, unit }: Partial<Thing>): string | null {
  if (name === undefined || unit === undefined) return null;
  const much = quantity ?? amount ?? null;
  return much === null ? name : `${say(much, unit)} of ${name}`;
}

const price = (value: number, currency: string | null): string => `${value.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 5 })}${currency ? ` ${currency}` : ""}`;
const priceOf = (offer: Offer): string => (offer.price === null ? "not known" : `${price(offer.price, offer.currency)}${offer.packSize === 1 ? "" : ` for ${offer.packSize}`}`);

/** Prices are sent as a whole list, so only a comparison shows which of them is news. */
function sayOffers(before: readonly Offer[], after: readonly Offer[]): string {
  const shops = new Set([...before, ...after].map((offer) => offer.supplier));
  const said = [...shops].flatMap((shop) => {
    const [was, is] = [before, after].map((offers) => offers.find((offer) => offer.supplier === shop));
    const word = shops.size === 1 ? "price" : `price at ${shop}`;
    if (!is) return `${word} removed`;
    if (!was) return `${word} ${priceOf(is)}`;
    return priceOf(was) === priceOf(is) ? [] : `${word} ${priceOf(was)}, now ${priceOf(is)}`;
  });
  const [was, is] = [before, after].map((offers) => offers.find((offer) => offer.chosen)?.supplier);
  if (was !== is) said.push(is ? `to buy at ${is}` : "no shop chosen");
  return said.length ? said.join(", ") : before.some((offer, at) => offer.seenAt !== after[at]?.seenAt) ? "prices looked up again" : "offers changed";
}
