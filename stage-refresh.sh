#!/bin/sh
# Gives stage a copy of production's data: fetches production's newest backup over SSH (STAGE_PROD_SSH and
# STAGE_PROD_BACKUP_DIR in the env file) and restores it with ./restore.sh, which shows both databases and asks before
# it replaces stage's. Of the databases the restores keep (remoterpg_before_...), only the newest stays on stage.
# Usage: ./stage-refresh.sh [backup file instead of production's newest] [env file, default .env.stage]
# The SSH agent is never forwarded (-a, ForwardAgent=no): it may hold the owner's signing key (SecurityReviewers.md).
set -eu
cd "$(dirname "$0")"
BACKUP="${1:-}"
ENV_FILE="${2:-.env.stage}"
if [ ! -f "$ENV_FILE" ]; then
  echo "No env file $ENV_FILE (see README, \"Stage\")" >&2; exit 1
fi
setting() {
  sed -n "s/^$1=//p" "$ENV_FILE" | tr -d "\"'"
}
# Never production: without a project name of its own this would restore into the project "remoterpg".
PROJECT="$(setting COMPOSE_PROJECT_NAME)"
if [ -z "$PROJECT" ] || [ "$PROJECT" = remoterpg ]; then
  echo "$ENV_FILE must set COMPOSE_PROJECT_NAME to a name of its own (e.g. remoterpg-stage), not remoterpg" >&2; exit 1
fi
# What is fetched has the campaigns' real Discord channels.
if [ "$(setting RRPG_DISCORD_ENABLED)" != false ]; then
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
# What Compose finds in the environment wins over the env file: it works on what was checked (see deploy-stage.sh)
export COMPOSE_PROJECT_NAME="$PROJECT" RRPG_DISCORD_ENABLED=false TELEGRAM_BOT_TOKEN= RRPG_MAIL_HOST=
compose() {
  docker compose --env-file "$ENV_FILE" "$@"
}
# restore.sh starts the app's container again as it was made, with the settings the env file had then
# (a line for each: "false" alone when the other two are empty)
RUNS_WITH="$(compose exec -T app printenv RRPG_DISCORD_ENABLED TELEGRAM_BOT_TOKEN RRPG_MAIL_HOST </dev/null || true)"
if [ "$RUNS_WITH" != false ]; then
  echo "Stage's app does not run, or could write to real people: run ./deploy-stage.sh first" >&2; exit 1
fi

TMP=""
trap 'if [ -n "$TMP" ]; then rm -rf "$TMP"; fi' EXIT
if [ -z "$BACKUP" ]; then
  SSH_HOST="$(setting STAGE_PROD_SSH)"
  DIR="$(setting STAGE_PROD_BACKUP_DIR)"
  if [ -z "$SSH_HOST" ] || [ -z "$DIR" ]; then
    echo "Set STAGE_PROD_SSH and STAGE_PROD_BACKUP_DIR in $ENV_FILE, or give a backup file" >&2; exit 1
  fi
  # SSH_HOST reaches ssh and DIR the server's shell: plain names only, so neither can be read as an option or a command
  case "$SSH_HOST" in -*|*[!A-Za-z0-9@._-]*) echo "Not a host name: $SSH_HOST" >&2; exit 2 ;; esac
  case "$DIR" in -*|*[!A-Za-z0-9/._-]*) echo "Not a plain folder name: $DIR" >&2; exit 2 ;; esac
  # A folder Docker Desktop shares with its containers (restore.sh mounts the file into one)
  TMP="$(mktemp -d)"
  # What production's host sends reaches the terminal as plain printable text only, as deploy-production.sh's does,
  # and of what it names only a backup of the folder asked for is taken
  plain() {
    LC_ALL=C tr -cd ' -~\n' < "$1" >&2
  }
  STATUS=0
  NEWEST="$(ssh -a -o ForwardAgent=no "$SSH_HOST" "ls -1t '$DIR'/remoterpg-*.dump | head -n 1" 2>"$TMP/err")" ||
    STATUS=$?
  plain "$TMP/err"
  if [ "$STATUS" -ne 0 ] || [ -z "$NEWEST" ]; then
    echo "No backups in $SSH_HOST:$DIR" >&2; exit 1
  fi
  case "$NEWEST" in
    "$DIR"/remoterpg-*.dump) ;;
    *) echo "Not a backup in $DIR, of what $SSH_HOST named" >&2; exit 2 ;;
  esac
  case "${NEWEST#"$DIR"/}" in
    *[!A-Za-z0-9._-]*) echo "Not a backup in $DIR, of what $SSH_HOST named" >&2; exit 2 ;;
  esac
  echo "Fetching $SSH_HOST:$NEWEST"
  scp -q -o ForwardAgent=no "$SSH_HOST:$NEWEST" "$TMP/" 2>"$TMP/err" || STATUS=$?
  plain "$TMP/err"
  [ "$STATUS" -eq 0 ] || exit "$STATUS"
  BACKUP="$TMP/$(basename "$NEWEST")"
fi

./restore.sh "$BACKUP" "$ENV_FILE"

OLDER="$(compose exec -T db psql -U remoterpg -Atc \
  "select datname from pg_database where datname like 'remoterpg\_before\_%' order by datname" | sed '$d')"
for DB in $OLDER; do
  compose exec -T db dropdb -U remoterpg "$DB"
  echo "Dropped $DB"
done
