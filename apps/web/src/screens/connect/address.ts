/** Which address an assistant or a phone should use to reach this workshop. */
import type { ServerStatus } from "../../api/status.js";

export interface Addresses {
  /** Works from this computer, because this page came from it. */
  here: string;
  /** Work from other devices, best one first. Empty when nothing but this computer can reach the workshop. */
  elsewhere: string[];
  /** Works from the internet, for assistants that run on somebody else's servers. */
  web: string | null;
}

/** 127.0.0.1 and friends mean "the computer you are on", so another device cannot use them. */
export function onlyThisComputer(address: string): boolean {
  const { hostname } = new URL(address);
  return hostname === "localhost" || hostname === "[::1]" || hostname.endsWith(".localhost") || /^127\./u.test(hostname);
}

export function addressesOf(status: Pick<ServerStatus, "publicUrl" | "passwordRequired" | "lanUrls">, origin = window.location.origin): Addresses {
  const { publicUrl } = status;
  // The server only insists on a password when strangers could reach the public address.
  const web = publicUrl?.startsWith("https:") && status.passwordRequired ? publicUrl : null;
  if (!onlyThisComputer(origin)) return { here: origin, elsewhere: [origin], web };
  return { here: origin, elsewhere: [...(publicUrl && !onlyThisComputer(publicUrl) ? [publicUrl] : []), ...(status.lanUrls ?? [])], web };
}
