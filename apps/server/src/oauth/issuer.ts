/** Signing in through the browser is only safe over https, so it exists only when the public address is https. */
import type { ServerConfig } from "../config.js";

export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource/mcp";

/** The exact text apps compare: an origin, with no slash at the end. */
export function oauthIssuer(config: Pick<ServerConfig, "publicBaseUrl">): string | null {
  const { publicBaseUrl } = config;
  return publicBaseUrl !== null && URL.canParse(publicBaseUrl) && new URL(publicBaseUrl).protocol === "https:" ? new URL(publicBaseUrl).origin : null;
}
