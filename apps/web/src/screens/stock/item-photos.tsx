/** The item on the mat. One picture large, the others a press away, and a camera for adding one. */
import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import type { Item } from "@benchledger/core/contract";
import { useQueryClient } from "@tanstack/react-query";
import { fileUrl } from "../../api/client.js";
import { useAct } from "../../api/hooks.js";
import { uploadPhoto } from "../../api/upload.js";
import { Button, Cover, IconButton, Mat, Spool, cx, useToast } from "../../kit/index.js";
import { colorOf } from "./picture.js";
import css from "./item.module.css";

export function ItemPhotos({ item }: { item: Item }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [share, setShare] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const toast = useToast();
  const main = useAct("save_stock", { said: `${item.name}: main photo changed` });
  const shown = item.photoIds.find((id) => id === picked) ?? item.photoIds[0] ?? null;
  const color = colorOf(item.specs);

  const add = async (files: FileList | null): Promise<void> => {
    if (!files?.length) return;
    try {
      for (const file of files) {
        setShare(0);
        const saved = await uploadPhoto(file, { item: item.id }, setShare);
        setPicked(saved.id);
      }
      toast.show(`${item.name}: ${files.length === 1 ? "photo" : `${files.length} photos`} added`);
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    } finally {
      setShare(null);
      if (picker.current) picker.current.value = "";
      void client.invalidateQueries();
    }
  };

  return (
    <div className={css.photos}>
      <Mat scale={20} className={cx(css.mat, !shown && css.bare)}>
        {shown
          ? <a href={fileUrl(shown, "image")} target="_blank" rel="noreferrer" className={css.photo} aria-label={`Open the photo of ${item.name}`}><Cover id={shown} name={item.name} /></a>
          : color ? <Spool color={color} size={104} /> : <Cover id={null} name={item.name} />}
        <span className={css.camera}>
          {item.photoIds.length === 0
            ? <Button size="small" icon={<Camera aria-hidden />} busy={share !== null} onClick={() => picker.current?.click()}>{share === null ? "Add a photo" : `Sending ${Math.round(share * 100)}%`}</Button>
            : <IconButton look="plain" label="Add a photo" disabled={share !== null} onClick={() => picker.current?.click()}><Camera /></IconButton>}
        </span>
      </Mat>
      <input ref={picker} type="file" accept="image/*" multiple hidden aria-label="Photo" onChange={(event) => void add(event.target.files)} />
      {item.photoIds.length > 1 && (
        <ul className={css.strip} aria-label="Photos">
          {item.photoIds.map((id, n) => <li key={id}><button type="button" aria-label={`Photo ${n + 1}`} aria-pressed={id === shown} className={cx(id === shown && css.current)} onClick={() => setPicked(id)}><Mat scale={8}><Cover id={id} name={item.name} /></Mat></button></li>)}
          {shown !== item.photoIds[0] && <li><Button look="quiet" size="small" busy={main.isPending} onClick={() => main.mutate({ items: [{ item: item.id, photo: shown }] })}>Show first</Button></li>}
        </ul>
      )}
    </div>
  );
}
