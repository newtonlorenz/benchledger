/** "Write down a print": everything known is said in one sentence, so that one press is enough. Only what nobody knows is asked. */
import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import type { ProjectSummary, RunProcess } from "@benchledger/core/contract";
import { useAct } from "../api/hooks.js";
import { Button, Choice, Cover, Dialog, Mat, TextField, Waiting, say } from "../kit/index.js";
import { showUnread, useRunDraft } from "./run-draft.js";
import type { Given, RunDraft, When } from "./run-draft.js";
import { RunFields, TimeField } from "./run-fields.js";
import { amountOf, toMaterials } from "./run-file.js";
import { EMPTY_LINE, MaterialLines } from "./run-materials.js";
import { AskResult, answerOf, askHow, saysMore, toldOf, untried } from "./run-outcome.js";
import type { Told } from "./run-outcome.js";
import { BestRecipe, Remembered } from "./run-remembered.js";
import { useSaveRun } from "./run-said.js";
import { AT_A_MACHINE, ONLY_WRITES, WORK, saidAfter, writeDown } from "./run-words.js";
import { readNumber } from "./stock-units.js";
import css from "./run-start.module.css";

export function StartRun({ onClose, ...given }: Given & { onClose: () => void }) {
  const draft = useRunDraft(given);
  const [name, setName] = useState("");
  const unknown = !given.projectId && !given.fileId && !given.like;
  const [asking, setAsking] = useState(unknown);
  const [changing, setChanging] = useState(false);
  const [told, setTold] = useState<Told>(toldOf());
  // With something on the machine already, this one has to wait. Unless somebody says otherwise.
  const [chosen, choose] = useState<When | null>(null);
  const when = chosen ?? (draft.machine?.current ? "later" : "now");
  if (draft.when !== when) draft.setWhen(when);
  const { process } = draft;
  const over = when === "done";
  const version = untried(draft.project, draft.versionId);
  const save = useSaveRun(draft.project, draft.machine, onClose);
  const send = (): void => {
    if (!draft.settled || save.isPending) return;
    if (draft.unread) return showUnread();
    save.mutate({ ...draft.toSave(), ...(over ? answerOf(told, version) : {}) });
  };

  if (asking) {
    const next = (): void => {
      if (!name.trim()) return;
      draft.pick({ title: name });
      setAsking(false);
    };
    return (
      <Dialog open title="What are you making?" onClose={onClose} onSubmit={next} {...(name.trim() ? { actions: <Button type="submit" look="main">Next</Button> } : {})}>
        {draft.settled ? (
          <WhatIsIt
            projects={draft.projects} name={name} onName={setName}
            onPick={(id) => {
              draft.setProject(id);
              setAsking(false);
            }}
          />
        ) : <Waiting rows={3} height="6rem" />}
      </Dialog>
    );
  }
  return (
    <Dialog
      open keepOpen={draft.touched || saysMore(told, toldOf())} onClose={onClose} title={writeDown(process)} {...(AT_A_MACHINE.has(process) ? { intro: ONLY_WRITES } : {})} onSubmit={send}
      actions={draft.settled && (
        <>
          {!changing && <Button onClick={() => setChanging(true)}>More choices</Button>}
          {/* After the first question nothing would have the focus, so this has. */}
          <Button type="submit" look="main" busy={save.isPending} autoFocus={unknown}>{when === "now" ? AT_IT[process] ?? "I am at it" : when === "later" ? "Plan it" : "Write it down"}</Button>
        </>
      )}
    >
      {!draft.settled ? <Waiting rows={3} /> : (
        <>
          {changing ? <RunFields draft={draft} over={over} /> : <Known draft={draft} over={over} />}
          {!changing && !over && <BestRecipe draft={draft} />}
          <Warnings draft={draft} fields={changing || draft.unsaid.material} />
          <Choice label="When?" className={css.when!} value={when} onChange={choose} options={[{ value: "now", label: WORK[process].now }, { value: "done", label: "It is already done" }, { value: "later", label: "Later" }]} />
          {over ? <><h2 className={css.how}>{askHow(process)}</h2><AskResult process={process} version={version} told={told} onTell={setTold} /></> : <Remembered lines={draft.lines} machineId={draft.machineId} />}
        </>
      )}
    </Dialog>
  );
}

