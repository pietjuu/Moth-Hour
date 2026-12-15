#!/usr/bin/env sh
# Smoke test for a running production stack:
#   docker compose up --build --detach --wait
#   ./scripts/smoke-test.sh            # or: ./scripts/smoke-test.sh http://raspberrypi.local:8080
set -eu

BASE_URL="${1:-http://localhost:${MOTH_HOUR_PORT:-8080}}"
COMPOSE="${COMPOSE:-docker compose}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

fail() {
  echo "FAIL $*" >&2
  exit 1
}

pass() {
  echo "ok   $*"
}

# --- nginx and static files -------------------------------------------------
curl -fsS "$BASE_URL/healthz" | grep -q '^ok' || fail "nginx /healthz"
pass "nginx answers /healthz"

curl -fsS -D "$TMP_DIR/index.headers" "$BASE_URL/" -o "$TMP_DIR/index.html" || fail "GET /"
grep -q '<title>Moth Hour</title>' "$TMP_DIR/index.html" || fail "index.html has no Moth Hour title"
grep -qi '^content-security-policy:' "$TMP_DIR/index.headers" || fail "missing Content-Security-Policy header"
grep -qi '^x-content-type-options: nosniff' "$TMP_DIR/index.headers" || fail "missing X-Content-Type-Options header"
pass "index.html is served with security headers"

script_path="$(grep -o '/assets/[^"]*\.js' "$TMP_DIR/index.html" | head -n 1)"
[ -n "$script_path" ] || fail "index.html references no JavaScript bundle"
curl -fsS -D "$TMP_DIR/script.headers" -o /dev/null "$BASE_URL$script_path" || fail "GET $script_path"
grep -qi '^cache-control: max-age=' "$TMP_DIR/script.headers" || fail "bundle is not cacheable"
pass "game bundle $script_path is served and cacheable"

curl -fsS "$BASE_URL/some/deep/link" | grep -q '<title>Moth Hour</title>' || fail "unknown paths do not fall back to index.html"
pass "unknown paths fall back to the game"

# --- API through the nginx proxy --------------------------------------------
curl -fsS "$BASE_URL/api/health" | grep -q '"status":"ok"' || fail "GET /api/health through nginx"
pass "API is healthy through the /api proxy"

# --- container settings -----------------------------------------------------
if command -v docker >/dev/null 2>&1; then
  api_id="$($COMPOSE ps -q api)"
  client_id="$($COMPOSE ps -q client)"
  [ -n "$api_id" ] && [ -n "$client_id" ] || fail "compose services are not running"

  docker inspect --format '{{json .NetworkSettings.Ports}}' "$api_id" | grep -q 'HostPort' && fail "the API port is published"
  pass "the API port is not published"

  api_user="$($COMPOSE exec -T api id -u)"
  client_user="$($COMPOSE exec -T client id -u)"
  [ "$api_user" != "0" ] || fail "api runs as root"
  [ "$client_user" != "0" ] || fail "client runs as root"
  pass "containers run as non-root users (api uid $api_user, client uid $client_user)"

  for id in "$api_id" "$client_id"; do
    health="$(docker inspect --format '{{.State.Health.Status}}' "$id")"
    [ "$health" = "healthy" ] || fail "container $id is $health"
  done
  pass "both containers report healthy"
fi

echo "All smoke tests passed for $BASE_URL"
