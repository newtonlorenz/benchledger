/** One page with everything that is set once and then forgotten. */
import { useState } from "react";
import { Download } from "lucide-react";
import type { WorkshopSettings } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { saveMe, useMe } from "../../api/me.js";
import { useStatus } from "../../api/status.js";
import type { ServerStatus } from "../../api/status.js";
import { dayOf } from "../../flows/order-dates.js";
import { ButtonLink, Choice, Page, Panel, Problem, TextField, Toggle, Waiting } from "../../kit/index.js";
import { applyTheme, readTheme } from "../../theme.js";
import type { Theme } from "../../theme.js";
import { addressesOf } from "../connect/address.js";
import { useTokens } from "../connect/keys.js";
import { LetInSwitch } from "../connect/let-in.js";
import { AssistantRows } from "../connect/list.js";
import { useNamedPart } from "../connect/named-part.js";
import { OTHER_DEVICES, OpenThere, useOnPhone } from "../connect/phone.js";
import { ABOUT, AboutField } from "./about.js";
import { PasswordRow } from "./access.js";
import { CurrencySelect } from "./currency-select.js";
import { DemoNote } from "./demo-note.js";
import { useDraft } from "./draft.js";
import { SavedMark, useSaving } from "./saving.js";
import css from "./settings.module.css";

const SOURCE = "https://github.com/newtonlorenz/benchledger";

export default function Settings() {
  const { data: status } = useStatus();
  const { data: settings, error, refetch } = useOp("get_settings", {});
  if (!settings || !status) return <Page title="Settings">{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting rows={3} height="9rem" />}</Page>;
  return (
    <Page title="Settings" line="Everything here saves by itself.">
      {status.demo && <DemoNote />}
      <div className={css.columns}>
        <div className={css.main}>
          <Workshop settings={settings} />
          <GettingIn status={status} />
          <Backup />
          <About settings={settings} />
        </div>
        <div className={css.aside}>
          <ThisDevice />
          <Version status={status} />
        </div>
      </div>
    </Page>
  );
}

function Workshop({ settings }: { settings: WorkshopSettings }) {
  const saving = useSaving(settings);
  const [nameless, setNameless] = useState(false);
  const name = useDraft(settings.name, async (value) => (value ? saving.save({ name: value }) : false));
  return (
    <Panel title="The workshop" action={<SavedMark saving={saving} />}>
      <div className={css.stack}>
        <div className={css.pair}>
          <TextField
            label="Workshop name" value={name.value} maxLength={80} problem={nameless ? `It needs a name. Until then it is still ${settings.name}.` : null}
            onChange={(event) => { name.change(event.target.value); if (event.target.value.trim()) setNameless(false); }}
            onBlur={() => { setNameless(!name.value.trim()); name.settle(); }}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) name.settle(); }}
          />
          <CurrencySelect value={settings.currency} hint="Used for new prices. Prices you already have stay as they are." onChange={(currency) => void saving.save({ currency })} />
        </div>
        <Toggle label="Take material out of stock when a print or job is finished" hint="The amount comes from the sliced file, or from what was written down." checked={settings.autoUseMaterial} onChange={(autoUseMaterial) => void saving.save({ autoUseMaterial })} />
      </div>
    </Panel>
  );
}

function GettingIn({ status }: { status: ServerStatus }) {
  const { data: tokens } = useTokens();
  return (
    <Panel title="Who can get in">
      <ul className={css.rows}>
        <PasswordRow status={status} />
        <OtherDevices status={status} />
        <li>
          <div>
            <h3>Assistants</h3>
            {tokens?.length === 0 && <p>None. Claude, ChatGPT and others can look things up here and write them down.</p>}
          </div>
          <ButtonLink href="/connect">Connect an assistant</ButtonLink>
        </li>
      </ul>
      {tokens && tokens.length > 0 && <AssistantRows tokens={tokens} />}
    </Panel>
  );
}

