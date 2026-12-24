/** Checks: what must be true before a version counts as working. Measured and judged in place, with one hand. */
import { useRef, useState } from "react";
import { Check as Tick, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import type { Check, CheckResult, Version } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, Dialog, IconButton, Menu, Panel, TextArea, TextField, cx, say } from "../../kit/index.js";
import marks from "../bench/marked.module.css";
import { Fold } from "./fold.js";
import { useShown } from "./notes-menu.js";
import css from "./overview-checks.module.css";

interface ChecksProps {
  checks: readonly Check[];
  version: Version;
  /** The one the address points at. */
  named: string | null;
  /** Checks that an open question on this page asks about. One answer there settles both. */
  asked?: readonly string[];
  className?: string | undefined;
}

export function Checks({ checks, version, named, asked = [], className }: ChecksProps) {
  const [editing, setEditing] = useState<Check | "new" | null>(null);
  const passed = checks.filter((check) => check.result === "pass");
  const waiting = checks.filter((check) => check.result === "pending" && asked.includes(check.id));
  // Nobody can check an old version any more, so what was never answered there is left out.
  const open = checks.filter((check) => check.result !== "pass" && !waiting.includes(check) && (version.isCurrent || check.result === "fail" || check.id === named));
  const failed = open.filter((check) => check.result === "fail").length;
  const line = [failed && `${failed} failed`, open.length - failed && `${open.length - failed} to do`, waiting.length && `${waiting.length} asked above`].filter(Boolean).join(", ");
  const rows = (list: readonly Check[]) => <ul>{list.map((check) => <CheckRow key={check.id} check={check} live={version.isCurrent} marked={check.id === named} onEdit={() => setEditing(check)} />)}</ul>;
  return (
    <Panel
      flush className={className} title={<span className={css.title}>Checks{line && <small>{line}</small>}</span>}
      action={version.isCurrent && <IconButton label="Add a check" onClick={() => setEditing("new")}><Plus /></IconButton>}
    >
      {open.length > 0 && rows(open)}
      {passed.length > 0 && <Fold title={passed.length === checks.length && passed.length > 1 ? `All ${passed.length} passed` : `${passed.length} passed`} open={passed.some((check) => check.id === named)}>{rows(passed)}</Fold>}
      {editing && <CheckForm projectId={version.projectId} versionId={version.id} check={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </Panel>
  );
}

/** Without a target there is nothing to measure, only something to look at. */
const asksFor = (check: Check): string => (check.expected ? "Measured" : "What did you see?");

const SAID: Record<CheckResult, string> = { pass: "passed", fail: "failed", pending: "to be checked again" };
/** "Lid closes flush: failed, 0.8 mm gap". Its name with "is saved" behind it would read as if it did. */
const sayCheck = ({ name, result, measured }: Check, isMeasure = false): string =>
  `${name}: ${result === "pending" && isMeasure ? (measured ? `measured ${measured}` : "no measurement now") : [SAID[result], measured].filter(Boolean).join(", ")}`;

function CheckRow({ check, live, marked, onEdit }: { check: Check; live: boolean; marked: boolean; onEdit: () => void }) {
  const row = useShown<HTMLLIElement>(marked);
  // Null until something is typed, so a value measured on another device still shows up.
  const [typed, setTyped] = useState<string | null>(null);
  const pressing = useRef(false);
  const save = useAct("save_project", {
    said: ({ checks: [saved] }, { checks }) => sayCheck(saved!, checks![0]!.measured !== undefined),
    onDone: () => setTyped(null)
  });
  const remove = useAct("remove", { said: (output) => output.summary });
  const value = typed ?? check.measured ?? "";
  const changed = typed !== null && typed.trim() !== (check.measured ?? "");
  const keep = (result?: CheckResult): void => save.mutate({ project: check.projectId, checks: [{ id: check.id, ...(result ? { result } : {}), ...(changed ? { measured: typed.trim() || null } : {}) }] });

  return (
    <li
      ref={row} className={cx(css.row, marked && marks.marked)} aria-current={marked || undefined}
      onBlur={(event) => {
        // Leaving the row keeps the number. Moving on to Pass or Fail saves both together instead.
        const judging = pressing.current;
        pressing.current = false;
        if (judging || event.currentTarget.contains(event.relatedTarget)) return;
        if (changed && !save.isPending) keep();
      }}
    >
      <div className={css.text}>
        <h3>{check.name}</h3>
        {check.expected && <p>Should be: {check.expected}</p>}
        {check.note && <p>{check.note}</p>}
      </div>
      {check.result === "pending" && live ? (
        <form
          className={css.answer}
          onSubmit={(event) => {
            event.preventDefault();
            if (changed && !save.isPending) keep();
          }}
        >
          <TextField label={`${asksFor(check)}: ${check.name}`} hideLabel placeholder={asksFor(check)} value={value} onChange={(event) => setTyped(event.target.value)} className={css.measured} />
          <span className={css.verdict} onPointerDown={() => (pressing.current = true)} onPointerUp={() => (pressing.current = false)} onPointerCancel={() => (pressing.current = false)}>
            <Button busy={save.isPending} icon={<Tick aria-hidden className={css.pass} />} aria-label={`Pass: ${check.name}`} onClick={() => keep("pass")}>Pass</Button>
            <Button busy={save.isPending} icon={<X aria-hidden className={css.fail} />} aria-label={`Fail: ${check.name}`} onClick={() => keep("fail")}>Fail</Button>
          </span>
        </form>
      ) : (
        <p className={css.result}>
          {check.measured && <b>{check.measured}</b>}
          <span className={cx(css.mark, check.result === "pass" && css.pass, check.result === "fail" && css.fail)}>
            {check.result === "pass" ? <Tick aria-hidden /> : check.result === "fail" ? <X aria-hidden /> : null}
            {say.CHECK[check.result]}
          </span>
        </p>
      )}
      <Menu
        label={`More for ${check.name}`}
        items={[
          check.result !== "pending" && { label: "Check it again", icon: <RotateCcw />, onSelect: () => save.mutate({ project: check.projectId, checks: [{ id: check.id, result: "pending" }] }) },
          { label: "Edit", icon: <Pencil />, onSelect: onEdit },
          { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: check.id }) }
        ]}
      />
    </li>
  );
}

