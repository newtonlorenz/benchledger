/** Reading and changing the workshop from a component. */
import { useState } from "react";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import type { OpInput, OpName, OpOutput } from "@benchledger/core/contract";
import { inTheWay, useToast } from "../kit/toast.js";
import type { Next } from "../kit/toast.js";
import { ApiError, run, surely } from "./client.js";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The workshop is often on this computer or in this house, so "no internet" says nothing about it. Just ask.
      networkMode: "always",
      staleTime: 30_000,
      retry: (count, error) => count < 2 && error instanceof ApiError && (error.status === 0 || error.status >= 500),
      // Showing what we had beats a blank screen while it refreshes.
      placeholderData: (previous: unknown) => previous
    },
    mutations: { networkMode: "always" }
  }
});

/** Reads with a read operation and keeps the answer fresh as anyone changes things. */
export function useOp<N extends OpName>(op: N, input: OpInput<N>, options: { enabled?: boolean } = {}): UseQueryResult<OpOutput<N>, ApiError> {
  return useQuery<OpOutput<N>, ApiError>({
    queryKey: [op, input],
    queryFn: async ({ signal }) => (await run(op, input, { signal })).result,
    enabled: options.enabled ?? true
  });
}

export interface ActOptions<N extends OpName> {
  /** What to say when it worked. Left out, nothing is said. The toast offers undo. */
  said?: string | ((output: OpOutput<N>, input: OpInput<N>) => string | null);
  onDone?: (output: OpOutput<N>, input: OpInput<N>) => void;
  /** The one thing to do next, offered in the message: "Start v2", "Show". */
  next?: Next | ((output: OpOutput<N>, input: OpInput<N>) => Next | null);
  /** False when the change cannot be undone, or undo makes no sense. */
  undo?: boolean;
  /** This undoes something, so the message offers to do it again. */
  undone?: boolean;
}

/** Changes something, refreshes what is on screen, and says what happened with a way back. */
export function useAct<N extends OpName>(op: N, options: ActOptions<N> = {}): UseMutationResult<OpOutput<N>, ApiError, OpInput<N>> {
  const client = useQueryClient();
  const toast = useToast();
  const [save] = useState(surely);
  return useMutation<OpOutput<N>, ApiError, OpInput<N>>({
    mutationKey: [op],
    mutationFn: async (input) => {
      const { result, activity } = await save.run(op, input);
      save.settled();
      const news = typeof options.said === "function" ? options.said(result, input) : options.said;
      const next = typeof options.next === "function" ? options.next(result, input) : options.next;
      if (news) toast.show(news, { next, undone: options.undone, ...(options.undo === false || !activity ? {} : { undo: activity }) });
      return result;
    },
    onSuccess: (result, input) => options.onDone?.(result, input),
    onError: (error) => toast.show(error.message, { tone: "bad", next: inTheWay(error) }),
    onSettled: () => client.invalidateQueries()
  });
}
