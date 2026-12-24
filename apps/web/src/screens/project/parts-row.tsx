/** One line of the parts list: what, how many, where it is, and the quickest way to settle it. */
import { useState } from "react";
import { Link } from "wouter";
import { ArrowLeftRight, Check, ExternalLink, Hammer, Hash, PackageCheck, PackageOpen, Pencil, Search, ShoppingCart, Trash2 } from "lucide-react";
import type { ItemBrief, Need, ProjectDetail } from "@benchledger/core/contract";
import { Button, ButtonLink, Menu, NeedMark, Tape, TextField, cx, say } from "../../kit/index.js";
import marks from "../bench/marked.module.css";
import { bestOffer } from "../shopping/purchases.js";
import type { Priced } from "../shopping/purchases.js";
import { useShown } from "./notes-menu.js";
import { readAmount } from "../../flows/stock-units.js";
import { Maybe } from "./parts-maybe.js";
import { canSetAside, decisionOf, eachOf, isSetAside, itemFor, jobOf, namesOf, orderFor, reasonOf, standsIn, unitsDiffer } from "./parts-sense.js";
import { Decide } from "./decide.js";
import type { PartHelp } from "./parts-help.js";
import css from "./parts-row.module.css";

export interface RowProps {
  need: Need;
  help: PartHelp;
  project: ProjectDetail;
  href: string;
  /** The one an address names, for somebody who came from a link. */
  marked: boolean;
  onEdit: () => void;
  /** Opens the search in the stock for it. */
  onFind: () => void;
}

export function PartRow({ need, help, project, href, marked, onEdit, onFind }: RowProps) {
  const row = useShown<HTMLLIElement>(marked);
  const [counting, setCounting] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [asking, setAsking] = useState(false);
  const job = jobOf(need);
  const item = itemFor(need);
  const { name, listed } = namesOf(need, standsIn(need) ? need.item : item);
  const decided = decisionOf(need, name);
  // Nobody ends up with two entries for one thing because the names differ a little.
  const have = (): void => (need.maybe && !item ? setAsking(true) : help.have(need));
  const busy = help.busy === need.id;
  const into = project.currentVersion?.label ?? "this version";
  const order = need.state === "ordered" ? orderFor(need, project.orders) : undefined;
  const offer = need.state === "buy" ? bestOffer(need.offers, need.short) : null;
  const choices = need.state === "decide" ? [need.item, ...need.alternatives].filter((one) => one !== null) : [];
  const settled = need.state === "have" && !standsIn(need);
  // That the project is finished stands above the list. A tick or a place would say that the part lies on a shelf.
  const builtIn = settled && project.stage === "done";
  return (
    <li ref={row} className={cx(css.row, marked && marks.marked)} aria-current={marked || undefined} data-job={job} data-settled={settled || undefined}>
      <span className={css.amount}>{job !== "tools" && say.amount(need.quantity, need.unit)}</span>
      <div className={css.text}>
        <h3>
          <Link href={href} className={css.name} onClick={(event) => { event.preventDefault(); onEdit(); }}>{name}</Link>
          {listed && <> <small>for {listed}</small></>}
          {need.optional && <> <small>Optional</small></>}
          {need.reusable && (job !== "tools" || need.quantity !== 1) && <> <small>{job === "tools" ? say.amount(need.quantity, need.unit) : "Tool"}</small></>}
        </h3>
        {need.spec && <p className={css.spec}>{need.spec}</p>}
        {decided && <p className={css.spec}>Decided: {decided}</p>}
        {need.note && <p className={css.spec}>{need.note}</p>}
      </div>
      {!builtIn && (
        <div className={css.about}>
          <p className={css.reason}>
            <NeedMark state={need.state} quiet />
            <span>{standsIn(need) && item ? `Use ${item.name} instead: ` : ""}{reasonOf(need)}{isSetAside(need) && need.state === "have" ? `, reserved for ${project.name}` : ""}</span>
          </p>
          {item?.location && need.state !== "decide" && <span className={css.place}><Tape>{item.location}</Tape></span>}
        </div>
      )}
      {need.maybe && (
        <div className={css.maybe}>
          <Maybe item={need.maybe}>
            {/* A new button each time, so that the focus moves here when "I have it" goes away. */}
            <Button key={String(asking)} busy={busy} autoFocus={asking} onClick={() => help.use(need, need.maybe!)} aria-label={`Yes, use ${need.maybe.name} for ${need.name}`}>Yes, use it</Button>
            {asking && <Button busy={busy} onClick={() => help.have(need)} aria-label={`No, I have another ${need.name}`}>No, I have another one</Button>}
          </Maybe>
        </div>
      )}
      <div className={css.actions}>
        {asking ? null : counting ? (
          <Count need={need} item={item} busy={busy} onDone={() => setCounting(false)} onSave={(count) => help.count(need, count)} />
        ) : need.state === "decide" ? (
          <>
            {choices.length > 0 && <Choices items={choices} busy={busy} onUse={(one) => help.use(need, one)} />}
            {(choices.length === 0 || answering) && <Decide name={need.name} question={need.undecided} busy={busy} focus={answering || marked} inWords={answering} onSave={(words) => help.answer(need, words)} looks={{ form: css.form, buttons: css.decide }} />}
          </>
        ) : need.state === "buy" ? (
          <>
            {offer && <OfferLink {...offer} name={need.name} />}
            {need.wentInto && <Button busy={busy} onClick={() => help.move(need)} aria-label={`Move it to ${into}: ${need.name}`}>Move it to {into}</Button>}
            <Button busy={busy} icon={<Check />} onClick={have} aria-label={`I have it: ${need.name}`}>I have it</Button>
            {!need.wentInto && !need.reusable && <Button busy={busy} icon={<Hammer />} onClick={() => help.make(need, true)} aria-label={`I make it myself: ${need.name}`}>I make it myself</Button>}
          </>
        ) : need.state === "make" ? (
          <Button busy={busy} icon={<Check />} onClick={() => help.have(need)} aria-label={`It is made: ${need.name}`}>It is made</Button>
        ) : unitsDiffer(need) && item ? (
          <Each need={need} item={item} busy={busy} onSave={(amount) => help.each(need, amount)} />
        ) : need.state === "check" ? (
          <>
            <Button busy={busy} icon={<Check />} onClick={() => help.have(need)} aria-label={`I have it: ${need.name}`}>I have it</Button>
            <Button icon={<Hash />} onClick={() => setCounting(true)} aria-label={`Count ${need.name}`}>Count</Button>
          </>
        ) : order ? (
          <ButtonLink href={`/shopping/${order.id}`} look="quiet" className={css.order!}>{order.supplier}{order.expectedAt ? `, ${say.due(order.expectedAt)}` : ""}</ButtonLink>
        ) : standsIn(need) && item ? (
          <Button busy={busy} onClick={() => help.use(need, item)} aria-label={`Use ${item.name} for ${need.name}`}>Use it</Button>
        ) : null}
      </div>
      <Menu
        label={`More for ${need.name}`}
        items={[
          !item && need.state !== "decide" && { label: "Find it in stock", icon: <Search />, onSelect: onFind },
          { label: "Edit", icon: <Pencil />, onSelect: onEdit },
          project.stage !== "done" && canSetAside(need) && (isSetAside(need) ? { label: "Let others use it", icon: <PackageOpen />, onSelect: () => help.hold([need], false) } : { label: "Reserve for this project", icon: <PackageCheck />, onSelect: () => help.hold([need], true) }),
          choices.length > 0 && !answering && { label: "Answer in words", icon: <Pencil />, onSelect: () => setAnswering(true) },
          need.make && need.state !== "have" && { label: "Buy it instead", icon: <ShoppingCart />, onSelect: () => help.make(need, false) },
          need.state !== "decide" && !counting && !unitsDiffer(need) && (item !== null || !need.maybe) && { label: "Count what is there", icon: <Hash />, onSelect: () => setCounting(true) },
          ...(need.state === "decide" ? [] : need.alternatives.filter((one) => one.id !== need.item?.id).slice(0, 5).map((one) => ({ label: `Use ${one.name}`, icon: <ArrowLeftRight />, onSelect: () => help.use(need, one) }))),
          { label: "Remove", icon: <Trash2 />, onSelect: () => help.remove(need) }
        ]}
      />
    </li>
  );
}

