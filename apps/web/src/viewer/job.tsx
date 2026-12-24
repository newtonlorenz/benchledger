/** A sliced plate or a toolpath: how long, how much of what, on which machine, and with which settings. */
import type { BenchFile, FileMeta } from "@benchledger/core/contract";
import { Facts, Mat, Spool, Thumb, say } from "../kit/index.js";
import css from "./job.module.css";
import { materialWords } from "./facts.js";

type Slice = NonNullable<FileMeta["slice"]>;

export function Job({ file, slice }: { file: BenchFile; slice: Slice }) {
  const filaments = slice.plates.flatMap((plate) => plate.filaments);
  const headline = [slice.totalMinutes !== null && say.duration(slice.totalMinutes), materialWords(filaments, slice.totalGrams)].filter(Boolean).join(", ");
  return (
    <div className={css.job}>
      {file.hasThumb && <Mat scale={26} className={css.mat}><Thumb file={file} /></Mat>}
      <div className={css.facts}>
        {headline && <h2>{headline}</h2>}
        {filaments.length > 0 && slice.plates.length === 1 && <Filaments filaments={filaments} />}
        {slice.plates.length > 1 && (
          <ol className={css.plates}>
            {slice.plates.map((plate) => (
              <li key={plate.index}>
                <h3>{plate.name || `Plate ${plate.index}`}</h3>
                <p>{[plate.minutes !== null && say.duration(plate.minutes), plate.grams !== null && say.amount(plate.grams, "g"), plate.objects.join(", ")].filter(Boolean).join(", ")}</p>
                <Filaments filaments={plate.filaments} />
              </li>
            ))}
          </ol>
        )}
        <Facts rows={factRows(slice)} />
      </div>
    </div>
  );
}

/** The settings hold temperatures and speeds, and sometimes repeat what is already said above them. */
function factRows(slice: Slice): [label: string, value: string | null][] {
  const rows: [string, string | null][] = [
    ["Machine", slice.printer], ["Nozzle size", slice.nozzle], ["Layer height", slice.layerHeight ? `${slice.layerHeight} mm` : null], ["Build plate", slice.plateType],
    ["Supports", slice.supports === null ? null : slice.supports ? "Yes" : "None"], ["Made with", slice.slicer]
  ];
  const said = new Set(rows.map(([label]) => label));
  return [...rows, ...Object.entries(slice.settings).map(([key, value]) => say.setting(key, value)).filter(([label]) => !said.has(label))];
}

function Filaments({ filaments }: { filaments: Slice["plates"][number]["filaments"] }) {
  return (
    <ul className={css.filaments}>
      {filaments.map((filament, at) => (
        <li key={at}>
          <Spool color={filament.color} size={30} />
          <span>{filament.type ?? "Filament"}<small>{[filament.grams !== null && say.amount(filament.grams, "g"), filament.meters !== null && say.amount(filament.meters, "m")].filter(Boolean).join(", ")}</small></span>
        </li>
      ))}
    </ul>
  );
}
