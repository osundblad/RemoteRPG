#!/bin/sh
# Deploys main to production from your own machine: runs deploy.sh in the server's checkout over SSH, then tags the
# commit deployed (deployed-<UTC time>) on GitHub from here, as a record of which commit was deployed. The server's
# deploy key is read-only, so that a taken-over server cannot write to the repository, and nothing the server says is
# run or tagged here: the tag goes on main as GitHub gave it before the deploy (which deploys only that), and only when
# main has not moved meanwhile. What the server prints is shown as plain text only (no control characters), and the SSH
# session forwards nothing. Usage: ./deploy-production.sh HOST DIR [--force]
set -eu
cd "$(dirname "$0")"
USAGE="Usage: ./deploy-production.sh HOST DIR [--force]"
HOST="${1:?$USAGE}"
DIR="${2:?$USAGE}"
FORCE=
if [ "${3:-}" = --force ]; then
  FORCE=--force
fi
# HOST reaches ssh and DIR the server's shell: plain names only, so neither can be read as an option or a command
case "$HOST" in -*|*[!A-Za-z0-9@._-]*) echo "Not a host name: $HOST" >&2; exit 2 ;; esac
case "$DIR" in *[!A-Za-z0-9/._-]*) echo "Not a plain folder name: $DIR" >&2; exit 2 ;; esac

# main as GitHub has it (that ref exactly): a full sha, or nothing
github_main() {
  sha="$(git ls-remote origin refs/heads/main | awk -F'\t' '$2 == "refs/heads/main" { print $1 }')"
  case "$sha" in *[!0-9a-f]*|'') return 1 ;; esac
  [ ${#sha} -eq 40 ] && echo "$sha"
}

SHA="$(github_main)" || { echo "Could not read main from GitHub" >&2; exit 1; }
git fetch -q origin main
STATUS="$(mktemp)"
trap 'rm -f "$STATUS"' EXIT
{
  if ssh -n -T -a -x -o ClearAllForwardings=yes -o ForwardAgent=no -o PermitLocalCommand=no -- "$HOST" \
    "cd '$DIR' && git pull -q --ff-only && ./deploy.sh $FORCE"; then
    echo 0 > "$STATUS"
  else
    echo $? > "$STATUS"
  fi
} 2>&1 | LC_ALL=C tr -cd '\11\12\40-\176'
if [ "$(cat "$STATUS")" != 0 ]; then
  echo "The deploy failed: nothing is tagged" >&2; exit 1
fi
if [ "$(github_main)" != "$SHA" ]; then
  echo "main moved during the deploy: the deployed commit is not tagged" >&2; exit 1
fi
TAG="deployed-$(date -u +%Y%m%d-%H%M%S)"
git push -q origin "$SHA:refs/tags/$TAG"
echo "Tagged $SHA as $TAG"
