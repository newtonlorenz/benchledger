/** A dialog on a desk, a sheet from the bottom edge on a phone. Built on the native element. */
import { useId, useRef } from "react";
import type { FormEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { IconButton } from "./controls.js";
import { cx } from "./cx.js";
import css from "./dialog.module.css";
import { Level } from "./layout.js";
import { useModal } from "./modal.js";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** One sentence under the title. */
  intro?: ReactNode;
  children: ReactNode;
  /** Buttons, shown in a bar that stays in view. */
  actions?: ReactNode;
  /** Makes the content a form. The main button should have type="submit". */
  onSubmit?: () => void;
  size?: "normal" | "wide" | "full";
  /** The content takes all the height there is, instead of growing from the top. Goes with size="full" and a single child. */
  fill?: boolean;
  /** Keeps a stray click outside from throwing work away. */
  keepOpen?: boolean;
}

export function Dialog({ open, onClose, title, intro, children, actions, onSubmit, size = "normal", fill, keepOpen }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The browser starts on the close button. Start where the typing is.
  useModal(ref, open, (dialog) => dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus());

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // A form inside a dialog must not also submit a form around it.
    event.stopPropagation();
    onSubmit?.();
  };
  const Body = onSubmit ? "form" : "div";
  // Beside the page and not in it, or the styles of whatever opened it would reach in here.
  return createPortal(
    <dialog
      ref={ref}
      className={cx(css.dialog, css[size])}
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={(event) => {
        // closedby="any" is not everywhere yet, so a press on the backdrop is handled here.
        if (!keepOpen && event.target === ref.current) ref.current.close();
      }}
    >
      {open && (
        <Body className={cx(css.body, fill && css.fill)} {...(onSubmit ? { onSubmit: submit, noValidate: true } : {})}>
          <header className={css.head}>
            <div>
              <h1 id={titleId}>{title}</h1>
              {intro && <p>{intro}</p>}
            </div>
            <IconButton label="Close" onClick={() => ref.current?.close()}><X /></IconButton>
          </header>
          <div className={css.content}><Level value={2}>{children}</Level></div>
          <div className={css.message} data-message-place />
          {actions && <footer className={css.actions}>{actions}</footer>}
        </Body>
      )}
    </dialog>,
    document.body
  );
}
