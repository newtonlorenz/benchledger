/** Puts the steps in another order: dragged by the grip, or with big buttons that also work from a keyboard. Saved once, when it is right. */
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import type { ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, IconButton } from "../../kit/index.js";
import css from "./steps-order.module.css";
import { useDragging } from "./steps-drag.js";

export function StepOrder({ project, onDone }: { project: ProjectDetail; onDone: () => void }) {
  const [ids, setIds] = useState(() => project.steps.map((step) => step.id));
  const [said, setSaid] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const pressed = useRef<{ id: string; by: -1 | 1 } | null>(null);
  const save = useAct("save_project", { said: "Steps moved" });
  // Steps that came or went meanwhile are taken along at the end.
  const steps = [...ids.flatMap((id) => project.steps.filter((step) => step.id === id)), ...project.steps.filter((step) => !ids.includes(step.id))];
  const moved = steps.some((step, at) => step.id !== project.steps[at]!.id);

  const store = (): Promise<unknown> => save.mutateAsync({ project: project.id, steps: steps.map((step, position) => ({ id: step.id, position })) });
  const kept = useRef(false);
  const finish = async (): Promise<void> => {
    kept.current = true;
    try {
      if (moved) await store();
      onDone();
    } catch {
      // useAct has said why. The new order stays on screen for another try.
      kept.current = false;
    }
  };
  // Leaving the page half way keeps the order too.
  const leave = useRef<() => void>(() => undefined);
  useEffect(() => {
    leave.current = () => {
      if (moved && !kept.current) void store().catch(() => undefined);
    };
  });
  useEffect(() => () => leave.current(), []);

  const place = (at: number, to: number): void => {
    const next = steps.map((step) => step.id);
    const [id] = next.splice(at, 1) as [string];
    next.splice(to, 0, id);
    setIds(next);
    setSaid(`${steps[at]!.title} is now step ${to + 1} of ${steps.length}`);
  };
  const move = (at: number, by: -1 | 1): void => {
    pressed.current = { id: steps[at]!.id, by };
    place(at, at + by);
  };
  const { grip, rowStyle } = useDragging(list, place);
  // Moving a row in the page drops the focus, so it is given back for the next press.
  useEffect(() => {
    if (!pressed.current) return;
    const { id, by } = pressed.current;
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>(`[data-step="${id}"] button`) ?? [])];
    (by < 0 ? buttons : buttons.reverse()).find((button) => !button.disabled)?.focus();
    pressed.current = null;
  }, [ids]);

  return (
    <>
      <ol ref={list} className={css.order}>
        {steps.map((step, at) => (
          <li key={step.id} data-step={step.id} {...rowStyle(at)}>
            <span className={css.grip} title="Drag to move" {...grip(at)}><GripVertical aria-hidden /></span>
            <b>{at + 1}</b>
            <span className={css.title}>{step.title}</span>
            <IconButton look="plain" label={`Move up: ${step.title}`} disabled={at === 0} onClick={() => move(at, -1)}><ArrowUp /></IconButton>
            <IconButton look="plain" label={`Move down: ${step.title}`} disabled={at === steps.length - 1} autoFocus={at === 0} onClick={() => move(at, 1)}><ArrowDown /></IconButton>
          </li>
        ))}
      </ol>
      <p role="status" className="visually-hidden">{said}</p>
      <div className={css.done}><Button busy={save.isPending} onClick={() => void finish()}>Done</Button></div>
    </>
  );
}
