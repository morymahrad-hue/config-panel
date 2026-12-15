'use strict';
// Regression: logging out must not revoke client subscriptions or restart Xray.
// A fake core verifies process lifecycle only; it does not test proxy traffic.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-logout-test-'));
  const fake = path.join(temp, 'fake-xray');
  fs.writeFileSync(fake, '#!/usr/bin/env node\nsetInterval(() => {}, 1000);\n', { mode: 0o755 });
  const port = await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), DATA_DIR: temp, XRAY_BIN: fake,
      ADMIN_USER: 'admin', ADMIN_PASS: 'test-only-password', ADMIN_PASS_FORCE: '1',
      BACKUP_TOKEN: '', PANEL_FALLBACK_TOKEN: '', BACKUP_REPO: '' },
    stdio: 'ignore'
  });
  const base = `http://127.0.0.1:${port}`;
  let corePid;
  try {
    for (let i = 0; ; i++) {
      if (i === 100) throw new Error('server startup timed out');
      try { if ((await fetch(base + '/api/health')).ok) break; } catch (_) {}
      await new Promise(r => setTimeout(r, 100));
    }
    const post = (url, body, token) => fetch(base + url, { method: 'POST', headers: {
      'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {})
    }, body: JSON.stringify(body) });
    const login = await (await post('/api/login', { username: 'admin', password: 'test-only-password' })).json();
    assert.ok(login.token);
    const db = JSON.parse(fs.readFileSync(path.join(temp, 'db.json')));
    const subUrl = base + '/s/' + db.users[0].token + '/links';
    const beforeResponse = await fetch(subUrl);
    assert.equal(beforeResponse.status, 200);
    const before = await beforeResponse.text();
    assert.ok(before.includes('vless://'));
    // Wait for the startup core restart to settle.
    await new Promise(r => setTimeout(r, 1800));
    const status = async () => (await (await fetch(base + '/api/xray/status', {
      headers: { authorization: 'Bearer ' + login.token }
    })).json());
    const core = await status();
    assert.ok(core.pid, 'fake core should be running');
    corePid = core.pid;
    assert.equal((await post('/api/logout', {}, login.token)).status, 200);
    const afterResponse = await fetch(subUrl);
    assert.equal(afterResponse.status, 200);
    assert.equal(await afterResponse.text(), before);
    await new Promise(r => setTimeout(r, 1200));
    process.kill(corePid, 0);
    assert.equal((await fetch(base + '/api/xray/status', { headers: { authorization: 'Bearer ' + login.token } })).status, 401);
    console.log('PASS: logout revokes only the admin session; subscription and core remain available');

    // The static snapshot must not advertise transports a tunnel cannot carry.
    fs.mkdirSync(path.join(temp, '.runtime'));
    fs.writeFileSync(path.join(temp, '.runtime', 'public-host'), 'example.trycloudflare.com');
    const out = path.join(temp, 'snapshot');
    execFileSync(process.execPath, [path.resolve(__dirname, '../scripts/build-github-backend.mjs'),
      '--db', path.join(temp, 'db.json'), '--out', out], { cwd: temp, stdio: 'ignore' });
    const snapshot = JSON.parse(fs.readFileSync(path.join(out, 'api/users', db.users[0].id + '.json')));
    assert.ok(snapshot.configs.some(c => c.protocol === 'vless'));
    assert.ok(snapshot.configs.every(c => !['ss'].includes(c.protocol) && !c.link.includes('type=grpc')));
    console.log('PASS: tunnel snapshot excludes unsupported transports');
  } finally {
    if (corePid) { try { process.kill(corePid, 'SIGKILL'); } catch (_) {} }
    child.kill('SIGKILL');
    await new Promise(resolve => child.once('exit', resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
