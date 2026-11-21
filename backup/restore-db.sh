#!/bin/sh
# Restores a RemoteRPG database backup. restore.sh runs it in a one-off container of the "backup" service
# (docker-compose.yaml), which has the Postgres tools, the database's PG* settings and both backup folders; see README,
# "Restoring a backup".
#
# A backup is restored into a database of its own first (<live>_restore), while the live one ($PGDATABASE) is still in
# use, and swapped in only after that worked, by renaming: the live database is kept as <live>_before_<time>, so a
# restore is undone by swapping that one back. The swap needs the app stopped (restore.sh does that); when it starts
# again, the app migrates the restored database to its own schema version.
#
#   restore-db.sh list              the backups in the folders, and the databases kept by earlier restores
#   restore-db.sh find <backup>     the path of a backup: a file name, local/<name>, google-drive/<name>, or newest
#   restore-db.sh load <file>       restores the backup file into <live>_restore, replacing one left from before
#   restore-db.sh check <database>  compares it with the live database; fails when it is not one to swap in
#   restore-db.sh swap <database>   makes it the live database, and prints the name the replaced one is kept under
set -eu

LIVE="${PGDATABASE:?set PGDATABASE}"
STAGING="${LIVE}_restore"
FOLDERS="/backups/local /backups/google-drive"

die() {
    echo "$*" >&2
    exit 1
}

case "$LIVE" in *[!a-z0-9_]*) die "Unexpected database name: $LIVE" ;; esac
# Warnings and errors only, not notices such as "does not exist, skipping"
export PGOPTIONS="-c client_min_messages=warning"

# Runs SQL from standard input in a database (the live one unless given), printing bare values. Statements are sent
# one by one, so CREATE and DROP DATABASE work; database names are checked before they go into the SQL.
q() {
    psql -X -q -t -A -v ON_ERROR_STOP=1 -d "${1:-$LIVE}"
}

exists() {
    [ "$(echo "select 1 from pg_database where datname = '$1';" | q postgres)" = 1 ]
}

# The table in the database, or nothing when it has none (or there is no such database).
table() {
    if exists "$1"; then echo "select to_regclass('public.$2');" | q "$1"; fi
}

# The schema version Flyway last brought the database to, or nothing when it has none.
version() {
    if [ -n "$(table "$1" flyway_schema_history)" ]; then
        echo "select version from flyway_schema_history where success and version is not null
              order by installed_rank desc limit 1;" | q "$1"
    fi
}

# The rows of a table, 0 when the database has no such table.
count() {
    if [ -n "$(table "$1" "$2")" ]; then echo "select count(*) from $2;" | q "$1"; else echo 0; fi
}

describe() {
    echo "schema version ${2:-none}, campaigns: $(count "$1" game_session), users: $(count "$1" app_user)"
}

# The backups in the folders as "<file name> <folder>", newest first.
backups() {
    for dir in $FOLDERS; do
        for file in "$dir"/remoterpg-*.dump; do
            if [ -f "$file" ]; then echo "$(basename "$file") $(basename "$dir")"; fi
        done
    done | sort -r
}

list() {
    echo "Backups (newest first):"
    found=$(backups)
    if [ -z "$found" ]; then echo "  none"; fi
    echo "$found" | while read -r name folder; do
        if [ -n "$name" ]; then
            printf '  %s  %-12s  %s\n' "$name" "$folder" "$(du -h "/backups/$folder/$name" | cut -f1)"
        fi
    done
    echo "Databases kept by earlier restores:"
    kept=$(echo "select datname || '  ' || pg_size_pretty(pg_database_size(datname)) from pg_database
                 where datname like '${LIVE}\_before\_%' or datname = '$STAGING' order by datname desc;" | q postgres)
    if [ -z "$kept" ]; then echo "  none"; else echo "$kept" | sed 's/^/  /'; fi
}

find_backup() {
    case "$1" in
        *..*) die "No backup $1" ;;
        newest)
            newest=$(backups | head -1)
            if [ -z "$newest" ]; then die "There are no backups in the folders"; fi
            path="/backups/${newest#* }/${newest%% *}"
            ;;
        local/* | google-drive/*) path="/backups/$1" ;;
        */*) die "No backup $1: give a file name, local/<name> or google-drive/<name>" ;;
        *)
            path=""
            for dir in $FOLDERS; do
                if [ -z "$path" ] && [ -f "$dir/$1" ]; then path="$dir/$1"; fi
            done
            ;;
    esac
    if [ -z "$path" ] || [ ! -f "$path" ]; then die "No backup $1 in the folders (./restore.sh lists them)"; fi
    echo "$path"
}

