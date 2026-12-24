/** Settings as fields: the usual ones for this kind of work, plus anything else worth writing down. */
import { useState } from "react";
import { Plus } from "lucide-react";
import type { RunProcess, Specs } from "@benchledger/core/contract";
import { Button, TextField, cx, say } from "../kit/index.js";
import { USUAL } from "./run-words.js";
import css from "./run.module.css";

export function Knobs({ process, given, typed, onChange }: { process: RunProcess; /** Known already, from the file or from before. */ given: Specs; typed: Record<string, string>; onChange: (typed: Record<string, string>) => void }) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  // Names of profiles and plates need the whole line, so they follow the short ones.
  const long = (key: string): boolean => String(given[key] ?? "").length > 12;
  const keys = [...new Set([...USUAL[process], ...Object.keys(given), ...Object.keys(typed)])].sort((a, b) => Number(long(a)) - Number(long(b)));
  const add = (): void => {
    const key = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/gu, "");
    if (!key || !value.trim()) return;
    onChange({ ...typed, [key]: value.trim() });
    setName("");
    setValue("");
  };
  return (
    <>
      <div className={css.knobs}>
        {keys.map((key) => {
          // The label and the unit come from saying the setting with a stand-in value.
          const [label, said] = say.setting(key, 1);
          const unit = said.replace(/^1 ?/u, "");
          const known = String(given[key] ?? "");
          return (
            <div key={key} className={cx(long(key) && css.wide)}>
              <TextField
                label={label} after={unit || undefined}
                value={typed[key] ?? (unit && known.endsWith(unit) ? known.slice(0, -unit.length).trimEnd() : known)}
                onChange={(event) => onChange({ ...typed, [key]: event.target.value })}
              />
            </div>
          );
        })}
      </div>
      <div
        className={css.newKnob} role="group" aria-label="Write down one more"
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          // Enter adds the setting instead of saving everything half-finished.
          event.preventDefault();
          add();
        }}
      >
        <TextField label="Another setting" placeholder="Fan" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} />
        <TextField label="Value" placeholder="40 %" value={value} onChange={(event) => setValue(event.target.value)} maxLength={200} />
        <Button icon={<Plus />} disabled={!name.trim() || !value.trim()} onClick={add}>Add</Button>
      </div>
    </>
  );
}
