/** Everything about one go at making something: start it, finish it, correct it. */
import { useState } from "react";
import type { Run } from "@benchledger/core/contract";
import type { FlowComponent } from "./index.js";
import { EditRun } from "./run-edit.js";
import { FinishRun } from "./run-finish.js";
import { StartRun } from "./run-start.js";

const RunFlow: FlowComponent<"run"> = ({ run, finish, outcome, onClose, ...given }) => {
  // What is going is opened to finish it, unless someone asked to correct it.
  const [finishing, setFinishing] = useState<Run | null>((finish ?? run?.status === "running") && run ? run : null);
  if (finishing) return <FinishRun run={finishing} onClose={onClose} {...(outcome ? { outcome } : {})} />;
  if (run) return <EditRun run={run} onClose={onClose} onFinish={() => setFinishing(run)} />;
  return <StartRun {...given} onClose={onClose} />;
};
export default RunFlow;
