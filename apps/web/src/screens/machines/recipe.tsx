/** Settings to use again: the numbers first, ready to copy into a slicer or a chat. */
import { Link } from "wouter";
import type { Run } from "@benchledger/core/contract";
import { materialsOf, settingsOf, settingsText } from "../../flows/run-settings.js";
import { CopyButton, OutcomeMark, cx, say } from "../../kit/index.js";
import { useShown } from "../project/notes-menu.js";
import { hrefOf } from "./now.js";
import css from "./recipe.module.css";

const MOST = 9;

export function Recipe({ run, hideMachine, marked = false }: { run: Run; hideMachine?: boolean; /** The one the address asks for. */ marked?: boolean }) {
  const place = useShown<HTMLElement>(marked);
  const all = settingsOf(run.settings).filter((row) => !row.minor);
  // A sliced file knows dozens. The knobs come first, and the rest is one press away, where it was made.
  const settings = all.slice(0, MOST);
  // A board takes a dozen parts. Those say nothing about the settings.
  const where = [hideMachine ? null : run.machineName, run.materials.length < 3 && materialsOf(run)].filter(Boolean).join(", ");
  const at = run.endedAt ?? run.createdAt;
  return (
    <article ref={place} className={css.recipe} data-open={marked || undefined}>
      <header>
        <h3>{run.recipe ?? <Link href={hrefOf(run)}>{run.title}</Link>}</h3>
        {where && <p>{where}</p>}
      </header>
      {settings.length ? (
        <dl>
          {settings.map(({ key, label, value }) => <div key={key} className={cx(value.length > 14 && css.long)}><dt>{label}</dt><dd>{value}</dd></div>)}
          {all.length > MOST && <div><dt>And more</dt><dd><Link href={hrefOf(run)}>{all.length - MOST} others</Link></dd></div>}
        </dl>
      ) : <p className={css.none}>No settings are written down.</p>}
      {run.note && <p className={css.note}>{run.note}</p>}
      <footer>
        <p>{run.outcome && <OutcomeMark outcome={run.outcome} />}<span>{run.recipe && <><Link href={hrefOf(run)}>{run.title}</Link>, </>}{say.ago(at)}</span></p>
        {all.length > 0 && <CopyButton size="small" text={settingsText(run)} what={`settings of ${run.recipe ?? run.title}`}>Copy</CopyButton>}
      </footer>
    </article>
  );
}
