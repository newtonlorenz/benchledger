/** A password with a way to look at it, and what password managers need to do their part. */
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { IconButton, TextField } from "../../kit/index.js";
import css from "./password-field.module.css";

interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** current: one that exists already. new: being chosen now, so a password manager offers to make one. */
  kind: "current" | "new";
  problem?: string | null | undefined;
  hint?: string;
  autoFocus?: boolean;
  ref?: React.Ref<HTMLInputElement>;
}

export function PasswordField({ label, value, onChange, kind, problem, hint, autoFocus, ref }: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  return (
    <div className={css.password}>
      <TextField
        label={label} type={shown ? "text" : "password"} name={`${kind}-password`} autoComplete={`${kind}-password`} autoCapitalize="none" spellCheck={false} required maxLength={512}
        value={value} onChange={(event) => onChange(event.target.value)} problem={problem} hint={hint} autoFocus={autoFocus} {...(ref ? { ref } : {})}
      />
      <IconButton look="plain" label="Show password" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? <EyeOff /> : <Eye />}</IconButton>
    </div>
  );
}

/** There is only one owner, but password managers file a password under a name. */
export const Owner = () => <input type="text" name="username" autoComplete="username" value="workshop" readOnly tabIndex={-1} aria-hidden className="visually-hidden" />;
