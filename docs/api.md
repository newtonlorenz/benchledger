# HTTP API

For scripts, dashboards and your own tools. Assistants use the same operations through
MCP, see [Connect an assistant](connect.md).

Every operation is one `POST` with a JSON body:

```sh
curl http://localhost:8792/api/ops/find_stock \
  -H "Authorization: Bearer YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"queries": ["M3 heat-set insert", "black PETG"]}'
```

```json
{ "ok": true, "result": { "results": [ ... ] } }
```

A change also returns `activity`, the code to pass to `undo`. When something is wrong:

```json
{ "ok": false, "error": { "code": "not_found", "message": "There is no project called \"Lmap\". Did you mean Pleated bedside lamp (P-1)?" } }
```

The full description of every operation, made from the same definitions the server checks
with, is at `/api/openapi.json`.

## Good to know

- **Names work.** Anywhere a code such as `P-1` or `I-12` is expected, a name does too. To change
  something, give the code or the whole name. If several match, the answer lists them.
- **Send only what changes.** Fields you leave out stay as they are. `null` clears one.
- **Repeat safely.** Send an `Idempotency-Key` header with a change. Sending the same request
  again returns the first answer and does nothing twice. If BenchLedger stopped before it could
  answer, the repeat is refused with `conflict` and tells you to look at what is there now.
- **Do not overwrite others.** Records have a `rev`. Send it back as `ifRev`, and the change is
  refused if somebody else was faster.
- **Not here is an answer too.** Each result of `find_stock` has `partial`. When it is `true`, nothing
  has every word you asked for, and `items` are only the closest. `search` says so with `closest`. `onOrder` lists what is on its
  way, also when it was never in stock.
- **Only a person knows what is the same.** A part or a thing to buy may carry `maybe`, something in
  stock with nearly the same name. It is a hint. Link it once somebody has said yes.
- **Codes:** `ok: false` comes with `invalid`, `not_found`, `ambiguous`, `conflict`,
  `forbidden`, `too_large`, `unsupported` or `busy`, and a message written for people.

## Files

```sh
# Send one. The query says where it belongs: project, version, item or run.
curl -T lid.stl "http://localhost:8792/api/files?name=lid.stl&project=P-1" -H "Authorization: Bearer YOUR_KEY"

# Get it back.
curl -OJ http://localhost:8792/api/files/F-12/content -H "Authorization: Bearer YOUR_KEY"
```

A file with a name that is taken becomes the new edition of the one that has it. With `&another=1` it
gets a number and both stay.

`/api/files/F-12/thumb` is a small picture and `/view` a larger one with several angles.
While BenchLedger is still reading a new file, both answer 204 with nothing in it.
`meta` in the record holds what was read from the file: size, print time, grams, settings,
components.

## Live updates

`GET /api/events` is a stream of server-sent events. Each `change` event says who changed
what: the operation, the codes and the activity code. Read what you need when one arrives. A key
can keep six of these streams open. A seventh closes its oldest.
