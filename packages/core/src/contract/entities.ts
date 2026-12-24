/**
 * What BenchLedger knows about, as every surface sees it.
 *
 * These are read shapes ("views"): computed fields are included so that no
 * client has to re-derive a rule. Dates are ISO strings. IDs are short codes
 * such as I-12 that a person can say, type, or write on label tape.
 */

export const ITEM_KINDS = ["part", "material", "consumable", "tool", "machine"] as const;
export const CONFIDENCES = ["counted", "estimated", "unverified"] as const;
export const LEVELS = ["plenty", "low", "out"] as const;
/** "wanted" was never here: it is only on the shopping list. */
export const STOCK_STATUSES = ["in_stock", "low", "out", "on_order", "wanted", "unknown"] as const;
export const MACHINE_TYPES = ["3d_printer", "cnc", "laser", "electronics", "sewing", "other"] as const;
export const STAGES = ["idea", "design", "source", "make", "test", "done"] as const;
export const VERDICTS = ["untested", "works", "needs_work", "failed"] as const;
export const NEED_STATES = ["have", "check", "ordered", "make", "buy", "decide"] as const;
export const RUN_PROCESSES = ["print", "mill", "laser", "solder", "assemble", "flash", "other"] as const;
export const RUN_STATUSES = ["planned", "running", "done", "cancelled"] as const;
export const OUTCOMES = ["good", "usable", "failed"] as const;
export const CHECK_RESULTS = ["pending", "pass", "fail"] as const;
export const NOTE_TYPES = ["note", "decision", "fact", "lesson", "problem"] as const;
export const FACT_BASES = ["measured", "told", "spec", "assumed"] as const;
export const TASK_WHO = ["you", "agent"] as const;
export const TASK_STATUSES = ["open", "done", "dropped"] as const;
export const ANSWER_KINDS = ["done", "confirm", "choice", "number", "text", "photo"] as const;
export const ORDER_STATUSES = ["ordered", "shipped", "arrived", "cancelled"] as const;
export const FILE_KINDS = ["model", "slice", "gcode", "board", "firmware", "drawing", "image", "document", "code", "other"] as const;
export const STOCK_EVENT_KINDS = ["count", "estimate", "add", "use", "receive", "return", "lost", "reversal"] as const;

export type ItemKind = (typeof ITEM_KINDS)[number];
export type Confidence = (typeof CONFIDENCES)[number];
export type Level = (typeof LEVELS)[number];
export type StockStatus = (typeof STOCK_STATUSES)[number];
export type MachineType = (typeof MACHINE_TYPES)[number];
export type Stage = (typeof STAGES)[number];
export type Verdict = (typeof VERDICTS)[number];
export type NeedState = (typeof NEED_STATES)[number];
export type RunProcess = (typeof RUN_PROCESSES)[number];
export type RunStatus = (typeof RUN_STATUSES)[number];
export type Outcome = (typeof OUTCOMES)[number];
export type CheckResult = (typeof CHECK_RESULTS)[number];
export type NoteType = (typeof NOTE_TYPES)[number];
export type FactBasis = (typeof FACT_BASES)[number];
export type TaskWho = (typeof TASK_WHO)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type AnswerKind = (typeof ANSWER_KINDS)[number];
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type FileKind = (typeof FILE_KINDS)[number];
export type StockEventKind = (typeof STOCK_EVENT_KINDS)[number];

export type Specs = Record<string, string | number>;

/** Who did something. `name` is what people recognise: "You", "Claude Code". */
export interface Actor {
  kind: "person" | "agent" | "system";
  name: string;
}

