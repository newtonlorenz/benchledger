/** Saves settings as they are changed, says so quietly in the corner of the panel, and offers the way back. */
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import type { OpInput, WorkshopSettings } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button } from "../../kit/index.js";
import css from "./saving.module.css";

type Patch = OpInput<"save_settings">;
type State = { phase: "saving" } | { phase: "saved"; before: Patch } | { phase: "failed"; patch: Patch } | null;

export interface Saving {
  state: State;
  /** Resolves to false when it was not saved. Whatever was typed is still in the field then. */
  save: (patch: Patch) => Promise<boolean>;
}

export function useSaving(settings: WorkshopSettings | undefined): Saving {
  const [state, setState] = useState<State>(null);
  const client = useQueryClient();
  const act = useAct("save_settings");
  const save = async (patch: Patch): Promise<boolean> => {
    const before = settings && (Object.fromEntries(Object.keys(patch).map((key) => [key, settings[key as keyof WorkshopSettings]])) as Patch);
    setState({ phase: "saving" });
    try {
      const saved = await act.mutateAsync(patch);
      client.setQueryData(["get_settings", {}], saved);
      setState(before ? { phase: "saved", before } : null);
      return true;
    } catch {
      setState({ phase: "failed", patch });
      return false;
    }
  };
  return { state, save };
}

const SHOWN_MS = 10_000;

export function SavedMark({ saving: { state, save } }: { saving: Saving }) {
  const [gone, setGone] = useState<State>(null);
  useEffect(() => {
    if (state?.phase !== "saved") return;
    const timer = window.setTimeout(() => setGone(state), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [state]);
  const shown = state === gone ? null : state;
  return (
    <span className={css.mark}>
      <span role="status">
        {shown?.phase === "saving" && "Saving"}
        {shown?.phase === "saved" && <><Check aria-hidden />Saved</>}
        {shown?.phase === "failed" && <b>Not saved</b>}
      </span>
      {shown?.phase === "saved" && <Button look="quiet" size="small" onClick={() => void save(shown.before).then((done) => done && setGone(null))}>Undo</Button>}
      {shown?.phase === "failed" && <Button size="small" onClick={() => void save(shown.patch)}>Try again</Button>}
    </span>
  );
}
