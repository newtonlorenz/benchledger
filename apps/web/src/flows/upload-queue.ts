/** Sends several files, two at a time, remembers how each one went, and keeps what was said about the pictures. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { BenchFile } from "@benchledger/core/contract";
import { run } from "../api/client.js";
import { upload } from "../api/upload.js";
import type { UploadPlace } from "../api/upload.js";
import { say, useToast } from "../kit/index.js";
import { keepEnding } from "../viewer/index.js";
import { withOwnName } from "./upload-incoming.js";

export interface Sending {
  key: number;
  file: File;
  /** Refused files are empty or too big, so trying again would not help. */
  state: "ready" | "sending" | "done" | "failed" | "refused";
  /** From 0 to 1. */
  share: number;
  saved: BenchFile | null;
  /** What a picture shows, as typed. That is its name from then on. */
  words: string;
  /** The words that went along with it. */
  told: string;
  problem: string | null;
}

const AT_ONCE = 2;

/** "Wiring before the lid goes on.jpg" instead of "IMG_4022.jpg". A slash would cut the name in two. */
const called = (words: string, file: File): string => keepEnding(words.replace(/\s*[/\\]\s*/gu, "-"), file.name);

/** "Photo", "2 photos", "3 files": one alone needs no number. */
export function countOf(list: readonly Pick<Sending, "file">[]): string {
  const what = list.every(({ file }) => file.type.startsWith("image/")) ? "photo" : "file";
  return list.length === 1 ? `${what.charAt(0).toUpperCase()}${what.slice(1)}` : say.plural(list.length, what);
}

const newestChange = async (): Promise<string | null> => {
  try {
    return (await run("list_activity", { limit: 1 })).result.activity[0]?.id ?? "A-0";
  } catch {
    return null;
  }
};

interface Change {
  id: string;
  file: string;
  added: boolean;
}

/** What was done to these files since then, newest first: added, named, moved. */
async function changesTo(files: readonly string[], since: string | null): Promise<Change[]> {
  if (since === null) return [];
  try {
    const { activity } = (await run("list_activity", { by: "people", limit: 100 })).result;
    const older = activity.findIndex(({ id }) => id === since);
    return activity.slice(0, older < 0 ? undefined : older).filter(({ undoable, refs }) => undoable && files.includes(refs[0]!)).map(({ id, op, refs }) => ({ id, file: refs[0]!, added: op === "add_file" }));
  } catch {
    return [];
  }
}

