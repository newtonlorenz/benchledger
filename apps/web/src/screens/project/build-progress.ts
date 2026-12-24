/**
 * Which steps are done. A press counts at once and is sent in the background, again and
 * again if the workshop cannot be reached: nobody with glue on their hands reads an error.
 */
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import type { ProjectDetail, Step } from "@benchledger/core/contract";
import { ApiError, run } from "../../api/client.js";
import { useToast } from "../../kit/index.js";

interface Mark {
  id: string;
  done: boolean;
}

export function useProgress(project: ProjectDetail): { steps: Step[]; mark: (id: string, done: boolean) => void; /** A press has not reached the workshop yet. */ unsaved: boolean } {
  const client = useQueryClient();
  const toast = useToast();
  const mutationKey = ["step done", project.id];
  const save = useMutation<unknown, ApiError, Mark>({
    mutationKey,
    // One after another, so the last press wins.
    scope: { id: mutationKey.join(" ") },
    networkMode: "always",
    mutationFn: (mark) => run("save_project", { project: project.id, steps: [mark] }),
    retry: (_, error) => error.status === 0 || error.status >= 500,
    retryDelay: (count) => Math.min(1000 * 2 ** count, 15_000),
    onError: (error) => toast.show(error.message, { tone: "bad" }),
    onSettled: () => client.invalidateQueries()
  });
  const waiting = useMutationState({ filters: { mutationKey, status: "pending" }, select: ({ state }) => ({ ...(state.variables as Mark), tried: state.failureCount }) });
  return {
    steps: project.steps.map((step) => ({ ...step, done: waiting.findLast((mark) => mark.id === step.id)?.done ?? step.done })),
    mark: (id, done) => save.mutate({ id, done }),
    unsaved: waiting.some((mark) => mark.tried > 0)
  };
}
