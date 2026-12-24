/** Everything that only looks. */
import { BenchError } from "../contract/index.js";
import type { Need, OpOutput, ToBuy } from "../contract/index.js";
import { newClaims, onShelves, withDeliveries } from "../rules/readiness.js";
import type { Readiness, Shelf } from "../rules/readiness.js";
import { convert, tidy } from "../rules/units.js";
import type { Store } from "../store/store.js";
import { NEWEST_FIRST, OLDEST_FIRST, activityView } from "../store/store.js";
import { asCode, tableOf } from "../store/tables.js";
import type { ItemRow, NeedRow, ProjectRow } from "../store/tables.js";
import { list_activity } from "./activity.js";
import type { Handler } from "./context.js";
import { resolve } from "./resolve.js";
import { suggest } from "./shelf.js";
import { Views, readSettings, toolKey } from "./views.js";

export { list_activity };
export { find_stock } from "./finding.js";
export { recall } from "./recall.js";
export { search } from "./search.js";

const DAY = 24 * 3_600_000;
const daysAgo = (store: Store, days: number): string => new Date(Date.parse(store.now()) - days * DAY).toISOString();

export const workshop_overview: Handler<"workshop_overview"> = (ctx) => {
  const { store } = ctx;
  const views = new Views(store);
  const settings = readSettings(store);
  const items = store.list("items", { where: `"archivedAt" IS NULL`, orderBy: `"name"` });
  const projects = views.projectSummaries();
  const counts = { items: items.length, projects: projects.length, runs: store.count("runs"), lessons: store.count("notes", `"type" = 'lesson' AND "supersededBy" IS NULL`) + store.count("versions", `COALESCE("learned", '') <> ''`) };
  const running = store.list("runs", { where: `"status" = 'running'`, orderBy: `"startedAt" DESC` });
  const settled = store.list("runs", { where: `"status" <> 'running' AND "status" <> 'cancelled'`, orderBy: `COALESCE("endedAt", "updatedAt") DESC`, limit: 10 });
  return {
    workshop: { name: settings.name, about: settings.about, currency: settings.currency, empty: counts.items === 0 && counts.projects === 0 && counts.runs === 0 },
    counts,
    machines: items.filter((item) => item.kind === "machine").map((item) => ({
      id: item.id, name: item.name, type: item.machine?.type ?? "other", volume: item.machine?.volume ?? null, loaded: item.machine?.loaded ?? [],
      problem: item.machine?.problem ?? null, busyWith: running.find((run) => run.machineId === item.id)?.title ?? null
    })),
    // What is being worked on comes before what is finished.
    projects: [...projects.filter((project) => project.stage !== "done"), ...projects.filter((project) => project.stage === "done")],
    forYou: views.forYou(),
    answered: store
      .list("tasks", { where: `"who" = 'you' AND "status" = 'done' AND "answeredAt" >= ?`, params: [daysAgo(store, 14)], orderBy: `"answeredAt" DESC`, limit: 15 })
      .map((task) => views.task(task)),
    toDecide: store.list("projects", { orderBy: OLDEST_FIRST }).flatMap((project) => views.decisions(project).map(({ id, ...part }) => ({ needId: id, ...part, projectId: project.id, projectName: project.name }))),
    runs: [...running, ...settled].map((run) => views.run(run)),
    arriving: views.openOrders().map((order) => views.order(order)),
    uncounted: store
      .list("orders", { where: `"status" = 'arrived'`, orderBy: `"arrivedAt" DESC` })
      .map((order) => views.order(order))
      .filter((order) => order.lines.some((line) => line.received > 0 && !line.counted)),
    // Somebody who has just asked to be warned looks for exactly that.
    low: items.filter((item) => views.isLow(item)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((item) => views.itemBrief(item)),
    lessons: store.list("notes", { where: `"type" = 'lesson' AND "supersededBy" IS NULL`, orderBy: NEWEST_FIRST, limit: 8 }).map((note) => views.note(note)),
    recent: store.listActivity({ limit: 15, standing: true }).map((entry) => activityView(entry, views.projectName))
  };
};

// ------------------------------------------------------------ finding

export const fetch: Handler<"fetch"> = async (ctx, input) => {
  const { store } = ctx;
  const views = new Views(store);
  const code = asCode(input.id) ?? store.aliasOf(input.id) ?? null;
  if (code?.startsWith("A-")) {
    const { activity: [entry] } = await list_activity(ctx, { before: `A-${Number(code.slice(2)) + 1}`, limit: 1 });
    if (entry?.id !== code) throw new BenchError("not_found", `There is no change ${code}.`);
    return { id: code, type: "activity", title: entry.summary, text: plain(entry.summary, entry), projectId: entry.projectId, data: entry };
  }
  const table = code ? tableOf(code) : undefined;
  if (!code || !table) throw new BenchError("invalid", `"${input.id}" is not a code. Use search to find it first.`);
  resolve(store, table, code);
  const open = <T extends object>(type: OpOutput<"fetch">["type"], title: string, projectId: string | null, data: T): OpOutput<"fetch"> => ({ id: code, type, title, text: plain(title, data), projectId, data });
  switch (table) {
    case "projects": {
      const data = views.projectDetail(store.get("projects", code)!);
      return open("project", data.name, data.id, data);
    }
    case "items": {
      const data = itemDetail(views, store.get("items", code)!);
      return open("item", data.item.name, null, data);
    }
    case "versions": {
      const row = store.get("versions", code)!;
      const project = views.projectRow(row.projectId);
      const mine = { where: `"versionId" = ?`, params: [code] };
      return open("version", `${project?.name ?? "Project"} ${row.label}`, row.projectId, {
        ...views.version(row, project?.currentVersionId ?? null), projectName: project?.name ?? null, checks: store.list("checks", mine).map((check) => views.check(check)),
        runs: store.list("runs", mine).map((run) => views.run(run)), files: store.list("files", mine).map((file) => views.file(file)), notes: store.list("notes", mine).map((note) => views.note(note))
      });
    }
    case "runs": {
      const data = views.run(store.get("runs", code)!);
      return open("run", data.title, data.projectId, data);
    }
    case "notes": {
      const data = views.note(store.get("notes", code)!);
      return open("note", data.title, data.projectId, data);
    }
    case "orders": {
      const data = views.order(store.get("orders", code)!);
      return open("order", `${data.supplier}${data.number ? ` ${data.number}` : ""}`, null, data);
    }
    case "files": {
      const data = views.file(store.get("files", code)!);
      return open("file", data.name, data.projectId, { ...data, downloadUrl: ctx.links.download(data.id) });
    }
    case "tasks": {
      const data = views.task(store.get("tasks", code)!);
      return open("task", data.title, data.projectId, data);
    }
    case "needs": {
      const { projectId } = store.get("needs", code)!;
      const data = views.needs(projectId).find((need) => need.id === code)!;
      return open("need", data.name, projectId, data);
    }
    case "checks": {
      const data = views.check(store.get("checks", code)!);
      return open("check", data.name, data.projectId, data);
    }
    case "steps": {
      const data = views.step(store.get("steps", code)!);
      return open("step", data.title, data.projectId, data);
    }
    case "stock_events": {
      const event = store.get("stock_events", code)!;
      throw new BenchError("invalid", `${code} is one entry in the history of ${event.itemId}. Open that instead.`);
    }
  }
};

/** Any record as readable lines, leaving out what is empty. */
function plain(title: string, data: object): string {
  const lines: string[] = [title];
  const add = (value: unknown, label: string, depth: number): void => {
    if (value === null || value === undefined || value === "" || value === false || (Array.isArray(value) && value.length === 0)) return;
    const indent = "  ".repeat(depth);
    if (Array.isArray(value)) {
      if (value.every((entry) => typeof entry !== "object")) lines.push(`${indent}${label}: ${value.join(", ")}`);
      else {
        lines.push(`${indent}${label}:`);
        for (const entry of value.slice(0, 100)) lines.push(`${indent}  - ${Object.entries(entry as object).filter(([key, part]) => typeof part !== "object" && part !== "" && part !== false && !HIDDEN.has(key)).map(([key, part]) => `${key}: ${String(part)}`).join("; ")}`);
      }
    } else if (typeof value === "object") {
      const entries = Object.entries(value).filter(([key, part]) => part !== null && !HIDDEN.has(key));
      if (entries.length === 0) return;
      lines.push(`${indent}${label}:`);
      for (const [key, part] of entries) add(part, key, depth + 1);
    } else lines.push(`${indent}${label}: ${String(value)}`);
  };
  for (const [key, value] of Object.entries(data)) if (!HIDDEN.has(key)) add(value, key, 0);
  return lines.join("\n");
}

const HIDDEN: ReadonlySet<string> = new Set(["rev", "createdAt", "updatedAt", "position", "sha256", "mediaType", "actor", "askedBy", "author", "slug"]);

export const get_project: Handler<"get_project"> = (ctx, input) => new Views(ctx.store).projectDetail(resolve(ctx.store, "projects", input.project), input.include);
export const list_projects: Handler<"list_projects"> = (ctx, input) => ({ projects: new Views(ctx.store).projectSummaries({ archived: input.archived ?? false }) });

// ------------------------------------------------------------ stock

export const get_item: Handler<"get_item"> = (ctx, input) => itemDetail(new Views(ctx.store), resolve(ctx.store, "items", input.item));

function itemDetail(views: Views, row: ItemRow): OpOutput<"get_item"> {
  const { store } = views;
  const quoted = `"${row.id}"`;
  const projects = new Set(store.list("needs", { where: `"itemId" = ? OR instr("alternativeIds", ?) > 0`, params: [row.id, quoted] }).map((need) => need.projectId));
  return {
    item: views.item(row),
    suggested: suggest(store, row),
    events: store.list("stock_events", { where: `"itemId" = ?`, params: [row.id], orderBy: `"at" DESC, CAST(substr(id, 3) AS INTEGER) DESC`, limit: 200 }).map((event) => views.stockEvent(event)),
    usedIn: [...projects].flatMap((projectId) => {
      const project = views.projectRow(projectId);
      if (!project || project.archivedAt) return [];
      return views.needs(projectId).filter((need) => need.itemId === row.id || need.alternatives.some((item) => item.id === row.id)).map((need) => ({ projectId, projectName: project.name, need }));
    }),
    runs: store.list("runs", { where: `"machineId" = ? OR instr("materials", ?) > 0`, params: [row.id, quoted], orderBy: `COALESCE("endedAt", "createdAt") DESC`, limit: 50 }).map((run) => views.run(run)),
    orders: store.list("orders", { orderBy: NEWEST_FIRST }).filter((order) => order.lines.some((line) => line.itemId === row.id)).slice(0, 30).map((order) => views.order(order)),
    notes: store.list("notes", { where: `"itemId" = ? AND "supersededBy" IS NULL`, params: [row.id], orderBy: NEWEST_FIRST }).map((note) => views.note(note)),
    files: store.list("files", { where: `"itemId" = ? AND "replacedBy" IS NULL`, params: [row.id], orderBy: NEWEST_FIRST }).map((file) => views.file(file))
  };
}

export const list_machines: Handler<"list_machines"> = (ctx) => {
  const views = new Views(ctx.store);
  return { machines: ctx.store.list("items", { where: `"kind" = 'machine' AND "archivedAt" IS NULL`, orderBy: `"name" COLLATE NOCASE` }).map((row) => views.machine(row)) };
};

// ------------------------------------------------------------ buying

export const get_shopping: Handler<"get_shopping"> = (ctx) => {
  const { store } = ctx;
  const views = new Views(store);
  const toBuy: ToBuy[] = [];
  const toDecide: ToBuy[] = [];
  const asked = new Set<string>();
  for (const { project, need, because } of shortAcross(views, store.list("projects", { where: `"archivedAt" IS NULL AND "stage" NOT IN ('idea', 'done')` }))) {
    // Whoever ordered it has decided.
    const open = need.state === "decide" && views.shelf.incomingFor(need.id) === 0;
    if (need.optional || !(open || (need.state === "buy" && need.short > 0))) continue;
    const item = views.itemRow(need.itemId);
    if (item && need.state === "buy") asked.add(item.id);
    (need.state === "buy" ? toBuy : toDecide).push({
      id: need.id, name: need.name, quantity: need.short, suggested: null, unit: need.unit, spec: need.spec, item: need.item, projectId: project.id, projectName: project.name, reason: "project",
      because: need.undecided ?? because, decided: need.decided, maybe: need.maybe, offers: need.offers, url: need.offers.find((offer) => offer.chosen)?.url ?? item?.url ?? null,
      supplier: need.offers.find((offer) => offer.chosen)?.supplier ?? item?.supplier ?? null, ...priceOf(views, item, need.unit)
    });
  }
  const items = store.list("items", { where: `"archivedAt" IS NULL`, orderBy: `"name" COLLATE NOCASE` });
  for (const item of items) {
    const incoming = views.onOrder(item.id);
    const wanted = tidy(Math.max(0, (item.want ?? 0) - incoming));
    if (wanted <= 0 && (asked.has(item.id) || !views.isLow(item))) continue;
    toBuy.push({
      id: item.id, name: item.name, quantity: wanted > 0 ? wanted : null, suggested: wanted > 0 ? null : suggest(store, item), unit: item.unit, spec: null, item: views.itemBrief(item),
      projectId: null, projectName: null, reason: wanted > 0 ? "wanted" : "low", because: null, decided: null, maybe: null, offers: [], url: item.url, supplier: item.supplier, ...priceOf(views, item, item.unit)
    });
  }
  return {
    toBuy, toDecide,
    open: views.openOrders().map((order) => views.order(order)),
    recent: store.list("orders", { where: `"status" IN ('arrived', 'cancelled') AND "updatedAt" >= ?`, params: [daysAgo(store, 60)], orderBy: `"updatedAt" DESC`, limit: 20 }).map((order) => views.order(order))
  };
};

/** What one costs in the unit of the line. Unknown when the shelf counts in something else. */
function priceOf(views: Views, item: ItemRow | undefined, unit: string): Pick<ToBuy, "unitCost" | "currency"> {
  const each = item && convert(1, unit, item.unit);
  if (!item || item.unitCost === null || !each) return { unitCost: null, currency: null };
  return { unitCost: tidy(item.unitCost * each), currency: views.item(item).currency };
}

/**
 * What each project is short of when they all have to share. On its own page a
 * project may count on every free screw. On one list, two projects cannot both,
 * and an optional extra of one never takes what another cannot do without.
 */
function shortAcross(views: Views, projects: readonly ProjectRow[]): { project: ProjectRow; need: Need; because: string | null }[] {
  const claimed = new Map<string, Map<string, number>>();
  const shelf: Shelf = {
    ...views.shelf,
    heldElsewhere: (itemId, projectId) => {
      const held = new Map(claimed.get(itemId));
      for (const [holder, amount] of views.kept(itemId)) held.set(holder, Math.max(held.get(holder) ?? 0, amount));
      held.delete(projectId);
      return [...held.values()].reduce((sum, amount) => sum + amount, 0);
    }
  };
  const lists = projects.map((project) => ({ project, rows: views.needRows(project.id), claims: newClaims() }));
  const inTurn = [false, true].flatMap((optional) => lists.map((list) => ({ ...list, rows: list.rows.filter((row) => row.optional === optional) })));
  const found = new Map<string, Readiness>();
  for (const { project, rows, claims } of inTurn) {
    for (const [id, verdict] of onShelves(rows, shelf, false, claims)) found.set(id, verdict);
    for (const [itemId, amount] of claims.shelf) claimed.set(itemId, new Map(claimed.get(itemId)).set(project.id, amount));
  }
  const taken = new Map<string, number>();
  const spare = { ...shelf, incoming: (itemId: string) => views.spare(itemId, found) };
  const together = new Map(inTurn.flatMap(({ rows }) => [...withDeliveries(rows, found, spare, taken)]));
  const asked = new Map<string, number>();
  return lists.flatMap(({ project, rows }) => {
    const alone = new Map(views.needs(project.id, rows).map((need) => [need.id, need.state]));
    return rows.map((row) => ({ project, need: views.need(row, onceForAll(row, together.get(row.id)!, asked)), because: alone.get(row.id) === "buy" ? null : "Enough for this project alone, not for the others too" }));
  });
}

/** A tool is bought once, however many projects need it. Each only asks for what the ones before it do not ask for already. */
function onceForAll(need: NeedRow, verdict: Readiness, asked: Map<string, number>): Readiness {
  if (!need.reusable || need.optional || verdict.state !== "buy") return verdict;
  const key = `${verdict.itemId ?? toolKey(need)}/${need.unit}`;
  const before = asked.get(key) ?? 0;
  asked.set(key, Math.max(before, verdict.short));
  return { ...verdict, short: tidy(Math.max(0, verdict.short - before)) };
}
