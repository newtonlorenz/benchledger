/** Shown when there is geometry but no way to draw it. */
import { useState } from "react";
import type { ReactNode } from "react";
import { Download } from "lucide-react";
import type { BenchFile } from "@benchledger/core/contract";
import { fileUrl } from "../api/client.js";
import { Button, ButtonLink, Thumb } from "../kit/index.js";
import css from "./plain.module.css";

export function NoShape({ file, onRetry, children }: { file: BenchFile; onRetry?: () => void; children: ReactNode }) {
  const [noView, setNoView] = useState(false);
  return (
    <div className={css.still}>
      <div className={css.stillPicture}>
        {noView ? <Thumb file={file} /> : <img src={fileUrl(file.id, "view")} alt={`Four views of ${file.name}`} onError={() => setNoView(true)} />}
      </div>
      <div className={css.stillText} role="status">
        <p>{children}</p>
        {onRetry && <Button onClick={onRetry}>Show it again</Button>}
        <ButtonLink href={fileUrl(file.id, "content")} download={file.name} icon={<Download />}>Download</ButtonLink>
      </div>
    </div>
  );
}
