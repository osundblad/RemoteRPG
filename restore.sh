#!/bin/sh
# Restores the database from a backup, or puts back the database an earlier restore replaced (see docs/production.md,
# "Restoring a backup"). The backup is restored beside the live database while the app keeps running, and compared with
# it; once you confirm, the app stops for about a minute while the restored database takes the live one's place, and
# migrates it to its own schema version as it starts. The replaced database is kept, so ./restore.sh <its name> undoes a
# restore.
#
#   ./restore.sh                        lists the backups, and the databases kept by earlier restores
#   ./restore.sh newest                 restores the newest backup
#   ./restore.sh <backup>               a file name from the list (local/<name> or google-drive/<name> to pick the
#                                       folder), or the path of a backup file anywhere on this computer
#   ./restore.sh remoterpg_before_...   puts back a database an earlier restore replaced
#
# Usage: ./restore.sh [what to restore] [env file, default .env.prod]
set -eu
SOURCE="${1:-}"
HOST_FILE=""
if [ -n "$SOURCE" ] && [ -f "$SOURCE" ]; then
    HOST_FILE="$(cd "$(dirname "$SOURCE")" && pwd)/$(basename "$SOURCE")"
fi
cd "$(dirname "$0")"
ENV_FILE="${2:-.env.prod}"

die() {
    echo "$*" >&2
    exit 1
}

compose() {
    docker compose --env-file "$ENV_FILE" "$@"
}

# Runs backup/restore-db.sh in a one-off container of the backup service, which has the Postgres tools, the database
# settings and the backup folders (whether the backup service runs or not), and the backup file from elsewhere on this
# computer when one is given.
restore_db() {
    if [ -n "$HOST_FILE" ]; then
        compose --progress quiet run --rm --no-deps -T -v "$PWD/backup/restore-db.sh:/restore-db.sh:ro" \
            -v "$HOST_FILE:/restore/backup.dump:ro" --entrypoint sh backup /restore-db.sh "$@" </dev/null
    else
        compose --progress quiet run --rm --no-deps -T -v "$PWD/backup/restore-db.sh:/restore-db.sh:ro" \
            --entrypoint sh backup /restore-db.sh "$@" </dev/null
    fi
}

# Waits for the app to answer again, which it does once Flyway has migrated the database; fails when it stops or
# reports itself unhealthy instead.
wait_for_app() {
    app=$(compose ps -q app)
    restarts=$(docker inspect -f '{{.RestartCount}}' "$app")
    waited=0
    while :; do
        # Looked at after a while only: a stopped container says "unhealthy" until it is started again
        sleep 5
        waited=$((waited + 5))
        state=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}} {{.RestartCount}}' "$app")
        case "$state" in
            "running healthy "*) return 0 ;;
            *" unhealthy "* | exited* | dead*) return 1 ;;
        esac
        if [ "${state##* }" != "$restarts" ] || [ "$waited" -ge 300 ]; then return 1; fi
    done
}

if [ ! -f "$ENV_FILE" ]; then die "No env file $ENV_FILE"; fi
if ! compose ps --status running --services | grep -qx db; then
    die "The database is not running; start the stack first: docker compose --env-file $ENV_FILE up -d"
fi

if [ -z "$SOURCE" ]; then
    restore_db list
    echo
    echo "Restore a backup with ./restore.sh <file name> (or newest), put a kept database back with ./restore.sh <its"
    echo "name>, and drop one you no longer need: docker compose --env-file $ENV_FILE exec db dropdb -U remoterpg <its name>"
    exit 0
fi

if [ -n "$HOST_FILE" ]; then
    FILE=/restore/backup.dump
    LABEL="$HOST_FILE"
else
    case "$SOURCE" in
        newest | *.dump) FILE=$(restore_db find "$SOURCE") ;;
        *) FILE="" ;;
    esac
    LABEL="${FILE#/backups/}"
fi
if [ -n "$FILE" ]; then
    echo "Restoring $LABEL into the database remoterpg_restore; the live database stays as it is..."
    restore_db load "$FILE"
    DATABASE=remoterpg_restore
else
    DATABASE="$SOURCE"
fi
restore_db check "$DATABASE"

echo
printf 'Replace the live database with %s? The app stops for about a minute. Type "restore" to go on: ' "$DATABASE"
read -r answer || answer=""
if [ "$answer" != restore ]; then
    echo "Nothing changed."
    if [ "$DATABASE" = remoterpg_restore ]; then
        echo "remoterpg_restore stays for a look (docker compose --env-file $ENV_FILE exec db psql -U remoterpg -d"
        echo "remoterpg_restore); ./restore.sh remoterpg_restore swaps it in later, ./restore.sh lists it."
    fi
    exit 1
fi

# Nothing may write to the live database while it is swapped: the app, nor the backups
compose stop app backup
if ! KEPT=$(restore_db swap "$DATABASE"); then
    compose start backup app
    die "Nothing changed; the app runs on the database it had."
fi
compose start backup app
if [ -n "$KEPT" ]; then
    echo "Swapped in $DATABASE. The database it replaced is kept as $KEPT: ./restore.sh $KEPT puts it back."
else
    echo "Swapped in $DATABASE."
fi
echo "Waiting for the app to migrate the database and start..."
if ! wait_for_app; then
    echo "The app did not start: see docker compose --env-file $ENV_FILE logs app." >&2
    if [ -n "$KEPT" ]; then echo "./restore.sh $KEPT puts the database it replaced back." >&2; fi
    exit 1
fi
echo "The app runs on the restored database. Players' pages reconnect and load it."
