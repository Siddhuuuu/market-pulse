#!/bin/bash
# smoke_test.sh — quick sanity check before running the real load test.
# Run this first. If anything here fails, fix it before stress testing.

set -e
API="http://localhost:8000"
PASS=0
FAIL=0

check() {
  local name="$1"
  local result="$2"
  if [ "$result" = "0" ]; then
    echo "  ✅ $name"
    PASS=$((PASS+1))
  else
    echo "  ❌ $name"
    FAIL=$((FAIL+1))
  fi
}

echo "=== 1. Health check ==="
curl -sf "$API/health" > /tmp/health.json
check "API /health responds" $?
cat /tmp/health.json
echo ""

echo "=== 2. Register a fresh stress-test user ==="
EMAIL="stress_$(date +%s)@test.com"
PASSWORD="stresstest123"

curl -sf -X POST "$API/auth/register" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" > /tmp/register.json
check "Register succeeds" $?

TOKEN=$(python3 -c "import json; print(json.load(open('/tmp/register.json'))['access_token'])")
echo "  Token acquired: ${TOKEN:0:20}..."
echo ""

echo "=== 3. Authenticated endpoints ==="
curl -sf "$API/watchlist" -H "Authorization: Bearer $TOKEN" > /dev/null
check "GET /watchlist" $?

curl -sf -X POST "$API/watchlist/AAPL" -H "Authorization: Bearer $TOKEN" > /dev/null
check "POST /watchlist/AAPL" $?

curl -sf "$API/tickers/AAPL/snapshot" -H "Authorization: Bearer $TOKEN" > /dev/null
check "GET /tickers/AAPL/snapshot" $?

curl -sf "$API/backtest/strategies" -H "Authorization: Bearer $TOKEN" > /dev/null
check "GET /backtest/strategies" $?

curl -sf "$API/providers/status" -H "Authorization: Bearer $TOKEN" > /dev/null
check "GET /providers/status" $?

echo ""
echo "=== 4. SSE stream connects (3 second test) ==="
timeout 3 curl -sN "$API/stream/prices/AAPL" -H "Authorization: Bearer $TOKEN" | head -5
echo ""

echo "=================================="
echo "Smoke test: $PASS passed, $FAIL failed"
if [ $FAIL -gt 0 ]; then
  echo "Fix failures above before running the full stress test."
  exit 1
fi
echo "All good — save this token for the load test:"
echo "$TOKEN" > /tmp/stress_token.txt
echo "$TOKEN"
