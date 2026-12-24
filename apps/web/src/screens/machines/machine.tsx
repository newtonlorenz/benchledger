/** One machine: what it is doing, what is loaded, how it has been doing, and what is known about it. */
import { useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { Archive, Plus } from "lucide-react";
import type { MachineView } from "@benchledger/core/contract";
import { useAct, useOp } from "../../api/hooks.js";
import { useNow } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { newestFirst } from "../../flows/run-settings.js";
import { sayProblem } from "../../flows/run-words.js";
import { Button, Cover, Empty, Facts, Markdown, Mat, OutcomeMark, Page, Panel, Problem, Tape, Waiting, say } from "../../kit/index.js";
import { OpenRun } from "../project/runs-detail.js";
import { RunRow } from "../project/runs-row.js";
import { runsTitle } from "../project/tab.js";
import { MachineMenu, StartOn } from "./actions.js";
import { LessonList, LessonRow, useLessons } from "./lessons.js";
import { Loaded } from "./loaded.js";
import css from "./machine.module.css";
import { Now } from "./now.js";
import { Recipe } from "./recipe.js";
import { useLoadedStock } from "./slots.js";
import { habits, hours, lineFor, sizeOf, workOf } from "./state.js";
import { Trouble } from "./trouble.js";

const BACK = { href: "/machines", label: "Machines" };

export function OneMachine({ id }: { id: string }) {
  const { data, error, refetch } = useOp("list_machines", {});
  const [params] = useSearchParams();
  const [, go] = useLocation();
  const now = useNow();
  if (!data) return <Page title="Machine" back={BACK}><Panel>{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting />}</Panel></Page>;
  const view = data.machines.find((row) => row.item.id.toLowerCase() === id.toLowerCase());
  const base = `/machines/${view?.item.id ?? id}`;
  const run = params.get("run");
  // What a machine made stays, also when the machine is gone.
  if (run) {
    const back = { href: base, label: view?.item.name ?? "The machine" };
    return <OpenRun id={run} runs={view?.runs ?? []} back={base} hrefOf={(code) => `${base}?run=${code}`} frame={(title, children) => <Page title={title} back={back}>{children}</Page>} />;
  }
  if (!view) return <PutAway id={id} />;
  return (
    <Page title={view.item.name} line={lineFor(view, now)} back={BACK} actions={<><StartOn view={view} main /><MachineMenu view={view} onGone={() => go("/machines")} /></>}>
      <Overview view={view} now={now} base={base} />
    </Page>
  );
}

function Overview({ view, now, base }: { view: MachineView; now: number; base: string }) {
  const stock = useLoadedStock([view]);
  const { running, waiting, planned } = workOf(view, now);
  const active = running.length + waiting.length + planned.length > 0;
  return (
    <div className={css.columns}>
      <div className={css.work}>
        {(active || view.machine.problem) && <Panel className={css.now}><Trouble view={view} /><Now view={view} now={now} /></Panel>}
        {view.recipes.length > 0 && <Recipes view={view} />}
        <Runs view={view} base={base} />
      </div>
      <div className={css.aside}>
        <Panel title="Loaded" className={css.loaded}><Loaded view={view} stock={stock} canAdd /></Panel>
        <Results view={view} />
        <About view={view} />
        <Notes view={view} />
      </div>
    </div>
  );
}

function Recipes({ view }: { view: MachineView }) {
  return (
    <Panel title="Recipes" action={<Link href={`/machines/what-worked?machine=${view.item.id}`} className={css.all}>All recipes and lessons</Link>}>
      <div className={css.recipes}>{view.recipes.slice(0, 4).map((run) => <Recipe key={run.id} run={run} hideMachine />)}</div>
    </Panel>
  );
}

function Runs({ view, base }: { view: MachineView; base: string }) {
  const [all, setAll] = useState(false);
  const runs = view.runs.filter((run) => run.status === "done" || run.status === "cancelled").sort(newestFirst);
  if (runs.length === 0) return <Panel title="Made on it"><Empty title="Nothing finished yet">What is made here shows up with its settings and how it came out.</Empty></Panel>;
  const shown = all ? runs : runs.slice(0, 8);
  return (
    <Panel title={view.machine.type === "3d_printer" ? runsTitle(runs) : "Jobs"} flush>
      <ul>{shown.map((run) => <RunRow key={run.id} run={run} runs={view.runs} href={`${base}?run=${run.id}`} about="machine" />)}</ul>
      {shown.length < runs.length ? <Button look="quiet" className={css.more} onClick={() => setAll(true)}>Show {runs.length - shown.length} older</Button>
        : view.stats.total > runs.length && <p className={css.more}>These are the latest {runs.length} of {view.stats.total}. <Link href={`/machines/what-worked?machine=${view.item.id}`}>Search the older ones</Link></p>}
    </Panel>
  );
}

/** Counts of what people said, and nothing made up from them. */
function Results({ view }: { view: MachineView }) {
  const { total, good, usable, failed, minutes } = view.stats;
  if (total === 0) return null;
  const unsaid = total - good - usable - failed;
  const often = habits(view.runs);
  return (
    <Panel title="How it has been doing">
      <ul className={css.results}>
        {([["good", good], ["usable", usable], ["failed", failed]] as const).filter(([, count]) => count > 0).map(([outcome, count]) => <li key={outcome}><OutcomeMark outcome={outcome} /><b>{count}</b></li>)}
        {unsaid > 0 && <li><span>No result</span><b>{unsaid}</b></li>}
        {minutes > 0 && <li><span>Time spent</span><b>{hours(minutes)}</b></li>}
      </ul>
      {often.length > 0 && <p className={css.often}>Keeps coming back: {often.map(({ problem, count }) => `${sayProblem(problem)} (${count} times)`).join(", ")}.</p>}
    </Panel>
  );
}

function About({ view }: { view: MachineView }) {
  const { item, machine } = view;
  return (
    <Panel title="About it">
      {item.photoId && <Mat scale={18} className={css.photo}><Cover id={item.photoId} name={item.name} /></Mat>}
      <Facts
        rows={[
          ["Type", say.MACHINE[machine.type]],
          ["Room for", machine.volume && sizeOf(machine.volume)],
          ["Place", item.location && <Tape>{item.location}</Tape>],
          ["Make", [item.brand, item.model].filter(Boolean).join(" ")],
          ...Object.entries(item.specs).map(([key, value]) => say.setting(key, value)),
          ["More", item.url && <a href={item.url} target="_blank" rel="noreferrer noopener">Its web page</a>]
        ]}
      />
      {item.notes && <Markdown className={css.remember!}>{item.notes}</Markdown>}
    </Panel>
  );
}

/** What was written down for it, and every lesson that mentions it. */
function Notes({ view }: { view: MachineView }) {
  const { data } = useOp("get_item", { item: view.item.id });
  const lessons = useLessons(view.item);
  const flow = useFlow();
  if (!data) return null;
  const own = data.notes.filter((note) => !note.supersededBy);
  const notes = [...own, ...lessons.filter((lesson) => !own.some((note) => note.id === lesson.id))];
  const add = <Button size="small" icon={<Plus />} onClick={() => flow.open("note", { itemId: view.item.id })}>Add a note</Button>;
  return (
    <Panel title="Notes and lessons" action={notes.length > 0 && add}>
      {notes.length === 0 ? <Empty title="Nothing written down" action={add}>Quirks, maintenance and what you learned about this machine.</Empty>
        : <LessonList>{notes.map((note) => <LessonRow key={note.id} note={note} />)}</LessonList>}
    </Panel>
  );
}

/** Not on the list: gone, or put away and easy to bring back. */
function PutAway({ id }: { id: string }) {
  const { data, error } = useOp("get_item", { item: id });
  const back = useAct("save_stock", { said: (output) => `${output.saved[0]!.name} is back` });
  if (!data) return <Page title="Machine" back={BACK}><Panel>{error ? <Problem error={error} /> : <Waiting />}</Panel></Page>;
  const { item } = data;
  return (
    <Page title={item.name} back={BACK}>
      <Panel>
        {item.kind === "machine"
          ? <Empty title="You no longer have this one" icon={<Archive aria-hidden />} action={<Button busy={back.isPending} onClick={() => back.mutate({ items: [{ item: item.id, archived: false }] })}>Bring it back</Button>}>{data.runs.length ? "What it made is kept, with its recipes." : "Nothing was made on it."}</Empty>
          : <Empty title="This is not a machine">Find it <Link href={`/stock/${item.id}`}>in your stock</Link>.</Empty>}
      </Panel>
    </Page>
  );
}
