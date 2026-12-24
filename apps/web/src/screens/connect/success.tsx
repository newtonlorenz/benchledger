/** It got in. The best next step is to talk to it, so that is what this offers. */
import type { WorkshopOverview } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { ButtonLink, Page, Panel } from "../../kit/index.js";
import type { App } from "./apps.js";
import { Copyable } from "./copyable.js";
import { Stage } from "./stage.js";
import css from "./setup.module.css";

const SKILL_FOLDER: Partial<Record<App["id"], string>> = { "claude-code": ".claude/skills", codex: ".codex/skills" };

/** What somebody would really say next. The first one names BenchLedger, because a new assistant does not think of it by itself. */
export function firstQuestions({ workshop, projects }: Pick<WorkshopOverview, "workshop" | "projects">, mayWrite: boolean): string[] {
  if (workshop.empty) {
    return mayWrite ? [
      "Help me fill BenchLedger. Ask me which machines I have and what is in my drawers, one question at a time.",
      "I want to build a shelf for my router. Start it as a project in BenchLedger and tell me what I need."
    ] : ["What can you see in BenchLedger?"];
  }
  const project = projects.find(({ stage }) => stage !== "done")?.name;
  return [
    project ? `Look in BenchLedger. Where did I stop with ${project}, and what comes next?` : "Look in BenchLedger. What did I make last, and how did it turn out?",
    "Do I have any M3 screws, and which drawer are they in?",
    mayWrite ? "I just used eight M3 inserts. Take them out of stock." : "Which settings worked for our last PETG print?"
  ];
}

export function Connected({ app, name, mayWrite, workshop, words }: { app: App; name: string; mayWrite: boolean; workshop: string; /** What the person came to say, about a project. */ words: string | null }) {
  const { data } = useOp("workshop_overview", {});
  const folder = SKILL_FOLDER[app.id];
  return (
    <Page title={`${name} is connected`} line={mayWrite ? `It can read ${workshop} and write in it. Everything it does shows up on the Bench, and you can undo it.` : `It can read ${workshop}. It cannot change anything.`} back={{ href: "/connect", label: "All assistants" }}>
      <div className={css.columns}>
        <Panel title="Try saying">
          <div className={css.questions}>
            {data && [...(words ? [words] : []), ...firstQuestions(data, mayWrite)].slice(0, 3).map((question, index) => <Copyable key={question} text={question} what="the words" kind="words" main={index === 0} />)}
          </div>
          {folder && mayWrite && (
            <p className={css.skill}>
              Want it to keep better records? <a href="/connect/skill.zip" download>Download the BenchLedger skill</a> and unzip it into <kbd>{folder}</kbd> in your user folder. It is optional.
            </p>
          )}
        </Panel>
        <div className={css.aside}>
          <Stage name={name} workshop={workshop} connected hint="Say something, and watch the Bench." />
          <ButtonLink href="/" wide>Go to the Bench</ButtonLink>
        </div>
      </div>
    </Page>
  );
}
