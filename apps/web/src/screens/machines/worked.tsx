/** Recipes and lessons: which settings worked, which did not, and what was learned. */
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useSearchParams } from "wouter";
import { ChevronDown, Search } from "lucide-react";
import type { MachineView, Note, OpInput, OpOutput, Run } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { kindOf } from "../../flows/run-remembered.js";
import { settingsOf } from "../../flows/run-settings.js";
import { Empty, Page, Panel, Problem, Select, Tabs, TextField, Waiting } from "../../kit/index.js";
import { OpenRun } from "../project/runs-detail.js";
import { RunRow } from "../project/runs-row.js";
import { LearnedRow, LessonList, LessonRow } from "./lessons.js";
import { hrefOf } from "./now.js";
import { readQuestion } from "./question.js";
import { Recipe } from "./recipe.js";
import css from "./worked.module.css";

const HERE = "/machines/what-worked";
const TITLE = "Recipes and lessons";
/** Fewer than this are quicker to read than to search. */
const SEARCH_FROM = 9;

export const MachineTabs = ({ current }: { current: string }) => <Tabs label="Machines" current={current} tabs={[{ href: "/machines", label: "Machines" }, { href: HERE, label: TITLE }]} />;

export function RecipesAndLessons() {
  const machines = useOp("list_machines", {}).data?.machines ?? [];
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get("q") ?? "");
  const set = (name: string, value: string): void => setParams((before) => {
    const next = new URLSearchParams(before);
    if (value) next.set(name, value);
    else next.delete(name);
    // Another list may not have the one the link was about.
    next.delete("run");
    next.delete("note");
    return next;
  }, { replace: true });
  // The address follows a moment later, so typing stays quick and the search can still be shared.
  const asked = params.get("q") ?? "";
  useEffect(() => {
    if (text.trim() === asked) return undefined;
    const timer = window.setTimeout(() => set("q", text.trim()), 220);
    return () => window.clearTimeout(timer);
  });

  const question = readQuestion(asked, machines);
  const picked = params.get("machine");
  const machineId = picked === "any" ? "" : (picked ?? question.machineId ?? "");
  const material = params.get("material") ?? "";
  const narrowed = Boolean(asked || machineId || material);
  // Someone who came here with a question keeps the fields, also when it is cleared.
  const [searching] = useState(narrowed);
  const input: OpInput<"recall"> = { ...(question.words ? { query: question.words } : {}), ...(machineId ? { machine: machineId } : {}), ...(material ? { material } : {}), limit: 40 };
  const { data, error, refetch, isPlaceholderData } = useOp("recall", input);

  const marked = params.get("run");
  const listed = !data || [...data.recipes, ...data.runs].some((run) => run.id === marked);
  const opened = params.get("open") ?? (marked && !listed ? marked : null);
  if (opened) return <OpenRun id={opened} runs={[]} back={HERE} hrefOf={(id) => `${HERE}?open=${id}`} frame={(title, children) => <Page title={title} back={{ href: HERE, label: TITLE }}>{children}</Page>} />;
  const many = data ? data.recipes.length + data.runs.length + data.lessons.length >= SEARCH_FROM : false;
  return (
    <Page title={TITLE}>
      <MachineTabs current={HERE} />
      {(many || narrowed || searching) && (
        <search className={css.ask}>
          <TextField label="Search" type="search" placeholder="PETG lid" value={text} onChange={(event) => setText(event.target.value)} after={<Search aria-hidden className={css.icon} />} className={css.words} enterKeyHint="search" />
          <Materials value={material} onChange={(value) => set("material", value)} />
          <Select label="Machine" value={machineId} onChange={(event) => set("machine", event.target.value || (question.machineId ? "any" : ""))}>
            <option value="">Any machine</option>
            {machines.map(({ item }: MachineView) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </search>
      )}
      <div className={css.found} aria-busy={isPlaceholderData}>
        {!data ? <Panel>{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting />}</Panel>
          : <Found key={String(narrowed)} found={data} narrowed={narrowed} run={marked} note={params.get("note")} />}
      </div>
    </Page>
  );
}

/** "PETG", not every spool of it. */
function Materials({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const materials = useOp("find_stock", { kind: "material", limit: 1000 }).data?.results[0]?.items ?? [];
  const kinds = [...new Set([value || null, ...materials.map((item) => kindOf(`${item.specs.material ?? ""} ${item.name}`))])].filter((kind) => kind !== null).sort((a, b) => a.localeCompare(b));
  return (
    <Select label="Material" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">Any material</option>
      {kinds.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
    </Select>
  );
}

function Found({ found: { recipes, runs, lessons, learned }, narrowed, run: marked, note }: { found: OpOutput<"recall">; narrowed: boolean; run: string | null; note: string | null }) {
  // A link may be about a note that is no lesson, or an old one.
  const { data } = useOp("fetch", { id: note ?? "" }, { enabled: note !== null && !lessons.some((lesson) => lesson.id === note) });
  const extra = note !== null && data?.id === note ? [data.data as Note] : [];
  const shown = [...extra, ...lessons.filter((lesson) => lesson.id !== extra[0]?.id)];
  const bare = (run: Run): number => Number(settingsOf(run.settings).length === 0);
  // Something good without a single setting written down helps nobody much, so it comes last.
  const well = runs.filter((run) => run.outcome === "good" || run.outcome === "usable").sort((a, b) => bare(a) - bare(b));
  const badly = runs.filter((run) => run.outcome === "failed");
  if (recipes.length + runs.length + shown.length + learned.length === 0) {
    return (
      <Panel>
        <Empty title={narrowed ? "Nothing like that yet" : "Nothing to look back on yet"}>
          {narrowed ? "Try fewer words, or any machine." : "When something comes out well, keep it as a recipe. Its settings are then here the next time."}
        </Empty>
      </Panel>
    );
  }
  return (
    <>
      {recipes.length > 0 && <Panel title="Recipes"><div className={css.recipes}>{recipes.map((run) => <Recipe key={run.id} run={run} marked={run.id === marked} />)}</div></Panel>}
      {shown.length + learned.length > 0 && (
        <Panel title="Lessons">
          <LessonList>
            {shown.map((lesson) => <LessonRow key={lesson.id} note={lesson} marked={lesson.id === note} />)}
            {learned.map((version) => <LearnedRow key={version.id} version={version} />)}
          </LessonList>
        </Panel>
      )}
      {well.length > 0 && <Fold title="Went well" count={well.length} open={narrowed || recipes.length === 0 || well.some((run) => run.id === marked)}><div className={css.recipes}>{well.map((run) => <Recipe key={run.id} run={run} marked={run.id === marked} />)}</div></Fold>}
      {badly.length > 0 && <Fold title="Did not work" count={badly.length} open={narrowed || badly.some((run) => run.id === marked)}><ul className={css.rows}>{badly.map((run) => <RunRow key={run.id} run={run} runs={runs} href={hrefOf(run)} about="project" marked={run.id === marked} />)}</ul></Fold>}
    </>
  );
}

function Fold({ title, count, open, children }: { title: string; count: number; open: boolean; children: ReactNode }) {
  return (
    <details className={css.fold} open={open}>
      <summary><h2>{title} <span>{count}</span></h2><ChevronDown aria-hidden /></summary>
      <div>{children}</div>
    </details>
  );
}
