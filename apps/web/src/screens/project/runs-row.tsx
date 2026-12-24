/** One try in a list: how it turned out and, above all, what was different from the time before. */
import { Link } from "wouter";
import type { Run } from "@benchledger/core/contract";
import { minutesOf } from "@benchledger/core/time";
import { changesBetween, previousTry, settingsOf } from "../../flows/run-settings.js";
import type { Change } from "../../flows/run-settings.js";
import { WORK, sayProblem } from "../../flows/run-words.js";
import { Cover, Mat, OutcomeMark, When, say } from "../../kit/index.js";
import { useShown } from "./notes-menu.js";
import css from "./runs-row.module.css";

/** How it came out, or else where it is. */
export function RunMark({ run }: { run: Run }) {
  if (run.outcome) return <OutcomeMark outcome={run.outcome} />;
  return <span className={css.state}>{{ planned: "For later", running: sentence(WORK[run.process].doing), done: "No result yet", cancelled: "Called off" }[run.status]}</span>;
}

export function RunRow({ run, runs, href, about, marked = false }: { run: Run; /** What it may be compared with. */ runs: readonly Run[]; href: string; /** What the reader already knows, and does not need on every line. */ about: "project" | "machine"; /** The one the address asks for. */ marked?: boolean }) {
  const place = useShown<HTMLLIElement>(marked);
  const minutes = minutesOf(run);
  const facts = [
    about === "project" ? run.machineName : [run.projectName, run.versionLabel].filter(Boolean).join(" ") || null,
    minutes && `${run.startedAt && run.endedAt ? "" : "about "}${say.duration(minutes)}`,
    run.copies > 1 && say.plural(run.copies, "copy", "copies"),
    ...(run.materials.length > 3 ? [say.plural(run.materials.length, "part")] : run.materials.map((use) => (use.amount ? `${say.amount(use.amount, use.unit)} ${use.name}` : use.name)))
  ].filter(Boolean);
  const at = run.endedAt ?? run.startedAt;
  return (
    <li ref={place} className={css.row} data-open={marked || undefined}>
      <Mat scale={12} className={css.picture}><Cover id={run.thumbId} name={run.title} /></Mat>
      <div className={css.head}>
        <h3><Link href={href} className={css.link}>{run.title}</Link></h3>
        {facts.length > 0 && <p className={css.facts}>{facts.join(", ")}</p>}
      </div>
      <div className={css.end}><RunMark run={run} />{at && <small><When at={at} /></small>}</div>
      <div className={css.body}>
        <Difference run={run} runs={runs} />
        {(run.note || run.problems.length > 0) && <p className={css.note}>{run.problems.length > 0 && <b>{sentence(run.problems.map(sayProblem).join(", "))}.</b>} {run.note}</p>}
      </div>
    </li>
  );
}

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function Difference({ run, runs }: { run: Run; runs: readonly Run[] }) {
  const before = previousTry(run, runs);
  if (before) {
    const changes = changesBetween(before, run);
    return changes.length ? <Changes since={before.title} changes={changes} /> : <p className={css.same}>Same settings as {before.title}, as far as anyone noted.</p>;
  }
  const settings = settingsOf(run.settings).filter((row) => !row.minor).slice(0, 5);
  if (settings.length === 0) return null;
  return <p className={css.changes}>{settings.map(({ key, label, value }) => <span key={key}>{label} <b>{value}</b></span>)}</p>;
}

/** "Since Shade v1: Nozzle 235 → 245 °C". */
export function Changes({ since, changes }: { since: string; changes: readonly Change[] }) {
  return (
    <p className={css.changes} data-changed>
      <span className={css.since}>Since {since}</span>
      {changes.slice(0, 6).map(({ label, from, to }) => (
        <span key={label}>{label} {from} <i aria-hidden>→</i><span className="visually-hidden"> to </span> <b>{to}</b></span>
      ))}
      {changes.length > 6 && <span>and {changes.length - 6} more</span>}
    </p>
  );
}
