/** One thing on the order form: what, how many, what it cost, and what it is for. */
import { useId } from "react";
import type { KeyboardEvent } from "react";
import { X } from "lucide-react";
import { Button, IconButton, Select, TextField } from "../kit/index.js";
import { readLine } from "./order-draft.js";
import type { DraftLine } from "./order-draft.js";
import { isMeasured, matches, mayBe, nameKey, sayPart, unitsAgree } from "./order-match.js";
import type { Link, Purpose } from "./order-match.js";
import { COMMON_UNITS } from "./stock-units.js";
import css from "./order.module.css";

export type LineProblems = Partial<Record<"name" | "quantity" | "price", string>>;
interface LineProps {
  line: DraftLine;
  place: number;
  all: readonly Purpose[];
  /** The parts other lines are for. */
  taken: ReadonlySet<string>;
  symbol: string;
  problem: LineProblems | undefined;
  onChange: (line: DraftLine) => void;
  onRemove: () => void;
  /** Enter goes on to the next line instead of saving a half-written order. */
  onNext: () => void;
  onPasteText: (text: string) => void;
}

export function LineFields({ line, place, all, taken, symbol, problem, onChange, onRemove, onNext, onPasteText }: LineProps) {
  const units = useId();
  const reading = readLine(line, all);
  const set = (field: "name" | "quantity" | "unit" | "price") => (event: { target: { value: string } }) => onChange({ ...line, [field]: event.target.value });
  const called = line.name.trim() || `thing ${place}`;
  const next = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    onNext();
  };
  const { purpose, unit } = reading;
  // A phone has no room for the headings, and shops often show the price of one.
  const several = reading.quantity !== null && reading.quantity > 1 && !isMeasured(unit);
  const counts = purpose?.stockUnit ?? (purpose && isMeasured(purpose.unit) ? purpose.unit : null);
  const clash = counts && !unitsAgree(counts, unit) ? counts : null;
  const asked = line.name.trim() ? mayBe(line.name, purpose, line.purpose, all, taken) : [];
  const pick = (picked: Link): void => onChange({ ...line, purpose: picked });
  return (
    <li className={css.line}>
      <TextField
        label={`Thing ${place}`} hideLabel className={css.name} placeholder="Name" value={line.name} onChange={set("name")} onKeyDown={next} maxLength={200} data-line={line.key} problem={problem?.name}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text/plain");
          if (!/\S\s*\n\s*\S/u.test(text)) return;
          event.preventDefault();
          onPasteText(text);
        }}
      />
      <TextField label={`How many of ${called}`} hideLabel className={css.quantity} inputMode="decimal" placeholder={reading.quantity === null ? "" : String(reading.quantity)} value={line.quantity} onChange={set("quantity")} onKeyDown={next} problem={problem?.quantity} />
      <TextField label={`Unit of ${called}`} hideLabel className={css.unit} placeholder={unit} value={line.unit} onChange={set("unit")} onKeyDown={next} list={units} maxLength={24} autoCapitalize="none" />
      <TextField label={`Price of ${called}`} hideLabel className={css.price} inputMode="decimal" placeholder={several ? `For all ${reading.quantity}` : "Price"} after={symbol} value={line.price} onChange={set("price")} onKeyDown={next} problem={problem?.price} />
      <IconButton label={`Remove ${called}`} className={css.remove} onClick={onRemove}><X /></IconButton>
      {line.name.trim() && (
        <div className={css.purpose}>
          <PurposeSelect line={line} purpose={purpose} all={all} called={called} onPick={pick} />
          {clash && <small>{purpose!.stockUnit ? "In stock it is counted" : "There it is needed"} in {clash}, so give the amount in {clash}.</small>}
        </div>
      )}
      {asked.length > 0 && <IsItThis called={called} asked={asked} onYes={({ needId, itemId, projectId }) => pick({ needId, itemId, projectId })} onNo={() => pick(purpose ? { needId: null, itemId: purpose.itemId, projectId: purpose.projectId, extra: true } : STOCK)} />}
      <datalist id={units}>{COMMON_UNITS.map((name) => <option key={name} value={name} />)}</datalist>
    </li>
  );
}

/** What is waited for stays on the shopping list until somebody says that this is it. */
function IsItThis({ called, asked, onYes, onNo }: { called: string; asked: readonly Purpose[]; onYes: (part: Purpose) => void; onNo: () => void }) {
  const [part, ...others] = asked as [Purpose, ...Purpose[]];
  if (others.length === 0) {
    return (
      <div className={css.asked} role="group" aria-label={`Is ${called} the ${part.name}?`}>
        <p>Is this the <b>{sayPart(part)}</b>{part.projectName ? `, which ${part.projectName} is waiting for?` : " on your shopping list?"}</p>
        <div><Button size="small" onClick={() => onYes(part)}>Yes</Button><Button size="small" onClick={onNo}>No, something else</Button></div>
      </div>
    );
  }
  const names = asked.map(sayPart);
  return (
    <div className={css.asked}>
      <Select
        label={`${part.projectName} is waiting for ${asked.length} things. Is this one of them?`} value=""
        onChange={({ target: { value } }) => (value === NO ? onNo() : onYes(asked[names.indexOf(value)]!))}
      >
        <option value="" disabled>Choose</option>
        {[...new Set(names)].map((name) => <option key={name}>{name}</option>)}
        <option>{NO}</option>
      </Select>
    </div>
  );
}
const NO = "No, something else";

const STOCK = { needId: null, itemId: null, projectId: null };

/** "Bedside lamp", "Stock, Drawer 3", and what it is called there when that is not what the shop calls it. */
function sayPurpose(purpose: Purpose, name: string): string {
  const own = purpose.name.length > 44 ? `${purpose.name.slice(0, 40).trimEnd()}...` : purpose.name;
  return [`${purpose.projectName ?? "Stock"}${!own || nameKey(own) === nameKey(name) ? "" : `: ${own}`}`, purpose.projectName ? null : purpose.location].filter(Boolean).join(", ");
}

/** Worked out from the name, and changed here when it is something else. */
function PurposeSelect({ line, purpose, all, called, onPick }: { line: DraftLine; purpose: Purpose | null; all: readonly Purpose[]; called: string; onPick: (purpose: Link) => void }) {
  const near = matches(line.name, all).map((match) => match.purpose);
  // Two that read the same are the same to the person choosing, and the better match comes first.
  const choices = new Map<string, Link>();
  for (const option of [...(purpose ? [purpose] : []), ...near, ...all.filter(({ name }) => !name)]) {
    const said = sayPurpose(option, line.name);
    if (!choices.has(said)) choices.set(said, { needId: option.needId, itemId: option.itemId, projectId: option.projectId });
  }
  const [stock, projects] = [true, false].map((own) => [...choices].filter(([, option]) => (option.projectId === null) === own).map(([said]) => said)) as [string[], string[]];
  const isNew = stock.length ? "Stock, as something new" : "Stock";
  return (
    <>
      <span aria-hidden>For</span>
      <Select label={`What ${called} is for`} hideLabel value={purpose ? sayPurpose(purpose, line.name) : isNew} onChange={(event) => onPick(choices.get(event.target.value) ?? STOCK)}>
        {[...stock, isNew, ...projects].map((said) => <option key={said}>{said}</option>)}
      </Select>
    </>
  );
}
