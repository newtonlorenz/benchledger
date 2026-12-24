/** What earlier jobs taught, shown just when the next one is being set up. */
import { useState } from "react";
import { GraduationCap } from "lucide-react";
import type { MachineView, Run, RunProcess } from "@benchledger/core/contract";
import { covers } from "@benchledger/core/match";
import { useOp } from "../api/hooks.js";
import { Button, Select, say } from "../kit/index.js";
import type { MaterialLine } from "./run-file.js";
import { sayKnobs } from "./run-draft.js";
import type { RunDraft } from "./run-draft.js";
import { settingsOf } from "./run-settings.js";
import css from "./run.module.css";

const KIND = /\b(PLA|PETG|PET|ABS|ASA|TPU|TPE|PA\d*|PC|PVA|HIPS|PP|FR4|MDF|plywood|acrylic|brass|alumini?um|solder)\b/iu;

/** The kind of material in a name: "PETG translucent white" is PETG. */
export const kindOf = (name: string): string | null => KIND.exec(name)?.[1] ?? null;

export function Remembered({ lines, machineId }: { lines: readonly MaterialLine[]; machineId: string }) {
  const material = lines.map((line) => kindOf(line.name)).find((kind) => kind !== null) ?? null;
  const { data } = useOp("recall", { material: material ?? "", ...(machineId ? { machine: machineId } : {}), limit: 2 }, { enabled: material !== null });
  if (!material || !data?.lessons.length) return null;
  return (
    <ul className={css.lessons} aria-label={`Learned about ${material}`}>
      {data.lessons.slice(0, 2).map((lesson) => <li key={lesson.id}><GraduationCap aria-hidden /><span><b>{lesson.title}.</b> {lesson.body}</span></li>)}
    </ul>
  );
}

/** What the machine holds now, when that is not the bit the recipe was made with. Nothing when one of them is not known. */
export function otherBit(recipe: Run, machine: MachineView | undefined): string | null {
  const bit = bitOf(recipe);
  const loaded = machine?.machine.loaded.flatMap((slot) => slot.label ?? []) ?? [];
  if (!bit || !loaded.length || loaded.some((label) => (sizeOf(label) && sizeOf(bit) ? sizeOf(label) === sizeOf(bit) : covers(label, bit) || covers(bit, label)))) return null;
  return loaded.join(", ");
}
const bitOf = (recipe: Run): string | null => [recipe.settings["bit"], recipe.settings["tool"]].find((one) => typeof one === "string") ?? null;
/** "3.175 mm" of "3.175 mm flat end mill". */
const sizeOf = (bit: string): string | undefined => /[\d.,/]+\s*(?:mm|inch|in\b|")/iu.exec(bit)?.[0].replaceAll(/\s/gu, "").toLowerCase();

/** The recipe that fits best, on the form that asks the least. One press takes its settings, and another gives them back. The others that fit are one press further. */
export function BestRecipe({ draft }: { draft: RunDraft }) {
  const { machineId, process, lines, settings, typedKnobs } = draft;
  // The recipe itself: with its settings goes its material, and the list that is asked for again may not have it any more.
  const [taken, setTaken] = useState<Run | null>(null);
  const [at, setAt] = useState(0);
  const kind = lines.map((line) => kindOf(line.name)).find((found) => found !== null) ?? null;
  const { data } = useOp("recall", { process, ...(machineId ? { machine: machineId } : {}), ...(kind ? { material: kind } : {}), limit: 20 });
  const recipes = (data?.recipes ?? []).filter((row) => row.outcome !== "failed" && settingsOf(row.settings).length > 0);
  const sorted = recipes.toSorted((a, b) => Number(b.projectId === draft.projectId) - Number(a.projectId === draft.projectId));
  const best = taken ?? sorted[at % sorted.length];
  // A sliced file brings settings of its own, and whatever was typed is meant.
  if (!best || Object.keys(settings).length > 0 || (Object.keys(typedKnobs).length > 0 && !taken)) return null;
  const other = otherBit(best, draft.machine);
  const take = (recipe: Run | null): void => {
    setTaken(recipe);
    if (recipe) draft.startFrom(recipe);
    else draft.setKnobs({});
  };
  const another = (): void => {
    const next = (sorted.findIndex((row) => row.id === best.id) + 1) % sorted.length;
    setAt(next);
    // The tick stays where it was put, so what it stands for goes along.
    if (taken) take(sorted[next]!);
  };
  return (
    <div className={css.recipe}>
      <label>
        <input type="checkbox" checked={taken !== null} onChange={(event) => take(event.target.checked ? best : null)} />
        <span>
          <b>Start from settings that worked</b><small>{best.recipe}: {sayKnobs(best.settings, {})}</small>
          {other && <small>Made with: {bitOf(best)}. Loaded now: {other}.</small>}
        </span>
      </label>
      {sorted.length > 1 && <Button look="quiet" size="small" onClick={another}>Another one</Button>}
    </div>
  );
}

/** Copies the settings of a recipe, or of something that went well. */
export function SameAs({ machineId, process, run, onPick }: { machineId: string; process: RunProcess; run: Run | undefined; onPick: (run: Run) => void }) {
  const { data } = useOp("recall", { process, ...(machineId ? { machine: machineId } : {}), limit: 20 });
  const useful = (rows: readonly Run[] = []): Run[] => rows.filter((row) => row.id !== run?.id && row.outcome !== "failed" && settingsOf(row.settings).length > 0);
  const recipes = useful(data?.recipes);
  const others = useful(data?.runs);
  if (recipes.length + others.length === 0) return null;
  return (
    <Select label="Start from settings that worked" value="" onChange={(event) => {
      const picked = [...recipes, ...others].find((row) => row.id === event.target.value);
      if (picked) onPick(picked);
    }}>
      <option value="">Choose a recipe or an earlier job</option>
      {recipes.length > 0 && <optgroup label="Recipes">{recipes.map((row) => <option key={row.id} value={row.id}>{row.recipe}</option>)}</optgroup>}
      {others.length > 0 && <optgroup label="Went well">{others.map((row) => <option key={row.id} value={row.id}>{row.title}, {say.OUTCOME[row.outcome ?? "good"].toLowerCase()}</option>)}</optgroup>}
    </Select>
  );
}
