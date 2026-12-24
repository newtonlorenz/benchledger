import { useState } from "react";
import type { TaskWho } from "@benchledger/core/contract";
import { useAct, useOp } from "../api/hooks.js";
import { Button, Choice, Dialog, Select, TextArea, TextField } from "../kit/index.js";
import type { FlowComponent } from "./index.js";

const EditTask: FlowComponent<"task"> = ({ task, projectId, onClose }) => {
  const [title, setTitle] = useState(task?.title ?? "");
  const [detail, setDetail] = useState(task?.detail ?? "");
  const [who, setWho] = useState<TaskWho>(task?.who ?? "you");
  const [project, setProject] = useState(task?.projectId ?? projectId ?? "");
  const projects = useOp("list_projects", {});
  const save = useAct("save_task", {
    said: ({ task: saved }) => `${task ? "Saved" : saved.who === "you" ? "On your list" : "Left for an assistant"}: ${saved.title}`,
    onDone: onClose
  });
  return (
    <Dialog
      open keepOpen={title !== (task?.title ?? "") || detail !== (task?.detail ?? "")} onClose={onClose} title={task ? "Edit task" : "Something to do"}
      onSubmit={() => title.trim() && !save.isPending && save.mutate({ ...(task ? { task: task.id } : {}), title, detail: detail.trim() || null, who, project: project || null })}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending} disabled={!title.trim()}>{task ? "Save" : "Add task"}</Button></>}
    >
      <TextField label="What needs doing?" value={title} onChange={(event) => setTitle(event.target.value)} autoFocus maxLength={200} />
      <Choice label="Who does it?" value={who} onChange={setWho} options={[{ value: "you", label: "Me" }, { value: "agent", label: "An assistant" }]} />
      <Select label="Project" value={project} onChange={(event) => setProject(event.target.value)}>
        <option value="">None</option>
        {projects.data?.projects.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
      </Select>
      <TextArea label="Details" value={detail} onChange={(event) => setDetail(event.target.value)} rows={2} />
    </Dialog>
  );
};
export default EditTask;
