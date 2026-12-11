const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  PLUGIN_ROOT,
  loadConfig,
  saveConfig,
  saveCustomImage,
  resolveImageFilePath,
  listBundledImages,
} = require('../src/config');

test('default config maps all 6 bundled wallpapers and resolves existing files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awg-cfg-'));
  try {
    const cfg = loadConfig({ pluginRoot: PLUGIN_ROOT, dataDir: tmpDir });
    assert.equal(cfg.rules.length, 6);
    for (const rule of cfg.rules) {
      const resolved = resolveImageFilePath(rule.images[0], { pluginRoot: PLUGIN_ROOT, dataDir: tmpDir });
      assert.ok(resolved && fs.existsSync(resolved), `Expected bundled image to exist for ${rule.name}`);
    }

    const bundled = listBundledImages(PLUGIN_ROOT).map((b) => b.path).sort();
    assert.deepEqual(bundled, [
      'background/ArGemi.png',
      'background/CGemi.png',
      'background/HGemi.png',
      'background/NeGemi.png',
      'background/opus_right.png',
      'background/sonnet_right.png',
      'skin/ArGemi.png',
      'skin/CGemi.png',
      'skin/HGemi.png',
      'skin/NeGemi.png',
      'skin/opus_right.png',
      'skin/sonnet_right.png',
    ]);

    // Verify backgroundStyle='background' resolves all 6 rules to background/*.png
    for (const rule of cfg.rules) {
      const bgPath = resolveImageFilePath(rule.images[0], {
        pluginRoot: PLUGIN_ROOT,
        dataDir: tmpDir,
        backgroundStyle: 'background',
      });
      assert.ok(bgPath && fs.existsSync(bgPath), `Expected pure background image for ${rule.name}`);
      assert.equal(path.basename(path.dirname(bgPath)), 'background');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('saveCustomImage stores image safely and resolveImageFilePath blocks traversal', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awg-img-'));
  try {
    // 1x1 transparent PNG
    const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const saved = saveCustomImage(
      { filename: 'my custom bg.png', dataBase64: `data:image/png;base64,${pngB64}` },
      { pluginRoot: PLUGIN_ROOT, dataDir: tmpDir }
    );
    assert.equal(saved.type, 'custom');
    const filePath = resolveImageFilePath(saved, { pluginRoot: PLUGIN_ROOT, dataDir: tmpDir });
    assert.ok(filePath && fs.existsSync(filePath));

    // Directory traversal must be rejected
    const bad1 = resolveImageFilePath({ type: 'bundled', path: '../secret.png' }, { pluginRoot: PLUGIN_ROOT, dataDir: tmpDir });
    const bad2 = resolveImageFilePath({ type: 'custom', path: '..\\..\\Windows\\win.ini' }, { pluginRoot: PLUGIN_ROOT, dataDir: tmpDir });
    assert.equal(bad1, null);
    assert.equal(bad2, null);

    // Persistence round-trip
    const cfg = loadConfig({ pluginRoot: PLUGIN_ROOT, dataDir: tmpDir });
    cfg.opacity = 0.55;
    saveConfig(cfg, { pluginRoot: PLUGIN_ROOT, dataDir: tmpDir });
    const reloaded = loadConfig({ pluginRoot: PLUGIN_ROOT, dataDir: tmpDir });
    assert.equal(reloaded.opacity, 0.55);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
