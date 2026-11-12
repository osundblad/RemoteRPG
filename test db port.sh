#!/usr/bin/env bash

docker ps --filter ancestor=postgres:latest --format '{{.Names}}  {{.Ports}}'