/** The button says what the choice above it says. */
const AT_IT: Partial<Record<RunProcess, string>> = { print: "It is printing", mill: "It is running", laser: "It is running" };

const MOST = 9;

/** The projects as pictures, finished ones last. Anything else only needs a name. */
function WhatIsIt({ projects, name, onName, onPick }: { projects: readonly ProjectSummary[]; name: string; onName: (name: string) => void; onPick: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const sorted = projects.toSorted((a, b) => Number(a.stage === "done") - Number(b.stage === "done"));
  const shown = all ? sorted : sorted.slice(0, MOST);
  return (
    <>
      {shown.length > 0 && (
        <ul className={css.projects}>
          {shown.map((project) => (
            <li key={project.id}>
              <button type="button" onClick={() => onPick(project.id)}>
                <Mat scale={12}><Cover id={project.coverId} name={project.name} /></Mat>
                <span>{project.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown.length < projects.length && <Button look="quiet" className={css.all} onClick={() => setAll(true)}>Show all {projects.length} projects</Button>}
      <TextField label={shown.length ? "Something else" : "Give it a name"} placeholder="Cable clip" value={name} onChange={(event) => onName(event.target.value)} autoFocus={shown.length === 0} maxLength={200} enterKeyHint="next" />
    </>
  );
}

/** "clamp.gcode.3mf on Printer A1, with 30 g PLA black, about 1 h 20 min", and fields for what is missing in it. */
function Known({ draft, over }: { draft: RunDraft; over: boolean }) {
  const { file, machine, project } = draft;
  const used = toMaterials(draft.unsaid.material ? [] : draft.lines).map((line) => (line.amount === null ? line.name : `${say.amount(line.amount < 10 ? line.amount : Math.round(line.amount), line.unit)} ${line.name}`));
  const copies = readNumber(draft.copies, "pcs") ?? 1;
  const said = [
    [file?.name, machine ? `on ${machine.item.name}` : "by hand"].filter(Boolean).join(" "),
    copies > 1 && say.plural(copies, "copy", "copies"),
    used.length > 0 && `with ${new Intl.ListFormat("en-GB").format(used)}`,
    !draft.unsaid.time && !over && `about ${draft.time}`
  ].filter(Boolean).join(", ");
  return (
    <>
      <div className={css.known}>
        <Mat scale={12}><Cover id={file?.hasThumb ? file.id : (project?.coverId ?? null)} name={draft.title || draft.suggested} /></Mat>
        <div>
          <h2>{draft.title || draft.suggested || "No name yet"}</h2>
          <p>{file ? said : said.charAt(0).toUpperCase() + said.slice(1)}.</p>
        </div>
      </div>
      {draft.unsaid.material && <MaterialLines lines={draft.lines.length ? draft.lines : [EMPTY_LINE]} onChange={(lines) => draft.pick({ lines })} items={draft.items} machine={machine} used={over} />}
      {draft.unsaid.time && <TimeField draft={draft} over={over} />}
    </>
  );
}

/** What could go wrong, before it does. */
function Warnings({ draft, fields }: { draft: RunDraft; /** The fields for material are open, and say it themselves when a spool is too short. */ fields: boolean }) {
  const { machine, file, when } = draft;
  const free = useAct("save_run", { said: saidAfter });
  const before = when === "done" ? null : machine?.current;
  const short = when === "done" || fields ? [] : draft.lines.flatMap((line) => {
    const item = draft.items.find((row) => row.id === line.itemId);
    return item && item.quantity !== null && item.unit === line.unit && (amountOf(line) ?? 0) > item.quantity ? [`Only ${say.amount(item.quantity, item.unit)} ${item.name} left. That is not enough.`] : [];
  });
  const said = [when !== "done" && machine?.machine.problem, file?.analysis === "pending" && "Still reading the file. Time and material follow in a moment.", ...short].filter((line): line is string => Boolean(line));
  if (said.length === 0 && !before) return null;
  return (
    <ul className={css.warnings}>
      {before && (
        <li>
          <TriangleAlert aria-hidden /><span>{before.title} is not marked as done yet.</span>
          <Button size="small" icon={<Check />} busy={free.isPending} onClick={() => free.mutate({ run: before.id, status: "done" })}>That one is done</Button>
        </li>
      )}
      {said.map((line) => <li key={line}><TriangleAlert aria-hidden /><span>{line}</span></li>)}
    </ul>
  );
}
