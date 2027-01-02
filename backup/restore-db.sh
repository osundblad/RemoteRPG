#!/bin/sh
# Restores a RemoteRPG database backup. restore.sh runs it in a one-off container of the "backup" service
# (docker-compose.yaml), which has the Postgres tools, the database's PG* settings and both backup folders; see
# docs/production.md, "Restoring a backup".
#
# A backup is restored into a database of its own first (<live>_restore), while the live one ($PGDATABASE) is still in
# use, and swapped in only after that worked, by renaming: the live database is kept as <live>_before_<time>, so a
# restore is undone by swapping that one back. The swap needs the app stopped (restore.sh does that); when it starts
# again, the app migrates the restored database to its own schema version.
#
# A backup is restored by a role that makes tables, and holds only what RemoteRPG's database holds: tables, indexes and
# sequences. The sign-ins in it are left out, so everybody signs in again after a restore. All that is printed is plain
# text.
#
#   restore-db.sh list              the backups in the folders, and the databases kept by earlier restores
#   restore-db.sh find <backup>     the path of a backup: a file name, local/<name>, google-drive/<name>, or newest
#   restore-db.sh load <file>       restores the backup file into <live>_restore, replacing one left from before
#   restore-db.sh check <database>  compares it with the live database; fails when it is not one to swap in
#   restore-db.sh swap <database>   makes it the live database, and prints the name the replaced one is kept under
set -eu

LIVE="${PGDATABASE:?set PGDATABASE}"
STAGING="${LIVE}_restore"
RESTORER="${LIVE}_restorer"
# The schema version the app's migrations start from (BaselinedHistory): it has none for a database from before it
BASELINE=144
FOLDERS="/backups/local /backups/google-drive"

die() {
    echo "$*" >&2
    exit 1
}

# Plain printable text only.
plain() {
    LC_ALL=C tr -cd ' -~\n'
}

case "$LIVE" in *[!a-z0-9_]*) die "Unexpected database name: $LIVE" ;; esac
# Warnings and errors only, not notices such as "does not exist, skipping"
export PGOPTIONS="-c client_min_messages=warning"

# Runs SQL from standard input in a database (the live one unless given), printing bare values. Statements are sent
# one by one, so CREATE and DROP DATABASE work; database names are checked before they go into the SQL.
q() {
    psql -X -q -t -A -v ON_ERROR_STOP=1 -d "${1:-$LIVE}"
}

# Whether the database is there. Stops the script when Postgres cannot be asked, rather than answering no.
exists() {
    there=$(echo "select 1 from pg_database where datname = '$1';" | q postgres) || die "Postgres could not be asked for $1"
    [ "$there" = 1 ]
}

# The table in the database, or nothing when it has none (or there is no such database). Fails when the database cannot
# be read, so its callers take the answer first (x=$(table ...) || exit 1): inside [ -n "$(...)" ], or in a function an
# if calls, a failed query would read as no such table, since set -e does not reach there.
table() {
    if exists "$1"; then
        echo "select to_regclass('public.$2');" | q "$1" || die "$1 could not be read"
    fi
}