/** The same shop and the same price as on the shopping list. */
function OfferLink({ offer, price, name }: Priced & { name: string }) {
  const words = `${offer.supplier}${price === null ? "" : `, ${say.money(price, offer.currency)}`}`;
  return offer.url ? <ButtonLink href={offer.url} target="_blank" rel="noreferrer noopener" icon={<ExternalLink />} aria-label={`Open ${name} at ${words}`}>{words}</ButtonLink> : <span className={css.offer}>{words}</span>;
}

/** "15 g each": the list counts pieces and the shelf counts grams. One number settles it. */
function Each({ need, item, busy, onSave }: { need: Need; item: ItemBrief; busy: boolean; onSave: (amount: number) => void }) {
  const { question, unit, written } = eachOf(need, item);
  const [text, setText] = useState(written === null ? "" : String(written));
  const amount = readAmount(text, unit);
  return (
    <form className={cx(css.form, css.each)} onSubmit={(event) => { event.preventDefault(); if (amount) onSave(amount); }}>
      <TextField label={question} inputMode="decimal" after={unit} value={text} onChange={(event) => setText(event.target.value)} />
      <Button type="submit" busy={busy} disabled={!amount}>Save</Button>
    </form>
  );
}

/** Stock items that would do, side by side with how many there are and where. */
function Choices({ items, busy, onUse }: { items: readonly ItemBrief[]; busy: boolean; onUse: (item: ItemBrief) => void }) {
  return (
    <ul className={css.choices}>
      {items.map((item) => (
        <li key={item.id}>
          <b>{item.name}</b>
          <small>{say.stock(item)}</small>
          <span>{item.location && <Tape size="small">{item.location}</Tape>}</span>
          <Button busy={busy} onClick={() => onUse(item)} aria-label={`Use ${item.name}`}>Use this</Button>
        </li>
      ))}
    </ul>
  );
}

function Count({ need, item, busy, onSave, onDone }: { need: Need; item: ItemBrief | null; busy: boolean; onSave: (count: number) => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const count = readAmount(text, item?.unit ?? need.unit);
  return (
    <form
      className={css.form} onKeyDown={(event) => event.key === "Escape" && onDone()}
      onSubmit={(event) => {
        event.preventDefault();
        if (count === null) return;
        onSave(count);
        onDone();
      }}
    >
      <TextField label={`How many ${need.name} are there?`} hideLabel placeholder="How many?" inputMode="decimal" after={item?.unit ?? need.unit} value={text} onChange={(event) => setText(event.target.value)} autoFocus />
      <Button type="submit" busy={busy} disabled={count === null}>Save</Button>
    </form>
  );
}
