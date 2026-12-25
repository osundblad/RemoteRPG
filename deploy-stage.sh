#!/bin/sh
# Deploys the checkout as it is, uncommitted changes included, to stage: production's Compose stack on this computer,
# under its own project name, so with containers and volumes of its own (see README, "Stage"). Unlike deploy.sh it takes
# any branch and tags nothing; the image is labeled with the commit, and "-dirty" when there were uncommitted changes.
# Usage: ./deploy-stage.sh [env file, default .env.stage]
set -eu
cd "$(dirname "$0")"
ENV_FILE="${1:-.env.stage}"
if [ ! -f "$ENV_FILE" ]; then
  echo "No env file $ENV_FILE (see README, \"Stage\")" >&2; exit 1
fi
# Without a project name of its own, stage would be the project "remoterpg" (this folder's name), that is production's
# containers and data where production runs from this checkout.
PROJECT="$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' "$ENV_FILE" | tr -d "\"'")"
if [ -z "$PROJECT" ] || [ "$PROJECT" = remoterpg ]; then
  echo "$ENV_FILE must set COMPOSE_PROJECT_NAME to a name of its own (e.g. remoterpg-stage), not remoterpg" >&2; exit 1
fi
# Stage has a copy of production's campaigns, with the players' real Discord channels.
if [ "$(sed -n 's/^RRPG_DISCORD_ENABLED=//p' "$ENV_FILE" | tr -d "\"'")" != false ]; then
  echo "$ENV_FILE must set RRPG_DISCORD_ENABLED=false, or stage posts to the campaigns' real Discord channels" >&2
  exit 1
fi
# And a copy of its users, admins among them, whom a bot or a mail server would write to.
# In any of the ways Compose reads a line, for the commands typed by hand too.
for NAME in TELEGRAM_BOT_TOKEN RRPG_MAIL_HOST; do
  if grep -Eq "^[[:space:]]*(export[[:space:]]+)?${NAME}[[:space:]]*[=:][[:space:]]*[\"']?[^[:space:]\"']" \
      "$ENV_FILE"; then
    echo "$ENV_FILE must not set $NAME, or stage writes to production's users" >&2; exit 1
  fi
done
# What Compose finds in the environment wins over the env file, so it runs what was checked, whatever the shell had
# exported and however else the file may be read.
export COMPOSE_PROJECT_NAME="$PROJECT" RRPG_DISCORD_ENABLED=false TELEGRAM_BOT_TOKEN= RRPG_MAIL_HOST=
GIT_COMMIT="$(git rev-parse HEAD)"
DIRTY=""
if [ -n "$(git status --porcelain)" ]; then
  GIT_COMMIT="$GIT_COMMIT-dirty"
  DIRTY=", with uncommitted changes"
fi
export GIT_COMMIT
# A Caddyfile that Caddy does not take stops the deploy here, while everything still runs as before
./check-caddyfile.sh "$ENV_FILE"
docker compose --env-file "$ENV_FILE" up -d --build
# Caddy and the backup service do not see a new Caddyfile or backup script by themselves
./recreate-changed.sh "$ENV_FILE"
DOMAIN="$(sed -n 's/^DOMAIN=//p' "$ENV_FILE" | tr -d "\"'")"
echo "Stage ($PROJECT) runs $(git log --oneline -1 | cut -c1-72) from $(git rev-parse --abbrev-ref HEAD)$DIRTY: https://$DOMAIN"
