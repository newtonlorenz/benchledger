# Connect an assistant

BenchLedger works on its own. If you use Claude, ChatGPT or another assistant, it can look
things up in your workshop and write things down for you.

The quickest way is in the app: open **Connect an assistant**, choose yours, and say where you
use it. Two or three short steps follow, with the address and a key filled in, and the page
notices by itself when the assistant has got in. This page is the same information for
reading beforehand, or for doing it by hand.

An assistant needs two things: the address of your workshop with `/mcp` at the end, and a
key. The app makes the key. Give each assistant its own, and a name you will recognise, such
as "Anna's Claude". Then you see who did what, and can remove one without disturbing the
others. **What may it do?** is asked for every place: with **Only read** it can look but not
change anything.

## Which way in

There are three places to use an assistant, and each needs something else:

| Where you use it | What it takes |
|---|---|
| On the computer BenchLedger runs on | Nothing more. It works today |
| On another computer in the same network | Once, turn on **Let your phone and other computers in**. Then the same steps, with an address that works from there |
| Claude or ChatGPT in the browser or on a phone | An address on the internet. You sign in, and there is no key |

An address that starts with `http://localhost` works on that one computer only. **On another
computer** on the Connect page has the switch that lets others in, and goes on by itself once it
is on. In Docker, or when you started BenchLedger with `--host`, it shows the command instead.
[On your phone and other computers](self-hosting.md#on-your-phone-and-other-computers) says
more.

In the browser and on a phone, Claude and ChatGPT connect from their own servers. They cannot
reach a workshop that is only on your computer, so use their app on that computer. For experts
there is another way, an `https` address on the internet:
[Reach it from outside](self-hosting.md#reach-it-from-outside).

## Who can get in

Settings and the Connect page list every assistant with a key, what it may do and when it last
came. **Remove** ends it at once. What it wrote stays. **Rename** gives it another name from
then on, and what it wrote before keeps the old one.

**Not used yet** means that the key was made, but nothing has come in with it. It works, so if
you sent it to somebody there is nothing to do. A key is shown only once. If it is lost, press
**Continue** and then **Make a new key**, which ends the old one.

A new password does not stop assistants, because they do not use it. If somebody else may
have had the old one, choose **Disconnect all assistants too** when you change it, and connect
your own again.

## Claude on your computer

Download the extension from the Connect page (`benchledger.mcpb`) and open it. Claude asks
whether to install it, and then for the key. It runs a small program on your computer that
passes messages on.

It also asks for the folders Claude may attach files from, such as the one with your models.
Claude can take files from those and from nowhere else. Leave it empty if you would rather add
files yourself. You can change it later in Claude: Settings, Extensions, BenchLedger.

## ChatGPT on your computer

In the ChatGPT app, open Settings, MCP servers, and press **Add server**. Some versions keep
this under Plugins. Fill in:

| Box | What goes in |
|---|---|
| Name | `benchledger` |
| Type | Streamable HTTP |
| URL | `http://localhost:8792/mcp` |
| Headers, key | `Authorization` |
| Headers, value | `Bearer YOUR_KEY` |

Save, then press **Restart**. ChatGPT shares these settings with Codex, so if you use both,
this connects both.

## Claude Code

```sh
claude mcp add --transport http --scope user benchledger http://localhost:8792/mcp \
  --header "Authorization: Bearer YOUR_KEY"
```

## Codex

Put this in `~/.codex/config.toml`. The command line, the editor extension and the ChatGPT
app on your computer read the same file.

```toml
[mcp_servers.benchledger]
url = "http://localhost:8792/mcp"
http_headers = { Authorization = "Bearer YOUR_KEY" }
```

## Cursor

The Connect page has a button. By hand, in `~/.cursor/mcp.json`:

```json
{ "mcpServers": { "benchledger": {
  "url": "http://localhost:8792/mcp",
  "headers": { "Authorization": "Bearer YOUR_KEY" } } } }
```

## VS Code

The Connect page has a button. By hand, in `.vscode/mcp.json` or your user settings:

```json
{ "servers": { "benchledger": {
  "type": "http",
  "url": "http://localhost:8792/mcp",
  "headers": { "Authorization": "Bearer YOUR_KEY" } } } }
```

Do not commit a file that has your key in it.

## Antigravity

```sh
agy mcp add --type http -H "Authorization: Bearer YOUR_KEY" benchledger http://localhost:8792/mcp
```

## Claude and ChatGPT in the browser or on a phone

With a public `https` address set up:

- **Claude:** Customize, Connectors, Add custom connector. Enter
  `https://your-address/mcp`. Your workshop opens and asks you to sign in and allow it.
- **ChatGPT:** Add a custom connector with the same address in its connector settings.
  What it is called and which plans have it changes now and then.

No key is needed: you sign in with your own password, and can disconnect the app from
the Connect page at any time.

## Anything else

Programs that speak MCP over HTTP need the address and an `Authorization: Bearer` header.
Keys can also be made without the app: `benchledger token create "Zed"`.
Programs that only start a local command can use the bridge, a single file without
dependencies that needs Node.js:

```sh
curl -o benchledger-bridge.mjs http://localhost:8792/connect/bridge.mjs
BENCHLEDGER_URL=http://localhost:8792 BENCHLEDGER_TOKEN=YOUR_KEY node benchledger-bridge.mjs
```

To let the assistant attach files from your computer, add `--folders` and the full path of each
folder it may take them from. Without it, the bridge opens no files.

## Teach it good habits

Assistants get short instructions when they connect. Those that support skills work
better with the BenchLedger skill, which explains when to look things up, what to
write down and what to leave to you. Download it from the Connect page, or find it in
[`skills/benchledger`](../skills/benchledger/SKILL.md).

Then fill in **About this workshop** in Settings: your units, machines, how you like
things made, and safety rules. Every assistant reads it first.

## When it does not work

- **"Unauthorized"**: the key was mistyped or removed. Make a new one.
- **"BenchLedger does not know this address" (421)**: you opened the workshop by a name it does not
  know. Add the name to `BENCHLEDGER_ALLOWED_HOSTS`.
- **"This came through a proxy or tunnel that BenchLedger was not told about" (403)**: set the
  two settings the message names. [Reach it from outside](self-hosting.md#reach-it-from-outside)
  explains them.
- **Cannot connect from another computer**: BenchLedger answers only its own computer
  until you let others in, and `localhost` always means the computer you type it on. Choose
  **On another computer** on the Connect page: it has the switch for that, and the address to use.
- **The assistant does not use it**: say "look in BenchLedger" once, or install the skill.
