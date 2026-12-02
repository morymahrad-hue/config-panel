#!/usr/bin/env bash
# اجرای پنل + انتشار عمومی با Serveo، Cloudflare Tunnel، localhost.run و localtunnel (fallback)
# برای GitHub Actions و اجرای محلی طراحی شده است.
set -u
# بدون buffering تا آدرس تونل سریع‌تر در لاگ ظاهر شود
export PYTHONUNBUFFERED=1

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

PORT="${PORT:-3000}"
XRAY_PORT="${XRAY_PORT:-8443}"
export PORT XRAY_PORT

PANEL_LOG="${PANEL_LOG:-$ROOT/panel.log}"
TUNNEL_LOG="${TUNNEL_LOG:-$ROOT/tunnel.log}"
PANEL_PID="$ROOT/.panel.pid"
TUNNEL_PID="$ROOT/.tunnel.pid"
ADMIN_USER="${ADMIN_USER:-admin}"
# خالی بماند تا server.js از ADMIN_PASS_SHA256 یا پیش‌فرض خودش استفاده کند
ADMIN_PASS="${ADMIN_PASS:-}"
ADMIN_PASS_SHA256="${ADMIN_PASS_SHA256:-}"
INTERNAL_TOKEN="${PANEL_INTERNAL_TOKEN:-}"
if [ -z "$INTERNAL_TOKEN" ]; then
  INTERNAL_TOKEN=$(openssl rand -hex 32 2>/dev/null || node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")
fi
SERVEO_HOST="${SERVEO_HOST:-mahradpanel}"
SERVEO_USER="${SERVEO_USER:-}"
LT_SUBDOMAIN="${LT_SUBDOMAIN:-mahradpanel}"

mkdir -p "$ROOT/.runtime"
chmod 700 "$ROOT/.runtime" 2>/dev/null || true

log() { printf '[%s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }

report_status() {
  local url="${1:-}" state="${2:-success}" desc="${3:-پنل کانفیگ ساز — لینک زنده}"
  [ -n "$url" ] || return 0
  [ -n "${STATUS_REPO:-}" ] && [ -n "${STATUS_SHA:-}" ] || return 0
  [ -n "${GITHUB_TOKEN:-}" ] || return 0
  if command -v gh >/dev/null 2>&1; then
    gh api "repos/${STATUS_REPO}/statuses/${STATUS_SHA}" \
      -f state="$state" -f context=panel-url \
      -f target_url="$url" -f description="$desc" >/dev/null 2>&1 || true
  else
    curl -fsS --max-time 10 -X POST \
      -H "Authorization: Bearer ${GITHUB_TOKEN}" \
      -H 'Accept: application/vnd.github+json' \
      "https://api.github.com/repos/${STATUS_REPO}/statuses/${STATUS_SHA}" \
      -d "{\"state\":\"${state}\",\"context\":\"panel-url\",\"target_url\":\"${url}\",\"description\":\"${desc}\"}" >/dev/null 2>&1 || true
  fi
}

panel_healthy() {
  curl -fsS --max-time 4 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1
}

start_panel() {
  if panel_healthy; then
    log "پنل از قبل فعال است"
    return 0
  fi
  log "راه‌اندازی پنل روی پورت ${PORT}..."
  PORT="$PORT" XRAY_PORT="$XRAY_PORT" \
    ADMIN_PASS="$ADMIN_PASS" ADMIN_PASS_SHA256="$ADMIN_PASS_SHA256" \
    PANEL_INTERNAL_TOKEN="$INTERNAL_TOKEN" \
    BACKUP_REPO="${BACKUP_REPO:-}" BACKUP_TOKEN="${BACKUP_TOKEN:-}" \
    BACKUP_PATH="${BACKUP_PATH:-db.json}" BACKUP_BRANCH="${BACKUP_BRANCH:-main}" \
    nohup node "$ROOT/server.js" >>"$PANEL_LOG" 2>&1 &
  echo $! >"$PANEL_PID"
  for _ in $(seq 1 30); do
    if panel_healthy; then
      log "پنل آماده است (PID $(cat "$PANEL_PID"))"
      return 0
    fi
    sleep 1
  done
  log "خطا: پنل بالا نیامد"; tail -30 "$PANEL_LOG" || true
  return 1
}

set_panel_url() {
  local host="$1"
  [ -n "$host" ] || return 1
  if [ -n "$INTERNAL_TOKEN" ]; then
    local code
    code=$(curl -sS --max-time 8 -o /tmp/panel-settings.json -w '%{http_code}' \
      -X POST "http://127.0.0.1:${PORT}/api/internal/public-url" \
      -H 'Content-Type: application/json' \
      -H "X-Internal-Token: ${INTERNAL_TOKEN}" \
      --data-binary "$(printf '{"host":"%s"}' "$host")" || true)
    if [ "$code" = "200" ]; then
      log "آدرس عمومی پنل تنظیم شد: https://${host}"
      return 0
    fi
    log "تنظیم آدرس از مسیر داخلی ناموفق بود (HTTP ${code})"
  fi

  # اجرای محلی با رمز ادمین
  local code
  code=$(curl -sS --max-time 8 -o /tmp/panel-login.json -w '%{http_code}' \
    -X POST "http://127.0.0.1:${PORT}/api/login" \
    -H 'Content-Type: application/json' \
    -c /tmp/config-panel-cookie \
    --data-binary "$(printf '{"username":"%s","password":"%s"}' "$ADMIN_USER" "$ADMIN_PASS")" || true)
  if [ "$code" != "200" ]; then
    log "ورود به پنل برای تنظیم آدرس ناموفق بود"
    return 1
  fi
  code=$(curl -sS --max-time 8 -o /tmp/panel-settings.json -w '%{http_code}' \
    -X POST "http://127.0.0.1:${PORT}/api/settings" \
    -H 'Content-Type: application/json' \
    -b /tmp/config-panel-cookie \
    --data-binary "$(printf '{"publicHost":"%s","panelUrl":"https://%s"}' "$host" "$host")" || true)
  if [ "$code" = "200" ]; then
    log "آدرس عمومی پنل تنظیم شد: https://${host}"
    return 0
  fi
  return 1
}

extract_serveo_url() {
  grep -Eo 'https://[A-Za-z0-9.-]+\.(serveo\.net|serveousercontent\.com)' "$TUNNEL_LOG" 2>/dev/null \
    | tail -1 | sed -E 's#^https://##'
}

extract_localtunnel_url() {
  grep -Eo 'https://[A-Za-z0-9.-]+\.(loca\.lt|localtunnel\.me)' "$TUNNEL_LOG" 2>/dev/null \
    | tail -1 | sed -E 's#^https://##'
}

extract_trycloudflare_url() {
  grep -Eo 'https://[A-Za-z0-9.-]+\.trycloudflare\.com' "$TUNNEL_LOG" 2>/dev/null \
    | tail -1 | sed -E 's#^https://##'
}

# localhost.run گاهی پیش از اتصال نام کاربری/آدرس پیش‌فرض را چاپ می‌کند؛
# فقط ساب‌دامنه واقعیِ ساخته‌شده قابل استفاده است.
extract_localhost_run_url() {
  grep -Eo 'https://[A-Za-z0-9.-]+\.(lhr\.life|localhost\.run)' "$TUNNEL_LOG" 2>/dev/null \
    | tail -1 | sed -E 's#^https://##' \
    | grep -viE '^(www\.|admin\.|localhost\.run$|lhr\.life$)' || true
}

find_cloudflared() {
  local bin
  if bin=$(command -v cloudflared 2>/dev/null); then
    printf '%s' "$bin"; return 0
  fi
  for bin in "$ROOT/.runtime/cloudflared" "$ROOT/cloudflared" "$HOME/.local/bin/cloudflared"; do
    [ -x "$bin" ] && { printf '%s' "$bin"; return 0; }
  done
  return 1
}

# آدرس نهاییِ نصب cloudflared در workflow دقیقاً همان جایی است که اینجا جست‌وجو می‌شود.

kill_tunnel() {
  if [ -f "$TUNNEL_PID" ]; then
    local pid
    pid=$(cat "$TUNNEL_PID" 2>/dev/null || true)
    if [ -n "${pid:-}" ]; then
      pkill -P "$pid" 2>/dev/null || true
      kill "$pid" 2>/dev/null || true
    fi
    rm -f "$TUNNEL_PID"
  fi
  pkill -f 'serveo.net' 2>/dev/null || true
  pkill -f 'localtunnel' 2>/dev/null || true
  pkill -f 'cloudflared tunnel' 2>/dev/null || true
}

try_serveo() {
  [ -n "${SERVEO_SSH_KEY:-}" ] || return 1
  log "تلاش برای انتشار با Serveo..."
  mkdir -p "$HOME/.ssh"
  printf '%s\n' "$SERVEO_SSH_KEY" >"$HOME/.ssh/serveo_key"
  chmod 600 "$HOME/.ssh/serveo_key"

  local target="${SERVEO_HOST}:80:localhost:${PORT}"
  local userhost="serveo.net"
  [ -n "$SERVEO_USER" ] && userhost="${SERVEO_USER}@serveo.net"
  local ports="${SERVEO_PORT:-22}"
  case ",${ports}," in *,443,*) ;; *) ports="${ports},443" ;; esac

  local sport host=""
  for sport in ${ports//,/ }; do
    log "اتصال Serveo روی پورت ${sport}..."
    ssh-keyscan -T 8 -p "$sport" serveo.net >>"$HOME/.ssh/known_hosts" 2>/dev/null || true
    : >"$TUNNEL_LOG"
    ssh -i "$HOME/.ssh/serveo_key" \
      -o StrictHostKeyChecking=accept-new \
      -o UserKnownHostsFile="$HOME/.ssh/known_hosts" \
      -o ServerAliveInterval=20 \
      -o ServerAliveCountMax=3 \
      -o ExitOnForwardFailure=yes \
      -o ConnectTimeout=15 \
      -o TCPKeepAlive=yes \
      -p "$sport" \
      -N -R "$target" "$userhost" >>"$TUNNEL_LOG" 2>&1 &
    echo $! >"$TUNNEL_PID"

    for _ in $(seq 1 30); do
      host=$(extract_serveo_url)
      [ -n "$host" ] && break
      kill -0 "$(cat "$TUNNEL_PID")" 2>/dev/null || break
      sleep 1
    done
    [ -n "$host" ] && break
    kill_tunnel
  done

  if [ -z "$host" ]; then
    log "Serveo متصل نشد"; tail -12 "$TUNNEL_LOG" || true
    kill_tunnel
    return 1
  fi

  log "Serveo متصل شد: https://${host}"
  set_panel_url "$host" || true
  printf '%s' "$host" >"$ROOT/.runtime/public-host"
  printf 'https://%s\n' "$host" >"$ROOT/.runtime/public-url"
  report_status "https://${host}" success 'پنل کانفیگ ساز — لینک زنده'
  return 0
}

try_localtunnel() {
  log "تلاش برای انتشار با localtunnel..."
  : >"$TUNNEL_LOG"
  if [ -n "$LT_SUBDOMAIN" ]; then
    nohup npx -y localtunnel --port "$PORT" --subdomain "$LT_SUBDOMAIN" >>"$TUNNEL_LOG" 2>&1 &
  else
    nohup npx -y localtunnel --port "$PORT" >>"$TUNNEL_LOG" 2>&1 &
  fi
  echo $! >"$TUNNEL_PID"

  local host=""
  for _ in $(seq 1 60); do
    host=$(extract_localtunnel_url)
    [ -n "$host" ] && break
    kill -0 "$(cat "$TUNNEL_PID")" 2>/dev/null || break
    sleep 1
  done

  # اگر ساب‌دامنه در اختیار دیگری باشد، localtunnel یک نام تصادفی می‌دهد؛
  # در این حالت دوباره با نام درخواستی تلاش می‌کنیم تا لینک ثابت حفظ شود.
  if [ -n "$host" ] && [ -n "${LT_SUBDOMAIN:-}" ]; then
    case "$host" in
      "${LT_SUBDOMAIN}.loca.lt"|"${LT_SUBDOMAIN}.localtunnel.me") ;;
      *)
        log "نام ثابت ${LT_SUBDOMAIN} در دسترس نبود (${host})؛ تلاش مجدد..."
        kill_tunnel
        sleep 5
        : >"$TUNNEL_LOG"
        nohup npx -y localtunnel --port "$PORT" --subdomain "$LT_SUBDOMAIN" >>"$TUNNEL_LOG" 2>&1 &
        echo $! >"$TUNNEL_PID"
        host=""
        for _ in $(seq 1 45); do
          host=$(extract_localtunnel_url)
          [ -n "$host" ] && break
          kill -0 "$(cat "$TUNNEL_PID")" 2>/dev/null || break
          sleep 1
        done
        ;;
    esac
  fi

  if [ -z "$host" ] && [ -n "$LT_SUBDOMAIN" ]; then
    log "ساب‌دامنه localtunnel در دسترس نبود؛ تلاش با آدرس تصادفی"
    kill_tunnel
    : >"$TUNNEL_LOG"
    nohup npx -y localtunnel --port "$PORT" >>"$TUNNEL_LOG" 2>&1 &
    echo $! >"$TUNNEL_PID"
    for _ in $(seq 1 45); do
      host=$(extract_localtunnel_url)
      [ -n "$host" ] && break
      kill -0 "$(cat "$TUNNEL_PID")" 2>/dev/null || break
      sleep 1
    done
  fi

  if [ -z "$host" ]; then
    log "localtunnel متصل نشد"; tail -12 "$TUNNEL_LOG" || true
    kill_tunnel
    return 1
  fi

  log "localtunnel متصل شد: https://${host}"
  set_panel_url "$host" || true
  printf '%s' "$host" >"$ROOT/.runtime/public-host"
  printf 'https://%s\n' "$host" >"$ROOT/.runtime/public-url"
  report_status "https://${host}" success 'پنل کانفیگ ساز — لینک زنده'
  return 0
}

