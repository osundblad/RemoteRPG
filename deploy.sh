#!/bin/sh
# Deploys what is on main, as pushed: builds and starts the Compose stack from a clean checkout of main that matches
# origin/main, and tags the commit deployed (deployed-<UTC time>), so what runs is always a commit anyone can look up.
# Uncommitted changes, another branch, or a main not yet pushed stop it. Usage: ./deploy.sh [env file, default .env.prod]
set -eu
cd "$(dirname "$0")"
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

GIT_COMMIT="$(git rev-parse HEAD)"
export GIT_COMMIT
docker compose --env-file "$ENV_FILE" up -d --build
# The Caddyfile is mounted as a single file: once git has replaced it, the running Caddy keeps seeing the old one, and
# a reload fails. Start Caddy again when its copy differs.
if ! docker compose --env-file "$ENV_FILE" exec -T caddy cat /etc/caddy/Caddyfile | cmp -s - Caddyfile; then
  docker compose --env-file "$ENV_FILE" up -d --force-recreate caddy
fi

TAG="deployed-$(date -u +%Y%m%d-%H%M%S)"
git tag "$TAG" "$GIT_COMMIT"
git push -q origin "$TAG"
echo "Deployed $(git log --oneline -1 "$GIT_COMMIT") as $TAG"
