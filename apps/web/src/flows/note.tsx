/** Writing something down. One line is enough; what else is asked depends on what kind of thing it is. */
import { useRef, useState } from "react";
import type { FactBasis, NoteType, OpInput } from "@benchledger/core/contract";
import { useAct, useOp } from "../api/hooks.js";
import { Button, Choice, Dialog, Select, TextArea, TextField, Toggle, say } from "../kit/index.js";
import { amountOf, readAmount } from "../screens/project/notes-state.js";
import { readTags } from "../screens/project/overview-state.js";
import type { FlowComponent } from "./index.js";

/** What each kind asks for, in the words of someone at the bench. */
const ASKS: Record<NoteType, { title: string; example: string; body: string }> = {
  note: { title: "What do you want to remember?", example: "Warm white, 2700 K, matches the hallway", body: "More about it" },
  decision: { title: "What did you decide?", example: "Heat-set inserts instead of captive nuts", body: "Why?" },
  fact: { title: "What is it?", example: "Collar inner diameter", body: "How it was measured" },
  lesson: { title: "What did you learn?", example: "PETG needs 0.3 mm of room for a sliding fit", body: "When does it apply?" },
  problem: { title: "What is wrong?", example: "Driver hums at low brightness", body: "What have you seen or tried?" }
};
const TYPES = (Object.keys(ASKS) as NoteType[]).map((value) => ({ value, label: say.NOTE[value] }));

const NoteFlow: FlowComponent<"note"> = ({ note, projectId, itemId, runId, type: asked, onClose }) => {
  const [type, setType] = useState<NoteType>(note?.type ?? asked ?? "note");
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const was = note ? amountOf(note) : "";
  const [amount, setAmount] = useState(was);
  const [basis, setBasis] = useState<FactBasis>(note?.basis ?? "measured");
  const [keepOld, setKeepOld] = useState(true);
  // A project or a stock item, by its code. Left alone, a note keeps everything it is linked to.
  const [picked, setAbout] = useState<string>();
  const tagged = note?.tags.join(", ") ?? "";
  const [tags, setTags] = useState(tagged);
  const [more, setMore] = useState(Boolean(note));
  const field = useRef<HTMLInputElement>(null);
  const save = useAct("add_notes", {
    said: (output) => (output.notes.some((line) => line.includes("already saved")) ? "That was already written down" : `${say.NOTE[output.saved[0]!.type]} saved: ${output.saved[0]!.title}${output.notes.length ? ". The earlier value stays on record" : ""}`),
    next: (output) => (note ? null : { label: "Show", href: `/go/${output.saved[0]!.id}` }),
    onDone: onClose
  });

  const linked = note ?? { projectId: projectId ?? null, itemId: itemId ?? null, runId: runId ?? null };
  // A lesson is worth knowing on the next project too. One about a print or a material stays with that.
  const everywhere = !note && type === "lesson" && !linked.itemId && !linked.runId;
  const about = picked ?? (everywhere ? "" : (linked.projectId ?? linked.itemId ?? ""));
  const isFact = type === "fact";
  const before = note?.type === "fact" ? was : "";
  // A new reading of the same thing. The old one explains parts that were made to it.
  const remeasured = isFact && before !== "" && amount.trim() !== before && !note?.supersededBy;
  const replacing = remeasured && keepOld;
  const links = ((): Partial<OpInput<"add_notes">["notes"][number]> => {
    if (picked !== undefined || everywhere) return { project: about.startsWith("P-") ? about : null, item: about.startsWith("I-") ? about : null, run: null, version: null };
    if (note && !replacing) return {};
    return { project: linked.projectId ?? undefined, item: linked.itemId ?? undefined, run: linked.runId ?? undefined, version: note?.versionId ?? undefined };
  })();
  const submit = (): void => {
    if (!title.trim() || save.isPending) return;
    save.mutate({
      notes: [{
        ...(note && (replacing ? { replaces: note.id } : { id: note.id })), ...links, type, title, body: body.trim() || null, tags: readTags(tags),
        ...(isFact ? { ...readAmount(amount), basis } : { value: null, unit: null, basis: null })
      }]
    });
  };

  const ask = ASKS[type];
  const bases = (["measured", "spec", "assumed", "told"] as const).filter((value) => value !== "told" || note?.basis === "told");
  return (
    <Dialog
      open keepOpen={title !== (note?.title ?? "") || body !== (note?.body ?? "") || amount !== was || tags !== tagged} onClose={onClose} onSubmit={submit} title={note ? `Edit ${say.NOTE[note.type].toLowerCase()}` : "Write it down"}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending} disabled={!title.trim()}>Save</Button></>}
    >
      <Choice
        label="What kind of note" hideLabel value={type} options={TYPES}
        onChange={(value) => {
          setType(value);
          field.current?.focus();
        }}
      />
      <TextField ref={field} label={ask.title} placeholder={ask.example} value={title} onChange={(event) => setTitle(event.target.value)} autoFocus maxLength={200} />
      {isFact && (
        <>
          <TextField label="How much?" placeholder="42.4 ± 0.1 mm" value={amount} onChange={(event) => setAmount(event.target.value)} maxLength={200} />
          {remeasured && <Toggle label={`Keep ${before} on record`} hint="It stays, marked as replaced." checked={keepOld} onChange={setKeepOld} />}
          <Choice label="How do you know?" value={basis} onChange={setBasis} options={bases.map((value) => ({ value, label: say.BASIS[value] }))} />
        </>
      )}
      {(!isFact || more) && <TextArea label={ask.body} rows={2} value={body} onChange={(event) => setBody(event.target.value)} />}
      <About value={about} name={note?.projectName} onChange={setAbout} />
      {more ? <TextField label="Tags" hint="Separate them with commas." value={tags} onChange={(event) => setTags(event.target.value)} /> : <div><Button size="small" look="quiet" onClick={() => setMore(true)}>{isFact ? "Add details" : "Add tags"}</Button></div>}
    </Dialog>
  );
};
export default NoteFlow;

/** A lesson is often about PETG or the mill, and not about the project it was learned in. */
function About({ value, name, onChange }: { value: string; name: string | null | undefined; onChange: (value: string) => void }) {
  const projects = useOp("list_projects", {}).data?.projects ?? [];
  const machines = useOp("list_machines", {}).data?.machines.map(({ item }) => item) ?? [];
  const materials = useOp("find_stock", { kind: "material", limit: 1000 }).data?.results[0]?.items ?? [];
  const groups = [["Projects", projects], ["Machines", machines], ["Materials", materials]] as const;
  const listed = value === "" || groups.some(([, rows]) => rows.some((row) => row.id === value));
  // A tool or a part, opened from its own page.
  const item = useOp("get_item", { item: value }, { enabled: !listed && value.startsWith("I-") }).data?.item;
  return (
    <Select label="About" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">The whole workshop</option>
      {!listed && <option value={value}>{(item?.id === value && item.name) || name || "What you had open"}</option>}
      {groups.map(([label, rows]) => rows.length > 0 && <optgroup key={label} label={label}>{rows.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</optgroup>)}
    </Select>
  );
}
