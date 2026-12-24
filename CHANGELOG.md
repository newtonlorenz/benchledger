# Changelog

## 1.0.0 (24 December 2026)

BenchLedger was rebuilt from the beginning, around one idea: it is your workshop's memory, your
assistants do the paperwork, and you do the work with your hands. [The strategy](docs/strategy.md)
explains why.

### New

- **One next step.** Every project says in a sentence where it is, and has one button for what comes next.
- **The Bench.** What needs you, with answers in place; what the machines are doing; where each project
  stands; what you and your assistants did, each with Undo.
- **One answer counts everywhere.** Say that the lid does not close, and the check fails, the question is
  settled and the next version is one tap away.
- **Versions.** Every attempt at a design, what changed, why, and how it turned out.
- **Prints and other jobs.** Printing, milling, soldering and assembly with their settings, material and
  result. Compare two attempts, and keep the settings that worked as a recipe.
- **Machines.** What is loaded, what is wrong, how much longer, and what works on it.
- **Build mode.** Gather the parts, then one step at a time in large type, on a screen that stays awake.
- **Files that explain themselves.** Print time, grams and settings from 3MF and G-code, sizes from STL,
  STEP and GLB, parts from KiCad boards. One viewer for all of them, with take apart, cut and measure.
- **Stocktake and labels.** Walk round with your phone and count. Print labels with a code that opens the
  item.
- **Your phone gets in with one switch** in Settings. It asks for a password, shows the address and a
  code to scan, and needs no restart.
- **Connect an assistant** from the app, with the exact command and a sign that it worked. claude.ai and
  ChatGPT can connect by signing in when the workshop has a public https address.
- **18 tools for assistants** in place of 94. They match what people want done, accept names, take whole
  lists, and answer with a short briefing.
- **Files from folders you choose.** Claude on your computer can attach a model or a slice by itself, from
  the folders you picked when you installed the extension and from nowhere else.
- **Questions for you.** An assistant can ask for a measurement, a photo or a decision, and carries on when
  you have answered.
- **A backup you can put back.** Settings downloads everything as one zip that any computer can open, and
  `benchledger restore` makes a workshop of it again.
- **One command** to start, back up, restore and move your data: `benchledger`.

### Changed

- The data format, HTTP API and assistant tools are new. `benchledger migrate` copies a 0.x workshop
  into a new folder and leaves the old one as it was. See [Moving from 0.x](docs/migrating.md).
- Passwords and access tokens are not carried over. Set a password and connect assistants again.
- `benchledger password reset` lists what can still connect, and `--disconnect-all` ends all of it.
- A workshop that has no password because only its own computer can reach it refuses requests that come
  through a proxy it was not told about. The message says which setting is missing.
- Files are read in a separate process with limits on memory and time, so a damaged model cannot stop
  the app.
- Settings in environment variables were reduced to the few in [.env.example](.env.example).

### Removed

- The native phone app. The web app now does its job on a phone, without an app store. The old app does
  not work with this version.
- Team accounts, the starter catalogue, and review and confirmation steps before changes.

## 0.x

Development versions before the rebuild. Their history is in Git, up to the commit before 1.0.0.
