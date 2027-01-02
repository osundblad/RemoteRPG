#!/bin/sh
# Deploys the checkout as it is, uncommitted changes included, to stage: production's Compose stack on this computer,
# under its own project name, so with containers and volumes of its own (see docs/stage.md). Unlike deploy.sh it takes
# any branch and tags nothing; the image is labeled with the commit, and "-dirty" when there were uncommitted changes.
# Usage: ./deploy-stage.sh [env file, default .env.stage]
set -eu
cd "$(dirname "$0")"
ENV_FILE="${1:-.env.stage}"
if [ ! -f "$ENV_FILE" ]; then
  echo "No env file $ENV_FILE (see docs/stage.md)" >&2; exit 1
fi
# Stops when stage would be production, or could write to the real people it has a copy of
CHECKED="$(./check-stage-env.sh "$ENV_FILE")"
PROJECT="$(printf '%s\n' "$CHECKED" | sed -n 1p)"
BACKUP_LOCAL_DIR="$(printf '%s\n' "$CHECKED" | sed -n 2p)"
# What Compose finds in the environment wins over the env file, so it runs what was checked, whatever the shell had
# exported and however else the file may be read.
export COMPOSE_PROJECT_NAME="$PROJECT" RRPG_DISCORD_ENABLED=false TELEGRAM_BOT_TOKEN= RRPG_MAIL_HOST=
# With the Compose file named, no docker-compose.override.yaml is taken either; the separator is what would split its
# name into several.
export BACKUP_LOCAL_DIR BACKUP_GOOGLE_DRIVE_DIR= COMPOSE_FILE=docker-compose.yaml COMPOSE_PATH_SEPARATOR=:
export PUBLISH_ADDRESS=127.0.0.1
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
