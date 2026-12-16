#!/usr/bin/env sh
# Smoke test for a running production stack:
#   docker compose up --build --detach --wait
#   ./scripts/smoke-test.sh            # or: ./scripts/smoke-test.sh http://raspberrypi.local:8080
#
# By default it only reads, so it is safe on a stack with a real leaderboard.
# CI sets these to test more on a throwaway stack:
#   SMOKE_WRITE=1    post a score and check it survives an API restart
#   SMOKE_OFFLINE=1  stop the API and check the game still loads, then start it again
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
if grep -qi '^cross-origin-opener-policy:' "$TMP_DIR/index.headers"; then
  fail "Cross-Origin-Opener-Policy is set: browsers log an error for it over plain HTTP"
fi
pass "index.html is served with security headers"

# A directory without its slash redirects; the target must not name nginx's own port.
location="$(curl -sS -D - -o /dev/null "$BASE_URL/assets" | tr -d '\r' | awk 'tolower($1) == "location:" { print $2 }')"
[ "$location" = "/assets/" ] || fail "redirects name a host or port (Location: $location), which breaks behind port forwarding"
pass "redirects stay relative, so they work on any published port"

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

curl -fsS "$BASE_URL/api/scores" | grep -q '"scores":\[' || fail "GET /api/scores"
pass "the leaderboard can be read"

post_score() {
  curl -sS -o "$TMP_DIR/post.json" -w '%{http_code}' -H 'Content-Type: application/json' -d "$1" "$BASE_URL/api/scores"
}

status="$(post_score '{"name":"","score":10,"wave":1}')"
[ "$status" = "400" ] || fail "an empty name was not rejected (HTTP $status)"
status="$(post_score '{"name":"Smoke","score":"lots","wave":1}')"
[ "$status" = "400" ] || fail "a score that is not a number was not rejected (HTTP $status)"
pass "invalid scores are rejected"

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

  wait_healthy() {
    tries=0
    until [ "$(docker inspect --format '{{.State.Health.Status}}' "$1")" = "healthy" ]; do
      tries=$((tries + 1))
      [ "$tries" -le 60 ] || fail "container $1 did not become healthy again"
      sleep 1
    done
  }

  if [ "${SMOKE_WRITE:-0}" = "1" ]; then
    status="$(post_score '{"name":"Smoke test","score":1234,"wave":7}')"
    [ "$status" = "201" ] || fail "posting a valid score failed (HTTP $status)"
    grep -q '"name":"Smoke test"' "$TMP_DIR/post.json" || fail "the saved score was not echoed back"
    $COMPOSE restart api >/dev/null
    wait_healthy "$api_id"
    curl -fsS "$BASE_URL/api/scores" | grep -q '"name":"Smoke test"' || fail "the score was lost when the API restarted"
    pass "scores are saved and survive an API restart"
  fi

  if [ "${SMOKE_OFFLINE:-0}" = "1" ]; then
    $COMPOSE stop api >/dev/null
    curl -fsS "$BASE_URL/" | grep -q '<title>Moth Hour</title>' || fail "the game is not served while the API is down"
    curl -fsS "$BASE_URL/api/health" | grep -q '"status":"unavailable"' || fail "/api/health does not report the API as unavailable"
    $COMPOSE start api >/dev/null
    wait_healthy "$api_id"
    curl -fsS "$BASE_URL/api/health" | grep -q '"status":"ok"' || fail "the API did not come back"
    pass "the game still loads while the API is down, and the API comes back"
  fi
fi

echo "All smoke tests passed for $BASE_URL"
