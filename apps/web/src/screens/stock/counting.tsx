/** One thing at a time, with a number as large as the screen allows. Made for the thumb of the hand that is not in the drawer. */
import { useId, useRef, useState } from "react";
import { Delete } from "lucide-react";
import type { Item, Level } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { LAST_PLACE, remember } from "../../flows/stock-remember.js";
import { readAmount } from "../../flows/stock-units.js";
import { Button, ButtonLink, Empty, Page, Panel, Tape, say } from "../../kit/index.js";
import { Picture } from "./picture.js";
import { asksIfLow, outcome, queueFor, sayOutcome, stillLow, titleOf } from "./round.js";
import type { Answer, Round } from "./round.js";
import { useMedia } from "./use-stock.js";
import css from "./counting.module.css";

const BACK = { href: "/stock/count", label: "Count stock" };
const BEFORE: Record<Level, string> = { plenty: "There was plenty.", low: "It was running low.", out: "None were left." };

/** "It should be 134 pcs. Last counted 20 Nov." */
function expected(item: Item): string {
  if (item.quantity === null) return item.level ? BEFORE[item.level] : "";
  const should = item.quantity === 0 ? "There should be none left." : `It should be ${item.confidence === "estimated" ? "about " : ""}${say.amount(item.quantity, item.unit)}.`;
  return `${should} ${item.countedAt ? `Last counted ${say.ago(item.countedAt)}.` : "Nobody has counted it yet."}`;
}

export function Counting({ round, items }: { round: Round; items: readonly Item[] }) {
  // The order is fixed when the round begins. Numbers saved on the way must not shuffle it.
  const [queue, setQueue] = useState(() => queueFor(items, round, Date.now()));
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(new Map());
  const item = queue[at];
  const title = titleOf(round);
  if (queue.length === 0) return <Page title={title} back={BACK}><Panel><Empty title="Nothing to count here" action={<ButtonLink href="/stock/count">Pick another place</ButtonLink>}>Everything here has a fresh number.</Empty></Panel></Page>;
  if (!item) return (
    <Finished
      title={title} round={round} queue={queue} answers={answers}
      onSkipped={(skipped) => {
        setQueue(skipped);
        setAnswers(new Map());
        setAt(0);
      }}
    />
  );
  const before = queue[at - 1];
  return (
    <Page title={title} back={BACK}>
      <div className={css.count}>
        <div className={css.progress}><progress value={at} max={queue.length} aria-label="Done so far" /><span>{at + 1} of {queue.length}</span></div>
        <One
          key={item.id} item={item} given={answers.get(item.id)} showPlace={!("place" in round)}
          onDone={(answer) => {
            setAnswers((now) => new Map(now).set(item.id, answer));
            setAt(at + 1);
          }}
        />
        {before && <Button look="quiet" size="small" className={css.back!} onClick={() => setAt(at - 1)}>Back to {before.name}</Button>}
      </div>
    </Page>
  );
}

