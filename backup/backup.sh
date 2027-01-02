#!/bin/sh
# Backs up the RemoteRPG database: every night at BACKUP_HOUR (in BACKUP_TIME_ZONE), and whenever a superadmin asks
# for one in the app. Runs in the "backup" service of docker-compose.yaml, next to the database; see docs/production.md,
# "Backups".
#
# Where the backups go is the app's setting (table backup_state): GOOGLE_DRIVE writes to /backups/google-drive, the
# folder BACKUP_GOOGLE_DRIVE_DIR on the computer, which Google Drive syncs off it; LOCAL writes to /backups/local,
# BACKUP_LOCAL_DIR. Each backup is a pg_dump custom-format file, remoterpg-YYYY-MM-DD-HHMM.dump. The newest
# BACKUP_KEEP_DAILY are kept, and of the older ones the newest of each of the last BACKUP_KEEP_WEEKLY weeks.
# What happened is written back to backup_state, where superadmins see it.
set -u

HOUR="${BACKUP_HOUR:-4}"
KEEP_DAILY="${BACKUP_KEEP_DAILY:-14}"
KEEP_WEEKLY="${BACKUP_KEEP_WEEKLY:-8}"
GOOGLE_DRIVE_DIR=/backups/google-drive
LOCAL_DIR=/backups/local
if [ -n "${GOOGLE_DRIVE_SET:-}" ]; then GOOGLE_DRIVE=true; else GOOGLE_DRIVE=false; fi

# Runs SQL from standard input, with psql variables given as name=value arguments (quoted as :'name' in the SQL).
sql() {
    count=$#
    for pair in "$@"; do set -- "$@" -v "$pair"; done
    shift "$count"
    psql -X -q -t -A -v ON_ERROR_STOP=1 "$@"
}

log() {
    echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $*"
}

# Keeps the newest KEEP_DAILY backups in the folder, and of the rest the newest of each of KEEP_WEEKLY weeks.
prune() {
    dir="$1"
    n=0
    weeks=" "
    kept_weeks=0
    find "$dir" -maxdepth 1 -name 'remoterpg-*.dump' | sed 's|.*/||' \
        | grep -E '^remoterpg-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}\.dump$' | sort -r \
        | while read -r file; do
            n=$((n + 1))
            [ "$n" -le "$KEEP_DAILY" ] && continue
            day=$(echo "$file" | cut -c11-20)
            week=$(echo "select to_char(date :'day', 'IYYY-IW');" | sql day="$day")
            case "$weeks" in
                *" $week "*) rm -f "$dir/$file" ;;
                *)
                    if [ "$kept_weeks" -lt "$KEEP_WEEKLY" ]; then
                        weeks="$weeks$week "
                        kept_weeks=$((kept_weeks + 1))
                    else
                        rm -f "$dir/$file"
                    fi
                    ;;
            esac
        done
}

backup() {
    reason="$1"
    destination=$(echo "select destination from backup_state where id = 1;" | sql)
    if [ "$destination" = GOOGLE_DRIVE ]; then dir="$GOOGLE_DRIVE_DIR"; else dir="$LOCAL_DIR"; fi
    echo "update backup_state set last_started_at = now(), last_finished_at = null, last_succeeded = null,
          last_destination = :'destination', last_file = null, last_size = null, last_message = null where id = 1;" \
        | sql destination="$destination"
    if [ "$destination" = GOOGLE_DRIVE ] && [ "$GOOGLE_DRIVE" = false ]; then
        failed "$destination" "No Google Drive folder is set up (BACKUP_GOOGLE_DRIVE_DIR); choose Local folder or set it"
        return
    fi
    name="remoterpg-$(echo "select to_char(now(), 'YYYY-MM-DD-HH24MI');" | sql).dump"
    log "Backing up ($reason) to $destination: $name"
    # Written under another name first, so a half-written backup never looks like a finished one. Without the rows of
    # the browsers' sessions, whose ids let someone in; a restore has everybody sign in again anyway (restore-db.sh)
    if pg_dump -Fc --exclude-table-data='public.spring_session*' -f "$dir/.$name.part" 2>/tmp/pg_dump.err \
        && mv "$dir/.$name.part" "$dir/$name"; then
        size=$(stat -c %s "$dir/$name")
        prune "$dir"
        echo "update backup_state set last_finished_at = now(), last_succeeded = true, last_file = :'file',
              last_size = :'size' where id = 1;" | sql file="$name" size="$size"
        log "Backed up $name ($size bytes)"
    else
        rm -f "$dir/.$name.part"
        failed "$destination" "$(head -c 900 /tmp/pg_dump.err | tr '\n' ' ')"
    fi
}

failed() {
    log "Backup to $1 failed: $2"
    echo "update backup_state set last_finished_at = now(), last_succeeded = false, last_message = :'message'
          where id = 1;" | sql message="${2:-pg_dump failed}"
}

log "Backups every night at $HOUR:00 ($PGTZ), keeping $KEEP_DAILY and $KEEP_WEEKLY weekly; Google Drive: $GOOGLE_DRIVE"
until echo "select 1 from backup_state;" | sql >/dev/null 2>&1; do
    log "Waiting for the database and its backup_state table"
    sleep 15
done
# A backup started and never finished was cut short: this container stopped (or was restarted) while it ran, as only
# this container makes backups. Said so, so superadmins see it failed rather than "backing up" for good, and its
# half-written file is removed.
interrupted=$(echo "update backup_state set last_finished_at = now(), last_succeeded = false,
        last_message = 'Interrupted: the backup service stopped while it ran'
        where id = 1 and last_started_at is not null and last_finished_at is null
        returning last_started_at;" | sql)
if [ -n "$interrupted" ]; then
    log "The backup started at $interrupted did not finish: the backup service stopped while it ran"
fi
rm -f "$GOOGLE_DRIVE_DIR"/.remoterpg-*.dump.part "$LOCAL_DIR"/.remoterpg-*.dump.part
while true; do
    due=$(echo "update backup_state set seen_at = now(), google_drive_available = :'drive' where id = 1;
        select case
            when requested_at is not null and (last_started_at is null or requested_at > last_started_at)
                then 'asked for'
            when now() >= date_trunc('day', now()) + make_interval(hours => :'hour')
                and (last_started_at is null
                     or last_started_at < date_trunc('day', now()) + make_interval(hours => :'hour'))
                then 'nightly'
            else '' end
        from backup_state where id = 1;" | sql drive="$GOOGLE_DRIVE" hour="$HOUR")
    if [ -n "$due" ]; then
        backup "$due"
    fi
    sleep 30
done
