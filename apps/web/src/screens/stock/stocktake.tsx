/** Walking round the shop: pick a place, then one thing at a time. This is how the numbers become trustworthy. */
import { useMemo } from "react";
import { Check, ClipboardCheck, Plus } from "lucide-react";
import { Link, useSearchParams } from "wouter";
import { useNow } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { Button, Empty, Page, Panel, Problem, Tape, Waiting, say } from "../../kit/index.js";
import { Counting } from "./counting.js";
import { group } from "./find.js";
import { freshness, isCountable, isOldCount, readRound, titleOf, uncounted } from "./round.js";
import { useStock } from "./use-stock.js";
import css from "./stocktake.module.css";

const BACK = { href: "/stock", label: "Stock" };

export function Stocktake() {
  const [params] = useSearchParams();
  const { items, loaded, error, retry } = useStock();
  const round = useMemo(() => readRound(params), [params]);
  if (!loaded) return <Page title="Count stock" back={BACK}>{error ? <Problem error={error} onRetry={retry} /> : <Waiting rows={6} />}</Page>;
  return round ? <Counting key={params.toString()} round={round} items={items} /> : <Choose />;
}

function Choose() {
  const { items } = useStock();
  const flow = useFlow();
  const now = useNow(60_000);
  const countable = items.filter(isCountable);
  const { guesses, without } = uncounted(countable);
  const old = countable.filter((item) => isOldCount(item, now)).length;
  const places = group(countable.filter((item) => item.location), "place");
  if (countable.length === 0) {
    return (
      <Page title="Count stock" back={BACK}>
        <Panel><Empty title="Nothing to count yet" action={<Button look="main" icon={<Plus aria-hidden />} onClick={() => flow.open("stock")}>Add stock</Button>}>Add what you own first. Then walk past it with your phone and type what you see.</Empty></Panel>
      </Page>
    );
  }
  return (
    <Page title="Count stock" back={BACK} line="Pick a place, walk over and type what you see. Each number is saved at once.">
      <ul className={css.rounds}>
        {guesses + without > 0 && <Start href="/stock/count?round=never" title={titleOf({ kind: "never" })} text={[guesses && `${guesses} ${guesses === 1 ? "is" : "are"} only a guess`, without && `${without} ${without === 1 ? "has" : "have"} no number`].filter(Boolean).join(", ")} />}
        {old > 0 && <Start href="/stock/count?round=old" title={titleOf({ kind: "old" })} text={`${say.plural(old, "thing")} counted more than three months ago`} />}
        <Start href="/stock/count?round=all" title={titleOf({ kind: "all" })} text={`All ${say.plural(countable.length, "thing")}, place by place`} />
      </ul>
      {places.length > 0 && (
        <section className={css.places} aria-labelledby="count-places">
          <h2 id="count-places">Or one place</h2>
          <ul>
            {places.map((place) => {
              const { text, done } = freshness(place.items, now);
              return (
                <li key={place.key}>
                  <Link href={`/stock/count?place=${encodeURIComponent(place.title!)}`}>
                    <Tape>{place.title}</Tape>
                    <span>{say.plural(place.items.length, "thing")}</span>
                    <small data-done={done || undefined}>{done && <Check aria-hidden />}{text}</small>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </Page>
  );
}

const Start = ({ href, title, text }: { href: string; title: string; text: string }) => (
  <li><Link href={href}><ClipboardCheck aria-hidden /><span><b>{title}</b><small>{text}</small></span></Link></li>
);
