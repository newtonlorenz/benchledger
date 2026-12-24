/** The door of a workshop with a password. The address people came for stays, and opens once they are in. */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { run, send } from "../../api/client.js";
import type { ServerStatus } from "../../api/status.js";
import { Button } from "../../kit/index.js";
import { DemoNote } from "../settings/demo-note.js";
import { Owner, PasswordField } from "../settings/password-field.js";
import { knownName, rememberName } from "./known.js";
import css from "./sheet.module.css";
import { Stage } from "./stage.js";

export default function SignIn({ status }: { status: ServerStatus }) {
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  // An app that connects from the internet sends people here first.
  const forApp = new URLSearchParams(window.location.search).get("next")?.startsWith("/oauth/") ?? false;

  const refuse = (says: string): void => {
    setProblem(says);
    field.current?.focus();
    field.current?.select();
  };
  const signIn = async (): Promise<void> => {
    if (busy) return;
    if (!password) return refuse("Type your password.");
    setBusy(true);
    try {
      const { result } = await send<ServerStatus>("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      // Only for the label next time, so it must not hold anybody up.
      run("get_settings", {}).then(({ result: { name } }) => rememberName(name), () => undefined);
      client.setQueryData(["status"], result);
    } catch (error) {
      refuse((error as Error).message);
      setBusy(false);
    }
  };
  return (
    <Stage title="Sign in" step={2} label={knownName()}>
      <form className={css.form} noValidate onSubmit={(event) => { event.preventDefault(); void signIn(); }}>
        <header>
          <h1>Sign in</h1>
          {forApp && <p>Then choose what the app may do in your workshop.</p>}
        </header>
        <Owner />
        <PasswordField ref={field} label="Password" kind="current" value={password} onChange={(value) => { setPassword(value); setProblem(null); }} problem={problem} autoFocus />
        <Button type="submit" look="main" size="large" wide busy={busy}>Sign in</Button>
      </form>
      {status.demo && <DemoNote />}
      <details className={css.more}>
        <summary>Forgot the password?</summary>
        <p>If somebody else looks after BenchLedger, ask them for a new one. If you do, open a terminal on the computer it runs on and type:</p>
        <pre><code>benchledger password reset</code></pre>
        <p>In Docker:</p>
        <pre><code>docker compose -f deploy/compose.example.yml exec benchledger benchledger password reset</code></pre>
      </details>
    </Stage>
  );
}
