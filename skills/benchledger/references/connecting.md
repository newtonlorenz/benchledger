# Connecting to BenchLedger

BenchLedger runs on the person's own computer or home server. Its page **Connect an assistant** makes a key and shows these steps with the key and the right address filled in, so send the person there first. Below, `BENCHLEDGER_ADDRESS` stands for the address they open in a browser.

Treat the key like a password. Never write it into a project file, a commit, a note or the chat. A key made with **Only read** shows only the reading tools.

## Apps that connect by address

Add an MCP server with the address `BENCHLEDGER_ADDRESS/mcp` and the header `Authorization: Bearer <key>`. This is the best way whenever the app can reach the address. For Claude Code:

```sh
claude mcp add --transport http --scope user benchledger BENCHLEDGER_ADDRESS/mcp --header "Authorization: Bearer $BENCHLEDGER_TOKEN"
```

## Claude Desktop

Download `BENCHLEDGER_ADDRESS/connect/benchledger.mcpb` and open it. Claude Desktop asks for the key and keeps it safe, and for the folders it may attach files from. The person chooses those, or none.

## Apps that start a local command

Download `BENCHLEDGER_ADDRESS/connect/bridge.mjs`. It is one file and needs only Node 18 or newer. Set it up as a command:

```json
{
  "command": "node",
  "args": ["/path/to/bridge.mjs", "--folders", "/path/to/the/projects"],
  "env": { "BENCHLEDGER_URL": "BENCHLEDGER_ADDRESS", "BENCHLEDGER_TOKEN": "<key>" }
}
```

With the bridge, `add_file` also takes the `path` of a file on this computer, of any size the server accepts. Only files in the folders named after `--folders` are taken, and without any the tool does not offer `path`. Which folders those are is for the person to say: do not add one that they did not name. Even there, the bridge refuses anything hidden, where programs keep their own data, and files that look like keys, logins or databases. The person can add any other file by hand: open the project, then **Files**, then **Add files**.

## Claude and ChatGPT on the web

These connect from the internet, so BenchLedger needs a public https address. Add a connector with `BENCHLEDGER_ADDRESS/mcp`, then sign in to BenchLedger and choose what the app may do. No key is needed. On a home network only, use one of the other ways.

## When it does not work

- **Not accepted, or 401:** the key was removed or copied wrongly. Pick the app again under **Connect an assistant** and use the new key.
- **Only reading tools:** the key can only read. Pick the app again and choose **Read and change**.
- **No answer:** BenchLedger is not running, or this computer cannot reach it. Open the address in a browser on the same computer to find out.
- **Tools are missing or look old:** reconnect the server in the app, so that it reads the list again.