try_cloudflare() {
  log "تلاش برای انتشار با Cloudflare Tunnel (quick tunnel)..."
  local bin host=""
  bin=$(find_cloudflared) || true
  if [ -z "$bin" ]; then
    log "cloudflared نصب نشد"
    return 1
  fi

  : >"$TUNNEL_LOG"
  nohup "$bin" tunnel --no-autoupdate --url "http://127.0.0.1:${PORT}" >>"$TUNNEL_LOG" 2>&1 &
  echo $! >"$TUNNEL_PID"

  for _ in $(seq 1 40); do
    host=$(extract_trycloudflare_url)
    [ -n "$host" ] && break
    kill -0 "$(cat "$TUNNEL_PID")" 2>/dev/null || break
    sleep 1
  done

  if [ -z "$host" ]; then
    log "Cloudflare Tunnel متصل نشد"; tail -10 "$TUNNEL_LOG" || true
    kill_tunnel
    return 1
  fi

  log "Cloudflare Tunnel متصل شد: https://${host}"
  set_panel_url "$host" || true
  printf '%s' "$host" >"$ROOT/.runtime/public-host"
  printf 'https://%s\n' "$host" >"$ROOT/.runtime/public-url"
  report_status "https://${host}" success 'پنل کانفیگ ساز — لینک زنده'
  return 0
}

