# Security

## Report a problem privately

Use **Security, Report a vulnerability** in this GitHub repository. Do not open an issue, and do not
send real workshop data, databases or keys. Say which version, what can happen, and how to see it with
invented data. Fixes go into the latest version.

## What BenchLedger protects, and how

**Who can open it.** A workshop that only its own computer can reach needs no password. When other
devices can reach it, the first person needs the setup code from the server's log, and chooses
between open to the network and a password. With a public address a password is required. Passwords
are stored with scrypt. Wrong attempts are limited to 5 in 15 minutes for each address. With IPv6,
where one person has many addresses, they are counted for each /64 network, and at most 20 for a /48.
After many failures from everywhere, checking gets slower and whoever has failed least goes first, so
one stranger cannot keep you out. Somebody with thousands of separate networks can still make signing
in slow or fail for a while. Browsers that are signed in already do not notice.

Changing the password signs every browser out. Keys and connected apps keep working until you end them.
The app and `benchledger password reset` say how many there are, and can end them all.

"Open to the network" means everyone on that network can see and change everything. Choose it only at
home, on a network you trust.

**The switch "Let your phone and other computers in".** It does what `--host 0.0.0.0` does, while
BenchLedger runs, and the same rules for names, origins, proxies and wrong passwords apply from the
first request on. It is stricter in these points:

- Only somebody who is signed in at the computer itself can turn it, on or off. It is refused for other
  devices, for anything that came through a proxy, and for every assistant's key.
- It never opens a workshop without a password. One is chosen in the same step, and cannot be removed
  while the switch is on. If the record of it is lost in another way, nobody gets in until the next
  start, and then the switch is off.
- It answers IPv4 only, and refuses visitors whose address is not a private one, also when the router
  or a provider passes them on.
- Turning it off closes every connection from outside, live updates included, and ends every other session.
- The choice is kept in the data folder. A zip backup does not carry it to another computer, and `--host` or
  `BENCHLEDGER_HOST` always wins over it. With either of them, in a container, or with a public address
  there is no switch.

It counts for every network the computer joins, so turn it off on a laptop before you use one you do not
trust. A program that runs on the computer itself, such as an assistant that can run commands, can reach a
workshop without a password like you do, and could turn the switch and choose the password. A password set
beforehand prevents that.

**Proxies and tunnels.** A proxy on the same computer makes every visitor look like you, so a workshop
without a password would be open to anyone who can reach the proxy. While it has no password because it
is only local, BenchLedger refuses requests that show signs of a proxy, and pages whose address it does
not know. A proxy that leaves no signs is not noticed. Always set the two settings below when you use one.

**Browsers.** Session cookies are `HttpOnly` and `SameSite=Lax`, and `Secure` on https. Changes
need a header that other sites cannot send, and requests started by other sites are refused. The
server answers only to names and addresses it knows, which stops DNS rebinding. The app runs under a
content security policy without inline scripts or outside sources, and cannot be framed.

**Assistants.** Each has its own key, which is shown once and stored only as a hash, with full or
read-only access. Keys cannot make other keys, change who has access, or export everything. Apps that
connect through the internet use OAuth 2.1 with PKCE, short-lived tokens and refresh tokens that work
once; one that turns up twice ends the connection. Return addresses must match exactly. Any app may
register, which gives it nothing until you allow it. Registrations are limited for each address, and the
oldest that never connected make room for new ones. Each key can follow live updates 6 times at once.

What an assistant writes is attributed to it and can be undone. Text in notes, files and links is
passed to assistants as information. An assistant can still be misled by it, so read what it did, and
give read-only keys where that is enough.

**Files.** Uploads are limited in size and total, checked against their hash, and never run. An upload
link works once and takes one sender at a time, and a refused upload leaves nothing on the disk. Models,
slices, boards and pictures are read one at a time in a process of their own. It is stopped when it
needs more than 700 MB of memory (less on a small computer) or 60 seconds, so a file made to use up
memory costs its preview and not the server. Downloads are sent as attachments with a policy that lets
nothing in them run. Names and paths from outside never decide where a file is stored.

The local bridge, which is also in the extension for Claude Desktop, opens files only in the folders you
chose when you set it up, and none when you chose none. An assistant cannot change that choice, and a
link that leads out of a folder is refused. Inside these folders an assistant can read every ordinary
file without asking you again, so choose the ones with your projects and not your whole home folder. The
bridge still refuses hidden files, places where programs and browsers keep their data, and files that
look like keys, logins or databases. An assistant that can run commands on your computer does not need
the bridge to read a file.

**Backups.** The zip you download in Settings has no password, sessions, keys or connected apps in it,
and the space they took in the copy is overwritten. It does show everything else in your workshop to
whoever has it. `benchledger restore` believes nothing in a zip: it checks the database and every file,
never writes to a place the zip names, and leaves out any key or password somebody put in. The folder that
`benchledger backup` makes is a full copy, with the hashes of the password and keys.

**What leaves your computer.** Nothing on its own. There is no telemetry and no update check. Links to
shops are stored, not opened. When an app connects through OAuth with a web address as its name, the
server reads that one document over https, from public addresses only.

## What it does not protect against

- Somebody with access to the computer or the data folder. Files and database are not encrypted.
- Plain `http` on a network where others can listen. Use https or a private network there.
- An assistant's own service. What it reads from your workshop is sent to the company that runs it.
- Unsafe parts, wiring or settings. Nothing recorded here makes a thing safe to use.

## If you put it on the internet

Use a proxy or tunnel that is kept up to date and adds https, set `BENCHLEDGER_PUBLIC_BASE_URL` and
`BENCHLEDGER_TRUST_PROXY`, choose a long password, keep backups elsewhere, and update when a new version
comes out. [Run it at home](docs/self-hosting.md) has the details.
