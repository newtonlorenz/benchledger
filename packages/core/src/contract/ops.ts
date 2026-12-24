/**
 * Every operation BenchLedger has, defined once.
 *
 * HTTP routes, the OpenAPI document, the MCP tools and the web client are all
 * derived from this file. Descriptions are written for an AI assistant that has
 * never seen BenchLedger: they say when to use the operation, in plain words.
 *
 * Conventions
 * - A `ref` is a code (I-12), or a name. Names match without regard to case. An
 *   ambiguous name is refused with the candidates listed. Part of a name is
 *   enough to look something up, never to change it.
 * - Saving is an upsert: only the fields sent are changed, and null clears one.
 * - `ifRev` is optional. Send the `rev` last read to refuse to overwrite a newer
 *   change.
 */
import { z } from "zod";
import {
  ANSWER_KINDS, CHECK_RESULTS, FACT_BASES, FILE_KINDS, ITEM_KINDS, LEVELS, MACHINE_TYPES, NOTE_TYPES,
  ORDER_STATUSES, OUTCOMES, RUN_PROCESSES, RUN_STATUSES, STAGES, STOCK_STATUSES, TASK_STATUSES, TASK_WHO, VERDICTS
} from "./entities.js";
import type {
  Activity, ActivityDetail, BenchFile, Check, FileContent, Item, ItemDetail, MachineView, Need, Note, Order, PlaceHit, ProjectDetail, ProjectSummary,
  Recall, Run, SearchHit, Shopping, Step, StockResult, Task, Version, WorkshopOverview, WorkshopSettings
} from "./entities.js";

// ---------------------------------------------------------------- pieces

const text = (max: number) => z.string().trim().max(max);
const name = text(200).min(1);
const longText = text(20_000);
const ref = z.string().trim().min(1).max(200);
/** A plain day stays a day. A full time is kept in UTC, so that two times can be compared. */
const day = z.string().trim()
  .regex(/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/u, { error: "Use a date such as 2026-12-24 or a full ISO time", abort: true })
  .refine(isRealDate, "There is no such date or time")
  .transform((value) => (value.length === 10 ? value : new Date(value).toISOString()));
