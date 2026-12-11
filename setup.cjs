#!/usr/bin/env node
// Safe, idempotent installer / uninstaller for agy-which-gemi native Electron bridge.
// Coexists cleanly with antigravity-zh-plugin (AG_ZH_BEGIN/END) and gemini-neko-cockpit (GEMINI_NEKO_HUD_BEGIN/END).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const {
  patchAsarArchive,
  validateAsarArchive,
} = require('./src/asar-patcher');

const REPO_ROOT = __dirname;
const PLUGIN_ID = 'agy-which-gemi';
const MARKER_BEGIN = '// ===== AGY_WHICH_GEMI_BEGIN =====';
const MARKER_END = '// ===== AGY_WHICH_GEMI_END =====';

function stripWhichGemiBlock(text) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\n?${esc(MARKER_BEGIN)}[\\s\\S]*?${esc(MARKER_END)}\\n?`, 'g');
  return String(text || '').replace(re, '\n').trimEnd();
}

function appendWhichGemiBlock(originalText, blockSource) {
  const cleaned = stripWhichGemiBlock(originalText);
  return `${cleaned}\n\n${String(blockSource || '').trim()}\n`;
}

function resolveAntigravityResourcesDir(explicitDir) {
  if (explicitDir && fs.existsSync(path.join(explicitDir, 'app.asar'))) {
    return path.resolve(explicitDir);
  }
  const candidates = [];
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(
      path.join(localApp, 'Programs', 'Antigravity', 'resources'),
      path.join(localApp, 'Programs', 'antigravity', 'resources')
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Antigravity.app/Contents/Resources');
  } else {
    candidates.push(
      '/opt/Antigravity/resources',
      '/usr/share/antigravity/resources',
      path.join(os.homedir(), '.local', 'share', 'antigravity', 'resources')
    );
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'app.asar'))) return dir;
  }
  return '';
}

function syncPluginToGlobalDir() {
  const dest = path.join(os.homedir(), '.gemini', 'config', 'plugins', PLUGIN_ID);
  if (path.resolve(REPO_ROOT).toLowerCase() === path.resolve(dest).toLowerCase()) {
    return dest;
  }
  fs.mkdirSync(dest, { recursive: true });
  const skip = new Set(['.git', 'node_modules', 'data']);
  function copyDir(srcDir, dstDir) {
    fs.mkdirSync(dstDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const srcPath = path.join(srcDir, entry.name);
      const dstPath = path.join(dstDir, entry.name);
      if (entry.isDirectory()) {
        copyDir(srcPath, dstPath);
      } else if (entry.isFile()) {
        fs.copyFileSync(srcPath, dstPath);
      }
    }
  }
  copyDir(REPO_ROOT, dest);
  return dest;
}

function killAntigravityWindows() {
  if (process.platform !== 'win32') return;
  try {
    execFileSync('taskkill.exe', ['/f', '/im', 'Antigravity.exe', '/t'], { stdio: 'ignore', timeout: 8000 });
  } catch {}
  // Wait briefly for Windows file locks on app.asar to release.
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    try {
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', "(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue).Count"],
        { encoding: 'utf8', timeout: 3000 }
      ).trim();
      if (!out || Number(out) === 0) break;
    } catch {
      break;
    }
  }
}

function relaunchAntigravityWindows(resourcesDir) {
  if (process.platform !== 'win32' || !resourcesDir) return;
  const exe = path.join(path.dirname(resourcesDir), 'Antigravity.exe');
  if (!fs.existsSync(exe)) return;
  const child = spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
}

function patchAsarFile(sourceAsarPath, destAsarPath, { uninstall = false } = {}) {
  const mainBridge = fs.readFileSync(path.join(REPO_ROOT, 'hud', 'main-bridge.js'), 'utf8');
  const preloadBg = fs.readFileSync(path.join(REPO_ROOT, 'hud', 'preload-bg.js'), 'utf8');

  const modifiers = uninstall
    ? {
        'dist/main.js': (src) => `${stripWhichGemiBlock(src)}\n`,
        'dist/preload.js': (src) => `${stripWhichGemiBlock(src)}\n`,
      }
    : {
        'dist/main.js': (src) => appendWhichGemiBlock(src, mainBridge),
        'dist/preload.js': (src) => appendWhichGemiBlock(src, preloadBg),
      };

  const res = patchAsarArchive(sourceAsarPath, destAsarPath, modifiers);
  validateAsarArchive(destAsarPath, ['dist/main.js', 'dist/preload.js']);
  return res;
}

function runCli(argv = process.argv.slice(2)) {
  const uninstall = argv.includes('--uninstall');
  const relaunch = argv.includes('--relaunch');
  const dryRunIdx = argv.indexOf('--dry-run');
  const dryRunOut = dryRunIdx >= 0 ? argv[dryRunIdx + 1] : '';

  const resourcesDir = resolveAntigravityResourcesDir();
  if (!resourcesDir) {
    console.error('[ERR] 找不到 Antigravity resources/app.asar，请确认已安装 Antigravity。');
    process.exit(1);
  }
  const asarPath = path.join(resourcesDir, 'app.asar');

  if (dryRunOut) {
    const res = patchAsarFile(asarPath, path.resolve(dryRunOut), { uninstall });
    console.log(`[OK] Dry-run patched ASAR -> ${path.resolve(dryRunOut)} (${res.totalBytes} bytes)`);
    return;
  }

  if (!uninstall) {
    const synced = syncPluginToGlobalDir();
    console.log(`[OK] 已同步插件文件到 ${synced}`);
  }

  console.log('[*] 正在关闭 Antigravity 以安全写入原生背景引擎（保留汉化与猫娘补丁）...');
  killAntigravityWindows();

  const tmpOut = `${asarPath}.awg_new`;
  const keepBak = `${asarPath}.awg_keep`;
  try {
    patchAsarFile(asarPath, tmpOut, { uninstall });
    if (fs.existsSync(keepBak)) fs.unlinkSync(keepBak);
    fs.renameSync(asarPath, keepBak);
    fs.renameSync(tmpOut, asarPath);
    try { fs.unlinkSync(keepBak); } catch {}
    console.log(uninstall ? '[OK] 已从 app.asar 干净移除 Which Gemi 补丁。' : '[OK] Which Gemi 原生引擎注入完成！');
  } catch (err) {
    try {
      if (!fs.existsSync(asarPath) && fs.existsSync(keepBak)) {
        fs.renameSync(keepBak, asarPath);
      }
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    } catch {}
    console.error('[ERR] 写入 app.asar 失败（已自动回滚）:', err?.message || err);
    process.exit(1);
  }

  if (relaunch) {
    console.log('[*] 正在重新启动 Antigravity...');
    relaunchAntigravityWindows(resourcesDir);
  }
}

if (require.main === module) {
  runCli();
}

module.exports = {
  MARKER_BEGIN,
  MARKER_END,
  stripWhichGemiBlock,
  appendWhichGemiBlock,
  resolveAntigravityResourcesDir,
  patchAsarFile,
};
