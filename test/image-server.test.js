const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PLUGIN_ROOT, loadConfig } = require('../src/config');
const { createImageServer } = require('../src/image-server');

test('image server enforces session token and serves registered wallpaper with ETag', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awg-srv-'));
  const configOpts = { pluginRoot: PLUGIN_ROOT, dataDir: tmpDir };
  const cfg = loadConfig(configOpts);
  const srv = createImageServer({ getConfig: () => cfg, configOpts });

  try {
    const baseUrl = await srv.start();
    assert.match(baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);

    const neonRule = cfg.rules[0];
    const neonImg = neonRule.images[0];
    const url = srv.buildImageUrl(neonRule.id, neonImg);
    assert.ok(url.startsWith(`${baseUrl}/img/`));

    // Without token -> 403
    const forbidden = await fetch(`${baseUrl}/img/${neonRule.id}/${neonImg.id}`);
    assert.equal(forbidden.status, 403);
    await forbidden.text();

    // With token -> 200 PNG + ETag
    const okRes = await fetch(url);
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('content-type'), 'image/png');
    const etag = okRes.headers.get('etag');
    assert.ok(etag);
    const bytes = new Uint8Array(await okRes.arrayBuffer());
    assert.equal(bytes[0], 0x89);
    assert.equal(bytes[1], 0x50);

    // Conditional request -> 304
    const notMod = await fetch(url, { headers: { 'If-None-Match': etag } });
    assert.equal(notMod.status, 304);
    await notMod.text();

    // Pure background style returns distinct URL and distinct PNG file
    const bgUrl = srv.buildImageUrl(neonRule.id, neonImg, { backgroundStyle: 'background' });
    assert.notEqual(bgUrl, url);
    assert.ok(bgUrl.includes('style=background'));
    const bgRes = await fetch(bgUrl);
    assert.equal(bgRes.status, 200);
    const bgBytes = new Uint8Array(await bgRes.arrayBuffer());
    assert.equal(bgBytes[0], 0x89);
    assert.equal(bgBytes[1], 0x50);
    assert.notEqual(bgBytes.length, bytes.length);
  } finally {
    await srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
