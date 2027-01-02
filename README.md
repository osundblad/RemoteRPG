# Welcome to RemoteRPG!

RemoteRPG is an ongoing project, and it's still under development. Things may change, features may be added, and occasionally things might break. Thanks for being part of the journey!

> [!WARNING]
> RemoteRPG is actively being developed. Expect changes, new features, and the occasional rough edge. Your patience is appreciated!

> [!TIP]
> You're welcome to run your own RemoteRPG server. Alternatively, [mail me](mailto:olle@eris.se) if you'd like to use my hosted server (at [eris.se](https://eris.se/)), which receives continuous updates as I improve the application. Especially, if you're playing Dungeons & Dragons as I know it is the most popular game, but I currently do not play it myself.

### 💬 Feedback is very welcome!

I'd love to hear what you think! Please share feedback about anything, by [email](mailto:remoterpg@eris.se) or as an [issue](https://github.com/osundblad/RemoteRPG/issues) (public). The app's **Feedback** page has both. Found a security hole? Please [report it privately](SECURITY.md) instead. Tell me:

- What works well?
- What is confusing or difficult to understand?
- What features are missing?
- What could be improved?

I know the help pages are still rather limited. In particular, I'd love to know which parts of RemoteRPG were difficult to understand or use. This helps me prioritize what needs better explanations and documentation.

**Thanks for trying RemoteRPG and helping make it better!**


# RemoteRPG — Setup

A shared tabletop for playing paper RPGs online. One person (the Game Master) hosts the server; everyone else just
opens a link in a browser.

- The GM uploads maps, draws on the board, and moves PC and NPC tokens. A campaign can have several maps, and
  the GM reveals them to the players one at a time.
- Players move their own PC token. The GM can optionally let players move every PC token and add their own tokens.
- Everything is synced live, so the players can be anywhere on the internet.
- Beyond the board: fog of war, walls, doors and lights, initiative with a fight tracker and log, character sheets,
  random tables, generators for map objects and backgrounds, and Universal VTT map import (`.dd2vtt`, `.df2vtt`,
  `.uvtt`). [USAGE.md](USAGE.md) and the step-by-step guides in [`guides/`](guides) describe them.

Stack: Spring Boot 4.2 (Java 25), WebSocket/STOMP, Postgres, Angular 22 and PixiJS 8.

This file contains setup instructions for RemoteRPG, if you want information on how to use it go to [USAGE.md](USAGE.md).

Made by Olle Sundblad, under the [MIT License](LICENSE). The app's **About** page (`/#/about`) credits the open source it is made with, and the object
generator's About dialog the projects its objects are ported from: [EZ-Tree](https://github.com/dgreenheck/ez-tree)
(MIT, © 2024 Daniel Greenheck) and [gl-rock](https://github.com/Erkaman/gl-rock) (MIT, Eric Arnebäck), whose license
notices are kept in `frontend/src/app/objects/ez-tree/` and `frontend/src/app/objects/gl-rock/`.

## Contents

- [Architecture](#how-it-fits-together)
- [Development setup](#run-it-for-development)
- [Internet hosting](#host-a-game-for-friends-over-the-internet)
- [Backups](#backups)
- [Stage](#stage)
- [Router configuration](#router-port-forwarding)
- [Running without Docker](#running-without-docker)
- [Configuration](#configuration)
- [Tests](#tests)
- [Troubleshooting](#troubleshooting)

## How it fits together

```
 Players' browsers  --HTTPS/WSS-->  Router  -->  Your computer
                                    (443, 80)     Caddy (TLS)  -->  Spring Boot (:8080)  -->  Postgres
```

Only the machine that hosts the game needs to be reachable from the internet. **Players need no router setup,
no VPN, and no software**: their browsers connect outbound to the host's address.

## Run it for development

Prerequisites: Java 25, Node.js 26 (as CI and the Docker image use), and Docker (Postgres runs in a Testcontainers container).

Use two terminals.

### Testcontainers support

This project
uses [Testcontainers at development time](https://docs.spring.io/spring-boot/reference/features/dev-services.html#features.dev-services.testcontainers).

Testcontainers has been configured to use the following Docker images:

* [`postgres:18-alpine`](https://hub.docker.com/_/postgres) for the development server, pinned to the digest
  production uses (`docker-compose.yaml`)
* [`postgres:latest`](https://hub.docker.com/_/postgres) for the tests


```bash
# Terminal 1: backend on http://localhost:8080 (starts its own Postgres in Docker, or reuses it)
./mvnw spring-boot:test-run

# Terminal 2: Angular dev server on http://localhost:4200 (proxies /api and /ws to the backend)
cd frontend
npm install
npm start
```

When Docker already uses port 8080, run both local processes together with the alternate backend port and proxy:

```bash
cd frontend
npm run dev:local
```

This starts Spring on `http://localhost:8082` and Angular on `http://localhost:4200`; Ctrl+C stops both. The local
proxy config is `frontend/proxy.local.conf.json`. Only when port 8080 is taken by something else: a second
development backend on the same reused database would delete what the first is using at startup (see the **stable**
names below), so the script will not start while one answers on port 8082 or a development backend is running
(`spring-boot:test-run` with `mvn` or `mvnd`, or `TestRemoteRpgApplication` from an IDE; that second check is skipped on
Windows). `npm run dev:local -- --replace` stops your own first, as Ctrl+C would, so that it writes what it holds, and
then starts (not on Windows).

Open <http://localhost:4200>.

The development backend listens on this machine only (`127.0.0.1`, the `loopback` profile that
`TestRemoteRpgApplication` adds; Angular's server proxies to it on localhost), and so does its database container
(published on `127.0.0.1` alone, `DevContainersConfiguration`): other devices on the network reach neither it nor
the development data. The container is named `rrpg-dev-postgres`, and Docker makes no second one of that name. A
stopped one is started again only when it is as the backend makes it (the pinned image, the data volume, nothing more
allowed than Postgres needs). A database container made otherwise (before these rules, with another image digest after
an update of production's, by another branch) is not used again, and the backend refuses
to start while it runs, naming it: stop every development backend, then `docker rm -f` the container it names (the one
`docker ps -a --filter volume=rrpg-dev-db` lists, never one picked by its image, which stage and the tests use too),
and the next start makes a new one on the same volume, with the data kept. To try the app from another device on
purpose (a phone, a second computer), open both to the network yourself: start the backend with
`SERVER_ADDRESS=0.0.0.0` in its environment (or
`-Dspring-boot.run.arguments=--server.address=0.0.0.0`; with `dev:local`, `SERVER_ADDRESS=0.0.0.0 npm run dev:local`)
and Angular with `npm start -- --host 0.0.0.0`. Only on a network you trust, and never with the made-up users (below):
anyone there can then use the development server as you do.

Campaigns and table projects whose names start with **stable** (any case, e.g. "Stable orcs") are kept between
restarts; every other one is deleted when the backend starts, so each run begins clean apart from those. Another
prefix: `./mvnw spring-boot:test-run -Dspring-boot.run.arguments=--rrpg.dev.keep-prefix=keep`. This needs
`testcontainers.reuse.enable=true` in `~/.testcontainers.properties`: the Postgres container is then kept running
between runs, and its data is in the Docker volume `rrpg-dev-db`, so it also survives a new container. When a
restart of Docker or the computer has stopped the container, the backend starts it again. To start over: stop the backend, `docker rm -f` the container that
`docker ps -a --filter volume=rrpg-dev-db` lists, and `docker volume rm rrpg-dev-db`. The tests always get a new,
empty database of their own.

To try the GM and a player on one machine, open the GM in a normal window and the player in a private/incognito
window. Each browser profile holds one login.

The object generator's statues are put together from drawn parts; `frontend/tools/statue-parts/README.md` explains
how to draw or add parts.

### Signing in during development

`npm run dev:local` starts the backend with a few made-up users to sign in as (the `dev-sign-in` profile), and opens
your browser on the page to choose one once both servers are up. `--sign-in=<who>` opens it signed in as that one
instead: `super`, `admin`, `user` (or `gm`: an approved user, who becomes the GM of the campaigns they create),
`pending` or `guest` (`picker`, the default, is the page itself). It opens
<http://localhost:4200/api/auth/dev?as=user&key=...> (say), which sends that user's form itself: the key is made anew
for each run and handed to the backend, which lets it work once, within ten minutes of starting, so a link made
anywhere else, and the same address opened again (from the browser's history, say), only marks the form, to press.
Copy the address without the key to a private window for a second person, and press the user there. With
`NODE_DEBUG=child_process`, which makes Node print the key, there is no key: press the user yourself. The page answers
this machine only: for others, for a host name other than localhost, and through a proxy or tunnel that says whom it
forwards for, it is not there, and the answer is the app's own for an unknown path. The backend listens on this
machine only (see above), but a relay of this machine's loopback put on the network (`ng serve --host 0.0.0.0`,
`ssh -L` or `-R` bound to every interface, `socat`, `kubectl port-forward --address 0.0.0.0`) connects from this
machine, and a client there may name localhost itself: no header check can tell it apart, so keep those off the
network while the made-up users are on. It will not start where Spring Boot is set to take addresses from forwarded
headers (a forwarded-header strategy, Tomcat's remote IP headers, a cloud platform). `npm run dev:local --sign-in=gm`
works too, and `-- --replace --sign-in=gm` restarts a running one with it. Without `dev:local`:

```bash
./mvnw spring-boot:test-run -Dspring-boot.run.profiles=dev-sign-in
```

`npm run dev:local -- --open` (or `./mvnw spring-boot:test-run` alone) starts the server where nobody signs in: anybody
may create a game, and nobody is a user, an admin or a superadmin there; it opens no browser.

With the made-up users, hosting needs a sign-in, as in production, and the home page links to **Development sign-in**
(<http://localhost:4200/api/auth/dev>), where you sign in as one of a few made-up users: Sigrid (superadmin), Ada
(admin), Ulla (approved user) or Pelle (waiting for approval), or sign out to be a guest. You switch between them
there at any time, without a restart: who is signed in belongs to the browser, not to the server. Being a campaign's
GM is no account role: whoever creates a campaign is its GM. Each starts with that role the first time; changes made
on the Users page are kept. Signing in starts a new browser session, so the browser's campaign logins end. Use a
private window for a second person. This sign-in is in the test sources only (`DevSignInConfiguration`), so it never
reaches the production jar.

## Host a game for friends over the internet

This runs everything (Postgres, the app and an HTTPS reverse proxy) with Docker Compose.

### 1. What you need

- A computer that stays on during the game, with Docker installed.
- A **domain name** pointing at your home's public IP address, because browsers need HTTPS to talk securely to
  the server. Free dynamic DNS services work well if your IP changes (for example, DuckDNS or No-IP).
  Create a name such as `myrpg.duckdns.org` and keep it updated with your public IP.
- [Router port forwarding](#router-port-forwarding) set up as below.

### 2. Start it

Put your settings in `.env.prod` (see [env files](#choosing-an-env-file) below), then:

```bash
docker compose --env-file .env.prod up -d --build
```

The first start builds the Angular app and the Spring Boot image, which takes a few minutes. Caddy then gets a
free HTTPS certificate from Let's Encrypt automatically. That only works once ports 80 and 443 are reachable
from the internet (see below).

Check that it is up:

```bash
docker compose ps
docker compose logs -f app caddy
```

Those are the containers' own output, of which Docker keeps the last 30 MB each. Caddy's access log, one JSON line per
request without cookies, rejoin keys or sign-in codes, is a file in the `caddy-logs` volume: a new one each day, the
older ones compressed and deleted after 14 days, as the terms of use (`TERMS.md`) say. Follow it with
`docker compose exec caddy tail -f /var/log/caddy/access.log`, and list the older ones with
`docker compose exec caddy ls -l /var/log/caddy`. Caddy compresses what it sends and lets browsers keep the app's scripts, whose names change with their content.

Open `https://myrpg.duckdns.org`. **Open the public address yourself too** (not `localhost`), because the
"Copy invite link" button builds the link from the address in your browser's address bar.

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

Caddy starts once the app answers (its health check), so `docker compose ps` shows the app as `healthy` when it is up.

#### Updating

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

Going back to an older version: one from before the baseline (V144, see
[A database from before the baseline](#a-database-from-before-the-baseline)) still runs on a database that it once ran
on, but refuses one that was made new from the baseline.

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
the files you need and delete them all, as below: else the newer version could later put one back onto what was played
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

The images (Postgres, Caddy, and the ones the app is built on) are pinned to a digest in `docker-compose.yaml` and
the `Dockerfile`, so a deployment never brings a new Postgres or Caddy unasked. To update one, look up the new digest
(`docker buildx imagetools inspect postgres:18-alpine`) and change it there; take a [backup](#backups) before a new
Postgres version. Dependabot proposes new digests weekly (a new digest of the same tag is how an image's security
fixes arrive), but no new major Postgres: that one cannot read the old one's data, so it is a dump and
[restore](#backups), not a new digest. `deploy.sh` removes the stack's images from before (those no container uses),
so replaced ones do not fill the disk.

Stop and start later:

```bash
docker compose --env-file .env.prod down        # stop (data is kept in Docker volumes)
docker compose --env-file .env.prod up -d       # start again
```

Everything (campaigns and their pictures) is in the Docker volume `db-data`. What could not be saved in it when the app
stopped is in `app-data`. Removing them, with `down -v` or by resetting Docker, deletes every campaign, and the only
copy of what was not saved; see [Backups](#backups) first.

### Choosing an env file

Rather than repeating `DOMAIN` and `POSTGRES_PASSWORD` every time, keep them in an env file and point Compose at
it with `--env-file`. The repo ships two profiles:

- **`.env.dev`** — committed, safe defaults for a local trial (`DOMAIN=localhost`, hosting gate off).
- **`.env.prod`** — your real production settings and secrets. Create it from the template and keep it out of git
  (`.env` and `.env.prod` are gitignored): `cp .env.example .env.prod`, then edit it.

```bash
# Production (your domain + secrets):
docker compose --env-file .env.prod up -d --build

# Local trial on https://localhost:
docker compose --env-file .env.dev up -d --build
```

A minimal `.env.prod`:

```
DOMAIN=myrpg.duckdns.org
POSTGRES_PASSWORD=i-have-a-long-password-becuase-it-is-safer
# prod: hosting a game needs a sign-in from an approved account (see AccessControl.md). Leave it empty to let anyone
# host, and edit every table project; Compose refuses to start while it is not set at all.
SPRING_PROFILES_ACTIVE=prod
```

The `--env-file` flag must come **before** the subcommand (`docker compose --env-file .env.prod up`). Without the
flag, Compose falls back to a `.env` file in this directory, if present. Use the same file for every
`up`/`down`/`logs` command so they target the same stack.

### Restricting who can run a game

By default, anyone who can reach the site can create a game (joining is always open). To limit hosting to specific
people, turn on the sign-in gate: people then sign in with Google, Discord or Telegram, and only approved accounts may
create a game. Players still join with just an invitation code and need not sign in (signed in, they see their games
on every device). [AccessControl.md](AccessControl.md) describes the model.

The gate needs Google or Discord, or both: a superadmin is known by an email one of them verified, so with neither
nobody could approve anyone. Telegram can be offered [beside them](#more-ways-to-sign-in-discord-and-telegram).

1. Set up one way to sign in, or both:
   - **Google:** create an OAuth 2.0 **Web application** client at <https://console.cloud.google.com/apis/credentials>,
     with the authorized redirect URI `https://<DOMAIN>/login/oauth2/code/google`. Its client id and secret go in
     `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
   - **Discord:** create an application at <https://discord.com/developers/applications>, open **OAuth2**, and add
     the redirect `https://<DOMAIN>/login/oauth2/code/discord`. Its client id and secret go in `DISCORD_CLIENT_ID` and
     `DISCORD_CLIENT_SECRET`.
2. Add these to your `.env.prod` (leave out the lines of the one you did not set up):

```
SPRING_PROFILES_ACTIVE=prod
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
DISCORD_CLIENT_ID=your-discord-client-id
DISCORD_CLIENT_SECRET=your-discord-client-secret
RRPG_SUPERADMINS=example@gmail.com,another.gm.example@gmail.com
```

Now the home page's **Game Master tools** (**Run your own game** for somebody without campaigns) show a
**Sign in with ...** button for each way set up (Google, Discord, Telegram) instead of the create form, and **Sign in**
at its top right offers the same to players.
Anyone can sign in: a new account waits for an admin's approval before it can create games, and the superadmins in
`RRPG_SUPERADMINS` are approved at once (by an email their sign-in verified: Google and Discord verify emails, Telegram
gives none). Roles are checked on every request, so taking an email off
`RRPG_SUPERADMINS` (and restarting) ends that superadmin's rights at once. Before user accounts the setting was called
`RRPG_GM_ALLOWLIST`: rename it to `RRPG_SUPERADMINS` in your env file. Setting `SPRING_PROFILES_ACTIVE` empty keeps
hosting open to everyone (as in `.env.dev`); Compose refuses to start when it is not set at all, so open hosting is
never what a forgotten setting gives.
The gate is also off in development (`-Pdev` / `ng serve`) and in the tests.

#### More ways to sign in: Discord and Telegram

Each way to sign in is offered only once it is set up. One person can have several ways to sign in and stays one user: a
way they add while signed in (**Ways to sign in...** in the menu with their name on the home page), or one whose email Google or Discord verified for them already (see
[AccessControl.md](AccessControl.md)). The same menu changes their display name, signs them out, and deletes their
account (**Delete account...**, which asks whether the campaigns they own with others in them go too, or stay with the
group).

- **Discord** beside Google, or Google beside Discord: set up the other as above. Discord, like Google, gives the
  account's email and whether it is verified, so a superadmin can sign in with either.
- **Telegram:** in Telegram, send `/newbot` to **@BotFather** and keep the token it gives; then `/setdomain` for that
  bot with your domain (Telegram only lets people sign in there, so not on localhost). Put the token in `.env.prod` as
  `TELEGRAM_BOT_TOKEN`. Telegram gives no email: admins recognize Telegram users by their name on the Users page.
  The bot also messages every admin and superadmin who has Telegram as a way to sign in (signed in with it once, or
  added it while signed in) when someone new signs up and waits for approval, with a link to the Users page. At most
  one such message comes per `RRPG_SIGNUP_INTERVAL` (10 minutes): those who sign up meanwhile are listed together
  once it has passed. It also tells a user with Telegram when a way to sign in is added to their account or removed.
  It also tells those admins when the app has not been able to use its database for a minute, or a campaign has not been
  saved for two, and once when it works again; each turns that off for themselves on the Users page, where **Send a test
  message** shows whether messages arrive. The app sends these itself. None comes when the server, its network or the
  app is down, or when the app can't start because the database is away. If the app restarts during an outage, no
  message says that it is over. To be told of those too, have a service outside the server check its address.

#### Emails about the ways to sign in

Users are told by email too when a way to sign in is added to their account or removed, once the server has a mail server
to send through; without one, everything else works the same. Use a mail service, or a mailbox that is only for this, not
your own: its password is kept on the server. In `.env.prod`:

```
RRPG_MAIL_HOST=smtp.example.com
RRPG_MAIL_PORT=587
RRPG_MAIL_USER=your-user
RRPG_MAIL_PASSWORD=your-password
RRPG_MAIL_FROM="RemoteRPG <noreply@example.com>"
```

The connection is always encrypted: from its start on port 465, which is the better choice where the mail server offers
it, with STARTTLS on any other. The mail service says which DNS records (SPF, DKIM) the domain of `RRPG_MAIL_FROM`
needs, without which the emails may land among the spam. An email that could not be sent is tried again for a day, and
is a warning in the app's log.

At most 200 emails are sent within a day, and at most 10 of them to one address; one counts once, however often it is
tried. Half of the 200 are about users an admin has approved, half about the others. The first half of either has room
for at most 10 emails about one user to the address of the way to sign in they had first, 6 to their other addresses,
and 5 more that tell whoever had a way for more than a day that it was removed, so that three or four users can use it
up; the rest is only for users who signed up more than a week ago, with at most 3 more about each, one of them kept for
the news of a way to sign in that was added. Those past a limit are tried again for a day too and then given up; the log
says so when a limit is reached and when an email is given up. Set `RRPG_MAIL_MOST_A_DAY` well below what the mail
service allows in a day, so that it does not refuse them: one it does not take is tried up to six times. A small number
is also used up sooner by somebody who wants to. A restart starts the count anew.

Restart with `docker compose --env-file .env.prod up -d` after changing `.env.prod`.

Telegram's and Discord's own sign-in pages show the bot's and the application's picture: give both the logo,
`frontend/public/logo-512.png`. For Telegram, send `/setuserpic` to @BotFather, pick the bot and send the picture; for
Discord, upload it as the **App Icon** under **General Information** in the developer portal. Where a larger square
picture is asked for (1024×1024), use `frontend/public/logo-1024.png`, the same picture; both are drawn from
`logo-avatar.svg`.

The terms of use (`TERMS.md`, the page `#/terms`, linked from the home page) are those of the server at eris.se: who
runs it, the contact address, where the data and backups are kept. On a server of your own, rewrite them for it (or
take them away) before others use it.

### Trying it locally with Docker first

`docker compose --env-file .env.dev up -d --build` serves <https://localhost> using Caddy's own local
certificate (your browser will warn about it once). Nobody else can reach it this way.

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
many are kept. `docker compose logs backup` shows what it did.

A backup has what the app had written by then: a game in play may be up to half a minute ahead of it (see
`RRPG_STORE_FLUSHDELAY`).

### Restoring a backup

`./restore.sh` puts a backup back (the env file is its second argument, `.env.prod` by default). This replaces every
campaign and user with the backup's, so whatever changed since the backup was made is lost.

```bash
./restore.sh                                              # the backups, and the databases kept by earlier restores
./restore.sh newest                                       # restores the newest backup
./restore.sh remoterpg-2026-11-20-0400.dump               # one by name (local/<name> or google-drive/<name> picks the folder)
./restore.sh ~/Downloads/remoterpg-2026-11-20-0400.dump   # a backup file anywhere on this computer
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
docker compose --env-file .env.prod stop caddy                     # nobody gets in until the newest version runs again
git fetch --tags && git checkout deployed-20270102-083735
docker compose --env-file .env.prod up -d --build db app backup    # the older version, without Caddy
./restore.sh <backup>                                              # only when it is a backup that is too old
git checkout main
docker compose --env-file .env.prod up -d --build                  # the newest version takes the database over
```

Leave `restore.sh` out when the server's own database is the one that is too old: it would replace that one. The older
version brings it to V144 as it starts; wait until `docker compose --env-file .env.prod ps` shows the app as healthy
before you go on. On a server whose database was made new from the baseline, the older version cannot start until
`restore.sh` has given it the backup: go on all the same.

## Stage

Stage is production's setup on a development computer: the same Compose stack, sign-in and data, at a name only that
computer reaches, so a change can be tried there before it reaches the real site. It runs beside the development
server, under a Compose project of its own (its own containers and volumes), and is set in `.env.stage`, which is
gitignored as it holds the sign-in clients' secrets:

```
# A project of its own: never "remoterpg", which is production's where production runs from this checkout.
COMPOSE_PROJECT_NAME=remoterpg-stage
# A subdomain of the real one, reached through this computer's hosts file only; Caddy's local CA certifies it.
DOMAIN=stage.example.com
CADDY_LOCAL_CERTS=local_certs
SPRING_PROFILES_ACTIVE=prod
POSTGRES_PASSWORD=...
# Production's sign-in clients, each with https://<DOMAIN>/login/oauth2/code/<google|discord> added as a redirect.
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
DISCORD_CLIENT_ID=...
DISCORD_CLIENT_SECRET=...
RRPG_SUPERADMINS=...
# Stage has a copy of production's campaigns, with their Discord channels: nothing is posted there.
RRPG_DISCORD_ENABLED=false
# Stage's own nightly backups stay on this computer.
BACKUP_LOCAL_DIR=./backups/stage
# Where ./stage-refresh.sh fetches production's newest backup (an ssh host and its backup folder).
STAGE_PROD_SSH=myserver
STAGE_PROD_BACKUP_DIR=/srv/backups/google-drive
```

A subdomain of the real domain, rather than a made-up name, is what Google accepts as a sign-in redirect (only names
under a public top-level domain, and localhost). Telegram's sign-in works on its bot's domain only, so not on stage.

Leave `TELEGRAM_BOT_TOKEN` and `RRPG_MAIL_HOST` out of `.env.stage`: stage has a copy of production's users, and would
write to real people. `deploy-stage.sh` and `stage-refresh.sh` stop when either is set, however the line is written:
they ask Compose how it reads the file (`check-stage-env.sh`). Without them it sends no Telegram messages and no emails.
Both also stop when it sets `BACKUP_GOOGLE_DRIVE_DIR`, as stage's backups could take the place of production's there, or
`COMPOSE_FILE`, as another Compose file could set all of this, and unless `BACKUP_LOCAL_DIR` is a folder named `stage`
(e.g. `./backups/stage`): the backups delete old ones where they are put. Exported in the shell it wins, as for a deploy
from another checkout than the env file is in.

Once, on the development computer:

1. Point the name at this computer: `echo '127.0.0.1 stage.example.com' | sudo tee -a /etc/hosts`.
2. Add the redirects `https://<DOMAIN>/login/oauth2/code/google` (Google Cloud console, the sign-in client) and
   `https://<DOMAIN>/login/oauth2/code/discord` (Discord developer portal, OAuth2).
3. Deploy (below), then trust Caddy's local CA, so browsers accept stage's certificate. They must: the app sends
   `Strict-Transport-Security` with `includeSubDomains`, so a browser that has visited the real site refuses a
   subdomain's certificate it does not trust, with no way past the warning.

   ```bash
   docker compose --env-file .env.stage exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > /tmp/stage-root.crt
   security add-trusted-cert -r trustRoot -p ssl -k ~/Library/Keychains/login.keychain-db /tmp/stage-root.crt   # macOS
   security dump-trust-settings | grep -A3 'Caddy Local Authority'   # trusted for SSL, not merely in the keychain
   ```

   Then quit and restart the browser: Chrome remembers a certificate it has refused. Firefox keeps certificates of its
   own: set `security.enterprise_roots.enabled` to true in `about:config`. A browser using secure DNS (DNS over HTTPS)
   may skip `/etc/hosts`; if the domain has a wildcard DNS record, it then reaches the real server instead, which has no
   certificate for stage.

Then:

```bash
./deploy-stage.sh       # builds and starts the checkout as it is, uncommitted changes included
./stage-refresh.sh      # replaces stage's data with production's newest backup (asks first, as restore.sh)
```

`deploy-stage.sh` takes any branch and tags nothing; the image's `revision` label is the commit, with `-dirty` when
there were uncommitted changes. `stage-refresh.sh` fetches the backup with `scp` and restores it with `./restore.sh
<file> .env.stage` (`./stage-refresh.sh <file>` restores a backup file you have instead); of the databases restores
keep, it leaves only the newest. Both stop unless the env file has `RRPG_DISCORD_ENABLED=false`, and `stage-refresh.sh`
unless the running app has it too, and neither a bot nor a mail server, and stage's backup service is there, with a
folder named `stage` and none for Google Drive: deploy stage first. Other commands take the env file as production's do,
e.g. `docker compose --env-file .env.stage logs app`.

Stage uses ports 80 and 443 and Postgres's 5432 on this computer, so it cannot run beside production or the
`.env.dev` trial on the same computer. With production's data, its Users page says backups go to Google Drive, which
stage has not set: its backups to Google Drive fail, and the local ones work.

## Router port forwarding

Set these up on your **router** (usually under "Port forwarding", "Virtual servers" or "NAT"), pointing at the
**LAN IP address of the computer running Docker**. Give that computer a fixed LAN IP or a DHCP reservation, or
the forwarding will break when its address changes.

| Protocol | External port | Forward to (internal) | Why                                                                                                |
|----------|---------------|-----------------------|----------------------------------------------------------------------------------------------------|
| TCP      | **443**       | `<server LAN IP>:443` | The game itself: the web page and the WebSocket (HTTPS/WSS).                                       |
| TCP      | **80**        | `<server LAN IP>:80`  | Needed by Let's Encrypt to issue and renew the certificate, and redirects `http://` to `https://`. |

That is all. Notes:

- **Do not forward** 8080 (the app) or 5432 (the database). In the Compose setup, the app is not published to the
  host at all, and the database only on the host's own loopback address (`127.0.0.1:5432`, for a database tool on
  the server itself); neither should ever be reachable from the internet.
- UDP is not needed. WebSocket traffic runs over the same TCP port 443.
- Also allow ports 80 and 443 in the host computer's firewall (on macOS: System Settings > Network > Firewall;
  on Linux: `ufw allow 80/tcp && ufw allow 443/tcp`).
- If you already run another web server on 80/443 on that machine, stop it or change the published ports in
  `docker-compose.yaml`.
- **Test from outside your network**, for example from a phone on mobile data. Opening your public address from
  inside your own Wi-Fi may fail on some routers (no "NAT loopback"), even if everything is correct.
- If port forwarding is impossible, you may be behind **CGNAT** (common with mobile broadband, some fiber and
  cable providers: your router's WAN IP differs from what "what is my IP" sites show). Ask your provider for a
  public IP, or use a tunnel instead (below).

### Without port forwarding: tunnels and hosted servers

- **Tunnels:** Cloudflare Tunnel or Tailscale Funnel expose the app to the internet without opening router
  ports and give you HTTPS. Point the tunnel at `http://localhost:8080`; to do that, run the stack without Caddy
  (see [Running without Docker](#running-without-docker)) or use `docker compose up -d db app` and add a
  `ports: ["8080:8080"]` entry to the `app` service. Set `SERVER_SERVLET_SESSION_COOKIE_SECURE=true` (already the
  default in `docker-compose.yaml`) because the tunnel serves HTTPS.
- **A small VPS:** run the same `docker compose up -d --build` on a cloud server and point your domain at it. Only
  ports 80 and 443 need to be open in its firewall.

## Running without Docker

Needs Java 25, Node.js, and a Postgres database you provide.

```bash
# 1. Build the Angular app and let Spring Boot serve it
cd frontend && npm ci && npx ng build --configuration production && cd ..
mkdir -p src/main/resources/static
cp -R frontend/dist/frontend/browser/. src/main/resources/static/

# 2. Build and run
./mvnw -DskipTests package
DB_URL=jdbc:postgresql://localhost:5432/remoterpg DB_USER=remoterpg DB_PASSWORD=remoterpg \
  java -jar target/RemoteRPG-0.0.1-SNAPSHOT.jar
```

The app listens on port **8080**. The database schema is created automatically.

This serves plain HTTP. That is fine on your own network, but for internet play put it behind HTTPS (Caddy,
nginx, or a tunnel). If you forward port 8080 directly you get **unencrypted** traffic, including the session
cookies. Only do that for a quick, private test with people you trust.
## Configuration

Environment variables used by the app:

| Variable                                   | Default                                      | Purpose                                                |
|--------------------------------------------|----------------------------------------------|--------------------------------------------------------|
| `DB_URL`                                   | (none: required)                             | Postgres JDBC URL; the app stops at once without it    |
| `DB_USER`, `DB_PASSWORD`                   | (none: required)                             | Database credentials                                   |
| `RRPG_ALLOWED_ORIGINS`                     | (empty: same origin only)                    | Extra allowed WebSocket origins, comma separated       |
| `SERVER_SERVLET_SESSION_COOKIE_SECURE`     | `false`                                      | Set `true` when served over HTTPS (Compose does this)  |
| `SERVER_SERVLET_SESSION_COOKIE_NAME`       | `SESSION` (Compose: `__Host-SESSION`)        | The session cookie; a `__Host-` name only over HTTPS, so no other site can plant a session. Changing it signs everybody out once |
| `RRPG_SUPERADMINS`                         | (empty)                                      | Superadmins' emails, comma separated (prod profile)    |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `unset`                                      | Google sign-in (prod profile); unset leaves it out. The gate needs Google's or Discord's |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | `unset`                                    | Discord sign-in (prod profile); unset leaves it out    |
| `TELEGRAM_BOT_TOKEN`                       | (empty)                                      | Telegram sign-in: the bot's token; empty leaves it out |
| `RRPG_SIGNUP_INTERVAL`                     | `10m`                                        | At most one Telegram message about sign-ups per this long; the others are told together |
| `RRPG_MAIL_HOST`, `RRPG_MAIL_PORT`         | (empty), `587`                               | The mail server that emails about a user's ways to sign in are sent through; empty: none are sent |
| `RRPG_MAIL_USER`, `RRPG_MAIL_PASSWORD`     | (empty)                                      | The user and password at the mail server               |
| `RRPG_MAIL_FROM`                           | (empty)                                      | The address the emails are from, such as `RemoteRPG <noreply@example.com>`; empty: none are sent |
| `RRPG_MAIL_MOST_A_DAY`                     | `200`                                        | The most emails sent within a day, to everybody together; those past it wait. `0` sends none, `1` only about approved users |
| `RRPG_PUBLIC_URL`                          | (empty; Compose: `https://<DOMAIN>`)         | The server's address, for links in its Telegram messages and emails and in the campaigns' Discord posts |
| `RRPG_DISCORD_ENABLED`                     | `true`                                       | Whether GMs may connect a Discord channel to a campaign (the server posts to Discord's webhooks); `false` hides it |
| `BACKUP_GOOGLE_DRIVE_DIR`                  | (empty: no Google Drive)                     | Folder Google Drive syncs, for backups (see Backups)   |
| `BACKUP_LOCAL_DIR`                         | `./backups`                                  | Folder for backups kept on the computer only           |
| `BACKUP_TIME_ZONE`, `BACKUP_HOUR`          | `UTC`, `4`                                   | When the nightly backup is made                        |
| `RRPG_IMAGES_PLAYERCAMPAIGNLIMIT`          | `1GB`                                        | Players may upload while a campaign's images are below, each picture counted whole also when its file is stored once with another's |
| `RRPG_PICTURES_CACHE`                      | `64MB`                                       | How much of the campaigns' pictures sent lately is kept in memory, so that the players of a campaign fetch them without the database (and up to half as much more while they are read); `0` keeps none |
| `RRPG_JOIN_MAXFAILURES`                    | `10`                                         | Wrong join codes a browser (or a user, or all the logins of one campaign), or an address, may try per window |
| `RRPG_JOIN_MAXFAILURESTOTAL`               | `300`                                        | Wrong join codes the whole server takes per window (signed-in users' do not count, nor are they stopped by it) |
| `RRPG_JOIN_MAXFAILURESKNOWNTOTAL`          | `300`                                        | Wrong join codes the whole server takes per window from guests with a campaign login, which the others' do not stop |
| `RRPG_JOIN_SHARED_ADDRESSES`               | (empty; Compose: `192.168.65.1`)             | Addresses of many people, not counted on their own: behind Docker Desktop on a Mac every player arrives from its gateway, and behind a router's NAT loopback every player at home from the router (e.g. `192.168.1.1`) |
| `RRPG_JOIN_WINDOW`                         | `10m`                                        | That window                                            |
| `RRPG_LEAVE_MAXPERHOUR`                    | `20`                                         | How many may leave one campaign within an hour          |
| `RRPG_MAXBODY`                            | `6MB`                                        | Largest request body other than a file upload (JSON)   |
| `RRPG_MAXOPENBODY`                         | `16KB`                                       | Largest request body of the routes open to anybody (signing in, creating and joining a campaign) |
| `RRPG_MAXBUFFERED`                         | `256MB`                                      | Request bodies held in memory at once by changes waiting for their campaign's turn; past it, 503 |
| `RRPG_REQUESTSINFLIGHT`                    | `16`                                         | Requests one browser (or address without a session) has handled at once; more wait, then 429 |
| `RRPG_SESSIONS_INMEMORY`                   | `true`                                       | Whether the sessions of browsers that are signed in or logged in to a campaign are kept in memory, so that their requests need no database; `false` reads and writes each on every request, as before |
| `RRPG_SESSIONS_KEPT`                       | `20000`                                      | How many such sessions are kept in memory at most; the others are read and written on every request |
| `RRPG_STORE_FLUSHDELAY`                    | `30s`                                        | How long what play changes (moves, drawings, notes, sheets, fog, turns, fights, the game time, the dice and fight logs) waits in memory before it is written, all of a campaign at once; a crash loses about this much |
| `RRPG_STORE_LOCKWAIT`                      | `2s`                                         | How long a write of the play state waits for a row something else has locked in the database, before it gives up: what waited in memory is tried again later, and a change saved at once is refused. With its unit, from `1ms` to less than `4s`, or the app does not start |
| `RRPG_STORE_CAMPAIGNIDLE`                  | `30m`                                        | How long a campaign nobody uses stays in memory, once everything of it is written |
| `RRPG_STORE_UNWRITTENDIR`                  | (the temporary folder; Compose: `/var/lib/rrpg`) | Where what could not be written when the app stopped is saved, as JSON, for 60 days |
| `RRPG_STORE_LOGSINMEMORY`                  | `32MB`                                       | About how much of all campaigns' dice and fight logs waits to be written before what comes is no longer kept in them (at most twice this, when many campaigns have a little each, and always 50 KB of each); it fills while the database is away. `16MB` to `256MB`, and more than the default only up to a sixteenth of the memory the app may use |
| `RRPG_FOG_THREADS`                         | `2`                                          | Threads that work out what is in view and lit in the background, and as many more for the maps that take long. More suit a server with many processors and many campaigns played at once. `2` to `256` |
| `RRPG_FOG_REQUESTTHREADS`                  | (half the processors, at least `2`)          | Threads that do it for what requests ask for. `2` to `256` |
| `RRPG_WEBSOCKET_READPACE`                  | `2MB`                                        | How much one board connection may send at once, and how much a second after that; the rest waits. `256KB` to `1GB` |
| `RRPG_CAMPAIGNS_TRASHTIME`                 | `30d`                                        | How long a deleted campaign can be restored, in whole days (`1d` to `3650d`). A shorter time counts for those in the trash already too: what has been there for longer is deleted for good soon after the start. Change `TERMS.md` with it, which says 30 days |
| `RRPG_LIBRARY_TRASHTIME`                   | `7d`                                         | The same for a picture deleted from the image library |

The sign-in gate for hosting is on only with the `prod` profile (`SPRING_PROFILES_ACTIVE=prod`); see
[Restricting who can run a game](#restricting-who-can-run-a-game).

Used by `docker-compose.yaml`: `DOMAIN` (default `localhost`), `POSTGRES_PASSWORD` (required) and
`SPRING_PROFILES_ACTIVE` (required, `prod` or empty); optionally the sign-in settings (`GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`, `RRPG_SUPERADMINS`), the
[mail](#emails-about-the-ways-to-sign-in) ones (`RRPG_MAIL_...`) and the [backup](#backups) ones. Supply
them with an env file: `docker compose --env-file .env.prod up -d --build` (or `--env-file .env.dev` for a local
trial). Compose reads the env file only for its own `${...}` substitution; nothing here is a Docker build
argument, so the same image works for every environment.

Uploaded images are stored in the database, with a limit of 100 MB per file for the game master and 10 MB for
players (PNG, JPEG, GIF or WebP). Players can upload only while the campaign's images take up less than 1 GB in all;
the game master is never stopped by that. Back up the `db-data` Docker volume if you want to keep your campaigns safe.

A single campaign can also be saved, from the **Campaign** page (**Files**): **Download campaign** downloads a
`.rrpg.zip` holding a `campaign.json` (settings, maps, tokens, walls, drawings, notes and fog of war) and every image
as a file. **Import as new campaign** turns such a file (up to 100 MB) into a new campaign on this or another server,
with you as its game master; players join it with its new invitation code. Participants are not exported, so PC tokens come
back unassigned. Admins find the same on the **All campaigns** page, for every campaign: **Download** on its row, and
**Import campaign**. A campaign's owner also downloads it, and deletes it, from its **...** on the home page. A deleted
campaign can be restored from the trash for 30 days (`RRPG_CAMPAIGNS_TRASHTIME`); its pictures take room in the database until it is deleted for good. The home
page's **Game Master tools** (**Run your own game** without any campaign yet) make a new campaign from a file too
(**Create from file...**): a campaign file, or a Universal VTT map (`.dd2vtt`, `.df2vtt`, `.uvtt`, or a ZIP holding one), which becomes its first
map with its walls, doors and lights.

**Switch**, to the left of a campaign's **Download** button, switches you to that campaign as its game master (it is
grayed out for the campaign you are in).

The page is for admins and superadmins, who sign in, so only with the sign-in gate on. They see every campaign on the
server and can delete it, restore it from the trash or delete it for good there, manage its images and give it to
another owner (**Change...** beside its owner: an approved user). Switching to a campaign and downloading it are for its
owner and superadmins only: the buttons show where you may use them. An owner set back to pending can switch to theirs
again once they are approved. A campaign whose owner deleted their account and
left it to the group has no owner: such ones are listed first, any admin can download them, and **Give to...** makes
somebody their owner. The home page's link says how many there are, and the admins with Telegram are told of new ones. Any other game master manages their campaigns from the home page (download, delete) and each one's
Campaign page (its images, the download and the import; an approved user can import, as they can create a campaign).

Admins and superadmins need not be in any campaign to use this page: the home page links to it (**All campaigns**)
once they are signed in. With the gate on, they also have a **Users** page (linked from the home page and the All
campaigns page): new users wait there for approval, and admins approve, block, unblock and rename them. Superadmins also
make, unmake and rename admins. Nobody can change a superadmin (they are in `RRPG_SUPERADMINS`) or their own account,
but for their own name.

On a phone or a tablet (any window up to 1100 pixels wide) the Users page shows a card for each new user, with
**Approve** and **Block**, and the others in a list below, where a tap on a name shows what can be done. An approved
card stays in its place while the page is open, with **Undo** to let the user wait again. Opened while signed out, as
from the link in the Telegram message, the page asks to sign in first and opens after that.

The **Limits** page (linked from the same places) shows how long names and texts, how many tokens, maps and other
things, and how large files may be, each with its default and what it can be set to. Superadmins change them, at once and
for every campaign: lower one when somebody overdoes something, without a new version. Nothing is deleted by it: what is
already over a limit stays and can be changed, but not grow. The one limit that acts on what there is: when the tables of
a campaign's linked projects are above theirs together, its sheets show `–` for the values that roll a table, so lowering
it can take values away from campaigns in play. Campaign and map files, Undo, and a GM's eraser (which
leaves pieces) can still go past it, and a party of up to 20 PCs with lights can always be copied to another map.
The server's log says which limit was changed, from what to what, and by which user. **Only changed** there lists those
that are not the default, to copy.

With the gate off nobody signs in, so anyone may create campaigns, and every game master of a campaign may delete it:
only run a server without the gate for people you trust.
## Tests

```bash
./mvnw test                                   # backend (needs Docker for Testcontainers), in two JVMs at once;
                                              # -DforkCount=1 runs the tests in one
./mvnw test -DexcludedGroups='docker | slow'  # the quick ones only, without Docker (tags: spring, docker, slow,
                                              # local-only; see TestTags in the test sources)
cd frontend && npx ng test --watch=false      # frontend unit tests
cd frontend && npm run test:coverage          # the same, with a coverage report in frontend/coverage/
cd frontend && npx ng lint                    # ESLint, with the Angular template and accessibility rules
cd frontend && npm run test:scripts           # the development scripts' own tests (dev:local)

# End-to-end browser test (GM + player). Start the backend and `npm start` first:
cd frontend && npx playwright install chromium   # once
npm run e2e
```

GitHub Actions runs the backend tests, the frontend checks (formatting, lint, types, unit tests, the development scripts' tests, build), the Docker image build and the end-to-end tests on every push to `main` and every pull
request: see `.github/workflows/ci.yml`.
## Troubleshooting

- **Browser says the connection is not private / no certificate:** Caddy could not get a certificate. Check
  `docker compose logs caddy`: ports 80 and 443 must be reachable from the internet and `DOMAIN` must resolve to
  your public IP.
- **Works on your Wi-Fi but not for friends:** the router forwarding is missing or wrong, a firewall blocks it,
  or you are behind CGNAT. Test from mobile data.
- **Page loads but the status stays "Reconnecting...":** the WebSocket is blocked. A proxy or tunnel in front of the
  app must allow WebSocket upgrades on `/ws` (Caddy does this by default).
- **"Port is already allocated" on start:** something else uses 80 or 443 on that machine.
- **Players cannot move a token and the view pans instead:** the token is not assigned to them. The GM selects the
  token and picks the player under "Controlled by", or ticks "Players can move all PC tokens".
- **Backend fails with `Connection refused` to Postgres:** outside the dev/Compose setups you must start Postgres
  yourself and set `DB_URL`, `DB_USER` and `DB_PASSWORD`.
