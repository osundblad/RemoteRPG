# RemoteRPG

A virtual tabletop: Spring Boot 4 / Java 25 backend (`src/`), Angular frontend (`frontend/`), Postgres, and the
random-table generator (tables, forms, derived values). `README.md` covers running and hosting, `USAGE.md` the
features as users see them.

## Tests

- Every code change comes with tests in the same change: new behaviour, bug fixes (a test that fails without the
  fix) and changed behaviour (update the tests that describe it). Say in the summary what is not covered and why.
- Backend: JUnit 6 (Jupiter) with AssertJ; `@ParameterizedTest` and `@Nested` where they fit. Behaviour through the
  services in the Spring tests (Testcontainers, a fresh database per run), pure logic in plain unit tests (Mockito for
  collaborators where a Spring test would touch shared data). Run `./mvnw test` (needs Docker).
- Frontend: Vitest specs next to the code (`*.spec.ts`). Run `cd frontend && npx ng test --watch=false`.
- The tests use copies of the bundled `systems/` data in `src/test/resources/data/` (same folder layout), checked by
  `GeneratorTests` (tables and forms upload, validate and roll) and `frontend/src/app/core/bundled-gear.spec.ts`
  (the gear files match their tables). When the data in `systems/` changes, update the copies too; fix the data
  rather than the test when a form or table is wrong.
- Before calling a change done: the affected suites pass; for frontend changes also `npx ng lint`,
  `npx tsc --noEmit -p tsconfig.app.json`, `npx tsc --noEmit -p tsconfig.spec.json` and `npx ng build` succeed.
  CI (`.github/workflows/ci.yml`) runs all of these on every push.

## Code style

- Frontend: Prettier (`frontend/.prettierrc`). Run `npx prettier --write` on the files you change; the whole
  frontend passes `npx prettier --check .`.
- Comments say what something is or why, in plain sentences, as in the existing code (Javadoc and TSDoc on public
  types and members).
- Signals and computed values in Angular components; components are standalone.
- Development-only code (e.g. the reused Postgres container and the "stable" data keeper in
  `DevContainersConfiguration`) lives in the test sources, so it never reaches the production jar.

## Database migrations

- Flyway migrations (`src/main/resources/db/migration`) are never changed once deployed; fix with a new one, and test
  a migration that rewrites data with a test that migrates to the version before, inserts rows, and migrates on (as
  `ProjectOwnerMigrationTests`).
- A migration that rewrites stored JSON (tables, forms, sheets) walks its structure, knowing which fields are which,
  rather than matching field names in the text: V71 rewrote attributes named `value`, `name` or `result` wrongly.

## One instance

The server keeps state in its own memory: the STOMP simple broker and its subscriptions, the fog cache, the caches of
what is on each campaign's boards (`BoardCaches`: tokens and descriptions, walls, objects, drawings, notes), undo,
dice logs, presence, the throttles, the drags under way (`DragSnapshots`, `UnfinishedDrags`), the open sockets and the
per-campaign ordering (`CampaignOrder`). So only one instance may run against a database, and all of that starts empty
after a restart (clients reconnect and reload). Running more would need a STOMP broker relay, a shared cache and lock,
and a cluster-wide signal for closing sockets.

## Development data

`./mvnw spring-boot:test-run` keeps campaigns and table projects whose names start with "stable" between restarts and
deletes the rest at startup (see README). Never run a second development instance against the same reused container:
its startup cleanup would delete what the first one is using.
