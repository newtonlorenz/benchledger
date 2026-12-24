/** The fields nearly everything has. Only the name has to be filled in. */
import type { FocusEvent, MouseEvent } from "react";
import type { ItemKind, MachineType } from "@benchledger/core/contract";
import { Choice, Select, TextField, say } from "../kit/index.js";
import { inUnit } from "./stock-draft.js";
import type { Draft, Problems } from "./stock-draft.js";
import { PlaceField, SuggestField, UnitField } from "./stock-fields.js";
import type { InUse } from "./stock-form.js";
import type { Fix, Planned } from "./stock-plan.js";
import css from "./stock.module.css";

interface BasicsProps {
  draft: Draft;
  change: (part: Partial<Draft>) => void;
  setDraft: (next: (draft: Draft) => Draft) => void;
  problems: Problems;
  known: InUse;
  isNew: boolean;
  onlyMachine: boolean;
  /** For something new: whether it is in stock already, and what saving will do. */
  planned: Planned | null;
  onFix: (fix: Fix) => void;
}

export function Basics({ draft, change, setDraft, problems, known, isNew, onlyMachine, planned, onFix }: BasicsProps) {
  const machine = draft.kind === "machine";
  const target = planned?.target;
  return (
    <div className={css.fields}>
      <TextField label="Name" className={css.whole} value={draft.name} onChange={(event) => change({ name: event.target.value })} problem={problems.name} placeholder={machine ? "Bench printer" : "M3x12 screws"} maxLength={200} autoFocus={!draft.name} autoCapitalize="sentences" required />
      {planned && planned.matches.length > 0 && <InStock planned={planned} onFix={onFix} />}
      {machine ? (
        <Select label="What it is" value={draft.machine} onChange={(event) => change({ machine: event.target.value as MachineType })}>
          {Object.entries(say.MACHINE).map(([type, said]) => <option key={type} value={type}>{said}</option>)}
        </Select>
      ) : (
        <>
          <TextField label="How many" inputMode="text" value={draft.amount} onChange={(event) => change({ amount: event.target.value })} {...replaced} problem={problems.amount} hint={isNew ? "Write “about 200” when it is a guess." : null} placeholder="Not counted" />
          <UnitField value={draft.unit} onChange={(unit) => setDraft((now) => inUnit(now, unit))} />
        </>
      )}
      <PlaceField label="Place" options={known.places} value={draft.place} onPlace={(place) => change({ place })} hint={target?.location && !draft.place ? `Stays in ${target.location}.` : null} />
      {!onlyMachine && !target && (
        <Select label="Kind" value={draft.kind} onChange={(event) => change({ kind: event.target.value as ItemKind })}>
          {Object.entries(say.KIND).map(([kind, said]) => <option key={kind} value={kind}>{said}</option>)}
        </Select>
      )}
      {!machine && <SuggestField label="Category" options={known.categories} value={draft.category} onChange={(event) => change({ category: event.target.value })} placeholder="Fasteners" maxLength={80} />}
      {!machine && <TextField label="Warn me when fewer than" inputMode="decimal" value={draft.lowAt} onChange={(event) => change({ lowAt: event.target.value })} {...replaced} problem={problems.lowAt} after={draft.unit} placeholder="Never" />}
    </div>
  );
}

/** A number that is typed takes the place of the old one: 20 after 15 is not 1520. Safari would drop the selection when the finger lifts. */
const replaced = {
  onFocus: (event: FocusEvent<HTMLInputElement>): void => event.target.select(),
  onMouseUp: (event: MouseEvent): void => event.preventDefault()
};

const WAYS = [{ value: "add", label: "Add to it" }, { value: "separate", label: "Keep it apart" }] as const;

function InStock({ planned: { matches, target, way, says, problem }, onFix }: { planned: Planned; onFix: (fix: Fix) => void }) {
  return (
    <div className={css.known} aria-live="polite">
      <p>{problem ?? says}.</p>
      {matches.length > 1 && way !== "separate" && (
        <Select label="Which one" value={target?.id ?? ""} onChange={(event) => onFix({ use: event.target.value })}>
          {!target && <option value="">Choose</option>}
          {matches.map((item) => <option key={item.id} value={item.id}>{[item.location ?? "No place", say.stock(item)].join(", ")}</option>)}
        </Select>
      )}
      <Choice label="What to do" hideLabel value={way === "separate" ? "separate" : "add"} options={WAYS} onChange={(next) => onFix({ way: next })} />
    </div>
  );
}
