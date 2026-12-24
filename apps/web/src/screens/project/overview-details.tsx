/** Editing what a project is called, where it stands, what it is for, and its picture. */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ImagePlus } from "lucide-react";
import { STAGES } from "@benchledger/core/contract/entities";
import type { BenchFile, OpInput, ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { uploadPhoto } from "../../api/upload.js";
import { Button, Dialog, Mat, Select, TextArea, TextField, Thumb, say, useToast } from "../../kit/index.js";
import { titleOf } from "../../viewer/names.js";
import css from "./overview-forms.module.css";
import { readTags } from "./overview-state.js";

const draftOf = (project: ProjectDetail) => ({ name: project.name, where: project.where ?? "", goal: project.goal ?? "", tags: project.tags.join(", "), cover: project.coverId, stage: project.stage });
type Draft = ReturnType<typeof draftOf>;

export function EditProject({ project, start = "name", onClose }: { project: ProjectDetail; /** The field somebody came for. */ start?: "name" | "where" | "goal"; onClose: () => void }) {
  const [before] = useState(() => draftOf(project));
  const [draft, setDraft] = useState(before);
  const now = draftOf(project);
  const save = useAct("save_project", { said: ({ project: saved }) => `${saved.name} saved`, onDone: onClose });
  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => setDraft((last) => ({ ...last, [key]: value }));
  /** An assistant may be writing in the same place. Say so before its words are replaced. */
  const meanwhile = (key: keyof Draft): string | undefined => (now[key] !== before[key] ? `This was changed elsewhere while you were typing. It now says: ${now[key] || "nothing"}` : undefined);

  const submit = (): void => {
    if (!draft.name.trim()) return;
    // Only what was changed here is sent, so nothing written elsewhere in the meantime is lost.
    const changed = (key: keyof Draft): boolean => draft[key] !== before[key];
    const input: OpInput<"save_project"> = {
      project: project.id,
      ...(changed("name") ? { name: draft.name } : {}),
      ...(changed("where") ? { where: draft.where.trim() || null } : {}),
      ...(changed("goal") ? { goal: draft.goal.trim() || null } : {}),
      ...(changed("tags") ? { tags: readTags(draft.tags) } : {}),
      ...(changed("cover") ? { cover: draft.cover } : {}),
      ...(changed("stage") ? { stage: draft.stage } : {})
    };
    if (Object.keys(input).length === 1) onClose();
    else save.mutate(input);
  };

  return (
    <Dialog
      open keepOpen onClose={onClose} title="Edit details" onSubmit={submit}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending} disabled={!draft.name.trim()}>Save</Button></>}
    >
      <TextField label="Name" value={draft.name} onChange={(event) => set("name", event.target.value)} maxLength={200} hint={meanwhile("name")} autoFocus={start === "name"} />
      <TextArea label="Where does it stand?" rows={2} value={draft.where} onChange={(event) => set("where", event.target.value)} hint={meanwhile("where") ?? "One or two sentences. This is what the next assistant reads first."} autoFocus={start === "where"} />
      <TextArea label="Goal" rows={2} value={draft.goal} onChange={(event) => set("goal", event.target.value)} hint={meanwhile("goal") ?? "What it should do, and how you will know it is good."} autoFocus={start === "goal"} />
      <Select label="Stage" value={draft.stage} onChange={(event) => set("stage", event.target.value as Draft["stage"])}>{STAGES.map((stage) => <option key={stage} value={stage}>{say.STAGE[stage]}</option>)}</Select>
      <TextField label="Tags" value={draft.tags} onChange={(event) => set("tags", event.target.value)} hint={meanwhile("tags") ?? "Separate them with commas."} />
      <CoverPicker project={project} value={draft.cover} onChange={(cover) => set("cover", cover)} />
    </Dialog>
  );
}

function CoverPicker({ project, value, onChange }: { project: ProjectDetail; value: string | null; onChange: (id: string | null) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [added, setAdded] = useState<BenchFile | null>(null);
  const toast = useToast();
  const client = useQueryClient();
  const known = project.files.filter((file) => (file.hasThumb && !file.replacedBy) || file.id === value);
  const files = added && !known.some((file) => file.id === added.id) ? [added, ...known] : known;

  const send = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setSending(true);
    try {
      const saved = await uploadPhoto(file, { project: project.id });
      setAdded(saved);
      onChange(saved.id);
      void client.invalidateQueries();
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    } finally {
      setSending(false);
    }
  };

  return (
    <fieldset className={css.covers}>
      <legend>Picture</legend>
      <div>
        {files.map((file) => (
          <label key={file.id} title={titleOf(file)}>
            <input type="radio" name="cover" checked={file.id === value} onChange={() => onChange(file.id)} />
            <Mat scale={10}><Thumb file={file} /></Mat>
            <span className="visually-hidden">{titleOf(file)}</span>
          </label>
        ))}
        <Button icon={<ImagePlus aria-hidden />} busy={sending} onClick={() => picker.current?.click()}>{sending ? "Sending" : "Add a picture"}</Button>
        <input ref={picker} type="file" accept="image/*" hidden aria-label="Picture of the project" onChange={(event) => void send(event.target.files?.[0])} />
      </div>
    </fieldset>
  );
}
