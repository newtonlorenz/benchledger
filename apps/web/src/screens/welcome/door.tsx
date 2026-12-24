/** Proving that this is your server, and choosing who else may open it. */
import { useRef, useState } from "react";
import { ApiError, send } from "../../api/client.js";
import type { ServerStatus } from "../../api/status.js";
import { Button, Choice, TextField } from "../../kit/index.js";
import { passwordHint, tooShort } from "../settings/access.js";
import { Owner, PasswordField } from "../settings/password-field.js";
import css from "./sheet.module.css";

type Problem = { at: "code" | "mode" | "password"; says: string };

export function Door({ status, onOpen }: { status: ServerStatus; onOpen: (status: ServerStatus) => void }) {
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"open" | "password" | null>(status.passwordRequired ? "password" : null);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const codeField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const { needsSetupCode } = status.access;

  const refuse = (at: Problem["at"], says: string): void => {
    setProblem({ at, says });
    if (at === "code") codeField.current?.focus();
    if (at === "password") passwordField.current?.focus();
  };
  const submit = async (): Promise<void> => {
    if (busy) return;
    if (needsSetupCode && !code.trim()) return refuse("code", "Type the setup code first.");
    if (!mode) return refuse("mode", "Choose who can open it. You can change this later.");
    if (mode === "password" && password.length < status.minPasswordLength) return refuse("password", tooShort(password, status.minPasswordLength));
    setBusy(true);
    try {
      const { result } = await send<ServerStatus>("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, mode, ...(mode === "password" ? { password } : {}) }) });
      onOpen(result!);
    } catch (error) {
      const aboutCode = needsSetupCode && error instanceof ApiError && (error.status === 401 || error.status === 429);
      refuse(aboutCode ? "code" : "mode", (error as Error).message);
      setBusy(false);
    }
  };
  const says = (at: Problem["at"]): string | null => (problem?.at === at ? problem.says : null);

  return (
    <form className={css.form} noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <header>
        <h1>Welcome to your workshop</h1>
        <p>BenchLedger remembers what you own, what you are making and what worked.</p>
      </header>
      {needsSetupCode && (
        <div>
          <TextField
            ref={codeField} label="Setup code" name="setup-code" value={code} onChange={(event) => { setCode(event.target.value); setProblem(null); }} problem={says("code")}
            hint="It is shown where BenchLedger was started." placeholder="ABCD-EFGH" autoCapitalize="characters" spellCheck={false} autoFocus maxLength={100}
          />
          <details className={css.more}>
            <summary>Where do I find it?</summary>
            <p>Look at the window BenchLedger was started from. The code is under the addresses. If somebody else started it, ask them. A restart makes a new code.</p>
            <p>If it runs in Docker, this shows it:</p>
            <pre><code>docker compose -f deploy/compose.example.yml logs benchledger</code></pre>
            <p>The code keeps others on your network from taking over a new workshop.</p>
          </details>
        </div>
      )}
      {status.passwordRequired ? <p>Others can reach this workshop, so it needs a password.</p> : (
        <Choice<"open" | "password"> label="Who can open it?" value={mode} onChange={(value) => { setMode(value); setProblem(null); }} options={[
          { value: "open", label: "Anyone on my network", hint: "No password. Good for a home you trust." },
          { value: "password", label: "Only with a password", hint: "You sign in once on each phone and computer." }
        ]} />
      )}
      {mode === "password" && (
        <>
          <Owner />
          <PasswordField ref={passwordField} label="Password" kind="new" value={password} onChange={(value) => { setPassword(value); setProblem(null); }} problem={says("password")} hint={passwordHint(status.minPasswordLength)} autoFocus={!status.passwordRequired} />
        </>
      )}
      {says("mode") && <p role="alert" className={css.problem}>{says("mode")}</p>}
      <Button type="submit" look="main" size="large" wide busy={busy}>Continue</Button>
    </form>
  );
}
