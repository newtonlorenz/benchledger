/** The object on the mat, with every photo of it underneath. */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import type { Run } from "@benchledger/core/contract";
import { fileUrl } from "../../api/client.js";
import { uploadPhoto } from "../../api/upload.js";
import { Button, Cover, Dialog, Mat, useToast } from "../../kit/index.js";
import css from "./runs-pictures.module.css";

export const picturesOf = (run: Run): string[] => [...new Set([...run.photoIds, run.thumbId].filter((id): id is string => id !== null))];

export function RunPictures({ run }: { run: Run }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  const all = picturesOf(run);
  const shown = picked && all.includes(picked) ? picked : all[0];
  if (!shown) return null;
  return (
    <div className={css.pictures}>
      <Mat scale={24} className={css.stage}>
        <Cover id={shown} name={run.title} />
        <button type="button" className={css.enlarge} aria-label={`See the picture of ${run.title} larger`} onClick={() => setLarge(true)} />
      </Mat>
      {all.length > 1 && <div className={css.strip}>
        {all.map((id, index) => (
          <button key={id} type="button" className={css.small} aria-label={`Picture ${index + 1} of ${all.length}`} aria-pressed={id === shown} onClick={() => setPicked(id)}>
            <Mat scale={10}><Cover id={id} name={run.title} /></Mat>
          </button>
        ))}
      </div>}
      <Dialog open={large} onClose={() => setLarge(false)} title={run.title} size="full"><img src={fileUrl(shown, "view")} alt={`${run.title}, enlarged`} className={css.large} /></Dialog>
    </div>
  );
}

export function AddPhotos({ run }: { run: Run }) {
  const { sending, send } = usePhotos(run);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button icon={<Camera />} busy={sending} onClick={() => input.current?.click()}>{sending ? "Sending" : "Add photos"}</Button>
      <input
        ref={input} type="file" accept="image/*" multiple hidden aria-label="Photos"
        onChange={(event) => {
          void send([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
    </>
  );
}

function usePhotos(run: Run): { sending: boolean; send: (files: readonly File[]) => Promise<void> } {
  const [sending, setSending] = useState(false);
  const toast = useToast();
  const client = useQueryClient();
  const send = async (files: readonly File[]): Promise<void> => {
    if (files.length === 0) return;
    setSending(true);
    try {
      // One after another: the workshop adds each photo to the run as it arrives.
      for (const file of files) await uploadPhoto(file, { run: run.id });
      toast.show(files.length === 1 ? "Photo added" : `${files.length} photos added`);
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    } finally {
      setSending(false);
      void client.invalidateQueries();
    }
  };
  return { sending, send };
}
