/** The next version of a project, from wherever somebody finds out that this one does not do its job. */
import { useOp } from "../api/hooks.js";
import { Dialog, Problem, Waiting } from "../kit/index.js";
import { NextVersion } from "../screens/project/overview-version-form.js";
import type { FlowComponent } from "./index.js";

const StartVersion: FlowComponent<"version"> = ({ projectId, onClose }) => {
  const project = useOp("get_project", { project: projectId! });
  if (project.data) return <NextVersion project={project.data} onClose={onClose} />;
  return <Dialog open title="Start the next version" onClose={onClose}>{project.error ? <Problem error={project.error} /> : <Waiting />}</Dialog>;
};
export default StartVersion;
