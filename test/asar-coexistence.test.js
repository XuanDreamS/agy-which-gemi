const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  MARKER_BEGIN,
  MARKER_END,
  stripWhichGemiBlock,
  appendWhichGemiBlock,
  resolveAntigravityResourcesDir,
  patchAsarFile,
} = require('../setup.cjs');
const { readAsarFileText } = require('../src/asar-patcher');

test('appendWhichGemiBlock and stripWhichGemiBlock coexist cleanly with antigravity-zh and gemini-neko', () => {
  const basePreload = [
    '// original preload',
    'console.log("host");',
    '',
    '// ===== AG_ZH_BEGIN:engine =====',
    '(function(){ console.log("zh"); })();',
    '// ===== AG_ZH_END:engine =====',
    '',
    '// ===== GEMINI_NEKO_HUD_BEGIN =====',
    '(function(){ console.log("neko"); })();',
    '// ===== GEMINI_NEKO_HUD_END =====',
    '',
  ].join('\n');

  const block = `${MARKER_BEGIN}\n(function(){ console.log("which-gemi"); })();\n${MARKER_END}`;
  const patched = appendWhichGemiBlock(basePreload, block);

  assert.ok(patched.includes('AG_ZH_BEGIN:engine'));
  assert.ok(patched.includes('GEMINI_NEKO_HUD_BEGIN'));
  assert.ok(patched.includes(MARKER_BEGIN));

  // Simulate antigravity-zh-plugin's BLOCK_PAIR_RE replacement when it updates:
  const zhBlockRe = /\n?\/\/ ===== AG_ZH_BEGIN:[^\n]+ =====[\s\S]*?\/\/ ===== AG_ZH_END:[^\n]+ =====\n?/g;
  const afterZhReinstall = patched.replace(zhBlockRe, '\n') + '\n// ===== AG_ZH_BEGIN:engine =====\n// updated\n// ===== AG_ZH_END:engine =====\n';
  assert.ok(afterZhReinstall.includes(MARKER_BEGIN), 'Which Gemi block must survive antigravity-zh reinstall');
  assert.ok(afterZhReinstall.includes('GEMINI_NEKO_HUD_BEGIN'), 'Neko HUD block must survive');

  // Uninstalling Which Gemi removes only its own block
  const uninstalled = stripWhichGemiBlock(afterZhReinstall);
  assert.ok(!uninstalled.includes(MARKER_BEGIN));
  assert.ok(uninstalled.includes('AG_ZH_BEGIN:engine'));
  assert.ok(uninstalled.includes('GEMINI_NEKO_HUD_BEGIN'));
});

test('real app.asar dry-run patch and uninstall preserve existing patches and remain valid', () => {
  const resourcesDir = resolveAntigravityResourcesDir();
  if (!resourcesDir) return; // Skip on environments without local Antigravity installation

  const srcAsar = path.join(resourcesDir, 'app.asar');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awg-asar-'));
  const patchedAsar = path.join(tmpDir, 'patched.asar');
  const uninstalledAsar = path.join(tmpDir, 'uninstalled.asar');

  try {
    const origPreload = readAsarFileText(srcAsar, 'dist/preload.js');
    const hadZh = origPreload.includes('AG_ZH_BEGIN:engine');
    const hadNeko = origPreload.includes('GEMINI_NEKO_HUD_BEGIN');

    patchAsarFile(srcAsar, patchedAsar, { uninstall: false });
    const nextPreload = readAsarFileText(patchedAsar, 'dist/preload.js');
    const nextMain = readAsarFileText(patchedAsar, 'dist/main.js');

    assert.ok(nextPreload.includes(MARKER_BEGIN) && nextPreload.includes(MARKER_END));
    assert.ok(nextMain.includes(MARKER_BEGIN) && nextMain.includes(MARKER_END));
    if (hadZh) assert.ok(nextPreload.includes('AG_ZH_BEGIN:engine'), 'Must preserve antigravity-zh');
    if (hadNeko) assert.ok(nextPreload.includes('GEMINI_NEKO_HUD_BEGIN'), 'Must preserve gemini-neko');

    patchAsarFile(patchedAsar, uninstalledAsar, { uninstall: true });
    const cleanedPreload = readAsarFileText(uninstalledAsar, 'dist/preload.js');
    assert.ok(!cleanedPreload.includes(MARKER_BEGIN));
    if (hadZh) assert.ok(cleanedPreload.includes('AG_ZH_BEGIN:engine'));
    if (hadNeko) assert.ok(cleanedPreload.includes('GEMINI_NEKO_HUD_BEGIN'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
