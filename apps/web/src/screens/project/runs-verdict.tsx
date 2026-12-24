/** "How did it come out?", answered in place. Good is one press. */
import type { Outcome, Run } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { saidAfter } from "../../flows/run-words.js";
import { Button, OutcomeMark } from "../../kit/index.js";
import css from "./runs-verdict.module.css";

export function VerdictButtons({ run }: { run: Run }) {
  const flow = useFlow();
  const save = useAct("save_run", { said: saidAfter });
  // What went wrong is the part worth keeping, so anything else than good asks for it.
  const ask = (outcome: Outcome): void => flow.open("run", { run, finish: true, outcome });
  return (
    <div className={css.verdict} role="group" aria-label={`How did ${run.title} come out?`}>
      <Button busy={save.isPending} onClick={() => save.mutate({ run: run.id, outcome: "good" })}><OutcomeMark outcome="good" /></Button>
      <Button onClick={() => ask("usable")}><OutcomeMark outcome="usable" /></Button>
      <Button onClick={() => ask("failed")}><OutcomeMark outcome="failed" /></Button>
    </div>
  );
}
