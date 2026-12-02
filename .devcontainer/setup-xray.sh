#!/usr/bin/env bash
# دانلود هسته Xray (فقط بار اول ساخت Codespace)
set -e
mkdir -p xray
if [ ! -x xray/xray ]; then
  echo "==> دانلود هسته Xray…"
  curl -fsSL -o /tmp/xray.zip https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-64.zip
  unzip -o -q /tmp/xray.zip xray -d xray
  chmod +x xray/xray
fi
xray/xray version | head -1
