/** Keys for assistants: making one, watching for its first use, giving it another name, and taking it away. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient, UseQueryResult } from "@tanstack/react-query";
import { send } from "../../api/client.js";
import type { ApiError } from "../../api/client.js";
import type { App } from "./apps.js";

export type Scope = "read" | "write";

/** What the server says about a connected assistant. The key itself is shown once and never listed. */
export interface Token {
  id: string;
  name: string;
  client: string;
  scope: Scope;
  /** oauth: it signed in from the internet instead of using a key. */
  via: "token" | "oauth";
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface Key {
  secret: string;
  token: Token;
}

/** What the assistant is called here, and what it may do. */
export interface Wish {
  name: string;
  scope: Scope;
}

/** Signing in is all an app from the internet has to do. A key proves nothing until something has used it. */
export const isConnected = (token: Token): boolean => token.via === "oauth" || token.lastUsedAt !== null;

const listTokens = async (): Promise<Token[]> => (await send<{ tokens: Token[] }>("/api/tokens")).result!.tokens;

/** Everything that may read or change the workshop. `watch` looks every two seconds, for the moment a new one gets in. */
export function useTokens(watch = false): UseQueryResult<Token[], ApiError> {
  return useQuery<Token[], ApiError>({ queryKey: ["tokens"], queryFn: listTokens, refetchInterval: watch ? 2000 : 60_000, staleTime: 1000 });
}

export async function rename(id: string, name: string): Promise<Token> {
  return (await send<{ token: Token }>(`/api/tokens/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) })).result!.token;
}

export async function revoke(id: string): Promise<void> {
  // Still sent when the page is on its way out.
  await send(`/api/tokens/${encodeURIComponent(id)}`, { method: "DELETE", keepalive: true });
}

export interface MyKey {
  key: Key | null;
  /** Makes a key. It takes the place of the one before, unless that is in use. `instead` is one from an earlier visit. */
  make(wish: Wish, instead?: string): Promise<void>;
  /** Gives it another name. The key stays the same. */
  call(name: string): Promise<void>;
  /** Somebody copied it or opened a link with it, so it has to keep working after this page closes. */
  taken(): void;
  /** The key before this one was copied, and no longer works. */
  replaced: boolean;
  /** Why the last one was not made, and the same attempt again. */
  failed: { error: Error; again: () => void } | null;
}

/** The key of the page that is open. One that was never copied is taken back on leaving, so looking around leaves nothing behind. */
export function useKey(app: App, wanted: boolean, first: Wish): MyKey {
  const client = useQueryClient();
  const [key, setKey] = useState<Key | null>(null);
  const [replaced, setReplaced] = useState(false);
  const [failed, setFailed] = useState<MyKey["failed"]>(null);
  const mine = useRef<{ id: string; copied: boolean } | null>(null);
  /** Counts what was asked for, because answers can come back in another order. */
  const asked = useRef(0);

  const make = useCallback(async (wish: Wish, instead?: string): Promise<void> => {
    const turn = ++asked.current;
    setFailed(null);
    // Somebody may have taken that one along, so it is not ours to drop without a word.
    if (instead) mine.current = { id: instead, copied: true };
    try {
      const { result } = await send<Key>("/api/tokens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...wish, client: app.id }) });
      const { id } = result!.token;
      if (turn !== asked.current) return await dropUnused(client, id);
      const before = mine.current;
      mine.current = { id, copied: false };
      setKey(result!);
      if (before?.copied) setReplaced(true);
      if (before) await dropUnused(client, before.id);
    } catch (error) {
      if (turn === asked.current) setFailed({ error: error as Error, again: () => void make(wish) });
    }
  }, [app, client]);
  const call = useCallback(async (name: string): Promise<void> => {
    if (!mine.current) return;
    setFailed(null);
    try {
      const token = await rename(mine.current.id, name);
      setKey((now) => now && { ...now, token });
      void client.invalidateQueries({ queryKey: ["tokens"] });
    } catch (error) {
      setFailed({ error: error as Error, again: () => void call(name) });
    }
  }, [client]);
  const taken = useCallback((): void => {
    if (mine.current) mine.current.copied = true;
    setReplaced(false);
  }, []);

  const missing = wanted && key === null;
  const latest = useRef(first);
  useEffect(() => {
    latest.current = first;
  });
  useEffect(() => {
    if (missing) void make(latest.current);
  }, [missing, make]);
  useEffect(() => {
    // Closing the window leaves no time to look first. A key nobody copied cannot be in use.
    const onHide = (event: PageTransitionEvent): void => {
      if (!event.persisted && mine.current && !mine.current.copied) revoke(mine.current.id).catch(() => undefined);
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      asked.current += 1;
      if (mine.current && !mine.current.copied) void dropUnused(client, mine.current.id);
    };
  }, [client]);
  return { key, make, call, taken, replaced, failed };
}

/** Removes a key nobody has used. One that is in use is never touched. */
async function dropUnused(client: QueryClient, id: string): Promise<void> {
  const isIt = (token: Token): boolean => token.id === id && token.lastUsedAt === null;
  client.setQueryData<Token[]>(["tokens"], (all) => all?.filter((token) => !isIt(token)));
  try {
    if ((await listTokens()).some(isIt)) await revoke(id);
  } catch {
    // It stays in the list as "Not used yet", with a way to remove it.
  }
  void client.invalidateQueries({ queryKey: ["tokens"] });
}
