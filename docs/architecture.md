# How it works

```text
 Assistants (MCP)      Phone and computer      Scripts
        \                     |                   /
         +------------ apps/server --------------+
                  access, HTTP, MCP, OAuth
                              |
                        packages/core
      contract  ->  operations  ->  rules  ->  store
                              |
              benchledger.db   files/   previews
```

## One set of operations

`packages/core/src/contract/ops.ts` defines all 26 operations: name, description, input
schema and output type. The HTTP API, the OpenAPI document, the MCP tools and the web
app's types all come from it. `Bench.run()` is the only way in, so validation, undo and
repeat protection apply to everybody. The 18 marked `tool: true` are what assistants see.

| Folder in `packages/core/src` | What lives there |
|---|---|
| `contract` | Operations, record types, errors, the 3D geometry format. No dependencies on Node, so the browser can use it |
| `ops` | What each operation does: finding things by name, reading, writing |
| `rules` | Stock arithmetic and what state a part is in. Plain functions |
| `store` | SQLite, transactions, activity and undo, search |
| `files` | Content-addressed storage and reading models, slices, boards and pictures |
| `legacy` | Bringing over a 0.x workshop |
| `demo` | The sample workshop |

## Every change is an activity

`store.write()` runs a change in one transaction and records who did it, a sentence that
says what happened, and the earlier state of every row it touched. The feed, live updates
and undo all use that record. Undo refuses when somebody has built on the change since, and
says what was added. A project that others have added parts to is not undone away.

Stock is the exception to "restore the earlier state": amounts are the sum of events
(counted, added, used, received), so undo adds an opposite event and later changes stay. An
amount that somebody counted after the change stays as counted.

One answer counts everywhere. A question can name the check, the part or the stock item it is
about. The answer then passes or fails the check, settles the part or becomes a count, in the
same change, so nobody is asked twice.

## Honest amounts

An amount is `counted`, `estimated` or `unverified`, and `null` when nobody knows. Rules
that combine amounts keep the weaker of the two. A part line is `have` only when enough
confirmed stock is free; anything doubtful is `check`. A part you print or build yourself is
`make` until it exists, and is never on the shopping list. Ordered goods are never stock until
they are marked as arrived.

## Reading files

Files are stored once under their SHA-256. A queue then reads each one in a separate process
with time and memory limits, because models from the internet can be broken or hostile.
It produces the facts in `meta`, a thumbnail, a sheet with several views for assistants to
look at, and compact geometry for the viewer. All of that can be deleted and made again.

## Access

`config.host` is the one answer to who can reach the workshop, and it is read for every request.
It is this computer alone until somebody starts the server with another `--host`, or turns on the
switch in Settings. `http/home-network.ts` then lets the running server listen on the network,
keeps the choice in the database, and closes everything from outside when it is turned off.

A workshop that only its own computer can reach is open. Reachable from the network, it is
claimed with a code from the log, and is then either open to that network or protected with a
password. On a public address, and with the switch on, a password is required. Assistants have their own keys, stored
as hashes, or connect through OAuth when there is a public `https` address. Keys cannot
manage keys, change access or export. More in [SECURITY.md](../SECURITY.md).

## The web app

React with Vite, plain CSS Modules, and one query cache that is refreshed by live updates.
Screens are in `screens/`, dialogs for adding things in `flows/`, shared parts in `kit/`. The
3D viewer is loaded only when a model is opened. [DESIGN.md](../DESIGN.md) has the rules.
