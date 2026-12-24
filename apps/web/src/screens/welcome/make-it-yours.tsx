/** What the workshop and the person in it are called. All of it can wait. */
import { useState } from "react";
import { run } from "../../api/client.js";
import { readMe, saveMe } from "../../api/me.js";
import { Button, TextField } from "../../kit/index.js";
import { guessCurrency } from "../settings/currencies.js";
import { CurrencySelect } from "../settings/currency-select.js";
import { rememberName } from "./known.js";
import css from "./sheet.module.css";

export function MakeItYours({ name, onName, onDone }: { name: string; onName: (name: string) => void; onDone: () => void }) {
  const [you, setYou] = useState(readMe);
  const [currency, setCurrency] = useState(() => guessCurrency(navigator.languages));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    // First, so that the change below already carries it.
    saveMe(you);
    try {
      const saved = await run("save_settings", { currency, ...(name.trim() ? { name: name.trim() } : {}) });
      rememberName(saved.result.name);
      onDone();
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className={css.form} noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <header>
        <h1>Make it yours</h1>
        <p>You can change all of this later in Settings.</p>
      </header>
      <TextField label="Workshop name" placeholder="The shed" maxLength={80} value={name} onChange={(event) => onName(event.target.value)} autoFocus />
      <TextField label="Your name" hint="Others see it beside what you count and change." maxLength={40} autoComplete="name" value={you} onChange={(event) => setYou(event.target.value)} />
      <CurrencySelect value={currency} onChange={setCurrency} />
      {problem && <p role="alert" className={css.problem}>{problem}</p>}
      <div className={css.actions}>
        <Button type="submit" look="main" size="large" wide busy={busy}>Open my workshop</Button>
        <Button look="quiet" wide onClick={onDone}>Skip this</Button>
      </div>
    </form>
  );
}
