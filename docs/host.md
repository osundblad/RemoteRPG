# Host a game from your own computer

For a Game Master who runs the server on their own computer, on game nights only if they like. Everything (Postgres, the
app and an HTTPS reverse proxy) runs with Docker Compose. You try it on your own computer first, which takes one
command, and open it to your friends after that.

- [1. Try it on your own computer](#1-try-it-on-your-own-computer)
- [2. What you need to let friends in](#2-what-you-need-to-let-friends-in)
- [3. Your settings](#3-your-settings)
- [4. Open your router](#4-open-your-router)
- [5. Start it](#5-start-it)
- [On game nights](#on-game-nights): starting, stopping, backups and updates
- [Without port forwarding: tunnels and hosted servers](#without-port-forwarding-tunnels-and-hosted-servers)
- [Running without Docker](#running-without-docker)
- [Troubleshooting](#troubleshooting)

For a server that is always on, read [Run it in production](production.md) first: it says what to do here, without the
trial.

## 1. Try it on your own computer

Install [Docker](https://docs.docker.com/get-started/get-docker/) and Git, then:

```bash
git clone https://github.com/osundblad/RemoteRPG.git
cd RemoteRPG
docker compose -p remoterpg-trial --env-file .env.dev up -d --build
```

The first start builds the app, which takes a few minutes. Then open <https://localhost>. Your browser warns about the
certificate once, as it is Caddy's own local one. Games are created without signing in here, so use the trial to look
around, not to play.

When you are done trying, remove it **with its data**:

```bash
docker compose -p remoterpg-trial --env-file .env.dev down -v
```

**Do this before you open your router in step 4**: in the trial anyone may create games. It also uses the ports your
real server needs. The trial has a database of its own, so this leaves the real server's campaigns alone, as long as the
command names the trial (`-p remoterpg-trial`). To keep a campaign you made in the trial, download it first
(**Campaign** page, **Files**, **Download campaign**), and import it later.

## 2. What you need to let friends in

- A computer that stays on during the game, with Docker installed.
- A **domain name** pointing at your home's public IP address, because browsers need HTTPS to talk securely to
  the server. Free dynamic DNS services work well if your IP changes (for example, DuckDNS or No-IP).
  Create a name such as `myrpg.duckdns.org` and keep it updated with your public IP.
- A router you can set up [port forwarding](#4-open-your-router) on, or a
  [tunnel](#without-port-forwarding-tunnels-and-hosted-servers) instead.

Your players need none of this: they only open a link in a browser.

## 3. Your settings

Your settings are kept in the file `.env.prod`, which Git ignores as it holds passwords. Make it from the template:

```bash
cp .env.example .env.prod
```

Then edit it. Set `DOMAIN` to your domain name and `POSTGRES_PASSWORD` to a long password of your own, and choose who
may create games on your server:

- **Only people you approve** (the choice for a server on the internet). Keep `SPRING_PROFILES_ACTIVE=prod`, set up
  sign-in with Google or Discord as in
  [Restricting who can run a game](configuration.md#restricting-who-can-run-a-game), and put your own email in
  `RRPG_SUPERADMINS`. Without Google's or Discord's sign-in nobody can create a game, you included.
- **Anyone.** Leave the value empty: `SPRING_PROFILES_ACTIVE=`. No sign-in to set up, but anyone who reaches the server
  may create campaigns, edit every table project, and change and delete the pictures of the image library. That is
  everybody once it is on the internet, as its certificate puts your domain name in public lists. So only for a server
  that nobody but people you trust can reach, and not with the router opened in step 4.

Players join with an invitation code and need not sign in, whichever you choose.

The smallest `.env.prod` with sign-in:

```
DOMAIN=myrpg.duckdns.org
POSTGRES_PASSWORD=a-long-password-of-your-own
SPRING_PROFILES_ACTIVE=prod
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
RRPG_SUPERADMINS=you@example.com
```

All other settings are optional: see [Configuration](configuration.md). After a change to the file, run the command of
step 5 again.

The `--env-file` flag names the file to use, and must come **before** the subcommand
(`docker compose --env-file .env.prod up`). Without it, Compose falls back to a `.env` file in this directory, if
present. Use the same file for every `up`/`down`/`logs` command so they target the same stack.

## 4. Open your router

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
  public IP, or use a [tunnel](#without-port-forwarding-tunnels-and-hosted-servers) instead.

## 5. Start it

```bash
docker compose --env-file .env.prod up -d --build
```

The first start builds the Angular app and the Spring Boot image, which takes a few minutes. Caddy then gets a
free HTTPS certificate from Let's Encrypt automatically. That only works once ports 80 and 443 are reachable
from the internet.

Check that it is up:

```bash
docker compose --env-file .env.prod ps
docker compose --env-file .env.prod logs -f app caddy
```

Caddy starts once the app answers (its health check), so `ps` shows the app as `healthy` when it is up.

Open `https://myrpg.duckdns.org`. **Open the public address yourself too** (not `localhost`), because the
"Copy invite link" button builds the link from the address in your browser's address bar.

The terms of use (`TERMS.md`) are those of the server at eris.se: [rewrite them](configuration.md#the-terms-of-use) for
yours, or take them away, before others use it.

## On game nights

The server need not run between the sessions. Stop and start it with:

```bash
# stop (data is kept in Docker volumes)
docker compose --env-file .env.prod down
# start again
docker compose --env-file .env.prod up -d
```

Stop it with `down` rather than by turning the computer off: a planned stop writes everything first, while a crash may
lose about the last half minute of play. Until you stop them, the containers start again by themselves after a crash,
and when Docker starts after a reboot (if Docker Desktop is set to start when you log in).

Everything (campaigns and their pictures) is in the Docker volume `db-data`. What could not be saved in it when the app
stopped is in `app-data`. Removing them, with `down -v` or by resetting Docker, deletes every campaign, and the only
copy of what was not saved.

**Backups.** The database is backed up once a day while the server runs, at 4 in the morning (UTC). A server that was
off then makes its backup soon after you start it, so *before* the evening's game: to have the game in it too, press
**Back up now** on the **Users** page, and wait until it says that the backup is done, before you stop. That page, for
superadmins, also chooses where the backups go. They go to a Google Drive folder at first, and fail until you either set
`BACKUP_GOOGLE_DRIVE_DIR` or choose **Local folder only**. Without sign-in there is no Users page: set
`BACKUP_GOOGLE_DRIVE_DIR` to a folder then, which can be any outside this checkout. To back up at once there, see
[Backing up without the Users page](production.md#backing-up-without-the-users-page). [Backups](production.md#backups)
has the rest, with how to restore one.

**Updates.** Take a backup first, as going back to an older version
[takes some steps](production.md#going-back-to-an-older-version). Then, in a checkout of `main` without changes of your
own:

```bash
git pull
./deploy.sh
```

It stops when somebody has a board open. It also refuses a checkout with changes of your own, such as your own terms of
use. Commit the files you changed by name (`git commit TERMS.md`), never all there is (`git add -A`), which may take in
backups or copies of your settings. Then, when nobody is playing, run this instead:

```bash
git pull --no-rebase && ./check-caddyfile.sh .env.prod &&
  docker compose --env-file .env.prod up -d --build &&
  ./recreate-changed.sh .env.prod
```

Each step runs only when the one before it went well: when Git reports a conflict, solve it first.

## Without port forwarding: tunnels and hosted servers

- **Tunnels:** Cloudflare Tunnel or Tailscale Funnel expose the app to the internet without opening router
  ports and give you HTTPS. Point the tunnel at `http://localhost:8080`, and run the stack without Caddy: add
  `ports: ["127.0.0.1:8080:8080"]` to the `app` service in `docker-compose.yaml`, and start it with
  `docker compose --env-file .env.prod up -d --build db app backup`. Name those three each time you start it, or Caddy
  starts too; `PUBLISH_ADDRESS=127.0.0.1` in `.env.prod` keeps it to this computer if it does. Keep the `127.0.0.1` of
  the port as well: without it, others reach the app past the tunnel, unencrypted. Or run it
  [without Docker](#running-without-docker).
- **A small VPS:** follow this page from step 2, without the trial, on a cloud server and point your domain at it. Only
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

Started so, the app does **not** read `.env.prod`: nobody signs in, and anyone who reaches it may create games, whatever
you chose in step 3. It also serves plain HTTP. Both are fine on your own network, with people you trust.

For internet play, put it behind HTTPS on the same computer (Caddy, nginx, or a tunnel) and start it with sign-in. Put
what is yours in a file `.env.jar`, which Git ignores as it holds passwords. Keep the single quotes, and use no `'` in a
value:

```
DB_URL='jdbc:postgresql://localhost:5432/remoterpg'
DB_USER='remoterpg'
DB_PASSWORD='a-long-password-of-your-own'
GOOGLE_CLIENT_ID='your-google-client-id'
GOOGLE_CLIENT_SECRET='your-google-client-secret'
RRPG_SUPERADMINS='you@example.com'
RRPG_PUBLIC_URL='https://myrpg.duckdns.org'
```

The settings that keep the server safe are in the command, where they win over the file's, and it stops when the file
cannot be read:

```bash
(set -aeu; . ./.env.jar; exec java -jar target/RemoteRPG-0.0.1-SNAPSHOT.jar \
  --spring.profiles.active=prod \
  --rrpg.auth.require-sign-in=true \
  --server.address=127.0.0.1 \
  --server.forward-headers-strategy=native \
  --server.servlet.session.cookie.secure=true \
  --server.servlet.session.cookie.name=__Host-SESSION)
```

In order: hosting a game asks for a sign-in; only the proxy or tunnel on this computer reaches the app; players who type
wrong codes are told apart by the address the proxy gives; and the session cookie is sent over HTTPS only, and taken from
this site alone.

The proxy must set `X-Forwarded-For` and `X-Forwarded-Proto` itself rather than pass on what a client sends, as the
`Caddyfile` of this repository does. Never forward port 8080 on your router: the traffic would be **unencrypted**,
including the session cookies.

## Troubleshooting

- **Browser says the connection is not private / no certificate:** Caddy could not get a certificate. Check
  `docker compose --env-file .env.prod logs caddy`: ports 80 and 443 must be reachable from the internet and `DOMAIN` must resolve to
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
