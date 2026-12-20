#!/bin/sh
# Deploys main to production from your own machine: runs deploy.sh in the server's checkout over SSH, then tags the
# commit deployed (deployed-<UTC time>) and pushes the tag from here, so what runs is always a commit anyone can look
# up. The server's deploy key is read-only, so that a taken-over server cannot write to the repository, and nothing the
# server says is run or tagged here: the tag goes on main as GitHub gave it before the deploy (which deploys only that),
# and only when main has not moved meanwhile. Usage: ./deploy-production.sh HOST DIR [--force]
set -eu
cd "$(dirname "$0")"
HOST="${1:?Usage: ./deploy-production.sh HOST DIR [--force]}"
DIR="${2:?Usage: ./deploy-production.sh HOST DIR [--force]}"
FORCE=
if [ "${3:-}" = --force ]; then
  FORCE=--force
fi

# main as GitHub has it: a full sha, or nothing
github_main() {
  sha="$(git ls-remote origin refs/heads/main | cut -f1)"
  case "$sha" in *[!0-9a-f]*|'') return 1 ;; esac
  [ ${#sha} -eq 40 ] && echo "$sha"
}

SHA="$(github_main)" || { echo "Could not read main from GitHub" >&2; exit 1; }
git fetch -q origin main
ssh "$HOST" "cd '$DIR' && git pull -q --ff-only && ./deploy.sh $FORCE"
if [ "$(github_main)" != "$SHA" ]; then
  echo "main moved during the deploy: the deployed commit is not tagged" >&2; exit 1
fi
TAG="deployed-$(date -u +%Y%m%d-%H%M%S)"
git tag --no-sign "$TAG" "$SHA"
git push -q origin "$TAG"
echo "Tagged $SHA as $TAG"
