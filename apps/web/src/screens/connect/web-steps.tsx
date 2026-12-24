/** Assistants that run on the internet. They sign in, so there is no key, but they need an address they can reach. */
import { ExternalLink } from "lucide-react";
import { Button, ButtonLink } from "../../kit/index.js";
import { SELF_HOSTING } from "./apps.js";
import { claudeWebLink } from "./commands.js";
import { Copyable } from "./copyable.js";
import { ByHand, Step, Steps } from "./steps.js";
import css from "./steps.module.css";

export function ClaudeWeb({ address }: { address: string }) {
  return (
    <Steps>
      <Step title="Add BenchLedger in Claude">
        <ButtonLink href={claudeWebLink(address)} target="_blank" rel="noreferrer" look="main" icon={<ExternalLink aria-hidden />}>Open Claude</ButtonLink>
        <p>The name and address are filled in. Press Add, then Connect.</p>
        <ByHand title="If they are not filled in">
          <p>In Claude, go to Customize, Connectors, Add custom connector, and paste this address.</p>
          <Copyable text={`${address}/mcp`} what="the address" />
        </ByHand>
      </Step>
      <Step title="Sign in here and choose what Claude may do"><p>Claude brings you back to BenchLedger for that. Afterwards it works on the web, on your phone and in the app on your computer.</p></Step>
    </Steps>
  );
}

export function ChatGptWeb({ address }: { address: string }) {
  return (
    <Steps>
      <Step title="Open plugins in ChatGPT">
        <ButtonLink href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer" look="main" icon={<ExternalLink aria-hidden />}>Open ChatGPT</ButtonLink>
        <p>Press the plus button, then <b>Add custom MCP server</b>. Whether you see it depends on your ChatGPT plan.</p>
      </Step>
      <Step title="Name it BenchLedger and paste this address"><Copyable text={`${address}/mcp`} what="the address" /><p>For signing in, choose OAuth. Then press <b>Create as a plugin</b>.</p></Step>
      <Step title="Sign in here and choose what ChatGPT may do"><p>ChatGPT brings you back to BenchLedger for that.</p></Step>
    </Steps>
  );
}

/** Says plainly what it means for the person, and what does work. */
export function NotOnTheInternet({ name, onComputer }: { name: string; onComputer: () => void }) {
  return (
    <div className={css.blocked}>
      <p>{name} works over the internet there, and your workshop is only open at home. Use the {name} app on your computer.</p>
      <Button look="main" onClick={onComputer}>Set it up on my computer</Button>
      <a href={`${SELF_HOSTING}#reach-it-from-outside`} target="_blank" rel="noreferrer">For experts: open it to the internet</a>
    </div>
  );
}
