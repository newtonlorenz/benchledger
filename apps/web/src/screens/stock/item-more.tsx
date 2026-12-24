/** Everything else known about an item. Only what there is gets a panel. */
import type { ReactNode } from "react";
import { FilePlus2, NotebookPen } from "lucide-react";
import { Link } from "wouter";
import type { BenchFile, ItemDetail, Note } from "@benchledger/core/contract";
import { fileUrl } from "../../api/client.js";
import { useFlow } from "../../flows/index.js";
import { pricedPer } from "../../flows/stock-units.js";
import { Button, Code, Facts, Markdown, Mat, NeedMark, OutcomeMark, Panel, Spool, Thumb, When, Who, say } from "../../kit/index.js";
import { titleOf } from "../../viewer/names.js";
import { LessonsAbout } from "../machines/lessons.js";
import css from "./item-more.module.css";

export function ItemMore({ detail }: { detail: ItemDetail }) {
  const flow = useFlow();
  const { item, usedIn, runs, orders, notes, files } = detail;
  // Photos are on the mat already.
  const others = files.filter((file) => !item.photoIds.includes(file.id));
  const lessons = notes.filter((note) => note.type === "lesson" || note.type === "problem");
  const rest = notes.filter((note) => !lessons.includes(note));
  return (
    <>
      <div className={css.panels}>
        {usedIn.length > 0 && (
          <Rows title="What it is for">
            {usedIn.map(({ projectId, projectName, need }) => (
              <li key={need.id}>
                <Link href={`/go/${projectId}`}>{projectName}<small>{need.itemId === item.id ? `${say.amount(need.quantity, need.unit)}${need.setAside > 0 ? `, ${say.amount(need.setAside, need.unit)} reserved` : ""}` : `Could be used instead of ${need.name}`}</small></Link>
                <NeedMark state={need.state} />
              </li>
            ))}
          </Rows>
        )}
        {lessons.length > 0 && (
          <Panel title="Good to know">
            <div className={css.notes}>{lessons.map((note) => <NoteRow key={note.id} note={note} onOpen={() => flow.open("note", { note })} />)}</div>
          </Panel>
        )}
        <LessonsAbout item={item} />
        <Details item={item} />
        {(item.notes || rest.length > 0) && (
          <Panel title="Notes" action={<Button look="quiet" size="small" onClick={() => flow.open("note", { itemId: item.id })}>Add</Button>}>
            <div className={css.notes}>
              {item.notes && <Markdown>{item.notes}</Markdown>}
              {rest.map((note) => <NoteRow key={note.id} note={note} onOpen={() => flow.open("note", { note })} />)}
            </div>
          </Panel>
        )}
        {others.length > 0 && (
          <Panel title="Files" action={<Button look="quiet" size="small" onClick={() => flow.open("upload", { itemId: item.id })}>Add</Button>}>
            <ul className={css.files}>{others.map((file) => <FileRow key={file.id} file={file} />)}</ul>
          </Panel>
        )}
        {runs.length > 0 && (
          <Rows title="Used in">
            {runs.slice(0, 12).map((run) => {
              const used = run.materials.find((use) => use.itemId === item.id)?.amount;
              return (
                <li key={run.id}>
                  <Link href={`/go/${run.id}`}>{run.title}<small>{[used ? say.amount(used, run.materials.find((use) => use.itemId === item.id)!.unit) : null, run.projectName, say.ago(run.endedAt ?? run.startedAt ?? run.createdAt)].filter(Boolean).join(", ")}</small></Link>
                  {run.outcome ? <OutcomeMark outcome={run.outcome} /> : <span className={css.state}>{say.RUN_STATUS[run.status]}</span>}
                </li>
              );
            })}
          </Rows>
        )}
        {orders.length > 0 && (
          <Rows title="Orders">
            {orders.slice(0, 8).map((order) => {
              const line = order.lines.find((row) => row.itemId === item.id)!;
              return (
                <li key={order.id}>
                  <Link href={`/shopping/${order.id}`}>{order.supplier}<small>{[say.amount(line.quantity, line.unit), line.price !== null && say.money(line.price, order.currency), order.orderedAt && say.day(order.orderedAt)].filter(Boolean).join(", ")}</small></Link>
                  <span className={css.state}>{order.status !== "arrived" && order.status !== "cancelled" && order.expectedAt ? say.dueWords(order.expectedAt, new Date(), "Due") : say.ORDER[order.status]}</span>
                </li>
              );
            })}
          </Rows>
        )}
      </div>
      <div className={css.add}>
        {!item.notes && rest.length === 0 && <Button look="quiet" icon={<NotebookPen aria-hidden />} onClick={() => flow.open("note", { itemId: item.id })}>Add a note</Button>}
        {others.length === 0 && <Button look="quiet" icon={<FilePlus2 aria-hidden />} onClick={() => flow.open("upload", { itemId: item.id, want: "file" })}>Add a file</Button>}
      </div>
    </>
  );
}

const Rows = ({ title, children }: { title: string; children: ReactNode }) => <Panel title={title}><ul className={css.rows}>{children}</ul></Panel>;

function Details({ item }: { item: ItemDetail["item"] }) {
  const specs = Object.entries(item.specs).map(([key, value]): readonly [string, ReactNode] => {
    const isColor = /colou?r/iu.test(key) && /^#[0-9a-f]{6}$/iu.test(String(value));
    return isColor ? ["Colour", <span key="c" className={css.color}><Spool color={String(value)} size={20} />{String(value)}</span>] : say.setting(key, value);
  });
  const per = pricedPer(item.unit);
  const shop = item.supplier ?? (item.url ? item.url.replace(/^https?:\/\/(?:www\.)?/iu, "").split("/")[0]! : null);
  const rows = [
    ...specs,
    ["Warn me when fewer than", item.lowAt !== null && say.amount(item.lowAt, item.unit)] as const,
    ["Buy from", shop && (item.url ? <a href={item.url} target="_blank" rel="noreferrer noopener">{shop}</a> : shop)] as const,
    ["Price", item.unitCost !== null && `${say.money(item.unitCost * per[1], item.currency)} per ${per[0]}`] as const,
    ["Tags", item.tags.join(", ")] as const,
    ["Code", <Code key="code">{item.id}</Code>] as const
  ].filter(([, value]) => value !== false && value !== null && value !== "");
  return <Panel title="Details"><Facts rows={rows} /></Panel>;
}

function NoteRow({ note, onOpen }: { note: Note; onOpen: () => void }) {
  return (
    <article>
      <h3><button type="button" onClick={onOpen}>{note.title}</button></h3>
      {note.value && <p><b>{note.value}{note.unit ? ` ${note.unit}` : ""}</b></p>}
      {note.body && <Markdown>{note.body}</Markdown>}
      <p className={css.by}><Who actor={note.author} size="small" /><When at={note.createdAt} /></p>
    </article>
  );
}

function FileRow({ file }: { file: BenchFile }) {
  return (
    <li>
      <a href={fileUrl(file.id, file.kind === "image" ? "image" : "content")} {...(file.kind === "image" ? { target: "_blank", rel: "noreferrer" } : { download: file.name })}>
        <Mat scale={9} className={css.thumb}><Thumb file={file} /></Mat>
        <span>{titleOf(file)}<small>{say.FILE[file.kind]}, {say.fileSize(file.size)}</small></span>
      </a>
    </li>
  );
}
