/** Whether this workshop is claimed, open or locked, and what this browser may do. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect } from "react";
import { ApiError } from "./client.js";

export interface ServerStatus {
  name: string;
  version: string;
  demo: boolean;
  access: { mode: "setup" | "open" | "password"; signedIn: boolean; needsSetupCode: boolean };
  /** True when others can reach it through the switch or the internet, so it cannot go without a password. */
  passwordRequired: boolean;
  minPasswordLength: number;
  publicUrl: string | null;
  /** Addresses a phone on the same network can use. Only when signed in. */
  lanUrls?: string[];
  /** How to let other computers in, when only this one gets in so far. `docker`: it runs in a container, where it cannot see that. */
  openUp?: { command: string; docker: boolean } | null;
  /** Whether the switch is on, and whether this browser may turn it: only at the computer itself. Null when BenchLedger was started with an address of its own or in Docker. */
  network?: { open: boolean; here: boolean } | null;
  maxUploadBytes?: number;
}

export function useStatus(): UseQueryResult<ServerStatus, ApiError> {
  const client = useQueryClient();
  useEffect(() => {
    const check = (): void => void client.invalidateQueries({ queryKey: ["status"] });
    window.addEventListener("benchledger:signed-out", check);
    return () => window.removeEventListener("benchledger:signed-out", check);
  }, [client]);
  return useQuery<ServerStatus, ApiError>({
    queryKey: ["status"],
    staleTime: 60_000,
    queryFn: async () => {
      const response = await fetch("/api/status", { credentials: "same-origin" }).catch(() => null);
      if (!response?.ok) throw new ApiError("The workshop cannot be reached. Check that BenchLedger is running and that you are on the same network.", "offline", response?.status ?? 0);
      return (await response.json()) as ServerStatus;
    }
  });
}
