#!/bin/sh
# Deploys what is on main, as pushed: builds and starts the Compose stack from a clean checkout of main that matches
# origin/main, and tags the commit deployed (deployed-<UTC time>), so what runs is always a commit anyone can look up;
# when the server may not push the tag, it says how to push it from another machine.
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

stop_if_playing
GIT_COMMIT="$(git rev-parse HEAD)"
export GIT_COMMIT
# Built while the running server goes on; only the swap below interrupts it
docker compose --env-file "$ENV_FILE" build
stop_if_playing
docker compose --env-file "$ENV_FILE" up -d
# The Caddyfile is mounted as a single file: once git has replaced it, the running Caddy keeps seeing the old one, and
# a reload fails. Start Caddy again when its copy differs.
if ! docker compose --env-file "$ENV_FILE" exec -T caddy cat /etc/caddy/Caddyfile | cmp -s - Caddyfile; then
  docker compose --env-file "$ENV_FILE" up -d --force-recreate caddy
fi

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

# The tag goes to GitHub from a machine that may push: the server's deploy key is read-only, so that a taken-over
# server cannot write to the repository. It is made here all the same, and pushed when the key lets it.
TAG="deployed-$(date -u +%Y%m%d-%H%M%S)"
git tag "$TAG" "$GIT_COMMIT"
echo "Deployed $(git log --oneline -1 "$GIT_COMMIT") as $TAG"
if ! git push -q origin "$TAG" 2>/dev/null; then
  echo "This server may not push the tag: push it from your own machine with"
  echo "  git fetch -q origin && git tag -m $TAG $TAG $GIT_COMMIT && git push -q origin $TAG"
fi
