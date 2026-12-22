#!/bin/sh
# Starts the app with the tutorial campaign (see README.md here) and runs generate.mjs with the arguments:
#   ./generate.sh                  takes the help's pictures again (frontend/public/help)
#   ./generate.sh pictures invite  takes only those named
#   ./generate.sh people           takes the picture of the People box, on a server people sign in to
#   ./generate.sh serve            opens the campaign to change it in the app, and saves it back here
# The server is the tests' (TutorialServer, its own fresh Postgres in Docker) on port 18299, the frontend
# `ng serve` on 4499; both stop when it is done. Building the server recompiles the project, which restarts a
# development server running from it (DevTools).
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../../.." && pwd)"
work="$root/target/tutorial"
server_port=18299
frontend_port=4499

for port in $server_port $frontend_port; do
  if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $port is in use (another server, or a tutorial run still going): stop it first" >&2
    exit 1
  fi
done

# The People box shows an owner, a co-GM and a guest, whom only a server with sign-in tells apart: it runs with the
# made-up users of the development sign-in (DevSignInConfiguration), apart from the other pictures' guests.
if [ "${1:-}" = people ]; then
  export SPRING_PROFILES_ACTIVE=dev-sign-in
  set -- pictures people-roles
fi

mkdir -p "$work"
rm -f "$work/stop"
printf '{ "/api": { "target": "http://localhost:%s", "secure": false },\n  "/ws": { "target": "http://localhost:%s", "secure": false, "ws": true } }\n' \
  $server_port $server_port > "$work/proxy.json"

cd "$root"
RRPG_TUTORIAL_SERVER=1 ./mvnw -q -B test -Dtest=TutorialServer -Djacoco.skip=true > "$work/server.log" 2>&1 &
server=$!
# No live reload: each picture saved in public/help would reload the pages the next one is being set up on.
(cd frontend && exec npx ng serve --port $frontend_port --no-live-reload --proxy-config "$work/proxy.json") > "$work/frontend.log" 2>&1 &
frontend=$!
stop() {
  touch "$work/stop"
  kill $frontend 2>/dev/null || true
  wait $server 2>/dev/null || true
}
trap stop EXIT INT TERM

echo "Starting the server and the frontend (logs in target/tutorial)..."
for _ in $(seq 1 300); do
  api=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$server_port/api/auth/status" || true)
  app=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$frontend_port/" || true)
  [ "$api" = 200 ] && [ "$app" = 200 ] && break
  if ! kill -0 $server 2>/dev/null; then
    echo "The server stopped; see target/tutorial/server.log" >&2
    exit 1
  fi
  sleep 1
done

# Playwright comes from the frontend's packages.
[ $# -gt 0 ] || set -- pictures
cd frontend
node "$here/generate.mjs" "http://localhost:$frontend_port" "$@"