interface Row {
  id: string;
  /** Goes up by one on every change. Send it back as `ifRev` to avoid overwriting someone else. */
  rev: number;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------- stock

export interface LoadedSlot {
  /** "AMS 1", "Left nozzle", "Spindle". */
  slot: string;
  itemId: string | null;
  label: string;
  /** CSS hex colour when known, for the swatch. */
  color: string | null;
}

export interface MachineInfo {
  type: MachineType;
  /** Usable volume in millimetres. */
  volume: { x: number; y: number; z: number } | null;
  loaded: LoadedSlot[];
  /** Free text such as "Nozzle clogged, waiting for a new one". Null means ready. */
  problem: string | null;
}

export interface ItemBrief {
  id: string;
  name: string;
  kind: ItemKind;
  category: string | null;
  quantity: number | null;
  unit: string;
  level: Level | null;
  confidence: Confidence;
  countedAt: string | null;
  /** How much came (above zero) or was used (below zero) since that count. */
  sinceCount: number;
  status: StockStatus;
  /** On hand minus what projects have set aside. Null when never counted. */
  available: number | null;
  /** Set when none are left because they were built into a project, and nobody asked to be warned: "Plant waterer". It has not run out then. */
  builtInto: string | null;
  location: string | null;
  photoId: string | null;
}

export interface Item extends ItemBrief, Row {
  setAside: number;
  onOrder: number;
  lowAt: number | null;
  /** How many the maker wants to buy. Puts the item on the shopping list. */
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

export interface StockEvent {
  id: string;
  itemId: string;
  at: string;
  kind: StockEventKind;
  /** Change in quantity. For a count or an estimate, the difference it revealed. */
  delta: number;
  after: number | null;
  unit: string;
  reason: string | null;
  projectId: string | null;
  runId: string | null;
  orderId: string | null;
  actor: Actor;
}

// ---------------------------------------------------------------- projects

export interface VersionBrief {
  id: string;
  label: string;
  verdict: Verdict;
}

export interface Version extends VersionBrief, Row {
  projectId: string;
  number: number;
  /** What is different from the version before. */
  changes: string | null;
  why: string | null;
  /** What the verdict is based on. */
  learned: string | null;
  isCurrent: boolean;
  /** The parts list as it stood when the next version began. */
  partsSnapshot: { name: string; quantity: number; unit: string; itemId: string | null }[] | null;
}

export interface PartCounts {
  total: number;
  have: number;
  check: number;
  ordered: number;
  /** Still to be made by the person: printed, cut, built. */
  make: number;
  buy: number;
  decide: number;
}

export interface ProjectSummary extends Row {
  slug: string;
  name: string;
  goal: string | null;
  stage: Stage;
  /** Where things stand, in a sentence or two. Written for whoever picks this up next. */
  where: string | null;
  whereAt: string | null;
  whereBy: Actor | null;
  /** True when a version, a check or a run changed after it was written. */
  whereStale: boolean;
  coverId: string | null;
  currentVersion: VersionBrief | null;
  versions: VersionBrief[];
  parts: PartCounts;
  /** The next open task, if any. */
  next: { id: string; title: string; who: TaskWho } | null;
  openTasks: number;
  /** What waits for the person: open tasks and questions, and parts nobody has chosen yet. */
  forYou: number;
  tags: string[];
  archivedAt: string | null;
  lastActivityAt: string;
}

export interface Offer {
  id: string;
  supplier: string;
  url: string | null;
  price: number | null;
  currency: string | null;
  packSize: number;
  shipping: number | null;
  seenAt: string;
  chosen: boolean;
}

/** One line of a project's parts list. */
export interface Need extends Row {
  projectId: string;
  name: string;
  quantity: number;
  unit: string;
  spec: string | null;
  itemId: string | null;
  item: ItemBrief | null;
  /** Other stock items that would do. */
  alternatives: ItemBrief[];
  optional: boolean;
  /** A tool or jig: needed, but not used up. */
  reusable: boolean;
  /** The person prints, cuts or builds this one, so it is never bought. */
  make: boolean;
  setAside: number;
  /** What must be decided before this can be bought or used. */
  undecided: string | null;
  /** What was chosen, in the words of whoever decided: "SCD41, about 38 EUR". Tells apart what the name does not. */
  decided: string | null;
  state: NeedState;
  /** Why it has that state, in plain words. */
  because: string;
  /** The stock item that verdict is about: the linked one, or a stand-in that would do. */
  use: ItemBrief | null;
  /** Something in stock that is, or may be, this very part under another name. Only a person can say, so it is never linked by itself. */
  maybe: ItemBrief | null;
  /** How many still have to be found, in `unit`. */
  short: number;
  /** How many are in this version already, in `unit`. */
  used: number;
  /** The earlier version it is built into, when that is why there is none left: "v3". */
  wentInto: string | null;
  offers: Offer[];
  note: string | null;
  position: number;
}

export interface Step extends Row {
  projectId: string;
  title: string;
  /** Markdown. */
  body: string | null;
  fileId: string | null;
  /** Why the file may show something old: "from v1, not the current version". Null when it is up to date. */
  fileWarning: string | null;
  needIds: string[];
  minutes: number | null;
  done: boolean;
  position: number;
}

export interface Check extends Row {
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

export interface Task extends Row {
  projectId: string | null;
  projectName: string | null;
  title: string;
  detail: string | null;
  who: TaskWho;
  status: TaskStatus;
  /** What closes the task: just doing it, or an answer of this kind. */
  answerKind: AnswerKind;
  options: string[];
  unit: string | null;
  answer: string | null;
  answerFileId: string | null;
  answeredAt: string | null;
  /** Who gave the answer or finished it. An assistant here passed on what the person said. Null when nobody did, or nobody knows. */
  answeredBy: Actor | null;
  fileId: string | null;
  /** Why the file may show something old: "from v1, not the current version". Null when it is up to date. */
  fileWarning: string | null;
  itemId: string | null;
  runId: string | null;
  /** The parts-list line the answer settles. */
  needId: string | null;
  /** The check that a yes passes and a no fails. */
  checkId: string | null;
  askedBy: Actor;
  position: number;
}

// ---------------------------------------------------------------- making

export interface MaterialUse {
  itemId: string | null;
  name: string;
  amount: number | null;
  unit: string;
}

export interface Run extends Row {
  projectId: string | null;
  projectName: string | null;
  versionId: string | null;
  versionLabel: string | null;
  title: string;
  process: RunProcess;
  machineId: string | null;
  machineName: string | null;
  fileId: string | null;
  status: RunStatus;
  copies: number;
  settings: Specs;
  materials: MaterialUse[];
  estimateMinutes: number | null;
  /** How long it really took, when somebody said so. Counts for more than the start and end times. */
  minutes: number | null;
  /** A full time in UTC, or a plain day when nobody knows the time. A plain day says nothing about how long it took. */
  startedAt: string | null;
  endedAt: string | null;
  outcome: Outcome | null;
  /** What happened, what to change next time. */
  note: string | null;
  /** Short reasons such as "warping", "stringing", "chatter". */
  problems: string[];
  photoIds: string[];
  thumbId: string | null;
  /** Named settings worth reusing on this machine with this material. */
  recipe: string | null;
  /** True once material use has been taken out of stock. */
  stockTaken: boolean;
}

export interface Note extends Row {
  type: NoteType;
  title: string;
  body: string | null;
  /** For facts: the value as written, e.g. "42.4". */
  value: string | null;
  unit: string | null;
  basis: FactBasis | null;
  projectId: string | null;
  projectName: string | null;
  versionId: string | null;
  itemId: string | null;
  runId: string | null;
  tags: string[];
  /** Replaced by a newer note. Kept for the record and hidden by default. */
  supersededBy: string | null;
  author: Actor;
}

// ---------------------------------------------------------------- buying

export interface OrderLine {
  id: string;
  name: string;
  itemId: string | null;
  needId: string | null;
  /** Units ordered, in `unit` (packs already multiplied out). */
  quantity: number;
  unit: string;
  received: number;
  /** For the whole line. */
  price: number | null;
  /** True once somebody has looked at what came. */
  counted?: boolean;
}

/** A line as it is read, with the project it is for. */
export interface OrderLineView extends OrderLine {
  projectId: string | null;
  projectName: string | null;
  counted: boolean;
}

/** What is still to come on one line of an open order. */
export interface ArrivingLine {
  orderId: string;
  supplier: string;
  status: OrderStatus;
  expectedAt: string | null;
  name: string;
  itemId: string | null;
  needId: string | null;
  projectId: string | null;
  projectName: string | null;
  quantity: number;
  unit: string;
}

export interface Order extends Row {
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
  lines: OrderLineView[];
  note: string | null;
}

export interface ToBuy {
  /** Stable key: the need or item code. */
  id: string;
  name: string;
  /** Null when it is low and nobody said how much to buy. */
  quantity: number | null;
  /** For what is low: as many as were bought last time, or enough to have twice what the warning asks for. Null when nothing tells. */
  suggested: number | null;
  unit: string;
  spec: string | null;
  item: ItemBrief | null;
  projectId: string | null;
  projectName: string | null;
  reason: "project" | "wanted" | "low";
  /** Set when the project itself has enough but not together with the others, or when something is still open. */
  because: string | null;
  /** What was chosen for this part. In the shop it says which one to take. */
  decided: string | null;
  /** Something in stock that may be this very thing under another name. */
  maybe: ItemBrief | null;
  offers: Offer[];
  url: string | null;
  supplier: string | null;
  /** What one of it cost, as written down with the stock item. */
  unitCost: number | null;
  currency: string | null;
}

// ---------------------------------------------------------------- files

export interface SliceFilament {
  type: string | null;
  color: string | null;
  grams: number | null;
  meters: number | null;
}

export interface SlicePlate {
  index: number;
  name: string | null;
  minutes: number | null;
  grams: number | null;
  filaments: SliceFilament[];
  objects: string[];
}

/** What we could read out of a file. Every field is optional because files vary. */
export interface FileMeta {
  model?: {
    format: string;
    parts: number;
    triangles: number;
    /** Overall size in millimetres. */
    size: { x: number; y: number; z: number };
    volumeCm3?: number | null;
    partNames?: string[];
    warnings?: string[];
  };
  slice?: {
    slicer: string | null;
    printer: string | null;
    nozzle: string | null;
    layerHeight: number | null;
    plateType: string | null;
    material: string | null;
    supports: boolean | null;
    totalMinutes: number | null;
    totalGrams: number | null;
    totalMeters: number | null;
    plates: SlicePlate[];
    settings: Specs;
  };
  board?: {
    size: { x: number; y: number } | null;
    thicknessMm: number | null;
    footprints: number;
    holes: number;
    components: { reference: string; value: string | null; side: string }[];
    warnings?: string[];
  };
  image?: { width: number; height: number };
  text?: { lines: number };
  error?: string;
}

export interface BenchFile extends Row {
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
  /** 1 for the first upload of this name in this place, then 2, 3... */
  edition: number;
  /** The newest edition's ID when this one has been replaced. */
  replacedBy: string | null;
  meta: FileMeta;
  analysis: "pending" | "ready" | "none" | "failed";
  hasThumb: boolean;
  /** True when the 3D viewer can open it. */
  viewable: boolean;
  author: Actor;
}

// ---------------------------------------------------------------- activity

export interface Activity {
  id: string;
  at: string;
  actor: Actor;
  op: string;
  /** "Logged print R-31, Globe top half: good". */
  summary: string;
  projectId: string | null;
  projectName: string | null;
  /** Codes touched, most important first. */
  refs: string[];
  /** True when it can be offered for undo. Taking something back is not, but doing it again is. */
  undoable: boolean;
  undoneAt: string | null;
}

// ---------------------------------------------------------------- composites

export interface ProjectDetail extends ProjectSummary {
  needs: Need[];
  tasks: Task[];
  checks: Check[];
  steps: Step[];
  allVersions: Version[];
  runs: Run[];
  files: BenchFile[];
  notes: Note[];
  orders: Order[];
}

export interface MachineView {
  item: Item;
  machine: MachineInfo;
  runs: Run[];
  recipes: Run[];
  stats: { total: number; good: number; usable: number; failed: number; minutes: number };
  current: Run | null;
}

export interface WorkshopOverview {
  workshop: { name: string; about: string | null; currency: string; empty: boolean };
  counts: { items: number; projects: number; runs: number; lessons: number };
  machines: { id: string; name: string; type: MachineType; volume: MachineInfo["volume"]; loaded: LoadedSlot[]; problem: string | null; busyWith: string | null }[];
  projects: ProjectSummary[];
  /** Questions and jobs waiting for the person. */
  forYou: Task[];
  /** Recently answered by the person, newest first. */
  answered: Task[];
  /** Parts nobody has chosen yet, unless a question in `forYou` already asks. */
  toDecide: { needId: string; name: string; undecided: string; projectId: string; projectName: string }[];
  runs: Run[];
  arriving: Order[];
  /** Parcels that are here, with something in them nobody has counted. */
  uncounted: Order[];
  low: ItemBrief[];
  lessons: Note[];
  recent: Activity[];
}

export interface SearchHit {
  id: string;
  type: "item" | "project" | "version" | "run" | "note" | "order" | "file" | "task" | "need";
  title: string;
  snippet: string;
  /** One line that tells a person what it is: "84 pcs, Drawer 1", "Needed for Bike light mount". */
  about: string | null;
  projectId: string | null;
}

/** A place in the workshop, with how many things live there. */
export interface PlaceHit {
  name: string;
  count: number;
}

/** The answer to one find_stock query. */
export interface StockResult {
  query: string | null;
  items: Item[];
  total: number;
  /** True when nothing has every word of the query, so these are only the closest. */
  partial: boolean;
  /** What is on its way, also when it was never in stock. */
  onOrder: ArrivingLine[];
}

export interface ItemDetail {
  item: Item;
  /** How many to buy again, going by the last time. Null when nothing tells. */
  suggested: number | null;
  events: StockEvent[];
  usedIn: { projectId: string; projectName: string; need: Need }[];
  runs: Run[];
  orders: Order[];
  notes: Note[];
  files: BenchFile[];
}

export interface Shopping {
  toBuy: ToBuy[];
  /** Parts nobody has chosen yet. `because` is the open question. */
  toDecide: ToBuy[];
  open: Order[];
  recent: Order[];
}

export interface Recall {
  /** Runs kept as named recipes, best match first. */
  recipes: Run[];
  runs: Run[];
  lessons: Note[];
  /** What versions taught, as written with their verdict. */
  learned: Learned[];
  /** Sizes and limits on record that a question in words may be about. */
  dimensions: KnownDimension[];
}

export interface Learned extends VersionBrief {
  projectId: string;
  projectName: string | null;
  learned: string;
}

/** From a fact, the specs of a stock item, or a line of a parts list. */
export interface KnownDimension {
  id: string;
  name: string;
  value: string;
  basis: FactBasis | null;
  projectId: string | null;
  projectName: string | null;
}

/** One change, with what it did to each record. */
export interface ActivityDetail extends Activity {
  changes: string[];
}

export interface FileContent {
  file: BenchFile;
  /** Present for text files, up to the requested limit. */
  text: string | null;
  truncated: boolean;
}

export interface WorkshopSettings {
  name: string;
  /** Standing context for every assistant: preferences, safety rules, how you like to work. */
  about: string | null;
  currency: string;
  /** Take material out of stock automatically when a run finishes. */
  autoUseMaterial: boolean;
}
