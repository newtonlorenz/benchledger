/** Where a part can be bought. A link is enough: the shop's name is read from it. */
import { useId } from "react";
import { Plus, X } from "lucide-react";
import type { Offer, OpInput } from "@benchledger/core/contract";
import { Button, IconButton, TextField } from "../../kit/index.js";
import { convert, readAmount, writtenPrice } from "../../flows/stock-units.js";
import { shopOf } from "./parts-read.js";
import css from "./parts-edit.module.css";

export interface OfferDraft {
  key: string;
  supplier: string;
  url: string;
  price: string;
  pack: string;
  chosen: boolean;
  /** What was saved before, for the facts this form does not ask about. */
  was: Offer | null;
}
type OfferInput = NonNullable<NonNullable<NonNullable<OpInput<"save_project">["parts"]>[number]["offers"]>>[number];

export const draftOf = (offer: Offer): OfferDraft => ({ key: offer.id, supplier: offer.supplier, url: offer.url ?? "", price: offer.price === null ? "" : writtenPrice(offer.price), pack: offer.packSize === 1 ? "" : String(offer.packSize), chosen: offer.chosen, was: offer });
const blank = (): OfferDraft => ({ key: `new-${Date.now()}`, supplier: "", url: "", price: "", pack: "", chosen: false, was: null });

const linkOf = (text: string): string => (!text.trim() || /^https?:\/\//iu.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
export const badLink = (text: string): boolean => text.trim() !== "" && !/^https?:\/\/[^\s.]+\.\S+$/iu.test(linkOf(text));
const badNumber = (text: string, of: string): boolean => text.trim() !== "" && readAmount(text, of) === null;
export const offersAreFine = (offers: readonly OfferDraft[], unit: string): boolean => !offers.some((offer) => badLink(offer.url) || badNumber(offer.price, "money") || badNumber(offer.pack, unit));

/** The same packs in another unit, seen in the form before they are saved. As they are when nobody can say it in that unit. */
export function packsIn(offers: readonly OfferDraft[], from: string, to: string): OfferDraft[] {
  return offers.map((offer) => {
    const size = offer.pack.trim() ? readAmount(offer.pack, from) : offer.price.trim() ? 1 : null;
    const now = size === null ? null : convert(size, from, to);
    return now ? { ...offer, pack: now === 1 ? "" : String(now) } : offer;
  });
}

/** `unit` is what the parts list counts in, and so the packs as well. */
export function offersFrom(drafts: readonly OfferDraft[], unit: string): OfferInput[] {
  return drafts.flatMap(({ supplier, url, price, pack, chosen, was }) => {
    const link = linkOf(url);
    const shop = supplier.trim() || shopOf(link);
    if (!shop) return [];
    const cost = readAmount(price, "money");
    // A price keeps the day it was seen for as long as it is the same price.
    const same = was !== null && was.price === cost && (was.url ?? "") === link;
    return [{ supplier: shop, url: link || null, price: cost, packSize: readAmount(pack, unit) || 1, chosen, ...(was ? { currency: was.currency, shipping: was.shipping } : {}), ...(same ? { seenAt: was.seenAt } : {}) }];
  });
}

export function Offers({ offers, unit, currency, onChange }: { offers: readonly OfferDraft[]; unit: string; currency: string; onChange: (offers: OfferDraft[]) => void }) {
  const group = useId();
  const change = (key: string, part: Partial<OfferDraft>): void => onChange(offers.map((offer) => (offer.key === key ? { ...offer, ...part } : offer)));
  return (
    <div className={css.offers}>
      {offers.map((offer, at) => (
        <fieldset key={offer.key} className={css.offer}>
          <legend className="visually-hidden">{offer.supplier || `Shop ${at + 1}`}</legend>
          <TextField label="Link" type="url" inputMode="url" value={offer.url} autoFocus={offer.was === null} problem={badLink(offer.url) ? "This does not look like a link" : null} onChange={(event) => change(offer.key, { url: event.target.value })} />
          <TextField label="Shop" value={offer.supplier} placeholder={shopOf(linkOf(offer.url))} maxLength={200} onChange={(event) => change(offer.key, { supplier: event.target.value })} />
          <TextField label="Price" inputMode="decimal" after={offer.was?.currency ?? currency} value={offer.price} problem={badNumber(offer.price, "money") ? "Not a number" : null} onChange={(event) => change(offer.key, { price: event.target.value })} />
          <TextField label="In a pack" inputMode="decimal" placeholder="1" value={offer.pack} problem={badNumber(offer.pack, unit) ? "Not a number" : null} onChange={(event) => change(offer.key, { pack: event.target.value })} />
          <IconButton label={`Take out ${offer.supplier || `shop ${at + 1}`}`} onClick={() => onChange(offers.filter((other) => other !== offer))}><X /></IconButton>
          {offers.length > 1 && <label className={css.chosen}><input type="radio" name={group} checked={offer.chosen} onChange={() => onChange(offers.map((other) => ({ ...other, chosen: other === offer })))} />Buy it here</label>}
        </fieldset>
      ))}
      <Button icon={<Plus />} onClick={() => onChange([...offers, blank()])}>{offers.length ? "Add another shop" : "Add a shop"}</Button>
    </div>
  );
}
