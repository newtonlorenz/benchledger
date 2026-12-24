/** Adds photos and files: taken, chosen, pasted or dropped. Once it is clear where they go, they are sent at once. */
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useAct } from "../api/hooks.js";
import { useStatus } from "../api/status.js";
import { Button, Dialog, cx, say } from "../kit/index.js";
import type { FlowComponent, FlowProps } from "./index.js";
import { useIncomingFiles } from "./upload-incoming.js";
import { PickButtons, onTouch } from "./upload-pick.js";
import { PlacePicker, isSettled, toMove, toUpload, usePlaces } from "./upload-place.js";
import type { Place } from "./upload-place.js";
import { countOf, useUploads } from "./upload-queue.js";
import type { Sending } from "./upload-queue.js";
import { UploadRow } from "./upload-row.js";
import css from "./upload.module.css";

const UploadFlow: FlowComponent<"upload"> = ({ projectId, versionId, itemId, runId, files, want, onClose }) => {
  const [address] = useLocation();
  // Opened on the page of a project, there is nothing to ask: that is where they go.
  const here = /^\/projects\/([^/]+)/u.exec(address)?.[1];
  const [place, setPlace] = useState<Place>(() => startAt({ projectId: projectId ?? here, versionId, itemId, runId }));
  // Everywhere else the question comes with a guess filled in.
  const [sure, setSure] = useState(() => isSettled(place));
  const [asking, setAsking] = useState(!sure);
  const [problem, setProblem] = useState<string | null>(null);
  const places = usePlaces(place);
  const { data: status } = useStatus();
  const { list, add, start, retry, leaveOut, describe, replace } = useUploads({ maxBytes: status?.maxUploadBytes, placeName: places.name, slug: places.project?.slug });
  const move = useAct("save_file", { onDone: ({ file }) => replace(file) });

  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    if (sure) start(toUpload(place));
    if (files?.length) add(files);
  }, [add, start, files, place, sure]);

  const likely = places.lists.project[0]?.id ?? "";
  const touched = useRef(false);
  useEffect(() => {
    if (!sure && !touched.current && likely) setPlace((now) => (now.project ? now : { ...now, project: likely }));
  }, [sure, likely]);

  const change = (next: Place): void => {
    touched.current = true;
    setProblem(null);
    setPlace(next);
    if (!sure || !isSettled(next)) return;
    start(toUpload(next));
    for (const { saved } of list) if (saved) move.mutate({ file: saved.id, ...toMove(next, places.lists.run) });
  };
  const send = (): void => {
    if (!isSettled(place)) return setProblem({ project: "Choose a project first.", item: "Choose an item first.", run: "Choose a print or job first." }[place.kind]);
    setSure(true);
    setAsking(false);
    start(toUpload(place));
    setLeaving(true);
  };
  const over = useIncomingFiles(add);

  const waiting = list.filter((entry) => entry.state === "ready");
  const some = list.length > 0;
  const busy = sure && list.some(({ state }) => state === "ready" || state === "sending");
  // The main button closes this once everything has arrived. A photo that failed is nowhere else, so then it stays.
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving || busy) return;
    if (list.every(({ state }) => state === "done")) onClose();
    else setLeaving(false);
  }, [leaving, busy, list, onClose]);
  return (
    <Dialog
      open onClose={onClose} title="Add a photo or file" keepOpen={!sure && some} onSubmit={!sure ? send : busy ? () => setLeaving(true) : onClose}
      intro={sure ? <Where name={places.name} list={list} {...(asking ? {} : { onChange: () => setAsking(true) })} /> : undefined}
      actions={some && <Button look="main" type="submit" busy={leaving} disabled={!sure && waiting.length === 0}>{sure ? "Done" : waiting.length > 0 ? `Add ${countOf(waiting).toLowerCase()}` : "Add"}</Button>}
    >
      <div className={css.upload}>
        {some && <ul className={css.list}>{list.map((entry, at) => <UploadRow key={entry.key} entry={entry} first={at === 0} onDescribe={(words) => describe(entry.key, words)} onRetry={() => retry(entry.key)} onLeaveOut={() => leaveOut(entry.key)} onClose={onClose} />)}</ul>}
        <div className={cx(css.pick, some && css.more, over && css.over)}>
          {!some && !onTouch() && <p className={css.hint}>{over ? "Let go to add them" : "Drop files here, or paste a picture"}</p>}
          <div className={css.ways}><PickButtons look={some ? "plain" : "main"} more={some} file={want === "file" && !files?.length} onFiles={add} /></div>
        </div>
        {asking && (some || sure) && <PlacePicker place={place} places={places} problem={problem} onChange={change} />}
      </div>
    </Dialog>
  );
};
export default UploadFlow;

function startAt({ projectId = "", versionId = "", itemId = "", runId = "" }: Pick<FlowProps["upload"], "projectId" | "versionId" | "itemId" | "runId">): Place {
  return { kind: runId ? "run" : itemId ? "item" : "project", project: projectId, version: versionId, item: itemId, run: runId };
}

/** Where they go and how far along they are, in one sentence. */
function Where({ name, list, onChange }: { name: string; list: readonly Sending[]; onChange?: () => void }) {
  const [done, failed] = [["done"], ["failed", "refused"]].map((states) => list.filter((entry) => states.includes(entry.state)));
  const busy = list.some((entry) => entry.state === "ready" || entry.state === "sending");
  const said = busy ? (list.length > 1 ? `${done!.length} of ${list.length} added to` : "Adding it to") : done!.length === 0 ? "Goes to" : `${countOf(done!)} added to`;
  return (
    <span className={css.where}>
      <span role="status">{said} <b>{name}</b>.</span>
      {!busy && onChange && <button type="button" onClick={onChange}>Put it somewhere else</button>}
      {failed!.length > 0 && !busy && <span role="status">{say.plural(failed!.length, "file")} could not be added.</span>}
    </span>
  );
}
