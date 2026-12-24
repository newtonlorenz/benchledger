/** Letting an assistant in, seeing who is in, and getting onto a phone. */
import { Check, CloudOff } from "lucide-react";
import { Link, useSearchParams } from "wouter";
import { useOp } from "../../api/hooks.js";
import { useStatus } from "../../api/status.js";
import { Page, Problem, Waiting } from "../../kit/index.js";
import { ABOUT } from "../settings/about.js";
import { DemoNote } from "../settings/demo-note.js";
import { addressesOf } from "./address.js";
import type { ServerStatus } from "../../api/status.js";
import { APPS, appById, stepsFor } from "./apps.js";
import type { App } from "./apps.js";
import css from "./connect.module.css";
import { keptWords } from "./kept-words.js";
import { isConnected, useTokens } from "./keys.js";
import type { Token } from "./keys.js";
import { ConnectedList } from "./list.js";
import { useNamedPart } from "./named-part.js";
import { OTHER_DEVICES, PhonePanel } from "./phone.js";
import { Setup } from "./setup.js";

export default function Connect() {
  const { data: status, error, refetch } = useStatus();
  const [search] = useSearchParams();
  const app = appById(search.get("app"));
  if (!status) return <Page title="Connect an assistant">{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting />}</Page>;
  return app ? <Setup key={app.id} app={app} status={status} /> : <Overview status={status} />;
}

function Overview({ status }: { status: ServerStatus }) {
  const { data: tokens } = useTokens();
  const [search] = useSearchParams();
  const project = search.get("for") ?? keptWords();
  const { data: detail } = useOp("get_project", { project: project ?? "" }, { enabled: project !== null });
  const web = addressesOf(status).web !== null;
  const known = new Set(tokens?.filter(isConnected).map(({ client }) => client));
  useNamedPart(OTHER_DEVICES);
  const tile = { project, known };
  return (
    <Page title="Connect an assistant" line={project && detail && known.size === 0 ? `Pick yours. What to say about ${detail.name} is waiting at the end.` : headline(tokens)}>
      {status.demo && <DemoNote />}
      <div className={css.columns}>
        <div className={css.main}>
          <ul className={css.chat}>
            {APPS.filter(({ kind }) => kind === "chat").map((app) => (
              <Tile key={app.id} app={app} {...tile}>
                <span><Check aria-hidden />{web ? "On your computer, the web and your phone" : "On your computer"}</span>
                {!web && <span className={css.later}><CloudOff aria-hidden />Not from your phone or the browser</span>}
              </Tile>
            ))}
          </ul>
          <section className={css.code}>
            <h2>In a code editor or terminal, on your computer</h2>
            <ul>{APPS.filter(({ kind }) => kind === "code").map((app) => <Tile key={app.id} app={app} {...tile}>{app.id === "other" && <span>For experts: anything that speaks MCP</span>}</Tile>)}</ul>
          </section>
          <ConnectedList />
          <p><Link href={`/settings#${ABOUT}`}>What every assistant reads first</Link></p>
        </div>
        <PhonePanel status={status} />
      </div>
    </Page>
  );
}

function Tile({ app, project, known, children }: { app: App; project: string | null; /** The apps that got in already. */ known: ReadonlySet<string>; children: React.ReactNode }) {
  return (
    <li>
      <Link href={stepsFor(app.id, { project })} className={css.tile}>
        <b>{app.name}</b>
        {known.has(app.id) && <span className={css.in}>Connected</span>}
        {children}
      </Link>
    </li>
  );
}

export function headline(tokens: readonly Token[] | undefined): string {
  const names = [...new Set((tokens ?? []).filter(isConnected).map((token) => token.name))];
  if (names.length === 0 && tokens?.length) return `${tokens[0]!.name} has a key, but has not got in yet.`;
  if (names.length === 0) return "You do not need one. If you use one already, it can look things up here and write things down for you.";
  const said = names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} others` : new Intl.ListFormat("en-GB").format(names);
  return `${said} ${names.length === 1 ? "is" : "are"} connected. Pick another to add it.`;
}