# A swap cut short (stopped between shutting the databases and renaming them) leaves them refusing connections: load,
# check and swap open RemoteRPG's databases again first, so that putting a database back after it works as ever.
reopen() {
    shut=$(echo "select string_agg(datname, ' ' order by datname) from pg_database where not datallowconn
                 and (datname in ('$LIVE', '$STAGING') or datname like '${LIVE}\_before\_%');" | q postgres) || exit 1
    if [ -z "$shut" ]; then return 0; fi
    # Said, so that a database shut on purpose is not opened without a word
    echo "Opening again what a restore cut short left refusing connections: $shut" >&2
    q postgres >/dev/null <<SQL
do \$\$ declare found name; begin
    for found in select datname from pg_database where not datallowconn and (datname in ('$LIVE', '$STAGING')
            or datname like '${LIVE}\\_before\\_%') loop
        execute format('alter database %I with allow_connections true', found);
    end loop;
end \$\$;
SQL
}

# The schema version Flyway last brought the database to, or nothing when it has none.
version() {
    history=$(table "$1" flyway_schema_history) || exit 1
    if [ -n "$history" ]; then
        found=$(echo "select version from flyway_schema_history where success and version is not null
                      order by installed_rank desc limit 1;" | q "$1") || exit 1
        # Whole numbers, as all of RemoteRPG's are, and short enough to compare
        case "$found" in *[!0-9]* | ??????????*) die "$1 has a schema version no RemoteRPG has" ;; esac
        echo "$found"
    fi
}

# What the database holds that RemoteRPG's has not, or nothing: anything but tables, their indexes and sequences (and the
# row and array types Postgres makes for a table), all with plain names (lower-case letters, digits and underscores, not
# starting with a digit), and any function but these in a default, a check or an index. A
# migration that brings something new adds it here (RestoreDbScriptTests restores the newest schema). Asks Postgres's own
# catalog only, never the database's tables.
foreign_to_us() {
    q "$1" <<'SQL'
set search_path = pg_catalog;
with expressions(tree) as (
    select adbin::text from pg_attrdef
    union all select conbin::text from pg_constraint where conbin is not null
    union all select indexprs::text from pg_index where indexprs is not null
    union all select indpred::text from pg_index where indpred is not null
    union all select typdefaultbin::text from pg_type where typdefaultbin is not null and oid >= 16384
), found(what) as (
    select 'views or the like' from pg_class where oid >= 16384 and relkind not in ('r', 'i', 'S', 't')
    union all select 'other names' from pg_class where oid >= 16384 and relname !~ '^[a-z_][a-z0-9_]*$'
    union all select 'other names' from pg_attribute
        where attrelid >= 16384 and not attisdropped and attname !~ '^[a-z_][a-z0-9_]*$'
    union all select 'other names' from pg_constraint where oid >= 16384 and conname !~ '^[a-z_][a-z0-9_]*$'
    union all select 'tables made of others' from pg_inherits
    union all select 'functions' from pg_proc where oid >= 16384
    union all select 'triggers' from pg_trigger where not tgisinternal
    union all select 'event triggers' from pg_event_trigger
    union all select 'rules' from pg_rewrite where oid >= 16384
    union all select 'policies' from pg_policy
    union all select 'operators' from pg_operator where oid >= 16384
    union all select 'casts' from pg_cast where oid >= 16384
    union all select 'types' from pg_type
        where oid >= 16384 and typtype <> 'c' and not (typtype = 'b' and typcategory = 'A')
    union all select 'collations' from pg_collation where oid >= 16384
    union all select 'conversions' from pg_conversion where oid >= 16384
    union all select 'text search' from pg_ts_config where oid >= 16384
    union all select 'text search' from pg_ts_dict where oid >= 16384
    union all select 'large objects' from pg_largeobject_metadata
    union all select 'extensions' from pg_extension where oid >= 16384
    union all select 'statistics' from pg_statistic_ext
    union all select 'functions in defaults, checks or indexes'
        from expressions, regexp_matches(tree, ':funcid (\d+)', 'g') as called
        where not exists (select 1 from pg_proc where pg_proc.oid = called[1]::oid and proname in ('nextval', 'now',
            'gen_random_uuid', 'lower', 'upper', 'length', 'varchar', 'text', 'int4', 'int8', 'float8', 'numeric',
            'timestamp', 'timestamptz', 'sha256', 'octet_length', 'replace'))
)
select string_agg(distinct what, ', ') from found;
SQL
}

# The rows of a table, 0 when the database has no such table.
count() {
    there=$(table "$1" "$2") || exit 1
    if [ -n "$there" ]; then echo "select count(*) from $2;" | q "$1"; else echo 0; fi
}

describe() {
    campaigns=$(count "$1" game_session) || exit 1
    users=$(count "$1" app_user) || exit 1
    echo "schema version ${2:-none}, campaigns: $campaigns, users: $users"
}

# The backups in the folders as "<file name> <folder>", newest first: those named as the backup service names
# them, remoterpg-YYYY-MM-DD-HHMM.dump.
backups() {
    for dir in $FOLDERS; do
        for file in "$dir"/remoterpg-*.dump; do
            case "${file#"$dir"/}" in
                remoterpg-[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9][0-9][0-9].dump) ;;
                *) continue ;;
            esac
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
        *..* | *[!A-Za-z0-9._/-]*) die "No backup $1" ;;
        newest)
            # sed reads to the end, where head would leave sort writing to nobody: a failure, with pipefail
            newest=$(backups | sed -n 1p)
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
    reopen
    # A password for this once: the database asks for one from another container
    password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
    if [ "${#password}" != 48 ]; then die "No random password to restore with"; fi
    discard
    # Temporary files (sorts while indexes are made) capped at 4 GB for each of its processes: a crafted backup has
    # less room to fill the disk with them, not none, as each parallel worker has a cap of its own and a table's own
    # size has no limit
    echo "create role $RESTORER login nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls
              password '$password';
          alter role $RESTORER set temp_file_limit = '4GB';
          create database $STAGING;" | q postgres
    # The role makes its tables in the database, which is not its own
    echo "grant create on schema public to $RESTORER;" | q "$STAGING"
    # Signed in as the role itself. One transaction, so a damaged file leaves nothing half restored behind. pg_restore
    # reads what the backup holds, so it runs as the image's postgres user, with nothing in its environment but what it
    # needs, and the file opened here on its standard input: a fault in it cannot read the superuser's password from
    # this script's environment (root's), nor anything else it holds. What it may keep is kept by unsetting the rest,
    # not by naming it on a command line, which anybody on the host can read (ps) while it runs.
    if ! PGUSER="$RESTORER" PGPASSWORD="$password" su postgres -s /bin/sh -c 'for name in $(env | sed -n "s/=.*//p"); do
                case $name in
                    PATH | PGHOST | PGPORT | PGOPTIONS | PGUSER | PGPASSWORD) ;;
                    *) unset "$name" 2>/dev/null ;;
                esac
            done
            exec pg_restore -d "$1" --no-owner --no-acl --single-transaction --exit-on-error' sh "$STAGING" <"$1"; then
        discard
        die "The backup could not be restored, so nothing changed"
    fi
    if ! foreign=$(foreign_to_us "$STAGING") || [ -n "$foreign" ]; then
        discard
        die "The backup holds what no RemoteRPG backup has (${foreign:-unknown}), so nothing changed"
    fi
    echo "reassign owned by $RESTORER to current_user; drop owned by $RESTORER; drop role $RESTORER;" | q "$STAGING"
}

