#!/bin/sh
# Has Caddy read this checkout's Caddyfile before a deploy changes anything: a Caddy started on a file it does not take
# ends at once, and the site is down. deploy.sh and deploy-stage.sh run it first, so that such a file stops the deploy
# and what runs goes on. It is read in a container of its own beside the running one, with the same image and settings
# but no ports, and with empty volumes, gone with it, in place of the certificates and the access log.
# Usage: ./check-caddyfile.sh ENV_FILE
set -eu
cd "$(dirname "$0")"
ENV_FILE="${1:?Usage: ./check-caddyfile.sh ENV_FILE}"

# What Caddy says is shown only when it does not take the file, as printable text
if ! said="$(docker compose --env-file "$ENV_FILE" run --rm --no-deps -T -v /data -v /var/log/caddy \
  caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile </dev/null 2>&1)"; then
  printf '%s\n' "$said" | LC_ALL=C tr -cd '[:print:]\n' >&2
  echo "Caddy does not take the Caddyfile, or could not be asked: nothing is deployed, and what runs goes on." >&2
  # The running Caddy goes on with the file it read when it started, but the one it finds when it next starts is this
  echo "A refused Caddyfile must be corrected, and deployed again, before Caddy next starts (after a crash or a" >&2
  echo "reboot, say): Caddy would read it then, and the site would be down." >&2
  # deploy.sh stops on uncommitted changes, and git pull on a file that is changed on both sides
  echo "For production, correct it on main, not on the server: a file changed there stops the next deploy." >&2
  exit 1
fi