export function useUploads({ maxBytes, placeName, slug }: { maxBytes: number | undefined; placeName: string; slug: string | undefined }) {
  const [list, setList] = useState<Sending[]>([]);
  const client = useQueryClient();
  const toast = useToast();
  // The work goes on after the dialog is closed, so it reads from here instead of from the screen.
  const work = useRef({ list: [] as Sending[], running: 0, next: 1, open: true, place: null as UploadPlace | null, placeName, slug, before: null as Promise<string | null> | null });
  Object.assign(work.current, { placeName, slug });

  const api = useMemo(() => {
    const { current } = work;
    const update = (key: number, change: Partial<Sending>): void => {
      current.list = current.list.map((entry) => (entry.key === key ? { ...entry, ...change } : entry));
      setList(current.list);
    };
    const settle = (): void => {
      void client.invalidateQueries();
      if (!current.open && current.running === 0 && !current.list.some((entry) => entry.state === "ready")) void finish();
    };
    /** Closed, and everything has arrived: the pictures get their words, and it says where everything went. */
    const finish = async (): Promise<void> => {
      const [done, failed] = ["done", "failed"].map((state) => current.list.filter((entry) => entry.state === state));
      const problems = failed!.length ? [`${failed!.map((entry) => entry.file.name).join(", ")} could not be added. ${failed![0]!.problem}`] : [];
      for (const { file, saved, words, told } of done!) {
        const said = words.trim();
        if (!said || said === told) continue;
        try {
          await run("save_file", { file: saved!.id, name: called(said, file) });
          void client.invalidateQueries();
        } catch (error) {
          problems.push(`"${said}" was not kept. ${(error as Error).message}`);
        }
      }
      if (problems.length) return toast.show(problems.join(" "), { tone: "bad" });
      if (!done!.length) return;
      const href = done!.length > 1 && current.slug ? `/projects/${current.slug}/files` : `/go/${done![0]!.saved!.id}`;
      const changes = await changesTo(done!.map(({ saved }) => saved!.id), await current.before);
      toast.show(`${countOf(done!)} added to ${current.placeName}`, {
        ...(changes.length > 1 ? { undo: () => void takeBack(changes, countOf(done!)) } : changes[0] ? { undo: changes[0].id } : {}),
        next: { label: "Show", href }
      });
    };
    /** Adding something cannot be undone once it has a new name, so what was added is removed. */
    const takeBack = async (changes: readonly Change[], what: string): Promise<void> => {
      const added = new Set(changes.filter((change) => change.added).map(({ file }) => file));
      const back: (string | null)[] = [];
      try {
        for (const id of added) back.push((await run("remove", { id })).activity);
        for (const { id, file } of changes) if (!added.has(file)) back.push((await run("undo", { activity: id })).activity);
        toast.show(`Undone: ${what} added`, { undone: true, undo: () => void turn(back.toReversed(), what, false) });
      } catch (error) {
        toast.show((error as Error).message, { tone: "bad" });
      }
      void client.invalidateQueries();
    };
    /** Takes back what was taken back, newest first, and so on. */
    const turn = async (activities: readonly (string | null)[], what: string, undone: boolean): Promise<void> => {
      const back: (string | null)[] = [];
      try {
        for (const id of activities) if (id) back.push((await run("undo", { activity: id })).activity);
        toast.show(`${undone ? "Undone" : "Done again"}: ${what} added`, { undone, undo: () => void turn(back.toReversed(), what, !undone) });
      } catch (error) {
        toast.show((error as Error).message, { tone: "bad" });
      }
      void client.invalidateQueries();
    };
    const send = async (entry: Sending, place: UploadPlace): Promise<void> => {
      current.running += 1;
      update(entry.key, { state: "sending", share: 0, problem: null });
      try {
        await (current.before ??= newestChange());
        const told = entry.words.trim();
        // Two photos may well show "Wiring". The second is one more picture, not a new edition that hides the first.
        const [sent, to]: [File, UploadPlace] = told ? [new File([entry.file], called(told, entry.file), { type: entry.file.type }), { ...place, another: true }] : [entry.file, place];
        const saved = await upload(sent, to, (share) => update(entry.key, { share }));
        update(entry.key, { state: "done", share: 1, saved, told });
      } catch (error) {
        update(entry.key, { state: "failed", problem: (error as Error).message.replace(entry.file.name, "This file") });
      }
      current.running -= 1;
      pump();
      settle();
    };
    const pump = (): void => {
      if (!current.place) return;
      for (const entry of current.list) {
        if (current.running >= AT_ONCE) return;
        if (entry.state === "ready") void send(entry, current.place);
      }
    };
    return {
      add(files: readonly File[]): void {
        const taken = new Set(current.list.map((entry) => entry.file.name));
        for (const given of files) {
          const file = withOwnName(given, new Date(), taken);
          taken.add(file.name);
          const tooBig = maxBytes !== undefined && file.size > maxBytes;
          const problem = tooBig ? `This is ${say.fileSize(file.size)}. Files can be up to ${say.fileSize(maxBytes)}.` : file.size === 0 ? "This file is empty." : null;
          current.list = [...current.list, { key: current.next++, file, state: problem ? "refused" : "ready", share: 0, saved: null, words: "", told: "", problem }];
        }
        setList(current.list);
        pump();
      },
      /** Sends what is waiting, and from now on everything that is added. */
      start(place: UploadPlace): void {
        current.place = place;
        pump();
      },
      retry(key: number): void {
        update(key, { state: "ready" });
        pump();
      },
      describe: (key: number, words: string): void => update(key, { words }),
      /** Goes on without anybody looking, or comes back. */
      watched(open: boolean): void {
        current.open = open;
        if (!open && current.list.length > 0) settle();
      },
      leaveOut(key: number): void {
        current.list = current.list.filter((entry) => entry.key !== key);
        setList(current.list);
      }
    };
  }, [client, toast, maxBytes]);

  const { watched } = api;
  useEffect(() => {
    watched(true);
    return () => watched(false);
  }, [watched]);

  const replace = useCallback((saved: BenchFile): void => {
    work.current.list = work.current.list.map((entry) => (entry.saved?.id === saved.id ? { ...entry, saved } : entry));
    setList(work.current.list);
  }, []);
  return { list, ...api, replace };
}
