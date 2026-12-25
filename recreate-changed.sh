#!/bin/sh
# Starts again the services that still run an old copy of a file of this checkout, after a deploy's "up -d". The
# Caddyfile and the backup script are each mounted as a single file: once git has replaced it, the running container
# keeps seeing the old one (a reload of Caddy fails), and Compose sees nothing to change. A container whose copy cannot
# be read is started again too. Only that service: never the app with it, which would cut off a running game. What the
# containers say reaches no terminal. A file changed in place, not replaced as git does, is not noticed: the container
# sees the new one, while what runs in it has read the old. deploy.sh and deploy-stage.sh run it.
# Usage: ./recreate-changed.sh ENV_FILE
set -eu
cd "$(dirname "$0")"
ENV_FILE="${1:?Usage: ./recreate-changed.sh ENV_FILE}"

# SERVICE, the file here, and where docker-compose.yaml mounts it
recreate_if_changed() {
  if ! docker compose --env-file "$ENV_FILE" exec -T "$1" cat "$3" </dev/null 2>/dev/null | cmp -s - "$2"; then
    echo "$2 has changed: starting $1 again"
    docker compose --env-file "$ENV_FILE" up -d --no-deps --force-recreate "$1"
  fi
}

recreate_if_changed caddy Caddyfile /etc/caddy/Caddyfile
recreate_if_changed backup backup/backup.sh /backup.sh
