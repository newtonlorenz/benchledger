/** Every change to the amount, newest first, like a ledger: what, who, why, and what it left. */
import { useState } from "react";
import { Link } from "wouter";
import type { ItemDetail, StockEvent } from "@benchledger/core/contract";
import { SOME_SHOP } from "@benchledger/core/words";
import { Button, Empty, Panel, When, Who, say } from "../../kit/index.js";
import { isOneTool } from "./find.js";
import css from "./history.module.css";

export function whatHappened(event: StockEvent, first: boolean): string {
  const moved = say.amount(Math.abs(event.delta), event.unit);
  switch (event.kind) {
    case "count": {
      if (event.after === null) return "Counted";
      if (first || event.delta === event.after) return `Counted ${say.amount(event.after, event.unit)}`;
      return event.delta === 0 ? "Counted, still the same" : `Counted, ${moved} ${event.delta > 0 ? "more" : "fewer"} than thought`;
    }
    case "estimate": return event.after === null ? "Roughly the same" : `Roughly ${say.amount(event.after, event.unit)}`;
    case "add": return `Got ${moved}${first ? "" : " more"}`;
    case "use": return `Used ${moved}`;
    case "receive": return `${moved} arrived`;
    case "return": return `${moved} came back`;
    case "lost": return `Lost ${moved}`;
    case "reversal": return "Put back as it was";
  }
}

const SHORT = 8;

export function AmountHistory({ detail }: { detail: ItemDetail }) {
  const { events, usedIn, runs, orders } = detail;
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, SHORT);
  const projects = new Map([...usedIn.map((use) => [use.projectId, use.projectName] as const), ...runs.map((run) => [run.projectId, run.projectName] as const)]);
  const because = (event: StockEvent) => {
    const run = runs.find((known) => known.id === event.runId);
    const order = orders.find((known) => known.id === event.orderId);
    if (event.runId) return <Link href={`/go/${event.runId}`}>{run?.title ?? event.reason ?? "A job"}</Link>;
    if (event.orderId) return <Link href={`/shopping/${event.orderId}`}>{order ? (order.supplier === SOME_SHOP ? SOME_SHOP : `${order.supplier} order`) : "An order"}</Link>;
    return (
      <>
        {event.projectId && <Link href={`/go/${event.projectId}`}>{projects.get(event.projectId) ?? "A project"}</Link>}
        {event.projectId && event.reason && ", "}
        {event.kind !== "reversal" && event.reason}
      </>
    );
  };
  // Nobody counts the one pair of calipers.
  if (events.length === 0 && isOneTool(detail.item)) return null;
  return (
    <Panel title="How the amount changed">
      {events.length === 0 ? <Empty title="No changes yet">Counting, using and buying are written down here, with who did it.</Empty> : (
        <ol className={css.rows}>
          {shown.map((event, n) => (
            <li key={event.id}>
              <p>{whatHappened(event, n === events.length - 1)}<small>{because(event)}</small></p>
              <span className={css.who}><Who actor={event.actor} size="small" /></span>
              <span className={css.when}><When at={event.at} /></span>
              <b>{event.after === null ? "" : say.amount(event.after, event.unit)}</b>
            </li>
          ))}
        </ol>
      )}
      {events.length > shown.length && <Button look="quiet" size="small" onClick={() => setAll(true)}>Show {events.length - shown.length} older</Button>}
    </Panel>
  );
}
