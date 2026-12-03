#!/usr/bin/env bash
# نصب پنل روی VPS با آدرس ثابت HTTPS (بدون نیاز به تنظیم دستی)
#   sudo bash deploy-vps.sh panel.example.com
# پیش‌نیاز: دامنه با رکورد A به IP همین سرور اشاره کند.
set -euo pipefail

DOMAIN="${1:-}"
[ -n "$DOMAIN" ] || { echo "usage: sudo bash deploy-vps.sh panel.example.com" >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker نصب نیست" >&2; exit 1; }

IMAGE="ghcr.io/morymahrad-hue/config-panel:latest"
DIR="/opt/config-panel"
mkdir -p "$DIR/data" "$DIR/caddy"

# رمز ادمین: از محیط یا به‌صورت تصادفی ساخته می‌شود
ADMIN_PASS_VALUE="${ADMIN_PASS:-$(head -c 24 /dev/urandom | base64 | tr -d '/+=' | head -c 24)}"
if [ ! -f "$DIR/credentials.txt" ]; then
  printf 'username: admin\npassword: %s\n' "$ADMIN_PASS_VALUE" > "$DIR/credentials.txt"
  chmod 600 "$DIR/credentials.txt"
  echo "رمز ادمین در $DIR/credentials.txt ذخیره شد"
fi
ADMIN_PASS_VALUE=$(sed -n 's/^password: //p' "$DIR/credentials.txt")

cat > "$DIR/docker-compose.yml" <<EOF
services:
  panel:
    image: $IMAGE
    container_name: config-panel
    restart: always
    ports:
      - "127.0.0.1:3000:3000"
      - "8443:8443"
    environment:
      ADMIN_USER: admin
      ADMIN_PASS: "$ADMIN_PASS_VALUE"
      ADMIN_PASS_FORCE: "1"
      PUBLIC_HOST: "$DOMAIN"
      PANEL_URL: "https://$DOMAIN"
    volumes:
      - ./data:/app/data
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3000/api/health"]
      interval: 30s
      timeout: 5s
      retries: 3

  caddy:
    image: caddy:2-alpine
    container_name: config-panel-caddy
    restart: always
    depends_on: [panel]
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./caddy:/data
EOF

cat > "$DIR/Caddyfile" <<EOF
$DOMAIN {
    encode gzip
    reverse_proxy panel:3000
}
EOF

cd "$DIR"
docker compose pull -q
docker compose up -d

# پایداری بیشتر: ری‌استارت خودکار سرویس در بوت
systemctl is-enabled docker >/dev/null 2>&1 || systemctl enable docker >/dev/null 2>&1 || true

echo
echo "=================================================================="
echo " پنل روی https://$DOMAIN بالا آمد"
echo " ورود: admin | رمز: $DIR/credentials.txt"
echo " بررسی سلامت: curl -fsS https://$DOMAIN/api/health"
echo "=================================================================="