try_localhost_run() {
  log "تلاش برای انتشار با localhost.run..."
  mkdir -p "$HOME/.ssh"
  local sport host=""
  for sport in 22 443; do
    : >"$TUNNEL_LOG"
    ssh -T \
      -o StrictHostKeyChecking=accept-new \
      -o UserKnownHostsFile="$HOME/.ssh/known_hosts" \
      -o ServerAliveInterval=20 \
      -o ServerAliveCountMax=3 \
      -o ExitOnForwardFailure=yes \
      -o ConnectTimeout=15 \
      -p "$sport" -R "80:localhost:${PORT}" localhost.run >>"$TUNNEL_LOG" 2>&1 &
    echo $! >"$TUNNEL_PID"
    for _ in $(seq 1 30); do
      host=$(extract_localhost_run_url)
      [ -n "$host" ] && break
      kill -0 "$(cat "$TUNNEL_PID")" 2>/dev/null || break
      sleep 1
    done
    [ -n "$host" ] && break
    kill_tunnel
  done

  if [ -z "$host" ]; then
    log "localhost.run متصل نشد"; tail -10 "$TUNNEL_LOG" || true
    kill_tunnel
    return 1
  fi

  log "localhost.run متصل شد: https://${host}"
  set_panel_url "$host" || true
  printf '%s' "$host" >"$ROOT/.runtime/public-host"
  printf 'https://%s\n' "$host" >"$ROOT/.runtime/public-url"
  report_status "https://${host}" success 'پنل کانفیگ ساز — لینک زنده'
  return 0
}

