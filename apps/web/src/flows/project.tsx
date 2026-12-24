/** Starting a project. A name is enough; the project's own page offers the rest. */
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useAct, useOp } from "../api/hooks.js";
import { Button, Dialog, TextArea, TextField } from "../kit/index.js";
import type { FlowComponent } from "./index.js";

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

const NewProject: FlowComponent<"project"> = ({ name: suggested, onClose }) => {
  const [name, setName] = useState(suggested ?? "");
  const [goal, setGoal] = useState("");
  const [, go] = useLocation();
  const projects = useOp("list_projects", {});
  const twin = name.trim() ? projects.data?.projects.find((project) => same(project.name, name)) : undefined;
  const save = useAct("save_project", {
    said: ({ project }) => `Started ${project.name}`,
    onDone: ({ project }) => {
      onClose();
      go(`/projects/${project.slug}`);
    }
  });
  return (
    <Dialog
      open keepOpen={Boolean(goal.trim())} onClose={onClose} title="New project" intro="A name is enough. Parts, steps and checks can come later."
      onSubmit={() => name.trim() && !twin && save.mutate({ name, ...(goal.trim() ? { goal } : {}) })}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending} disabled={!name.trim() || Boolean(twin)}>Start project</Button></>}
    >
      <TextField
        label="What are you making?" placeholder="Pleated bedside lamp" value={name} onChange={(event) => setName(event.target.value)} autoFocus maxLength={200}
        hint={twin && <>You already have {twin.name}. <Link href={`/projects/${twin.slug}`} onClick={onClose}>Open it</Link></>}
      />
      <TextArea label="What should it do, and how will you know it is good?" hint="Optional" value={goal} onChange={(event) => setGoal(event.target.value)} rows={3} />
    </Dialog>
  );
};
export default NewProject;
