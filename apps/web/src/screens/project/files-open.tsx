/** One file, large, on top of the list it came from. */
import { Fragment, useState } from "react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import type { BenchFile, ProjectDetail } from "@benchledger/core/contract";
import { fileUrl } from "../../api/client.js";
import { useFlow } from "../../flows/index.js";
import { WORK } from "../../flows/run-words.js";
import { Button, ButtonLink, Dialog, IconButton, When, Who } from "../../kit/index.js";
import { FileView, titleOf, wayToShow } from "../../viewer/index.js";
import { othersToCompare, versionsOf } from "./files-groups.js";
import type { ListContext } from "./files-list.js";
import { FileMenu } from "./files-menu.js";
import { NameField } from "./files-name.js";
import css from "./files-open.module.css";

interface OpenFileProps {
  file: BenchFile;
  project: ProjectDetail;
  /** Everything on the list, in its order. */
  beside: readonly BenchFile[];
  context: ListContext;
  onOpen: (file: BenchFile) => void;
  onClose: () => void;
}

export function OpenFile({ file, project, beside, context, onOpen, onClose }: OpenFileProps) {
  const flow = useFlow();
  const at = beside.findIndex((other) => other.id === file.id);
  const step = (by: number): void => {
    const next = at < 0 ? undefined : beside[at + by];
    if (next) onOpen(next);
  };
  const newest = file.replacedBy ? project.files.find((other) => other.id === file.replacedBy) : undefined;
  const version = project.allVersions.find((one) => one.id === file.versionId);
  const others = othersToCompare(file, project);
  const canBeRun = file.kind === "slice" || file.kind === "gcode";
  return (
    <Dialog
      open onClose={onClose} size="full" fill title={titleOf(file)}
      intro={(
        <span className={css.about}>
          <span>{version ? `${version.label}, added` : "Added"} by <Who actor={file.author} size="small" /> <When at={file.createdAt} /></span>
          {newest && <span>This is edition {file.edition}. <Link href={context.hrefOf(newest)} replace>Open the newest</Link></span>}
          {others.length > 0 && <span>To compare with an earlier version, open {others.map((other, n) => <Fragment key={other.id}>{n > 0 && (n === others.length - 1 ? " or " : ", ")}<Link href={context.hrefOf(other)} replace>{titleOf(other)}</Link></Fragment>)}</span>}
        </span>
      )}
      actions={(
        <>
          {beside.length > 1 && at >= 0 && (
            <div className={css.steps}>
              <IconButton label="Previous file" look="plain" disabled={at === 0} onClick={() => step(-1)}><ChevronLeft /></IconButton>
              <span aria-live="polite">{at + 1} of {beside.length}</span>
              <IconButton label="Next file" look="plain" disabled={at === beside.length - 1} onClick={() => step(1)}><ChevronRight /></IconButton>
            </div>
          )}
          <div className={css.menu}><FileMenu file={file} {...context} onRemoved={onClose} /></div>
          {/* Without a preview there is a download button in the middle of the screen already. */}
          {wayToShow(file) !== "none" && <ButtonLink {...(canBeRun ? { className: css.spare } : {})} href={fileUrl(file.id, "content")} download={file.name} icon={<Download />}>Download</ButtonLink>}
          {canBeRun && <Button onClick={() => flow.open("run", { projectId: project.id, fileId: file.id })}>{WORK[file.meta.slice ? "print" : "other"].make}</Button>}
        </>
      )}
    >
      <div className={css.fill}>
        {context.renaming === file.id && <NameField key={`name of ${file.id}`} file={file} onDone={context.onRenamed} />}
        {file.note && <Note key={file.id} text={file.note} />}
        <div className={css.view}><FileView file={file} versions={versionsOf(file, project)} onStep={step} /></div>
      </div>
    </Dialog>
  );
}

const LONG = 220;

function Note({ text }: { text: string }) {
  const [all, setAll] = useState(text.length <= LONG);
  return (
    <p className={css.note}>
      {all ? text : `${text.slice(0, LONG).trimEnd()}... `}
      {!all && <button type="button" onClick={() => setAll(true)}>Show all</button>}
    </p>
  );
}
