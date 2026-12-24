/** The files of one version: things to look at on mats, papers as rows under them. */
import { Fragment, useState } from "react";
import { Link } from "wouter";
import { ChevronDown } from "lucide-react";
import type { BenchFile } from "@benchledger/core/contract";
import { Button, KIND_ICON, Mat, Thumb, When, cx, say } from "../../kit/index.js";
import { factsOf, saysNothing, titleOf } from "../../viewer/index.js";
import type { Group, Stack } from "./files-groups.js";
import { FileMenu } from "./files-menu.js";
import type { FileMenuProps } from "./files-menu.js";
import { NameField } from "./files-name.js";
import css from "./files.module.css";

export interface ListContext extends Pick<FileMenuProps, "projectId" | "coverId" | "onRename" | "onEdit"> {
  hrefOf: (file: BenchFile) => string;
  /** The file whose name is a field right now. */
  renaming: string | null;
  onRenamed: () => void;
}

/** Enough for a screen or two. The rest comes when asked for. */
const CARDS = 24;
const ROWS = 15;

export function FileGroup({ group, context, children }: { group: Group; context: ListContext; children?: React.ReactNode }) {
  const [all, setAll] = useState(false);
  const { objects, papers } = group;
  const hidden = all ? 0 : Math.max(0, objects.length - CARDS) + Math.max(0, papers.length - ROWS);
  return (
    <>
      {children}
      {objects.length > 0 && <ul className={css.cards}>{objects.slice(0, all ? undefined : CARDS).map((stack) => <Card key={stack.file.id} stack={stack} context={context} />)}</ul>}
      {papers.length > 0 && <ul className={css.rows}>{papers.slice(0, all ? undefined : ROWS).map((stack) => <Row key={stack.file.id} stack={stack} context={context} />)}</ul>}
      {hidden > 0 && <Button className={css.rest} onClick={() => setAll(true)}>Show {say.plural(hidden, "more file")}</Button>}
    </>
  );
}

function Card({ stack: { file, older }, context }: { stack: Stack; context: ListContext }) {
  const picture = file.kind === "image";
  // The empty mat says already that the file is being read, and nobody chooses a photo by its pixels.
  // A size may take two lines here, because two cards stand side by side on a phone.
  const facts = picture ? <When at={file.createdAt} /> : file.analysis === "pending" && !file.hasThumb ? say.fileSize(file.size) : factsOf(file).replaceAll("×\u00a0", "× ");
  return (
    <li className={css.card}>
      <Mat scale={18} className={css.cardMat}>
        <Thumb file={file} />
        {context.coverId === file.id && <span className={css.sign}>Project picture</span>}
      </Mat>
      <Name file={file} context={context} />
      <p className={cx(css.facts, file.analysis === "failed" && css.failed)}>{facts}</p>
      {picture && !file.note && saysNothing(file.name) && context.renaming !== file.id && <button type="button" className={css.ask} onClick={() => context.onRename(file)}>Say what it shows</button>}
      {context.renaming !== file.id && <div className={css.menu}><FileMenu file={file} {...context} /></div>}
      <Older files={older} hrefOf={context.hrefOf} />
    </li>
  );
}

function Row({ stack: { file, older }, context }: { stack: Stack; context: ListContext }) {
  const Icon = KIND_ICON[file.kind];
  return (
    <li className={css.row}>
      <Icon aria-hidden />
      <div className={css.rowText}>
        <Name file={file} context={context} />
        {file.note && <p className={css.note}>{file.note}</p>}
      </div>
      <p className={cx(css.facts, file.analysis === "failed" && css.failed)}>{factsOf(file)}</p>
      <p className={css.when}><When at={file.createdAt} /></p>
      {context.renaming !== file.id && <div className={css.menu}><FileMenu file={file} {...context} /></div>}
      <Older files={older} hrefOf={context.hrefOf} />
    </li>
  );
}

function Name({ file, context }: { file: BenchFile; context: ListContext }) {
  if (context.renaming === file.id) return <div className={css.rename}><NameField file={file} onDone={context.onRenamed} /></div>;
  const title = titleOf(file);
  return <div className={css.name}><Link href={context.hrefOf(file)} className={css.link} title={title}>{title.split(/(?<=[._-])/u).map((part, at) => <Fragment key={at}>{at > 0 && <wbr />}{part}</Fragment>)}</Link></div>;
}

/** What this file looked like before. Kept, but out of the way. */
function Older({ files, hrefOf }: { files: readonly BenchFile[]; hrefOf: ListContext["hrefOf"] }) {
  if (files.length === 0) return null;
  return (
    <details className={css.older}>
      <summary><ChevronDown aria-hidden />{say.plural(files.length, "older edition")}</summary>
      <ul>{files.map((file) => <li key={file.id}><Link href={hrefOf(file)}>Edition {file.edition}</Link><span>{factsOf(file)}, <When at={file.createdAt} /></span></li>)}</ul>
    </details>
  );
}
