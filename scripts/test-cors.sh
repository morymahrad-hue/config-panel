#!/usr/bin/env bash
# تست انطباق CORS با رفتار مرورگر — برای بک‌اند پنل
#   bash scripts/test-cors.sh https://panel.example.com https://owner.github.io
set -uo pipefail
BASE="${1:?base url}"; ORIGIN="${2:?origin}"
BASE="${BASE%/}"
PASS=0; FAIL=0
ok(){ echo "PASS  $1"; PASS=$((PASS+1)); }
no(){ echo "FAIL  $1"; FAIL=$((FAIL+1)); }

hdr(){ curl -s -D- -o /dev/null --max-time 25 "$@"; }
has(){ grep -qi "^$2: *$3" <<<"$1"; }

echo "=== 1) preflight OPTIONS (browser sends this before JSON POST) ==="
R=$(hdr -X OPTIONS "$BASE/api/login" -H "Origin: $ORIGIN" \
      -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type')
CODE=$(head -1 <<<"$R" | awk '{print $2}')
[[ "$CODE" == "204" || "$CODE" == "200" ]] && ok "preflight status $CODE" || no "preflight status $CODE"
has "$R" Access-Control-Allow-Origin "$ORIGIN" && ok "preflight ACAO exact origin" || no "preflight ACAO missing/exact"
has "$R" Access-Control-Allow-Credentials true && ok "preflight ACAC=true" || no "preflight ACAC missing"
grep -qi 'access-control-allow-headers:.*content-type' <<<"$R" && ok "preflight allows content-type" || no "preflight allow-headers"

echo "=== 2) credentialed GET must echo origin (never '*') ==="
R=$(hdr "$BASE/api/me" -H "Origin: $ORIGIN")
has "$R" Access-Control-Allow-Origin "$ORIGIN" && ok "GET ACAO exact origin" || no "GET ACAO"
grep -qi 'access-control-allow-origin: \*' <<<"$R" && no "GET ACAO is '*' (illegal with credentials)" || ok "GET ACAO not wildcard"
has "$R" Access-Control-Allow-Credentials true && ok "GET ACAC=true" || no "GET ACAC"

echo "=== 3) login sets a cross-site-capable cookie ==="
R=$(hdr -X POST "$BASE/api/login" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
      -H 'x-forwarded-proto: https' -d '{"username":"admin","password":"wrong-on-purpose"}')
grep -qi 'set-cookie: *ptoken=.*samesite=none' <<<"$R" && ok "cookie SameSite=None" || \
  { grep -qi 'set-cookie' <<<"$R" && no "cookie without SameSite=None" || echo "SKIP  no Set-Cookie (login rejected as expected)"; }

echo "=== 4) unknown origin must NOT be allowed ==="
R=$(hdr "$BASE/api/me" -H "Origin: https://evil.example")
grep -qi 'access-control-allow-origin' <<<"$R" && no "alien origin got ACAO" || ok "alien origin blocked"

echo "=== 5) health reachable ==="
C=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$BASE/api/health")
[[ "$C" == "200" ]] && ok "health 200" || no "health $C"

echo
echo "RESULT: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
