/** One short message that says what just happened, with what comes next and a way back. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { SAVED, run } from "../api/client.js";
import { cx } from "./cx.js";
import { useOpenings, useTopDialog } from "./modal.js";
import { pageOf } from "./place.js";
import css from "./toast.module.css";
import { takenBack } from "./words.js";

/** The one thing to do next: "Start v2", "Show". */
export type Next = { label: string } & ({ href: string } | { onSelect: () => void });

export interface ToastOptions {
  tone?: "good" | "bad";
  /** Activity to reverse when Undo is pressed, or what to do when it was more than one. */
  undo?: string | (() => void);
  /** The message says that something was undone, so the way back is to do it again. */
  undone?: boolean | undefined;
  next?: Next | null | undefined;
}

interface Toast extends ToastOptions {
  id: number;
  message: string;
  /** When it appeared. */
  at: number;
}

export interface Toaster {
  show(message: string, options?: ToastOptions): void;
  /** Somebody went on at this moment: to another page, or to another change. */
  goneOn(at: number): void;
}

/** An undo that is refused names the change that builds on it, so that is where to go on. */
export function inTheWay(error: unknown): Next | null {
  const { activity } = ((error as { details?: unknown }).details ?? {}) as { activity?: unknown };
  return typeof activity === "string" ? { label: "Show it", href: `/activity?change=${activity}` } : null;
}

/** What one press sets off comes within this time: its message, the page it leads to, a second save. */
const TOGETHER = 1000;

/** Says something to a screen reader. A region that was hidden a moment ago is often not read out by itself. */
type Speaking = Document & { ariaNotify?: (text: string) => void };
const SPEAKS = "ariaNotify" in document;

const ToastContext = createContext<Toaster>({ show: () => undefined, goneOn: () => undefined });
export const useToast = (): Toaster => useContext(ToastContext);

/** A message belongs to the page it appeared on, or appeared together with. Pages that turn without a new address, such as the steps of a build, call this themselves. */
export function useTurned(page: string): void {
  const { goneOn } = useToast();
  useEffect(() => goneOn(performance.now()), [page, goneOn]);
}
function Turning(): null {
  useTurned(pageOf(useLocation()[0], useSearch()));
  return null;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  // Only the newest. The ones before it are under Lately, each with its own Undo.
  const [toast, setToast] = useState<Toast | null>(null);
  const count = useRef(0);
  const region = useRef<HTMLDivElement>(null);
  const spoken = useRef(0);
  const pressed = usePressed();
  const dialog = useTopDialog();
  const openings = useOpenings();
  const client = useQueryClient();
  const close = useCallback(() => setToast(null), []);
  const toaster = useMemo<Toaster>(() => ({
    show: (message, options) => setToast({ ...options, id: ++count.current, message, at: performance.now() }),
    goneOn: (at) => setToast((shown) => (shown && at - shown.at > TOGETHER ? null : shown))
  }), []);
  // A dialog keeps a place between its content and its buttons, so that a message moves things up and covers nothing.
  const inside = dialog?.querySelector("[data-message-place]");
  const [, lookAgain] = useReducer((times: number) => times + 1, 0);

  // What opens now is what somebody is busy with. The last message would only lie across it.
  useEffect(() => close(), [openings, close]);

  // Its Undo would take back something else than the last thing that was done.
  useEffect(() => {
    const onSaved = (event: Event): void => toaster.goneOn((event as CustomEvent<number>).detail);
    window.addEventListener(SAVED, onSaved);
    return () => window.removeEventListener(SAVED, onSaved);
  }, [toaster]);

  useLayoutEffect(() => {
    const element = region.current;
    // A dialog that closes itself and says so is gone already. The message moves to the page right after, and this runs again.
    if (!element?.isConnected) return undefined;
    const floats = element.hasAttribute("popover") && "showPopover" in element;
    // Whatever opened later would cover it, so it goes back on top whenever it has something new to say.
    if (floats && element.matches(":popover-open")) element.hidePopover();
    if (!toast) return undefined;
    if (floats) element.showPopover();
    if (spoken.current !== toast.id) (document as Speaking).ariaNotify?.([toast.message, toast.undo || toast.next ? "Actions available, press F6" : ""].filter(Boolean).join(". "));
    spoken.current = toast.id;
    if (!floats) {
      // There is a little less room now, and the field somebody is typing in stays in view.
      if (dialog?.contains(document.activeElement)) document.activeElement!.scrollIntoView({ block: "nearest" });
      // A dialog that asks its next question may be made anew, and its place for messages with it.
      const changes = new MutationObserver(() => {
        if (!element.isConnected) lookAgain();
      });
      changes.observe(dialog!, { childList: true, subtree: true });
      return () => changes.disconnect();
    }
    // People often press the same spot again: the next question, one more, one less.
    const spot = pressed.current.spot;
    const settle = (): void => {
      element.style.bottom = "";
      const box = element.getBoundingClientRect();
      const inTheWay = (other: DOMRect): boolean => other.bottom > box.top && other.top < box.bottom && other.right > box.left && other.left < box.right;
      const kept = [spot, ...[...document.querySelectorAll("[data-keep-clear]")].map((one) => one.getBoundingClientRect())];
      const above = kept.filter((one) => one !== null).filter(inTheWay).map((one) => one.top).sort((a, b) => a - b).find((top) => top - box.height > 16);
      if (above !== undefined) element.style.bottom = `${window.innerHeight - above + 8}px`;
    };
    settle();
    // A page that opens in the meantime may bring a bar of its own.
    const changes = new MutationObserver(settle);
    changes.observe(document.body, { childList: true, subtree: true });
    return () => changes.disconnect();
    // Once for each message and each place.
  }, [toast, dialog, inside, pressed]);

  useEffect(() => {
    if (!toast) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "F6") return;
      event.preventDefault();
      region.current?.querySelector("button")?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toast]);

  const reverse = async ({ undo, undone }: Toast): Promise<void> => {
    close();
    if (typeof undo === "function") return undo();
    try {
      const { result, activity } = await run("undo", { activity: undo });
      // A slip on Undo must not cost anything either, so this one can be reversed as well.
      toaster.show(takenBack(result.summary), { undone: !undone, ...(activity ? { undo: activity } : {}) });
    } catch (error) {
      toaster.show((error as Error).message, { tone: "bad", next: inTheWay(error) });
    }
    void client.invalidateQueries();
  };

  return (
    <ToastContext value={toaster}>
      <Turning />
      {children}
      {createPortal(
        <div ref={region} popover={inside ? undefined : "manual"} data-messages className={cx(css.region, inside && css.inside)} role="status" aria-label="Messages" aria-live={SPEAKS ? "off" : "polite"}>
          {toast && <Message key={toast.id} toast={toast} byKey={pressed.current.byKey} onUndo={() => void reverse(toast)} onClose={close} />}
        </div>,
        inside ?? dialog ?? document.body
      )}
    </ToastContext>
  );
}

