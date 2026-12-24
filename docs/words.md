# The words BenchLedger uses

Every word in the app, in plain language. The same words mean the same things on your
phone, to every assistant and in the [HTTP API](api.md).

## Parts: can I start?

Each line of a project's parts list has one of six states. BenchLedger works them out
from your stock and orders, so nobody has to keep them up to date.

| You see | It means |
|---|---|
| **Have it** | It is on your shelves, there is enough, and somebody counted or estimated it. Or it is already built in. |
| **Check first** | It is probably here, but you should look. Perhaps nobody ever counted it, or it is marked as running low, or some of it is reserved for another project. |
| **On its way** | It is in an order that has not arrived. **Ordered is not the same as here.** |
| **To make** | You print, cut or build this yourself, and it is not done yet. It is never on the shopping list. Once it exists, say **It is made**. |
| **To buy** | Nothing suitable is in stock or on its way. |
| **To decide** | The part has not been chosen yet. There is an open question on the line. |

"It looks compatible" never counts as **Have it**. An assistant can suggest an item from
your stock for a line, and the line shows which item it means, so you can disagree.

## Stock: how sure are we?

| You see | It means |
|---|---|
| **50 pcs** | Somebody counted them. Its page says when, and what happened after that: "Counted 20 Nov. 12 pcs used since." |
| **About 800 g** | An estimate, from a photo or a guess by eye. When you count, you choose **Roughly** for this. |
| **50 pcs, not counted** | They came with an order that was marked as arrived, and nobody has opened the bag. |
| **Plenty / Running low / None left** | Good enough for solder and sandpaper, which nobody counts. |
| **None left, built into Plant waterer** | The last ones went into a project. That is not running low, unless you asked to be warned. |
| **Not counted** | You own some. Nobody knows how many. |
| **Reserved** | Kept for one project, such as "Reserved for Plant waterer", so other projects do not plan with it. |
| **To buy** | You wanted it, and there has never been one here. Its page asks for one of two things: **I got it**, or **Take off my list**. |
| **Not here yet** | Ordered, and there has never been one here. |

A few more things follow from that:

- **Used** is written down when a print or job is finished. Printing 159 g takes 159 g off
  the spool. Settings has a switch for it.
- When a project is **Done**, whatever was still reserved for it counts as used.
- What is built in already is not reserved a second time. If a lamp needs 20 screws and has 10
  of them in it, it keeps 10 more, and the rest of the bag is free for other projects.
- **A tool is never used up**, so every project may count on the same four clamps. If one needs
  six, two are on the shopping list, once.
- Counting always wins. Your count replaces whatever the sums said, and the history
  keeps both.

## Shopping: what does this button do?

BenchLedger never buys anything. These only write down what happened.

| You see | It means |
|---|---|
| **I got these** | You have them in your hand. They go into stock as counted. With no shop named, the list calls it "Bought in a shop". |
| **I ordered these** | They become an order on its way. Nothing is in stock yet. |
| **It all came** | The parcel is on the table. Everything goes into stock with the amounts from the order, marked as not counted. |
| **Not all of it** | You say how many of each came. Those are real counts, and the rest is still on its way. |
| **Not counted yet** | The parcel came, but nobody looked inside. **I counted, it is right** settles it. **Something is different** asks how many there really are, line by line. |
| **Say where it is**, **Say where they are** | Asks for one thing after the other where it lives. |

Where the shop sells packs, the first two write down whole packs: 20 nuts from a pack of 100
come as 100 nuts, and the 80 that no project needs are free. The bar with the ticked things
says how many before you press.

## Projects: where are we?

A project moves through **Idea**, **Designing**, **Getting parts**, **Making**,
**Testing** and **Done**. The order is a suggestion. Going back is normal.

| Word | What it is |
|---|---|
| **Where it stands** | Two or three sentences that let anyone carry on, including an assistant that has never seen the project. "Older than the latest changes" means that work went on after it was written. |
| **Version** | One attempt at the thing: v1, v2, v3. It says what changed, why, and how it turned out. |
| **Does it do its job?** | The answer for a version: **Works**, **Needs work** or **Failed**. Until somebody has tried it, it says **No result yet**, or **Printed, not tried yet**, however right the model looks. |
| **Checks** | What has to be true, such as "Lid closes flush all the way round". Each one passes, fails or waits, and each version is checked again. |
| **Build steps** | How to put it together, with the parts and the drawing each step needs. **Build it** shows them one at a time in big type. |
| **Needs you** | What only a person can answer: measure, look, choose, try, or say how a print came out or whether an order is here. Orange is only ever used for this. |

## Making: what happened?

| Word | What it is |
|---|---|
| **Print**, milling job, assembly, ... | One go on a machine or at the bench. It keeps the file, settings, material and result. The list is called **Prints**, or **Prints and jobs** when there is more than printing in it. |
| **Good / Usable / Failed** | How the print came out. A good print of a bad design is still **Good**. Whether the version does its job is a question of its own. |
| **Recipe** | Settings that worked, with a name. The next print with this machine and this material can start from them. Press **Keep as a recipe** on a good one. |
| **Lesson** | Something worth knowing next time, on any project: "Dry PETG for 6 hours at 65 °C before a long print". **Recipes and lessons** are together under Machines. |
| **Decision** | What was chosen and why, so nobody argues about it again in March. |
| **Measurement** | A number and where it came from: measured with calipers, told by you ("You said so"), read in a datasheet, or assumed. |

## People, assistants and history

| Word | What it is |
|---|---|
| **You** | What was done from this device, and by anyone who has not given a name. |
| **Your name on this device** | Kept in Settings, on this phone or computer only. Others then see "Anna" beside what you change. It is a label, not a proof: anyone can type any name, and it gives nobody more rights. |
| **Assistant** | Claude, ChatGPT, Codex, Cursor or anything else you connected. Each has a name you can choose, such as "Anna's Claude", so you see who did what. It counts as connected once it has been here for the first time. |
| **Key** | What lets an assistant in. It works until you remove the assistant, also after a new password. |
| **Copy for an assistant** | Copies a few words that tell an assistant which project to open and carry on with. |
| **Change** | Anything a person or an assistant did. It can be taken back with **Undo**, as long as nothing newer depends on it. The list then says **Undone**, and **Redo** does it once more. |
| **Edition** | A newer upload of the same file. It is shown wherever the older one was, and the older ones stay. A photo you add with **Add a photo** is always one more picture. |
| **Code** | The short name of anything: `P-2` a project, `I-14` an item, `R-9` a run. Say it to an assistant or type it into search. |
