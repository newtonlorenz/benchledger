/**
 * The open line or step lives in the address, so it can be shared, and Back closes it.
 * Opened from its list it is a dialog. Somebody who comes by a link is shown the row itself, with its answers.
 */
import { useCallback } from "react";
import { useLocation } from "wouter";

export function useOpenInAddress(base: string): { open: (id: string) => void; close: () => void; openedHere: boolean } {
  const [, go] = useLocation();
  const query = window.location.search;
  const open = useCallback((id: string) => go(`${base}/${id}${window.location.search}`, { state: { openedHere: true } }), [base, go]);
  const openedHere = Boolean((window.history.state as { openedHere?: boolean } | null)?.openedHere);
  const close = useCallback(() => {
    // Going back leaves no dead step in the history. Someone who came by a link has nothing to go back to.
    if ((window.history.state as { openedHere?: boolean } | null)?.openedHere) window.history.back();
    else go(`${base}${query}`, { replace: true });
  }, [base, go, query]);
  return { open, close, openedHere };
}