# Removes the database a backup was restored into and the role that did it, as far as they are there.
discard() {
    echo "drop database if exists $STAGING with (force); drop role if exists $RESTORER;" | q postgres
}

# Only the database a backup was just restored into, or one kept by an earlier restore, is swapped in.
candidate() {
    case "$1" in
        *[!a-z0-9_]*) die "Not a database to restore: $1" ;;
        "$STAGING" | "${LIVE}"_before_*) ;;
        *) die "Not a database to restore: $1 (give $STAGING, or one of the ${LIVE}_before_ ones ./restore.sh lists)" ;;
    esac
    if ! exists "$1"; then die "There is no database $1 (./restore.sh lists them)"; fi
    # The role goes last, once what it restored was looked through
    if [ "$1" = "$STAGING" ]; then
        role=$(echo "select 1 from pg_roles where rolname = '$RESTORER';" | q postgres) || exit 1
        if [ "$role" = 1 ]; then die "The restore into $1 was cut short: restore the backup again"; fi
    fi
    foreign=$(foreign_to_us "$1") || exit 1
    if [ -n "$foreign" ]; then die "$1 holds what no RemoteRPG database has ($foreign)"; fi
    history=$(table "$1" flyway_schema_history) || exit 1
    if [ -z "$history" ]; then die "$1 holds no RemoteRPG data (it has no schema version)"; fi
}

# Refuses a database from a newer version of RemoteRPG than the running one: that one would not know its schema.
not_newer() {
    from=$(version "$1") || exit 1
    to=$(version "$LIVE") || exit 1
    if [ -n "$from" ] && [ -n "$to" ] && [ "$from" -gt "$to" ]; then
        die "$1 is from a newer RemoteRPG (schema version $from) than the one running (schema version $to): deploy that version first"
    fi
}

