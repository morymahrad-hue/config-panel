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
    BACKUP_PATH="${BACKUP_PATH:-panel-db.json}" BACKUP_BRANCH="${BACKUP_BRANCH:-panel-data}" \
    STABLE_HOST="${STABLE_HOST:-}" \
    GITHUB_REPOSITORY="${GITHUB_REPOSITORY:-}" PANEL_FALLBACK_TOKEN="${PANEL_FALLBACK_TOKEN:-}" \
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

# تأیید اینکه آدرس عمومی واقعاً سرویس می‌دهد (نه صفحه هشدار و نه 502)
public_ok() {
  local host="$1"
  [ -n "$host" ] || return 1
  curl -fsS --max-time 12 \
    -H 'bypass-tunnel-reminder: 1' -A 'config-panel-health/1.0' \
    "https://${host}/api/health" >/dev/null 2>&1
}

wait_public_ok() {
  local host="$1" tries="${2:-6}" i
  for i in $(seq 1 "$tries"); do
    public_ok "$host" && return 0
    sleep 5
  done
  return 1
}

# پاک کردن آدرس قبلی تا صفحه وضعیت هیچ‌وقت لینک مرده نشان ندهد
clear_public_url() {
  rm -f "$ROOT/.runtime/public-url" "$ROOT/.runtime/public-host"
  if [ -n "${STATUS_REPO:-}" ] && [ -n "${STATUS_SHA:-}" ] && [ -n "${GITHUB_TOKEN:-}" ]; then
    report_status "" pending 'در حال آماده‌سازی تونل جدید' || true
  fi
}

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

  if ! wait_public_ok "$host" 6; then
    log "Serveo آدرس داد اما پاسخ نداد؛ رد می‌شود"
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
  local host=""

  # نام ثابت فقط وقتی تبلیغ می‌شود که واقعاً گرفته شده باشد؛
  # در غیر این صورت کاربر هر ۶ ساعت با لینک مرده روبه‌رو می‌شود.
  if [ -n "${LT_SUBDOMAIN:-}" ]; then
    for attempt in 1 2 3; do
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
      case "$host" in
        "${LT_SUBDOMAIN}.loca.lt"|"${LT_SUBDOMAIN}.localtunnel.me") break ;;
        *) log "تلاش ${attempt}/3: نام ثابت ${LT_SUBDOMAIN} گرفته نشد (${host:-بدون آدرس})"; host="" ;;
      esac
      kill_tunnel
      sleep 5
    done
    if [ -z "$host" ]; then
      log "نام ثابت ${LT_SUBDOMAIN} در دسترس نیست؛ ادامه با گزینه‌های دیگر (Cloudflare/Serveo)"
      return 1
    fi
  else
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

  # localtunnel آدرس را فوراً می‌دهد اما گاهی چند ثانیه بعد 502 می‌شود؛
  # فقط تونلی منتشر می‌شود که واقعاً جواب می‌دهد.
  if ! wait_public_ok "$host" 6; then
    log "localtunnel آدرس داد اما پاسخ نداد (502)؛ رد می‌شود"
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

# تونل نام‌دار Cloudflare: آدرس ثابت روی دامنه خودتان (نیازمند CF_TUNNEL_TOKEN)
try_cloudflare_named() {
  [ -n "${CF_TUNNEL_TOKEN:-}" ] || return 1
  local host="${CF_TUNNEL_HOST:-}"
  if [ -z "$host" ]; then
    log "CF_TUNNEL_TOKEN هست اما CF_TUNNEL_HOST تنظیم نشده"
    return 1
  fi
  local bin
  bin=$(find_cloudflared) || { log "cloudflared نصب نیست"; return 1; }

  log "اتصال تونل نام‌دار Cloudflare (${host})..."
  : >"$TUNNEL_LOG"
  nohup "$bin" tunnel --no-autoupdate run --token "$CF_TUNNEL_TOKEN" >>"$TUNNEL_LOG" 2>&1 &
  echo $! >"$TUNNEL_PID"

  if ! wait_public_ok "$host" 12; then
    log "تونل نام‌دار پاسخ نداد"; tail -12 "$TUNNEL_LOG" || true
    kill_tunnel
    return 1
  fi

  log "تونل نام‌دار متصل شد: https://${host}"
  set_panel_url "$host" || true
  printf '%s' "$host" >"$ROOT/.runtime/public-host"
  printf 'https://%s\n' "$host" >"$ROOT/.runtime/public-url"
  report_status "https://${host}" success 'پنل کانفیگ ساز — لینک دائمی'
  return 0
}

try_cloudflare() {
  # سه تلاش: تونل سریع Cloudflare گاهی بار اول آدرس نمی‌دهد
  local attempt
  for attempt in 1 2 3; do
    if try_cloudflare_once; then return 0; fi
    log "تلاش ${attempt}/3 برای Cloudflare موفق نبود؛ تلاش دوباره"
    kill_tunnel
    sleep 4
  done
  return 1
}

