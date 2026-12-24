# BenchLedger: strategy and rebuild plan

Written 23 December 2026. This replaces the earlier roadmap, PRD and requirement
annexes, which remain in Git history.

## What it is

**BenchLedger is your workshop's memory. Your AI does the paperwork; you do the
hands-on work.**

A maker talks to several AI assistants while designing, sourcing, printing,
milling, soldering and testing. Every one of those chats starts from zero. None
of them knows what is in the drawer, what the printer can do, which version
fitted, what settings finally stuck, or what arrives on Thursday. BenchLedger is
the one place they all read from and write to, and the place the person looks
when they walk up to the bench.

## Why the first version never felt complete

An audit of the old product and of how it was really used found five causes. More
interface work could not have fixed any of them.

1. **It modelled evidence, not making.** Ninety-four agent tools, 30-odd tables
   and a vocabulary of confirmations, but no machines, no print log, no tests
   and no "what did we learn". The design, make, test, learn loop was missing, so
   agents kept it in hundreds of loose Markdown files instead.
2. **It was expensive for an AI to use.** About 115 KB of tool definitions before
   the first question, database-shaped operations, opaque IDs, and preview and
   commit steps. Agents could not upload a file at all.
3. **It asked people to do data entry.** Every inventory tool that fails, fails
   here: typing, counting and categorising cost more than they give back.
4. **The person had no job in it.** The screens were an administrator's view of
   records. Nothing said "here is what needs your hands" or "here is what your AI
   just did".
5. **Connecting was hard.** Token hashes in environment variables, no in-app
   setup, and no route for claude.ai or ChatGPT.

## Principles

1. **The AI is the main writer. The person is the main decider.** Agents record;
   people glance, answer, make, and correct.
2. **One call should be enough.** A tool matches an intention ("start a print",
   "what do I have?"), accepts names as well as IDs, takes batches, and returns a
   short briefing rather than a database row.
3. **Undo beats confirm.** Writes happen immediately, appear in a plain-English
   activity feed with the author, and can be reversed. Nothing is destroyed.
4. **Only a name is required.** Everything else can be added later, by anyone.
5. **Be honest about uncertainty, briefly.** A quantity is counted, estimated or
   unverified. An order is not stock. A model on screen is not a tested part.
6. **Read it from the file.** A sliced 3MF already knows the time, grams, nozzle,
   material and thumbnail. Never ask a person to type what a file contains.
7. **Learning compounds.** Settings that worked and lessons learned come back by
   themselves the next time a similar job starts.
8. **Your bench, your data.** One process, one folder, no cloud account, full
   export, and it never buys, prints, heats or moves anything.

## The loop

```text
 idea -> design -> source -> make -> test --+--> done
            ^                               |
            +------- next version ----------+
```

A **project** holds a goal and goes round this loop. Each lap is a **version**
with what changed, why, and a verdict. Everything else hangs from that spine.

| Thing | What it answers |
| --- | --- |
| Stock item | Do I have it, how much, where, and how sure are we? |
| Machine | What can it do, what is loaded, and what settings work on it? |
| Project | What are we making, why, and where do things stand? |
| Version | What changed, and did it work? |
| Part line | Is it here: have it, check first, on its way, to make, to buy, to decide? |
| Step | How do I build it, one thing at a time, at the bench? |
| Print or job | One go on a machine or at the bench: file, settings, material, how it came out |
| Check | What must be true, and what did we measure? |
| Note | A decision, fact, lesson or problem worth remembering |
| Task | What is next, and is it for the AI or for a pair of hands? |
| Order | What is coming, when, and for what? |
| File | The model, slice, board, firmware, photo or datasheet, with previews |

## Who does what

**For the AI: 18 tools.** `workshop_overview`, `search`, `fetch`, `get_project`,
`find_stock`, `get_shopping`, `recall`, `read_file`, `save_project`, `save_version`, `save_run`,
`save_stock`, `save_order`, `add_notes`, `ask_maker`, `add_file`, `undo`,
`remove`. Target: under 10,000 tokens for the full set. `ask_maker` puts a
question or a physical job in the person's queue, and the answer comes back to
whichever assistant asks next.

