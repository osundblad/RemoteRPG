# Run it in production

For a server that is always on, on a machine of its own (a NUC or another small computer at home, or a hosted server).
First set it up as in [Host a game from your own computer](host.md), on that machine: install Docker and Git, clone the
repository as in its step 1, and go on from [step 2](host.md#2-what-you-need-to-let-friends-in) without starting the
trial, which is for your own computer; this page is what comes after. To try changes on a copy of it, see
[Stage](stage.md).

- [Updating](#updating)
- [Going back to an older version](#going-back-to-an-older-version)
- [New versions of Postgres and Caddy](#new-versions-of-postgres-and-caddy)
- [Logs](#logs)
- [Backups](#backups)
- [When play is saved](#when-play-is-saved)

## Updating

`deploy-production.sh`, described here, also tags the repository on GitHub, so it is for those who may push to it. With a
clone of somebody else's, run `git pull` and `./deploy.sh` on the server instead, as in
[On game nights](host.md#on-game-nights).

To deploy a new version, run `./deploy-production.sh HOST DIR` on your own machine, in a clean checkout of `main` as
GitHub has it (it refuses any other, files marked assume-unchanged or skip-worktree too; that guards against
accidents, not against something already running as you; `--force` is passed on), rather than `up -d --build` on the
server by hand. It pulls `main` in the server's checkout and runs `./deploy.sh` there over SSH, which builds only a
clean `main` that matches `origin/main` and records the commit in the image (see it with `docker inspect --format
'{{index .Config.Labels "revision"}}' remoterpg-app`; `deploy.sh` takes the env file as an argument, `.env.prod` by
default). Then it tags the commit `deployed-<UTC time>` on GitHub, a record anyone can look up of which commit was
deployed. The tag is pushed from your machine, on `main` as GitHub gave it before the deployment, and only when `main` has
not moved meanwhile: the server's deploy key is read-only, so that whoever takes the server over cannot write to the
repository, and nothing the server prints is run or tagged (it is shown as plain text in rows of at most 32 characters,
each marked `server: `, and the SSH session forwards nothing and signs in with a key only; a ruleset lets only
`deployed-*` tags in). The tag records that the server reported the deployment as done (its exit status), not what it runs.

A deployment restarts the server, which cuts off everybody who has a board open for some seconds and loses what it keeps
only in memory (Undo, dice logs). So `deploy.sh` asks the running server who is connected before the build, and again after
it, just before the restart; while anybody is, it stops and says how many, in how many campaigns. Deploy when the
game is over, or run `./deploy-production.sh HOST DIR --force` to deploy anyway. `./connected.sh` asks the same on its
own. The server answers on a management port that listens only inside its container (`docker-compose.yaml`), never
through Caddy; a server that cannot be asked (not running) does not stop a deployment.

Caddy and the backup service each read one file of the checkout, the `Caddyfile` and `backup/backup.sh`. A running
container does not see a new version of it, so `deploy.sh` and `deploy-stage.sh` end by starting again the one whose
file has changed (`recreate-changed.sh`). A backup under way then is cut short and not made
again until the next night; the Users page shows it as interrupted, and **Back up now** there makes one at once.
They then watch both for ten seconds: when one does not stay up, on a broken file say, the deployment fails and nothing
is tagged, though the new version of the app runs by then. A `Caddyfile` that Caddy cannot read stops the deployment
before that, with nothing built or started again, and before `deploy.sh` asks who is connected: Caddy reads it first in a
container of its own (`check-caddyfile.sh`). Correct the file and deploy again soon: it stays in the checkout, and the
site is down once Caddy starts again (after a crash or a reboot, say) and reads it. Correct it on `main`, not on the
server, where a changed file stops the next deployment (stage deploys its checkout as it is). One it can read but not
start with (an address the server does not have, say) is found only by those ten seconds.

## Going back to an older version

One from before the baseline (V144, see [A database from before the baseline](#a-database-from-before-the-baseline))
still runs on a database that it once ran on, but refuses one that was made new from the baseline.

One from before the HTTP sessions were kept as JSON (V130) cannot read those this one
keeps, and every request of a browser signed in or logged in to a campaign would fail until its session runs out
(12 hours unused). So, as you go back past V130, empty them too (everybody signs in again):
`docker compose --env-file .env.prod exec db psql -U remoterpg -d remoterpg -c 'DELETE FROM spring_session'`.
Do that while the app is stopped, or restart it right after: it keeps the sessions in use in memory.

An older version also needs the two columns that V132 dropped: as you go back past it, add them again, empty, before the
older version starts:
`docker compose --env-file .env.prod exec db psql -U remoterpg -d remoterpg -c "ALTER TABLE fog_state ADD COLUMN IF NOT
EXISTS sight BYTEA NOT NULL DEFAULT ''::bytea, ADD COLUMN IF NOT EXISTS lit_sight BYTEA" -c "UPDATE fog_state SET
sight = ''::bytea, lit_sight = NULL"` (the second part empties them when they are left from an earlier time). Reload the
boards that are open.
When you go on to the newer version again, forget what the older one did not keep up, just before you deploy:
`docker compose --env-file .env.prod exec db psql -U remoterpg -d remoterpg -c 'UPDATE fog_state SET dim = NULL'`. Leave
the two columns until the newer version runs, for the older one needs them until it stops; the newer one does not use them.

A version from before V134 neither puts back such files nor gives its saves an id. Before you go back past it, copy out
the files you need and delete them all, as in [When play is saved](#when-play-is-saved): else the newer version could later put one back onto what was played
meanwhile. A version from V134 on, but from before a file could have a campaign twice, puts back the one that fits and
keeps the other in the file: its log says once a day that it is not put back, which needs nothing done.

A version from before the volume `app-data` neither reminds of the files of what could not be written nor deletes them
after 60 days: before you go back past it, copy out those you need and delete them all, with
`docker compose --env-file .env.prod exec app sh -c 'rm -f /var/lib/rrpg/rrpg-unwritten-*'`.

The pictures stored before are cleaned once, by V133. An older version, from before uploads were cleaned, stores the ones
uploaded while it runs with all that their files say, and they stay so when you go on to the newer version.

A version from before V136 has a `backup/restore-db.sh` that refuses the backups made since V136, and the databases
that restores kept since then: "holds what no RemoteRPG backup has (functions in defaults, checks or indexes)". One from
before V143 refuses those made since V143 in the same way.
Nothing is wrong with them. Take that one script from the newer version, restore, and put the older one back: `git
checkout <newer commit> -- backup/restore-db.sh`, and after the restore `git checkout HEAD -- backup/restore-db.sh`.

While a version from before V135 runs, do not use **Delete all unused labels** in the image library: it does not know the
labels on the samples, and would delete those that no other picture has.

A version from before V140 has no travel maps, and cannot open a campaign that has them turned on, nor show the page All
campaigns while there is one. As you go back past V140, take a [backup](#backups), stop the app (what it still held is
written then), turn them off everywhere, and start the older version:
`docker compose --env-file .env.prod exec db psql -U remoterpg -d remoterpg -c "UPDATE game_session SET rules =
regexp_replace(regexp_replace(rules, '(\"tools\":\[[^]]*)\"TRAVEL\",?', '\1'), '(\"tools\":\[[^]]*),\]', '\1]')"`. The travel
maps are then ordinary, empty maps with hexes, and their land and sites stay in the database. Leave their settings alone
meanwhile: a map the older version saves is no travel map any more. When you go on to the newer version again, turn
**Travel maps (beta)** on in each campaign.

A version from before V141 cannot save travel maps until the database lets it leave out what it does not know. As you go
back past V141, take a backup, stop the app, and run this in `psql` (as above) before you start the older version:

```sql
ALTER TABLE travel_map ALTER painted DROP NOT NULL, ALTER side_roads DROP NOT NULL;
ALTER TABLE travel_site ALTER place SET DEFAULT 0;
```

It shows sites in the middle of their hexes, no roads along their sides and no pictures travel maps are painted over, but
all of it stays in the database. Meanwhile, do not delete pictures marked as unused, nor merge duplicates: it does not
know that those are used. Before you start the newer version again, stop the app and run:

```sql
UPDATE travel_map SET painted = decode(repeat('ff', (columns * rows + 7) / 8), 'hex') WHERE painted IS NULL;
UPDATE travel_map SET side_roads = decode(repeat('00', 3 * columns * rows), 'hex') WHERE side_roads IS NULL;
ALTER TABLE travel_map ALTER painted SET NOT NULL, ALTER side_roads SET NOT NULL;
ALTER TABLE travel_site ALTER place DROP DEFAULT;
```

## New versions of Postgres and Caddy

The images (Postgres, Caddy, and the ones the app is built on) are pinned to a digest in `docker-compose.yaml` and
the `Dockerfile`, so a deployment never brings a new Postgres or Caddy unasked. To update one, look up the new digest
(`docker buildx imagetools inspect postgres:18-alpine`) and change it there; take a [backup](#backups) before a new
Postgres version. Dependabot proposes new digests weekly (a new digest of the same tag is how an image's security
fixes arrive), but no new major Postgres: that one cannot read the old one's data, so it is a dump and
[restore](#backups), not a new digest. `deploy.sh` removes the stack's images from before (those no container uses),
so replaced ones do not fill the disk.

## Logs

`docker compose --env-file .env.prod logs -f app caddy` shows the containers' own output, of which Docker keeps the last 30 MB each. Caddy's access log, one JSON line per
request without cookies, rejoin keys or sign-in codes, is a file in the `caddy-logs` volume: a new one each day, the
older ones compressed and deleted after 14 days, as the terms of use (`TERMS.md`) say. Follow it with
`docker compose --env-file .env.prod exec caddy tail -f /var/log/caddy/access.log`, and list the older ones with
`docker compose --env-file .env.prod exec caddy ls -l /var/log/caddy`. Caddy compresses what it sends and lets browsers keep the app's scripts, whose names change with their content.

## Backups

The `backup` service in `docker-compose.yaml` backs up the database (every campaign, picture and user) every night,
with `pg_dump`, and whenever a superadmin presses **Back up now** on the **Users** page. That page also says where the
backups go and how the last one went, and lets superadmins choose:

- **Google Drive** (the default): a folder that Google Drive syncs, so each backup leaves the computer. Set it in
  `.env.prod`, e.g. `BACKUP_GOOGLE_DRIVE_DIR="/Users/me/Library/CloudStorage/GoogleDrive-me@example.com/My Drive/RemoteRPG backups"`
  (create the folder first). Without it, backups to Google Drive fail and say so.
- **Local folder only**: `BACKUP_LOCAL_DIR`, `./backups` next to `docker-compose.yaml` unless set. This guards
  against mistakes, not against losing the computer.

Each backup is a file `remoterpg-YYYY-MM-DD-HHMM.dump` (PostgreSQL's custom format). The newest 14 are kept, and of
older ones the newest of each of the last 8 weeks. The nightly one is made at `BACKUP_HOUR` (4 unless set) in
`BACKUP_TIME_ZONE` (UTC unless set, e.g. `Europe/Stockholm`); `BACKUP_KEEP_DAILY` and `BACKUP_KEEP_WEEKLY` change how
many are kept. `docker compose --env-file .env.prod logs backup` shows what it did.

A backup has what the app had written by then: a game in play may be up to half a minute ahead of it (see
`RRPG_STORE_FLUSHDELAY`).

### Backing up without the Users page

On a server without sign-in, this asks for a backup, which is made within about half a minute:

```bash
docker compose --env-file .env.prod exec db psql -U remoterpg -d remoterpg -c 'UPDATE backup_state SET requested_at = now()'
docker compose --env-file .env.prod logs -f --since 1m backup
```

Wait for the line `Backed up remoterpg-...`, and end the log with Ctrl+C. When it says that the backup failed, it says
why: most often that `BACKUP_GOOGLE_DRIVE_DIR` is not set.

### Restoring a backup

`./restore.sh` puts a backup back (the env file is its second argument, `.env.prod` by default). This replaces every
campaign and user with the backup's, so whatever changed since the backup was made is lost.

```bash
# the backups, and the databases kept by earlier restores
./restore.sh
# restores the newest backup
./restore.sh newest
# one by name (local/<name> or google-drive/<name> picks the folder)
./restore.sh remoterpg-2026-11-20-0400.dump
# a backup file anywhere on this computer
./restore.sh ~/Downloads/remoterpg-2026-11-20-0400.dump
```

It first restores the backup into a database of its own, `remoterpg_restore`, while the app keeps running, so a damaged
file changes nothing. The backup's SQL runs as a role that may only make tables in that database, and a backup that
holds more than RemoteRPG's tables (a function, a trigger, a view) is refused. It shows that database next to the live
one (schema version, campaigns, users) and asks you to type `restore`. Only then does it stop the app and the backup
service, swap the two databases by renaming them, and start both again, which takes about a minute. As it starts, the
app migrates an older backup to its own schema version. Everybody signs in again afterwards: a backup holds no
sign-ins, and those of an older one are not restored. A backup made by a newer RemoteRPG than the one running is
refused: deploy that version first. Where the backups go and how the last one went (the Users page) stay as they were.

The replaced database is kept as `remoterpg_before_<time>`, and `./restore.sh remoterpg_before_<time>` puts it back (the
one it replaces is kept in turn). Each kept database takes as much disk as the live one; drop it once you are sure:

```bash
docker compose --env-file .env.prod exec db dropdb -U remoterpg remoterpg_before_20261121_123728
```

To look at a backup without touching the live data, answer anything but `restore`: `remoterpg_restore` stays, for
`docker compose --env-file .env.prod exec db psql -U remoterpg -d remoterpg_restore`, until the next restore replaces it
(`./restore.sh remoterpg_restore` swaps it in later).

When a migration damaged the data, the app runs that migration again on the restored database. Deploy a fixed version of
the migration first (the app then refuses to start on the damaged database, which ran the old one), then restore: the
restored database never ran it, so the fixed one is what runs.

On a new computer: start the stack once (`docker compose --env-file .env.prod up -d`), then
`./restore.sh <path of the backup>`.

#### A database from before the baseline

The migrations V1 to V144 were replaced by one that makes a new database at V144, the baseline. A database at V144 is
taken over as the app starts. An older one (a backup from before 2027, or the database of a server not updated since) is
refused, by `restore.sh` and by the app, and nothing is changed: the last version before the baseline,
`deployed-20270102-083735`, brings it to V144 first. Take a [backup](#backups) of what runs now, then:

```bash
# nobody gets in until the newest version runs again
docker compose --env-file .env.prod stop caddy
# the older version, without Caddy; go on only when this went well
git fetch --tags && git checkout deployed-20270102-083735 &&
  docker compose --env-file .env.prod up -d --build db app backup
# only when it is a backup that is too old
./restore.sh <backup>
# the newest version takes the database over; each step only when the one before it went well
git checkout main && git pull --no-rebase &&
  docker compose --env-file .env.prod up -d --build
```

Leave `restore.sh` out when the server's own database is the one that is too old: it would replace that one. The older
version brings it to V144 as it starts; wait until `docker compose --env-file .env.prod ps` shows the app as healthy
before you go on. On a server whose database was made new from the baseline, the older version cannot start until
`restore.sh` has given it the backup: go on all the same.

## When play is saved

The containers start again by themselves after a crash, and when Docker starts after a reboot (if Docker Desktop
is set to start when you log in), until you stop them with `down`. The app exits when it runs out of memory, so it
is restarted rather than left running half broken.

The app keeps the campaigns in play in memory: what play changes (tokens moved, drawings, notes, sheets, fog, turns,
fights, the game time, and the dice and fight logs) reaches the database about half a minute later at most
(`RRPG_STORE_FLUSHDELAY`, 30 s), all of a campaign at once, so the database has each campaign as it was at one moment.
Only a change the database refuses is left out: it waits by itself, is tried again, and the log names it. A planned stop
(`down`, a deployment, `restore.sh`) writes everything first; a crash, or running out of memory, loses about that half
minute of play, or all of it since the database was last reached. That goes for a player's control of a token taken
away, and for a note, wall, object or clock hidden from the players, too; for a map hidden from them, and for the
players paused, when the database could not be reached meanwhile. The browsers' sessions (who is signed in, and logged
in to which campaign) are always in the database before they count; only when each was last used waits that half minute
too, so after a crash one may run out that much early. What could not be written when the app stopped (the database
gone, say) is saved as JSON in `RRPG_STORE_UNWRITTENDIR`, with Compose in the volume `app-data`, which a deployment
leaves alone. The next start puts it back before anybody can play, and deletes the file, when the database still has the
campaign as it was when the app stopped: each save has a random id (table `campaign_save`), and the file names the one it
goes on from. When it does not (a backup was restored, somebody has played on), when the file is for other versions of the
database's tables (a deployment with a migration came in between), or for what the database refuses, the file stays; the
log says so then and once a day after, and it is deleted after 60 days. Lines of the dice and fight logs that the
database refuses are not kept: the app's log says how many. Of two files with the same campaign the later is put back,
and the older never while the later could still be, or cannot be read. One file has a campaign twice when a save of it
was still under way as the app stopped: once for each way that save can have ended. The database fits only one of them,
which is put back, and the other is dropped.
The play state is saved first, and then, in its place, the same with the dice and fight logs of as many campaigns as the
next start has the memory to read, those with the fewest first. The app's log says when they are saved too, and of how
many campaigns they are left out.
To look at the files that are left: `docker compose --env-file .env.prod cp app:/var/lib/rrpg ~/rrpg-unwritten` (after
`down`, start the app first), outside the checkout, as they hold what only the GMs may see, and invitation codes; delete
the copy afterwards. Putting one back by hand may bring back what somebody has deleted since.

When the database goes away while the files are put back, or has no room left on its disk, the app does not start, and
Docker starts it again and again until it can: make room, and it goes on by itself. Only when that cannot be done, start
the app without the files, whose changes are then lost to the game: stop it, copy the files out, and delete them, which
works without a running app:
`docker compose --env-file .env.prod stop app`,
`mkdir -m 700 ~/rrpg-unwritten && docker compose --env-file .env.prod run --rm -T --no-deps --entrypoint tar app -c -C
/var/lib/rrpg . | tar -x -C ~/rrpg-unwritten`, look that they are there, then
`docker compose --env-file .env.prod run --rm --no-deps --entrypoint sh app -c 'rm -f /var/lib/rrpg/rrpg-unwritten-*'`
and `docker compose --env-file .env.prod start app`.

A new campaign, map or member, and a change to the settings of the campaign or a map (what the players may do), are
written at once, with what waited of the campaign; a map shown to the players or hidden from them, and the players
paused, right after, as soon as the database can be reached. A game in play goes on while the database cannot be
reached: its changes wait, and are written when it can be again. From the first that needs it in vain, the app asks it
every five seconds whether it is back, and refuses at once what needs it (joining, a new map, an upload) rather than
having everybody wait. After two minutes the campaign's game masters are told that the game is not saved. A single
change the database refuses is not told them: only the log names it, and the app's `playState` health is down. Of the
logs only about 4 MB a campaign wait, of which rolls leave a quarter to the fights, and 32 MB in all unless set
(`RRPG_STORE_LOGSINMEMORY`; whatever the others have, 250 KB of each campaign up to twice that in all, and always 50 KB):
what comes after that is not kept.
