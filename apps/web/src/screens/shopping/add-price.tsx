/** What it costs and where, typed right where the price is missing. */
import { useId, useState } from "react";
import type { Offer, OpInput } from "@benchledger/core/contract";
import { unitWord } from "@benchledger/core/units";
import { useOp } from "../../api/hooks.js";
import { nameKey } from "../../flows/order-match.js";
import { readAmount, usualBuy } from "../../flows/stock-units.js";
import { Button, TextField, say } from "../../kit/index.js";
import { tidy } from "./purchases.js";
import type { Purchase } from "./purchases.js";
import css from "./purchase-row.module.css";
import { amountIn } from "./ticked.js";
import { useTogether } from "./together.js";

type OfferInput = NonNullable<NonNullable<OpInput<"save_project">["parts"]>[number]["offers"]>[number];

/** The offers a part has, with the price filled in for that shop. If one was chosen before, the shop with the new price is the choice now. */
export function withPrice(offers: readonly Offer[], priced: { supplier: string; price: number; currency: string; packSize: number }): OfferInput[] {
  const same = offers.find((offer) => nameKey(offer.supplier) === nameKey(priced.supplier));
  const chosen = offers.some((offer) => offer.chosen);
  const kept = ({ supplier, url, price, currency, packSize, shipping, seenAt }: Offer): OfferInput => ({ supplier, url, price, currency, packSize, shipping, seenAt });
  return [...offers.filter((offer) => offer !== same).map((offer) => ({ ...kept(offer), chosen: false })), { ...(same ? { url: same.url, shipping: same.shipping } : {}), ...priced, chosen }];
}

export function AddPrice({ purchase, onClose }: { purchase: Purchase; onClose: () => void }) {
  const { name, unit, projects, item, supplier } = purchase;
  const shops = useId();
  const { data: workshop } = useOp("get_settings", {});
  const { data: stock } = useOp("find_stock", { limit: 5000 });
  const known = [...new Set((stock?.results[0]?.items ?? []).flatMap((other) => other.supplier ?? []))].sort((a, b) => a.localeCompare(b));
  const [price, setPrice] = useState("");
  // A price on a page is for one, for a kilogram or for a pack. The first two are filled in.
  const [many, setMany] = useState(String(usualBuy(unit)));
  const [shop, setShop] = useState(supplier ?? "");
  const [asked, setAsked] = useState(false);
  const { busy, together } = useTogether();
  const currency = workshop?.currency ?? "EUR";
  const cost = readAmount(price, "money");
  const amount = amountIn(many, unit);
  // A part remembers a price with the shop it was seen in.
  const shopless = projects.length > 0 && !shop.trim();

  const save = async (): Promise<void> => {
    setAsked(true);
    if (cost === null || amount === null || shopless) return;
    const priced = { supplier: shop.trim(), price: cost, currency, packSize: amount };
    const saved = await together(async (change) => {
      for (const projectId of new Set(projects.map((reason) => reason.projectId))) {
        await change("save_project", { project: projectId, parts: projects.filter((reason) => reason.projectId === projectId).map(({ needId, offers }) => ({ id: needId, offers: withPrice(offers, priced) })) });
      }
      if (projects.length === 0) await change("save_stock", { items: [{ item: item!.id, unitCost: tidy(cost / amount), currency, ...(shop.trim() ? { supplier: shop.trim() } : {}) }] });
      return `${name}: ${say.money(cost, currency)} for ${say.amount(amount, unit)}${shop.trim() ? ` at ${shop.trim()}` : ""}`;
    });
    if (saved) onClose();
  };
  return (
    <form
      className={css.pricing} aria-label={`Price for ${name}`}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <TextField label="Price" inputMode="decimal" enterKeyHint="done" autoFocus after={say.money(0, currency).replace(/[\d.,\s]/gu, "")} value={price} onChange={(event) => setPrice(event.target.value)} problem={asked && cost === null ? "Type a price" : null} />
      <TextField label="For how many" inputMode="decimal" enterKeyHint="done" after={unitWord(amount ?? 0, unit)} value={many} onChange={(event) => setMany(event.target.value)} onFocus={(event) => event.target.select()} problem={asked && amount === null ? "Type an amount" : null} />
      <TextField label="Shop" enterKeyHint="done" list={shops} maxLength={200} value={shop} onChange={(event) => setShop(event.target.value)} problem={asked && shopless ? "Which shop?" : null} />
      <datalist id={shops}>{known.map((one) => <option key={one} value={one} />)}</datalist>
      <div>
        <Button type="submit" look="main" busy={busy}>Save</Button>
        <Button look="quiet" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
