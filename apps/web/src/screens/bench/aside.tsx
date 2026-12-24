/** The machines, what is on its way and what runs low, beside the work. */
import { Link } from "wouter";
import { Check, PackageOpen, TriangleAlert, Truck } from "lucide-react";
import type { ItemBrief, Order, Run, WorkshopOverview } from "@benchledger/core/contract";
import { endOf } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { doneAround, goingSince } from "../../flows/run-words.js";
import { Button, Panel, Spool, cx, say } from "../../kit/index.js";
import { cameInPart, outstanding, stillToCome } from "../shopping/order-state.js";
import css from "./aside.module.css";

export function MachineCards({ machines, running, now, className }: { machines: WorkshopOverview["machines"]; running: readonly Run[]; now: number; className?: string | undefined }) {
  const byHand = running.filter((run) => !machines.some((machine) => machine.id === run.machineId));
  if (machines.length + byHand.length === 0) return null;
  const runOn = (id: string): Run | undefined => running.find((run) => run.machineId === id);
  const standing = (machine: (typeof machines)[number]): number => (runOn(machine.id) ? 0 : machine.problem ? 1 : 2);
  // A working machine says more than one with a problem, and that more than one that is simply ready.
  const sorted = [...machines].sort((a, b) => standing(a) - standing(b));
  const ready = machines.filter((machine) => standing(machine) === 2).length;
  return (
    <Panel title={machines.length ? "Machines" : "Under way"} className={className}>
      <ul className={cx(css.machines, running.length > 0 && css.busy)}>
        {byHand.map((run) => <li key={run.id}><Link href={`/go/${run.id}`}>{nameOf(run)}</Link><Progress run={run} now={now} /><Finish run={run} now={now} /></li>)}
        {sorted.map((machine) => {
          const run = runOn(machine.id);
          return (
            <li key={machine.id} data-still={!run || undefined} data-ready={standing(machine) === 2 || undefined}>
              <Link href={`/machines/${machine.id}`}>{machine.name}</Link>
              {standing(machine) === 2 && <span className={css.idle}>Free</span>}
              {run && <><Progress run={run} now={now} /><Finish run={run} now={now} /></>}
              {machine.problem && <p className={css.problem}><TriangleAlert aria-hidden />{machine.problem}</p>}
              <Loaded machine={machine} />
            </li>
          );
        })}
      </ul>
      {running.length > 0 && ready > 0 && <Link href="/machines" className={css.ready}>{ready === 1 ? "One other is free" : `${ready} others are free`}</Link>}
    </Panel>
  );
}

/** A print without a machine on record is still a print, and so is one on a machine that was put away since. */
const nameOf = (run: Run): string => run.machineName ?? (["print", "mill", "laser"].includes(run.process) ? say.PROCESS[run.process] : "By hand");

/** Things finish early, but until the time is up nobody has to press this. After that the question already stands at the top of the page. */
function Finish({ run, now }: { run: Run; now: number }) {
  const flow = useFlow();
  if ((endOf(run) ?? Infinity) <= now) return null;
  return <Button look={endOf(run) ? "plain" : "main"} icon={<Check aria-hidden />} className={css.finish} aria-label={`Done or failed: ${run.title}`} onClick={() => flow.open("run", { run, finish: true })}>Done or failed</Button>;
}

/** Spools are known by their colour. A tip or an end mill is not, so it is named. */
function Loaded({ machine }: { machine: WorkshopOverview["machines"][number] }) {
  const { loaded } = machine;
  if (loaded.some((slot) => slot.color)) {
    return (
      <ul className={css.loaded} aria-label={`Loaded in ${machine.name}`}>
        {loaded.map((slot) => <li key={slot.slot} title={`${slot.slot}: ${slot.label}`}><Spool color={slot.color} empty={!slot.itemId && !slot.color} size={26} /><span className="visually-hidden">{slot.slot}: {slot.label}</span></li>)}
      </ul>
    );
  }
  const named = loaded.filter((slot) => slot.label);
  return named.length ? <p className={css.loaded}>{named.map((slot) => slot.label).join(", ")}</p> : null;
}

export function Progress({ run, now }: { run: Run; now: number }) {
  const end = endOf(run);
  const start = run.startedAt ? Date.parse(run.startedAt) : now;
  const share = end ? Math.min(1, Math.max(0.02, (now - start) / (end - start))) : null;
  return (
    <div className={css.progress}>
      <p>{run.title}{run.projectName && <span> for {run.projectName}</span>}</p>
      {share !== null && <progress value={share} max={1} aria-label={`${run.title} progress`} />}
      <small>{end === null ? goingSince(run, now) : end > now ? <><b>About {say.duration((end - now) / 60_000)} left</b>, done around {doneAround(end, now)}</> : "Should be done"}</small>
    </div>
  );
}

/** What is still to come. When a part of it came already, only the rest is worth a word. */
export function Arriving({ orders, now }: { orders: readonly Order[]; now: number }) {
  if (orders.length === 0) return null;
  return (
    <Panel title="On its way" action={orders.length > 4 ? <Link href="/shopping" className={css.all}>All {orders.length}</Link> : undefined}>
      <ul className={css.rows}>
        {orders.slice(0, 4).map((order) => (
          <li key={order.id}>
            <Truck aria-hidden />
            <Link href={`/shopping/${order.id}`}>{order.supplier}<small>{whatComes(order)}</small></Link>
            <b>{order.expectedAt ? say.due(order.expectedAt, new Date(now)) : say.ORDER[order.status].toLowerCase()}</b>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function whatComes(order: Order): string | null {
  const [first, ...rest] = outstanding(order);
  if (!first) return null;
  const more = rest.length ? ` and ${rest.length} more` : "";
  return cameInPart(order) ? `Still missing: ${say.amount(stillToCome(first), first.unit)} of ${first.name}${more}` : `${first.name}${more}`;
}

/** Parcels that are here with nobody having looked inside. After two weeks that is no news any more. */
export function Uncounted({ orders, now }: { orders: readonly Order[]; now: number }) {
  const here = orders.filter((order) => order.arrivedAt && say.daysAway(order.arrivedAt, new Date(now)) > -14);
  if (here.length === 0) return null;
  return (
    <Panel title="Came lately" action={here.length > 3 ? <Link href="/shopping" className={css.all}>All {here.length}</Link> : undefined}>
      <ul className={css.rows}>
        {here.slice(0, 3).map((order) => (
          <li key={order.id}>
            <PackageOpen aria-hidden />
            <Link href={`/shopping/${order.id}`}>{order.supplier}<small>Came {say.ago(order.arrivedAt!, new Date(now))}, not counted</small></Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Whatever is low is on the shopping list by itself, so one line at the end says it for all of them. */
export function Low({ items }: { items: readonly ItemBrief[] }) {
  if (items.length === 0) return null;
  return (
    <Panel title="Running low" action={items.length > 5 ? <Link href="/stock?status=low" className={css.all}>All {items.length}</Link> : undefined}>
      <ul className={css.rows}>
        {items.slice(0, 5).map((item) => (
          <li key={item.id}>
            <Link href={`/stock/${item.id}`} className={css.item}>{item.name}</Link>
            <b data-out={item.status === "out" || undefined}>{item.status === "out" ? "None left" : item.quantity === null ? "Low" : say.amount(item.quantity, item.unit)}</b>
          </li>
        ))}
      </ul>
      <Link href="/shopping" className={css.listed}>{items.length === 1 ? "It is on the shopping list" : "All of them are on the shopping list"}</Link>
    </Panel>
  );
}
