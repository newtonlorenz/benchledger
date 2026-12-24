/** Which of two versions to look at: the earlier one, both, or the later one. Works the same on shapes and on pictures. */
import { Choice, Select } from "../kit/index.js";
import type { Versions } from "./compare.js";
import type { Blend } from "./stage.js";
import css from "./versus.module.css";

export function Versus({ versions: { own, earlier }, against, blend, onAgainst, onBlend }: { versions: Versions; /** Id of the earlier file. */ against: string; blend: Blend; onAgainst: (id: string) => void; onBlend: (blend: Blend) => void }) {
  const label = earlier.find(({ file }) => file.id === against)?.label ?? "";
  return (
    <div className={css.versus}>
      {earlier.length > 1 && (
        <Select label="Compare with" hideLabel value={against} onChange={(event) => onAgainst(event.target.value)}>
          {earlier.map(({ file, label: name }) => <option key={file.id} value={file.id}>With {name}</option>)}
        </Select>
      )}
      <Choice label="Show" hideLabel value={blend} onChange={onBlend} options={[{ value: "before", label: label }, { value: "both", label: "Both" }, { value: "after", label: own }]} />
    </div>
  );
}
