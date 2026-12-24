/** One file on its way: how far it is, what went wrong, what was understood from it, and what a photo shows. */
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Check, RotateCcw, X } from "lucide-react";
import type { BenchFile } from "@benchledger/core/contract";
import { useOp } from "../api/hooks.js";
import { Button, IconButton, KIND_ICON, Mat, TextField, Thumb, say } from "../kit/index.js";
import { factsOf, saysNothing } from "../viewer/index.js";
import { useFlow } from "./index.js";
import { WORK } from "./run-words.js";
import { onTouch } from "./upload-pick.js";
import type { Sending } from "./upload-queue.js";
import css from "./upload.module.css";

interface UploadRowProps {
  entry: Sending;
  first: boolean;
  onDescribe: (words: string) => void;
  onRetry: () => void;
  onLeaveOut: () => void;
  onClose: () => void;
}

export function UploadRow({ entry, first, onDescribe, onRetry, onLeaveOut, onClose }: UploadRowProps) {
  const { file, state, share, saved, problem, words } = entry;
  const stuck = state === "failed" || state === "refused";
  // "IMG_4022" tells nobody anything next month. Whoever took it knows now.
  const ask = !stuck && file.type.startsWith("image/");
  if (saved && !ask) return <Saved file={saved} onClose={onClose} />;
  return (
    <li className={css.row} data-state={state} data-ask={ask || undefined}>
      <span className={css.picture}><Preview file={file} /></span>
      <div className={css.text}>
        {/* On a phone the keyboard would cover the photo that was just taken. */}
        {ask ? <TextField label="What does it show?" {...(saysNothing(file.name) ? {} : { hint: file.name })} value={words} maxLength={150} autoFocus={first && !onTouch()} enterKeyHint="done" onChange={(event) => onDescribe(event.target.value)} /> : <b>{file.name}</b>}
        {state === "sending" && <progress max={1} value={share} aria-label={`Sending ${file.name}`} />}
        {state === "ready" && !ask && <small>{say.fileSize(file.size)}</small>}
        {stuck && <small className={css.problem} role="alert">{problem}</small>}
      </div>
      {state === "failed" && <Button size="small" icon={<RotateCcw />} onClick={onRetry}>Try again</Button>}
      {(stuck || state === "ready") && <IconButton size="small" label={`Leave out ${file.name}`} onClick={onLeaveOut}><X /></IconButton>}
    </li>
  );
}

function Saved({ file: sent, onClose }: { file: BenchFile; onClose: () => void }) {
  const flow = useFlow();
  // Reading a file takes a moment. The answer comes by itself, and until then the row says so.
  const { data } = useOp("read_file", { file: sent.id, image: false }, { enabled: sent.analysis === "pending" });
  const file = data?.file ?? sent;
  const facts = [factsOf(file), file.edition > 1 && `edition ${file.edition}, the one before is kept`].filter(Boolean).join(", ");
  return (
    <li className={css.row} data-state="done">
      <Mat scale={14} className={css.picture}><Thumb file={file} /></Mat>
      <div className={css.text}>
        {file.projectId ? <Link href={`/go/${file.id}`} onClick={onClose}>{file.name}</Link> : <b>{file.name}</b>}
        <small role="status">{facts}{file.analysis === "failed" && file.meta.error ? `. ${file.meta.error}` : ""}</small>
      </div>
      {file.kind === "slice" || file.kind === "gcode" ? (
        <Button size="small" onClick={() => flow.open("run", { fileId: file.id, ...(file.projectId ? { projectId: file.projectId } : {}) })}>{WORK[file.meta.slice ? "print" : "other"].make}</Button>
      ) : (
        <Check className={css.done} role="img" aria-label="Added" />
      )}
    </li>
  );
}

/** Pictures show themselves before they are sent. Some phone formats cannot, and get an icon instead. */
function Preview({ file }: { file: File }) {
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const made = URL.createObjectURL(file);
    setAddress(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  const Icon = file.type.startsWith("image/") ? KIND_ICON.image : KIND_ICON.document;
  return address ? <img src={address} alt="" onError={() => setAddress(null)} /> : <Icon aria-hidden />;
}
