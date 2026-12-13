#!/bin/sh
# Tells who has a board open on the running server, as deploy.sh asks before restarting it: a restart cuts everybody
# off for some seconds and loses what the server keeps only in memory, such as Undo. The app's management endpoint
# "connections" answers, on port 8081 inside its container only (see docker-compose.yaml); the image has no curl, so
# bash asks, as the healthcheck does. Prints a line and exits 0 when nobody is connected, 1 when somebody is, and 2
# when the server could not be asked (it is not running, or is from before this endpoint).
# Usage: ./connected.sh [env file, default .env.prod]
set -u
cd "$(dirname "$0")"
ENV_FILE="${1:-.env.prod}"

answer="$(docker compose --env-file "$ENV_FILE" exec -T app bash -c \
  'exec 3<>/dev/tcp/127.0.0.1/8081 && printf "GET /actuator/connections HTTP/1.0\r\nHost: localhost\r\n\r\n" >&3 && cat <&3' \
  2>/dev/null)" || answer=""

# A count from the answer's JSON, e.g. {"participants":3,"campaigns":1,"connections":4}; empty when it has none
count() {
  printf '%s\n' "$answer" | tr -d '\r' | sed -n "s/.*\"$1\":\([0-9][0-9]*\).*/\1/p" | head -n 1
}
participants="$(count participants)"
campaigns="$(count campaigns)"

if [ -z "$participants" ] || [ -z "$campaigns" ]; then
  echo "Could not ask the server who is connected (it is not running, or is from before this check)"
  exit 2
fi
if [ "$participants" -eq 0 ]; then
  echo "Nobody is connected"
  exit 0
fi
echo "$participants participant(s) connected in $campaigns campaign(s)"
exit 1
