/** What to do in each assistant, with the real address and key already in place. */
import { Fragment, createContext, use } from "react";
import type { ReactNode } from "react";
import { Download, ExternalLink } from "lucide-react";
import { ButtonLink } from "../../kit/index.js";
import type { AppId } from "./apps.js";
import * as paste from "./commands.js";
import type { Connection } from "./commands.js";
import { Copyable } from "./copyable.js";
import css from "./steps.module.css";

export interface StepsProps {
  to: Connection;
  /** The assistant runs on another computer, so links that open an app here are no use. */
  away: boolean;
  /** Called as soon as somebody takes the key with them. */
  taken: () => void;
}

/** What to say when everything is in place. It is the last step of every app, and none of them has to know about it. */
export const LastStep = createContext<ReactNode>(null);

export function Steps({ children }: { children: ReactNode }) {
  return <ol className={css.steps}>{children}{use(LastStep)}</ol>;
}

export function Step({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <li>
      <h2>{title}</h2>
      {children}
    </li>
  );
}

/** The other way, folded away until somebody needs it. */
export function ByHand({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className={css.byHand}>
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

const onWindows = (): boolean => /windows/iu.test(navigator.userAgent);

function ClaudeCode({ to, taken }: StepsProps) {
  return (
    <Steps>
      <Step title="Paste this into a terminal">
        <Copyable text={paste.claudeCode(to)} what="the command" main onCopied={taken} />
      </Step>
      <Step title="Start Claude Code"><p>It connects as it opens. If it was open already, close it and start it again.</p></Step>
    </Steps>
  );
}

function ClaudeOnComputer({ to, away, taken }: StepsProps) {
  const file = `${to.address}/connect/benchledger.mcpb`;
  return (
    <Steps>
      <Step title={away ? "Download this file there and open it" : "Download this file and open it"}>
        {away ? <Copyable text={file} what="the address of the file" /> : <ButtonLink href={file} look="main" icon={<Download aria-hidden />} download>Download for Claude</ButtonLink>}
        <p>The Claude app opens and asks whether to install it. Press Install. If nothing opens, go to Settings, Extensions in Claude and drop the file there.</p>
        <p>No Claude app yet? <a href="https://claude.com/download" target="_blank" rel="noreferrer">Get it for your computer</a></p>
      </Step>
      <Step title="Paste this key into Claude when it asks">
        <Copyable text={to.key} what="the key" onCopied={taken} />
        <p>The address is filled in already.</p>
      </Step>
      <Step title="Choose the folders with your models and photos">
        <p>Claude can attach files from these folders and from nowhere else. Leave it empty if you would rather add files yourself.</p>
      </Step>
      <Step title="Start a new chat"><p>Claude connects as soon as the extension is turned on.</p></Step>
    </Steps>
  );
}

/** What goes into the form for a new server, which the ChatGPT app, the Codex app and its editor extension share. */
function ServerForm({ to, taken }: Pick<StepsProps, "to" | "taken">) {
  return (
    <>
      <p>Copy these across. You do not need to know what they mean.</p>
      <dl className={css.form}>
        <div><dt>Name</dt><dd>benchledger</dd></div>
        <div><dt>Type</dt><dd>Streamable HTTP</dd></div>
        <div><dt>URL</dt><dd><Copyable text={`${to.address}/mcp`} what="the URL" /></dd></div>
        <div><dt>Headers, key</dt><dd>Authorization</dd></div>
        <div><dt>Headers, value</dt><dd><Copyable text={`Bearer ${to.key}`} what="the value" onCopied={taken} /></dd></div>
      </dl>
      <p>Leave the other boxes empty.</p>
    </>
  );
}

/** Codex in the terminal, and everything that reads the same settings file. */
function CodexFile({ to, away, taken, main }: StepsProps & { main?: boolean }) {
  const windows = !away && onWindows();
  const file = <Copyable text={paste.codexConfig(to)} what="the setting" onCopied={taken} {...(main && windows ? { main } : {})} />;
  if (windows) return <><p>Add this at the end of <kbd>.codex\config.toml</kbd> in your user folder.</p>{file}</>;
  return (
    <>
      <Copyable text={paste.codexCommand(to)} what="the command" onCopied={taken} {...(main ? { main } : {})} />
      <ByHand title="On Windows, or by hand">
        <p>Add this at the end of <kbd>.codex/config.toml</kbd> in your user folder.</p>
        {file}
      </ByHand>
    </>
  );
}

function ChatGptOnComputer(props: StepsProps) {
  return (
    <>
      <Steps>
        <Step title="In the ChatGPT app, open Settings, MCP servers and press Add server">
          <p>Some versions keep MCP servers under Plugins. No app yet? <a href="https://chatgpt.com/download" target="_blank" rel="noreferrer">Get it for your computer</a></p>
        </Step>
        <Step title="Fill in the form"><ServerForm {...props} /></Step>
        <Step title="Press Save, then Restart"><p>Then start a new chat.</p></Step>
      </Steps>
      <ByHand title="For people who use a terminal"><p>One command does the first two steps. Start ChatGPT again afterwards.</p><CodexFile {...props} /></ByHand>
      <p className={css.last}>ChatGPT shares these settings with Codex, so if you use both, this connects both.</p>
    </>
  );
}

function Codex(props: StepsProps) {
  return (
    <>
      <Steps>
        <Step title={!props.away && onWindows() ? "Add this to the settings of Codex" : "Paste this into a terminal"}>
          <CodexFile {...props} main />
        </Step>
        <Step title="Start Codex again"><p>The ChatGPT app and the editor extension use the same settings, so they are connected as well once you restart them.</p></Step>
      </Steps>
      <ByHand title="Without a terminal">
        <p>In the Codex app or the editor extension, open Settings, MCP servers, and press Add server.</p>
        <ServerForm {...props} />
      </ByHand>
    </>
  );
}

function Antigravity({ to, taken }: StepsProps) {
  return (
    <Steps>
      <Step title="Paste this into a terminal">
        <Copyable text={paste.antigravity(to)} what="the command" main onCopied={taken} />
      </Step>
      <Step title="Start Antigravity again"><p>It picks up the new connection as it opens.</p></Step>
    </Steps>
  );
}

/** Editors that install a server from a link, with their settings file as the second way in. */
function Editor({ name, link, config, where, then, to, away, taken }: { name: string; link: string; config: string; where: ReactNode; then: string } & StepsProps) {
  const file = (
    <Fragment>
      <p>{where}</p>
      <Copyable text={config} what="the setting" main={away} onCopied={taken} />
    </Fragment>
  );
  return (
    <Steps>
      {away ? <Step title={`Add this to ${name}`}>{file}</Step> : (
        <Step title={`Add it to ${name}`}>
          <ButtonLink href={link} look="main" icon={<ExternalLink aria-hidden />} onClick={taken}>Open {name}</ButtonLink>
          <p>{name} asks whether to install BenchLedger. Press Install.</p>
          <ByHand title={`If ${name} does not open`}>{file}</ByHand>
        </Step>
      )}
      <Step title="Ask it something"><p>{then}</p></Step>
    </Steps>
  );
}

const Cursor = (props: StepsProps) => (
  <Editor name="Cursor" link={paste.cursorLink(props.to)} config={paste.cursorConfig(props.to)} where={<>Put this in <kbd>.cursor/mcp.json</kbd> in your user folder.</>} then="Start a new chat in Cursor. It connects when it opens the list of tools." {...props} />
);

const VsCode = (props: StepsProps) => (
  <Editor name="VS Code" link={paste.vscodeLink(props.to)} config={paste.vscodeConfig(props.to)} where={<>In VS Code, open the Command Palette, choose <b>MCP: Open User Configuration</b> and put this in.</>} then="Open the chat in agent mode. It connects with your first question." {...props} />
);

function AnotherApp({ to, taken }: StepsProps) {
  return (
    <>
      <Steps>
        <Step title="Add an MCP server with this address">
          <Copyable text={`${to.address}/mcp`} what="the address" main />
          <p>When it asks for a type, choose HTTP, sometimes called Streamable HTTP.</p>
        </Step>
        <Step title="Add this header, or paste the key where it asks for a token">
          <Copyable text={`Authorization: Bearer ${to.key}`} what="the header" onCopied={taken} />
          <Copyable text={to.key} what="the key" onCopied={taken} />
          <ByHand title="Does it want a settings file?"><Copyable text={paste.genericConfig(to)} what="the settings" onCopied={taken} /></ByHand>
        </Step>
      </Steps>
      <ByHand title="Does it want a command instead of an address?">
        <ButtonLink href={`${to.address}/connect/bridge.mjs`} icon={<Download aria-hidden />} download>Download bridge.mjs</ButtonLink>
        <p>This small file passes messages on. It needs Node 18 or newer. Then add this to the app's MCP settings, with the place where you saved the file instead of <kbd>/full/path/to/bridge.mjs</kbd>.</p>
        <Copyable text={paste.bridgeConfig(to)} what="the command settings" onCopied={taken} />
        <p>May it attach files from your computer? Then add <kbd>"--folders"</kbd> to <kbd>args</kbd>, and after it the full path of each folder it may take them from.</p>
      </ByHand>
    </>
  );
}

/** What to do for each one on a computer. */
export const STEPS: Record<AppId, (props: StepsProps) => ReactNode> = {
  "claude-code": ClaudeCode, claude: ClaudeOnComputer, chatgpt: ChatGptOnComputer, codex: Codex, cursor: Cursor, vscode: VsCode, antigravity: Antigravity, other: AnotherApp
};

const TERMINAL = (app: string): string[] => ["Copy one command and paste it into a terminal.", `Start ${app} again.`];
const INSTALLS = (app: string): string[] => [`Press a button. ${app} opens and asks whether to install BenchLedger.`, "Press Install."];
/** The same in a few words, for somebody who only wants to know what it takes. */
export const AT_A_GLANCE: Record<AppId, string[]> = {
  claude: ["Download a small file and open it with the Claude app.", "Press Install, and paste a key that the page shows you.", "Choose the folders it may attach files from, or none."],
  chatgpt: ["Open Settings in the ChatGPT app and add a server.", "Copy a few words from the page into its form.", "Start ChatGPT again."],
  "claude-code": TERMINAL("Claude Code"), codex: TERMINAL("Codex"), antigravity: TERMINAL("Antigravity"), cursor: INSTALLS("Cursor"), vscode: INSTALLS("VS Code"),
  other: ["Add an MCP server in the settings of your app.", "Copy an address and a key from the page into it."]
};
