/** One box that looks everywhere: places first, then whole words, then parts of words. */
import type { PlaceHit, SearchHit } from "../contract/index.js";
import { isOnlyWanted } from "../rules/readiness.js";
import { say } from "../rules/units.js";
import { holding, sameNameKey, words } from "../rules/words.js";
import type { SearchMatch, Store } from "../store/store.js";
import { asCode } from "../store/tables.js";
import type { Handler } from "./context.js";
import { saysWhat } from "./finding.js";
import { Views } from "./views.js";
import { OUTCOME_WORD, STAGE_WORD, VERDICT_WORD, brief } from "./words.js";

const ROWS = "SELECT id, type, title, body AS snippet, projectId, 0 AS score FROM search_rows";
const TYPES: readonly SearchHit["type"][] = ["item", "project", "version", "run", "note", "order", "file", "task", "need"];

export const search: Handler<"search"> = (ctx, input) => {
  const { store } = ctx;
  const views = new Views(store);
  const limit = input.limit ?? 15;
  const code = asCode(input.query) ?? store.aliasOf(input.query);
  const near = !input.types || input.types.includes("item") ? places(store, input.query) : [];
  const direct = code ? store.db.all<SearchMatch>(`${ROWS} WHERE id = ?`, [code]) : [];
  const inside = near.length ? store.db.all<SearchMatch>(`${ROWS} WHERE id IN (SELECT id FROM items WHERE location IN (${near.map(() => "?").join(",")}) AND "archivedAt" IS NULL) ORDER BY title LIMIT ?`, [...near.map((place) => place.name), limit]) : [];
  const { hits, closest } = matches(store, input.query, input.types ?? [], Math.max(limit + 1, 40));
  const ranked = likeliest(input.query, hits, near);
  const found = new Map([...direct, ...inside, ...ranked].map((hit) => [hit.id, hit]));
  return {
    results: [...found.values()].slice(0, limit).map((hit) => {
      const type = hit.type as SearchHit["type"];
      return { id: hit.id, type, title: hit.title, snippet: brief(hit.snippet, 180), about: about(views, type, hit), projectId: hit.projectId };
    }),
    places: near,
    ...(closest && ranked.length > 0 && direct.length === 0 && near.length === 0 ? { closest } : {})
  };
};

/**
 * What goes by the words themselves comes before what mentions them: the project
 * before its files, the screws in the drawer before the project that needs some.
 * With a place found, "2" is that drawer and not a 2 mm key in another one. Whoever
 * gives the whole name of a place asks what is in it, so only a thing with that very name comes along.
 */
function likeliest(query: string, hits: readonly SearchMatch[], places: readonly PlaceHit[]): SearchMatch[] {
  const key = sameNameKey(query);
  if (!key) return [...hits];
  if (places.some((place) => sameNameKey(place.name) === key)) return hits.filter((hit) => sameNameKey(hit.title) === key);
  const holds = holding(key);
  const called = (hit: SearchMatch): boolean => (hit.type === "project" || hit.type === "item") && holds(sameNameKey(hit.title));
  const rest = hits.filter((hit) => !called(hit));
  return [...hits.filter(called), ...(places.length ? rest.filter((hit) => holds(sameNameKey(`${hit.title} ${hit.snippet}`))) : rest)];
}

