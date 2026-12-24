/** Choosing the file to work from, or adding a new one. */
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import type { BenchFile, RunProcess, Version } from "@benchledger/core/contract";
import { upload } from "../api/upload.js";
import { Button, Select, useToast } from "../kit/index.js";
import { WORKS_FROM, sayFile } from "./run-file.js";
import css from "./run.module.css";

export function FilePick({ process, files, versions, file, fileId, projectId, onPick }: { process: RunProcess; files: readonly BenchFile[]; versions: readonly Version[]; file: BenchFile | undefined; fileId: string; projectId: string; onPick: (id: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState<number | null>(null);
  const toast = useToast();
  const send = async (chosen: File | undefined): Promise<void> => {
    if (!chosen) return;
    setSending(0);
    try {
      onPick((await upload(chosen, projectId ? { project: projectId } : {}, setSending)).id);
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    } finally {
      setSending(null);
    }
  };
  const usable = files.filter((row) => !row.replacedBy && WORKS_FROM.has(row.kind));
  const sliced = (row: BenchFile): boolean => row.kind === "slice" || row.kind === "gcode";
  // Every version has its own "lid.stl", so the newest come first, under their version.
  const groups = [...versions].reverse().map(({ id, label }): [string, BenchFile[]] => [label, usable.filter((row) => row.versionId === id)]);
  const shared = usable.filter((row) => !versions.some(({ id }) => id === row.versionId));
  return (
    <div className={css.file}>
      <Select label="File" value={fileId} onChange={(event) => onPick(event.target.value)} hint={file && sayFile(file, process)}>
        <option value="">None</option>
        {fileId && !usable.some((row) => row.id === fileId) && <option value={fileId}>{file?.name ?? "This file"}</option>}
        {[...groups, ["For all versions", shared] as [string, BenchFile[]]].map(([label, rows]) => rows.length > 0 && (
          <optgroup key={label} label={label}>
            {rows.sort((a, b) => Number(sliced(b)) - Number(sliced(a))).map((row) => <option key={row.id} value={row.id}>{row.name}{sliced(row) ? " (sliced)" : ""}</option>)}
          </optgroup>
        ))}
      </Select>
      <Button icon={<Upload />} busy={sending !== null} onClick={() => input.current?.click()}>{sending === null ? "Add a file" : `${Math.round(sending * 100)} %`}</Button>
      <input
        ref={input} type="file" hidden aria-label="Sliced file or model"
        onChange={(event) => {
          void send(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </div>
  );
}