load() {
    if [ ! -r "$1" ]; then die "Cannot read $1"; fi
    echo "drop database if exists $STAGING with (force); create database $STAGING;" | q postgres
    # One transaction, so a damaged file leaves nothing half restored behind
    if ! pg_restore -d "$STAGING" --no-owner --single-transaction --exit-on-error "$1"; then
        echo "drop database if exists $STAGING;" | q postgres
        die "The backup could not be restored, so nothing changed"
    fi
}

# Only the database a backup was just restored into, or one kept by an earlier restore, is swapped in.
candidate() {
    case "$1" in
        *[!a-z0-9_]*) die "Not a database to restore: $1" ;;
        "$STAGING" | "${LIVE}"_before_*) ;;
        *) die "Not a database to restore: $1 (give $STAGING, or one of the ${LIVE}_before_ ones ./restore.sh lists)" ;;
    esac
    if ! exists "$1"; then die "There is no database $1 (./restore.sh lists them)"; fi
    if [ -z "$(table "$1" flyway_schema_history)" ]; then die "$1 holds no RemoteRPG data (it has no schema version)"; fi
}

# Refuses a database from a newer version of RemoteRPG than the running one: that one would not know its schema.
not_newer() {
    from=$(version "$1")
    to=$(version "$LIVE")
    case "$from$to" in *[!0-9]*) return 0 ;; esac
    if [ -n "$from" ] && [ -n "$to" ] && [ "$from" -gt "$to" ]; then
        die "$1 is from a newer RemoteRPG (schema version $from) than the one running (schema version $to): deploy that version first"
    fi
}

check() {
    candidate "$1"
    from=$(version "$1")
    to=$(version "$LIVE")
    echo "To restore:  $1 ($(describe "$1" "$from"))"
    echo "Live now:    $LIVE ($(describe "$LIVE" "$to"))"
    not_newer "$1"
    if [ -n "$to" ] && [ "$from" != "$to" ]; then
        echo "The app migrates it from schema version $from to $to when it starts."
    fi
}

# Where the backups go and how the last one went describe the backup folders, not the data: the database swapped in
# gets the live row, rather than its own from when the backup was made (which says that backup was still running).
copy_backup_state() {
    if [ -z "$(table "$1" backup_state)" ] || [ -z "$(table "$LIVE" backup_state)" ]; then return 0; fi
    columns="select column_name from information_schema.columns where table_schema = 'public'
             and table_name = 'backup_state' order by ordinal_position;"
    live_columns=$(echo "$columns" | q)
    shared=$(echo "$columns" | q "$1" | while read -r column; do
        if echo "$live_columns" | grep -Fqx "$column"; then echo "$column"; fi
    done | tr '\n' ',' | sed 's/,$//')
    row=$(psql -X -q -v ON_ERROR_STOP=1 -d "$LIVE" -c "copy (select $shared from backup_state) to stdout")
    if [ -z "$row" ]; then return 0; fi
    printf '%s\n' "$row" | psql -X -q -v ON_ERROR_STOP=1 -d "$1" -1 \
        -c "delete from backup_state" -c "copy backup_state ($shared) from stdin"
}

swap() {
    candidate "$1"
    not_newer "$1"
    kept="${LIVE}_before_$(echo "select to_char(now(), 'YYYYMMDD_HH24MISS');" | q postgres)"
    base="$kept"
    n=1
    while exists "$kept"; do
        n=$((n + 1))
        kept="${base}_$n"
    done
    copy_backup_state "$1"
    # Nobody may connect while the names change (a database tool, say); the renames are one transaction, so either
    # both happen or neither does.
    if ! q postgres >/dev/null <<SQL; then
alter database $1 with allow_connections false;
select pg_terminate_backend(pid) from pg_stat_activity where datname = '$1';
do \$\$ begin
    if exists (select 1 from pg_database where datname = '$LIVE') then
        alter database $LIVE with allow_connections false;
        perform pg_terminate_backend(pid) from pg_stat_activity where datname = '$LIVE';
    end if;
end \$\$;
begin;
do \$\$ begin
    if exists (select 1 from pg_database where datname = '$LIVE') then
        alter database $LIVE rename to $kept;
        alter database $kept with allow_connections true;
    end if;
end \$\$;
alter database $1 rename to $LIVE;
alter database $LIVE with allow_connections true;
commit;
SQL
        echo "alter database $1 with allow_connections true;" | q postgres || true
        if exists "$LIVE"; then echo "alter database $LIVE with allow_connections true;" | q postgres || true; fi
        die "The swap did not go through, so nothing changed"
    fi
    if exists "$kept"; then echo "$kept"; fi
}

case "${1:-}" in
    list) list ;;
    find) find_backup "${2:?give a backup}" ;;
    load) load "${2:?give a file}" ;;
    check) check "${2:?give a database}" ;;
    swap) swap "${2:?give a database}" ;;
    *) die "Usage: restore-db.sh list | find <backup> | load <file> | check <database> | swap <database>" ;;
esac
