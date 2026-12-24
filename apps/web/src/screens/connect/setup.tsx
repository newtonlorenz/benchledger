/** One assistant, from the first step to the moment it gets in. */
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useSearchParams } from "wouter";
import { useOp } from "../../api/hooks.js";
import { Button, Choice, Page, Panel, Problem, Select, TextField, Waiting, When } from "../../kit/index.js";
import { handover } from "../project/overview-state.js";
import { addressesOf } from "./address.js";
import type { ServerStatus } from "../../api/status.js";
import { stepsFor } from "./apps.js";
import type { App, Where } from "./apps.js";
import { Copyable } from "./copyable.js";
import { dropWords, keptWords } from "./kept-words.js";
import { isConnected, useKey, useTokens } from "./keys.js";
import type { Scope, Token, Wish } from "./keys.js";
import { FartherAway, LetIn } from "./let-in.js";
import { may } from "./list.js";
import { useOnPhone } from "./phone.js";
import { Stage } from "./stage.js";
import { AT_A_GLANCE, LastStep, STEPS, Step } from "./steps.js";
import type { StepsProps } from "./steps.js";
import { Connected } from "./success.js";
import { ChatGptWeb, ClaudeWeb, NotOnTheInternet } from "./web-steps.js";
import css from "./setup.module.css";

const MAY = "What may it do?";
const titleFor = (app: App): string => (app.id === "other" ? "Connect another app" : `Connect ${app.name}`);
/** The project somebody came from stays in the address, so that its sentence is not lost on the way back. */
const backTo = (project: string | null) => ({ href: `/connect${project ? `?for=${encodeURIComponent(project)}` : ""}`, label: "All assistants" });

export function Setup({ app, status }: { app: App; status: ServerStatus }) {
  const [search] = useSearchParams();
  const { data: tokens, error, refetch } = useTokens(true);
  const code = search.get("key");
  // Whether that key was used in the meantime decides what to show, so this waits for the answer.
  if (code && !tokens) return <Page title={titleFor(app)} back={backTo(search.get("for"))}>{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting />}</Page>;
  return <Connecting key={code} app={app} status={status} earlier={tokens?.find(({ id }) => id === code)} />;
}

