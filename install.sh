#!/usr/bin/env bash
# نصب سریع پنل کانفیگ ساز روی سرور (Ubuntu/Debian)
# استفاده:  bash install.sh ghcr.io/USER/REPO:latest
set -e

IMAGE="${1:-ghcr.io/morymahrad-hue/config-panel:latest}"
ADMIN_PASS="${ADMIN_PASS:-admin1234}"

if ! command -v docker >/dev/null 2>&1; then
  echo "==> نصب Docker…"
  curl -fsSL https://get.docker.com | sh
fi

mkdir -p /opt/config-panel/data
cd /opt/config-panel

cat > docker-compose.yml <<EOF
services:
  panel:
    image: $IMAGE
    container_name: config-panel
    restart: always
    ports:
      - "3000:3000"
      - "8443:8443"
    volumes:
      - ./data:/app/data
EOF

docker compose pull
docker compose up -d

echo ""
echo "=============================================="
echo " پنل کانفیگ ساز نصب شد ✓"
echo " آدرس پنل : http://SERVER_IP:3000"
echo " ورود     : admin / admin1234  (فوراً عوضش کن!)"
echo " کانفیگ‌ها: پورت 8443 روی دامنه/آی‌پی سرور"
echo "=============================================="
