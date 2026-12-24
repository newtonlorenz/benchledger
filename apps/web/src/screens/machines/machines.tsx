/** The machines: which is free, what each is doing, and what is loaded. */
import { useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { Plus, Printer } from "lucide-react";
import type { Item, MachineView } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { useNow } from "../../api/queue.js";
import { Button, Empty, OutcomeMark, Page, Panel, Problem, Waiting, say } from "../../kit/index.js";
import { MachineMenu, StartOn } from "./actions.js";
import { EditMachine } from "./edit-machine.js";
import { Loaded } from "./loaded.js";
import { OneMachine } from "./machine.js";
import css from "./machines.module.css";
import { Now, hrefOf } from "./now.js";
import { useLoadedStock } from "./slots.js";
import { headline, stateOf, workOf } from "./state.js";
import { Trouble } from "./trouble.js";
import { MachineTabs, RecipesAndLessons } from "./worked.js";

export default function Machines() {
  const { machine } = useParams<{ machine?: string }>();
  if (machine === "what-worked") return <RecipesAndLessons />;
  return machine ? <OneMachine key={machine} id={machine} /> : <AllMachines />;
}

function AllMachines() {
  const { data, error, refetch } = useOp("list_machines", {});
  const now = useNow();
  const [, go] = useLocation();
  const [adding, setAdding] = useState(false);
  const views = data?.machines ?? [];
  const add = (look: "main" | "plain") => <Button look={look} icon={<Plus />} className={css.add} onClick={() => setAdding(true)}>Add a machine</Button>;
  return (
    <Page title="Machines" line={views.length > 0 ? headline(views, now) : undefined}>
      <MachineTabs current="/machines" />
      {!data ? <Panel>{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting rows={3} height="7rem" />}</Panel>
        : views.length === 0 ? <Panel><Empty title="No machines yet" icon={<Printer aria-hidden />} action={add("main")}>Add your printer, mill or soldering station, and see here what is loaded, what it is making and which settings worked.</Empty></Panel>
          : <><Cards views={views} now={now} />{add("plain")}</>}
      {adding && <EditMachine onClose={() => setAdding(false)} onAdded={(id) => go(`/machines/${id}`)} />}
    </Page>
  );
}

function Cards({ views, now }: { views: readonly MachineView[]; now: number }) {
  const stock = useLoadedStock(views);
  // A working machine says more than an idle one.
  const sorted = [...views].sort((a, b) => Number(workOf(b, now).running.length > 0) - Number(workOf(a, now).running.length > 0));
  return <div className={css.cards}>{sorted.map((view) => <Card key={view.item.id} view={view} now={now} stock={stock} />)}</div>;
}

function Card({ view, now, stock }: { view: MachineView; now: number; stock: ReadonlyMap<string, Item> }) {
  const { running, waiting, planned } = workOf(view, now);
  const last = view.runs.find((run) => run.outcome);
  const state = stateOf(view, now);
  return (
    <Panel className={css.card}>
      <header className={css.head}>
        <h2><Link href={`/machines/${view.item.id}`}>{view.item.name}</Link></h2>
        <span className={css.state} data-state={state}>{state}</span>
        <MachineMenu view={view} small />
      </header>
      <Trouble view={view} />
      <Now view={view} now={now} />
      {running.length + waiting.length + planned.length === 0 && (
        <p className={css.last}>{last ? <>Last: <Link href={hrefOf(last)}>{last.title}</Link> <OutcomeMark outcome={last.outcome!} /> {say.ago(last.endedAt ?? last.createdAt, new Date(now))}</> : "Nothing made on it yet."}</p>
      )}
      <Loaded view={view} stock={stock} />
      <StartOn view={view} />
    </Panel>
  );
}