function Connecting({ app, status, earlier }: { app: App; status: ServerStatus; /** A key from before that nothing has used yet. */ earlier: Token | undefined }) {
  const addresses = addressesOf(status);
  const [search, setSearch] = useSearchParams();
  const onPhone = useOnPhone();
  // It leaves the list as soon as a new one takes its place, and is still needed then.
  const [unfinished] = useState(earlier);
  const [wish, setWish] = useState<Wish>({ name: unfinished?.name ?? (app.id === "other" ? "My assistant" : app.name), scope: unfinished?.scope ?? (search.get("may") === "read" ? "read" : "write") });
  const asked = search.get("where") as Where | null;
  // Whoever holds a phone does it on a computer, whichever that is.
  const where = asked && !(onPhone && asked === "away") ? asked : app.kind === "chat" && addresses.web && !unfinished ? "web" : "here";
  const setWhere = (next: Where): void => setSearch((now) => {
    now.set("where", next);
    return now;
  }, { replace: true });
  /** Nothing can be pasted on a phone, and nobody else can use an address that ends at this computer. */
  const byKey = where === "away" ? addresses.elsewhere.length > 0 : where === "here" && !onPhone;
  const mine = useKey(app, byKey && !unfinished, wish);
  const workshop = useOp("get_settings", {}).data?.name ?? "Your workshop";
  const arrived = useArrival(app, mine.key?.token.id ?? unfinished?.id);
  const [project] = useState(() => search.get("for") ?? keptWords());
  const { data: detail } = useOp("get_project", { project: project ?? "" }, { enabled: project !== null });
  const words = project && detail ? handover(detail) : null;
  const isIn = arrived !== undefined;
  useEffect(() => {
    // The next page offers the words first. After that nobody waits for them any more.
    if (isIn) dropWords();
  }, [isIn]);

  const change = (patch: Partial<Wish>): void => {
    const next = { ...wish, ...patch };
    setWish(next);
    if (patch.name && mine.key) void mine.call(patch.name);
    else if (byKey || mine.key) void mine.make(next);
  };
  const chat = app.kind === "chat";
  const places: { value: Where; label: string }[] = [
    { value: "here", label: `${chat ? "In the app on" : "On"} ${onPhone ? "my" : "this"} computer` },
    ...(onPhone ? [] : [{ value: "away", label: "On another computer, yours or somebody else's" } as const]),
    ...(chat ? [{ value: "web", label: "In the browser or on a phone" } as const] : [])
  ];
  const waiting = unfinished && !mine.key;
  /** The same page on the computer, where it can be done. */
  const onComputer = (said: Parameters<typeof stepsFor>[1]): string => `${addresses.elsewhere[0] ?? addresses.here}${stepsFor(app.id, said)}`;
  const reachable = where === "web" ? addresses.web !== null : where === "here" || byKey;
  return (
    <>
      {/* It stays while the page around it changes, so that a screen reader says it. */}
      <p role="status" className="visually-hidden">{arrived && `${arrived.name} is connected`}</p>
      {arrived ? <Connected app={app} name={arrived.name} mayWrite={arrived.scope === "write"} workshop={workshop} words={words} /> : (
        <Page title={titleFor(app)} back={backTo(project)}>
          <div className={css.columns}>
            <Panel>
              {waiting ? <KeptKey app={app} token={unfinished} elsewhere={onPhone ? onComputer({ key: unfinished.id }) : null} failed={mine.failed} onNew={() => void mine.make(wish, unfinished.id)} /> : (
                <>
                  <div className={css.options}>
                    {places.length > 1 && <Choice label={app.id === "other" ? "Where does it run?" : `Where is ${app.name} used?`} value={where} onChange={setWhere} options={places} />}
                    {where !== "web" ? <Choice<Scope> label={MAY} value={wish.scope} onChange={(scope) => change({ scope })} options={[{ value: "write", label: "Read and change" }, { value: "read", label: "Only read" }]} />
                      : addresses.web && <div className={css.later}><h2>{MAY}</h2><p>Read and change, or only read. You choose when it signs in.</p></div>}
                  </div>
                  <LastStep value={words && <Step title="Then say this"><Copyable text={words} what="the words" kind="words" /></Step>}>
                    {where === "web" ? <OnTheInternet app={app} address={addresses.web} onComputer={() => setWhere("here")} />
                      : where === "here" && onPhone ? <OnYourComputer app={app} address={onComputer({ project, may: wish.scope === "read" ? "read" : null })} />
                      : byKey && <WithKey app={app} addresses={where === "away" ? addresses.elsewhere : [addresses.here]} away={where === "away"} atHome={addresses.elsewhere[0] !== status.publicUrl} wish={wish} onChange={change} mine={mine} />}
                  </LastStep>
                  {where === "away" && !byKey && <LetInFirst status={status} />}
                </>
              )}
            </Panel>
            {reachable && (onPhone && where !== "web" ? <p className={css.waits}>This page says so when {app.id === "other" ? wish.name : app.name} is connected.</p> : (
              <div className={css.aside}>
                <Stage name={wish.name} workshop={workshop} connected={false} hint="This page notices by itself." />
                <NothingHappens name={app.id === "other" ? wish.name : app.name} address={where === "away" ? addresses.elsewhere[0]! : null} />
              </div>
            ))}
          </div>
        </Page>
      )}
    </>
  );
}

/** Looks for the first sign of life: the key on this page being used, or something of this app that could not get in before. */
function useArrival(app: App, key: string | undefined): Token | undefined {
  const { data: tokens, isFetchedAfterMount } = useTokens(true);
  // Whoever was in before this page opened is not the one we are waiting for.
  const [before, setBefore] = useState<ReadonlySet<string>>();
  if (tokens && isFetchedAfterMount && !before) setBefore(new Set(tokens.filter(isConnected).map((token) => token.id)));
  return useMemo(() => tokens?.find((token) => isConnected(token) && (token.id === key || (token.client === app.id && before !== undefined && !before.has(token.id)))), [tokens, before, key, app]);
}

function OnTheInternet({ app, address, onComputer }: { app: App; address: string | null; onComputer: () => void }) {
  if (!address) return <NotOnTheInternet name={app.name} onComputer={onComputer} />;
  return app.id === "claude" ? <ClaudeWeb address={address} /> : <ChatGptWeb address={address} />;
}

interface WithKeyProps {
  app: App;
  /** Best one first. */
  addresses: readonly string[];
  away: boolean;
  /** The address stops at the front door. */
  atHome: boolean;
  wish: Wish;
  onChange: (patch: Partial<Wish>) => void;
  mine: ReturnType<typeof useKey>;
}