/** Where the last press was, on whole controls, or that it was a key. Phones send keys too, while somebody taps on glass. */
function usePressed(): React.RefObject<{ spot: DOMRect | null; byKey: boolean }> {
  const last = useRef<{ spot: DOMRect | null; byKey: boolean }>({ spot: null, byKey: false });
  useEffect(() => {
    let touch = false;
    const onPress = (event: PointerEvent): void => {
      touch = event.pointerType === "touch";
      const control = (event.target as Element).closest?.("button, a, label, input, summary");
      // Its own buttons are not in its way. The next message stays where this one was.
      last.current = { spot: control && !control.closest("[data-messages]") ? control.getBoundingClientRect() : null, byKey: false };
    };
    const onKey = (): void => void (last.current = { spot: null, byKey: !touch });
    window.addEventListener("pointerdown", onPress, { capture: true, passive: true });
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onPress, { capture: true });
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, []);
  return last;
}

function Message({ toast, byKey, onUndo, onClose }: { toast: Toast; byKey: boolean; onUndo: () => void; onClose: () => void }) {
  const { message, tone, undo, undone, next } = toast;
  const [held, setHeld] = useState(false);
  const [, go] = useLocation();
  // With keys alone it takes a while to get here. So it stays until the mouse moves, or somebody goes on.
  const [patient, setPatient] = useState(byKey && Boolean(undo || next));
  useEffect(() => {
    if (!patient) return undefined;
    const onMove = (): void => setPatient(false);
    window.addEventListener("pointermove", onMove, { once: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [patient]);
  const stays = held || patient;
  useEffect(() => {
    if (stays) return undefined;
    // Long messages get longer to be read, and a choice gets longer to be made. A slip is often noticed only after the phone was put down.
    const timer = window.setTimeout(onClose, Math.max(undo ? 20_000 : next ? 10_000 : 5000, message.length * 90));
    return () => window.clearTimeout(timer);
  }, [stays, onClose, message, undo, next]);
  const follow = (): void => {
    onClose();
    if (next && "href" in next) go(next.href);
    else next?.onSelect();
  };
  return (
    <div className={cx(css.toast, tone === "bad" && css.bad)} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <p>{message}</p>
      <span>
        {next && <button type="button" onClick={follow}>{next.label}</button>}
        {undo && <button type="button" onClick={onUndo}>{undone ? "Redo" : "Undo"}</button>}
        <button type="button" onClick={onClose} aria-label="Close message"><X aria-hidden /></button>
      </span>
    </div>
  );
}
