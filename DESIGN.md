# How BenchLedger looks and behaves

The web app is a workshop, not an admin panel. People open it with a part in one hand, on a phone, in bad light, or on a desk beside CAD. It should answer their question before they scroll, and let them act with one tap.

The reference is `apps/web/src/screens/bench`. When these rules and your taste disagree, copy that screen.

## The idea

**A green cutting mat.** Whatever people are making sits on a mat with yellow markings: renders, photos, boards, toolpaths. The mat is the only strong surface. Everything around it is quiet, flat and pale, so the object is what you see first.

| Element | Means | Component |
|---|---|---|
| Mat | A real object or its picture | `Mat`, `Cover`, `Thumb` |
| Label tape, pale yellow | Where something lives | `Tape` |
| Orange | Something needs the person. Nothing else is orange | `Panel tone="you"`, count badges |
| Green | The one main action, and progress | `Button look="main"` |
| Laps | The attempts so far, in order, each with its verdict | `Laps` |
| Parts bar | Ready, to make, on the way, to check, to buy, to decide | `PartsBar` |
| Spool | A loaded or stored colour | `Spool` |
| Tinted name tag | Which person or assistant did it | `Who` |

## Easy

These come first. Each one is there because a first-time walkthrough of the app got stuck without it.

1. **One next thing.** A page opens with one true sentence and one green button for what comes next: "Print it", "Done or failed", "Carry on building", "Start v4". The app works that out (`nextStep`). It never leaves it to a written summary that may be old.
2. **An answer counts everywhere.** Say something once and every place that asks the same thing knows it. Answering "No, the lid does not close" fails the check, and the page offers to start the next version with that reason.
3. **Fill in what is known.** The only machine, the last one used, the file of this version, the material on the parts list. People correct a guess faster than they fill in a form. The one exception is a place to keep things: offer the last one, never fill it in.
4. **Name the thing.** "Desoldering braid: 1 pc in stock", never "Done" or "1 line into stock". The same words appear on the button, in the message and in the history.
5. **A link opens the thing itself,** in view and marked. Never the top of a page it is somewhere on.
6. **Never show a zero nobody meant.** An unknown amount is an empty box that asks "How many?", or a word such as "Low".
7. **Ready to type.** Whatever opens to be typed in has the cursor in it. Enter goes on to the next one, Escape closes.
8. **Nothing covers what you need.** One message at a time, above the tab bar and any bar marked `data-keep-clear`, and in reach while a dialog is open. What opens is scrolled into view.
9. **On a phone, content starts in the top third.** A long header is not repeated on every page. What is finished folds into one line.
10. **No dead ends.** Nothing found offers to add it. Something that does not work here says so before it is tried, and says what does.
11. **It works without an assistant.** Assistants make it better. Nobody should think they need one.

## Rules

1. **Start with the finding.** Every screen has a title and one sentence that says what matters now: "Two parts are missing for v3", not "Manage your parts".
2. **The common job takes one tap.** Counting, answering, giving a verdict and marking done happen in place. A dialog is for typing several things.
3. **Never ask "are you sure?".** Do it, say what happened, offer Undo, and after an undo offer Redo. `useAct` does this. The exceptions are revoking access and anything that leaves the workshop.
4. **Only a name is required.** Every other field is optional and out of the way until wanted.
5. **Be honest about what is known.** "About 400 g", "Not counted", "No result yet". Never show zero when nobody has counted.
6. **Colour never stands alone.** Every state has a shape or a word too.
7. **One main button on a screen.** Other actions are `plain`, and actions inside rows are `quiet` or in the row's menu. A button always looks like one: bare grey text reads as a result.
8. **Empty states teach.** Say what belongs here, and give the button that makes the first one. Mention that an assistant can do it.
9. **Codes are for talking to assistants.** Show `Code` where someone would copy or say it, never as the main label.

## Words

Plain, short, sentence case. Name things the way a maker says them: "print", "parts", "to buy", "how did it turn out?". No system words (entity, artifact, sync, metadata, run), no slogans, no exclamation marks. A run is called what it is: a print, a milling job, an assembly. Numbers carry their unit. All shared wording and formatting lives in `kit/words.ts` (`say.amount`, `say.ago`, `say.STAGE`); do not write a second version.

Avoid: all-capital labels, dots or arrows as decoration ("A · B", "Open →"), a label above a heading, monospace for anything but code, icons in tinted squares, rows of big numbers, gradients, shadows on things that do not float, and pictures of data that nobody asked for.

## Layout

- Page: `Page`. Width up to 80rem, `wide` for tables. Panels are flat with one line around them. Never put a panel inside a panel.
- Gaps between blocks 1.25rem, on phones 1rem. Rows at least 2.5rem high, separated by one line.
- Type: Atkinson Hyperlegible Next. Page 1.75rem, title 1.375rem, body 1rem, interface text 0.9375rem, small 0.8125rem and never smaller. Weights 400, 500, 600, 700.
- Radius: 4px small, 8px controls, 12px panels. No other values.
- Breakpoints: phone below 52rem (tab bar, sheets), tight below 40rem, second column from about 74rem.
- On a phone the order is: what needs you, what is running, the work, the rest. Touch targets are 44px (`--target` grows by itself).
- A project on a phone is a start page with links to its parts, build steps, prints, files and notes. Each of those is a page of its own with its own title and a way back. On a desk they are tabs.

## Behaviour

- Data: `useOp` to read, `useAct` to change. Screens refresh by themselves when an assistant changes something; never add a refresh button.
- While loading show `Waiting` in the size of what is coming. On failure show `Problem` with a way to try again. Keep old data on screen while new data loads.
- Addresses hold the state worth sharing: tab, open item, search. Back always works.
- Dialogs use the native element through `Dialog`, and become sheets on a phone. Menus use `Menu`.
- Motion explains a change and lasts under 200 ms. Nothing moves on its own. `prefers-reduced-motion` is respected globally.
- Light and dark come from `light-dark()` tokens in `styles/tokens.css`. Never write a colour in a component.

## Building

- CSS Modules beside the component. Global tokens only, no utility classes, no inline style except for values that come from data.
- Check every change at 1440×900 and 390×844, light and dark, with a keyboard, with long names, with nothing in it, and with hundreds of rows.
- Contrast is at least 4.5:1 for text and 3:1 for controls and marks. End-to-end tests run axe on every screen.
