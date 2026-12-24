/** The picture for a step: a new photo, or something the project already has. */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Images, X } from "lucide-react";
import type { ProjectDetail } from "@benchledger/core/contract";
import { uploadPhoto } from "../../api/upload.js";
import { Button, Cover, Mat, Thumb, useToast } from "../../kit/index.js";
import { titleOf } from "../../viewer/names.js";
import { paperOf } from "./steps-sense.js";
import css from "./steps-edit.module.css";

export function StepPicture({ project, value, title, onChange, onSending }: { project: ProjectDetail; value: string | null; title: string; onChange: (id: string | null) => void; onSending: (sending: boolean) => void }) {
  const [browsing, setBrowsing] = useState(false);
  const [share, setShare] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const client = useQueryClient();
  const files = project.files.filter((file) => file.hasThumb && file.replacedBy === null);

  const paper = paperOf(value, project.files);

  const send = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setShare(0);
    onSending(true);
    try {
      onChange((await uploadPhoto(file, { project: project.id }, setShare)).id);
      void client.invalidateQueries();
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    } finally {
      setShare(null);
      onSending(false);
    }
  };

  return (
    <fieldset className={css.picture}>
      <legend>{paper ? "File" : "Picture"}</legend>
      {paper && <p>{titleOf(paper)}</p>}
      {value && !paper && <Mat className={css.shown}><Cover id={value} name={title} /></Mat>}
      <div className={css.buttons}>
        <Button icon={<Camera />} busy={share !== null} onClick={() => input.current?.click()}>{share === null ? (value && !paper ? "Another photo" : "Add a photo") : `Sending ${Math.round(share * 100)}%`}</Button>
        {files.length > 0 && <Button icon={<Images />} aria-expanded={browsing} onClick={() => setBrowsing(!browsing)}>From this project</Button>}
        {value && <Button look="quiet" icon={<X />} onClick={() => onChange(null)}>{paper ? "No file" : "No picture"}</Button>}
      </div>
      <input
        ref={input} type="file" accept="image/*" hidden
        onChange={(event) => {
          void send(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {browsing && (
        <div className={css.files}>
          {files.map((file) => (
            <button key={file.id} type="button" aria-label={`Use ${titleOf(file)}`} onClick={() => { onChange(file.id); setBrowsing(false); }}>
              <Mat scale={11}><Thumb file={file} /></Mat>
              <span>{titleOf(file)}</span>
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
