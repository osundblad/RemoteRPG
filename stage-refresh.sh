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
  echo "No env file $ENV_FILE (see docs/stage.md)" >&2; exit 1
fi
setting() {
  sed -n "s/^$1=//p" "$ENV_FILE" | tr -d "\"'"
}
# Never production, and never a stage that could write to the real people whose data is fetched
CHECKED="$(./check-stage-env.sh "$ENV_FILE")"
PROJECT="$(printf '%s\n' "$CHECKED" | sed -n 1p)"
BACKUP_LOCAL_DIR="$(printf '%s\n' "$CHECKED" | sed -n 2p)"
# What Compose finds in the environment wins over the env file: it works on what was checked (see deploy-stage.sh)
export COMPOSE_PROJECT_NAME="$PROJECT" RRPG_DISCORD_ENABLED=false TELEGRAM_BOT_TOKEN= RRPG_MAIL_HOST=
export BACKUP_LOCAL_DIR BACKUP_GOOGLE_DRIVE_DIR= COMPOSE_FILE=docker-compose.yaml COMPOSE_PATH_SEPARATOR=:
export PUBLISH_ADDRESS=127.0.0.1
compose() {
  docker compose --env-file "$ENV_FILE" "$@"
}
# restore.sh starts the app's container again as it was made, with the settings the env file had then
# (a line for each: "false" alone when the other two are empty)
RUNS_WITH="$(compose exec -T app printenv RRPG_DISCORD_ENABLED TELEGRAM_BOT_TOKEN RRPG_MAIL_HOST </dev/null || true)"
if [ "$RUNS_WITH" != false ]; then
  echo "Stage's app does not run, or could write to real people: run ./deploy-stage.sh first" >&2; exit 1
fi
# And the backup service's, running or not: with production's data it goes where production's backups go
# (a line for each container: the folder of its local backups, and "drive" when it has one for Google Drive, that is any
# value after the 17 characters of the name; not for what a "compose run" left behind, which nothing starts again, but
# for one that still runs)
MADE_WITH="$(compose ps -aq backup </dev/null | while read -r ID; do
  docker inspect -f '{{if or .State.Running (ne (index .Config.Labels "com.docker.compose.oneoff") "True")}}{{
    range .Config.Env}}{{if gt (len .) 17}}{{if eq (slice . 0 17) "GOOGLE_DRIVE_SET="}}{{println "drive"}}{{end}}{{
    end}}{{end}}{{range .Mounts}}{{if eq .Destination "/backups/local"}}{{println .Source}}{{end}}{{end}}{{end}}' "$ID"
done)"
if [ -z "$MADE_WITH" ] || printf '%s\n' "$MADE_WITH" | grep -Eqv '/stage$|^$'; then
  echo "Stage's backup service is not there, or could write among production's backups: run ./deploy-stage.sh first" >&2
  exit 1
fi
# And Caddy's, which nothing here makes anew: its ports stay open where they were opened when it was made
# (a line for each port, with the address it is open on: none for every network this computer is on)
OPEN_ON="$(compose ps -aq caddy </dev/null | while read -r ID; do
  docker inspect -f '{{range .HostConfig.PortBindings}}{{range .}}on {{println .HostIp}}{{end}}{{end}}' "$ID" ||
    echo unknown
done)"
if printf '%s\n' "$OPEN_ON" | grep -Eqv '^on 127\.0\.0\.1$|^$'; then
  echo "Others on this computer's network can reach stage as it was started: run ./deploy-stage.sh first" >&2; exit 1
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
