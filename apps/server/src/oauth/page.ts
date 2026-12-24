/** The two pages of the sign-in flow: may this app connect, and what went wrong. No scripts, nothing loaded. */
import { createHash } from "node:crypto";
import type { Client } from "./clients.js";
import { isLoopback } from "./redirects.js";

const STYLE = `
:root{color-scheme:light dark;--ground:#eef1ee;--card:#fbfcfb;--ink:#17211d;--quiet:#56645e;--line:#cbd3ce;--green:#1d6b50;--on-green:#fff;--wash:#e3efe9}
@media (prefers-color-scheme:dark){:root{--ground:#121815;--card:#1b2320;--ink:#e8eeea;--quiet:#a3b0aa;--line:#36423d;--green:#74c7a6;--on-green:#0f1a16;--wash:#20322b}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px 16px;background:var(--ground);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{width:100%;max-width:460px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:28px}
.brand{margin:0 0 20px;color:var(--quiet);font-size:14px;font-weight:600}
h1{margin:0 0 12px;font-size:24px;line-height:1.25;text-wrap:balance;overflow-wrap:anywhere}
p{margin:0 0 16px}
strong{overflow-wrap:anywhere}
fieldset{margin:20px 0;padding:0;border:0}
legend{padding:0;margin-bottom:8px;font-weight:600}
label{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border:1px solid var(--line);border-radius:8px;cursor:pointer}
label+label{margin-top:8px}
label:has(:checked){border-color:var(--green);background:var(--wash)}
label b,label span{display:block}
label span,.small{color:var(--quiet);font-size:14px}
label b{color:var(--ink);font-size:16px}
input{width:18px;height:18px;margin:3px 0 0;flex:none;accent-color:var(--green)}
.actions{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0 16px}
button{flex:1 1 140px;min-height:46px;padding:10px 18px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--ink);font:inherit;font-weight:600;cursor:pointer}
button.primary{background:var(--green);border-color:var(--green);color:var(--on-green)}
:focus-visible{outline:3px solid var(--green);outline-offset:2px}
.small{margin:0}
`;

/**
 * Only our own style may apply, and nothing else may load or run. There is no
 * form-action: browsers would also hold the app's own redirects against it and
 * leave the person on a blank page.
 */
export const PAGE_POLICY = `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; base-uri 'none'; frame-ancestors 'none'`;

const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const text = (value: string): string => value.replace(/[&<>"']/gu, (character) => ESCAPES[character]!);

const layout = (title: string, content: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<p class="brand">BenchLedger</p>
${content}
</main>
</body>
</html>
`;

export interface ConsentPage {
  client: Client;
  redirectUri: string;
  requestId: string;
  /** False when the app only asked to read. */
  mayWrite: boolean;
}

export function consentPage({ client, redirectUri, requestId, mayWrite }: ConsentPage): string {
  const destination = new URL(redirectUri);
  const local = isLoopback(destination);
  const place = local ? "an app on this computer" : `<strong>${text(destination.hostname)}</strong>`;
  const vouched = client.verifiedHost === null
    ? `This app says it is called ${text(client.name)}. BenchLedger cannot check that, so look at the address it returns to.`
    : `${text(client.verifiedHost)} confirms that this is its app.`;
  const choice = (value: string, title: string, detail: string, checked: boolean): string =>
    `<label><input type="radio" name="scope" value="${value}"${checked ? " checked" : ""}><span><b>${title}</b><span>${detail}</span></span></label>`;
  return layout(`Connect ${client.name}`, `<h1>Connect ${text(client.name)} to your workshop?</h1>
<p>You will return to ${place}. ${vouched}</p>
<form method="post" action="/oauth/authorize">
<input type="hidden" name="request" value="${text(requestId)}">
<fieldset>
<legend>What may it do?</legend>
${mayWrite ? choice("write", "Read and write", "Look things up and keep your records. You can undo what it saves.", true) : ""}
${choice("read", "Read only", "Look things up. It cannot change anything.", !mayWrite)}
</fieldset>
<div class="actions">
<button class="primary" name="decision" value="allow">Connect</button>
<button name="decision" value="deny">Cancel</button>
</div>
</form>
<p class="small">Only continue if you just asked this app to connect. You can disconnect it later on the Connect page.</p>`);
}

export function problemPage(message: string): string {
  return layout("Could not connect", `<h1>This app could not be connected</h1>
<p>${text(message)}</p>
<p class="small">Nothing was shared. You can close this page.</p>`);
}
