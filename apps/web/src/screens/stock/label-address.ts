/** What a label's code opens. A phone has to be able to reach it, for years. */

/** An address that means "this computer" on whatever device opens it. */
export function isLocal(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { hostname } = new URL(address);
  return /^(?:localhost|.*\.localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/iu.test(hostname);
}

/** "192.0.2.10:8792" becomes "http://192.0.2.10:8792". Null when it is not an address. */
export function cleanAddress(typed: string): string | null {
  const said = typed.trim();
  const full = /^https?:\/\//iu.test(said) ? said : `http://${said}`;
  return said && !/\s/u.test(said) && URL.canParse(full) ? new URL(full).origin : null;
}

export type Labelled = { kind: "item"; id: string; name: string; place: string | null } | { kind: "place"; name: string };

export const addressOf = (what: Labelled, base: string): string => (what.kind === "item" ? `${base}/go/${what.id}` : `${base}/stock?place=${encodeURIComponent(what.name)}`);
