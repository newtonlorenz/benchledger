/** The assistants people can connect, most used first. */
export interface App {
  id: AppId;
  name: string;
  /** chat: something to talk to, also for people who never open a terminal. code: lives in an editor or terminal. */
  kind: "chat" | "code";
}
export type AppId = "claude" | "chatgpt" | "claude-code" | "codex" | "cursor" | "vscode" | "antigravity" | "other";

export const APPS: readonly App[] = [
  { id: "claude", name: "Claude", kind: "chat" },
  { id: "chatgpt", name: "ChatGPT", kind: "chat" },
  { id: "claude-code", name: "Claude Code", kind: "code" },
  { id: "codex", name: "Codex", kind: "code" },
  { id: "cursor", name: "Cursor", kind: "code" },
  { id: "vscode", name: "VS Code", kind: "code" },
  { id: "antigravity", name: "Antigravity", kind: "code" },
  { id: "other", name: "Another app", kind: "code" }
];

/** Where it runs. here: on the computer in front of you. away: on another one. web: on the internet, which is also where phone apps run. */
export type Where = "here" | "away" | "web";

interface StepsFor {
  where?: Where;
  /** An earlier key that nothing has used. */
  key?: string;
  /** What somebody wants to pass on. */
  project?: string | null;
  /** What it may do, when that was chosen on another device. */
  may?: "read" | null;
}

/** The address of the steps for one app. */
export function stepsFor(app: AppId, { where, key, project, may }: StepsFor = {}): string {
  const said = Object.entries({ app, where, key, may, for: project }).filter((one): one is [string, string] => Boolean(one[1]));
  return `/connect?${new URLSearchParams(said)}`;
}

export const appById = (id: string | null): App | undefined => APPS.find((app) => app.id === id);

/** The page that explains running it at home. Add the part that answers the question at hand. */
export const SELF_HOSTING = "https://github.com/newtonlorenz/benchledger/blob/main/docs/self-hosting.md";