/** Every word first, also in the middle of one: "glue" is in Superglue. When that finds nothing, a number still being typed, and then any word that says what it is. */
function matches(store: Store, query: string, types: readonly string[], limit: number): { hits: readonly SearchMatch[]; closest?: true } {
  const all = store.search(query, { types, limit });
  const terms = words(query).slice(0, 8);
  const among = types.length ? types : TYPES;
  // "a" and "2" are in the middle of nearly everything.
  const inside = terms.length === 0 || terms.some((word) => word.length < 3) || all.length >= limit ? [] : store.db.all<SearchMatch>(
    `${ROWS} WHERE type IN (${among.map(() => "?").join(",")}) AND ${terms.map(() => "title LIKE ?").join(" AND ")} ORDER BY length(title), title LIMIT ?`,
    [...among, ...terms.map((term) => `%${term}%`), limit]
  );
  if (all.length || inside.length) return { hits: [...all, ...inside] };
  const begun = store.search(query, { types, limit, mode: "typing" });
  if (begun.length) return { hits: begun };
  const telling = terms.filter(saysWhat);
  const near = store.search(telling.join(" "), { types, limit, mode: "any" });
  // Somebody after a hex key is helped by the hex drivers, not by every screw that mentions hex.
  const called = near.filter((hit) => words(hit.title).some((word) => telling.some((term) => word.startsWith(term))));
  return { hits: called.length ? called : near, closest: true };
}

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function places(store: Store, query: string): PlaceHit[] {
  const key = sameNameKey(query);
  if (!key) return [];
  const holds = holding(key);
  const here = store.db.all<PlaceHit>(`SELECT location AS name, COUNT(*) AS count FROM items WHERE "deletedAt" IS NULL AND "archivedAt" IS NULL AND location IS NOT NULL GROUP BY location`);
  return here.filter(({ name }) => holds(sameNameKey(name))).sort((a, b) => byName.compare(a.name, b.name)).slice(0, 5);
}

const LEVEL_WORD = { plenty: "Plenty", low: "Low", out: "None left" };
const NOTE_WORD = { note: "Note", decision: "Decision", fact: "Fact", lesson: "Lesson", problem: "Problem" };
const ORDER_WORD = { ordered: "On the way", shipped: "On the way", arrived: "Arrived", cancelled: "Cancelled" };

/** What a person needs to tell one thing from another, without field names. */
function about(views: Views, type: SearchHit["type"], { id, projectId }: SearchMatch): string | null {
  const { store } = views;
  const project = views.projectName(projectId);
  const line = (...parts: (string | null | undefined)[]): string | null => parts.filter(Boolean).join(", ") || null;
  switch (type) {
    case "item": {
      const row = views.itemRow(id);
      if (!row) return null;
      if (row.kind === "machine") return line("Machine", row.location);
      if (isOnlyWanted(row)) return "To buy";
      const { builtInto } = views.itemBrief(row);
      if (builtInto) return `None left, built into ${builtInto}`;
      const amount = row.quantity === 0 ? "None left" : row.quantity !== null ? `${row.confidence === "counted" ? "" : "about "}${say(row.quantity, row.unit)}` : row.level ? LEVEL_WORD[row.level] : row.kind === "tool" ? "Tool" : "Not counted";
      return line(amount.charAt(0).toUpperCase() + amount.slice(1), row.location ?? "no place yet");
    }
    case "need": return project && `Needed for ${project}`;
    case "project": {
      const row = views.projectRow(id);
      return row ? line(row.archivedAt ? "Archived" : `Project, ${STAGE_WORD[row.stage]}`) : null;
    }
    case "version": {
      const row = store.get("versions", id);
      return line(project, row && row.verdict !== "untested" ? VERDICT_WORD[row.verdict] : null);
    }
    case "run": {
      const row = store.get("runs", id);
      return line(project ?? views.itemRow(row?.machineId)?.name, row?.outcome ? OUTCOME_WORD[row.outcome] : row?.status === "running" ? "running now" : null);
    }
    case "note": return line(NOTE_WORD[store.get("notes", id)?.type ?? "note"], project);
    case "order": return ORDER_WORD[store.get("orders", id)?.status ?? "ordered"];
    case "file": return line(brief(store.get("files", id)?.note, 60).replace(/\.$/u, ""), project);
    case "task": {
      const row = store.get("tasks", id);
      return line(row?.status === "open" ? (row.who === "you" ? "Waiting for you" : "For an assistant") : row?.answer ? `Answered: ${brief(row.answer, 60)}` : "Done", project);
    }
  }
}
