<p align="center">
  <img src="docs/assets/mark.svg" alt="" width="88">
</p>

<h1 align="center">BenchLedger</h1>

<p align="center"><b>Your workshop's memory, for you and every AI you build with.</b></p>

<p align="center">
  <a href="#try-it-in-a-minute">Try it</a> &nbsp;&nbsp;
  <a href="docs/connect.md">Connect an assistant</a> &nbsp;&nbsp;
  <a href="docs/examples.md">Real examples</a> &nbsp;&nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://github.com/newtonlorenz/benchledger/actions/workflows/check.yml"><img alt="Checks" src="https://github.com/newtonlorenz/benchledger/actions/workflows/check.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="Apache 2.0 licence" src="https://img.shields.io/badge/license-Apache--2.0-1d6b50"></a>
  <img alt="Node 24" src="https://img.shields.io/badge/Node-24-1d6b50">
</p>

<p align="center">
  <img src="docs/assets/together.webp" width="770" alt="A conversation beside a phone. Someone asks their assistant for a headphone hook. It finds 690 g of black PETG and a recipe that held up before, starts the project, and asks how thick the shelf is. The question appears on the phone, the answer is 18 mm, and the assistant carries on.">
</p>

You design a lamp with Claude on Monday. On Wednesday you ask ChatGPT about the wiring. On
Saturday neither of them knows that version two came out banded, that you own eleven heat-set
inserts, or that the driver arrived.

**BenchLedger is the one place they all read and write.** Your assistants do the paperwork:
plans, parts lists, settings, results. You measure, build, test and decide. It runs on your own
computer, and your data stays there.

For 3D printing, CNC, laser, electronics, woodwork, and anything else you make with your hands
and a parts list.

## Say things like this

| You say | What happens |
|---|---|
| *"Plan a watering box for the balcony. Use what I have."* | It looks in your drawers before it plans, and only lists what is really missing. |
| *"Print it like the clamp that did not crack."* | It finds the settings that worked on this printer with this material. |
| *"v2 leaks on the pump side. Fix it."* | It reads what v1 and v2 taught you, writes down why v3 is different, and gives you the same checks to pass again. |
| *"Here is the order confirmation."* | The parts are on their way, linked to the project that needs them. When the parcel is here, they go into stock. |
| *"Where was I?"* | Any assistant picks up any project after one call, even one it has never seen. |

## What you see

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/bench-dark.png">
  <img src="docs/assets/bench.png" alt="The Bench: four questions and one decision that need the maker, a print with 38 minutes left, parcels on their way, and where each project stands">
</picture>

**The Bench** opens on what needs you. Assistants cannot measure a hose or look into a box, so
they ask, and the question waits on your phone. One tap or one number, and they carry on.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/project-dark.png">
  <img src="docs/assets/project.png" alt="A project page: one sentence on where it stands, one button for what comes next, the 3D model, and versions 1 to 3 with how each turned out and why the third is different">
</picture>

- **One next step.** Each project says where it is in one sentence, with one button for what
  comes next.
- **Every version and how it went.** v1 leaked, v2 needs work, v3 is being tested. What
  changed, why, and what you learned.
- **Parts lists that are honest.** *Have it*, *check first*, *on its way*, *to make*, *to buy*
  or *to decide*, worked out from your shelves. Ordered is never the same as here, and "looks
  compatible" is never the same as sure.
- **Your files, read for you.** Sizes from STL, STEP, 3MF and GLB. Print time, grams and
  settings from sliced files. Parts from KiCad boards. Turn them, take them apart, measure.
- **Recipes and lessons.** Every print, milling job and evening of soldering keeps its settings
  and its outcome, so the next one starts from what worked.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/phones-dark.png">
  <img src="docs/assets/phones.png" alt="Three phone screens. The parts to gather, drawer by drawer. How did the print come out: good, usable or failed. The stock, with a button on each amount">
</picture>

- **A build mode for busy hands.** First the parts, drawer by drawer, then one step at a time in
  big type, on a screen that stays awake.
- **Undo for everything.** You see who did what. If an assistant gets it wrong, one tap takes it
  back.

It never buys anything, never starts a machine, and never says a part works before you have
tried it.

## Try it in a minute

You need [Node.js 24](https://nodejs.org).

```sh
git clone https://github.com/newtonlorenz/benchledger.git
cd benchledger
npm ci && npm run build
npm run demo
```

Open <http://localhost:8792>. You are standing in a workshop in full swing: six projects, four
machines, sixty things on the shelves. Change what you like, nothing is kept.

## Make it yours

```sh
npm start
```

Your workshop lives in `~/.benchledger`. Open **Connect an assistant**, pick yours and paste the
command it gives you. For Claude Code that looks like this:

```sh
claude mcp add --transport http --scope user benchledger http://localhost:8792/mcp --header "Authorization: Bearer <key from the app>"
```

Then do not fill in forms. Take photos of your drawers, give them to your assistant and say:

> Put what you can read in these photos into BenchLedger. Mark amounts you are guessing as
> estimates.

And after that: *"I want to make a wall lamp for the hallway. What do I already have for it?"*

To have it in your hand at the bench, open **Settings** on your computer and turn on **Let your phone
and other computers in**. Choose a password, point the camera of your phone at the code, and you are
in. There is no app to install.

It works with Claude, ChatGPT, Codex, Cursor, VS Code, Gemini and anything else that speaks
[MCP](https://modelcontextprotocol.io). It also works without any of them: everything an
assistant can write down, you can too.

| Guide | |
|---|---|
| [Connect an assistant](docs/connect.md) | Step by step for each one |
| [Run it at home](docs/self-hosting.md) | On your network, in Docker, from your phone, from outside, backups |
| [Real examples](docs/examples.md) | Three projects from the demo, with their mistakes |
| [The words it uses](docs/words.md) | A plain glossary |
| [Move from 0.x](docs/migrating.md) | Copies your old workshop into the new version |
| [HTTP API](docs/api.md) | For scripts and your own tools |

## How it is made

One small server, one SQLite file, one folder of files. TypeScript throughout.

```text
packages/core   What the workshop knows: the operations, the rules, storage, reading files
apps/server     HTTP, sign-in, the assistant connection (MCP), the benchledger command
apps/web        The app, on a computer and a phone
skills          How assistants learn to use it well
```

Every screen, assistant and script goes through the same 26 operations, so they cannot
disagree. [How it works](docs/architecture.md) explains the parts, [DESIGN.md](DESIGN.md) how it
looks and speaks, and [the strategy](docs/strategy.md) why it is this way.

## Join in

BenchLedger is made by people who build things, and the most useful thing you can tell us is
where it got in your way at the bench. Open an [issue](https://github.com/newtonlorenz/benchledger/issues/new/choose),
start a [discussion](https://github.com/newtonlorenz/benchledger/discussions), or change it
yourself: `npm ci && npm run dev` is all the setup there is, and
[CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

Report security problems [privately](SECURITY.md). Licensed under [Apache-2.0](LICENSE).
