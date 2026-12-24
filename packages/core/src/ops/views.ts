/** Rows in, read shapes out. One Views lasts for one operation and remembers what it has loaded. */
import type {
  ArrivingLine, BenchFile, Check, FileMeta, Item, ItemBrief, MachineView, Need, Note, Order, PartCounts, ProjectDetail, ProjectSummary, Run,
  Step, StockEvent, Task, Version, WorkshopSettings
} from "../contract/index.js";
import { sieve } from "../rules/match.js";
import { isOnlyWanted, judgeNeeds, onShelves } from "../rules/readiness.js";
import type { Readiness, Shelf } from "../rules/readiness.js";
import { movedSinceCount, standing, stockStatus } from "../rules/stock.js";
import { minutesOf } from "../rules/time.js";
import { convert, tidy } from "../rules/units.js";
import { sameNameKey } from "../rules/words.js";
import { NEWEST_FIRST } from "../store/store.js";
import type { Store } from "../store/store.js";
import { guessAmong } from "./resolve.js";
import type {
  CheckRow, FileRow, ItemRow, NeedRow, NoteRow, OrderRow, ProjectRow, RunRow, StepRow, StockEventRow, TaskRow, VersionRow
} from "../store/tables.js";

export const DEFAULT_SETTINGS: WorkshopSettings = { name: "My workshop", about: null, currency: "EUR", autoUseMaterial: true };

export function readSettings(store: Store): WorkshopSettings {
  return { ...DEFAULT_SETTINGS, ...store.getSetting<Partial<WorkshopSettings>>("workshop") };
}

interface AnalysisRow {
  sha256: string;
  status: string;
  meta: string;
  hasThumb: number;
  viewable: number;
}

type Section = "parts" | "tasks" | "checks" | "steps" | "versions" | "runs" | "files" | "notes" | "orders";

export class Views {
  readonly store: Store;
  #items: Map<string, ItemRow> | undefined;
  #projects: Map<string, ProjectRow> | undefined;
  #held: Map<string, { projectId: string; amount: number }[]> | undefined;
  #sinceCount: Map<string, number> | undefined;
  #lastTaken: Map<string, StockEventRow> | undefined;
  #currency: string | undefined;
  #openOrders: OrderRow[] | undefined;
  #arriving: ArrivingLine[] | undefined;
  #coming: Map<string, Map<string | null, number>> | undefined;
  #found = new Map<string, Map<string, Readiness>>();
  #wentInto = new Map<string, Map<string | null, Map<string, number>>>();
  #analysis = new Map<string, AnalysisRow | null>();
  #onShelves: ((name: string) => ItemRow[]) | undefined;
  #asked: Set<string | null> | undefined;

  constructor(store: Store) {
    this.store = store;
  }

  // ------------------------------------------------------------ lookups

  itemRow(id: string | null | undefined): ItemRow | undefined {
    if (!id) return undefined;
    this.#items ??= new Map(this.store.list("items").map((row) => [row.id, row]));
    return this.#items.get(id);
  }

  projectRow(id: string | null | undefined): ProjectRow | undefined {
    if (!id) return undefined;
    this.#projects ??= new Map(this.store.list("projects").map((row) => [row.id, row]));
    return this.#projects.get(id);
  }

  projectName = (id: string | null | undefined): string | null => this.projectRow(id)?.name ?? null;