monitor_tunnel() {
  local pid="$1"
  local host failures=0
  host=$(cat "$ROOT/.runtime/public-host" 2>/dev/null || true)
  while true; do
    sleep 30
    if ! panel_healthy; then
      log "پنل از کار افتاد؛ راه‌اندازی مجدد"
      start_panel || true
    fi
    if ! kill -0 "$pid" 2>/dev/null; then
      log "فرایند تونل متوقف شد"
      return 1
    fi
    if [ -n "$host" ]; then
      if curl -fsS --max-time 12 \
        -H 'bypass-tunnel-reminder: 1' -A 'config-panel-health/1.0' \
        "https://${host}/api/health" >/dev/null 2>&1; then
        failures=0
      else
        # برخی شبکه‌ها TLS تونل را مسدود می‌کنند؛ فقط پس از چند خطا reconnect کن.
        failures=$((failures + 1))
        log "آدرس عمومی پاسخ نمی‌دهد (تلاش ${failures}/3)"
        if [ "$failures" -ge 3 ]; then return 1; fi
      fi
    fi
  done
}

trap 'log "دریافت سیگنال توقف"; kill_tunnel; exit 0' INT TERM

start_panel || exit 1

while true; do
  # localtunnel با ساب‌دامنه ثابت اول است: آدرس پنل همیشه https://mahradpanel.loca.lt می‌ماند.
  if try_localtunnel; then
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  elif try_serveo; then
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  elif try_cloudflare; then
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  elif try_localhost_run; then
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  else
    log "هیچ تونلی برقرار نشد؛ تلاش مجدد تا ۱۵ ثانیه دیگر"
    sleep 15
  fi
  kill_tunnel
  sleep 3
done
