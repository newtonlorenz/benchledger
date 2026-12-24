/** What an address shows: which thing, and which page of it. */

/** One run on its own takes the whole page. */
const runIn = (path: string, search: string): string | null | undefined => {
  const [, , , tab, open] = path.split("/");
  return tab === "runs" ? open : new URLSearchParams(search).get("run");
};

/** The tabs of a project are one place. The build and a run are places of their own. */
export function placeOf(path: string, search: string): string {
  const [, area, thing, tab] = path.split("/");
  return [area, thing, tab === "build" && tab, runIn(path, search)].filter(Boolean).join("/");
}

/** These are all on the overview of a project. */
const ON_OVERVIEW = new Set<string | undefined>(["versions", "tasks", "checks"]);

/** Every tab is a page. An open file lies on top of one, and a filter or a task only shows another part of it. */
export function pageOf(path: string, search: string): string {
  const [, area, thing, tab] = path.split("/");
  return [area, thing, !ON_OVERVIEW.has(tab) && tab, runIn(path, search)].filter(Boolean).join("/");
}
