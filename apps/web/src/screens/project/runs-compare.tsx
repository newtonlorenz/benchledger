/** Two tries side by side. What was noted both times and differs comes first: that is usually the answer. */
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "wouter";
import type { Run } from "@benchledger/core/contract";
import { minutesOf } from "@benchledger/core/time";
import { materialsOf, newestFirst, previousTry, settingsOf, settingsText } from "../../flows/run-settings.js";
import { sayProblem } from "../../flows/run-words.js";
import { CopyButton, Cover, Mat, Panel, Select, say } from "../../kit/index.js";
import css from "./runs-compare.module.css";
import { RunMark } from "./runs-row.js";

interface Row {
  key: string;
  label: string;
  here: string | null;
  there: string | null;
  minor: boolean;
}

export function CompareRuns({ run, runs }: { run: Run; runs: readonly Run[] }) {
  const [params, setParams] = useSearchParams();
  const others = [...runs].filter((other) => other.id !== run.id && other.status !== "cancelled").sort(newestFirst);
  const asked = params.get("with");
  const other = asked === "none" ? null : (others.find((row) => row.id === asked) ?? previousTry(run, runs));
  const compare = (id: string): void => setParams((before) => {
    const next = new URLSearchParams(before);
    next.set("with", id);
    return next;
  }, { replace: true });

  const rows = rowsFor(run, other);
  const known = settingsOf(run.settings).length > 0;
  const both = rows.filter((row) => row.here !== null && row.there !== null);
  const different = both.filter((row) => row.here !== row.there);
  const folded = [["Written down for only one", rows.filter((row) => !both.includes(row))], ["The same both times", both.filter((row) => !different.includes(row))]] as const;
  return (
    <Panel
      title="Settings" className={css.panel}
      action={(others.length > 0 || known) && (
        <div className={css.tools}>
          {others.length > 0 && (
            <Select label="Compare with" hideLabel value={other?.id ?? "none"} onChange={(event) => compare(event.target.value)} className={css.pick}>
              <option value="none">Compare with</option>
              {others.map((row) => <option key={row.id} value={row.id}>{row.title}{row.outcome ? `, ${say.OUTCOME[row.outcome].toLowerCase()}` : ""}</option>)}
            </Select>
          )}
          {known && <CopyButton text={settingsText(run)} what={`${run.title} settings`}>Copy</CopyButton>}
        </div>
      )}
    >
      {rows.length === 0 ? <p className={css.none}>No settings are written down. {run.process === "print" ? "Attach the sliced file, or add them with Edit." : "Add them with Edit."}</p> : (
        <table className={css.table} data-two={other ? true : undefined}>
          <thead className={other ? undefined : "visually-hidden"}>
            <tr>
              <td />
              {other && <Head run={other} said="Compared with" />}
              <Head run={run} said="This one" />
            </tr>
          </thead>
          <Lines rows={other ? different : rows} two={other !== null} />
        </table>
      )}
      {other && different.length === 0 && <p className={css.none}>Nothing that was noted both times is different.</p>}
      {other && folded.map(([title, some]) => some.length > 0 && (
        <details key={title} className={css.fold}>
          <summary>{title} <span>{some.length}</span><ChevronDown aria-hidden /></summary>
          <table className={css.table} data-two><Lines rows={some} two /></table>
        </details>
      ))}
    </Panel>
  );
}

function Head({ run, said }: { run: Run; said: string }) {
  return (
    <th scope="col">
      <Mat scale={12} className={css.picture}><Cover id={run.thumbId} name={run.title} /></Mat>
      <small>{said}</small>
      <span>{run.title}</span>
      <RunMark run={run} />
    </th>
  );
}

function Lines({ rows, two }: { rows: readonly Row[]; two: boolean }) {
  const cell = (value: string | null) => value ?? <span className={css.unknown}>Not noted</span>;
  return (
    <tbody>
      {rows.map((row) => (
        <tr key={row.key} data-different={(two && row.here !== null && row.there !== null && row.here !== row.there) || undefined}>
          <th scope="row">{row.label}</th>
          {two && <td>{cell(row.there)}</td>}
          <td>{cell(row.here)}</td>
        </tr>
      ))}
    </tbody>
  );
}

/** Settings of both, in one order. Machine, material and time only matter once there is something to compare them with. */
export function rowsFor(run: Run, other: Run | null): Row[] {
  const here = settingsOf(run.settings);
  const there = other ? settingsOf(other.settings) : [];
  const value = (rows: typeof here, key: string): string | null => rows.find((row) => row.key === key)?.value ?? null;
  const keyed = [...here, ...there.filter((row) => !here.some((mine) => mine.key === row.key))].map(({ key, label, minor }): Row => ({ key, label, minor, here: value(here, key), there: value(there, key) }));
  const settings = keyed.flatMap((row) => {
    // "brim" one time and "brim_mm" the other time is one setting under two names.
    const twin = keyed.find((one) => one.label === row.label && one !== row && ((one.here === null && row.there === null) || (one.there === null && row.here === null)));
    return !twin ? [row] : row.here === null ? [] : [{ ...row, there: twin.there }];
  });
  if (!other) return settings;
  const time = (one: Run): string | null => {
    const minutes = minutesOf(one);
    return minutes ? say.duration(minutes) : null;
  };
  const trouble = (one: Run): string | null => one.problems.map(sayProblem).join(", ") || (one.status === "done" ? "Nothing" : null);
  const about: Row[] = [
    { key: "machine", label: "Machine", minor: false, here: run.machineName, there: other.machineName },
    { key: "material", label: "Material", minor: false, here: materialsOf(run) || null, there: materialsOf(other) || null }
  ];
  const after: Row[] = [
    { key: "time", label: "Time", minor: true, here: time(run), there: time(other) },
    { key: "problems", label: "Went wrong", minor: true, here: trouble(run), there: trouble(other) }
  ];
  return [...about, ...settings.filter((row) => !row.minor), ...settings.filter((row) => row.minor), ...after].filter((row) => row.here !== null || row.there !== null);
}
