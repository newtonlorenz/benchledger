/** Photos are sent as soon as they are taken, so nothing is lost when the dialog closes. Before there is anything to send them to, they wait. */
import { useEffect, useRef, useState } from "react";
import { Camera, Check, RotateCcw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import type { Run } from "@benchledger/core/contract";
import { uploadPhoto } from "../api/upload.js";
import { Button, say, useToast } from "../kit/index.js";
import css from "./run-photos.module.css";

interface Photo {
  file: File;
  address: string;
  state: "waiting" | "sending" | "sent" | "failed";
  /** The file it became. */
  id?: string;
}
const SAID = { waiting: "When you save", sending: "Sending", sent: <><Check aria-hidden />Saved</> };

export function RunPhotos({ run }: { /** Nothing as long as it is not saved. What was taken by then is sent as soon as it is. */ run: Run | undefined }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const toast = useToast();
  const made = useRef<string[]>([]);
  useEffect(() => () => made.current.forEach((address) => URL.revokeObjectURL(address)), []);

  const mark = (photo: Photo, change: Partial<Photo>): void => setPhotos((all) => all.map((row) => (row.address === photo.address ? { ...row, ...change } : row)));
  const send = async (photo: Photo): Promise<void> => {
    if (!run) return;
    // Taken back and done again, it has its photo already.
    if (photo.id && run.photoIds.includes(photo.id)) return mark(photo, { state: "sent" });
    mark(photo, { state: "sending" });
    try {
      const { id } = await uploadPhoto(photo.file, { run: run.id });
      mark(photo, { state: "sent", id });
      void client.invalidateQueries();
    } catch (error) {
      mark(photo, { state: "failed" });
      // The dialog may be closed by now, and with it the picture that says so.
      toast.show(`Photo of ${run.title}: ${(error as Error).message}`, { tone: "bad" });
    }
  };
  const sendAll = async (some: readonly Photo[]): Promise<void> => {
    for (const photo of some) await send(photo);
  };
  const add = (files: readonly File[]): void => {
    const fresh = files.map((file): Photo => ({ file, address: URL.createObjectURL(file), state: run ? "sending" : "waiting" }));
    made.current.push(...fresh.map((photo) => photo.address));
    setPhotos((all) => [...all, ...fresh]);
    void sendAll(fresh);
  };
  const there = run !== undefined;
  useEffect(() => {
    if (there) void sendAll(photos.filter((photo) => photo.state === "waiting"));
    // Somebody took the build back. The pictures here are still meant for it, once it is saved again.
    else setPhotos((all) => all.map((photo) => (photo.state === "sent" ? { ...photo, state: "waiting" } : photo)));
    // Once, when there is something to send them to.
  }, [there]);
  return (
    <div className={css.photos}>
      {photos.map((photo, index) => (
        <figure key={photo.address} data-state={photo.state}>
          <img src={photo.address} alt={`Photo ${index + 1}`} />
          {photo.state === "failed" ? <Button size="small" icon={<RotateCcw />} onClick={() => void send(photo)}>Send again</Button> : <figcaption>{SAID[photo.state]}</figcaption>}
        </figure>
      ))}
      <Button icon={<Camera />} onClick={() => input.current?.click()}>{photos.length ? "Another photo" : run?.photoIds.length ? `Add to the ${say.plural(run.photoIds.length, "photo")}` : "Add a photo"}</Button>
      <input
        ref={input} type="file" accept="image/*" multiple hidden aria-label="Photos"
        onChange={(event) => {
          add([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
    </div>
  );
}
