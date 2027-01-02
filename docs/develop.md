# Develop RemoteRPG

Running the app from its source, in an IDE or from a terminal, and its tests. To host a game, see
[Host a game from your own computer](host.md) instead.

- [Run it](#run-it)
- [From an IDE](#from-an-ide)
- [Signing in during development](#signing-in-during-development)
- [Development data](#development-data)
- [Who can reach it](#who-can-reach-it)
- [When port 8080 is taken](#when-port-8080-is-taken)
- [Testcontainers](#testcontainers)
- [Statues](#statues)
- [Tests](#tests)

## Run it

Prerequisites: Java 25, Node.js 26 (as CI and the Docker image use), and Docker (Postgres runs in a Testcontainers container).

Use two terminals:

```bash
# Terminal 1: backend on http://localhost:8080 (starts its own Postgres in Docker, or reuses it)
./mvnw spring-boot:test-run

# Terminal 2: Angular dev server on http://localhost:4200 (proxies /api and /ws to the backend)
cd frontend
npm install
npm start
```

Open <http://localhost:4200>.

To try the GM and a player on one machine, open the GM in a normal window and the player in a private/incognito
window. Each browser profile holds one login.

## From an IDE

Instead of the first terminal, run the class `TestRemoteRpgApplication` (in `src/test/java`) from your IDE: it is the
same backend, with the same [development data](#development-data), so never run both at once: the second would delete
what the first is using. Use it rather than `RemoteRpgApplication`, which has no database to start with. For the
[made-up users](#signing-in-during-development), turn on the profile `dev-sign-in` (the environment variable
`SPRING_PROFILES_ACTIVE=dev-sign-in`). Angular still needs `npm start`, in a terminal or as the `start` script of
`frontend/package.json`.

## Signing in during development

`npm run dev:local` starts the backend with a few made-up users to sign in as (the `dev-sign-in` profile), and opens
your browser on the page to choose one once both servers are up. `--sign-in=<who>` opens it signed in as that one
instead: `super`, `admin`, `user` (or `gm`: an approved user, who becomes the GM of the campaigns they create),
`pending` or `guest` (`picker`, the default, is the page itself). It opens
<http://localhost:4200/api/auth/dev?as=user&key=...> (say), which sends that user's form itself: the key is made anew
for each run and handed to the backend, which lets it work once, within ten minutes of starting, so a link made
anywhere else, and the same address opened again (from the browser's history, say), only marks the form, to press.
Copy the address without the key to a private window for a second person, and press the user there. With
`NODE_DEBUG=child_process`, which makes Node print the key, there is no key: press the user yourself. The page answers
this machine only: for others, for a host name other than localhost, and through a proxy or tunnel that says whom it
forwards for, it is not there, and the answer is the app's own for an unknown path. The backend listens on this
machine only (see [Who can reach it](#who-can-reach-it)), but a relay of this machine's loopback put on the network (`ng serve --host 0.0.0.0`,
`ssh -L` or `-R` bound to every interface, `socat`, `kubectl port-forward --address 0.0.0.0`) connects from this
machine, and a client there may name localhost itself: no header check can tell it apart, so keep those off the
network while the made-up users are on. It will not start where Spring Boot is set to take addresses from forwarded
headers (a forwarded-header strategy, Tomcat's remote IP headers, a cloud platform). `npm run dev:local --sign-in=gm`
works too, and `-- --replace --sign-in=gm` restarts a running one with it. Without `dev:local`:

```bash
./mvnw spring-boot:test-run -Dspring-boot.run.profiles=dev-sign-in
```

`npm run dev:local -- --open` (or `./mvnw spring-boot:test-run` alone) starts the server where nobody signs in: anybody
may create a game, and nobody is a user, an admin or a superadmin there; it opens no browser.

With the made-up users, hosting needs a sign-in, as in production, and the home page links to **Development sign-in**
(<http://localhost:4200/api/auth/dev>), where you sign in as one of a few made-up users: Sigrid (superadmin), Ada
(admin), Ulla (approved user) or Pelle (waiting for approval), or sign out to be a guest. You switch between them
there at any time, without a restart: who is signed in belongs to the browser, not to the server. Being a campaign's
GM is no account role: whoever creates a campaign is its GM. Each starts with that role the first time; changes made
on the Users page are kept. Signing in starts a new browser session, so the browser's campaign logins end. Use a
private window for a second person. This sign-in is in the test sources only (`DevSignInConfiguration`), so it never
reaches the production jar.

## Development data

Campaigns and table projects whose names start with **stable** (any case, e.g. "Stable orcs") are kept between
restarts; every other one is deleted when the backend starts, so each run begins clean apart from those. Another
prefix: `./mvnw spring-boot:test-run -Dspring-boot.run.arguments=--rrpg.dev.keep-prefix=keep`. This needs
`testcontainers.reuse.enable=true` in `~/.testcontainers.properties`: the Postgres container is then kept running
between runs, and its data is in the Docker volume `rrpg-dev-db`, so it also survives a new container. When a
restart of Docker or the computer has stopped the container, the backend starts it again. To start over: stop the backend, `docker rm -f` the container that
`docker ps -a --filter volume=rrpg-dev-db` lists, and `docker volume rm rrpg-dev-db`. The tests always get a new,
empty database of their own.

## Who can reach it

The development backend listens on this machine only (`127.0.0.1`, the `loopback` profile that
`TestRemoteRpgApplication` adds; Angular's server proxies to it on localhost), and so does its database container
(published on `127.0.0.1` alone, `DevContainersConfiguration`): other devices on the network reach neither it nor
the development data. The container is named `rrpg-dev-postgres`, and Docker makes no second one of that name. A
stopped one is started again only when it is as the backend makes it (the pinned image, the data volume, nothing more
allowed than Postgres needs). A database container made otherwise (before these rules, with another image digest after
an update of production's, by another branch) is not used again, and the backend refuses
to start while it runs, naming it: stop every development backend, then `docker rm -f` the container it names (the one
`docker ps -a --filter volume=rrpg-dev-db` lists, never one picked by its image, which stage and the tests use too),
and the next start makes a new one on the same volume, with the data kept. To try the app from another device on
purpose (a phone, a second computer), open both to the network yourself: start the backend with
`SERVER_ADDRESS=0.0.0.0` in its environment (or
`-Dspring-boot.run.arguments=--server.address=0.0.0.0`; with `dev:local`, `SERVER_ADDRESS=0.0.0.0 npm run dev:local`)
and Angular with `npm start -- --host 0.0.0.0`. Only on a network you trust, and never with the [made-up users](#signing-in-during-development):
anyone there can then use the development server as you do.

## When port 8080 is taken

When Docker already uses port 8080, run both local processes together with the alternate backend port and proxy:

```bash
cd frontend
npm run dev:local
```

This starts Spring on `http://localhost:8082` and Angular on `http://localhost:4200`; Ctrl+C stops both. The local
proxy config is `frontend/proxy.local.conf.json`. Only when port 8080 is taken by something else: a second
development backend on the same reused database would delete what the first is using at startup (see
[Development data](#development-data)), so the script will not start while one answers on port 8082 or a development backend is running
(`spring-boot:test-run` with `mvn` or `mvnd`, or `TestRemoteRpgApplication` from an IDE; that second check is skipped on
Windows). `npm run dev:local -- --replace` stops your own first, as Ctrl+C would, so that it writes what it holds, and
then starts (not on Windows).

## Testcontainers

This project
uses [Testcontainers at development time](https://docs.spring.io/spring-boot/reference/features/dev-services.html#features.dev-services.testcontainers).

Testcontainers has been configured to use the following Docker images:

* [`postgres:18-alpine`](https://hub.docker.com/_/postgres) for the development server, pinned to the digest
  production uses (`docker-compose.yaml`)
* [`postgres:latest`](https://hub.docker.com/_/postgres) for the tests

## Statues

The object generator's statues are put together from drawn parts; `frontend/tools/statue-parts/README.md` explains
how to draw or add parts.

## Tests

```bash
./mvnw test                                   # backend (needs Docker for Testcontainers), in two JVMs at once;
                                              # -DforkCount=1 runs the tests in one
./mvnw test -DexcludedGroups='docker | slow'  # the quick ones only, without Docker (tags: spring, docker, slow,
                                              # local-only; see TestTags in the test sources)
cd frontend && npx ng test --watch=false      # frontend unit tests
cd frontend && npm run test:coverage          # the same, with a coverage report in frontend/coverage/
cd frontend && npx ng lint                    # ESLint, with the Angular template and accessibility rules
cd frontend && npm run test:scripts           # the development scripts' own tests (dev:local)

# End-to-end browser test (GM + player). Start the backend and `npm start` first:
cd frontend && npx playwright install chromium   # once
npm run e2e
```

GitHub Actions runs the backend tests, the frontend checks (formatting, lint, types, unit tests, the development scripts' tests, build), the Docker image build and the end-to-end tests on every push to `main` and every pull
request: see `.github/workflows/ci.yml`.
