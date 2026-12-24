# Moving from BenchLedger 0.x

BenchLedger 1.0 keeps its data in a new way. One command copies your old workshop
into a new, empty data folder. The old folder is only read, so you can always go
back to it.

## 1. Get ready

- If you use the old phone app, open it once on your network so it sends anything
  it saved while offline.
- Stop the old server. Changes made while the copy runs would be missed.
- Copy the whole old data folder somewhere safe. It is the folder with
  `benchledger.sqlite` and `artifacts` in it. If you ran the old server in Docker,
  it is the folder you set as `BENCHLEDGER_HOST_DATA_DIR`.
- Get the new version and build it. [Run it at home](self-hosting.md#on-your-computer)
  shows how, and where the `benchledger` command below comes from.

## 2. Try it

```sh
benchledger migrate /path/to/old-data --dry-run
```

This reads and checks everything and changes nothing. You see how much was found,
how much would come over, what stays behind and why, and anything to look at by
hand. A backup made by the old version works in place of the data folder.

## 3. Bring it over

```sh
benchledger migrate /path/to/old-data --data /path/to/new-data
```

The new folder must be empty or not exist yet. Leave out `--data` to use the normal
place, `~/.benchledger`. If anything goes wrong, nothing is added and you can run
the command again.

### With Docker

Run the same two commands in the new container, with the old folder mounted
read-only. The result goes into the volume the example compose file uses:

```sh
docker compose -f deploy/compose.example.yml build
docker compose -f deploy/compose.example.yml run --rm -v /path/to/old-data:/old:ro benchledger benchledger migrate /old --dry-run
docker compose -f deploy/compose.example.yml run --rm -v /path/to/old-data:/old:ro benchledger benchledger migrate /old
docker compose -f deploy/compose.example.yml up -d
```

## 4. Start and check

```sh
benchledger --data /path/to/new-data
```

Go through the warnings from step 3, then look at a few things you know well:

- **Stock.** Amounts match what the old version showed, with their history. Items
  nobody had counted say so. Things you ordered that never got marked as arrived
  are open orders now, not stock.
- **Projects.** Revisions are versions, the parts list is the latest one, and work
  items are tasks. Plates you had planned are planned prints. Archived projects are
  still in the archive.
- **Files.** Uploads with the same name in one place are editions of one file.
- **Everything else.** Details with no field of their own are in the notes. Items
  you had deleted are in the archive.

Old IDs still work in search and with assistants. Everything has a short code too,
such as `I-12`.

## 5. Connect again

Passwords, team accounts and access tokens stay behind.

- Choose a new password when you first open BenchLedger.
- Connect each assistant again. Its old address or token no longer works.
- The old phone app does not connect to this version. Open BenchLedger in your
  phone's browser instead.

## Going back

Stop the new server and start the old one with its old folder, which is exactly as
you left it. Anything you changed in the new version stays in the new folder. To
start the move over, delete the new folder and repeat step 3.

Keep the old folder until you have used the new version for a while.
