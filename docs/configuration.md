# Configuration

The settings of a server, for [your own computer](host.md) and [production](production.md) alike: who may create games,
the ways to sign in, every setting, and what admins do in the app.

- [Restricting who can run a game](#restricting-who-can-run-a-game)
  - [More ways to sign in: Discord and Telegram](#more-ways-to-sign-in-discord-and-telegram)
  - [Emails about the ways to sign in](#emails-about-the-ways-to-sign-in)
- [The terms of use](#the-terms-of-use)
- [All settings](#all-settings)
- [Pictures](#pictures)
- [Managing the server in the app](#managing-the-server-in-the-app)

## Restricting who can run a game

By default, anyone who can reach the site can create a game (joining is always open). To limit hosting to specific
people, turn on the sign-in gate: people then sign in with Google, Discord or Telegram, and only approved accounts may
create a game. Players still join with just an invitation code and need not sign in (signed in, they see their games
on every device). [AccessControl.md](../AccessControl.md) describes the model.

The gate needs Google or Discord, or both: a superadmin is known by an email one of them verified, so with neither
nobody could approve anyone. Telegram can be offered [beside them](#more-ways-to-sign-in-discord-and-telegram).

1. Set up one way to sign in, or both:
   - **Google:** create an OAuth 2.0 **Web application** client at <https://console.cloud.google.com/apis/credentials>,
     with the authorized redirect URI `https://<DOMAIN>/login/oauth2/code/google`. Its client id and secret go in
     `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
   - **Discord:** create an application at <https://discord.com/developers/applications>, open **OAuth2**, and add
     the redirect `https://<DOMAIN>/login/oauth2/code/discord`. Its client id and secret go in `DISCORD_CLIENT_ID` and
     `DISCORD_CLIENT_SECRET`.
2. Set these in your `.env.prod`, each once, with your own values (leave out the lines of the one you did not set up):

```
SPRING_PROFILES_ACTIVE=prod
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
DISCORD_CLIENT_ID=your-discord-client-id
DISCORD_CLIENT_SECRET=your-discord-client-secret
RRPG_SUPERADMINS=you@example.com,another.gm@example.com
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

### More ways to sign in: Discord and Telegram

Each way to sign in is offered only once it is set up. One person can have several ways to sign in and stays one user: a
way they add while signed in (**Ways to sign in...** in the menu with their name on the home page), or one whose email Google or Discord verified for them already (see
[AccessControl.md](../AccessControl.md)). The same menu changes their display name, signs them out, and deletes their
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

### Emails about the ways to sign in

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

## The terms of use

The terms of use (`TERMS.md`, the page `#/terms`, linked from the home page) are those of the server at eris.se: who
runs it, the contact address, where the data and backups are kept. On a server of your own, rewrite them for it (or
take them away) before others use it.

## All settings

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
| `BACKUP_GOOGLE_DRIVE_DIR`                  | (empty: no Google Drive)                     | Folder Google Drive syncs, for backups (see [Backups](production.md#backups))   |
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
`SPRING_PROFILES_ACTIVE` (required, `prod` or empty); optionally `PUBLISH_ADDRESS` (the address of this computer that
ports 80 and 443 are open on, every one unless set; `127.0.0.1` for this computer only), the sign-in settings (`GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`, `RRPG_SUPERADMINS`), the
[mail](#emails-about-the-ways-to-sign-in) ones (`RRPG_MAIL_...`) and the [backup](production.md#backups) ones. Supply
them with an env file: `docker compose --env-file .env.prod up -d --build` (or `--env-file .env.dev` for a local
trial). Compose reads the env file only for its own `${...}` substitution; nothing here is a Docker build
argument, so the same image works for every environment.

## Pictures

Uploaded images are stored in the database, with a limit of 100 MB per file for the game master and 10 MB for
players (PNG, JPEG, GIF or WebP). Players can upload only while the campaign's images take up less than 1 GB in all;
the game master is never stopped by that. Back up the `db-data` Docker volume if you want to keep your campaigns safe.

## Managing the server in the app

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
