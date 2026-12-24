/** Starting the next version, or correcting what was written about one. */
import { useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Need, ProjectDetail, Version } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, Choice, Dialog, TextArea, TextField, VerdictMark, say } from "../../kit/index.js";
import { checksOf, failedChecks, named, nextLabel } from "./next-step.js";
import { VERDICTS, useJudge } from "./overview-verdict.js";
import type { Judged } from "./overview-verdict.js";
import { forNext } from "./overview-state.js";
import { itemFor } from "./parts-sense.js";

const ANSWERS = VERDICTS.map((value) => ({ value, label: <VerdictMark verdict={value} /> }));

/** The next one. How this one did is asked in the same place, and what is known about it is filled in. */
export function NextVersion({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const from = project.allVersions.find((version) => version.isCurrent);
  // Said once already, so nobody has to type it again.
  const [known] = useState(() => (from ? forNext(project, from) : { changes: "", why: "" }));
  const [verdict, setVerdict] = useState<Judged | null>(from && failedChecks(project, from).length ? "needs_work" : null);
  const [changes, setChanges] = useState(known.changes);
  const [why, setWhy] = useState(known.why);
  const [, go] = useLocation();
  const { judge, busy } = useJudge(project, true);
  const also = useRef<string | null>(null);
  // Nobody can measure the old one any more once it is taken apart.
  const [unmeasured] = useState(() => (from ? failedChecks(project, from).filter((check) => check.expected && !check.measured) : []));
  const [measured, setMeasured] = useState<Record<string, string>>({});
  const measure = useAct("save_project");
  const move = useAct("save_stock", { said: ({ saved: [item] }) => `${item!.name} is moved to ${next}` });
  const start = useAct("save_version", {
    said: ({ version, notes, stillIn }) => [`Started ${version.label}.`, also.current && `The ${from!.label} ${also.current}`, ...stillInside(stillIn, version.label), ...notes.filter(forPeople)].filter(Boolean).join(" "),
    next: ({ version, stillIn: [one, ...more] }) => {
      if (!one) return null;
      if (more.length) return { label: "Show the parts", href: `/projects/${project.slug}/parts` };
      return { label: `Move it to ${version.label}`, onSelect: () => move.mutate({ items: [{ item: itemFor(one)!.id, add: one.short, unit: one.unit, reason: `Taken out of ${one.wentInto}`, project: project.id }] }) };
    },
    onDone: () => {
      onClose();
      go(`/projects/${project.slug}`);
    }
  });
  const next = nextLabel(project.allVersions);
  const open = from?.verdict === "untested";
  const submit = async (): Promise<void> => {
    const checks = unmeasured.flatMap(({ id }) => (measured[id]?.trim() ? [{ id, measured: measured[id].trim() }] : []));
    if (checks.length) await measure.mutateAsync({ project: project.id, checks });
    if (open && verdict) also.current = await judge(from, verdict);
    await start.mutateAsync({ project: project.id, changes: changes.trim() || null, why: why.trim() || null });
  };
  return (
    <Dialog
      open keepOpen onClose={onClose} onSubmit={() => void submit().catch(() => undefined)} title={`Start ${next}`}
      {...(from ? { intro: `${from.label} stays as it is, with its parts list.${checksOf(project, from).length ? " The checks begin again." : ""}` } : {})}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={busy || measure.isPending || start.isPending}>Start {next}</Button></>}
    >
      {open && <Choice label={`Does ${from.label} do its job?`} value={verdict} onChange={setVerdict} options={ANSWERS} />}
      {unmeasured.map((check) => <TextField key={check.id} label={`What did you measure? ${check.name}`} hint={`Should be: ${check.expected}. Leave it empty if you did not measure.`} value={measured[check.id] ?? ""} onChange={(event) => setMeasured((all) => ({ ...all, [check.id]: event.target.value }))} />)}
      <TextArea label={`What changes in ${next}?`} placeholder="Thicker walls, 0.2 mm more room for the collar" rows={2} value={changes} onChange={(event) => setChanges(event.target.value)} autoFocus {...(known.changes && changes === known.changes ? { hint: `You said this about ${from!.label}.` } : {})} />
      <TextArea label="Why?" rows={2} value={why} onChange={(event) => setWhy(event.target.value)} {...(known.why && why === known.why ? { hint: `This is what ${from!.label} taught you.` } : {})} />
    </Dialog>
  );
}

/** "12 V diaphragm pump is still in v3, so v4 needs another one." */
const stillInside = (parts: readonly Need[], label: string): string[] =>
  (parts[0] ? [`${named(parts.map((need) => need.name))} ${parts.length === 1 ? "is" : "are"} still in ${parts[0].wentInto}, so ${label} needs ${parts.length === 1 ? "another one" : "new ones"}.`] : []);

/** What has to be done again belongs in the message. Codes, advice for the next call and what the page shows anyway do not. */
const forPeople = (note: string): boolean => !/`|\([A-Z]-\d+\)|design stage/u.test(note);

const EVERY = (Object.entries(say.VERDICT) as [Version["verdict"], string][]).map(([value, label]) => ({ value, label }));

export function EditVersion({ project, version, onClose }: { project: ProjectDetail; version: Version; onClose: () => void }) {
  const [draft, setDraft] = useState({ label: version.label, changes: version.changes ?? "", why: version.why ?? "", learned: version.learned ?? "" });
  const [verdict, setVerdict] = useState(version.verdict);
  const save = useAct("save_version", { said: ({ version: saved }) => `${saved.label} saved`, onDone: onClose });
  const field = (key: keyof typeof draft) => ({ value: draft[key], onChange: (event: { target: { value: string } }) => setDraft((last) => ({ ...last, [key]: event.target.value })) });
  const submit = (): void => save.mutate({ project: project.id, version: version.id, verdict, changes: draft.changes.trim() || null, why: draft.why.trim() || null, learned: draft.learned.trim() || null, ...(draft.label.trim() ? { label: draft.label } : {}) });
  return (
    <Dialog
      open keepOpen onClose={onClose} onSubmit={submit} title={`Edit ${version.label}`}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending}>Save</Button></>}
    >
      <TextArea label="What changed?" rows={2} {...field("changes")} autoFocus />
      <TextArea label="Why?" rows={2} {...field("why")} />
      <Choice label="Does it do its job?" value={verdict} onChange={setVerdict} options={EVERY} />
      <TextArea label="What did you learn?" rows={2} {...field("learned")} />
      <TextField label="Name" maxLength={40} {...field("label")} />
    </Dialog>
  );
}
