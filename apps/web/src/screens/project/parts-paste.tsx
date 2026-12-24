/** Turns a pasted list into parts. Shows what was understood first, so a mistake is fixed here and not one line at a time later. */
import { useRef, useState } from "react";
import { FileUp, X } from "lucide-react";
import type { ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, Dialog, IconButton, Select, TextArea, TextField, say } from "../../kit/index.js";
import { lineFor } from "./parts-add.js";
import { readAmount } from "../../flows/stock-units.js";
import type { ReadList, ReadPart } from "./parts-read.js";
import { partsFrom, readParts } from "./parts-table.js";
import type { Columns, Table } from "./parts-table.js";
import css from "./parts-paste.module.css";

interface Row extends ReadPart {
  key: number;
  /** As typed, so half a number is not corrected while someone is still typing. */
  amount: string;
}
interface Understood {
  table: Table | null;
  rows: Row[];
  skipped: string[];
}

const MOST = 500;
const rowsOf = ({ parts }: ReadList): Row[] => parts.map((part, key) => ({ ...part, key, amount: String(part.quantity) }));
const understand = (text: string): Understood | null => {
  const read = readParts(text);
  return read.parts.length ? { table: read.table, rows: rowsOf(read), skipped: read.skipped } : null;
};
const sameName = (a: string, b: string): boolean => a.trim().toLowerCase().replace(/\s+/gu, " ") === b.trim().toLowerCase().replace(/\s+/gu, " ");

export function PasteParts({ project, text: given, onClose }: { project: ProjectDetail; text: string; onClose: () => void }) {
  const [text, setText] = useState(given);
  const [list, setList] = useState(() => understand(given));
  const [lost, setLost] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const save = useAct("save_project", {
    said: ({ needs, notes }) => `Added ${say.plural(needs.length, "part")}.${notes.length === 1 ? ` ${notes[0]}` : notes.length ? ` ${notes.length} were matched to stock by a similar name, so give those a look.` : ""}`,
    onDone: onClose
  });

  const read = (source: string): void => {
    setText(source);
    const found = understand(source);
    setLost(!found && source.trim() !== "");
    setList(found);
  };

  if (!list) {
    return (
      <Dialog
        open onClose={onClose} keepOpen={text !== ""} title="Paste a parts list" intro="Rows from a spreadsheet, a KiCad BOM, or one part after another, such as 8x M3x12 screws." onSubmit={() => read(text)}
        actions={<><Button icon={<FileUp />} onClick={() => picker.current?.click()}>Open a file</Button><Button type="submit" look="main" disabled={!text.trim()}>Next</Button></>}
      >
        <TextArea
          label="Parts list" hideLabel className={css.box} value={text} rows={10} autoFocus onChange={(event) => setText(event.target.value)}
          problem={lost ? "No parts were found in this. Put one part on each line." : null}
          onPaste={(event) => {
            // Pasting into an empty box is the whole job, so go straight on.
            const pasted = event.clipboardData.getData("text/plain");
            if (text.trim() || !pasted.trim()) return;
            event.preventDefault();
            read(pasted);
          }}
        />
        <input ref={picker} type="file" accept=".csv,.tsv,.txt,.md,text/csv,text/plain" hidden onChange={(event) => void event.target.files?.[0]?.text().then(read)} />
      </Dialog>
    );
  }

  const change = (key: number, part: Partial<Row>): void => setList({ ...list, rows: list.rows.map((row) => (row.key === key ? { ...row, ...part } : row)) });
  const named = list.rows.filter((row) => row.name.trim());
  const wrong = named.some((row) => readAmount(row.amount, row.unit) === null);
  return (
    <Dialog
      open onClose={onClose} keepOpen size="wide" title={say.plural(named.length, "part")} intro="This is what was understood. Change anything that is not right."
      onSubmit={() => !wrong && named.length > 0 && named.length <= MOST && save.mutate({ project: project.id, parts: named.map((row) => lineFor({ ...row, name: row.name.trim(), quantity: readAmount(row.amount, row.unit)!, unit: row.unit.trim() || "pcs", spec: row.spec?.trim() || null })) })}
      actions={<><Button onClick={() => setList(null)}>Back to the text</Button><Button type="submit" look="main" busy={save.isPending} disabled={wrong || named.length === 0 || named.length > MOST}>Add {say.plural(named.length, "part")}</Button></>}
    >
      {named.length > MOST && <p className={css.note}>That is more than {MOST} at once. Take some out, and paste the rest afterwards.</p>}
      {list.table && <Which table={list.table} onChange={(columns) => setList({ ...list, table: { ...list.table!, columns }, ...regroup(list.table!, columns) })} />}
      <ul className={css.rows}>
        {list.rows.map((row, at) => {
          const there = project.needs.find((need) => sameName(need.name, row.name));
          const label = (what: string): string => `${what} of part ${at + 1}`;
          return (
            <li key={row.key}>
              <TextField label={label("Amount")} hideLabel inputMode="decimal" className={css.amount} value={row.amount} problem={readAmount(row.amount, row.unit) === null ? "Not a number" : null} onChange={(event) => change(row.key, { amount: event.target.value })} />
              <TextField label={label("Unit")} hideLabel className={css.unit} value={row.unit} maxLength={24} onChange={(event) => change(row.key, { unit: event.target.value })} />
              <TextField label={label("Name")} hideLabel className={css.name} value={row.name} maxLength={200} onChange={(event) => change(row.key, { name: event.target.value })} />
              <TextField label={label("Details")} hideLabel className={css.spec} placeholder="Details" value={row.spec ?? ""} onChange={(event) => change(row.key, { spec: event.target.value })} />
              <IconButton label={`Leave out ${row.name || `part ${at + 1}`}`} onClick={() => setList({ ...list, rows: list.rows.filter((other) => other !== row) })}><X /></IconButton>
              {(there || row.offer) && <p className={css.note}>{[there && `Already on the list with ${say.amount(there.quantity, there.unit)}. This changes that line.`, row.offer && `Sold by ${row.offer.supplier}.`].filter(Boolean).join(" ")}</p>}
            </li>
          );
        })}
      </ul>
      {list.skipped.length > 0 && <p className={css.note}>Left out: {list.skipped.slice(0, 5).map((line) => line.slice(0, 60)).join("; ")}{list.skipped.length > 5 ? ` and ${list.skipped.length - 5} more lines` : ""}</p>}
    </Dialog>
  );
}

const regroup = (table: Table, columns: Columns): Pick<Understood, "rows" | "skipped"> => {
  const read = partsFrom(table, columns);
  return { rows: rowsOf(read), skipped: read.skipped };
};

/** Lets the person say which column is which, for tables with unusual headings or none. */
function Which({ table, onChange }: { table: Table; onChange: (columns: Columns) => void }) {
  // A board's parts are named after their value until a real name column is picked.
  const name = table.columns.name === undefined ? "value" : "name";
  const details = table.columns.spec === undefined && table.columns.note !== undefined ? "note" : "spec";
  return (
    <div className={css.which}>
      {([[name, "Name comes from"], ["quantity", "Amount comes from"], [details, "Details come from"]] as const).map(([role, label]) => (
        <Select
          key={label} label={label} value={table.columns[role] ?? ""}
          onChange={(event) => {
            const { [role]: _was, ...others } = table.columns;
            onChange(event.target.value === "" ? others : { ...others, [role]: Number(event.target.value) });
          }}
        >
          <option value="">None</option>
          {table.heads.map((head, column) => <option key={column} value={column}>{head}</option>)}
        </Select>
      ))}
    </div>
  );
}
