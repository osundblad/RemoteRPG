#!/bin/sh
# Starts again the services that still run an old copy of a file of this checkout, after a deploy's "up -d". The
# Caddyfile and the backup script are each mounted as a single file: once git has replaced it, the running container
# keeps seeing the old one (a reload of Caddy fails), and Compose sees nothing to change. A container whose copy cannot
# be read is started again too. deploy.sh and deploy-stage.sh run it, with GIT_COMMIT set as for their own "up -d".
# Usage: ./recreate-changed.sh [env file, default .env.prod]
set -eu
cd "$(dirname "$0")"
ENV_FILE="${1:-.env.prod}"

# SERVICE, the file here, and where docker-compose.yaml mounts it
recreate_if_changed() {
  if ! docker compose --env-file "$ENV_FILE" exec -T "$1" cat "$3" </dev/null | cmp -s - "$2"; then
    echo "$2 has changed: starting $1 again"
    docker compose --env-file "$ENV_FILE" up -d --force-recreate "$1"
  fi
}

recreate_if_changed caddy Caddyfile /etc/caddy/Caddyfile
recreate_if_changed backup backup/backup.sh /backup.sh
