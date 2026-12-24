/** Everything else worth knowing about one thing. All of it can stay empty. */
import { useEffect, useId, useMemo } from "react";
import { Camera, ChevronRight, Plus, X } from "lucide-react";
import { Button, IconButton, Mat, Select, TextArea, TextField, say } from "../kit/index.js";
import type { Draft, Problems, Spec } from "./stock-draft.js";
import { SuggestField } from "./stock-fields.js";
import type { InUse } from "./stock-form.js";
import { pricedPer } from "./stock-units.js";
import css from "./stock.module.css";

const CURRENCIES = ["EUR", "USD", "GBP", "SEK", "NOK", "DKK", "PLN", "CHF", "CAD", "AUD", "JPY"];

interface DetailsProps {
  draft: Draft;
  change: (part: Partial<Draft>) => void;
  problems: Problems;
  known: InUse;
  open: boolean;
  photo: File | null;
  onPhoto: (photo: File | null) => void;
}

export function MoreDetails({ draft, change, problems, known, open, photo, onPhoto }: DetailsProps) {
  const text = (name: "brand" | "model" | "supplier" | "url" | "price" | "notes") => ({ value: draft[name], onChange: (event: { target: { value: string } }) => change({ [name]: event.target.value }) });
  const machine = draft.kind === "machine";
  const currencies = CURRENCIES.includes(draft.currency) ? CURRENCIES : [draft.currency, ...CURRENCIES];
  return (
    // A problem inside must never stay hidden.
    <details className={css.more} open={open || Boolean(problems.url || problems.price || problems.volume) || undefined}>
      <summary><ChevronRight aria-hidden /> {machine ? "Photo, working area, brand and other details" : "Photo, brand, price and other details"}</summary>
      <div className={css.fields}>
        <PhotoField photo={photo} onPhoto={onPhoto} />
        {machine && <Volume draft={draft} change={change} problem={problems.volume} />}
        <SuggestField label="Brand" options={known.brands} {...text("brand")} />
        <TextField label="Model or part number" maxLength={200} {...text("model")} />
        <SuggestField label="Where to buy" options={known.suppliers} {...text("supplier")} />
        <TextField label="Link" type="url" inputMode="url" maxLength={2000} problem={problems.url} {...text("url")} />
        <TextField label="Price" inputMode="decimal" problem={problems.price} {...text("price")} after={machine ? null : `per ${pricedPer(draft.unit)[0]}`} />
        <Select label="Currency" value={draft.currency} onChange={(event) => change({ currency: event.target.value })}>{currencies.map((code) => <option key={code}>{code}</option>)}</Select>
        <TextArea label="Notes" className={css.whole} maxLength={20_000} {...text("notes")} />
        <Specs specs={draft.specs} showColor={draft.kind === "material"} onChange={(specs) => change({ specs })} />
      </div>
    </details>
  );
}

const SIDES = ["Width", "Depth", "Height"] as const;

function Volume({ draft, change, problem }: { draft: Draft; change: (part: Partial<Draft>) => void; problem: string | undefined }) {
  const id = useId();
  return (
    <div className={css.volume} role="group" aria-labelledby={id}>
      <span id={id}>Working area in mm</span>
      <div>
        {SIDES.map((side, n) => (
          <TextField key={side} label={side} hideLabel placeholder={side} inputMode="decimal" value={draft.volume[n]} onChange={(event) => change({ volume: draft.volume.with(n, event.target.value) as Draft["volume"] })} />
        ))}
      </div>
      {problem && <p>{problem}</p>}
    </div>
  );
}

const isColor = (spec: Spec): boolean => /colou?r/iu.test(spec.key) && /^#[0-9a-f]{6}$/iu.test(spec.value);
/** The unit a detail such as "nozzle_c" is written in. */
const unitIn = (key: string): string => say.setting(key, 1)[1].slice(1).trim();

function Specs({ specs, showColor, onChange }: { specs: Spec[]; showColor: boolean; onChange: (specs: Spec[]) => void }) {
  const set = (n: number, part: Partial<Spec>): void => onChange(specs.with(n, { ...specs[n]!, ...part }));
  const color = specs.findIndex(isColor);
  return (
    <div className={css.specs}>
      {(showColor || color >= 0) && (
        <label className={css.color}>
          <input type="color" value={specs[color]?.value ?? "#8c9a92"} onChange={(event) => (color >= 0 ? set(color, { value: event.target.value }) : onChange([...specs, { key: "color_hex", value: event.target.value, fresh: false }]))} />
          <span>Colour <small>{color >= 0 ? specs[color]!.value : "Not chosen"}</small></span>
        </label>
      )}
      {specs.map((spec, n) => n !== color && (spec.fresh ? (
        <div key={n} className={css.spec}>
          <TextField label="Detail" hideLabel placeholder="Thread pitch" maxLength={80} value={spec.key} onChange={(event) => set(n, { key: event.target.value })} autoFocus />
          <TextField label={`Value of ${spec.key || "the detail"}`} hideLabel placeholder="0.5 mm" maxLength={500} value={spec.value} onChange={(event) => set(n, { value: event.target.value })} />
          <IconButton label={`Remove ${spec.key || "the detail"}`} onClick={() => onChange(specs.toSpliced(n, 1))}><X /></IconButton>
        </div>
      ) : (
        <TextField key={spec.key} label={say.setting(spec.key, "")[0]} maxLength={500} value={spec.value} onChange={(event) => set(n, { value: event.target.value })} after={unitIn(spec.key) || null} />
      )))}
      <Button look="quiet" size="small" icon={<Plus aria-hidden />} onClick={() => onChange([...specs, { key: "", value: "", fresh: true }])}>Add a detail</Button>
    </div>
  );
}

function PhotoField({ photo, onPhoto }: { photo: File | null; onPhoto: (photo: File | null) => void }) {
  const address = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (address) URL.revokeObjectURL(address); }, [address]);
  return (
    <div className={css.photo}>
      {address && <Mat scale={9}><img src={address} alt="The photo you chose" /></Mat>}
      <label className={css.pick}>
        <Camera aria-hidden />
        <span>{photo ? "Choose another photo" : "Add a photo"}</span>
        <input type="file" accept="image/*" className="visually-hidden" onChange={(event) => onPhoto(event.target.files?.[0] ?? photo)} />
      </label>
      {photo && <Button look="quiet" size="small" onClick={() => onPhoto(null)}>Leave it out</Button>}
    </div>
  );
}
