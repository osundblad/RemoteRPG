#!/bin/sh
# Says the Compose project of stage's env file, and stops when stage could be production or write to real people with
# it: stage has a copy of production's campaigns, with the players' real Discord channels, and of its users, admins
# among them, whom a bot or a mail server would write to. deploy-stage.sh and stage-refresh.sh run it first.
# Compose itself is asked how it reads the file, as there are many ways to write a line, and a command typed by hand
# (docker compose --env-file .env.stage ...) goes by nothing else.
# Usage: ./check-stage-env.sh ENV_FILE
set -eu
cd "$(dirname "$0")"
ENV_FILE="${1:?Usage: ./check-stage-env.sh ENV_FILE}"

# What the shell has exported would win over the file
unset COMPOSE_PROJECT_NAME RRPG_DISCORD_ENABLED TELEGRAM_BOT_TOKEN RRPG_MAIL_HOST
# Of the bot and the mail server only whether they are set, so that no secret is shown. The name here is the one Compose
# gives when the file has none: production's, which is refused below.
if ! READ="$(docker compose --env-file "$ENV_FILE" -f - config 2>&1 <<'COMPOSE'
name: remoterpg
services:
  read:
    image: none
    environment:
      PROJECT: "${COMPOSE_PROJECT_NAME-}"
      DISCORD: "${RRPG_DISCORD_ENABLED-}"
      TELEGRAM_BOT_TOKEN: "${TELEGRAM_BOT_TOKEN:+set}"
      RRPG_MAIL_HOST: "${RRPG_MAIL_HOST:+set}"
COMPOSE
)"; then
  # Compose's own words may quote the line, and so a secret
  echo "Compose cannot read $ENV_FILE, or could not be asked. What it says, maybe with a secret of the file:" >&2
  echo "docker compose --env-file $ENV_FILE config -q" >&2
  exit 1
fi
is() {
  printf '%s\n' "$READ" | grep -Eq "^ +$1: \"?$2\"?\$"
}

# Without a project name of its own, stage would be the project "remoterpg" (this folder's name), that is production's
# containers and data where production runs from this checkout.
if ! is PROJECT '[a-z0-9][a-z0-9_-]*' || is PROJECT remoterpg; then
  echo "$ENV_FILE must set COMPOSE_PROJECT_NAME to a name of its own (e.g. remoterpg-stage), not remoterpg" >&2; exit 1
fi
if ! is DISCORD false; then
  echo "$ENV_FILE must set RRPG_DISCORD_ENABLED=false, or stage posts to the campaigns' real Discord channels" >&2
  exit 1
fi
for NAME in TELEGRAM_BOT_TOKEN RRPG_MAIL_HOST; do
  if is "$NAME" set; then
    echo "$ENV_FILE must not set $NAME, or stage writes to production's users" >&2; exit 1
  fi
done
printf '%s\n' "$READ" | sed -n 's/^ *PROJECT: //p' | tr -d '"'