try_cloudflare_once() {
  log "تلاش برای انتشار با Cloudflare Tunnel (quick tunnel)..."
  local bin host=""
  bin=$(find_cloudflared) || true
  if [ -z "$bin" ]; then
    log "cloudflared نصب نشد"
    return 1
  fi

  : >"$TUNNEL_LOG"
  # http2-origin: تونل سریع Cloudflare به‌صورت پیش‌فرض ترافیک HTTP/2 را به مبدأ
  # می‌فرستد و WebSocket کلاینت‌ها ۴۰۰ می‌گیرد؛ با این گزینه ارتقای WS سالم
  # عبور می‌کند (بدون آن، کانفیگ‌ها وصل نمی‌شوند).
  nohup "$bin" tunnel --no-autoupdate --protocol http2 --url "http://127.0.0.1:${PORT}" >>"$TUNNEL_LOG" 2>&1 &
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

  if ! wait_public_ok "$host" 6; then
    log "Cloudflare Tunnel آدرس داد اما پاسخ نداد؛ رد می‌شود"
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

  if ! wait_public_ok "$host" 6; then
    log "localhost.run آدرس داد اما پاسخ نداد؛ رد می‌شود"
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
    sleep 15
    if ! panel_healthy; then
      log "پنل از کار افتاد؛ راه‌اندازی مجدد"
      start_panel || true
    fi
    if ! kill -0 "$pid" 2>/dev/null; then
      log "فرایند تونل متوقف شد"
      return 1
    fi
    if [ -n "$host" ]; then
      if public_ok "$host"; then
        if [ "$failures" -gt 0 ]; then log "آدرس عمومی دوباره پاسخ داد"; fi
        failures=0
      else
        failures=$((failures + 1))
        log "آدرس عمومی پاسخ نمی‌دهد (تلاش ${failures}/2)"
        if [ "$failures" -ge 2 ]; then
          log "آدرس مرده پاک می‌شود تا لینک اشتباه منتشر نماند"
          clear_public_url
          # خودِ تونل را بکش تا حلقه‌ی بالا تونل تازه بسازد؛ برگرداندن 1 کافی
          # نبود چون ممکن بود حلقه به همان تونل مرده برگردد.
          log "بازسازی کامل تونل (۳۰ ثانیه بعد از تشخیص مرگ)"
          kill_tunnel 2>/dev/null || true
          pkill -f 'cloudflared tunnel' 2>/dev/null || true
          pkill -f 'localtunnel' 2>/dev/null || true
          pkill -f 'serveo.net' 2>/dev/null || true
          sleep 3
          return 1
        fi
      fi
    fi
  done
}


# ---------- تونل‌های موازی: چند آدرس همزمان، فرانت خودش سالم‌ترین را انتخاب می‌کند ----------
# بعضی ISPها (از جمله ایران) دامنه‌هایی مثل loca.lt را بلاک می‌کنند؛ پس فقط یک آدرس
# کافی نیست. اینجا حداکثر ۳ آدرس سالم جمع می‌کنیم و همه را در panel-status.json می‌نویسیم.

EXTRA_HOSTS_FILE="$ROOT/.runtime/public-hosts"

reset_hosts() { : > "$EXTRA_HOSTS_FILE"; }

add_host() {
  local h="$1" i
  [ -n "$h" ] || return 0
  grep -qxF "$h" "$EXTRA_HOSTS_FILE" 2>/dev/null && return 0
  # فقط آدرسی تبلیغ شود که واقعاً ۲۰۰ می‌دهد (لینک مرده ممنوع)
  for i in 1 2 3; do
    if curl -fsS --max-time 8 -A 'panel-add/1.0' -H 'bypass-tunnel-reminder: 1' \
         "https://$h/api/health" >/dev/null 2>&1; then
      printf '%s\n' "$h" >> "$EXTRA_HOSTS_FILE"
      log "آدرس سالم اضافه شد: https://$h"
      return 0
    fi
    sleep 4
  done
  log "آدرس $h پاسخ نداد؛ به فهرست آدرس‌ها اضافه نشد"
  return 1
}

# تونل cloudflare را به‌عنوان آدرس مکمل بالا می‌آورد (اگر از قبل نبود)
start_cloudflare_extra() {
  local bin host="" extra_log="$ROOT/tunnel-extra.log" attempt
  bin=$(find_cloudflared) || true
  [ -n "$bin" ] || return 1
  for attempt in 1 2; do
    : >"$extra_log"
    # متغیر TUNNEL_ORIGIN_SRC تا دو تونل همزمان تداخل نداشته باشند
    nohup "$bin" tunnel --no-autoupdate --url "http://127.0.0.1:${PORT}" >>"$extra_log" 2>&1 &
    echo $! >"${TUNNEL_PID}.extra"
    host=""
    for _ in $(seq 1 35); do
      host=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$extra_log" 2>/dev/null | tail -1 | sed 's|https://||')
      [ -n "$host" ] && break
      kill -0 "$(cat "${TUNNEL_PID}.extra" 2>/dev/null)" 2>/dev/null || break
      sleep 1
    done
    [ -n "$host" ] && break
    log "آدرس مکمل: تلاش ${attempt}/2 ناموفق"
    kill_extra_tunnels 2>/dev/null || true
    sleep 3
  done
  if [ -z "$host" ]; then
    log "آدرس مکمل: Cloudflare دوم آدرس نداد"
    tail -5 "$extra_log" 2>/dev/null || true
    return 1
  fi
  if wait_public_ok "$host" 6; then
    add_host "$host"
  else
    log "آدرس مکمل Cloudflare پاسخ نداد"
  fi
}

