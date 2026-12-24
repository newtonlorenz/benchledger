/** Naming settings that worked, so they come back by themselves next time. */
import { useState } from "react";
import type { Run } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { kindOf } from "../../flows/run-remembered.js";
import { settingsOf } from "../../flows/run-settings.js";
import { Button, Dialog, TextField } from "../../kit/index.js";

/** "PETG clamp and shoe", from "Clamp and shoe v2". */
export function suggestName(run: Pick<Run, "title" | "materials">): string {
  const part = run.title.replace(/[\s,(]+(?:v\d+(?:\.\d+)?|\w+ (?:copy|try))\)?$/iu, "").trim();
  const kind = run.materials.map((use) => kindOf(use.name)).find((name) => name !== null);
  return kind && !part.toLowerCase().includes(kind.toLowerCase()) ? `${kind} ${/^\p{Lu}\p{Ll}/u.test(part) ? part.charAt(0).toLowerCase() + part.slice(1) : part}` : part;
}

export function NameRecipe({ run, onClose }: { run: Run; onClose: () => void }) {
  const [name, setName] = useState(() => suggestName(run));
  const save = useAct("save_run", {
    said: (output) => `Kept in Recipes: ${output.run.recipe}`, onDone: onClose,
    next: { label: "Show", href: `/machines/what-worked?run=${run.id}` }
  });
  const known = settingsOf(run.settings).length > 0;
  return (
    <Dialog
      open onClose={onClose} title="Keep as a recipe"
      intro={known ? "Its settings come first the next time you make something like it." : "No settings are written down for this one yet. Add them with Edit, so there is something to repeat."}
      onSubmit={() => name.trim() && !save.isPending && save.mutate({ run: run.id, recipe: name })}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending} disabled={!name.trim()}>Keep it</Button></>}
    >
      <TextField label="What is it good for?" value={name} onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} autoFocus maxLength={120} />
    </Dialog>
  );
}