# Refuses a database from before the baseline, which the running version cannot bring up to date. One that is from before
# it itself can.
not_before_the_baseline() {
    from=$(version "$1") || exit 1
    to=$(version "$LIVE") || exit 1
    if [ -n "$from" ] && [ "$from" -lt "$BASELINE" ] && { [ -z "$to" ] || [ "$to" -ge "$BASELINE" ]; }; then
        die "$1 is too old for this RemoteRPG (schema version $from, and its migrations start from $BASELINE): see \"A database from before the baseline\" in docs/production.md"
    fi
}

check() {
    reopen
    candidate "$1"
    from=$(version "$1") || exit 1
    to=$(version "$LIVE") || exit 1
    restored=$(describe "$1" "$from") || exit 1
    live=$(describe "$LIVE" "$to") || exit 1
    echo "To restore:  $1 ($restored)"
    echo "Live now:    $LIVE ($live)"
    not_newer "$1"
    not_before_the_baseline "$1"
    if [ -n "$to" ] && [ "$from" != "$to" ]; then
        echo "The app migrates it from schema version $from to $to when it starts."
    fi
}

# Where the backups go and how the last one went describe the backup folders, not the data: the database swapped in
# gets the live row, rather than its own from when the backup was made (which says that backup was still running).
copy_backup_state() {
    restored=$(table "$1" backup_state) || exit 1
    live=$(table "$LIVE" backup_state) || exit 1
    if [ -z "$restored" ] || [ -z "$live" ]; then return 0; fi
    columns="select column_name from information_schema.columns where table_schema = 'public'
             and table_name = 'backup_state' and column_name ~ '^[a-z_][a-z0-9_]*\$' order by ordinal_position;"
    # The live database's columns, those of them the other has too
    restored_columns=$(echo "$columns" | q "$1")
    shared=$(echo "$columns" | q | while read -r column; do
        if echo "$restored_columns" | grep -Fqx -e "$column"; then echo "$column"; fi
    done | tr '\n' ',' | sed 's/,$//')
    row=$(psql -X -q -v ON_ERROR_STOP=1 -d "$LIVE" -c "copy (select $shared from backup_state) to stdout")
    if [ -z "$row" ]; then return 0; fi
    printf '%s\n' "$row" | psql -X -q -v ON_ERROR_STOP=1 -d "$1" -1 \
        -c "delete from backup_state" -c "copy backup_state ($shared) from stdin"
}

# Everybody signs in again: a sign-in from when the backup was made may have been ended since.
end_sign_ins() {
    for table in spring_session_attributes spring_session; do
        there=$(table "$1" $table) || exit 1
        if [ -n "$there" ]; then echo "delete from public.$table;" | q "$1"; fi
    done
}

swap() {
    reopen
    candidate "$1"
    not_newer "$1"
    not_before_the_baseline "$1"
    stamp=$(echo "select to_char(now(), 'YYYYMMDD_HH24MISS');" | q postgres) || exit 1
    kept="${LIVE}_before_$stamp"
    base="$kept"
    n=1
    while exists "$kept"; do
        n=$((n + 1))
        kept="${base}_$n"
    done
    # Whether there is a live database to keep, asked before the renames: once they are made, the swap has happened
    # whatever Postgres answers after
    had_live=""
    if exists "$LIVE"; then had_live=yes; fi
    copy_backup_state "$1"
    end_sign_ins "$1"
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
        (reopen) || true
        # The renames may have been made with only Postgres's answer lost: then the swap went through
        if ! exists "$1" && exists "$LIVE"; then
            echo "Postgres did not answer the end of the swap, but it went through" >&2
            if [ -n "$had_live" ]; then echo "$kept"; fi
            return 0
        fi
        die "The swap did not go through, so nothing changed"
    fi
    if [ -n "$had_live" ]; then echo "$kept"; fi
}

run() {
    case "${1:-}" in
        list) list | plain ;;
        find) find_backup "${2:?give a backup}" ;;
        load) load "${2:?give a file}" ;;
        check) check "${2:?give a database}" ;;
        swap) swap "${2:?give a database}" ;;
        *) die "Usage: restore-db.sh list | find <backup> | load <file> | check <database> | swap <database>" ;;
    esac
}

# Errors quote the backup's SQL and names: they go through plain, everything else straight on. With pipefail, the exit
# status is that of run.
set -o pipefail
{ run "$@" 2>&1 >&3 | plain >&2; } 3>&1