**For the person: five places.**

| Place | Its one question |
| --- | --- |
| Bench | What needs my hands, what is running, and what has my AI been doing? |
| Projects | Where does each build stand? |
| Stock | Do I have it, and where is it? |
| Shopping | What do I need to buy, and what is on its way? |
| Machines | What is loaded, and what settings work? |

Plus **Connect**: pick an assistant, copy one command, watch it connect.

## Identity

The surface makers actually work on is a cutting mat: deep green, ruled in
millimetres. It is the stage wherever a made object is shown, drawn to true
scale. Where things live is shown on **label tape**, the same label that prints
for the drawer. Orange means "needs you" and nothing else. Type is Atkinson
Hyperlegible Next, because a part number read at arm's length must not confuse
0 with O or 1 with l. Details are in [DESIGN.md](../DESIGN.md).

## Architecture

```text
 Claude, ChatGPT, Codex, Cursor ...      Phone and desktop browser
        | MCP (HTTP, or local bridge)            | HTTP + live events
        +---------------------+------------------+
                              v
                 apps/server   one Node process
                              |  access, MCP, OAuth, files, web app, CLI
                 packages/core  one set of operations
                              |  contract, rules, activity + undo, file analysis
                 one data folder: benchledger.db + files/
```

- **One contract.** Every operation is defined once with a schema. HTTP, OpenAPI,
  MCP and the web client are all generated from it or typed by it.
- **Activity is the backbone.** Every write runs in one transaction that records
  who, what, a readable sentence, and the before-state that makes undo possible.
- **Short codes are the identity.** `I-12`, `R-31`, `O-7`: easy to say, type,
  write on tape and scan. Old IDs still resolve after a migration.
- **SQLite and content-addressed files.** No external services. File analysis
  (3MF, G-code, STL, STEP, GLB, KiCad, images) runs in a separate, limited process.

### Decisions and what they trade

| Decision | Instead of | Because |
| --- | --- | --- |
| Two apps and one package | Five apps and seven packages | Layers existed to protect rules that are now small |
| Undo and versions on write | Preview, commit and evidence gates | Gates taught agents to work around the product |
| Phone web app | The Expo companion | One interface to finish properly. The native app speaks the old API and is retired on this branch |
| Own design system in plain CSS | Tailwind and shadcn | The look must belong to this product |
| MCP protocol 2026-07-28, plus older clients | v1 SDK | It is current and stateless; the SDK serves both |
| Built-in OAuth, used only over HTTPS | Tokens only | claude.ai and ChatGPT on the web need it |

### Kept from the old product

The CAD and KiCad parsers, QR encoder, SQLite wrapper, hardened request handling
(host allow-list, origin checks, session and token rules, safe downloads), backup
approach, privacy scan and container hardening. All were sound.

### Deliberately not here

Printer or CNC control, slicing, CAD editing, automatic purchasing, price
scraping, accounts for teams, and a hosted cloud service.

## Delivery

| Stage | Outcome |
| --- | --- |
| 1. Foundation | Contract, storage kernel with activity and undo, design system |
| 2. Backend | Operations, file analysis, server and access, MCP and OAuth, migration, demo workshop |
| 3. Interface | Bench, Projects, Stock, Shopping, Machines, Connect, phone bench mode |
| 4. Proof | Real-browser journeys, agents completing real jobs through MCP alone, migration of an old data folder |
| 5. Release | Security, accessibility and code review; docs, container, CI |

### Ready for release means

- A new user goes from start to a connected assistant answering a real question
  in under ten minutes.
- An agent given only the MCP connection can plan a project, check stock, log a
  print from a sliced file, record a result and recall it later.
- An existing installation migrates with nothing a person cares about lost, and
  the source folder is untouched.
- Every screen works at 390 px and 1440 px, light and dark, by keyboard, with no
  serious accessibility finding.
- Type checks, unit tests (80% coverage floor), browser tests, privacy scan,
  dependency audit and container smoke test pass.

Publishing, deploying over a live installation, and merging remain the owner's
decision.