function OtherDevices({ status }: { status: ServerStatus }) {
  const { network } = status;
  const [wasOpen] = useState(network?.open);
  const onPhone = useOnPhone();
  const reached = addressesOf(status).elsewhere.length > 0;
  if (network?.here) {
    return (
      <li>
        <div className={css.stack}>
          <LetInSwitch status={status} network={network} />
          {network.open && (reached
            // Whoever has just turned it on wants to go there next.
            ? <details open={!wasOpen}><summary>Open it on your phone</summary><div className={css.there}><OpenThere status={status} /></div></details>
            : <p>This computer is not in a network right now.</p>)}
        </div>
      </li>
    );
  }
  return (
    <li>
      <div>
        <h3>Phone and other computers</h3>
        {network ? <LetInSwitch status={status} network={network} /> : <p>{reached ? "They can open it on your network." : "Only this computer can open it."}</p>}
      </div>
      {!network && !onPhone && <ButtonLink href={`/connect#${OTHER_DEVICES}`}>{reached ? "Show the address" : "Let them in"}</ButtonLink>}
    </li>
  );
}

function Backup() {
  const [started, setStarted] = useState(false);
  const start = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    // The server may live in another time zone. The file gets the day on this clock, now and not when the page was opened.
    event.currentTarget.href = `/api/export?day=${dayOf(new Date())}`;
    setStarted(true);
  };
  return (
    <Panel title="Backup">
      <div className={css.stack}>
        <p>All your records and files in one zip, which any computer can open.</p>
        <div className={css.go}>
          <ButtonLink href="/api/export" download icon={<Download aria-hidden />} onClick={start}>Download a backup</ButtonLink>
          <span role="status">{started && "Your browser is saving it now. Look in your downloads."}</span>
        </div>
        <p>Putting it back is done outside the app. <a href={`${SOURCE}/blob/main/docs/self-hosting.md#backups`} target="_blank" rel="noreferrer">How to do that</a></p>
      </div>
    </Panel>
  );
}

function About({ settings }: { settings: WorkshopSettings }) {
  const saving = useSaving(settings);
  const draft = useDraft(settings.about ?? "", (about) => saving.save({ about: about || null }));
  useNamedPart(ABOUT);
  return (
    <Panel title="About this workshop" id={ABOUT} action={<SavedMark saving={saving} />}>
      <div className={css.stack}>
        <p>Every assistant reads this first, so you never have to repeat it in a chat.</p>
        <AboutField value={draft.value} onChange={draft.change} onBlur={draft.settle} />
      </div>
    </Panel>
  );
}

const THEMES: { value: Theme; label: string }[] = [{ value: "auto", label: "Automatic" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }];

function ThisDevice() {
  const me = useMe();
  const [theme, setTheme] = useState(readTheme);
  // What is typed stays as it is typed, spaces and all. What is kept is tidy.
  const [name, setName] = useState(me);
  return (
    <Panel title="This device">
      <div className={css.stack}>
        <TextField
          label="Your name on this device" hint="Others see it beside what you count and change." maxLength={40} autoComplete="name" value={name}
          onChange={(event) => { setName(event.target.value); saveMe(event.target.value); }}
        />
        <Choice label="Appearance" value={theme} options={THEMES} onChange={(value) => { applyTheme(value); setTheme(value); }} />
      </div>
    </Panel>
  );
}

function Version({ status }: { status: ServerStatus }) {
  return (
    <Panel title="BenchLedger">
      <ul className={css.links}>
        <li>Version {status.version}</li>
        <li><a href={`${SOURCE}#readme`} target="_blank" rel="noreferrer">Help</a></li>
        <li><a href={`${SOURCE}/issues`} target="_blank" rel="noreferrer">Report a problem</a></li>
        <li><a href={`${SOURCE}/blob/main/docs/third-party-notices.md`} target="_blank" rel="noreferrer">Licences</a></li>
      </ul>
    </Panel>
  );
}
