#!/bin/sh
# Deploys what is on main, as pushed: builds and starts the Compose stack from a clean checkout of main that matches
# origin/main. The commit is tagged deployed (deployed-<UTC time>) by deploy-production.sh on your own machine, which
# runs this over SSH: the server's deploy key is read-only, so that a taken-over server cannot write to the repository.
# Uncommitted changes, another branch, or a main not yet pushed stop it, and so does anybody having a board open (see
# stop_if_playing) unless --force. Usage: ./deploy.sh [--force] [env file, default .env.prod]
set -eu
cd "$(dirname "$0")"
FORCE=false
if [ "${1:-}" = --force ]; then
  FORCE=true
  shift
fi
ENV_FILE="${1:-.env.prod}"

if [ "$(git rev-parse --abbrev-ref HEAD)" != main ]; then
  echo "Not on main" >&2; exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "Uncommitted changes; commit or stash them first:" >&2; git status --short >&2; exit 1
fi
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "main is not origin/main; push or pull first" >&2; exit 1
fi

# Restarting the server cuts off everybody who has a board open, for some seconds, and loses what it keeps only in
# memory (Undo, dice logs, drags under way): a deploy waits for the game to end, unless --force. Asked before the build,
# and again just before the restart, since the build takes minutes. A server that cannot be asked (not running, or from
# before connected.sh) does not stop it.
stop_if_playing() {
  if [ "$FORCE" = true ]; then
    return 0
  fi
  status=0
  said="$(./connected.sh "$ENV_FILE")" || status=$?
  if [ "$status" -eq 1 ]; then
    echo "$said: a restart would cut them off. Deploy when the game is over, or with --force." >&2
    exit 1
  fi
  echo "$said"
}

# A Caddyfile that Caddy does not take stops the deploy here, while everything still runs as before. Asked before who is
# playing: the file is in the checkout already, where Caddy finds it when it next starts, and whoever deploys has to
# know.
./check-caddyfile.sh "$ENV_FILE"
stop_if_playing
GIT_COMMIT="$(git rev-parse HEAD)"
export GIT_COMMIT
# Built while the running server goes on; only the swap below interrupts it
docker compose --env-file "$ENV_FILE" build
stop_if_playing
docker compose --env-file "$ENV_FILE" up -d
# Caddy and the backup service do not see a new Caddyfile or backup script by themselves
./recreate-changed.sh "$ENV_FILE"

# The stack's own images from before (a Postgres or Caddy replaced by a new digest, ~430 MB each, an earlier app
# image) are removed, so they do not pile up on the disk. Only images of the stack's repositories, and only those no
# container uses: docker refuses to remove those, and the rest of the computer's images are not touched. A rollback
# pulls its pinned digest again. (The build cache has its own limit, Docker's builder garbage collection.)
removed=0
for repository in $(docker compose --env-file "$ENV_FILE" config --images | sed 's/[@:].*//' | sort -u); do
  for image in $(docker images --quiet "$repository" | sort -u); do
    if docker rmi "$image" >/dev/null 2>&1; then
      removed=$((removed + 1))
    fi
  done
done
echo "Removed $removed old image(s) of the stack"

echo "Deployed $(git log --oneline -1 "$GIT_COMMIT")"
