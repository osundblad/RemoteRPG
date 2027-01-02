# Stage: a test copy of production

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
# Only this computer reaches it: without this line, others on its network can too.
PUBLISH_ADDRESS=127.0.0.1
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
`COMPOSE_FILE`, as another Compose file could set all of this, unless `PUBLISH_ADDRESS` is `127.0.0.1`, as Docker
otherwise opens stage to the whole network, and unless `BACKUP_LOCAL_DIR` is a folder named `stage` (e.g.
`./backups/stage`): the backups delete old ones where they are put. Exported in the shell it wins, as for a deploy from
another checkout than the env file is in.

Once, on the development computer:

1. Point the name at this computer: `echo '127.0.0.1 stage.example.com' | sudo tee -a /etc/hosts`.
2. Add the redirects `https://<DOMAIN>/login/oauth2/code/google` (Google Cloud console, the sign-in client) and
   `https://<DOMAIN>/login/oauth2/code/discord` (Discord developer portal, OAuth2).
3. Deploy (below), then trust Caddy's local CA, so browsers accept stage's certificate. They must: the app sends
   `Strict-Transport-Security` with `includeSubDomains`, so a browser that has visited the real site refuses a
   subdomain's certificate it does not trust, with no way past the warning.

   ```bash
   docker compose --env-file .env.stage exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > /tmp/stage-root.crt
   # macOS
   security add-trusted-cert -r trustRoot -p ssl -k ~/Library/Keychains/login.keychain-db /tmp/stage-root.crt
   # trusted for SSL, not merely in the keychain
   security dump-trust-settings | grep -A3 'Caddy Local Authority'
   ```

   Then quit and restart the browser: Chrome remembers a certificate it has refused. Firefox keeps certificates of its
   own: set `security.enterprise_roots.enabled` to true in `about:config`. A browser using secure DNS (DNS over HTTPS)
   may skip `/etc/hosts`; if the domain has a wildcard DNS record, it then reaches the real server instead, which has no
   certificate for stage.

Then:

```bash
# builds and starts the checkout as it is, uncommitted changes included
./deploy-stage.sh
# replaces stage's data with production's newest backup (asks first, as restore.sh)
./stage-refresh.sh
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
