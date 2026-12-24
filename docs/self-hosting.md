# Run it at home

BenchLedger is one program and one folder. There is no account, no cloud service and
nothing else to install.

## On your computer

```sh
npm ci && npm run build
npm start
```

It answers on <http://localhost:8792> and only this computer can open it. Your workshop
is in `~/.benchledger`; `--data /some/folder` uses another place.

`npm start` stands for `node apps/server/dist/cli.js serve`. The other commands on this
page are written as `benchledger ...`. To have that command, run
`npm link --workspace=@benchledger/server` once, or write
`node apps/server/dist/cli.js` in its place.

## On your phone and other computers

On the computer BenchLedger runs on, open **Settings** and turn on **Let your phone and other
computers in**. If the workshop has no password yet, you choose one first. Then the address
and a code for the camera of your phone are right there. The Connect page has the same switch.

On the phone, scan the code or open the address, type the password, and add the page to your
Home Screen. It then opens like an app, straight to what needs you.

- The switch works at once and stays as it is when BenchLedger starts again.
- It can only be turned at the computer itself, not from a phone and not by an assistant.
- Others get in with the password and only from your own network. The password stays for as long
  as the switch is on.
- Turning it off ends every connection from outside and signs everybody else out.
- It counts for every network the computer is in. On a laptop, turn it off before you use a Wi-Fi
  you do not trust.

If the address does not open on the phone, the firewall of the computer may be in the way: allow
connections for Node. A Wi-Fi for guests often keeps devices apart, so use the main one.

### Without the switch

You can also decide it when you start BenchLedger. Then there is no switch in the app:

```sh
npm start -- --host 0.0.0.0
```

It prints the address to open and a setup code, which proves that you are the person who
started it. It may ask for that code once. You then choose whether the workshop is open to
everyone on your network or asks for a password. Everything in your workshop stays as it is.
`--host 127.0.0.1` lets nobody else in, whatever the switch said before.

## On a home server, with Docker

```sh
docker compose -f deploy/compose.example.yml up -d --build
docker compose -f deploy/compose.example.yml logs benchledger
```

The log shows the setup code. The example runs as an ordinary user with a read-only
system, limited memory, and only its data folder writable. By default only the server
itself can open it. To let your network in, set `BENCHLEDGER_BIND_ADDRESS` to the server's
address, or to `0.0.0.0`. The app cannot do this from inside the container, so it shows this
command instead of the switch:

```sh
BENCHLEDGER_BIND_ADDRESS=0.0.0.0 docker compose -f deploy/compose.example.yml up -d
```

Large 3D models need memory while they are being read. If models of a million triangles
or more fail to show, raise `mem_limit` to 2g.

## Reach it from outside

claude.ai and ChatGPT need an `https` address on the internet, and so does your phone when
you are not at home. Use a tunnel or a reverse proxy you trust that adds `https`, and tell
BenchLedger the address:

```sh
BENCHLEDGER_PUBLIC_BASE_URL=https://bench.example BENCHLEDGER_TRUST_PROXY=1 benchledger
```

**Never leave these two settings out.** A workshop that only its own computer can reach has
no password, and behind a proxy or tunnel every visitor looks like that computer. Without the
settings, the whole internet could open it. BenchLedger refuses requests that show signs of a
proxy it was not told about and names the two settings, but some proxies leave no signs. If
you left the workshop open to your network, it does not refuse them at all.

- With a public address, a password is always required. Choose a long one.
- `BENCHLEDGER_TRUST_PROXY` is the number of proxies in front, usually 1. Wrong passwords are
  then counted for each visitor and not for all of them together. The proxy has to say who
  the visitor is. Most do. In nginx it is
  `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.
- Pass on the original `Host` header. Caddy and most tunnels do. In nginx it is
  `proxy_set_header Host $host;`.
- Turn off response buffering for `/api/events` and `/mcp`, so updates arrive at once.
- Allow uploads as large as your models. nginx refuses more than 1 MB until you set
  `client_max_body_size 200m;`.

Over plain `http` on your home network, browsers hold back two things on a phone: keeping
the screen on while you follow build steps, and copying with one tap in some of them. With
`https` both work.

If only your own devices need it, a private network such as a WireGuard mesh is simpler
and safer than a public address. claude.ai and ChatGPT cannot reach that.

## Backups

The database is copied to `backups` inside the data folder once a day, and the last
seven are kept. That protects against mistakes, not against a broken disk. For a full
copy, on another disk:

```sh
benchledger backup /mnt/backups/workshop-2026-01-31
```

It is safe while BenchLedger runs, and every file is checked. To put it back, into a new
folder:

```sh
benchledger restore /mnt/backups/workshop-2026-01-31 ~/benchledger-restored
benchledger --data ~/benchledger-restored
```

The password and the keys of your assistants are in this copy and still work, so keep it
where only you can read it. A file you remove from a project stays in the data folder, so that
Undo can bring it back. It still takes up space there and in this copy.

**From any device:** **Download a backup** in Settings gives you one zip. In it are your files
under their own names, all records as `workshop.json` for other programs, and the database.
Put it back the same way:

```sh
benchledger restore ~/Downloads/benchledger-2026-01-31.zip ~/benchledger-restored
```

If your browser unpacked the zip, give the folder instead. Every file is checked, and one that
is missing or damaged is named. The zip has no password and no keys in it, so set a password and
connect your assistants again. Files you had removed are not in it either. It holds up to 4 GB.
A bigger workshop needs `benchledger backup`.

**With Docker:** give the container a `/backups` folder as `deploy/compose.example.yml`
describes, and run `backup` in it:

```sh
docker compose -f deploy/compose.example.yml exec benchledger benchledger backup /backups/workshop-2026-01-31
```

A backup only goes back into an empty volume, so nothing is overwritten by accident. The first
of these lines **deletes the workshop you have now**. Run it when you are sure the backup is the
one you want. A zip from Settings works too, once it is in that folder:

```sh
docker compose -f deploy/compose.example.yml down --volumes
docker compose -f deploy/compose.example.yml run --rm benchledger benchledger restore /backups/workshop-2026-01-31 /var/lib/benchledger
docker compose -f deploy/compose.example.yml up -d
```

## Updating

Make a backup, then `git pull`, `npm ci`, `npm run build` and start it again. With Docker:
`git pull`, then the first command above. The database is brought up to date by itself.
Coming from 0.x, read [Moving from 0.x](migrating.md) first.

## Forgot the password

On the computer it runs on: `benchledger password reset`. In Docker:
`docker compose -f deploy/compose.example.yml exec benchledger benchledger password reset`.

This signs every browser out. Keys and connected apps do not use the password, so they keep
working, and the command lists them. End one with `benchledger token revoke <name or code>`.
If somebody else may have had your password, end them all, then connect your own again:

```sh
benchledger password reset --disconnect-all
```

## Settings

None are required. [.env.example](../.env.example) lists them all with an explanation.
