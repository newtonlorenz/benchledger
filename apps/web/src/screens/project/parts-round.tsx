/** The parts list as a walk round the workshop: one place at a time, ticked off as things are picked up. */
import type { Need, ProjectDetail } from "@benchledger/core/contract";
import { NeedMark, Tape, cx, say } from "../../kit/index.js";
import { byPlace, usePicking } from "./parts-places.js";
import { isUsed, namesOf, reasonOf, stillOf } from "./parts-sense.js";
import css from "./parts-round.module.css";

export function Round({ project, needs = project.needs, large }: { project: ProjectDetail; needs?: readonly Need[]; /** For a phone on a stand, an arm's length away. */ large?: boolean }) {
  const { picked, pick } = usePicking(project);
  return (
    <div className={cx(css.round, large && css.large)}>
      {byPlace(needs).map((place) => (
        <section key={place.key} className={css.place} aria-label={place.name ?? (place.here ? "No place written down" : "Not here yet")}>
          <h2>{place.name ? <Tape size="large">{place.name}</Tape> : place.here ? "No place written down" : "Not here yet"}</h2>
          <ul>{place.needs.map((need) => <Pick key={need.id} need={need} here={place.here} on={picked(need)} onChange={(on) => pick(need, on)} />)}</ul>
        </section>
      ))}
    </div>
  );
}

function Pick({ need, here, on, onChange }: { need: Need; here: boolean; on: boolean; onChange: (on: boolean) => void }) {
  const { name, listed } = namesOf(need);
  // It is where it belongs, so there is nothing to fetch and nothing to put back.
  const used = isUsed(need);
  return (
    <li>
      <label className={css.pick} data-on={on || used || undefined}>
        <input type="checkbox" checked={on || used} disabled={used} onChange={(event) => onChange(event.target.checked)} />
        <span className={css.words}>
          <b>{name}</b>
          {listed && <small>for {listed}</small>}
          {need.spec && <small>{need.spec}</small>}
          {used && <small>Already used</small>}
          {need.state !== "have" && !on && (
            <small className={css.doubt}>
              {!here && <NeedMark state={need.state} />}
              <span>{reasonOf(need)}</span>
            </small>
          )}
        </span>
        <span className={css.amount}>{need.reusable && need.quantity === 1 ? "" : say.amount(used ? need.quantity : stillOf(need), need.unit)}</span>
      </label>
    </li>
  );
}
