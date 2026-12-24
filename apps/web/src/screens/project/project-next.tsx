/** What to do next in a project, as a button that does it from any of its pages. */
import type { ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { saidAfter } from "../../flows/run-words.js";
import { Button, ButtonLink } from "../../kit/index.js";
import type { NextAction } from "./next-step.js";

/** The two questions of a project itself. The page asks them, because an answer in one may change what comes next, and with it this button. */
export type ProjectForm = "version" | "judge";

export function NextButton({ project, action, onForm, look = "main", className }: { project: ProjectDetail; action: NextAction; onForm: (form: ProjectForm) => void; look?: "main" | "plain"; className?: string | undefined }) {
  const flow = useFlow();
  const save = useAct("save_project", { said: ({ project: saved }) => (saved.stage === "done" ? `${saved.name} is finished` : `${saved.name} is back`) });
  const start = useAct("save_run", { said: saidAfter });
  const version = project.allVersions.find((one) => one.isCurrent);
  const press = (): void => {
    if (action.kind === "version" || action.kind === "judge") onForm(action.kind);
    if (action.kind === "finish") flow.open("run", { run: action.run, finish: true });
    if (action.kind === "make") flow.open("run", action.like ? { like: action.like } : { projectId: project.id, ...(action.fileId ? { fileId: action.fileId } : {}) });
    if (action.kind === "upload") flow.open("upload", { projectId: project.id, ...(version ? { versionId: version.id } : {}), want: "file" });
    if (action.kind === "start") start.mutate({ run: action.run.id, status: "running" });
    if (action.kind === "done") save.mutate({ project: project.id, stage: "done" });
    if (action.kind === "restore") save.mutate({ project: project.id, archived: false });
  };
  if (action.kind === "go") return <ButtonLink look={look} href={action.href} {...(className ? { className } : {})}>{action.label}</ButtonLink>;
  // As long as a print has time left, nobody can say how it came out. It may still fail, so the button is there.
  return <Button look={action.kind === "finish" && action.early ? "plain" : look} busy={save.isPending || start.isPending} className={className} onClick={press}>{action.label}</Button>;
}
