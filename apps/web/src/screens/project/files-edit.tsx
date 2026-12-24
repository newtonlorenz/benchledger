/** The note of a file, and the version it belongs to. */
import { useState } from "react";
import type { BenchFile, ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, Dialog, Select, TextArea } from "../../kit/index.js";
import { titleOf } from "../../viewer/index.js";

export function EditFile({ file, project, onClose }: { file: BenchFile; project: ProjectDetail; onClose: () => void }) {
  const [note, setNote] = useState(file.note ?? "");
  const [version, setVersion] = useState(file.versionId ?? "");
  const save = useAct("save_file", { said: ({ file: saved }) => `Saved ${titleOf(saved)}`, onDone: onClose });
  const submit = (): void => {
    // Only what was changed here, so an edit made elsewhere in the meantime stays.
    const changes = {
      ...(note.trim() !== (file.note ?? "") ? { note: note.trim() || null } : {}),
      ...(version !== (file.versionId ?? "") ? { version: version || null } : {})
    };
    if (Object.keys(changes).length === 0) return onClose();
    save.mutate({ file: file.id, ...changes });
  };
  return (
    <Dialog open onClose={onClose} title={titleOf(file)} onSubmit={submit} keepOpen actions={<><Button look="quiet" onClick={onClose}>Cancel</Button><Button look="main" type="submit" busy={save.isPending}>Save</Button></>}>
      <TextArea label="Note" autoFocus hint="What to know before using it. Your assistants read this too." value={note} onChange={(event) => setNote(event.target.value)} />
      <Select label="Belongs to" value={version} onChange={(event) => setVersion(event.target.value)}>
        <option value="">The whole project</option>
        {project.allVersions.toSorted((a, b) => b.number - a.number).map((one) => <option key={one.id} value={one.id}>{one.label}{one.id === project.currentVersion?.id ? " (current)" : ""}</option>)}
      </Select>
    </Dialog>
  );
}