  /** What live projects have set aside, per item, in the item's unit. */
  holds(): Map<string, { projectId: string; amount: number }[]> {
    if (this.#held) return this.#held;
    const held = new Map<string, { projectId: string; amount: number }[]>();
    for (const need of this.store.list("needs", { where: `"setAside" > 0 AND "itemId" IS NOT NULL` })) {
      const project = this.projectRow(need.projectId);
      const item = this.itemRow(need.itemId);
      if (!project || project.archivedAt || project.stage === "done" || !item) continue;
      const amount = convert(need.setAside, need.unit, item.unit) ?? 0;
      held.set(item.id, [...(held.get(item.id) ?? []), { projectId: need.projectId, amount }]);
    }
    this.#held = held;
    return held;
  }

  /**
   * What went into each version of a project, in the item's unit: the materials of its runs, except the ones that
   * failed, and what was taken for the project without a run, such as all that was reserved when it was finished.
   */
  #intoVersions(projectId: string): ReadonlyMap<string | null, ReadonlyMap<string, number>> {
    const known = this.#wentInto.get(projectId);
    if (known) return known;
    const into = new Map<string | null, Map<string, number>>();
    const add = (versionId: string | null, itemId: string | null, amount: number | null, unit: string): void => {
      const item = this.itemRow(itemId);
      if (!item) return;
      const used = into.get(versionId) ?? new Map<string, number>();
      into.set(versionId, used.set(item.id, tidy((used.get(item.id) ?? 0) + (convert(amount ?? 0, unit, item.unit) ?? 0))));
    };
    const mine = { params: [projectId] };
    for (const run of this.store.list("runs", { ...mine, where: `"projectId" = ? AND "status" = 'done' AND COALESCE("outcome", '') <> 'failed'` })) for (const use of run.materials) add(run.versionId, use.itemId, use.amount, use.unit);
    const onBench = this.#onBench(projectId);
    for (const event of standing(this.store.list("stock_events", { ...mine, where: `"projectId" = ? AND "runId" IS NULL`, orderBy: "CAST(substr(id, 3) AS INTEGER)" }))) {
      if (event?.kind === "use") add(onBench(event.at), event.itemId, -event.delta, event.unit);
    }
    this.#wentInto.set(projectId, into);
    return into;
  }

