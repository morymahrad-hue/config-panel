#!/usr/bin/env bash
# تست ورود واقعی از مسیر GitHub Pages (Bearer, بدون کوکی)
#   bash scripts/test-login.sh <base> <origin> <user> <pass>
set -uo pipefail
BASE="${1%/}"; ORIGIN="${2:-https://morymahrad-hue.github.io}"; U="${3:-admin}"; P="${4:-}"
[ -n "$P" ] || { echo "رمز لازم است"; exit 2; }

R=$(curl -s --max-time 25 -X POST "$BASE/api/login" \
      -H "Origin: $ORIGIN" -H 'Content-Type: application/json' -H 'x-forwarded-proto: https' \
      -D /tmp/h.txt -d "{\"username\":\"$U\",\"password\":\"$P\"}")
CODE=$(head -1 /tmp/h.txt | awk '{print $2}')
TOK=$(python3 -c 'import json,sys;print(json.load(sys.stdin).get("token",""))' <<<"$R" 2>/dev/null)

echo "login HTTP $CODE | token=${TOK:0:10}…(${#TOK})"
grep -qi "access-control-allow-origin: *$ORIGIN" /tmp/h.txt && echo "PASS  CORS origin echoed" || echo "FAIL  CORS origin"
[ -n "$TOK" ] && echo "PASS  token issued" || { echo "FAIL  no token"; exit 1; }

for ep in /api/me /api/users /api/inbounds /api/servers /api/stats /api/settings /api/xray/status; do
  C=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$BASE$ep" -H "Authorization: Bearer $TOK" -H "Origin: $ORIGIN")
  [ "$C" = "200" ] && echo "PASS  $ep → 200" || echo "FAIL  $ep → $C"
done

C=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$BASE/api/me" -H "Authorization: Bearer deadbeef" -H "Origin: $ORIGIN")
[ "$C" = "401" ] && echo "PASS  invalid token rejected" || echo "FAIL  invalid token → $C"

C=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 -X POST "$BASE/api/logout" -H "Authorization: Bearer $TOK" -H "Origin: $ORIGIN")
C2=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$BASE/api/me" -H "Authorization: Bearer $TOK" -H "Origin: $ORIGIN")
[ "$C2" = "401" ] && echo "PASS  logout revokes token" || echo "FAIL  token survived logout ($C2)"
