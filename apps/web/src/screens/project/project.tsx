/** One project: what comes next, and everything needed to carry on. */
import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { Archive, Bot, ChevronDown, Pencil, Trash2 } from "lucide-react";
import { STAGES } from "@benchledger/core/contract/entities";
import type { ProjectDetail } from "@benchledger/core/contract";
import { ApiError } from "../../api/client.js";
import { useAct, useOp } from "../../api/hooks.js";
import { useNow } from "../../api/queue.js";
import { Button, ButtonLink, Empty, Menu, Page, Panel, Problem, Tabs, Waiting, cx, say } from "../../kit/index.js";
import FilesTab from "./files.js";
import { isBlank, nextStep } from "./next-step.js";
import type { NextStep } from "./next-step.js";
import NotesTab from "./notes.js";
import Overview from "./overview.js";
import { EditProject } from "./overview-details.js";
import { COPY, useHandOver } from "./overview-handover.js";
import { filesNow, notesNow, waitingHere } from "./overview-state.js";
import PartsTab from "./parts.js";
import { JudgeForm } from "./overview-verdict.js";
import { NextVersion } from "./overview-version-form.js";
import { NextButton } from "./project-next.js";
import type { ProjectForm } from "./project-next.js";
import css from "./project.module.css";
import RunsTab from "./runs.js";
import StepsTab from "./steps.js";
import { runsTitle, usePhone } from "./tab.js";
import type { ProjectTab } from "./tab.js";

const TABS: Record<string, ProjectTab> = { "": Overview, versions: Overview, tasks: Overview, checks: Overview, parts: PartsTab, steps: StepsTab, runs: RunsTab, files: FilesTab, notes: NotesTab };
const BACK = { href: "/projects", label: "Projects" };

export default function Project() {
  const { project: slug = "", tab = "", open } = useParams<{ project: string; tab?: string; open?: string }>();
  const { data, error, refetch } = useOp("get_project", { project: slug });
  const now = useNow();
  const phone = usePhone();
  // While another project loads, the last one is still in hand. Showing it under the new address would be a lie.
  const project = data && (data.slug === slug || data.id === slug) ? data : undefined;
  if (!project && error instanceof ApiError && error.code === "not_found") return <Gone message={error.message} />;
  if (!project) return <Page title="Project" back={BACK}>{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting rows={3} height="9rem" />}</Page>;
  const base = `/projects/${project.slug}`;
  const Tab = TABS[tab] ?? Overview;
  // On a phone each of these is a page of its own, with its own title and way back.
  if (phone && Tab !== Overview) return <Tab project={project} open={open ?? null} />;
  const next = nextStep(project, now);
  return (
    <Page title={project.name} line={next.line} back={BACK} actions={<Actions project={project} next={next} phone={phone} />}>
      {!phone && (
        <Tabs
          label={project.name} current={Tab === Overview ? base : `${base}/${tab}`}
          tabs={[
            { href: base, label: "Overview", count: waitingHere(project, now).length, flag: true },
            { href: `${base}/parts`, label: project.stage === "done" ? "Parts in it" : "Parts", count: project.parts.decide || project.parts.total, flag: project.parts.decide > 0 },
            { href: `${base}/steps`, label: "Build steps", count: project.steps.length },
            { href: `${base}/runs`, label: runsTitle(project.runs), count: project.runs.length },
            { href: `${base}/files`, label: "Files", count: filesNow(project).length },
            { href: `${base}/notes`, label: "Notes", count: notesNow(project).length }
          ]}
        />
      )}
      <Tab project={project} open={open ?? null} />
    </Page>
  );
}

/** Trying again cannot help when a project was removed, so this offers the ways on instead. */
function Gone({ message }: { message: string }) {
  return (
    <Page title="Not here" back={BACK}>
      <Panel>
        <Empty title={message} action={<><ButtonLink href="/projects">See all projects</ButtonLink><ButtonLink look="quiet" href="/activity">See what changed</ButtonLink></>}>
          If it was removed by mistake, undo that from the list of changes.
        </Empty>
      </Panel>
    </Page>
  );
}

function Actions({ project, next, phone }: { project: ProjectDetail; next: NextStep; phone: boolean }) {
  const [form, setForm] = useState<ProjectForm | "edit" | null>(null);
  const version = project.allVersions.find((one) => one.isCurrent);
  const [, go] = useLocation();
  const save = useAct("save_project", { said: ({ project: saved }, input) => (input.archived ? `${saved.name} is archived` : `${saved.name}: ${say.STAGE[saved.stage].toLowerCase()}`) });
  const remove = useAct("remove", { said: `Removed ${project.name}`, onDone: () => go("/projects") });
  const { copy, byHand } = useHandOver(project);
  // A page with next to nothing on it offers this in the middle of the screen.
  const canCopy = !project.archivedAt && !isBlank(project);
  const nothing = !next.action && !next.also;
  // A phone has room for what comes next. Everything else is behind the dots.
  const copyInMenu = canCopy && phone && !nothing;
  return (
    <div className={cx(css.actions, phone && nothing && !canCopy && css.alone)}>
      {next.action && <NextButton key="main" project={project} action={next.action} onForm={setForm} className={css.next} />}
      {next.also && <NextButton key="also" project={project} action={next.also} onForm={setForm} look="plain" className={css.next} />}
      {!phone && (
        <Menu label={`Stage: ${say.STAGE[project.stage]}. Change it`} items={STAGES.map((stage) => ({ label: say.STAGE[stage], current: stage === project.stage, onSelect: () => stage !== project.stage && save.mutate({ project: project.id, stage }) }))}>
          <span className={css.stage}>{say.STAGE[project.stage]}<ChevronDown aria-hidden /></span>
        </Menu>
      )}
      {canCopy && !copyInMenu && <Button className={css.next} icon={<Bot aria-hidden />} onClick={copy}>{COPY}</Button>}
      <Menu
        label={`More for ${project.name}`}
        items={[
          copyInMenu && { label: COPY, icon: <Bot />, onSelect: copy },
          { label: "Edit details", icon: <Pencil />, onSelect: () => setForm("edit") },
          !project.archivedAt && { label: "Archive", icon: <Archive />, onSelect: () => save.mutate({ project: project.id, archived: true }) },
          { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: project.id }) }
        ]}
      />
      {byHand}
      {/* Beside the buttons, not inside them: a dialog stays open when an answer in it changes what comes next. */}
      {form === "edit" && <EditProject project={project} onClose={() => setForm(null)} />}
      {form === "version" && <NextVersion project={project} onClose={() => setForm(null)} />}
      {form === "judge" && version && <JudgeForm project={project} version={version} onClose={() => setForm(null)} />}
    </div>
  );
}