  /** Which version was worked on at a time: somebody may have gone back to an older one. Where nobody wrote that down, it is the newest there was. */
  #onBench(projectId: string): (at: string) => string | null {
    const versions = this.versionRows(projectId);
    if (versions.length < 2) return () => versions[0]?.id ?? null;
    const chosen = this.store.db.all<{ at: string; id: string | null }>(
      `SELECT a.at AS at, json_extract(c.value, '$.fields.currentVersionId[1]') AS id FROM activity a, json_each(a.changes) c
       WHERE a.projectId = ? AND instr(a.changes, '"currentVersionId":[') > 0 AND json_extract(c.value, '$.id') = ? AND json_extract(c.value, '$.fields.currentVersionId') IS NOT NULL ORDER BY a.n, c.key`,
      [projectId, projectId]
    );
    return (at) => {
      const id = chosen.findLast((change) => change.at <= at)?.id;
      return (versions.find((version) => version.id === id) ?? versions.findLast((version) => version.createdAt <= at) ?? versions[0]!).id;
    };
  }

  #usedIn(projectId: string): ReadonlyMap<string, number> {
    return this.#intoVersions(projectId).get(this.projectRow(projectId)?.currentVersionId ?? null) ?? new Map<string, number>();
  }

  openOrders(): OrderRow[] {
    this.#openOrders ??= this.store.list("orders", { where: `"status" IN ('ordered', 'shipped')`, orderBy: `"expectedAt" IS NULL, "expectedAt", "createdAt"` });
    return this.#openOrders;
  }

  setAside(itemId: string): number {
    return tidy((this.holds().get(itemId) ?? []).reduce((sum, hold) => sum + hold.amount, 0));
  }

  /** What each project keeps of an item. First come, first served: together they never keep more than there is. */
  kept(itemId: string): Map<string, number> {
    const kept = new Map<string, number>();
    let left = this.itemRow(itemId)?.quantity ?? Infinity;
    for (const { projectId, amount } of this.holds().get(itemId) ?? []) {
      const share = Math.min(left, amount);
      left -= share;
      kept.set(projectId, tidy((kept.get(projectId) ?? 0) + share));
    }
    return kept;
  }

  /** What is still to come, line by line. */
  arriving(): ArrivingLine[] {
    this.#arriving ??= this.openOrders().flatMap((order) => this.order(order).lines.filter((line) => line.quantity > line.received).map((line) => ({
      orderId: order.id, supplier: order.supplier, status: order.status, expectedAt: order.expectedAt, name: line.name, itemId: line.itemId, needId: line.needId,
      projectId: line.projectId, projectName: line.projectName, quantity: tidy(line.quantity - line.received), unit: line.unit
    })));
    return this.#arriving;
  }

  /** Still to arrive for an item, in its own unit, by the parts-list line it was ordered for. */
  #comingFor(itemId: string): ReadonlyMap<string | null, number> {
    if (!this.#coming) {
      this.#coming = new Map();
      for (const line of this.arriving()) {
        const item = this.itemRow(line.itemId);
        if (!item) continue;
        const lines = this.#coming.get(item.id) ?? new Map<string | null, number>();
        lines.set(line.needId, tidy((lines.get(line.needId) ?? 0) + (convert(line.quantity, line.unit, item.unit) ?? 0)));
        this.#coming.set(item.id, lines);
      }
    }
    return this.#coming.get(itemId) ?? new Map<string | null, number>();
  }

  /** Still to arrive for this item, in its own unit. */
  onOrder(itemId: string): number {
    return tidy([...this.#comingFor(itemId).values()].reduce((sum, amount) => sum + amount, 0));
  }

  /** The part of that which the lines it was ordered for do not need, so others may count on it. `found` is what the shelves have when projects share. */
  spare(itemId: string, found?: ReadonlyMap<string, Readiness>): number {
    let spare = 0;
    for (const [needId, amount] of this.#comingFor(itemId)) {
      const need = this.store.get("needs", needId);
      const missing = need ? convert(missingOf(need, found?.get(need.id) ?? this.#foundFor(need)), need.unit, this.itemRow(itemId)!.unit) : 0;
      spare += Math.max(0, amount - (missing ?? amount));
    }
    return tidy(spare);
  }

  /** What the shelves have for a part, before anything on its way. Undefined when its project needs nothing any more. */
  #foundFor(need: NeedRow): Readiness | undefined {
    const project = this.projectRow(need.projectId);
    if (!project || project.archivedAt || project.stage === "done") return undefined;
    const found = this.#found.get(project.id) ?? onShelves(this.needRows(project.id), this.shelf);
    this.#found.set(project.id, found);
    return found.get(need.id);
  }

  shelf: Shelf = {
    item: (id) => this.itemRow(id),
    heldElsewhere: (itemId, projectId) => [...this.kept(itemId)].reduce((sum, [holder, amount]) => (holder === projectId ? sum : sum + amount), 0),
    usedHere: (itemId, projectId) => this.#usedIn(projectId).get(itemId) ?? 0,
    usedBefore: (itemId, projectId) => this.#usedBefore(itemId, projectId),
    incoming: (itemId) => this.spare(itemId),
    incomingFor: (needId) => {
      const need = this.store.get("needs", needId);
      return need ? this.arriving().reduce((sum, line) => (line.needId === needId ? sum + (convert(line.quantity, line.unit, need.unit) ?? 0) : sum), 0) : 0;
    },
    incomingToLend: (need) => this.arriving().reduce((sum, line) => {
      const other = this.store.get("needs", line.needId);
      if (line.needId === need.id || other?.reusable === false) return sum;
      const same = line.itemId ? [need.itemId, ...need.alternativeIds].includes(line.itemId) : other !== undefined && toolKey(other) === toolKey(need);
      return same ? sum + (convert(line.quantity, line.unit, need.unit) ?? 0) : sum;
    }, 0)
  };

  // ------------------------------------------------------------ stock

  itemBrief(row: ItemRow): ItemBrief {
    const held = this.setAside(row.id);
    return {
      id: row.id, name: row.name, kind: row.kind, category: row.category, quantity: row.quantity, unit: row.unit, level: row.level,
      confidence: row.confidence, countedAt: row.countedAt, sinceCount: this.#changedSinceCount(row.id), status: isOnlyWanted(row) && this.onOrder(row.id) <= 0 ? "wanted" : stockStatus(row, this.onOrder(row.id)),
      available: row.quantity === null ? null : tidy(Math.max(0, row.quantity - held)), builtInto: this.#builtInto(row),
      location: row.location, photoId: row.photoIds[0] ?? null
    };
  }

  /** Low or all gone, with nothing on its way. What was built into a project is where it belongs. */
  isLow(row: ItemRow): boolean {
    const { status, builtInto } = this.itemBrief(row);
    return row.kind !== "machine" && (status === "low" || status === "out") && builtInto === null && this.onOrder(row.id) <= 0;
  }

  /** The project that has the last ones. An empty spool is empty wherever it went, and whoever set a warning wants to have some here. */
  #builtInto(row: ItemRow): string | null {
    if (row.quantity !== 0 || row.kind !== "part" || row.lowAt !== null) return null;
    this.#lastTaken ??= new Map(standing(this.store.list("stock_events", { where: `"itemId" IN (SELECT "id" FROM items WHERE "quantity" = 0)`, orderBy: "CAST(substr(id, 3) AS INTEGER)" }))
      .flatMap((event) => (event && event.delta < 0 ? [[event.itemId, event]] : [])));
    const last = this.#lastTaken.get(row.id);
    if (last?.kind !== "use" || !last.projectId) return null;
    return [...this.#intoVersions(last.projectId).values()].some((used) => used.has(row.id)) ? this.projectName(last.projectId) : null;
  }

  /** What came or went since the count, in the unit the item has now. It may have been kept in another one at the time. */
  #changedSinceCount(itemId: string): number {
    if (!this.#sinceCount) {
      // Read in one go, because a list shows many items at once.
      const events = this.store.db.all<Pick<StockEventRow, "id" | "itemId" | "at" | "kind" | "delta" | "unit" | "reverses"> & { countedAt: string; unitNow: string }>(
        `SELECT e.id, e.itemId, e.at, e.kind, e.delta, e.unit, e.reverses, i.countedAt AS countedAt, i.unit AS unitNow FROM stock_events e JOIN items i ON i.id = e.itemId
         WHERE e.deletedAt IS NULL AND i.countedAt IS NOT NULL ORDER BY CAST(substr(e.id, 3) AS INTEGER)`
      );
      this.#sinceCount = new Map([...Map.groupBy(events, (event) => event.itemId)].map(([id, own]) => [id, movedSinceCount({ countedAt: own[0]!.countedAt, unit: own[0]!.unitNow }, own)]));
    }
    return this.#sinceCount.get(itemId) ?? 0;
  }

  item(row: ItemRow): Item {
    return {
      ...this.itemBrief(row), rev: row.rev, createdAt: row.createdAt, updatedAt: row.updatedAt,
      setAside: this.setAside(row.id), onOrder: this.onOrder(row.id), lowAt: row.lowAt, want: row.want, brand: row.brand,
      model: row.model, specs: row.specs, tags: row.tags, notes: row.notes, url: row.url, supplier: row.supplier, unitCost: row.unitCost,
      currency: row.currency ?? (row.unitCost === null ? null : (this.#currency ??= readSettings(this.store).currency)), photoIds: row.photoIds, machine: row.machine, archivedAt: row.archivedAt
    };
  }

  stockEvent(row: StockEventRow): StockEvent {
    return {
      id: row.id, itemId: row.itemId, at: row.at, kind: row.kind, delta: row.delta, after: row.after, unit: row.unit, reason: row.reason,
      projectId: row.projectId, runId: row.runId, orderId: row.orderId, actor: row.actor
    };
  }

  // ------------------------------------------------------------ projects

  needRows(projectId: string): NeedRow[] {
    return this.store.list("needs", { where: `"projectId" = ?`, params: [projectId], orderBy: `"position", "createdAt"` });
  }

  needs(projectId: string, rows = this.needRows(projectId)): Need[] {
    const judged = judgeNeeds(rows, this.shelf, this.projectRow(projectId)?.stage === "done");
    return rows.map((row) => this.need(row, judged.get(row.id)!));
  }

  /** How many of a part still have to go in, in its own unit. More than that is not worth keeping from others. */
  stillToUse(need: NeedRow): number {
    if (![need.itemId, ...need.alternativeIds].some((id) => id && this.shelf.usedHere(id, need.projectId) > 0)) return need.quantity;
    const rows = this.needRows(need.projectId).map((row) => (row.id === need.id ? need : row));
    return tidy(need.quantity - onShelves(rows, this.shelf).get(need.id)!.used);
  }

  need(row: NeedRow, { state, because, short, used, itemId, wentInto }: Readiness): Need {
    const linked = this.itemRow(row.itemId);
    const meant = this.itemRow(itemId);
    return {
      id: row.id, rev: row.rev, createdAt: row.createdAt, updatedAt: row.updatedAt, projectId: row.projectId, name: row.name,
      quantity: row.quantity, unit: row.unit, spec: row.spec, itemId: linked ? row.itemId : null, item: linked ? this.itemBrief(linked) : null,
      alternatives: row.alternativeIds.flatMap((id) => {
        const item = this.itemRow(id);
        return item ? [this.itemBrief(item)] : [];
      }),
      optional: row.optional, reusable: row.reusable, make: row.make, setAside: row.setAside, undecided: row.undecided, decided: row.decided, state, because, use: meant ? this.itemBrief(meant) : null,
      maybe: state === "buy" || state === "make" ? this.#maybe(row) : null, short, used,
      wentInto: wentInto ?? null,
      offers: row.offers, note: row.note, position: row.position
    };
  }

  /** What is on a shelf under nearly the name of a part that is missing. */
  #maybe(row: NeedRow): ItemBrief | null {
    // Every missing part asks this of everything in stock, so the shelves are sorted by words once.
    this.#onShelves ??= sieve(this.store.list("items", { where: `"archivedAt" IS NULL AND "kind" <> 'machine'` }).filter(isThere), (item) => [item.name, item.brand, item.model].filter(Boolean).join(" "));
    const guess = guessAmong(row.name, this.#onShelves(row.name).filter((item) => item.id !== row.itemId && !row.alternativeIds.includes(item.id)));
    return guess ? this.itemBrief(guess.item) : null;
  }

  /** Parts of a project that wait for the person to choose, unless a question already asks. An idea does not press, and a finished project needs nothing. */
  decisions(row: ProjectRow, needs: readonly Pick<NeedRow, "id" | "name" | "undecided">[] = this.needRows(row.id)): { id: string; name: string; undecided: string }[] {
    if (row.archivedAt || row.stage === "idea" || row.stage === "done") return [];
    this.#asked ??= new Set(this.store.list("tasks", { where: `"status" = 'open' AND "needId" IS NOT NULL` }).map((task) => task.needId));
    return needs.flatMap(({ id, name, undecided }) => (undecided && !this.#asked!.has(id) ? [{ id, name, undecided }] : []));
  }

  static count(needs: readonly Need[]): PartCounts {
    const counts: PartCounts = { total: 0, have: 0, check: 0, ordered: 0, make: 0, buy: 0, decide: 0 };
    for (const need of needs) {
      if (need.optional) continue;
      counts.total += 1;
      counts[need.state] += 1;
    }
    return counts;
  }

  version(row: VersionRow, currentId: string | null): Version {
    return {
      id: row.id, rev: row.rev, createdAt: row.createdAt, updatedAt: row.updatedAt, projectId: row.projectId, number: row.number, label: row.label,
      changes: row.changes, why: row.why, verdict: row.verdict, learned: row.learned, isCurrent: row.id === currentId, partsSnapshot: row.partsSnapshot
    };
  }

  versionRows(projectId: string): VersionRow[] {
    return this.store.list("versions", { where: `"projectId" = ?`, params: [projectId], orderBy: `"number"` });
  }

  taskRows(projectId: string): TaskRow[] {
    return this.store.list("tasks", { where: `"projectId" = ?`, params: [projectId], orderBy: `"status" <> 'open', "position", "createdAt"` });
  }

  /** The latest version before the current one that this item went into. */
  #usedBefore(itemId: string, projectId: string): string | null {
    const into = this.#intoVersions(projectId);
    const versions = this.versionRows(projectId);
    const at = versions.findIndex((version) => version.id === this.projectRow(projectId)?.currentVersionId);
    return versions.slice(0, Math.max(0, at)).findLast((version) => into.get(version.id)?.has(itemId))?.label ?? null;
  }

  /** Something that says how the project stands changed after somebody wrote it down. */
  #movedSince(projectId: string, at: string | null): boolean {
    if (!at) return false;
    return this.store.db.get<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM versions WHERE "projectId" = ?1 AND "deletedAt" IS NULL AND "updatedAt" > ?2)
        + (SELECT COUNT(*) FROM checks WHERE "projectId" = ?1 AND "deletedAt" IS NULL AND "at" > ?2)
        + (SELECT COUNT(*) FROM runs WHERE "projectId" = ?1 AND "deletedAt" IS NULL AND "status" = 'done' AND "updatedAt" > ?2) AS n`,
      [projectId, at]
    )!.n > 0;
  }

  /** Goes up with every change to the project or to one of its lines, removed ones included. */
  projectRev(row: ProjectRow): number {
    return (["needs", "tasks", "checks", "steps"] as const).reduce(
      (sum, table) => sum + (this.store.db.get<{ n: number | null }>(`SELECT SUM("rev") AS n FROM "${table}" WHERE "projectId" = ?`, [row.id])?.n ?? 0),
      row.rev
    );
  }

  projectSummary(row: ProjectRow, needs = this.needs(row.id)): ProjectSummary {
    const versions = this.versionRows(row.id).map(({ id, label, verdict }) => ({ id, label, verdict }));
    const open = this.taskRows(row.id).filter((task) => task.status === "open");
    const next = open[0];
    const last = this.store.db.get<{ at: string | null }>("SELECT MAX(at) AS at FROM activity WHERE projectId = ?", [row.id])?.at;
    return {
      id: row.id, rev: this.projectRev(row), createdAt: row.createdAt, updatedAt: row.updatedAt, slug: row.slug, name: row.name, goal: row.goal, stage: row.stage,
      where: row.standing, whereAt: row.standing ? row.standingAt : null, whereBy: row.standing ? row.standingBy : null,
      whereStale: row.standing !== null && this.#movedSince(row.id, row.standingAt), coverId: row.coverId, currentVersion: versions.find((version) => version.id === row.currentVersionId) ?? null, versions,
      parts: Views.count(needs), next: next ? { id: next.id, title: next.title, who: next.who } : null, openTasks: open.length,
      forYou: open.filter((task) => task.who === "you").length + this.decisions(row, needs).length, tags: row.tags, archivedAt: row.archivedAt,
      lastActivityAt: last && last > row.createdAt ? last : row.updatedAt
    };
  }

  /** Active projects first, most recently touched first. */
  projectSummaries(options: { archived?: boolean } = {}): ProjectSummary[] {
    return this.store
      .list("projects", { where: options.archived ? `"archivedAt" IS NOT NULL` : `"archivedAt" IS NULL` })
      .map((row) => this.projectSummary(row))
      .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  }

  projectDetail(row: ProjectRow, include?: readonly Section[]): ProjectDetail {
    const wants = (section: Section): boolean => !include || include.includes(section);
    const mine = { where: `"projectId" = ?`, params: [row.id] };
    const needs = this.needs(row.id);
    return {
      ...this.projectSummary(row, needs),
      needs: wants("parts") ? needs : [],
      tasks: wants("tasks") ? this.taskRows(row.id).map((task) => this.task(task)) : [],
      checks: wants("checks") ? this.store.list("checks", { ...mine, orderBy: `"position", "createdAt"` }).map((check) => this.check(check)) : [],
      steps: wants("steps") ? this.stepRows(row.id).map((step) => this.step(step)) : [],
      allVersions: wants("versions") ? this.versionRows(row.id).map((version) => this.version(version, row.currentVersionId)) : [],
      runs: wants("runs") ? this.store.list("runs", { ...mine, orderBy: NEWEST_FIRST }).map((run) => this.run(run)) : [],
      files: wants("files") ? this.store.list("files", { ...mine, orderBy: NEWEST_FIRST }).map((file) => this.file(file)) : [],
      notes: wants("notes") ? this.store.list("notes", { ...mine, orderBy: NEWEST_FIRST }).map((note) => this.note(note)) : [],
      orders: wants("orders") ? this.ordersFor(new Set(needs.map((need) => need.id))).map((order) => this.order(order)) : []
    };
  }

  stepRows(projectId: string): StepRow[] {
    return this.store.list("steps", { where: `"projectId" = ?`, params: [projectId], orderBy: `"position", "createdAt"` });
  }

  ordersFor(needIds: ReadonlySet<string>): OrderRow[] {
    return this.store.list("orders", { orderBy: NEWEST_FIRST }).filter((order) => order.lines.some((line) => line.needId && needIds.has(line.needId)));
  }

  step(row: StepRow): Step {
    const { deletedAt: _deleted, ...view } = row;
    return { ...view, fileWarning: this.#fileWarning(row) };
  }

  /** Somebody who follows an old drawing makes the old thing. */
  #fileWarning({ fileId, projectId }: { fileId: string | null; projectId: string | null }): string | null {
    const file = this.store.get("files", fileId);
    if (!file) return null;
    if (file.replacedBy) return `${file.replacedBy} has replaced it`;
    const current = this.projectRow(projectId)?.currentVersionId;
    if (!current || !file.versionId || file.versionId === current || file.projectId !== projectId) return null;
    return `from ${this.store.get("versions", file.versionId)?.label ?? "another version"}, not the current version`;
  }

  check(row: CheckRow): Check {
    const { deletedAt: _deleted, ...view } = row;
    return view;
  }

  task(row: TaskRow): Task {
    const { deletedAt: _deleted, ...view } = row;
    return { ...view, projectName: this.projectName(row.projectId), fileWarning: this.#fileWarning(row) };
  }

  /** Open questions and jobs for the person, leaving out archived projects. What you are busy with comes first, then the oldest. */
  forYou(): Task[] {
    const latest = new Map(this.store.db.all<{ projectId: string; n: number }>("SELECT projectId, MAX(n) AS n FROM activity WHERE projectId IS NOT NULL GROUP BY projectId").map((row) => [row.projectId, row.n]));
    const busy = (task: TaskRow): number => latest.get(task.projectId ?? "") ?? 0;
    return this.store
      .list("tasks", { where: `"status" = 'open' AND "who" = 'you'`, orderBy: `"createdAt", "position"` })
      .filter((task) => !task.projectId || (this.projectRow(task.projectId) !== undefined && !this.projectRow(task.projectId)!.archivedAt))
      .sort((a, b) => busy(b) - busy(a))
      .map((task) => this.task(task));
  }

  // ------------------------------------------------------------ making

  run(row: RunRow): Run {
    const { deletedAt: _deleted, ...view } = row;
    const file = this.store.get("files", row.fileId);
    return {
      ...view,
      projectName: this.projectName(row.projectId),
      versionLabel: this.store.get("versions", row.versionId)?.label ?? null,
      machineName: this.itemRow(row.machineId)?.name ?? null,
      thumbId: row.photoIds[0] ?? (file && this.#analysisOf(file.sha256)?.hasThumb === 1 ? file.id : null)
    };
  }

  machine(row: ItemRow): MachineView {
    const runs = this.store.list("runs", { where: `"machineId" = ?`, params: [row.id], orderBy: `COALESCE("endedAt", "startedAt", "createdAt") DESC` });
    const done = runs.filter((run) => run.status === "done");
    const minutes = done.reduce((sum, run) => sum + (minutesOf(run) ?? 0), 0);
    const current = runs.find((run) => run.status === "running");
    return {
      item: this.item(row),
      machine: row.machine ?? { type: "other", volume: null, loaded: [], problem: null },
      runs: runs.slice(0, 30).map((run) => this.run(run)),
      recipes: runs.filter((run) => run.recipe).map((run) => this.run(run)),
      stats: {
        total: done.length,
        good: done.filter((run) => run.outcome === "good").length,
        usable: done.filter((run) => run.outcome === "usable").length,
        failed: done.filter((run) => run.outcome === "failed").length,
        minutes: Math.round(minutes)
      },
      current: current ? this.run(current) : null
    };
  }

  // ------------------------------------------------------------ the rest

  note(row: NoteRow): Note {
    const { deletedAt: _deleted, ...view } = row;
    return { ...view, projectName: this.projectName(row.projectId) };
  }

  order(row: OrderRow): Order {
    const { deletedAt: _deleted, ...view } = row;
    return {
      ...view,
      lines: row.lines.map((line) => {
        const projectId = this.store.get("needs", line.needId)?.projectId ?? null;
        const item = this.itemRow(line.itemId);
        const countedSince = Boolean(item?.countedAt && row.arrivedAt && item.countedAt >= row.arrivedAt);
        return { ...line, projectId, projectName: this.projectName(projectId), counted: line.received > 0 && (countedSince || (line.counted ?? item?.confidence === "counted")) };
      })
    };
  }

  #analysisOf(sha256: string): AnalysisRow | null {
    const known = this.#analysis.get(sha256);
    if (known !== undefined) return known;
    const row = this.store.db.get<AnalysisRow>("SELECT sha256, status, meta, hasThumb, viewable FROM file_analysis WHERE sha256 = ?", [sha256]) ?? null;
    this.#analysis.set(sha256, row);
    return row;
  }

  file(row: FileRow): BenchFile {
    const { deletedAt: _deleted, ...view } = row;
    const analysis = this.#analysisOf(row.sha256);
    const meta = analysis ? (JSON.parse(analysis.meta) as FileMeta) : {};
    return {
      ...view,
      // A 3MF is only known to be sliced once it has been opened.
      kind: row.kind === "model" && meta.slice && meta.slice.totalMinutes !== null ? "slice" : row.kind,
      meta,
      analysis: (analysis?.status as BenchFile["analysis"] | undefined) ?? "pending",
      hasThumb: analysis?.hasThumb === 1,
      viewable: analysis?.viewable === 1
    };
  }
}

/** Some of it is here, as far as anybody knows. */
const isThere = (item: ItemRow): boolean => (item.quantity === null ? item.level !== "out" : item.quantity > 0);

/** What makes it the same tool for two projects, while neither has a stock item for it. */
export const toolKey = (need: NeedRow): string => [need.name, need.spec, need.decided].map((words) => sameNameKey(words ?? "")).join("|");

/** How much of a part has to come from outside. A part nobody is sure about keeps all that was ordered for it. */
function missingOf(need: NeedRow, found: Readiness | undefined): number {
  if (!found || found.state === "have") return 0;
  return found.state === "buy" || found.state === "make" ? found.short : need.quantity;
}
