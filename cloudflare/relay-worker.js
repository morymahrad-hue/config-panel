/* رله دائمی پنل کانفیگ ساز روی Cloudflare Workers
   ---------------------------------------------------
   مشکل: تونل رایگان هر چند ساعت آدرسش عوض می‌شود و کانفیگ‌های کاربران می‌میرند.
   راه‌حل: این Worker یک آدرس ثابت و همیشگی دارد (<name>.<account>.workers.dev).
   خودش آدرس سالم فعلی را از panel-status.json می‌خواند و ترافیک را — از جمله
   WebSocket که Xray به آن نیاز دارد — به همان تونل پاس می‌دهد.
   نتیجه: کانفیگ‌ها همیشه به یک آدرس ثابت وصل می‌شوند، حتی وقتی تونل عوض شود. */

const REPO = 'morymahrad-hue/config-panel';
const SOURCES = [
  `https://cdn.jsdelivr.net/gh/${REPO}@main/panel-status.json`,
  `https://raw.githubusercontent.com/${REPO}/main/panel-status.json`,
  `https://api.github.com/repos/${REPO}/contents/panel-status.json?ref=main`
];

/* آدرس‌های کاندید را می‌خواند و اولین سالم را برمی‌گرداند (با کش ۶۰ ثانیه‌ای) */
async function findBackend() {
  const cache = caches.default;
  const cacheKey = new Request('https://relay.internal/backend');

  let hit = await cache.match(cacheKey);
  if (hit) {
    const j = await hit.json();
    if (j && j.base) return j.base;
  }

  const candidates = [];
  for (const src of SOURCES) {
    try {
      const r = await fetch(src, { cf: { cacheTtl: 30 } });
      if (!r.ok) continue;
      let data = await r.json();
      if (data.content) {
        data = JSON.parse(atob(data.content.replace(/\s/g, '')));
      }
      if (data.panelUrl) candidates.push(data.panelUrl);
      (data.altUrls || []).forEach(u => candidates.push(u));
      if (candidates.length) break;
    } catch (e) { /* منبع بعدی */ }
  }

  for (const raw of candidates) {
    const base = String(raw || '').replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) continue;
    try {
      const h = await fetch(base + '/api/health', { cf: { cacheTtl: 0 } });
      if (h.ok) {
        await cache.put(cacheKey, new Response(JSON.stringify({ base }), {
          headers: { 'content-type': 'application/json', 'cache-control': 'max-age=60' }
        }));
        return base;
      }
    } catch (e) { /* آدرس بعدی */ }
  }
  return '';
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // مسیر سلامت خود رله
    if (url.pathname === '/__relay/health') {
      const base = await findBackend();
      return new Response(JSON.stringify({ ok: !!base, backend: base }), {
        headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }
      });
    }

    const corsPreflight = request.method === 'OPTIONS';
    if (corsPreflight) {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': request.headers.get('Origin') || '*',
          'access-control-allow-credentials': 'true',
          'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
          'access-control-allow-headers': 'Content-Type, Accept, Authorization',
          'access-control-max-age': '86400'
        }
      });
    }

    const base = await findBackend();
    if (!base) {
      return new Response(JSON.stringify({ error: 'backend unavailable' }), {
        status: 503, headers: { 'content-type': 'application/json', 'retry-after': '15' }
      });
    }

    const target = base + url.pathname + url.search;
    const isWS = (request.headers.get('Upgrade') || '').toLowerCase() === 'websocket';

    // بازنویسی هدرها: هاست باید همان تونل باشد، وگرنه Cloudflare/Tunnel رد می‌کند
    const headers = new Headers(request.headers);
    headers.set('host', new URL(base).host);
    headers.set('X-Forwarded-Host', url.host);
    headers.set('X-Forwarded-Proto', 'https');

    if (isWS) {
      // عبور WebSocket: هدرهای Upgrade دست‌نخورده می‌مانند
      const resp = await fetch(target, { method: 'GET', headers });
      return resp;
    }

    const init = { method: request.method, headers, redirect: 'manual' };
    if (!['GET', 'HEAD'].includes(request.method)) init.body = request.body;

    const resp = await fetch(target, init);
    const out = new Headers(resp.headers);
    out.set('access-control-allow-origin', request.headers.get('Origin') || '*');
    out.set('access-control-allow-credentials', 'true');
    out.set('x-relay-backend', new URL(base).host);
    return new Response(resp.body, { status: resp.status, headers: out });
  }
};
