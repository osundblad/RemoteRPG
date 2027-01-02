#!/bin/sh
# Says the Compose project of stage's env file and the folder of its backups, a line each, and stops when stage could be
# production, write to real people, change production's backups or be open to its network with it: stage has a copy of
# production's campaigns, with the players' real Discord channels, of its users, admins among them, whom a bot or a mail
# server would write to, and of where its backups go.
# deploy-stage.sh and stage-refresh.sh run it first.
# Compose itself is asked how it reads the file, as there are many ways to write a line, and a command typed by hand
# (docker compose --env-file .env.stage ...) goes by nothing else.
# Usage: ./check-stage-env.sh ENV_FILE
set -eu
cd "$(dirname "$0")"
ENV_FILE="${1:?Usage: ./check-stage-env.sh ENV_FILE}"

# What the shell has exported would win over the file. The folder of the backups may come from there: the file's is
# another one when stage runs from another checkout than the file is in.
SHELL_DIR="${BACKUP_LOCAL_DIR-}"
unset COMPOSE_PROJECT_NAME COMPOSE_FILE RRPG_DISCORD_ENABLED TELEGRAM_BOT_TOKEN RRPG_MAIL_HOST
unset BACKUP_LOCAL_DIR BACKUP_GOOGLE_DRIVE_DIR PUBLISH_ADDRESS
# Of what must not be set only whether it is, so that no secret is shown. The name here is the one Compose gives when
# the file has none: production's, which is refused below.
if ! READ="$(docker compose --env-file "$ENV_FILE" -f - config --format json 2>&1 <<'COMPOSE'
name: remoterpg
services:
  read:
    image: none
    environment:
      PROJECT: "${COMPOSE_PROJECT_NAME-}"
      DISCORD: "${RRPG_DISCORD_ENABLED-}"
      TELEGRAM_BOT_TOKEN: "${TELEGRAM_BOT_TOKEN:+set}"
      RRPG_MAIL_HOST: "${RRPG_MAIL_HOST:+set}"
      BACKUP_GOOGLE_DRIVE_DIR: "${BACKUP_GOOGLE_DRIVE_DIR:+set}"
      COMPOSE_FILE: "${COMPOSE_FILE:+set}"
      LOCAL_DIR: "${BACKUP_LOCAL_DIR-}"
      PUBLISH_ADDRESS: "${PUBLISH_ADDRESS-}"
COMPOSE
)"; then
  # Compose's own words may quote the line, and so a secret
  echo "Compose cannot read $ENV_FILE, or could not be asked. What it says, maybe with a secret of the file:" >&2
  echo "docker compose --env-file $ENV_FILE config -q" >&2
  exit 1
fi
# As JSON each value is on one line, however long it is, and a line break or a quote in it is written with a backslash
value() {
  printf '%s\n' "$READ" | sed -n "s/^ *\"$1\": \"\(.*\)\",\{0,1\}\$/\1/p"
}
is() {
  printf '%s\n' "$READ" | grep -Eq "^ *\"$1\": \"$2\",?\$"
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
if is BACKUP_GOOGLE_DRIVE_DIR set; then
  echo "$ENV_FILE must not set BACKUP_GOOGLE_DRIVE_DIR, or stage's backups can take the place of production's" >&2
  exit 1
fi
# Another Compose file can set everything the checks above look at
if is COMPOSE_FILE set; then
  echo "$ENV_FILE must not set COMPOSE_FILE: stage runs docker-compose.yaml alone" >&2; exit 1
fi
# The backups delete old ones in their folder, and without one it is ./backups, production's where that runs from this
# checkout. Compose takes a name that begins in another way for a volume's, and a colon for the end of the folder. The
# characters that JSON writes with a backslash (&, < and > too) are not taken.
named_stage() {
  case "$1" in
    *[[:cntrl:]\"\\:\$\&\<\>]*) return 1 ;;
    */stage) ;;
    *) return 1 ;;
  esac
  case "$1" in
    /* | ./* | ../* | '~/'*) return 0 ;;
    *) return 1 ;;
  esac
}
HOW='It begins with /, ./, ../ or ~/, ends with /stage and has none of " \ : $ & < >'
LOCAL_DIR="$(value LOCAL_DIR)"
if ! named_stage "$LOCAL_DIR"; then
  echo "$ENV_FILE must set BACKUP_LOCAL_DIR to a folder named stage (e.g. ./backups/stage), for its backups alone" >&2
  echo "$HOW" >&2
  exit 1
fi
if [ -n "$SHELL_DIR" ]; then
  if ! named_stage "$SHELL_DIR"; then
    echo "The shell has exported a BACKUP_LOCAL_DIR that is not a folder named stage: unset it" >&2
    echo "$HOW" >&2
    exit 1
  fi
  LOCAL_DIR="$SHELL_DIR"
fi
# Without it Docker opens stage's ports to every network this computer is on, whatever name stage has
if ! is PUBLISH_ADDRESS '127\.0\.0\.1'; then
  echo "$ENV_FILE must set PUBLISH_ADDRESS=127.0.0.1, or others on this computer's network reach stage" >&2; exit 1
fi
value PROJECT
printf '%s\n' "$LOCAL_DIR"