publish_status_now() {
  [ -n "${GITHUB_TOKEN:-}" ] || return 0
  [ -n "${GITHUB_REPOSITORY:-}" ] || return 0
  command -v node >/dev/null 2>&1 || return 0

  # «لینک باید کار کند»: قبل از انتشار، خودِ آدرس عمومی را از اینترنت چک کن.
  # Cloudflare گاهی 530 می‌دهد در حالی که پروسه بالاست؛ چنین آدرسی منتشر نشود.
  local host url ok=0 i
  host=$(cat "$ROOT/.runtime/public-host" 2>/dev/null | tr -d '\n')
  if [ -n "$host" ]; then
    url="https://$host"
    for i in 1 2 3 4 5 6; do
      if curl -fsS --max-time 10 -A 'panel-publish/1.0' \
           -H 'bypass-tunnel-reminder: 1' "$url/api/health" >/dev/null 2>&1; then ok=1; break; fi
      sleep 5
    done
    if [ "$ok" != "1" ]; then
      log "⚠️ آدرس $url هنوز پاسخ ۲۰۰ نمی‌دهد؛ انتشار انجام نشد تا لینک مرده منتشر نشود"
      return 1
    fi
  fi

  ( cd "$ROOT" && GITHUB_TOKEN="$GITHUB_TOKEN" GITHUB_REPOSITORY="$GITHUB_REPOSITORY" \
      PAGES_BASE="${PAGES_BASE:-}" node scripts/publish-status.mjs >>"$ROOT/.runtime/publish.log" 2>&1 ) || true
  log "وضعیت (همراه آدرس‌های جایگزین) منتشر شد — تأیید شده"
}

kill_extra_tunnels() {
  if [ -f "${TUNNEL_PID}.extra" ]; then
    pkill -P "$(cat "${TUNNEL_PID}.extra" 2>/dev/null)" 2>/dev/null || true
    kill "$(cat "${TUNNEL_PID}.extra" 2>/dev/null)" 2>/dev/null || true
    rm -f "${TUNNEL_PID}.extra"
  fi
}

trap 'log "دریافت سیگنال توقف"; kill_tunnel; exit 0' INT TERM

start_panel || exit 1

while true; do
  # هر دور یک تونل کاملاً تازه می‌سازیم؛ اگر دور قبل تونل مرده بود کمی صبر می‌کنیم
  # تا Cloudflare آدرس قبلی را آزاد کند و آدرس تازه سریع کار کند.
  sleep 5
  # ترتیب بر اساس آزمون واقعی از شبکه گیت‌هاب:
  #   Cloudflare → 200 ، localtunnel → 502 ، Serveo/localhost.run → در دسترس نیست
  # اولویت با تونلی است که واقعاً سرویس می‌دهد.
  reset_hosts
  # ترتیب: Cloudflare اول (در ایران باز است)؛ loca.lt فقط آخرین گزینه
  if try_cloudflare_named; then
    add_host "$(cat "$ROOT/.runtime/public-host" 2>/dev/null || true)"
    # آدرس مکمل: اگر ISP کاربر trycloudflare را باز کند، مسیر دوم هم آماده است
    start_cloudflare_extra || true
    publish_status_now
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  elif try_cloudflare; then
    add_host "$(cat "$ROOT/.runtime/public-host" 2>/dev/null || true)"
    # یک تونل Cloudflare دوم با نام متفاوت تا اگر یکی بلاک شد، دیگری کار کند
    start_cloudflare_extra || true
    publish_status_now
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  elif [ "${ALLOW_LOCALTUNNEL_PRIMARY:-0}" = "1" ] && try_localtunnel; then
    add_host "$(cat "$ROOT/.runtime/public-host" 2>/dev/null || true)"
    # loca.lt در ایران بلاک است؛ Cloudflare را به‌عنوان مسیر دوم بالا می‌آوریم
    log "آدرس loca.lt انتخاب شد؛ بالا آوردن مسیر جایگزین Cloudflare برای ISPهایی که آن را بلاک می‌کنند"
    start_cloudflare_extra || true
    publish_status_now
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  elif try_serveo; then
    add_host "$(cat "$ROOT/.runtime/public-host" 2>/dev/null || true)"
    publish_status_now
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  elif try_localhost_run; then
    add_host "$(cat "$ROOT/.runtime/public-host" 2>/dev/null || true)"
    publish_status_now
    monitor_tunnel "$(cat "$TUNNEL_PID")" || true
  else
    log "هیچ تونلی برقرار نشد؛ تلاش مجدد تا ۱۵ ثانیه دیگر"
    sleep 15
  fi
  kill_extra_tunnels
  kill_tunnel
  sleep 3
done
