/** One thing with all its details: new, or already in stock. */
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Item } from "@benchledger/core/contract";
import { useAct, useOp } from "../api/hooks.js";
import { uploadPhoto } from "../api/upload.js";
import { categoriesOf, placesOf } from "../screens/stock/find.js";
import { told, useShowAdded, useStock } from "../screens/stock/use-stock.js";
import { Button, say, useToast } from "../kit/index.js";
import { changesTo, draftOf, emptyDraft, filledDetails, problemsIn, readRough, roughText } from "./stock-draft.js";
import type { Draft } from "./stock-draft.js";
import { Basics } from "./stock-basics.js";
import { MoreDetails } from "./stock-details.js";
import type { Way as Filling } from "./stock-list.js";
import { byName, nameKey } from "./stock-names.js";
import { plan, sayAdded } from "./stock-plan.js";
import type { Fix, StockInput } from "./stock-plan.js";
import type { Line } from "./stock-parse.js";
import { LAST_PLACE, remember } from "./stock-remember.js";
import css from "./stock.module.css";

/** What the fields can suggest, because it is in use already. */
export interface InUse {
  places: string[];
  categories: string[];
  brands: string[];
  suppliers: string[];
}

function inUse(items: readonly Item[]): InUse {
  const all = (of: (item: Item) => string | null): string[] => [...new Map(items.flatMap((item) => { const value = of(item); return value ? [[nameKey(value), value] as const] : []; })).values()].sort(byName);
  return { places: placesOf(items).map((place) => place.name), categories: categoriesOf(items).map((one) => one.name), brands: all((item) => item.brand), suppliers: all((item) => item.supplier) };
}

interface FormProps {
  item: Item | undefined;
  name: string | undefined;
  kind: "machine" | undefined;
  onSaved: () => void;
  onClose: () => void;
}

export function useStockForm({ item, name, kind, onSaved, onClose }: FormProps): Filling & { /** Fills the empty form from a line of the list. False when something is in it already. */ start: (line: Line) => boolean } {
  const [start] = useState<Draft>(() => (item ? draftOf(item) : emptyDraft({ name: name ?? "", ...(kind ? { kind } : {}) })));
  const [typed, setDraft] = useState(start);
  const [fix, setFix] = useState<Fix>({});
  const [photo, setPhoto] = useState<File | null>(null);
  const [tried, setTried] = useState(false);
  const { items } = useStock();
  const overview = useOp("workshop_overview", {});
  const client = useQueryClient();
  const toast = useToast();
  const showAdded = useShowAdded();
  const known = useMemo(() => inUse(items), [items]);
  const currency = typed.currency || (overview.data?.workshop.currency ?? "EUR");
  const read = typed.kind === "machine" ? null : readRough(typed.amount, typed.unit);
  const line: Line = { key: "form", name: typed.name, amount: read?.value ?? null, unit: typed.unit, about: read?.about ?? false, level: null, place: typed.place.trim() || null, kind: typed.kind, maybe: null };
  const planned = item || kind ? null : plan([line], new Map([["form", fix]]), items, null)[0]!;
  const target = planned?.target ?? null;
  const draft: Draft = { ...typed, currency };
  const problems = problemsIn(draft, item);

  const finish = (id: string): void => {
    if (photo) void uploadPhoto(photo, { item: id }).catch((error: Error) => toast.show(error.message, { tone: "bad" })).finally(() => client.invalidateQueries());
    onClose();
  };
  const save = useAct("save_stock", {
    said: ({ saved: [saved], notes }, { items: [sent] }) => {
      const { name, lowAt, unit } = saved!;
      if (!item) return told(sayAdded(saved!, sent!), notes);
      return told(sent!.lowAt == null ? `${name} saved` : `${name}: you are warned when there are fewer than ${say.amount(lowAt!, unit)}`, notes);
    },
    next: ({ saved }) => (item ? null : { label: "Show", href: `/stock/${saved[0]!.id}` }),
    onDone: ({ saved }) => {
      const place = draft.place.trim();
      if (place && place !== item?.location) remember(LAST_PLACE, place);
      onSaved();
      if (!item) showAdded(saved);
      finish(saved[0]!.id);
    }
  });

  const submit = (): void => {
    setTried(true);
    if (Object.keys(problems).length || planned?.problem || save.isPending) return;
    const line = item ? changesTo(item, draft) : asNew();
    if (line) save.mutate({ items: [line] });
    // Nothing was changed, except perhaps the photo.
    else finish(item!.id);
  };
  const asNew = (): StockInput => {
    const details = filledDetails(draft);
    if (target) return { item: target.id, ...details, ...planned!.input };
    return { ...details, separate: true, name: draft.name.trim(), kind: draft.kind, ...(line.amount === null ? (draft.unit === "pcs" ? {} : { unit: draft.unit }) : { unit: draft.unit, [line.about ? "estimate" : "count"]: line.amount }) };
  };
  const change = (part: Partial<Draft>): void => setDraft((now) => ({ ...now, ...part }));

  return {
    content: (
      <div className={css.form}>
        <Basics draft={draft} change={change} setDraft={setDraft} problems={tried ? problems : {}} known={known} isNew={!item} onlyMachine={Boolean(kind)} planned={planned} onFix={(next) => setFix((now) => ({ ...now, ...next }))} />
        <MoreDetails draft={draft} change={change} problems={tried ? problems : {}} known={known} open={Boolean(item)} photo={photo} onPhoto={setPhoto} />
      </div>
    ),
    actions: <Button type="submit" look="main" busy={save.isPending}>{target ? "Add to it" : item ? "Save" : typed.kind === "machine" ? "Add machine" : "Add to stock"}</Button>,
    onSubmit: submit,
    keepOpen: typed !== start || photo !== null,
    start: (first) => {
      if (typed.name.trim()) return false;
      setDraft({ ...typed, name: first.name, amount: first.amount === null ? "" : roughText(first.amount, first.about), unit: first.unit, kind: first.kind, place: first.place ?? typed.place });
      return true;
    }
  };
}
