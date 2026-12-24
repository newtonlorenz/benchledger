/** Before the first step: everything on the bench, fetched one place at a time. */
import type { Need, ProjectDetail } from "@benchledger/core/contract";
import { say } from "../../kit/index.js";
import { byPlace } from "./parts-places.js";
import { Round } from "./parts-round.js";
import { isSetAside } from "./parts-sense.js";
import css from "./build.module.css";

export function Gather({ project, things }: { project: ProjectDetail; things: readonly Need[] }) {
  return (
    <>
      <h1 data-takes-focus>First, gather the parts</h1>
      <p className={css.lead}>{finding(things)}</p>
      <Round project={project} needs={things} large />
    </>
  );
}

function finding(things: readonly Need[]): string {
  const left = things.filter((need) => !isSetAside(need));
  const missing = left.filter((need) => !need.optional && need.state !== "have" && need.state !== "check").length;
  const here = left.length - left.filter((need) => need.state !== "have" && need.state !== "check").length;
  const places = byPlace(left).filter((place) => place.name).length;
  const said = left.length === 0 ? "Everything is on the bench." : here === 0 ? "" : `${say.plural(here, "thing")} to fetch${places > 1 ? ` from ${places} places` : ""}.`;
  return [said, missing ? `${say.plural(missing, "part")} ${missing === 1 ? "is" : "are"} not here yet, but you can begin.` : ""].filter(Boolean).join(" ");
}
