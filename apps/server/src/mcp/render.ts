/**
 * Results written for a model to read: codes and names first, units attached,
 * empty parts left out, long lists cut with a note on how to get the rest.
 * One renderer per tool.
 */
import type { ArrivingLine, Item, OpOutput, OpParsed, Order, ToBuy } from "@benchledger/core";
import { sameNameKey } from "@benchledger/core/words";
import { amount, bytes, clip, clock, count, date, fenced, flat, join, money, page, section, sentence } from "./format.js";
import {
  activityLine, arrivingLine, called, dimensionLine, fileLine, itemLine, learnedLine, machineFacts, machineLine, mayBe, noteLine, offersText, orderLine, projectLine,
  RESULT_WORDS, runLine, stockLine, taskLine, VERDICT_WORDS
} from "./lines.js";
import { address, fileText, pageLink, projectText, recordText } from "./records.js";
import type { RenderContext } from "./records.js";
import type { ToolName } from "./tools.js";

type Renderer<N extends ToolName> = (output: OpOutput<N>, context: RenderContext, input: OpParsed<N>) => string;

// ---------------------------------------------------------------- reading

const WHERE_TO_CHANGE = "Settings, under About this workshop";

const workshopOverview: Renderer<"workshop_overview"> = (overview, context) => {
  const { now } = context;
  const { workshop, counts, projects } = overview;
  const running = overview.runs.filter((run) => run.status === "running");
  const finished = overview.runs.filter((run) => run.status !== "running");
  return page([
    `# ${clip(workshop.name, 100)}, ${date(now.toISOString(), now)} ${now.getFullYear()}, ${clock(now)}`,
    `## What the person wants every assistant to know\n${workshop.about ? `${workshop.about.trim()}\n\n(These are the person's own words. Only they can change them, in ${WHERE_TO_CHANGE}.)` : `Nothing yet. Only the person can write this, in ${WHERE_TO_CHANGE}.`}`,
    workshop.empty &&
      "Nothing is recorded yet. Ask what they are building and what machines they have, then use save_project and save_stock. A name is enough to start.",
    section("Projects", projects.slice(0, PROJECTS_IN_FULL).map(projectLine)),
    projects.length > PROJECTS_IN_FULL && `${count(projects.length - PROJECTS_IN_FULL, "more project")}: ${clip(projects.slice(PROJECTS_IN_FULL).map(called).join(", "), 4000)}. Open one with get_project.`,
    section("Waiting for the person", overview.forYou.map((task) => taskLine(task, now, { project: true })), { limit: 15 }),
    section("Answered questions", first(10, overview.answered.map((task) => taskLine(task, now, { project: true })), "read the project")),
    section("To decide before a project can go on", overview.toDecide.map((need) => `${need.needId} ${clip(need.name, 120)} [${need.projectId} ${clip(need.projectName, 60)}]: ${clip(need.undecided)}`), { limit: 10 }),
    section("Machines", overview.machines.map(machineLine)),
    section("Running now", running.map((run) => runLine(run, now, { project: true, settings: 6 }))),
    section("Latest runs", first(6, finished.map((run) => runLine(run, now, { project: true, settings: 6 })), "use recall")),
    section("On the way", overview.arriving.map((order) => orderLine(order, now)), { limit: 10, rest: "use get_shopping" }),
    section("Arrived, but not counted yet. Ask the person what came", overview.uncounted.map((order) => orderLine(order, now)), { limit: 6 }),
    section("Running low", overview.low.map((item) => itemLine(item, now)), { limit: 12, rest: "use get_shopping" }),
    section("Lessons to keep in mind", overview.lessons.map((note) => noteLine(note, now, { max: 200 })), { total: Math.max(counts.lessons, overview.lessons.length), rest: "use recall" }),
    section("Changed lately", first(8, overview.recent.map((entry) => activityLine(entry, now)), "open the project")),
    !workshop.empty &&
      `On record: ${count(counts.items, "stock item")}, ${count(counts.projects, "project")}, ${count(counts.runs, "run")}, ${count(counts.lessons, "lesson")}. Prices are in ${workshop.currency}. Read a project with get_project before working on it.`
  ]);
};
const PROJECTS_IN_FULL = 15;

/** For a list that was cut before it came here, so nobody can say how many more there are. */
const first = (limit: number, lines: readonly string[], rest: string): readonly string[] => (lines.length > limit ? [...lines.slice(0, limit), `Older ones: ${rest}`] : lines);

const search: Renderer<"search"> = ({ results, places, closest }, { projects }, { query }) => {
  const asked = `"${clip(query, 100)}"`;
  return page([
    section(closest ? `Nothing is called ${asked}. These come closest` : `Found for ${asked}`, results.map(({ id, title, type, about, snippet }) =>
      // What is indexed of these is already in `about`.
      join([`${id} ${clip(title, 160)} (${type})`, about && clip(about, 200), type !== "item" && type !== "file" && clip(snippet, 200)]))),
    places.length > 0 && `Places: ${places.map(({ name, count: many }) => `${clip(name, 80)} (${count(many, "thing")})`).join(", ")}. Use find_stock with location to see what is there.`,
    results.length + places.length === 0 &&
      `Nothing on record for ${asked}. ${projects?.length ? `The projects are ${projects.join(", ")}.` : "There are no projects yet."} For stock, try find_stock, which also shows what comes close.`
  ]);
};

const fetchOne: Renderer<"fetch"> = (record, context) => recordText(record, context);

/** ChatGPT reads search and fetch only in these shapes. */
export function forChatGpt(name: ToolName, output: unknown, context: RenderContext): Record<string, unknown> | null {
  const { page: link } = context.links;
  if (name === "search") {
    const { results } = output as OpOutput<"search">;
    return { results: results.map(({ id, title, type, snippet }) => ({ id, title, url: link(id), type, snippet: clip(snippet, 200) })) };
  }
  if (name !== "fetch") return null;
  const record = output as OpOutput<"fetch">;
  const { id, title, type, projectId } = record;
  return { id, title, text: recordText(record, context), url: link(id), metadata: { type, ...(projectId ? { project: projectId } : {}) } };
}

const getProject: Renderer<"get_project"> = (project, context, input) => projectText(project, context, input.include);

const findStock: Renderer<"find_stock"> = ({ results }, { now }) => {
  const missing = results.filter(({ query, items, onOrder }) => query && items.length + onOrder.length === 0).map(({ query }) => `"${clip(query!, 100)}"`);
  const shown = results.filter(({ items, onOrder }) => items.length + onOrder.length > 0);
  const lists = shown.map(({ query, items, total, partial, onOrder }) => {
    const comingFor = (item: Item): ArrivingLine[] => onOrder.filter((line) => line.itemId === item.id);
    const rest = onOrder.filter((line) => !items.some((item) => item.id === line.itemId));
    const title = !query ? (items.length ? `Stock: ${count(total, "item")}` : "On order") : partial ? `No ${clip(query, 100)} on record. Closest:` : `"${clip(query, 100)}"`;
    return section(title, [...items.map((item) => stockLine(item, now, comingFor(item))), ...rest.map((line) => arrivingLine(line, now))], { total: total + rest.length, rest: "use a narrower query or a higher limit" });
  });
  return page([
    ...lists,
    missing.length > 0 && `Nothing on record for: ${missing.join(", ")}.`,
    (missing.length > 0 || shown.some(({ partial }) => partial)) && "What is not on record may still be there. If it matters, ask the person or use ask_maker.",
    shown.length === 0 && missing.length === 0 && "Nothing in stock matches these filters. Drop one, or call find_stock without any to see everything.",
    shown.some(({ items }) => items.some((item) => item.confidence !== "counted" && item.quantity !== null)) &&
      "Amounts marked as not counted or an estimate may be wrong. Ask before relying on them."
  ]);
};

const recall: Renderer<"recall"> = ({ recipes, runs, lessons, learned, dimensions }, { now }) =>
  page([
    section("Dimensions on record", dimensions.map(dimensionLine)),
    section("Recipes worth repeating", recipes.map((run) => runLine(run, now, { project: true, settings: 40 }))),
    section("Lessons", [...lessons.map((note) => noteLine(note, now, { project: true, max: 600 })), ...learned.map(learnedLine)]),
    section("Past runs, best match first", runs.map((run) => runLine(run, now, { project: true, settings: 24 })))
  ]) || "Nothing recorded for this yet. Choose from general knowledge, say so, and save the run and what it teaches.";

const readFile: Renderer<"read_file"> = ({ file, text, truncated, downloadUrl }, context) =>
  page([
    fileText(file, context),
    text !== null && fenced(text),
    truncated && "The text is cut here. Ask again with a higher maxChars to read more.",
    `Download (link works for a short while): ${downloadUrl}`
  ]);

// ---------------------------------------------------------------- buying

const getShopping: Renderer<"get_shopping"> = ({ toBuy, toDecide, open }, { now }) => {
  const baskets = basketsOf(toBuy.filter((line) => line.reason !== "low"));
  const low = toBuy.filter((line) => line.reason === "low");
  const lines = (things: readonly Thing[]): string[] => things.map((thing) => thingLine(thing, now));
  return page([
    baskets.length === 0 && "Nothing to buy right now.",
    ...baskets.map(({ shop, things }) => page([section(`To buy: ${shop ?? "no shop chosen yet"}`, lines(things)), totalOf(things)])),
    section("To decide before buying", lines(thingsOf(toDecide))),
    section("On the way", open.map((order: Order) => orderLine(order, now, { lines: 30 }))),
    section("Running low, nobody said how much to buy", low.map((line) => join([line.item ? itemLine(line.item, now) : `${line.id} ${clip(line.name, 120)}`, line.suggested !== null && `suggest ${amount(line.suggested, line.unit)}`, lastPrice(line), line.supplier && `last from ${clip(line.supplier, 80)}`, line.url]))),
    "This is a list, not an order: BenchLedger never buys anything. When the person has ordered or bought something, save it with save_order."
  ]);
};

/** One thing to buy, for every project that wants it. */
interface Thing {
  lines: ToBuy[];
  quantity: number;
  offers: ToBuy["offers"];
}

const thingsOf = (lines: readonly ToBuy[]): Thing[] =>
  [...Map.groupBy(lines, (line) => [line.item?.id ?? sameNameKey(line.name), line.unit, line.spec ?? ""].join("|")).values()].map((same) => ({
    lines: same, quantity: Number(same.reduce((sum, line) => sum + (line.quantity ?? 0), 0).toFixed(6)),
    offers: [...new Map(same.flatMap((line) => line.offers).map((offer) => [`${offer.supplier}|${offer.url}|${offer.price}|${offer.packSize}`, offer])).values()]
  }));

const offerOf = ({ offers }: Thing): ToBuy["offers"][number] | undefined => offers.find((offer) => offer.chosen) ?? (offers.length === 1 ? offers[0] : undefined);

/** Shop by shop, so that one visit or one basket has everything. What has no shop yet comes last. */
function basketsOf(lines: readonly ToBuy[]): { shop: string | null; things: Thing[] }[] {
  const shopOf = (thing: Thing): string | null => clip(offerOf(thing)?.supplier ?? (thing.offers.length ? "" : (thing.lines.find((line) => line.supplier)?.supplier ?? "")), 80) || null;
  return [...Map.groupBy(thingsOf(lines), (thing) => sameNameKey(shopOf(thing) ?? "")).values()]
    .map((things) => ({ shop: shopOf(things[0]!), things }))
    .sort((a, b) => Number(a.shop === null) - Number(b.shop === null));
}

/** Whole packs only: 8 screws from a pack of 50 is one pack. */
function costOf(thing: Thing): { packs: number; price: number; currency: string | null } | null {
  const offer = offerOf(thing);
  if (!offer || offer.price === null) return null;
  const packs = Math.ceil(Number((thing.quantity / offer.packSize).toFixed(6)));
  return { packs, price: packs * offer.price, currency: offer.currency };
}

const lastPrice = ({ unitCost, currency, unit }: ToBuy): string | null => (unitCost === null ? null : `${money(unitCost, currency)} for 1 ${unit}, last known price`);

function thingLine(thing: Thing, now: Date): string {
  const [first] = thing.lines as [ToBuy];
  const cost = costOf(thing);
  const offer = offerOf(thing);
  const wantedBy = thing.lines.map((line) => (line.projectId ? `${line.projectId} ${clip(line.projectName ?? "", 60)}` : "the shelf") + (thing.lines.length > 1 ? ` ${amount(line.quantity ?? 0, line.unit)}` : "") + (line.projectId ? ` (${line.id})` : ""));
  return join([
    `${clip(first.name, 120)}${first.item ? ` (${first.item.id})` : ""}: ${amount(thing.quantity, first.unit)}`,
    ...new Set(thing.lines.map((line) => line.decided && `decided: ${clip(line.decided, 200)}`)),
    first.spec && clip(first.spec, 200),
    first.maybe && mayBe(first.maybe, now),
    `for ${wantedBy.join(" and ")}`,
    cost && `${offer!.packSize === 1 ? "" : `${count(cost.packs, "pack")} of ${offer!.packSize}, `}${money(cost.price, cost.currency)}`,
    !cost && thing.offers.length === 0 && lastPrice(first),
    ...new Set(thing.lines.map((line) => line.because && clip(line.because, 300))),
    offersText(thing.offers, now),
    thing.offers.length === 0 && first.url
  ]);
}

function totalOf(things: readonly Thing[]): string | null {
  const costs = things.flatMap((thing) => costOf(thing) ?? []);
  if (costs.length === 0) return null;
  const totals = [...Map.groupBy(costs, ({ currency }) => currency).entries()].map(([currency, all]) => money(all.reduce((sum, { price }) => sum + price, 0), currency));
  const shipping = things.map(offerOf).reduce((most, offer) => Math.max(most, offer?.shipping ?? 0), 0);
  const unknown = things.length - costs.length;
  return `Together ${totals.join(" and ")}${shipping > 0 ? `, plus about ${money(shipping, costs[0]!.currency)} shipping` : ""}${unknown > 0 ? `, without the ${count(unknown, "thing")} that ${unknown === 1 ? "has" : "have"} no price here` : ""}.`;
}

// ---------------------------------------------------------------- writing

const remarks = (notes: readonly string[]): string | null => (notes.length ? notes.map((note) => `Note: ${sentence(flat(note))}`).join("\n") : null);
const listed = (title: string, lines: readonly string[], limit = 60): string | null => section(title, lines, { limit, rest: "use get_project" });

/** Only what this call touched. The rest of the project is a read away. */
const saveProject: Renderer<"save_project"> = ({ project, created, needs, tasks, checks, steps, notes }, context) => {
  const { now } = context;
  return page([
    `${created ? "Created" : "Saved"} ${projectLine(project)}`,
    listed("Parts", needs.map((need) => `${called(need)}: ${need.state === "have" ? "have" : `${need.state}, ${clip(need.because, 120)}`}${need.item ? ` (${called(need.item)})` : ""}`)),
    listed("Tasks", tasks.map((task) => taskLine(task, now))),
    listed("Checks", checks.map((check) => `${called(check)}: ${RESULT_WORDS[check.result]}`)),
    listed("Steps", steps.map((step) => `${step.id} ${clip(step.title, 120)}`)),
    remarks(notes),
    pageLink(project.id, context)
  ]);
};

const saveVersion: Renderer<"save_version"> = ({ version, project, becameCurrent, notes }, context) =>
  page([
    `Saved ${version.id} ${clip(version.label)} of ${called(project)}: ${VERDICT_WORDS[version.verdict]}${becameCurrent ? ", now the current version" : ""}.`,
    remarks(notes),
    pageLink(project.id, context)
  ]);

const saveRun: Renderer<"save_run"> = ({ run, notes }, context) =>
  page([
    `Saved ${runLine(run, context.now, { project: true })}`,
    remarks(notes),
    run.status === "done" && run.outcome === null && "How it turned out is not recorded. Ask the person, or use ask_maker.",
    pageLink(run.id, context)
  ]);

const saveStock: Renderer<"save_stock"> = ({ saved, notes }, context) => {
  const [first] = saved;
  return page([
    section(`Saved ${count(saved.length, "item")}`, saved.map((item) => join([itemLine(item, context.now), ...(item.machine ? machineFacts(item.machine) : [])])), { limit: 60, rest: "use find_stock" }),
    remarks(notes),
    saved.length === 1 && first && pageLink(first.id, context)
  ]);
};

const saveOrder: Renderer<"save_order"> = ({ order, notes }, context) =>
  page([`Saved ${orderLine(order, context.now, { lines: 30 })}`, remarks(notes), pageLink(order.id, context)]);

const addNotes: Renderer<"add_notes"> = ({ saved, notes }, { now }) =>
  page([
    section(`Saved ${count(saved.length, "note")}`, saved.map((note) => `${note.type} ${noteLine(note, now, { project: true, max: 80 })}`), { limit: 60 }),
    remarks(notes)
  ]);

const askMaker: Renderer<"ask_maker"> = ({ saved, notes }, context) =>
  page([
    section(`In the person's queue: ${count(saved.length, "question")}`, saved.map((task) => taskLine(task, context.now, { project: true }))),
    remarks(notes),
    "Do not wait for them. Carry on with what does not depend on the answer. It will show in workshop_overview and get_project.",
    ...saved.slice(0, 1).map((task) => pageLink(task.projectId ?? task.id, context))
  ]);

const addFile: Renderer<"add_file"> = ({ file, upload }, context, input) => {
  if (file) {
    return page([
      `Stored ${fileLine(file)}`,
      file.analysis === "pending" && "Open it with read_file in a moment to see what was read from it.",
      pageLink(file.id, context)
    ]);
  }
  if (!upload) return "Nothing was stored. Send the content in `text`, or call again without it to get an upload link.";
  const { dropPage } = context;
  return page([
    `Not stored yet. Send the bytes of ${clip(input.name, 200)} to this link before ${clock(new Date(upload.expiresAt))} (up to ${bytes(upload.maxBytes)}):`,
    fenced(upload.curl),
    `Link: ${upload.url} (${upload.method}, works once)`,
    "The reply names the new file, such as F-26. Open that with read_file to see what was read from it.",
    `If you cannot run commands or reach the network, ask the person to add the file themselves${dropPage ? ` on this page: ${address(dropPage, context)}` : ", on the page of the project it belongs to"}.`
  ]);
};

const undo: Renderer<"undo"> = ({ undone, summary }) => `${sentence(flat(summary))} That was ${undone.id}.`;

const remove: Renderer<"remove"> = ({ removed, summary }) => `Removed ${flat(removed)}. ${sentence(flat(summary))} To bring it back, use undo.`;

export const RENDERERS: { readonly [N in ToolName]: Renderer<N> } = {
  workshop_overview: workshopOverview,
  search,
  fetch: fetchOne,
  get_project: getProject,
  find_stock: findStock,
  recall,
  read_file: readFile,
  get_shopping: getShopping,
  save_project: saveProject,
  save_version: saveVersion,
  save_run: saveRun,
  save_stock: saveStock,
  save_order: saveOrder,
  add_notes: addNotes,
  ask_maker: askMaker,
  add_file: addFile,
  undo,
  remove
};
