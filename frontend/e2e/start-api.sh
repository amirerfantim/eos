#!/bin/sh
# Start the throwaway backend the browser tests talk to: port 8011, database
# eos_e2e (created if missing). It never touches the dev app's database.
# Run from anywhere; needs the dev stack's `db` service up.
set -e
cd "$(dirname "$0")/../.."
docker compose exec -T db psql -U eos -d eos -tc \
  "SELECT 1 FROM pg_database WHERE datname='eos_e2e'" | grep -q 1 \
  || docker compose exec -T db psql -U eos -d eos -c "CREATE DATABASE eos_e2e"
docker rm -f eos-e2e-api >/dev/null 2>&1 || true
# Mount the current source so the tests always hit today's code (the built
# image bakes in whatever code it was built with). The entrypoint applies the
# migrations to eos_e2e first; --reload picks up later source edits.
docker compose run -d --rm --name eos-e2e-api -p 8011:8000 \
  -v "$PWD/backend:/app" \
  -e DATABASE_URL=postgresql+asyncpg://eos:eos@db:5432/eos_e2e \
  -e LOGIN_MAX_FAILURES=1000 \
  backend uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload >/dev/null
for i in $(seq 1 30); do
  if curl -sf http://localhost:8011/ready >/dev/null; then
    # The test account (see e2e/api.ts). "already exists" is fine.
    docker exec -e EOS_PASSWORD="${E2E_PASSWORD:-e2e-password-123}" eos-e2e-api \
      python -m app.cli create-user --email "${E2E_EMAIL:-e2e@eos.test}" 2>&1 | grep -v "already exists" || true
    echo "e2e API ready on :8011"
    exit 0
  fi
  sleep 1
done
echo "e2e API did not start" >&2; docker logs eos-e2e-api | tail -20 >&2; exit 1
