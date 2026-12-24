/** After the last step: how did it turn out? The same questions as after a print, and one Save writes the whole build down. */
import { useEffect, useRef, useState } from "react";
import { Pencil, RotateCcw } from "lucide-react";
import type { Outcome, ProjectDetail, Run, Step } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { isUnread, linesOf, toMaterials } from "../../flows/run-file.js";
import type { MaterialLine } from "../../flows/run-file.js";
import { Fold } from "../../flows/run-fold.js";
import { MaterialLines, useMaterials } from "../../flows/run-materials.js";
import { AskResult, answerOf, toldOf, untried } from "../../flows/run-outcome.js";
import { RunPhotos } from "../../flows/run-photos.js";
import { Button, ButtonLink, Cover, Mat, say } from "../../kit/index.js";
import { useTogether } from "../shopping/together.js";
import { materialsFor, minutesFor } from "./build-plan.js";
import type { Materials } from "./build-plan.js";
import css from "./build-finish.module.css";

const ASK = "How did the build come out?";
const TITLE: Record<Outcome, string> = { good: "Well done", usable: "Built, with flaws", failed: "Not this time" };
/** The big button at the bottom of the page belongs to this form. */
export const FINISH_FORM = "how-it-came-out";

interface FinishProps {
  project: ProjectDetail;
  steps: readonly Step[];
  /** What it takes that is not in it yet. */
  materials: Materials;
  /** Nothing as long as nobody has said how it came out. */
  run: Run | undefined;
  /** Whether there is an answer to save. */
  onReady: (ready: boolean) => void;
  onSaved: (id: string) => void;
  onAgain: () => void;
}

export function Finish({ project, steps, materials, run, onReady, onSaved, onAgain }: FinishProps) {
  const { together } = useTogether();
  const [told, setTold] = useState<{ id: string; notes: string[] }>();
  // Known at once, not only after the next drawing: two quick presses would build it twice.
  const sending = useRef(false);
  const save = async (said: Parameters<React.ComponentProps<typeof Ask>["onSave"]>[0]): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    // One message and one Undo for all of it.
    await together(async (change) => {
      const { run: saved, notes } = await change("save_run", { project: project.id, process: "assemble", estimateMinutes: minutesFor(steps), ...said });
      // The build is over, so nothing has to be held for it any longer. What it took is let go already.
      const held = project.needs.filter((need) => need.setAside > 0 && !saved.materials.some((use) => use.itemId === need.itemId));
      if (held.length) await change("save_project", { project: project.id, parts: held.map(({ id }) => ({ id, setAside: 0 })) });
      setTold({ id: saved.id, notes });
      onSaved(saved.id);
      return "The build is saved";
    });
    sending.current = false;
  };
  const outcome = run?.outcome;
  return (
    <>
      {outcome && project.coverId && <Mat scale={28} className={css.mat}><Cover id={project.coverId} name={project.name} /></Mat>}
      <h1 data-takes-focus>{outcome ? TITLE[outcome] : ASK}</h1>
      {run?.note && <p className={css.lead}>{run.note}</p>}
      {run && <NeedsCount run={run} notes={told?.id === run.id ? told.notes : []} />}
      <div className={css.form}>
        {!run && <Ask project={project} materials={materials} onReady={onReady} onSave={(said) => void save(said)} />}
        <RunPhotos run={run} />
        {run && <Written run={run} onAgain={onAgain} />}
      </div>
    </>
  );
}

function Ask({ project, materials, onReady, onSave }: { project: ProjectDetail; materials: Materials; onReady: (ready: boolean) => void; onSave: (said: ReturnType<typeof answerOf> & { materials: Materials }) => void }) {
  const [told, setTold] = useState(() => toldOf());
  const [typed, setLines] = useState<MaterialLine[]>();
  const form = useRef<HTMLFormElement>(null);
  const version = untried(project, project.currentVersion?.id ?? null);
  const items = useMaterials();
  const lines = typed ?? linesOf(materials.map((use) => ({ itemId: use.item ?? null, name: use.name!, amount: use.amount!, unit: use.unit! })));
  const ready = told.outcome !== null;
  useEffect(() => {
    onReady(ready);
    return () => onReady(false);
  }, [ready, onReady]);
  const submit = (): void => {
    if (!ready) return;
    if (!lines.some(isUnread)) return onSave({ ...answerOf(told, version), materials: typed ? toMaterials(typed) : materials });
    const wrong = form.current?.querySelector<HTMLElement>("[aria-invalid=true]");
    wrong?.closest("details")?.setAttribute("open", "");
    wrong?.focus();
  };
  return (
    <form id={FINISH_FORM} ref={form} noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <AskResult process="assemble" label={ASK} version={version} told={told} onTell={setTold} />
      {lines.length > 0 && (
        <Fold title="What did it use?" said={say.plural(lines.length, "part")}>
          {told.outcome === "failed" && <p>Take out what can still be used.</p>}
          <MaterialLines lines={lines} onChange={setLines} items={items} machine={undefined} used />
        </Fold>
      )}
    </form>
  );
}

/** More went into it than was on record. That is the one thing somebody still has to look at, so it comes first. */
function NeedsCount({ run, notes }: { run: Run; notes: readonly string[] }) {
  return notes.filter((note) => note.includes("needs a count")).map((note) => {
    const item = run.materials.find((use) => note.includes(use.name))?.itemId;
    return <p key={note} className={css.count}>{say.forPeople([note])}{item && <ButtonLink href={`/stock/${item}`}>Count it</ButtonLink>}</p>;
  });
}

/** What was saved, for whoever wants to look or to put it right. */
function Written({ run, onAgain }: { run: Run; onAgain: () => void }) {
  const flow = useFlow();
  const save = useAct("save_run");
  const used = run.materials.filter((use) => use.itemId && use.amount);
  return (
    <>
      {used.length > 0 && (
        <Fold title={run.stockTaken ? "Taken out of stock" : "Still counted as in stock"} said={say.plural(used.length, "part")}>
          <ul>{used.map((use) => <li key={use.itemId}>{say.amount(use.amount!, use.unit)} {use.name}</li>)}</ul>
          <Button busy={save.isPending} className={css.fit!} onClick={() => save.mutate({ run: run.id, takeStock: !run.stockTaken })}>{run.stockTaken ? "Leave them in stock" : "Take them out of stock"}</Button>
        </Fold>
      )}
      <div className={css.also}>
        <Button icon={<Pencil />} onClick={() => flow.open("run", { run, finish: true })}>Change the answer</Button>
        <Button icon={<RotateCcw />} onClick={onAgain}>Build another one</Button>
      </div>
    </>
  );
}
