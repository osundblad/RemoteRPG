#!/bin/sh
# Starts again the services that still run an old copy of a file of this checkout, after a deploy's "up -d", and fails
# when Caddy or the backup service does not stay up. The Caddyfile and the backup script are each mounted as a single
# file: once git has replaced it, the running container keeps seeing the old one (a reload of Caddy fails), and Compose
# sees nothing to change. A container whose copy cannot be read is started again too. Only that service: never the app
# with it, which would cut off a running game. What the containers say reaches no terminal. A file changed in place, not
# replaced as git does, is not noticed: the container sees the new one, while what runs in it has read the old.
# deploy.sh and deploy-stage.sh run it.
# Usage: ./recreate-changed.sh ENV_FILE
set -eu
cd "$(dirname "$0")"
ENV_FILE="${1:?Usage: ./recreate-changed.sh ENV_FILE}"

# SERVICE, the file here, and where docker-compose.yaml mounts it
recreate_if_changed() {
  if ! docker compose --env-file "$ENV_FILE" exec -T "$1" cat "$3" </dev/null 2>/dev/null | cmp -s - "$2"; then
    echo "$2 has changed, or $1 could not be asked for its copy: starting $1 again"
    docker compose --env-file "$ENV_FILE" up -d --no-deps --force-recreate "$1"
  fi
}

# "running since ..." for a service that is up; nothing when it has no container that runs or is about to
state() {
  id="$(docker compose --env-file "$ENV_FILE" ps -q "$1" </dev/null)" && [ -n "$id" ] \
    && docker inspect --format '{{.State.Status}} since {{.State.StartedAt}}' "$id" || true
}

recreate_if_changed caddy Caddyfile /etc/caddy/Caddyfile
recreate_if_changed backup backup/backup.sh /backup.sh

# "up -d" is content once a container has started. One that ends at once, on a broken file say, is started again and
# again, and runs for a moment each time: so it has to be the same start that still runs a while later.
caddy="$(state caddy)"
backup="$(state backup)"
sleep 10
down=
# SERVICE and its state before the wait
check() {
  now="$(state "$1")"
  case "$now" in "running since "*) [ "$now" = "$2" ] && return ;; esac
  echo "$1 does not stay up: see docker compose --env-file $ENV_FILE logs $1" >&2
  down=1
}
check caddy "$caddy"
check backup "$backup"
if [ -n "$down" ]; then
  echo "The new version of the app runs, but the deploy is not done" >&2
  exit 1
fi
