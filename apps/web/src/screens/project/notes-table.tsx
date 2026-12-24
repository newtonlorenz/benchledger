/** Measurements, as the table you want beside you while drawing or cutting. */
import { CircleHelp, Plus } from "lucide-react";
import type { Note } from "@benchledger/core/contract";
import { IconButton, Markdown, Panel, say } from "../../kit/index.js";
import { NoteMenu, useShown } from "./notes-menu.js";
import { amountOf } from "./notes-state.js";
import css from "./notes.module.css";

export function Measurements({ facts, open, onAdd }: { facts: readonly Note[]; open: string | null; onAdd: () => void }) {
  return (
    <Panel title="Measurements" className={css.facts} action={<IconButton label="Add a measurement" onClick={onAdd}><Plus /></IconButton>}>
      <table className={css.table}>
        <thead><tr><th scope="col">What</th><th scope="col">Value</th><th scope="col">Source</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
        <tbody>{facts.map((fact) => <Fact key={fact.id} fact={fact} open={fact.id === open} />)}</tbody>
      </table>
    </Panel>
  );
}

/** A number and its unit stay on one line. A whole sentence may wrap. */
const short = (amount: string): string => (amount.length < 18 ? amount.replaceAll(" ", "\u00a0") : amount);

function Fact({ fact, open }: { fact: Note; open: boolean }) {
  const place = useShown<HTMLTableRowElement>(open);
  const state = { "data-open": open || undefined, "data-old": fact.supersededBy ? true : undefined };
  return (
    <>
      <tr ref={place} {...state}>
        <th scope="row">
          {fact.title}
          {fact.supersededBy && <small>Replaced</small>}
        </th>
        <td className={css.value}>{short(amountOf(fact)) || "No value"}</td>
        <td title={`Written down ${say.ago(fact.createdAt)} by ${fact.author.name}`}>
          {/* An assumption used as a fact is how parts end up not fitting. */}
          {fact.basis === "assumed" ? <span className={css.assumed}><CircleHelp aria-hidden />{say.BASIS.assumed}</span> : fact.basis ? say.BASIS[fact.basis] : "Not said"}
        </td>
        <td><NoteMenu note={fact} /></td>
      </tr>
      {fact.body && <tr className={css.under} {...state}><td colSpan={4}><Markdown className={css.remark!}>{fact.body}</Markdown></td></tr>}
    </>
  );
}
