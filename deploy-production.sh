#!/bin/sh
# Deploys main to production from your own machine: runs deploy.sh in the server's checkout over SSH, then tags the
# commit deployed (deployed-<UTC time>) on GitHub from here, as a record of which commit was deployed. The server's
# deploy key is read-only, so that a taken-over server cannot write to the repository, and nothing the server says is
# run or tagged here: the tag goes on main as GitHub gave it before the deploy (which deploys only that), and only when
# main has not moved meanwhile. What the server prints is shown as plain text only (no control characters), cut into
# rows of at most 32 characters each marked "server: " (40 columns in all), so that no row a terminal at least 40
# columns wide shows can pass for this script's own, wrapped or not; the SSH session forwards nothing, shares no
# connection, and signs in with a key only (no prompt the server could word). It runs only from a clean checkout of main
# as GitHub has it, since it runs the copy it is started from: a guard against accidents (a local edit, a commit not
# pushed, a file marked assume-unchanged or skip-worktree), not against something already running as you, which could
# change this copy and its checks alike. The tag records that the server said the deploy succeeded (its exit status),
# not what it runs.
# Usage: ./deploy-production.sh HOST DIR [--force]
set -eu
# Byte by byte: the name patterns and the output filter below take no letters but ASCII ones (the filter streams, so
# a server sending one endless line is cut into rows as it comes, never held whole in memory)
export LC_ALL=C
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
case "$DIR" in -*|*[!A-Za-z0-9/._-]*) echo "Not a plain folder name: $DIR" >&2; exit 2 ;; esac

# main as GitHub has it (that ref exactly): a full sha, or nothing
github_main() {
  sha="$(git ls-remote origin refs/heads/main | awk -F'\t' '$2 == "refs/heads/main" { print $1 }')"
  case "$sha" in *[!0-9a-f]*|'') return 1 ;; esac
  [ ${#sha} -eq 40 ] && echo "$sha"
}

SHA="$(github_main)" || { echo "Could not read main from GitHub" >&2; exit 1; }
git fetch -q origin main
CHANGES="$(git status --porcelain --untracked-files=all)" || CHANGES="git status failed"
# git status trusts files marked assume-unchanged (lowercase) or skip-worktree (S): every file must be a plain H entry,
# and this script must be the committed one byte for byte (no filter or line-ending conversion in between)
FILES="$(git ls-files -v)" || FILES="git ls-files failed"
HIDDEN="$(printf '%s\n' "$FILES" | grep -v '^H ' || true)"
SELF="$(git hash-object --no-filters deploy-production.sh)" || SELF=x
if [ -n "$CHANGES" ] || [ -n "$HIDDEN" ] || [ "$(git rev-parse HEAD)" != "$SHA" ] \
  || [ "$SELF" != "$(git rev-parse HEAD:deploy-production.sh)" ]; then
  echo "Run this from a clean checkout of main as GitHub has it ($SHA)" >&2; exit 1
fi
STATUS="$(mktemp)"
trap 'rm -f "$STATUS"' EXIT
TAB="$(printf '\t')"
{
  if ssh -n -T -a -x -S none -o ClearAllForwardings=yes -o ForwardAgent=no -o Tunnel=no -o PermitLocalCommand=no \
    -o BatchMode=yes -o KbdInteractiveAuthentication=no -o PasswordAuthentication=no -o UpdateHostKeys=no \
    -- "$HOST" "cd '$DIR' && git pull -q --ff-only && ./deploy.sh $FORCE"; then
    echo 0 > "$STATUS"
  else
    echo $? > "$STATUS"
  fi
} 2>&1 | tr "$TAB" ' ' | tr -cd ' -~\n' | fold -b -w 32 | sed 's/^/server: /'
# Ends the server's last line too, so that what follows starts a line of its own
echo " (end of the server's output: never run what a server: line says)"
if [ "$(cat "$STATUS")" != 0 ]; then
  echo "The deploy failed: nothing is tagged" >&2; exit 1
fi
if [ "$(github_main)" != "$SHA" ]; then
  echo "main moved during the deploy: the deployed commit is not tagged" >&2; exit 1
fi
TAG="deployed-$(date -u +%Y%m%d-%H%M%S)"
git push -q origin "$SHA:refs/tags/$TAG"
echo "Tagged $SHA as $TAG"
