#!/usr/bin/env bash
# Use only in an isolated copy with fictional data. Never run against production.
set -euo pipefail
umask 077
: "${CHROME_EXEC:?Point CHROME_EXEC at a local Playwright-compatible Chromium}"
test -x "$CHROME_EXEC"
if compgen -G 'serviceAccount*.json' >/dev/null ||
   find . -maxdepth 1 -name '.env*' ! -name '.env.example' | grep -q . ||
   [[ -n "${FIREBASE_SERVICE_ACCOUNT_PATH:-}${GOOGLE_APPLICATION_CREDENTIALS:-}${FIREBASE_CONFIG:-}${K_SERVICE:-}" ]]; then
  echo "Refusing credentialed workspace." >&2
  exit 2
fi
if curl --noproxy '*' -sS --max-time 1 -o /dev/null http://127.0.0.1:4184/login 2>/dev/null; then
  echo "Port 4184 is occupied; refusing to test an unknown service." >&2
  exit 2
fi
export SITETALENT_OPS_TEST_MODE=memory
if [[ ! -f data/normalized.json ]]; then
  python3 tests/make-synthetic-assessment.py
else
  python3 - <<'PY'
from pathlib import Path
import json
rows=json.loads(Path("data/normalized.json").read_text())["workers"]
assert [w["code"] for w in rows]==["QA-001","QA-002","QA-003"], "Refusing non-synthetic fixture"
PY
fi
env -i HOME="$HOME" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 ./node_modules/.bin/next build
serverlog=$(mktemp -t sitetalent-acceptance.XXXXXX)
env -i HOME="$HOME" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 SITETALENT_OPS_TEST_MODE=memory \
  SITETALENT_AUTH_ORIGIN=http://127.0.0.1:4184 SITETALENT_BOOTSTRAP_EMAIL=qa-root@example.invalid \
  SITETALENT_BOOTSTRAP_PASSWORD='QaOnly-Locally-2026!' \
  ./node_modules/.bin/next start --hostname 127.0.0.1 --port 4184 > "$serverlog" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; rm -f "$serverlog"' EXIT
for _ in $(seq 1 60); do
  if curl --noproxy '*' -fsS -o /dev/null http://127.0.0.1:4184/login 2>/dev/null; then break; fi
  sleep .25
done
python3 tests/site-operations-acceptance.py
