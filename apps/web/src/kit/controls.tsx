/** Buttons and fields. */
import { useId } from "react";
import type { ButtonHTMLAttributes, ComponentProps, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { Link } from "wouter";
import { cx } from "./cx.js";
import css from "./controls.module.css";

type Look = "main" | "plain" | "quiet" | "danger";
type Size = "small" | "normal" | "large";

interface ButtonLook {
  /** main: the one thing to do here. plain: other actions. quiet: inside rows. */
  look?: Look;
  size?: Size;
  icon?: ReactNode;
  /** Shows progress and ignores further presses. */
  busy?: boolean;
  wide?: boolean;
}

const lookOf = ({ look = "plain", size = "normal", wide }: ButtonLook, extra?: string): string => cx(css.button, css[look], css[size], wide && css.wide, extra);

export function Button({ look, size, icon, busy, wide, className, children, type = "button", disabled, onClick, ...rest }: ButtonLook & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: React.Ref<HTMLButtonElement> }) {
  return (
    <button {...rest} type={type} disabled={disabled} aria-busy={busy || undefined} className={lookOf({ look, size, wide } as ButtonLook, className)} onClick={busy ? (event) => event.preventDefault() : onClick}>
      {icon}
      {children && <span>{children}</span>}
    </button>
  );
}

export function ButtonLink({ look, size, icon, wide, className, children, href, ...rest }: Omit<ButtonLook, "busy"> & { href: string; children: ReactNode; className?: string } & Omit<ComponentProps<"a">, "href" | "size">) {
  const inner = (
    <>
      {icon}
      <span>{children}</span>
    </>
  );
  const name = lookOf({ look, size, wide } as ButtonLook, className);
  // Links that leave the app, or download, are ordinary links.
  return /^(https?:|\/api\/|\/connect\/|vscode:|cursor:|mailto:)/u.test(href) ? <a {...rest} href={href} className={name}>{inner}</a> : <Link {...rest} href={href} className={name}>{inner}</Link>;
}

/** A button that shows only an icon. `label` is read aloud and shown on hover. */
export function IconButton({ label, className, look = "quiet", size, children, ...rest }: { label: string } & Pick<ButtonLook, "look" | "size"> & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: React.Ref<HTMLButtonElement> }) {
  return (
    <button type="button" {...rest} aria-label={label} title={label} className={cx(css.button, css[look], css.icon, size === "small" && css.iconSmall, className)}>
      {children}
    </button>
  );
}

interface FieldProps {
  label: string;
  /** One short sentence, shown under the field. */
  hint?: ReactNode;
  problem?: string | null | undefined;
  hideLabel?: boolean;
  className?: string | undefined;
}

function Field({ label, hint, problem, hideLabel, className, id, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={cx(css.field, className)}>
      <label htmlFor={id} className={hideLabel ? "visually-hidden" : css.label}>{label}</label>
      {children}
      {problem ? <p id={`${id}-note`} className={css.problem}>{problem}</p> : hint ? <p id={`${id}-note`} className={css.hint}>{hint}</p> : null}
    </div>
  );
}

/** React's autoFocus runs before a dialog is on show and leaves no trace, so the field says it once more for the dialog. */
const start = (autoFocus: boolean | undefined) => ({ autoFocus, "data-autofocus": autoFocus || undefined });

const aria = (id: string, { hint, problem }: FieldProps) => ({ "aria-describedby": hint || problem ? `${id}-note` : undefined, "aria-invalid": problem ? true : undefined });

export function TextField({ label, hint, problem, hideLabel, className, after, autoFocus, ...rest }: FieldProps & { after?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & { ref?: React.Ref<HTMLInputElement> }) {
  const id = useId();
  const field = { label, hint, problem, hideLabel, className } as FieldProps;
  const input = <input type="text" autoComplete="off" {...rest} {...start(autoFocus)} {...aria(id, field)} id={id} className={css.input} />;
  return (
    <Field {...field} id={id}>
      {after ? <span className={css.joined}>{input}<span className={css.after}>{after}</span></span> : input}
    </Field>
  );
}

export function TextArea({ label, hint, problem, hideLabel, className, rows = 3, autoFocus, ...rest }: FieldProps & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className"> & { ref?: React.Ref<HTMLTextAreaElement> }) {
  const id = useId();
  const field = { label, hint, problem, hideLabel, className } as FieldProps;
  return (
    <Field {...field} id={id}>
      <textarea {...rest} {...start(autoFocus)} {...aria(id, field)} id={id} rows={rows} className={cx(css.input, css.area)} />
    </Field>
  );
}

export function Select({ label, hint, problem, hideLabel, className, autoFocus, children, ...rest }: FieldProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, "className">) {
  const id = useId();
  const field = { label, hint, problem, hideLabel, className } as FieldProps;
  return (
    <Field {...field} id={id}>
      <select {...rest} {...start(autoFocus)} {...aria(id, field)} id={id} className={cx(css.input, css.select)}>{children}</select>
    </Field>
  );
}

/** Pick exactly one of a few, all visible at once. */
export function Choice<T extends string>({ label, hideLabel, value, options, onChange, className, size }: { label: string; hideLabel?: boolean; value: T | null; options: readonly { value: T; label: ReactNode; icon?: ReactNode; /** One short sentence, shown under the option. */ hint?: ReactNode }[]; onChange: (value: T) => void; className?: string; size?: "normal" | "large" }) {
  const name = useId();
  return (
    <fieldset className={cx(css.choice, size === "large" && css.choiceLarge, options.some((option) => option.hint) && css.hinted, className)}>
      <legend className={hideLabel ? "visually-hidden" : css.label}>{label}</legend>
      <div className={css.options}>
        {options.map((option, at) => (
          <label key={option.value} className={css.option}>
            <input
              type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)}
              {...(option.hint ? { "aria-labelledby": `${name}-${at}`, "aria-describedby": `${name}-${at}-note` } : {})}
            />
            {option.icon}
            {option.hint ? <span><span id={`${name}-${at}`}>{option.label}</span><small id={`${name}-${at}-note`}>{option.hint}</small></span> : <span>{option.label}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId();
  return (
    <div className={css.toggle}>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-describedby={hint ? `${id}-note` : undefined} />
      <span>
        <label htmlFor={id}>{label}</label>
        {hint && <small id={`${id}-note`} className={css.hint}>{hint}</small>}
      </span>
    </div>
  );
}
