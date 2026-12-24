/** Keeps an amount somebody typed on the list: with the wish it is, or in the parts list of the project that needs it. */
import type { Need } from "@benchledger/core/contract";
import { run } from "../../api/client.js";
import { useAct } from "../../api/hooks.js";
import { say } from "../../kit/index.js";
import { list, shares, tidy } from "./purchases.js";
import type { Purchase } from "./purchases.js";
import { useTogether } from "./together.js";

export function useKeepAmount(purchase: Purchase): (amount: number) => void {
  const { name, item, projects, unit, incoming } = purchase;
  const { together } = useTogether();
  const wish = useAct("save_stock", { said: ({ saved: [saved] }) => `${name}: ${say.amount(tidy(saved!.want! - incoming), unit)} to buy` });
  /** The list has what is missing, the parts list what is needed in all. The change is the same for both. */
  const need = (amount: number): void => void together(async (change) => {
    const now: { project: string; amount: string }[] = [];
    for (const [at, share] of shares({ ...purchase, quantity: amount }).entries()) {
      const more = share.quantity - projects[at]!.quantity;
      if (more === 0) continue;
      const quantity = tidy(((await run("fetch", { id: share.needId })).result.data as Need).quantity + more);
      await change("save_project", { project: share.projectId, parts: [{ id: share.needId, quantity }] });
      now.push({ project: share.projectName, amount: say.amount(quantity, unit) });
    }
    if (now.length < 2) return now[0] ? `${now[0].project} needs ${now[0].amount} of ${name} now` : null;
    return `${name}: ${list(now.map((one) => `${one.amount} for ${one.project}`))} now`;
  });
  return (amount) => (projects.length ? need(amount) : wish.mutate({ items: [{ item: item!.id, want: tidy(amount + incoming) }] }));
}
