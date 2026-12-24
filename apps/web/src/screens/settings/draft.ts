/** Text that saves itself. */
import { useEffect, useRef, useState } from "react";

export interface Draft {
  value: string;
  change: (value: string) => void;
  /** Saves now, for leaving the field or pressing Enter. */
  settle: () => void;
}

/**
 * Saves when typing stops, when the field is left and when the page closes.
 * The field keeps what was typed until it is left and saved. So a space at the end is
 * not eaten halfway through a sentence, a failed save loses nothing, and another device
 * that changes the same setting does not take the words away.
 */
export function useDraft(saved: string, commit: (value: string) => Promise<boolean>, pauseMs = 1500): Draft {
  const [draft, setDraft] = useState<string | null>(null);
  /** The last text handed over, so that pausing and then leaving does not save it twice. */
  const handed = useRef<{ text: string; done: Promise<boolean> } | null>(null);

  const save = async (leaving: boolean): Promise<void> => {
    if (draft === null) return;
    const text = draft.trim();
    if (handed.current?.text !== text) handed.current = { text, done: text === saved.trim() ? Promise.resolve(true) : commit(text) };
    const done = await handed.current.done;
    if (!done || leaving) handed.current = null;
    if (done && leaving) setDraft((now) => (now === draft ? null : now));
  };
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => {
    if (draft === null) return;
    const timer = window.setTimeout(() => void latest.current(false), pauseMs);
    return () => window.clearTimeout(timer);
  }, [draft, pauseMs]);
  useEffect(() => () => void latest.current(true), []);
  return { value: draft ?? saved, change: setDraft, settle: () => void save(true) };
}
