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
# Stage has a copy of production's campaigns, with the players' real Discord channels. What the shell exports would win
# over the env file.
unset RRPG_DISCORD_ENABLED
if [ "$(sed -n 's/^RRPG_DISCORD_ENABLED=//p' "$ENV_FILE" | tr -d "\"'")" != false ]; then
  echo "$ENV_FILE must set RRPG_DISCORD_ENABLED=false, or stage posts to the campaigns' real Discord channels" >&2
  exit 1
fi
GIT_COMMIT="$(git rev-parse HEAD)"
DIRTY=""
if [ -n "$(git status --porcelain)" ]; then
  GIT_COMMIT="$GIT_COMMIT-dirty"
  DIRTY=", with uncommitted changes"
fi
export GIT_COMMIT
docker compose --env-file "$ENV_FILE" up -d --build
# The Caddyfile is mounted as a single file: once git has replaced it, the running Caddy keeps seeing the old one (see
# deploy.sh). Start Caddy again when its copy differs.
if ! docker compose --env-file "$ENV_FILE" exec -T caddy cat /etc/caddy/Caddyfile | cmp -s - Caddyfile; then
  docker compose --env-file "$ENV_FILE" up -d --force-recreate caddy
fi
DOMAIN="$(sed -n 's/^DOMAIN=//p' "$ENV_FILE" | tr -d "\"'")"
echo "Stage ($PROJECT) runs $(git log --oneline -1 | cut -c1-72) from $(git rev-parse --abbrev-ref HEAD)$DIRTY: https://$DOMAIN"
