/**
 * What is stored. Rows are plain objects; the kernel converts JSON and booleans.
 * A table's `prefix` gives its codes (I-12). `index` says what search can find.
 */
import type {
  Actor, AnswerKind, CheckResult, Confidence, FactBasis, FileKind, ItemKind, Level, MachineInfo, MaterialUse,
  NoteType, Offer, OrderLine, OrderStatus, Outcome, RunProcess, RunStatus, Specs, Stage, StockEventKind, TaskStatus, TaskWho,
  Verdict, Version
} from "../contract/index.js";

export interface BaseRow {
  id: string;
  rev: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ItemRow extends BaseRow {
  name: string;
  kind: ItemKind;
  category: string | null;
  quantity: number | null;
  unit: string;
  level: Level | null;
  confidence: Confidence;
  countedAt: string | null;
  location: string | null;
  lowAt: number | null;
  want: number | null;
  brand: string | null;
  model: string | null;
  specs: Specs;
  tags: string[];
  notes: string | null;
  url: string | null;
  supplier: string | null;
  unitCost: number | null;
  currency: string | null;
  photoIds: string[];
  machine: MachineInfo | null;
  archivedAt: string | null;
}

export interface StockEventRow extends BaseRow {
  itemId: string;
  at: string;
  kind: StockEventKind;
  delta: number;
  before: number | null;
  after: number | null;
  /** Confidence and count date before this event, so it can be reversed exactly. */
  priorConfidence: Confidence;
  priorCountedAt: string | null;
  priorLevel: Level | null;
  unit: string;
  reason: string | null;
  projectId: string | null;
  runId: string | null;
  orderId: string | null;
  /** Which line of the order brought it. Several can bring the same thing. */
  orderLine: string | null;
  /** For a reversal: the event it takes back. */
  reverses?: string | null;
  actor: Actor;
}

export interface ProjectRow extends BaseRow {
  slug: string;
  name: string;
  goal: string | null;
  stage: Stage;
  /** Shown as `where`: the plain-English state of play. */
  standing: string | null;
  /** When and by whom that was written. Null when nobody knows. */
  standingAt: string | null;
  standingBy: Actor | null;
  coverId: string | null;
  currentVersionId: string | null;
  tags: string[];
  archivedAt: string | null;
}

export interface VersionRow extends BaseRow {
  projectId: string;
  number: number;
  label: string;
  changes: string | null;
  why: string | null;
  verdict: Verdict;
  learned: string | null;
  partsSnapshot: Version["partsSnapshot"];
}

export interface NeedRow extends BaseRow {
  projectId: string;
  name: string;
  quantity: number;
  unit: string;
  spec: string | null;
  itemId: string | null;
  alternativeIds: string[];
  optional: boolean;
  reusable: boolean;
  /** Made by the person, never bought. */
  make: boolean;
  setAside: number;
  undecided: string | null;
  decided: string | null;
  offers: Offer[];
  note: string | null;
  position: number;
}

export interface StepRow extends BaseRow {
  projectId: string;
  title: string;
  body: string | null;
  fileId: string | null;
  needIds: string[];
  minutes: number | null;
  done: boolean;
  position: number;
}

export interface CheckRow extends BaseRow {
  projectId: string;
  versionId: string | null;
  name: string;
  expected: string | null;
  measured: string | null;
  result: CheckResult;
  note: string | null;
  at: string | null;
  position: number;
}

export interface TaskRow extends BaseRow {
  projectId: string | null;
  title: string;
  detail: string | null;
  who: TaskWho;
  status: TaskStatus;
  answerKind: AnswerKind;
  options: string[];
  unit: string | null;
  answer: string | null;
  answerFileId: string | null;
  answeredAt: string | null;
  /** Null when nobody answered, or when nobody knows who did. */
  answeredBy: Actor | null;
  fileId: string | null;
  itemId: string | null;
  runId: string | null;
  /** The part that the answer settles. */
  needId: string | null;
  /** The check that the answer decides. */
  checkId: string | null;
  askedBy: Actor;
  position: number;
}

export interface RunRow extends BaseRow {
  projectId: string | null;
  versionId: string | null;
  title: string;
  process: RunProcess;
  machineId: string | null;
  fileId: string | null;
  status: RunStatus;
  copies: number;
  settings: Specs;
  materials: MaterialUse[];
  estimateMinutes: number | null;
  /** How long it really took, when somebody said so. */
  minutes: number | null;
  startedAt: string | null;
  endedAt: string | null;
  outcome: Outcome | null;
  note: string | null;
  problems: string[];
  photoIds: string[];
  recipe: string | null;
  stockTaken: boolean;
}

export interface NoteRow extends BaseRow {
  type: NoteType;
  title: string;
  body: string | null;
  value: string | null;
  unit: string | null;
  basis: FactBasis | null;
  projectId: string | null;
  versionId: string | null;
  itemId: string | null;
  runId: string | null;
  tags: string[];
  supersededBy: string | null;
  author: Actor;
}

export interface OrderRow extends BaseRow {
  supplier: string;
  number: string | null;
  status: OrderStatus;
  orderedAt: string | null;
  expectedAt: string | null;
  arrivedAt: string | null;
  url: string | null;
  trackingUrl: string | null;
  total: number | null;
  shipping: number | null;
  currency: string | null;
  lines: OrderLine[];
  note: string | null;
}

export interface FileRow extends BaseRow {
  name: string;
  kind: FileKind;
  mediaType: string;
  size: number;
  sha256: string;
  projectId: string | null;
  versionId: string | null;
  itemId: string | null;
  runId: string | null;
  note: string | null;
  edition: number;
  replacedBy: string | null;
  author: Actor;
}

export interface Rows {
  items: ItemRow;
  stock_events: StockEventRow;
  projects: ProjectRow;
  versions: VersionRow;
  needs: NeedRow;
  steps: StepRow;
  checks: CheckRow;
  tasks: TaskRow;
  runs: RunRow;
  notes: NoteRow;
  orders: OrderRow;
  files: FileRow;
}

export type TableName = keyof Rows;
type ColumnType = "text" | "int" | "real" | "bool" | "json";
type OwnColumns<K extends TableName> = Exclude<keyof Rows[K], keyof BaseRow>;

export interface TableSpec<K extends TableName> {
  prefix: string;
  columns: Record<OwnColumns<K>, ColumnType>;
  indexes?: OwnColumns<K>[];
  /** Words search can find this row by. Null leaves it out. */
  index?: (row: Rows[K]) => { type: string; title: string; body: (string | number | null | undefined)[]; projectId: string | null } | null;
}

const values = (record: Specs): (string | number)[] => Object.entries(record).flatMap(([key, value]) => [key, value]);

export const TABLES: { [K in TableName]: TableSpec<K> } = {
  items: {
    prefix: "I",
    columns: {
      name: "text", kind: "text", category: "text", quantity: "real", unit: "text", level: "text", confidence: "text",
      countedAt: "text", location: "text", lowAt: "real", want: "real", brand: "text", model: "text", specs: "json",
      tags: "json", notes: "text", url: "text", supplier: "text", unitCost: "real", currency: "text", photoIds: "json",
      machine: "json", archivedAt: "text"
    },
    index: (row) => ({
      type: "item", title: row.name, projectId: null,
      body: [row.brand, row.model, row.category, row.kind, row.location, ...row.tags, ...Object.values(row.specs), row.supplier, row.notes]
    })
  },
  stock_events: {
    prefix: "S",
    columns: {
      itemId: "text", at: "text", kind: "text", delta: "real", before: "real", after: "real", priorConfidence: "text",
      priorCountedAt: "text", priorLevel: "text", unit: "text", reason: "text", projectId: "text", runId: "text",
      orderId: "text", orderLine: "text", reverses: "text", actor: "json"
    },
    indexes: ["itemId", "runId"]
  },
  projects: {
    prefix: "P",
    columns: {
      slug: "text", name: "text", goal: "text", stage: "text", standing: "text", standingAt: "text", standingBy: "json", coverId: "text", currentVersionId: "text",
      tags: "json", archivedAt: "text"
    },
    indexes: ["slug"],
    index: (row) => ({ type: "project", title: row.name, projectId: row.id, body: [row.slug, row.goal, row.standing, ...row.tags] })
  },
  versions: {
    prefix: "V",
    columns: {
      projectId: "text", number: "int", label: "text", changes: "text", why: "text", verdict: "text", learned: "text",
      partsSnapshot: "json"
    },
    indexes: ["projectId"],
    index: (row) => ({ type: "version", title: row.label, projectId: row.projectId, body: [row.changes, row.why, row.learned] })
  },
  needs: {
    prefix: "L",
    columns: {
      projectId: "text", name: "text", quantity: "real", unit: "text", spec: "text", itemId: "text", alternativeIds: "json",
      optional: "bool", reusable: "bool", make: "bool", setAside: "real", undecided: "text", decided: "text", offers: "json", note: "text", position: "int"
    },
    indexes: ["projectId", "itemId"],
    index: (row) => ({ type: "need", title: row.name, projectId: row.projectId, body: [row.spec, row.decided, row.note] })
  },
  steps: {
    prefix: "G",
    columns: {
      projectId: "text", title: "text", body: "text", fileId: "text", needIds: "json", minutes: "real", done: "bool", position: "int"
    },
    indexes: ["projectId"]
  },
  checks: {
    prefix: "C",
    columns: {
      projectId: "text", versionId: "text", name: "text", expected: "text", measured: "text", result: "text", note: "text",
      at: "text", position: "int"
    },
    indexes: ["projectId"]
  },
  tasks: {
    prefix: "T",
    columns: {
      projectId: "text", title: "text", detail: "text", who: "text", status: "text", answerKind: "text", options: "json",
      unit: "text", answer: "text", answerFileId: "text", answeredAt: "text", answeredBy: "json", fileId: "text", itemId: "text", runId: "text", needId: "text", checkId: "text",
      askedBy: "json", position: "int"
    },
    indexes: ["projectId", "status"],
    index: (row) => ({ type: "task", title: row.title, projectId: row.projectId, body: [row.detail, row.answer] })
  },
  runs: {
    prefix: "R",
    columns: {
      projectId: "text", versionId: "text", title: "text", process: "text", machineId: "text", fileId: "text", status: "text",
      copies: "int", settings: "json", materials: "json", estimateMinutes: "real", minutes: "real", startedAt: "text", endedAt: "text",
      outcome: "text", note: "text", problems: "json", photoIds: "json", recipe: "text", stockTaken: "bool"
    },
    indexes: ["projectId", "machineId", "status"],
    index: (row) => ({
      type: "run", title: row.title, projectId: row.projectId,
      body: [row.recipe, row.process, row.outcome, row.note, ...row.problems, ...row.materials.map((use) => use.name), ...values(row.settings)]
    })
  },
  notes: {
    prefix: "N",
    columns: {
      type: "text", title: "text", body: "text", value: "text", unit: "text", basis: "text", projectId: "text",
      versionId: "text", itemId: "text", runId: "text", tags: "json", supersededBy: "text", author: "json"
    },
    indexes: ["projectId", "itemId", "type"],
    index: (row) => ({
      type: "note", title: row.title, projectId: row.projectId, body: [row.type, row.body, row.value, row.unit, ...row.tags]
    })
  },
  orders: {
    prefix: "O",
    columns: {
      supplier: "text", number: "text", status: "text", orderedAt: "text", expectedAt: "text", arrivedAt: "text", url: "text",
      trackingUrl: "text", total: "real", shipping: "real", currency: "text", lines: "json", note: "text"
    },
    indexes: ["status"],
    index: (row) => ({
      type: "order", title: `${row.supplier}${row.number ? ` ${row.number}` : ""}`, projectId: null,
      body: [row.note, ...row.lines.map((line) => line.name)]
    })
  },
  files: {
    prefix: "F",
    columns: {
      name: "text", kind: "text", mediaType: "text", size: "int", sha256: "text", projectId: "text", versionId: "text",
      itemId: "text", runId: "text", note: "text", edition: "int", replacedBy: "text", author: "json"
    },
    indexes: ["projectId", "itemId", "runId", "sha256"],
    index: (row) => ({ type: "file", title: row.name, projectId: row.projectId, body: [row.kind, row.note] })
  }
};

export const TABLE_NAMES = Object.keys(TABLES) as TableName[];

const byPrefix = new Map(TABLE_NAMES.map((table) => [TABLES[table].prefix, table]));

/** The table a code belongs to: "I-12" is in items. */
export function tableOf(id: string): TableName | undefined {
  const match = /^([A-Z])-\d+$/u.exec(id);
  return match ? byPrefix.get(match[1]!) : undefined;
}

/** Tidies a typed code: "i12" and "I 12" both mean I-12. Returns null when it is not a code. */
export function asCode(value: string): string | null {
  const match = /^([a-z])\s*(?:-\s*)?(\d{1,12})$/iu.exec(value.trim());
  if (!match) return null;
  const letter = match[1]!.toUpperCase();
  return byPrefix.has(letter) || letter === "A" ? `${letter}-${Number(match[2])}` : null;
}
