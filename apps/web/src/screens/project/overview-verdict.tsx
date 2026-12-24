/** "Does v3 do its job?" One press answers it. What it taught is asked right after, while it is fresh. */
import { useState } from "react";
import type { OpOutput, Outcome, ProjectDetail, Verdict, Version } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { WORK, saidAfter } from "../../flows/run-words.js";
import { Button, Dialog, TextArea, VerdictMark, say } from "../../kit/index.js";
import css from "./overview-forms.module.css";

export type Judged = Exclude<Verdict, "untested">;
export const VERDICTS: readonly Judged[] = ["works", "needs_work", "failed"];
const AS_OUTCOME: Record<Judged, Outcome> = { works: "good", needs_work: "usable", failed: "failed" };

const sayVerdict = (version: Version, verdict: Verdict): string => `${version.label} ${say.VERDICT[verdict].toLowerCase()}.`;

/** Saves how a version did. Nobody judges what is still on the machine, so a print of it that was running is over too. Both are one change, so one Undo takes back both. */
export function useJudge(project: ProjectDetail, quiet = false) {
  const current = project.allVersions.find((one) => one.isCurrent);
  /** "print is finished too: Shade failed. PLA black: 50 g used, 20 g left." */
  const over = (output: OpOutput<"save_run">, verdict: Verdict): string => `${WORK[output.run.process].thing} is finished too: ${saidAfter({ ...output, notes: output.notes.filter((note) => note !== sayVerdict(current!, verdict)) })}`;
  const finish = useAct("save_run", { said: (output, { verdict }) => (quiet || !verdict ? null : `${sayVerdict(current!, verdict)} Its ${over(output, verdict)}`) });
  const save = useAct("save_version", { said: ({ version }) => (quiet ? null : sayVerdict(version, version.verdict)) });
  return {
    busy: finish.isPending || save.isPending,
    /** Answers with what else happened, for a message that is said later. */
    judge: async (version: Version, verdict: Judged): Promise<string | null> => {
      const [run, ...more] = project.runs.filter((one) => one.status === "running" && one.versionId === version.id);
      for (const other of more) await finish.mutateAsync({ run: other.id, outcome: AS_OUTCOME[verdict] });
      if (run) return over(await finish.mutateAsync({ run: run.id, outcome: AS_OUTCOME[verdict], verdict }), verdict);
      await save.mutateAsync({ project: project.id, version: version.id, verdict });
      return null;
    }
  };
}

/** Opened on a version that has its answer already, it only asks what it taught. */
export function JudgeForm({ project, version, onClose }: { project: ProjectDetail; version: Version; onClose: () => void }) {
  const [verdict, setVerdict] = useState<Judged | null>(version.verdict === "untested" ? null : version.verdict);
  const [learned, setLearned] = useState(version.learned ?? "");
  const { judge, busy } = useJudge(project);
  const teach = useAct("save_version", { said: "Kept for next time", onDone: onClose });
  const answer = async (given: Judged): Promise<void> => {
    // What went wrong has been said by then, and the question stays open for another try.
    await judge(version, given).then(() => setVerdict(given), () => undefined);
  };
  const keep = (): void => (learned.trim() === (version.learned ?? "") ? onClose() : teach.mutate({ project: project.id, version: version.id, learned: learned.trim() || null }));
  return (
    // The same form all the way, so the message about the first answer stays while the second is typed.
    <Dialog
      open keepOpen={learned.trim() !== (version.learned ?? "")} onClose={onClose} title={verdict ? `${version.label} ${say.VERDICT[verdict].toLowerCase()}` : `Does ${version.label} do its job?`} onSubmit={() => verdict && keep()}
      actions={verdict && <><Button onClick={onClose}>Not now</Button><Button type="submit" look="main" busy={teach.isPending} disabled={!learned.trim()}>Save</Button></>}
    >
      {verdict ? <TextArea key={verdict} label={verdict === "works" ? "What made it work?" : "What went wrong, and what would you change?"} rows={3} value={learned} onChange={(event) => setLearned(event.target.value)} autoFocus />
        : <div className={css.verdicts}>{VERDICTS.map((one) => <Button key={one} size="large" busy={busy} onClick={() => void answer(one)}><VerdictMark verdict={one} /></Button>)}</div>}
    </Dialog>
  );
}