export function CheckForm({ projectId, versionId, check, onClose }: { projectId: string; versionId: string; check?: Check | undefined; onClose: () => void }) {
  const [name, setName] = useState(check?.name ?? "");
  const [expected, setExpected] = useState(check?.expected ?? "");
  const [measured, setMeasured] = useState(check?.measured ?? "");
  const [note, setNote] = useState(check?.note ?? "");
  const save = useAct("save_project", { said: ({ checks: [saved] }) => (!check ? `"${saved!.name}" is on the list of checks` : check.result === "pending" ? `"${saved!.name}" is saved` : sayCheck(saved!)), onDone: onClose });
  const submit = (): void => {
    if (!name.trim()) return;
    const judged = check && check.result !== "pending" ? { measured: measured.trim() || null, note: note.trim() || null } : {};
    save.mutate({ project: projectId, checks: [{ ...(check ? { id: check.id } : { version: versionId }), name, expected: expected.trim() || null, ...judged }] });
  };
  return (
    <Dialog
      open onClose={onClose} keepOpen title={check ? "Edit check" : "Add a check"} onSubmit={submit} {...(check ? {} : { intro: "Every new version starts with the same checks, so nothing is forgotten." })}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending} disabled={!name.trim()}>{check ? "Save" : "Add check"}</Button></>}
    >
      <TextField label="What must be true?" placeholder="The lid closes flush" value={name} onChange={(event) => setName(event.target.value)} autoFocus maxLength={200} />
      <TextField label="Target" placeholder="42.4 ± 0.2 mm" value={expected} onChange={(event) => setExpected(event.target.value)} hint="Leave it empty when looking at it is enough." />
      {check && check.result !== "pending" && (
        <>
          <TextField label={asksFor(check)} value={measured} onChange={(event) => setMeasured(event.target.value)} />
          <TextArea label="Remarks" rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
        </>
      )}
    </Dialog>
  );
}
