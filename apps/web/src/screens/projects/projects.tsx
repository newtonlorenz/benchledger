/** Every project: what is on the go first, then ideas, then what is finished. */
import { useState } from "react";
import { useSearchParams } from "wouter";
import { FolderKanban, Plus } from "lucide-react";
import type { ProjectSummary } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { useNow, waitingFor } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { Button, ButtonLink, Empty, Page, Panel, Problem, TextField, Waiting } from "../../kit/index.js";
import { ProjectCard } from "../bench/bench.js";
import { counted, forCard, headline, matching, shelves } from "./projects-state.js";
import css from "./projects.module.css";

const ENOUGH_TO_FILTER = 8;

export default function Projects() {
  const flow = useFlow();
  const [address, setAddress] = useSearchParams();
  const query = address.get("q") ?? "";
  const showArchived = address.get("archived") === "1";
  const { data, error, refetch } = useOp("list_projects", {});
  const archived = useOp("list_projects", { archived: true });
  const overview = useOp("workshop_overview", {});
  const now = useNow();
  const start = <Button look="main" icon={<Plus aria-hidden />} onClick={() => flow.open("project")}>New project</Button>;
  if (!data) return <Page title="Projects">{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting rows={2} height="16rem" />}</Page>;

  const set = (key: string, value: string | null): void =>
    setAddress((last) => {
      const next = new URLSearchParams(last);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });

  const projects = overview.data ? counted(data.projects, waitingFor(overview.data, now)) : data.projects;
  const putAway = archived.data?.projects ?? [];
  const found = matching(projects, query);
  const foundAway = matching(putAway, query);
  const { working, ideas, finished } = shelves(found);
  const nothing = projects.length === 0;
  const many = projects.length + putAway.length > ENOUGH_TO_FILTER;

  return (
    <Page title="Projects" line={headline(projects)} actions={!nothing && start}>
      {many && (
        <div className={css.filter}>
          <TextField label="Filter projects" hideLabel type="search" placeholder="Filter by name, tag or words" value={query} onChange={(event) => set("q", event.target.value)} />
        </div>
      )}
      {nothing && (
        <Panel>
          <Empty icon={<FolderKanban aria-hidden />} title={putAway.length ? "Everything is archived" : "No projects yet"} action={<>{start}<ButtonLink href="/connect">Connect an assistant</ButtonLink></>}>
            A name is enough to start one. Your assistant can set one up for you too.
          </Empty>
        </Panel>
      )}
      {query && found.length === 0 && !nothing && (
        <Panel>
          <Empty title={`No project matches "${query}"`} action={<Button onClick={() => set("q", null)}>Clear the filter</Button>} />
        </Panel>
      )}
      <Shelf title="On the go" projects={working} bare={ideas.length + finished.length === 0 && !showArchived} />
      <Shelf title="Ideas" projects={ideas} />
      <Shelf title="Finished" projects={finished} />
      {showArchived && <Shelf title="Archived" projects={foundAway} />}
      {(foundAway.length > 0 || (showArchived && putAway.length > 0)) && <div className={css.away}><Button look="quiet" aria-expanded={showArchived} onClick={() => set("archived", showArchived ? null : "1")}>{showArchived ? "Hide archived" : `Show ${foundAway.length} archived`}</Button></div>}
    </Page>
  );
}

const FIRST = 24;

/** `bare` leaves out the title when it is the only shelf, because the page title already says it. */
function Shelf({ title, projects, bare }: { title: string; projects: readonly ProjectSummary[]; bare?: boolean }) {
  const [all, setAll] = useState(false);
  const { data } = useOp("workshop_overview", {});
  const now = useNow();
  if (projects.length === 0) return null;
  const shown = all ? projects : projects.slice(0, FIRST);
  return (
    <section className={css.shelf} aria-label={title}>
      <h2 className={bare ? "visually-hidden" : undefined}>{title}</h2>
      <ul>
        {shown.map((project) => (
          <li key={project.id}>
            <ProjectCard project={forCard(project)} runs={data?.runs} now={now} />
            {project.forYou > 0 && project.stage !== "done" && !project.archivedAt && <span className={css.you}>{project.forYou} for you</span>}
          </li>
        ))}
      </ul>
      {projects.length > shown.length && <Button look="quiet" onClick={() => setAll(true)}>Show {projects.length - shown.length} more</Button>}
    </section>
  );
}
