# RemoteRPG

A shared tabletop for playing paper RPGs online. One person (the Game Master) hosts the server; everyone else just
opens a link in a browser.

- The GM uploads maps, draws on the board, and moves PC and NPC tokens. A campaign can have several maps and
  the GM reveals them to the players one at a time.
- Players move their own PC token. The GM can optionally let players move every PC token and add their own tokens.
- Everything is synced live, so the players can be anywhere on the internet.

Stack: Spring Boot 4.1 (Java 25), WebSocket/STOMP, Postgres, Angular 22 and PixiJS.

## Contents

- [How it fits together](#how-it-fits-together)
- [Run it for development](#run-it-for-development)
- [Host a game for friends over the internet](#host-a-game-for-friends-over-the-internet)
- [Router port forwarding](#router-port-forwarding)
- [Running without Docker](#running-without-docker)
- [Playing](#playing)
- [Maps](#maps)
- [Rejoining](#rejoining)
- [Configuration](#configuration)
- [Tests](#tests)
- [Troubleshooting](#troubleshooting)

## How it fits together

```
 Players' browsers  --HTTPS/WSS-->  Router  -->  Your computer
                                    (443, 80)     Caddy (TLS)  -->  Spring Boot (:8080)  -->  Postgres
```

Only the machine that hosts the game needs to be reachable from the internet. **Players need no router setup,
no VPN and no software**: their browsers connect outbound to the host's address.

## Run it for development

Prerequisites: Java 25, Node.js 24 or newer, and Docker (Postgres runs in a Testcontainers container).

Use two terminals.

```bash
# Terminal 1: backend on http://localhost:8080 (starts its own throwaway Postgres in Docker)
./mvnw spring-boot:test-run

# Terminal 2: Angular dev server on http://localhost:4200 (proxies /api and /ws to the backend)
cd frontend
npm install
npm start
```

Open <http://localhost:4200>. The data in this mode is not kept between restarts.

To try the GM and a player on one machine, open the GM in a normal window and the player in a private/incognito
window. Each browser profile holds one login.

## Host a game for friends over the internet

This runs everything (Postgres, the app and an HTTPS reverse proxy) with Docker Compose.

### 1. What you need

- A computer that stays on during the game, with Docker installed.
- A **domain name** pointing at your home's public IP address, because browsers need HTTPS to talk securely to
  the server. Free dynamic DNS services work well if your IP changes (for example DuckDNS or No-IP).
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

Open `https://myrpg.duckdns.org`. **Open the public address yourself too** (not `localhost`), because the
"Copy invite link" button builds the link from the address in your browser's address bar.

Stop and start later:

```bash
docker compose --env-file .env.prod down        # stop (data is kept in Docker volumes)
docker compose --env-file .env.prod up -d       # start again
docker compose --env-file .env.prod down -v     # stop AND delete all data
```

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
POSTGRES_PASSWORD=choose-a-long-password
```

The `--env-file` flag must come **before** the subcommand (`docker compose --env-file .env.prod up`). Without the
flag, Compose falls back to a `.env` file in this directory, if present. Use the same file for every
`up`/`down`/`logs` command so they target the same stack.

### Restricting who can run a game

By default anyone who can reach the site can create a game (joining is always open). To limit hosting to specific
people, turn on the Google sign-in gate: only an allowlisted Google account may create a game. Players still join
with just a join code and never sign in.

1. Create an OAuth 2.0 **Web application** client at
   <https://console.cloud.google.com/apis/credentials>. Set the authorized redirect URI to
   `https://<DOMAIN>/login/oauth2/code/google`.
2. Add these to your `.env.prod`:

```
SPRING_PROFILES_ACTIVE=prod
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
RRPG_GM_ALLOWLIST=olle@eris.se,other-gm@example.com
```

Now the home page shows **Sign in with Google** instead of the create form until an allowlisted account signs in.
Anyone else is refused. Leaving `SPRING_PROFILES_ACTIVE` unset keeps hosting open to everyone (as in `.env.dev`).
The gate is also off in development (`-Pdev` / `ng serve`) and in the tests.

### Trying it locally with Docker first

`docker compose --env-file .env.dev up -d --build` serves <https://localhost> using Caddy's own local
certificate (your browser will warn about it once). Nobody else can reach it this way.

## Router port forwarding

Set these up on your **router** (usually under "Port forwarding", "Virtual servers" or "NAT"), pointing at the
**LAN IP address of the computer running Docker**. Give that computer a fixed LAN IP or a DHCP reservation, or
the forwarding will break when its address changes.

| Protocol | External port | Forward to (internal) | Why                                                           |
|----------|---------------|-----------------------|---------------------------------------------------------------|
| TCP      | **443**       | `<server LAN IP>:443` | The game itself: the web page and the WebSocket (HTTPS/WSS). |
| TCP      | **80**        | `<server LAN IP>:80`  | Needed by Let's Encrypt to issue and renew the certificate, and redirects `http://` to `https://`. |

That is all. Notes:

- **Do not forward** 8080 (the app) or 5432 (the database). In the Compose setup they are not published to the
  host at all, and they should never be reachable from the internet.
- UDP is not needed. WebSocket traffic runs over the same TCP port 443.
- Also allow ports 80 and 443 in the host computer's firewall (on macOS: System Settings > Network > Firewall;
  on Linux: `ufw allow 80/tcp && ufw allow 443/tcp`).
- If you already run another web server on 80/443 on that machine, stop it or change the published ports in
  `docker-compose.yaml`.
- **Test from outside your network**, for example from a phone on mobile data. Opening your public address from
  inside your own Wi-Fi may fail on some routers (no "NAT loopback"), even if everything is correct.
- If port forwarding is impossible, you may be behind **CGNAT** (common with mobile broadband, some fibre and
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

## Playing

1. The GM opens the site, enters a campaign name and their name, and clicks **Create game as Game Master**.
2. The GM sends the **invite link** (button "Copy invite link") or the 8-character **join code** to the players.
3. Players open the link, or enter the code on the front page, type a name, and join.
4. The GM uploads a map (right panel > Map, per map), then adds tokens (right panel > Token). A PC token is
   given to a player with "Controlled by"; the GM can change that later by selecting the token.
5. Under **Rules** the GM can tick **Players can move all PC tokens** (ignore ownership), **Players can add
   tokens** and **Players can draw**. With **Players can add tokens** on, players get the "Token" panel; their tokens are PC tokens that are
   automatically assigned to them (at most 10 per player). Only the GM can remove tokens.

### The Token panel

The right-hand **Token** panel shows the selected token's details when one is selected, and the add-token form
otherwise. The GM can select and edit any token; a player can select a token they control and edit it too:

- **Add a token (GM):** pick the type (PC or NPC), a name, a color, the controlling player (for PCs) and an
  optional picture, then **Add to board**. Players, when allowed, only get a name and color; their token is a PC
  assigned to them.
- **Add several NPCs at once (GM):** put a range like `[2-5]` in an NPC's name, for example `Orc [2-5]`, to add
  one token per number: Orc 2, Orc 3, Orc 4 and Orc 5. They are spread out so they do not land on top of each
  other. Ascending ranges up to 51 wide only; anything else is treated as a plain name.
- **Copy tokens from other maps (GM):** under **Copy from other maps**, tick tokens that live on other maps and
  press **Copy to this map**. A token already on this map is not offered again (NPCs are matched by name, a
  player's PC by its owner). Copies keep the look, owner, picture and description of the original.
- **Edit the selected token (GM):** change its **Name**, **Description**, **Color** and **Picture** (or **Remove
  picture**), the controlling player and vision (PCs), or **Remove from board**. The description is the GM's
  private note: it is never sent to the players.
- **Edit your own token (player):** a player who selects a token they control can change its **Name**, **Color**
  and **Picture**. The description, owner, vision and removal stay with the GM.

Controls:

| Action          | How                                                                   |
|-----------------|-----------------------------------------------------------------------|
| Move a token    | Drag it (Move tool). Players can drag the tokens they control.        |
| Pan the board   | Drag the background, or hold the right/middle mouse button anywhere.  |
| Zoom            | Mouse wheel / trackpad scroll.                                        |
| Draw            | GM, and players when the rule **Players can draw** is on: open **Drawing** in the left menu, select **Draw**, pick color and width, drag on the board. Or select **Line** (next to Draw) and click to drop straight, connected segments, or **Grid line** to have them snap to half squares like walls. Alt flips the snapping (Line snaps, Grid line places freely), and Shift keeps an unsnapped segment horizontal, vertical or at 45°; Escape or the end-line key (Space by default) finishes. |
| Erase           | Select **Erase**, then click or drag over a line, wall or door. Players (when they may draw) can only erase drawings made by players, not the GM's drawings, walls or doors. |
| Clear drawings  | **Clear player drawings** (GM, and players when they may draw) removes everything the players drew. **Clear all drawings** (GM only) removes every drawing. Both ask for confirmation and are greyed out when there is nothing to clear. |
| Edit a token    | Click it; the **Token** panel edits its name, color and picture (the GM also gets description, owner and vision). Players can edit the tokens they control. |
| Remove a token  | GM: click the token, then "Remove from board".                        |
| Wall / Door / Secret door (GM) | Open **Walls** in the left menu, pick a tool and a color, and drag. Ends snap to half squares (hold Alt to place freely). The five preset colors (black, stone grey, farmhouse ochre, earth brown and iron) can be changed under **Wall palette** in the settings; the drawing colors are under **Draw palette**. |
| Open/close door | GM: click the door with the **Move** tool. **Erase** removes walls. |
| Reveal a secret door | GM: click the dashed secret door with the **Move** tool. |

### Fog of war

Fog of war is set per map. Tick **Fog of war** under Rules (for the selected map tab) to hide the board from the players:

- **Field of vision** is what the PC tokens see right now. Each PC has a vision radius (default 6 squares; the GM
  changes it by selecting the token). Walls and closed doors block the view; open doors do not.
- **Explored** is everything the PCs have ever seen. Explored areas stay on the players' map, dimmed, and so do
  the drawings in them. NPC tokens are only shown while they stand in the field of vision.
- The GM sees everything, with the players' fog drawn as a light shade and hidden NPC tokens dimmed.

Walls, doors and secret doors all block the view. Each is drawn in the color the GM picked for it:

- **Wall** (a solid line): players see it as a sharp line once a PC has looked at it, and only the part
  that has been in view (in steps of half a square), so a long wall does not give away how far it runs. A wall that
  only touches the seen area, like the side of a passage behind a closed secret door, stays unknown.
- **Door** (a filled rectangle; only outlined when open): players see it once the centre of the door has been seen, but
  it blocks their view until the GM opens it by clicking it.
- **Secret door** (dashed for the GM): blocks the view like a wall, and players see it as just that, a plain wall in the
  secret door's color, so draw it in the color of the wall around it. Clicking it as GM *reveals* it: from then on it
  works as an ordinary door (players see it once the centre has been seen, and you open and close it by clicking),
  marked with a purple dashed outline.

Walls drawn before wall colors existed keep the old look: red for the GM and brown for players, doors orange (green when
open), hidden secret doors dashed purple.

The drawing tools and the wall tools sit in foldable sections of the left menu. With the rule on, players can draw, but they
cannot build walls or doors, and their drawings are never hidden by the fog.

Players cannot cheat by walking their PCs around: unless **Auto Update FoW** is ticked, moving
a PC reveals nothing. The field of vision and explored areas are only updated when the GM presses
**Update FoW** in the left menu, just below Move. With the option on, they follow the PCs, and changes to walls, doors or vision,
automatically. Auto recalculation is off by default. Changing a map's picture starts a new exploration on that map; growing the board keeps what has been explored.

The hiding happens on the server: NPC tokens in the dark, drawings, walls and doors in unexplored areas are never
sent to players, and unfound secret doors only ever reach them as plain walls, so inspecting the browser cannot
reveal them. **One exception:** the map picture itself is
sent in full and only covered by the fog on screen, so a technically skilled player could download it. If that
matters, split the map into parts or only upload what is already known to the party.

Anyone who has the join code can join the game, and there are no accounts. Treat the code like a password and
share it only with your group.

## Maps

A campaign has one or more maps, shown as **tabs** along the top of the board:

- Click a tab to look at that map. Tokens, drawings, walls, doors and fog belong to one map; the rules under **Rules**
  (move all PCs, add tokens, draw) apply to the whole campaign, while **Fog of war** and its options are per map.
- **+** adds a map (it opens straight away). Double-click a tab to rename it, **×** deletes it and everything on it.
  A campaign always keeps at least one map and has at most 20.
- The checkbox on each tab (GM only) **shows or hides the map for the players**. A new map starts hidden, except the
  first map of a campaign. Players only see the tabs of revealed maps; a hidden map is never sent to them, so its
  tokens and walls cannot be found by inspecting the browser. Hiding the map a player is looking at switches them to
  another revealed map. If no map is revealed, players see an empty board with a hint.
- Each map's token positions, fog and exploration are kept when you switch between maps or hide them.
- **Grid:** the **Grid** group under **Map** holds the **Overlay grid** checkbox, **Grid opacity** and **Grid color**. They are
  greyed out while Overlay grid is unticked. The **Overlay grid** checkbox (GM only) shows or hides the square grid over the picture, for the
  GM and the players, per map. It is on by default. Hide it when the picture already has its own grid. **Grid color**
  sets the color of the lines (white by default); pick one that stands out on your picture.
  **Grid opacity** is a slider (5-100%, 50% by default, per map) that makes the lines fainter or stronger. On top of
  that the grid fades out by itself when you zoom out: it is fully shown at about 32 pixels per square and gone below
  about 6, so a zoomed-out board is not covered in lines.
- **Image scale:** under **Map** (GM only) a slider scales the picture from 10% to 400% of its natural size, with a
  **Reset image scale** button, so the picture's own squares can be lined up with the overlay grid (70 pixels per
  square at 100%). The picture grows or shrinks from its own top-left corner, everybody sees the change live, and
  the board size, tokens and fog stay as they are. Uploading a new picture resets the scale to 100%.
- **Image position:** the **Image X** and **Image Y** fields under **Map** (GM only) move the picture on the board, in
  pixels from the board's original top-left corner (negative values move it up or left; 70 pixels is one square).
  The position does not change when the board grows up or left. **Reset image position** puts it back at the
  original corner. Together with the scale this lets you put the picture's own squares exactly on the overlay grid.
  Anything of the picture outside the board is cut off at its edge, so enlarge the board (or use **Fit to content**)
  if you need more room.
- **Board size:** every map has its own board size, 30 x 20 squares to begin with. Under **Map**, just below the
  background picker, the GM enters **Width** and **Height** in squares (up to 200) and presses **Set board size**. This works with or
  without a picture, so you can have a large empty grid. The board can only grow, not shrink. The 3 x 3 grid of
  buttons next to it picks the part of the board that stays in place: with the centre (the default) it grows the same
  on all sides, with the top left the board grows right and down, with the bottom right it grows up and left, and so
  on. Only whole squares are added, so with the centre picked and an odd number of new squares, the extra one goes
  right (or down). Growing never moves tokens, walls, doors, drawings, notes or the picture, and walls stay on the grid.
  **Fit to content** grows the board, by whole squares, on each side where something sticks out past the edge: the
  picture as scaled and placed, tokens, notes, walls and drawings. Uploading a picture sets the board to the
  picture's size (you can change it afterwards); a picture larger than the board is cut off at its edge. Growing keeps
  what the PCs have explored (the new squares start unexplored) and reveals nothing new; uploading a picture restarts
  the fog exploration of that map.

## Rejoining

Players have no accounts, but each player gets a secret **rejoin key** that proves who they are:

- **Same browser:** the key is remembered in the browser (local storage, per join code). **Leave** or closing the
  tab does not lose it. Entering the same join code again shows "Welcome back", fills in the name and gives the
  player back the same identity, including all their PC tokens. This also works for the Game Master (the button says
  "Rejoin as Game Master" when you enter the code of a game you ran).
- **New device or cleared browser data:** the GM opens **People** and clicks **link** next to the player and
  sends it to them privately. Opening the link (`.../#/join/CODE?key=...`) and pressing **Join** restores the
  player's identity on that device.
- The key is only shown to the GM, never broadcast to other players. Treat a rejoin link like a password: whoever
  opens it becomes that player. A link or key that does not match any player in that game simply joins as a new player.

## Configuration

Environment variables used by the app:

| Variable                  | Default                                      | Purpose                                              |
|---------------------------|----------------------------------------------|------------------------------------------------------|
| `DB_URL`                  | `jdbc:postgresql://localhost:5432/remoterpg` | Postgres JDBC URL                                    |
| `DB_USER`, `DB_PASSWORD`  | `remoterpg`, `remoterpg`                     | Database credentials                                 |
| `RRPG_ALLOWED_ORIGINS`    | (empty: same origin only)                    | Extra allowed WebSocket origins, comma separated     |
| `SERVER_SERVLET_SESSION_COOKIE_SECURE` | `false`                         | Set `true` when served over HTTPS (Compose does this)|
| `RRPG_GM_ALLOWLIST`       | (empty)                                      | Emails allowed to host, comma separated (prod profile)|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | (empty)                     | Google OAuth client, used by the `prod` profile      |

The Google sign-in gate for hosting is on only with the `prod` profile (`SPRING_PROFILES_ACTIVE=prod`); see
[Restricting who can run a game](#restricting-who-can-run-a-game).

Used by `docker-compose.yaml`: `DOMAIN` (default `localhost`) and `POSTGRES_PASSWORD` (required);
optionally `SPRING_PROFILES_ACTIVE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `RRPG_GM_ALLOWLIST`. Supply
them with an env file: `docker compose --env-file .env.prod up -d --build` (or `--env-file .env.dev` for a local
trial). Compose reads the env file only for its own `${...}` substitution; nothing here is a Docker build
argument, so the same image works for every environment.

Uploaded images are stored in the database, with a limit of 100 MB per file (PNG, JPEG, GIF or WebP). Back up the
`db-data` Docker volume if you want to keep your campaigns safe.

A single campaign can also be saved from the **Game sessions** page: **Export** downloads a `.rrpg.zip` holding a
`campaign.json` (settings, maps, tokens, walls, drawings, notes and fog of war) and every image as a file. **Import
campaign** turns such a file (up to 100 MB) into a new campaign on this or another server, with you as its game
master; players join it with its new join code. Participants are not exported, so PC tokens come back unassigned.

## Tests

```bash
./mvnw test                                   # backend (needs Docker for Testcontainers)
cd frontend && npx ng test --watch=false      # frontend unit tests

# End-to-end browser test (GM + player). Start the backend and `npm start` first:
cd frontend && npx playwright install chromium   # once
npm run e2e
```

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
