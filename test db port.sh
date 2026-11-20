#!/usr/bin/env bash
# The Postgres containers Testcontainers started (the reused development database, postgres:18-alpine, and those of
# running tests), with the port each listens on, for connecting a database tool.
docker ps --filter label=org.testcontainers=true --format '{{.Image}}  {{.Names}}  {{.Ports}}' | grep postgres
