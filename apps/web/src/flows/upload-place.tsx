/** Where new files belong: a project and version, a stock item, or a print or job. */
import type { OpInput } from "@benchledger/core/contract";
import type { UploadPlace } from "../api/upload.js";
import { useOp } from "../api/hooks.js";
import { Choice, Select, say } from "../kit/index.js";
import css from "./upload.module.css";

type PlaceKind = "project" | "item" | "run";
export interface Place {
  kind: PlaceKind;
  project: string;
  version: string;
  item: string;
  run: string;
}

export function toUpload(place: Place): UploadPlace {
  if (place.kind === "project") return { project: place.project, ...(place.version ? { version: place.version } : {}) };
  return place.kind === "item" ? { item: place.item } : { run: place.run };
}

/** The same place for a file that is there already and has to move. */
export function toMove(place: Place, runs: readonly { id: string; projectId?: string | null }[]): Pick<OpInput<"save_file">, "project" | "version" | "item" | "run"> {
  if (place.kind === "project") return { ...toUpload(place), item: null, run: null };
  if (place.kind === "item") return { project: null, version: null, item: place.item, run: null };
  return { project: runs.find((run) => run.id === place.run)?.projectId ?? null, item: null, run: place.run };
}

export const isSettled = (place: Place): boolean => place[place.kind] !== "";

/** What the place is called, once the lists have loaded. */
export function usePlaces(place: Place) {
  const projects = useOp("list_projects", {});
  const items = useOp("find_stock", { limit: 2000 }, { enabled: place.kind === "item" });
  const runs = useOp("workshop_overview", {}, { enabled: place.kind === "run" });
  const run = useOp("fetch", { id: place.run }, { enabled: place.kind === "run" && place.run !== "" && runs.isSuccess && !runs.data.runs.some((row) => row.id === place.run) });
  const lists = {
    project: projects.data?.projects ?? [],
    item: items.data?.results[0]?.items ?? [],
    run: [...(run.data ? [{ id: run.data.id, title: run.data.title }] : []), ...(runs.data?.runs ?? [])]
  };
  // On the page of a project its short name is known before its number.
  const project = lists.project.find((row) => row.id === place.project || row.slug === place.project);
  const version = project?.versions.find((row) => row.id === (place.version || project.currentVersion?.id));
  const name = {
    project: [project?.name, version?.label].filter(Boolean).join(", "),
    item: lists.item.find((row) => row.id === place.item)?.name,
    run: lists.run.find((row) => row.id === place.run)?.title
  }[place.kind];
  return { lists, project, name: name || { project: "the project", item: "stock", run: "the job" }[place.kind] };
}

export function PlacePicker({ place, places, problem, onChange }: { place: Place; places: ReturnType<typeof usePlaces>; problem: string | null; onChange: (place: Place) => void }) {
  const { lists, project } = places;
  const pick = (change: Partial<Place>): void => onChange({ ...place, ...change });
  return (
    <div className={css.place}>
      <Choice
        label="Where does it belong?" value={place.kind} onChange={(kind) => pick({ kind })}
        options={[{ value: "project", label: "A project" }, { value: "item", label: "Something in stock" }, { value: "run", label: "A print or job" }]}
      />
      {place.kind === "project" && (
        <div className={css.pair}>
          <Select label="Project" problem={problem} value={project?.id ?? ""} onChange={(event) => pick({ project: event.target.value, version: "" })}>
            {!project && <option value="">Choose one</option>}
            {lists.project.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </Select>
          {project && project.versions.length > 0 && (
            <Select label="Version" value={place.version || project.currentVersion?.id} onChange={(event) => pick({ version: event.target.value })}>
              {project.versions.toReversed().map((row) => <option key={row.id} value={row.id}>{row.label}{row.id === project.currentVersion?.id ? " (current)" : ""}</option>)}
            </Select>
          )}
        </div>
      )}
      {place.kind === "item" && (
        <Select label="Stock item" problem={problem} value={place.item} onChange={(event) => pick({ item: event.target.value })}>
          <option value="">Choose one</option>
          {lists.item.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </Select>
      )}
      {place.kind === "run" && (
        <Select label="Print or job" problem={problem} value={place.run} onChange={(event) => pick({ run: event.target.value })}>
          <option value="">Choose one</option>
          {lists.run.map((row) => <option key={row.id} value={row.id}>{row.title}{"startedAt" in row && row.startedAt ? `, ${say.day(row.startedAt)}` : ""}</option>)}
        </Select>
      )}
    </div>
  );
}