const time = "2026-12-24T18:40, or 2026-12-24 when only the day is known";
const amount = z.number().finite().min(0).max(1e12);
const unit = text(24).min(1);
const money = z.number().finite().min(0).max(1e9);
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/u, "Use a three-letter currency such as EUR");
const link = z.string().trim().max(2000).regex(/^https?:\/\//iu, "Use a full http(s) link");
const specChanges = z.record(z.string().max(80), z.union([z.string().max(500), z.number().finite(), z.null()]));
const tags = z.array(text(40).min(1)).max(30);
const ifRev = z.number().int().positive().optional();
const positionNote = "Omit to add to the end";

/** JavaScript reads 31 February as 3 March. */
function isRealDate(value: string): boolean {
  const date = Date.parse(value.slice(0, 10));
  return Number.isFinite(date) && new Date(date).toISOString().startsWith(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

export const OfferInput = z.object({
  supplier: name,
  url: link.nullish(),
  price: money.nullish().describe("Price of one pack"),
  currency: currency.nullish(),
  packSize: z.number().positive().max(1e6).optional().describe("Units in one pack, default 1"),
  shipping: money.nullish(),
  seenAt: day.optional(),
  chosen: z.boolean().optional()
});

export const NeedInput = z.object({
  id: ref.optional().describe("Existing line code. Without it, a line with the same name is updated"),
  name: name.optional(),
  quantity: amount.optional().describe("Default 1"),
  unit: unit.optional().describe("pcs, g, m, ml, sheet... default pcs"),
  spec: longText.nullish().describe("Size or type: M3x8 button head, 5V 3A, 0.4 mm..."),
  item: ref.nullish().describe("Stock item to use. Left out, the same thing by name is linked for you, and one that may be the same is only pointed out"),
  alternatives: z.array(ref).max(20).optional().describe("Other stock items that would do"),
  optional: z.boolean().optional(),
  reusable: z.boolean().optional().describe("A tool or jig that is not used up"),
  make: z.boolean().optional().describe("The person prints, cuts or builds it, so it is never on the shopping list"),
  setAside: amount.optional().describe("How many to hold for this project"),
  undecided: longText.nullish().describe("The open question that blocks buying or using it"),
  decided: longText.nullish().describe("What was chosen: SCD41, about 38 EUR. Settles `undecided`, and is shown wherever the part is"),
  offers: z.array(OfferInput).max(30).optional().describe("Replaces the saved offers"),
  note: longText.nullish(),
  position: z.number().int().min(0).optional().describe(positionNote),
  remove: z.literal(true).optional()
});

export const TaskInput = z.object({
  id: ref.optional(),
  title: name.optional(),
  detail: longText.nullish(),
  who: z.enum(TASK_WHO).optional().describe("you = the person; agent = an AI assistant (default)"),
  status: z.enum(TASK_STATUSES).optional(),
  answer: longText.optional().describe("What the person told you, in their words. Finishes the question and is kept as passed on by you"),
  position: z.number().int().min(0).optional(),
  remove: z.literal(true).optional()
});

export const CheckInput = z.object({
  id: ref.optional(),
  name: name.optional().describe("What must be true: Collar seats without wobble"),
  expected: longText.nullish().describe("Target and tolerance: 42.4 +/- 0.2 mm"),
  measured: longText.nullish(),
  result: z.enum(CHECK_RESULTS).optional(),
  note: longText.nullish(),
  version: ref.optional().describe("Version tested. Default is the current one"),
  position: z.number().int().min(0).optional(),
  remove: z.literal(true).optional()
});

export const StepInput = z.object({
  id: ref.optional(),
  title: name.optional(),
  separate: z.literal(true).optional().describe("Add it even if a step with this title exists"),
  body: longText.nullish().describe("Markdown. One action, with torque, orientation and warnings"),
  file: ref.nullish().describe("Picture, drawing or model that shows the step"),
  needs: z.array(ref).max(60).optional().describe("Parts-list lines used in this step"),
  minutes: z.number().min(0).max(100_000).nullish(),
  done: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
  remove: z.literal(true).optional()
});

export const LoadedInput = z.object({
  slot: name.describe("AMS 1, Left nozzle, Spindle..."),
  item: ref.nullish(),
  label: text(200).optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/iu).nullish()
});

export const MachineInput = z.object({
  type: z.enum(MACHINE_TYPES).optional(),
  volume: z.object({ x: z.number().positive(), y: z.number().positive(), z: z.number().positive() }).nullish().describe("Usable volume in mm"),
  loaded: z.array(LoadedInput).max(40).optional().describe("Replaces what is loaded"),
  problem: longText.nullish().describe("What is wrong with it. Null when it is ready")
});

export const StockInput = z.object({
  item: ref.optional().describe("Existing item: its code or whole name. Without it, an item with the same name is updated or a new one is added"),
  name: name.optional(),
  separate: z.literal(true).optional().describe("Add a new item even if the name is already used"),
  kind: z.enum(ITEM_KINDS).optional().describe("part (default), material (filament, sheet), consumable (glue, solder), tool, machine"),
  category: text(80).nullish().describe("Filament, Fasteners, Electronics..."),
  count: amount.optional().describe("Someone counted this many"),
  estimate: amount.optional().describe("Rough or reported amount, not counted"),
  add: amount.optional().describe("This many more"),
  use: amount.optional().describe("This many used up"),
  level: z.enum(LEVELS).nullish().describe("When nobody will ever count it"),
  unit: unit.optional().describe("pcs, g, m, ml, sheet, roll... default pcs. Counts for every amount and price sent with it"),
  reason: text(500).optional(),
  project: ref.optional().describe("Project the change was for"),
  need: ref.optional().describe("Parts-list line to link this item to: L-4"),
  location: text(200).nullish().describe("Where it lives: Drawer 4, Dry box"),
  lowAt: amount.nullish().describe("Warn when there is less than this"),
  want: amount.nullish().describe("Put this many on the shopping list. Null or 0 takes it off"),
  brand: text(200).nullish(),
  model: text(200).nullish().describe("Model, SKU or part number"),
  specs: specChanges.optional().describe("Merged into saved specs, null removes one. Numbers in SI or mm, with the unit in the key: diameter_mm"),
  tags: tags.optional(),
  notes: longText.nullish(),
  url: link.nullish(),
  supplier: text(200).nullish(),
  unitCost: money.nullish().describe("Price of one unit"),
  currency: currency.nullish().describe("Default is the workshop's"),
  photo: ref.nullish().describe("Uploaded image to use as the main photo"),
  machine: MachineInput.optional().describe("Only for kind machine"),
  archived: z.boolean().optional(),
  ifRev
});

export const OrderLineInput = z.object({
  id: ref.optional(),
  name: name.optional(),
  item: ref.nullish(),
  need: ref.nullish().describe("Parts-list line it is for"),
  project: ref.optional().describe("Project it is for, when its parts list does not have it yet. It is put on that list. With `need: null` it is never taken for a part that is there already"),
  quantity: amount.optional().describe("Units, not packs: one pack of 100 is 100. Left out, it is what the parts list is still missing, in whole packs of its offer"),
  unit: unit.optional(),
  price: money.nullish().describe("For the whole line"),
  remove: z.literal(true).optional()
});

export const NoteInput = z.object({
  id: ref.optional().describe("Existing note to edit"),
  type: z.enum(NOTE_TYPES).optional().describe("decision (and why), fact (a dimension or limit), lesson (reusable next time), problem, note (default)"),
  title: name.optional().describe("One line that makes sense alone"),
  body: longText.nullish(),
  value: text(200).nullish().describe("For a fact: 42.4"),
  unit: unit.nullish(),
  basis: z.enum(FACT_BASES).nullish().describe("How we know a fact: measured, told (the person said so), spec (a data sheet) or assumed"),
  project: ref.nullish().describe("Leave out for something true of the whole workshop"),
  version: ref.nullish(),
  item: ref.nullish().describe("Machine, material or part it is about"),
  run: ref.nullish(),
  tags: tags.optional(),
  replaces: ref.optional().describe("Older note this one supersedes")
});

export const QuestionInput = z.object({
  title: name.describe("Ask one thing: Does the lid close flush?"),
  detail: longText.nullish().describe("What to look at, and why it matters"),
  answer: z.enum(ANSWER_KINDS).optional().describe("done (a job to do, default), confirm (yes/no), choice, number, text, photo"),
  options: z.array(name).max(12).optional().describe("For choice"),
  unit: unit.nullish().describe("For number: mm, g, V"),
  item: ref.nullish().describe("Stock item it is about. With a number answer in that item's unit, the answer is saved as a count"),
  run: ref.nullish(),
  need: ref.nullish().describe("Parts-list line the answer settles. It is no longer to decide once answered"),
  check: ref.nullish().describe("Check the answer decides: yes passes it, no fails it. Any other answer is kept as what was measured"),
  file: ref.nullish().describe("Picture or model to show with the question")
});

// ---------------------------------------------------------------- definitions

export type Effect = "read" | "write" | "remove";

export interface OpDefinition<Input extends z.ZodType = z.ZodType, Output = unknown> {
  readonly title: string;
  readonly effect: Effect;
  readonly description: string;
  readonly input: Input;
  /** Repeating the same call leaves the same result. */
  readonly idempotent?: boolean;
  /** Offered to assistants as an MCP tool. */
  readonly tool?: boolean;
  /** Type carrier only; never present at run time. */
  readonly output?: Output;
}

function op<Output>() {
  return <Input extends z.ZodType>(definition: Omit<OpDefinition<Input, Output>, "output">): OpDefinition<Input, Output> => definition;
}

/** The lists hold only the lines this call touched. */
export interface SaveProjectResult {
  project: ProjectSummary;
  created: boolean;
  needs: Need[];
  tasks: Task[];
  checks: Check[];
  steps: Step[];
  /** Worth telling the person: what was guessed, and what changed that nobody asked for. */
  notes: string[];
}

export interface Saved<T> {
  saved: T[];
  /** Things worth telling the person: duplicates merged, stock below zero, matches guessed. */
  notes: string[];
}

export interface SaveVersionResult {
  version: Version;
  project: ProjectSummary;
  /** True when this call made it the current version. */
  becameCurrent: boolean;
  /** Parts that are still built into the version before, so a new one needs them again. */
  stillIn: Need[];
  /** What else changed: checks to prove again, the stage, and what still shows an older version. */
  notes: string[];
}

export interface AddFileResult {
  /** The stored file when its content came with the call. */
  file: BenchFile | null;
  /** Where to send the bytes otherwise. */
  upload: { url: string; method: "PUT"; curl: string; expiresAt: string; maxBytes: number } | null;
}

export const OPS = {
  // ------------------------------------------------------------ reading
  workshop_overview: op<WorkshopOverview>()({
    title: "Workshop overview",
    effect: "read",
    tool: true,
    description: "Start here. Use this when a conversation touches anything the person is building, owns or wants to make. Returns their standing preferences first, then projects and where each stands, questions waiting for them and their recent answers, machines and what is loaded, what is running, what is arriving or not counted yet, and what is low.",
    input: z.object({})
  }),
  search: op<{ results: SearchHit[]; /** Places whose name was asked for. */ places: PlaceHit[]; /** Nothing has every word that was asked for. The results only come close. */ closest?: true }>()({
    title: "Search everything",
    effect: "read",
    tool: true,
    description: "Use this when you are looking for something by words and do not know where it is: projects, stock, runs, notes, files and orders. Returns codes to pass to fetch. With `closest`, nothing had every word and the results are only near. For stock questions use find_stock; for past settings and lessons use recall.",
    input: z.object({
      query: text(300).min(1),
      types: z.array(z.enum(["item", "project", "version", "run", "note", "order", "file", "task", "need"])).optional(),
      limit: z.number().int().min(1).max(50).optional()
    })
  }),
  fetch: op<{ id: string; type: SearchHit["type"] | "check" | "step" | "activity"; title: string; text: string; projectId: string | null; data: unknown }>()({
    title: "Open one thing",
    effect: "read",
    tool: true,
    description: "Use this when you have a code such as I-12, R-31, O-7 or V-4 and need its full record. A-120 opens one change: who made it and what it changed.",
    input: z.object({ id: ref })
  }),
  get_project: op<ProjectDetail>()({
    title: "Read a project",
    effect: "read",
    tool: true,
    description: "Use this before working on a project. Returns the whole briefing in one call: goal, where it stands, versions and verdicts, parts with what is missing, tasks, checks (the current version's first), build steps, runs, files, decisions and measured facts.",
    input: z.object({
      project: ref,
      include: z.array(z.enum(["parts", "tasks", "checks", "steps", "versions", "runs", "files", "notes", "orders"])).optional().describe("Limit to these sections. Default is everything")
    })
  }),
  find_stock: op<{ results: StockResult[] }>()({
    title: "Check stock",
    effect: "read",
    tool: true,
    description: "Use this when you need to know what the person owns, how much is free and where it is kept, or whether something is already on order. Pass several queries at once to check a whole parts list. What is free already leaves out what projects have set aside. When nothing has every word you asked for, it says so and shows the closest few: those are other things, so read their names before you use one.",
    input: z.object({
      queries: z.array(text(200).min(1)).max(60).optional().describe("One per thing: [\"M3 heat-set insert\", \"black PETG\"]"),
      kind: z.enum(ITEM_KINDS).optional(),
      category: text(80).optional(),
      location: text(200).optional(),
      status: z.enum(STOCK_STATUSES).optional().describe("on_order = more of it is on its way, wanted = never here, only on the shopping list, unknown = never counted"),
      archived: z.boolean().optional(),
      limit: z.number().int().min(1).max(5000).optional().describe("Per query, default 10")
    })
  }),
  recall: op<Recall>()({
    title: "Recall what worked",
    effect: "read",
    tool: true,
    description: "Use this before choosing settings, tolerances or a method. Returns saved recipes, past runs with their settings and outcomes, lessons learned, and dimensions already on record. Ask in words, such as \"what hole for heat-set inserts\", or filter by machine, material or process.",
    input: z.object({
      query: text(300).optional(),
      machine: ref.optional(),
      material: text(200).optional(),
      process: z.enum(RUN_PROCESSES).optional(),
      limit: z.number().int().min(1).max(100).optional()
    })
  }),
  read_file: op<FileContent & { downloadUrl: string }>()({
    title: "Read a file",
    effect: "read",
    tool: true,
    description: "Use this to look at an attached file. Text comes back as text. Models, slices, boards and pictures come back as an image plus what was read from them: size in mm, print time, grams, components. Also returns a short-lived download link.",
    input: z.object({
      file: ref,
      maxChars: z.number().int().min(100).max(200_000).optional(),
      image: z.boolean().optional().describe("False to leave the picture out")
    })
  }),
  get_item: op<ItemDetail>()({
    title: "Read a stock item",
    effect: "read",
    description: "One stock item with its history, the projects that need it, runs, orders, notes and files.",
    input: z.object({ item: ref })
  }),
  list_projects: op<{ projects: ProjectSummary[] }>()({
    title: "List projects",
    effect: "read",
    description: "Every project, newest activity first.",
    input: z.object({ archived: z.boolean().optional() })
  }),
  list_machines: op<{ machines: MachineView[] }>()({
    title: "List machines",
    effect: "read",
    description: "Machines with what is loaded, recent runs, saved recipes and success rate.",
    input: z.object({})
  }),
  get_shopping: op<Shopping>()({
    title: "Read the shopping list",
    effect: "read",
    tool: true,
    description: "Use this when the person asks what to buy, or is about to order or go to a shop. Returns what every project is short of, with all saved offers, pack sizes and totals per shop, then what still has to be decided, what is on its way, and what is low, with how many to buy as far as that is known. It never buys anything.",
    input: z.object({})
  }),
  list_activity: op<{ activity: ActivityDetail[]; more: boolean }>()({
    title: "List activity",
    effect: "read",
    description: "Who changed what, newest first.",
    input: z.object({
      project: ref.optional(),
      by: z.enum(["people", "assistants"]).optional(),
      before: z.string().max(40).optional().describe("Activity code to continue from"),
      limit: z.number().int().min(1).max(200).optional()
    })
  }),
  get_settings: op<WorkshopSettings>()({
    title: "Read workshop settings",
    effect: "read",
    description: "Workshop name, standing context for assistants, currency.",
    input: z.object({})
  }),

  // ------------------------------------------------------------ writing
  save_project: op<SaveProjectResult>()({
    title: "Save a project",
    effect: "write",
    tool: true,
    description: "Use this to start a project or update any part of its plan: goal, stage, where things stand, parts, tasks, checks and build steps. One call can set up everything. Send only what changes. Lists are merged by code or name unless you ask to replace them. Keep `where` current: it is what the next assistant reads first.",
    input: z.object({
      project: ref.optional().describe("Existing project. Leave out to create one"),
      name: name.optional(),
      goal: longText.nullish().describe("What it is for and what a good result looks like"),
      stage: z.enum(STAGES).optional().describe("An idea moves to design by itself with its first build step or file"),
      where: longText.nullish().describe("Where things stand right now, in one or two plain sentences"),
      tags: tags.optional(),
      cover: ref.nullish().describe("Uploaded picture or model to show for the project"),
      archived: z.boolean().optional(),
      parts: z.array(NeedInput).max(500).optional(),
      replaceParts: z.literal(true).optional().describe("Make `parts` the entire list"),
      tasks: z.array(TaskInput).max(200).optional(),
      checks: z.array(CheckInput).max(200).optional().describe("What must be true for this to count as working"),
      steps: z.array(StepInput).max(300).optional().describe("How to build it, in order"),
      replaceSteps: z.literal(true).optional(),
      ifRev
    })
  }),
  save_version: op<SaveVersionResult>()({
    title: "Save a version",
    effect: "write",
    tool: true,
    description: "Use this when the design changes enough to try again, or to record how a version turned out. Without `version` it starts the next one and makes it current; say what changed and why. With `version` it updates that one: set the verdict once it has been tried in the real world. The answer lists the checks that have to be proven again.",
    input: z.object({
      project: ref,
      version: ref.optional().describe("v3, V-12 or current"),
      label: text(40).min(1).optional().describe("Default is v2, v3..."),
      changes: longText.nullish(),
      why: longText.nullish(),
      verdict: z.enum(VERDICTS).optional().describe("Only after a physical try. A render or slice is still untested"),
      learned: longText.nullish(),
      where: longText.nullish().describe("Where the project stands now, in one or two plain sentences"),
      makeCurrent: z.literal(true).optional(),
      ifRev
    })
  }),
  save_run: op<{ run: Run; notes: string[] }>()({
    title: "Save a run",
    effect: "write",
    tool: true,
    description: "Use this to plan, start or finish one go at making something: a print, milling job, soldering session or assembly. Attach the sliced file and time, grams, nozzle and layer height are filled in for you. When it is done, give the outcome and what to change. Finishing takes the listed materials out of stock. Name a `recipe` when the settings are worth repeating.",
    input: z.object({
      run: ref.optional().describe("Existing run. Leave out to add one"),
      project: ref.nullish(),
      version: ref.nullish().describe("Default is the project's current version"),
      title: name.optional(),
      process: z.enum(RUN_PROCESSES).optional().describe("Default comes from the file or machine"),
      machine: ref.nullish(),
      file: ref.nullish().describe("Sliced file, toolpath or model used"),
      status: z.enum(RUN_STATUSES).optional().describe("Default planned, or done when an outcome is given"),
      copies: z.number().int().min(1).max(10_000).optional(),
      settings: specChanges.optional().describe("Merged, null removes one: { nozzle_c: 215, bed_c: 65, speed_mm_s: 25 }"),
      materials: z.array(z.object({ item: ref.nullish(), name: text(200).optional(), amount: amount.nullish(), unit: unit.optional() })).max(40).optional().describe("Total for the run. Link the stock item so it can be taken off"),
      estimateMinutes: z.number().min(0).max(1e6).nullish(),
      minutes: z.number().min(0).max(1e6).nullish().describe("How long it really took. Counts for more than the start and end times"),
      startedAt: day.nullish().describe(time),
      endedAt: day.nullish().describe(time),
      outcome: z.enum(OUTCOMES).nullish().describe("What a person saw, never a guess"),
      verdict: z.enum(["works", "needs_work", "failed"]).optional().describe("Whether the version it was made for does its job, when the person said that too"),
      note: longText.nullish(),
      problems: tags.optional().describe("warping, stringing, chatter, cold joint..."),
      photos: z.array(ref).max(30).optional(),
      recipe: text(120).nullish().describe("Name for settings worth repeating"),
      takeStock: z.boolean().optional().describe("False to leave stock alone when finishing"),
      ifRev
    })
  }),
  save_stock: op<Saved<Item>>()({
    title: "Save stock",
    effect: "write",
    tool: true,
    description: "Use this when the person tells you what they have, bought, used, counted or moved, or wants to buy. Takes many items at once and needs only a name. Use `count` only when somebody counted, `estimate` otherwise. For something bought in a shop and already here use save_order, which keeps the shop and the price. Also records machines and what is loaded in them.",
    input: z.object({ items: z.array(StockInput).min(1).max(500) })
  }),
  save_order: op<{ order: Order; notes: string[] }>()({
    title: "Save an order",
    effect: "write",
    tool: true,
    description: "Use this to record something the person ordered or bought, update delivery, or mark it arrived. It never buys anything. Marking it arrived adds the lines to stock. For something bought in a shop and already here, send checked: true.",
    input: z.object({
      order: ref.optional().describe("Existing order. Leave out to add one"),
      supplier: name.optional(),
      number: text(120).nullish(),
      status: z.enum(ORDER_STATUSES).optional(),
      orderedAt: day.nullish(),
      expectedAt: day.nullish(),
      url: link.nullish(),
      trackingUrl: link.nullish(),
      total: money.nullish(),
      shipping: money.nullish(),
      currency: currency.nullish(),
      note: longText.nullish(),
      lines: z.array(OrderLineInput).max(200).optional(),
      received: z.array(z.object({ line: ref, quantity: amount, location: text(200).optional() })).max(200).optional().describe("When not everything came, or to correct it: the total that came for each line, never extra"),
      checked: z.boolean().optional().describe("True when a person has seen what came, or bought it in a shop and has it. On its own it also marks the order arrived"),
      ifRev
    })
  }),
  add_notes: op<Saved<Note>>()({
    title: "Remember something",
    effect: "write",
    tool: true,
    description: "Use this to keep what should outlive the chat: a decision and its reason, a measured or specified dimension, a problem, or a lesson that applies next time. Prefer several short notes to one long one. What every assistant must always know is the person's to write, in Settings under About this workshop.",
    input: z.object({ notes: z.array(NoteInput).min(1).max(100) })
  }),
  ask_maker: op<Saved<Task>>()({
    title: "Ask the person",
    effect: "write",
    tool: true,
    description: "Use this when you need eyes or hands: count, measure, fit, photograph, choose or do something at the bench. It waits in their queue on their phone, and the answer shows up in workshop_overview and get_project for you or any other assistant.",
    input: z.object({ project: ref.nullish(), questions: z.array(QuestionInput).min(1).max(30) })
  }),
  add_file: op<AddFileResult>()({
    title: "Attach a file",
    effect: "write",
    tool: true,
    description: "Use this to attach a model, slice, board, firmware, drawing, photo or document. Send small text files in `text`. For anything else you get an upload link and a ready-made curl command. If this tool offers `path`, give a local path instead. The same name in the same version adds a new edition and keeps the old one.",
    input: z.object({
      name: text(200).min(1).describe("File name with its extension"),
      project: ref.nullish(),
      version: ref.nullish().describe("Default is the project's current version. Null when it counts for every version"),
      item: ref.nullish(),
      run: ref.nullish(),
      note: longText.nullish(),
      cover: z.literal(true).optional().describe("Also use it as the project picture"),
      text: z.string().max(1_000_000).optional(),
      base64: z.string().max(2_800_000).optional().describe("Small binary files only, up to 2 MB")
    })
  }),
  undo: op<{ undone: Activity; summary: string }>()({
    title: "Undo a change",
    effect: "write",
    tool: true,
    description: "Use this to reverse a change made by mistake. Without a code it reverses your own latest change. Undo an undo to do the change again. An amount somebody counted later stays as counted.",
    input: z.object({ activity: ref.optional().describe("A-120") })
  }),
  remove: op<{ removed: string; summary: string }>()({
    title: "Remove something",
    effect: "remove",
    tool: true,
    description: "Use this only when the person wants something gone: any code. It can be brought back with undo. Removing a run puts the material it took back in stock. To tidy away a finished project or a discontinued part, archive it instead.",
    input: z.object({ id: ref })
  }),
  save_task: op<{ task: Task; /** The check that got its result from this answer. */ check: Check | null; notes: string[] }>()({
    title: "Save a task",
    effect: "write",
    description: "Add, edit, answer or finish one task.",
    input: z.object({
      task: ref.optional(),
      project: ref.nullish(),
      title: name.optional(),
      detail: longText.nullish(),
      who: z.enum(TASK_WHO).optional(),
      status: z.enum(TASK_STATUSES).optional(),
      answer: longText.nullish().describe("Answering also finishes the task"),
      answerFile: ref.nullish(),
      check: ref.nullish().describe("Check that the answer decides"),
      position: z.number().int().min(0).optional(),
      ifRev
    })
  }),
  save_file: op<{ file: BenchFile }>()({
    title: "Edit file details",
    effect: "write",
    description: "Rename, describe, move or recategorise a file.",
    input: z.object({
      file: ref,
      name: text(200).min(1).optional(),
      kind: z.enum(FILE_KINDS).optional(),
      note: longText.nullish(),
      project: ref.nullish(),
      version: ref.nullish(),
      item: ref.nullish(),
      run: ref.nullish(),
      ifRev
    })
  }),
  save_settings: op<WorkshopSettings>()({
    title: "Save workshop settings",
    effect: "write",
    description: "Change the workshop name or currency. Only the person can change `about`, which is what assistants are told about the workshop.",
    input: z.object({
      name: text(80).min(1).optional(),
      about: longText.nullish(),
      currency: currency.optional(),
      autoUseMaterial: z.boolean().optional()
    })
  })
} as const;

export type OpName = keyof typeof OPS;
export type OpInput<N extends OpName> = z.input<(typeof OPS)[N]["input"]>;
export type OpParsed<N extends OpName> = z.output<(typeof OPS)[N]["input"]>;
export type OpOutput<N extends OpName> = NonNullable<(typeof OPS)[N]["output"]>;

export const OP_NAMES = Object.keys(OPS) as OpName[];
export const TOOL_NAMES = OP_NAMES.filter((opName) => (OPS[opName] as OpDefinition).tool === true);

export function isOpName(value: string): value is OpName {
  return Object.hasOwn(OPS, value);
}
