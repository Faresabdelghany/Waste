#!/bin/bash
# Run by the runner before every job: GitHub's runners start empty and this one
# does not. Containers and their volumes go, so each job's database is new;
# pulled images stay.
set -uo pipefail
docker ps -aq | xargs -r docker rm -f >/dev/null
docker volume prune -af >/dev/null
docker network prune -f >/dev/null
docker image prune -f >/dev/null
docker builder prune -f --filter until=168h >/dev/null
exit 0