function One({ item, given, showPlace, onDone }: { item: Item; given: Answer | undefined; showPlace: boolean; onDone: (answer: Answer) => void }) {
  const thumb = useMedia("(pointer: coarse)");
  const [text, setText] = useState(given && given !== "skipped" && "count" in given ? String(given.count) : "");
  const [tried, setTried] = useState(false);
  /** The number typed for something that was low. A number alone would say it no longer is. */
  const [asking, setAsking] = useState<number | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const answer = useRef<Answer>("skipped");
  const name = useId();
  // The next thing appears only once this number is safe. If saving fails, it stays on screen.
  const save = useAct("save_stock", { onDone: () => onDone(answer.current) });
  const give = (next: Exclude<Answer, "skipped">): void => {
    answer.current = next;
    save.mutate({ items: [{ item: item.id, ...next, reason: "Stocktake" }] });
  };
  const amount = readAmount(text, item.unit);
  const press = (key: string): void => {
    setText((now) => (key === "back" ? now.slice(0, -1) : key === "." && now.includes(".") ? now : `${now}${key}`.slice(0, 9)));
    field.current?.focus();
  };
  const thing = (
    <div className={css.thing}>
      <Picture item={item} />
      <div>
        <h2 id={name} title={item.name} data-long={item.name.length > 48 || undefined}>{item.name}</h2>
        {showPlace && <p>{item.location ? <Tape>{item.location}</Tape> : "No place yet"}</p>}
        <small>{[item.brand, item.model].filter(Boolean).join(" ")}</small>
      </div>
    </div>
  );
  if (asking !== null) return (
    <div className={css.one}>
      {thing}
      <p className={css.asks}>{say.amount(asking, item.unit)}. Still low?</p>
      <Button look="main" size="large" wide autoFocus busy={save.isPending} onClick={() => give({ count: asking, lowAt: stillLow(asking, item.unit) })}>Yes, still low</Button>
      <Button size="large" wide busy={save.isPending} onClick={() => give({ count: asking })}>No, that is enough</Button>
    </div>
  );
  return (
    <form
      className={css.one}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (amount === null || save.isPending) return;
        if (amount > 0 && asksIfLow(item)) setAsking(amount);
        else give({ count: amount });
      }}
    >
      {thing}
      <label className={css.number}>
        <span>{expected(item)} <b>How many are there?</b></span>
        <span className={css.field}>
          <input
            ref={field} type="text" inputMode={thumb ? "none" : "decimal"} autoComplete="off" enterKeyHint="next" autoFocus aria-describedby={name} aria-invalid={tried && amount === null ? true : undefined}
            value={text} size={Math.max(2, text.length)} onChange={(event) => setText(event.target.value)}
          />
          <i>{item.unit}</i>
        </span>
      </label>
      <div className={css.quick}>
        {item.quantity !== null && item.quantity > 0 && <Button busy={save.isPending} onClick={() => give({ count: item.quantity! })}>Still {say.amount(item.quantity, item.unit)}</Button>}
        {item.level === "low" && <Button busy={save.isPending} onClick={() => give({ level: "low" })}>Still low</Button>}
        {item.quantity === null && <Button busy={save.isPending} onClick={() => give({ level: "plenty" })}>{item.level === "plenty" ? "Still plenty" : "Plenty"}</Button>}
        <Button busy={save.isPending} onClick={() => give({ count: 0 })}>None left</Button>
        <Button look="quiet" onClick={() => onDone("skipped")}>Skip</Button>
      </div>
      {thumb && (
        <div className={css.keys} role="group" aria-label="Numbers">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0"].map((key) => <button key={key} type="button" onPointerDown={(event) => event.preventDefault()} onClick={() => press(key)}>{key}</button>)}
          <button type="button" aria-label="Delete the last digit" onPointerDown={(event) => event.preventDefault()} onClick={() => press("back")}><Delete aria-hidden /></button>
        </div>
      )}
      <Button type="submit" look="main" size="large" wide busy={save.isPending} disabled={!text}>Save</Button>
    </form>
  );
}

function Finished({ title, round, queue, answers, onSkipped }: { title: string; round: Round; queue: readonly Item[]; answers: ReadonlyMap<string, Answer>; onSkipped: (skipped: Item[]) => void }) {
  const flow = useFlow();
  const found = outcome(queue, answers);
  const { skipped, changed, fresh } = found;
  return (
    <Page title={found.counted ? `${title}: done` : title} back={BACK} line={sayOutcome(found)}>
      {changed.length + fresh.length + skipped.length > 0 && (
        <Panel>
          <ul className={css.results}>
            {changed.map(({ item, now }) => <li key={item.id}><span>{item.name}</span><s>{say.amount(item.quantity!, item.unit)}</s><b>{say.amount(now, item.unit)}</b></li>)}
            {fresh.map(({ item, now }) => <li key={item.id}><span>{item.name}</span><b>{say.amount(now, item.unit)}</b></li>)}
            {skipped.map((item) => <li key={item.id}><span>{item.name}</span><i>Skipped</i></li>)}
          </ul>
        </Panel>
      )}
      <div className={css.next}>
        <ButtonLink look="main" href="/stock/count">Pick another place</ButtonLink>
        {skipped.length > 0 && <Button onClick={() => onSkipped(skipped)}>{skipped.length === 1 ? "Count the one you skipped" : `Count the ${skipped.length} you skipped`}</Button>}
        {"place" in round && (
          <Button
            onClick={() => {
              remember(LAST_PLACE, round.place);
              flow.open("stock");
            }}
          >
            Add something that was not listed
          </Button>
        )}
        <ButtonLink look="quiet" href={"place" in round ? `/stock/labels?places=${encodeURIComponent(round.place)}` : "/stock"}>{"place" in round ? "Print a label" : "Back to stock"}</ButtonLink>
      </div>
    </Page>
  );
}
