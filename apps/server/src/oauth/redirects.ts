/** Where an app may be sent back to. Codes travel there, so this is strict on purpose. */

const MAX_LENGTH = 2000;
const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);

export const isLoopback = (uri: URL): boolean => uri.protocol === "http:" && LOOPBACK.has(uri.hostname);

/** https anywhere, or plain http to a program on the person's own computer. */
export function isAllowedRedirect(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_LENGTH || !/^[\x21-\x7e]+$/u.test(value) || !URL.canParse(value)) return false;
  const uri = new URL(value);
  if (value.includes("#") || value.includes("\\") || uri.username !== "" || uri.password !== "") return false;
  return uri.protocol === "https:" || isLoopback(uri);
}

/**
 * Compared letter by letter. The one exception is a program on this computer:
 * it takes whatever port is free, so only its port may differ (RFC 8252, 7.3).
 */
export function matchesRedirect(registered: string, requested: string): boolean {
  if (registered === requested) return true;
  if (!isAllowedRedirect(requested) || !isAllowedRedirect(registered)) return false;
  const [a, b] = [new URL(registered), new URL(requested)];
  return isLoopback(a) && isLoopback(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
}
