FROM node:20-alpine

ARG TARGETARCH

RUN apk add --no-cache curl unzip \
 && mkdir -p /app/xray \
 && if [ "$TARGETARCH" = "arm64" ]; then XA="Xray-linux-arm64-v8a"; else XA="Xray-linux-64"; fi \
 && curl -fsSL "https://github.com/XTLS/Xray-core/releases/latest/download/${XA}.zip" -o /tmp/xray.zip \
 && unzip -o /tmp/xray.zip xray geoip.dat geosite.dat -d /app/xray \
 && chmod +x /app/xray/xray \
 && rm -f /tmp/xray.zip

WORKDIR /app

COPY server.js .
COPY public ./public

ENV PORT=3000 XRAY_PORT=8443

EXPOSE 3000 8443

VOLUME ["/app/data"]

CMD ["node", "server.js"]
