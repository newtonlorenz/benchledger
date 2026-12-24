# Contributing

Thank you for helping. The most useful thing you can bring is a real moment at a real
bench where BenchLedger got in the way. Tell us about it with the
[workflow form](https://github.com/newtonlorenz/benchledger/issues/new/choose), even if you
never write a line of code. Questions and ideas are welcome in
[Discussions](https://github.com/newtonlorenz/benchledger/discussions).

For anything larger than a fix, open an issue first so nobody works for nothing.

## Set up

You need Node.js 24.

```sh
npm ci
npm run dev -- --demo
```

Open <http://localhost:5173>. The core and server rebuild, and the app updates, as you save.
Leave out `--demo` to work with an empty workshop that is kept in `data/dev`.

[How it works](docs/architecture.md) shows where things are. [DESIGN.md](DESIGN.md) has the
rules for screens and words.

## Rules that do not bend

- **Synthetic data only.** No real stock, orders, project files, names, addresses, paths or keys
  in code, tests, screenshots or issues. `npm run privacy:scan` looks for the obvious ones.
- **Every change can be undone and says who made it.** Write through `store.write()`.
- **Never claim more than is known.** Not counted is not zero, ordered is not owned, a render is
  not a test.
- **It never buys, prints, heats, moves or flashes anything.** Nothing that does gets merged.
- **People and assistants can do the same things.** A new operation goes in the contract, and the
  app, MCP, HTTP and the skill follow.
- **Files and text from outside are not trusted.** New file readers run in the worker, with limits,
  and are tested with broken files.

## Checks

| While you work | Command |
|---|---|
| One area | `npx vitest run packages/core/src/rules` |
| Types | `npm run typecheck` |
| Screens in a real browser | `npm run build && npx playwright test` |
| Before a pull request | `npm run check` |

Browser tests need Chromium and WebKit once: `npx playwright install chromium webkit`. Coverage has to
stay above 80%. Tests should read like something a person does and what is saved afterwards;
`apps/web/src/testing/app.tsx` runs the whole app on a real in-memory workshop.

When a change makes the pictures in the README out of date, take them again with
`npm run build && npm run pictures`. They come from the sample workshop, and the script stops if
the conversation in the film is no longer true.

New words on screen belong in the [glossary](docs/words.md).

## Pull requests

Work on a branch. Say what changes for a maker or an assistant and how you checked it, with
pictures in light and dark, desktop and phone, when a screen changed. Keep commits focused. By
contributing you agree that your work is licensed under [Apache-2.0](LICENSE).

Report security problems [privately](SECURITY.md), not in an issue.
