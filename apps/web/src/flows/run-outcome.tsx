/** "How did the print come out?" The questions about a result in the order they are answered, and what is saved of it. The end of a build asks them too. */
import { useId, useState } from "react";
import { Check, TriangleAlert, X } from "lucide-react";
import type { OpInput, Outcome, ProjectDetail, Run, RunProcess, Verdict, Version } from "@benchledger/core/contract";
import { Choice, TextArea, TextField, say } from "../kit/index.js";
import { AT_A_MACHINE, PROBLEMS, WORK, sayProblem } from "./run-words.js";
import css from "./run-outcome.module.css";

/** What somebody has said so far. */
export interface Told {
  outcome: Outcome | null;
  problems: readonly string[];
  note: string;
  /** Whether the version it was made for does its job, when somebody can say so already. */
  verdict: Verdict;
}

/** What is known of it before anybody says more. `outcome` is what was pressed already, before this opened. */
export const toldOf = (run?: Run, outcome: Outcome | null = run?.outcome ?? null): Told => ({ outcome, problems: run?.problems ?? [], note: run?.note ?? "", verdict: "untested" });

/** Something was said that would be lost. */
export const saysMore = (told: Told, before: Told): boolean =>
  told.outcome !== before.outcome || told.verdict !== before.verdict || told.note.trim() !== before.note.trim() || told.problems.join() !== before.problems.join();

/** What goes into save_run. */
export function answerOf({ outcome, problems, note, verdict }: Told, version: Version | undefined): Pick<OpInput<"save_run">, "outcome" | "problems" | "note" | "verdict"> {
  return {
    ...(outcome ? { outcome, problems: outcome === "good" ? [] : [...problems] } : {}), note: note.trim() || null,
    ...(version && outcome && verdict !== "untested" ? { verdict } : {})
  };
}

/** The version a result can say something about: the newest one, as long as nobody has judged it. */
export const untried = (project: ProjectDetail | undefined, versionId: string | null): Version | undefined => project?.allVersions.find((version) => version.id === versionId && version.isCurrent && version.verdict === "untested");

export const askHow = (process: RunProcess): string => `How did the ${WORK[process].thing} come out?`;

interface Asked {
  process: RunProcess;
  told: Told;
  onTell: (told: Told) => void;
}

/** Every press only selects. Whoever shows this has one button that saves. The words come last, because their question depends on what stands above them. */
export function AskResult({ version, label, ...asked }: Asked & { /** From untried(). */ version: Version | undefined; /** The question above it, when it is asked in other words. */ label?: string }) {
  const { process, told, onTell } = asked;
  const id = useId();
  return (
    <>
      <div className={css.outcomes} role="group" aria-label={label ?? askHow(process)}>
        {RESULTS.map(([value, icon]) => (
          <button key={value} type="button" data-outcome={value} aria-pressed={told.outcome === value} aria-label={say.OUTCOME[value]} aria-describedby={`${id}-${value}`} onClick={() => onTell({ ...told, outcome: value, ...(judges(process, value) ? {} : { verdict: "untested" }) })}>
            {icon}{say.OUTCOME[value]}<small id={`${id}-${value}`}>{MEANS[value]}</small>
          </button>
        ))}
      </div>
      <Problems {...asked} />
      {version && told.outcome && judges(process, told.outcome) && <Choice label={`Does ${version.label} do its job?`} value={told.verdict} onChange={(verdict) => onTell({ ...told, verdict })} options={VERDICTS} />}
      <TextArea label={told.outcome === "failed" || told.verdict === "needs_work" ? "What would you change next time?" : "Anything worth remembering?"} value={told.note} onChange={(event) => onTell({ ...told, note: event.target.value })} rows={2} />
    </>
  );
}

const MEANS: Record<Outcome, string> = { good: "as it should be", usable: "with a flaw", failed: "start over" };
/** A print that failed is nothing to try the version with. A build that failed says a lot about it. */
const judges = (process: RunProcess, outcome: Outcome): boolean => outcome !== "failed" || !AT_A_MACHINE.has(process);
const RESULTS = [["good", <Check key="i" aria-hidden />], ["usable", <TriangleAlert key="i" aria-hidden />], ["failed", <X key="i" aria-hidden />]] as const;
const VERDICTS = [{ value: "untested", label: "Not tried yet" }, { value: "works", label: "Works" }, { value: "needs_work", label: "Needs work" }] as const;

/** One press each. Anything else can be typed. */
function Problems({ process, told, onTell }: Asked) {
  const [own, setOwn] = useState("");
  const { problems } = told;
  if (!told.outcome || told.outcome === "good") return null;
  const typed = own.trim().toLowerCase().slice(0, 40);
  // The words stay in the field when it is left, and count. A new button would move everything below it away from under the finger.
  const words = [...new Set([...PROBLEMS[process], ...problems.filter((word) => word !== typed || PROBLEMS[process].includes(word))])];
  const put = (next: string[]): void => onTell({ ...told, problems: next });
  const add = (): void => {
    if (typed && !problems.includes(typed)) put([...problems, typed]);
  };
  const type = (text: string): void => {
    // What stood here before counted only as long as it stood here.
    if (typed && problems.includes(typed) && !PROBLEMS[process].includes(typed)) put(problems.filter((word) => word !== typed));
    setOwn(text);
  };
  return (
    <fieldset className={css.words}>
      <legend>{told.outcome === "failed" ? "What went wrong?" : "What was not right?"}</legend>
      <div>
        {words.map((word) => (
          <label key={word}>
            <input type="checkbox" checked={problems.includes(word)} onChange={(event) => put(event.target.checked ? [...problems, word] : problems.filter((other) => other !== word))} />
            {sayProblem(word)}
          </label>
        ))}
        <TextField
          label="Something else that went wrong" hideLabel placeholder="Something else" value={own} onChange={(event) => type(event.target.value)} onBlur={add} maxLength={40}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add();
            setOwn("");
          }}
        />
      </div>
    </fieldset>
  );
}