function WithKey({ app, addresses, away, atHome, wish, onChange, mine }: WithKeyProps) {
  const [chosen, setAddress] = useState<string | null>(null);
  const address = chosen !== null && addresses.includes(chosen) ? chosen : addresses[0]!;
  const Known = STEPS[app.id];
  let steps: ReactNode;
  if (mine.failed) steps = <Problem error={mine.failed.error} onRetry={mine.failed.again} />;
  else if (!mine.key) steps = <Waiting rows={2} height="5rem" />;
  else steps = <Known {...{ to: { address, key: mine.key.secret }, away, taken: mine.taken } satisfies StepsProps} />;
  return (
    <>
      {/* On this computer the name of the app says enough, and it can be changed later. */}
      {(away || app.id === "other") && (
        <div className={css.options}>
          <NameField name={wish.name} onChange={(name) => onChange({ name })} />
          {addresses.length > 1 && (
            <Select label="Address to use" value={address} onChange={(event) => setAddress(event.target.value)} hint="If one does not work, try the next.">
              {addresses.map((one) => <option key={one}>{one}</option>)}
            </Select>
          )}
        </div>
      )}
      {mine.replaced && <p role="status" className={css.replaced}>This is a new key. The one you copied before no longer works.</p>}
      {away && <p className={css.note}>Do this on that computer, or send it to the person who uses it.</p>}
      {steps}
      {away && atHome && <div className={css.farther}><FartherAway /></div>}
    </>
  );
}

function LetInFirst({ status }: { status: ServerStatus }) {
  return (
    <div className={css.once}>
      <h2>First let other computers in</h2>
      <LetIn status={status} />
      <FartherAway />
    </div>
  );
}

/** Coming back to a key that nothing has used. It may be on its way to somebody, so nothing happens to it unasked. */
function KeptKey({ app, token, elsewhere, failed, onNew }: { app: App; token: Token; /** Where to go on, for whoever holds a phone. A new key could not be used here, and the old one would be gone. */ elsewhere: string | null; failed: ReturnType<typeof useKey>["failed"]; onNew: () => void }) {
  const [asked, setAsked] = useState(false);
  if (failed) return <Problem error={failed.error} onRetry={failed.again} />;
  return (
    <div className={css.once}>
      <header>
        <h2>{token.name} has a key, and has not used it yet</h2>
        <p>{may(token.scope)} The key was made <When at={token.createdAt} />, and it is shown only once. If you copied it or sent it to somebody, it still works, and there is nothing to do here.</p>
      </header>
      <p>Is the key lost, or do you want to see the steps again? {elsewhere ? "You can make a new key on your computer." : "Make a new key."} The old one stops working then.</p>
      {elsewhere ? <OnYourComputer app={app} address={elsewhere} /> : <Button busy={asked} onClick={() => { setAsked(true); onNew(); }}>Make a new key</Button>}
    </div>
  );
}

/** Saved on leaving the field, not with every letter. */
function NameField({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const settle = (): void => {
    const next = draft?.trim();
    if (next && next !== name) onChange(next);
    setDraft(null);
  };
  return (
    <TextField
      label="Its name here" placeholder="Anna's Claude" maxLength={80} value={draft ?? name} className={css.name}
      onChange={(event) => setDraft(event.target.value)} onBlur={settle}
      onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) settle(); }}
    />
  );
}

/** On a phone there is nothing to paste or install, so this hands over to the computer. */
function OnYourComputer({ app, address }: { app: App; address: string }) {
  return (
    <div className={css.once}>
      <header>
        <h2>Do this on your computer</h2>
        <p>Open this address there. Everything is filled in.</p>
      </header>
      <Copyable text={address} what="the address" />
      <p>What you do there:</p>
      <ol className={css.glance}>{AT_A_GLANCE[app.id].map((step) => <li key={step}>{step}</li>)}</ol>
    </div>
  );
}

function NothingHappens({ name, address }: { name: string; address: string | null }) {
  return (
    <details className={css.help}>
      <summary>Nothing happens?</summary>
      <ul>
        <li>Start a new chat, or close {name} and open it again. Most apps only look for connections when they start.</li>
        {address && <li>Open <a href={address} target="_blank" rel="noreferrer">{address}</a> in a browser on the computer where {name} runs. If BenchLedger does not open there, that computer cannot reach it.</li>}
      </ul>
    </details>
  );
}
