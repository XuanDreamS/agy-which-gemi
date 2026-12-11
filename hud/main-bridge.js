// ===== AGY_WHICH_GEMI_BEGIN =====
(function () {
  try {
    const electron = require('electron');
    const ipcMain = electron && electron.ipcMain;
    const BrowserWindow = electron && electron.BrowserWindow;
    if (!ipcMain || globalThis.__AGY_WHICH_GEMI_MAIN_BRIDGE__) return;
    globalThis.__AGY_WHICH_GEMI_MAIN_BRIDGE__ = true;

    const crypto = require('crypto');
    const fs = require('fs');
    const http = require('http');
    const os = require('os');
    const path = require('path');
    const { URL } = require('url');

    const PLUGIN_NAME = 'agy-which-gemi';
    const HOME = os.homedir();
    const PLUGIN_ROOT = path.join(HOME, '.gemini', 'config', 'plugins', PLUGIN_NAME);
    const HOST_CONFIG_PATH = path.join(HOME, '.gemini', 'config', 'config.json');
    const DATA_DIR = path.join(HOME, '.gemini', 'antigravity', 'plugin_data', PLUGIN_NAME);
    const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
    const STATE_PATH = path.join(DATA_DIR, 'runtime-state.json');
    const CUSTOM_IMAGES_DIR = path.join(DATA_DIR, 'custom-images');

    const ALLOWED_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp', '.svg']);
    const MIME = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.avif': 'image/avif',
      '.bmp': 'image/bmp',
      '.svg': 'image/svg+xml',
    };

    const SESSION_TOKEN = crypto.randomBytes(16).toString('hex');
    let serverPort = 0;

    function isPathInside(parentDir, targetPath) {
      const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
      return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
    }

    function readJsonSafe(filePath) {
      try {
        if (!fs.existsSync(filePath)) return null;
        return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
      } catch {
        return null;
      }
    }

    function isPluginEnabledInHost() {
      const hostCfg = readJsonSafe(HOST_CONFIG_PATH);
      if (!hostCfg || typeof hostCfg !== 'object') return true;
      return hostCfg.plugins?.[PLUGIN_NAME]?.enabled !== false;
    }

    function defaultConfig() {
      return {
        schemaVersion: 1,
        enabled: true,
        backgroundStyle: 'skin',
        fallbackMode: 'first',
        transition: 'fade',
        transitionMs: 420,
        layerMode: 'overlay',
        opacity: 0.3,
        scrimOpacity: 0.5,
        blur: 0,
        brightness: 0.9,
        fit: 'cover',
        position: 'center center',
        previewRuleId: '',
        rules: [
          { id: 'rule-neon', name: 'Gemini 4 Neon', enabled: true, matchMode: 'substring', keywords: ['Neon'], images: [{ id: 'img-neon-default', type: 'bundled', path: 'skin/NeGemi.png', label: 'NeGemi.png' }] },
          { id: 'rule-argon', name: 'Gemini 4 Argon', enabled: true, matchMode: 'substring', keywords: ['Argon'], images: [{ id: 'img-argon-default', type: 'bundled', path: 'skin/ArGemi.png', label: 'ArGemi.png' }] },
          { id: 'rule-carbon', name: 'Gemini 4 Carbon', enabled: true, matchMode: 'substring', keywords: ['Carbon'], images: [{ id: 'img-carbon-default', type: 'bundled', path: 'skin/CGemi.png', label: 'CGemi.png' }] },
          { id: 'rule-hydrogen', name: 'Gemini 4 Hydrogen', enabled: true, matchMode: 'substring', keywords: ['Hydrogen'], images: [{ id: 'img-hydrogen-default', type: 'bundled', path: 'skin/HGemi.png', label: 'HGemi.png' }] },
          { id: 'rule-opus', name: 'Claude Opus', enabled: true, matchMode: 'substring', keywords: ['Opus'], images: [{ id: 'img-opus-default', type: 'bundled', path: 'skin/opus_right.png', label: 'opus_right.png' }] },
          { id: 'rule-sonnet', name: 'Claude Sonnet', enabled: true, matchMode: 'substring', keywords: ['Sonnet'], images: [{ id: 'img-sonnet-default', type: 'bundled', path: 'skin/sonnet_right.png', label: 'sonnet_right.png' }] },
        ],
      };
    }

    function loadEffectiveConfig() {
      const cfg = readJsonSafe(CONFIG_PATH) || defaultConfig();
      const hostEnabled = isPluginEnabledInHost();
      return {
        ...defaultConfig(),
        ...cfg,
        enabled: Boolean(hostEnabled && cfg.enabled !== false),
      };
    }

    function resolveImgPath(img, backgroundStyle = 'skin') {
      if (!img || typeof img !== 'object') return null;
      const raw = String(img.path || '').trim();
      if (!raw) return null;
      if (img.type === 'bundled') {
        const full = path.resolve(PLUGIN_ROOT, raw);
        if (!isPathInside(PLUGIN_ROOT, full) || !ALLOWED_EXTS.has(path.extname(full).toLowerCase())) return null;
        const baseName = path.basename(raw);
        if (backgroundStyle === 'background') {
          const bgCandidate = path.resolve(PLUGIN_ROOT, 'background', baseName);
          if (isPathInside(PLUGIN_ROOT, bgCandidate) && fs.existsSync(bgCandidate)) return bgCandidate;
        } else if (backgroundStyle === 'skin') {
          const skinCandidate = path.resolve(PLUGIN_ROOT, 'skin', baseName);
          if (isPathInside(PLUGIN_ROOT, skinCandidate) && fs.existsSync(skinCandidate)) return skinCandidate;
        }
        if (fs.existsSync(full)) return full;
        const skinFallback = path.resolve(PLUGIN_ROOT, 'skin', baseName);
        if (isPathInside(PLUGIN_ROOT, skinFallback) && fs.existsSync(skinFallback)) return skinFallback;
        const bgFallback = path.resolve(PLUGIN_ROOT, 'background', baseName);
        return isPathInside(PLUGIN_ROOT, bgFallback) && fs.existsSync(bgFallback) ? bgFallback : null;
      }
      if (img.type === 'custom') {
        const full = path.resolve(CUSTOM_IMAGES_DIR, raw);
        if (!isPathInside(CUSTOM_IMAGES_DIR, full) || !ALLOWED_EXTS.has(path.extname(full).toLowerCase())) return null;
        return fs.existsSync(full) ? full : null;
      }
      if (img.type === 'file') {
        if (!path.isAbsolute(raw)) return null;
        const full = path.resolve(raw);
        if (!ALLOWED_EXTS.has(path.extname(full).toLowerCase())) return null;
        return fs.existsSync(full) ? full : null;
      }
      return null;
    }

    function buildImageUrl(ruleId, img, backgroundStyle = 'skin') {
      if (!img) return '';
      if (img.type === 'url') {
        const u = String(img.path || '').trim();
        return /^(?:https?:|data:image\/)/i.test(u) ? u : '';
      }
      if (!serverPort) return '';
      const style = backgroundStyle === 'background' ? 'background' : 'skin';
      const fp = resolveImgPath(img, style);
      let mtime = 0;
      if (fp) {
        try { mtime = Math.trunc(fs.statSync(fp).mtimeMs); } catch {}
      }
      return `http://127.0.0.1:${serverPort}/img/${encodeURIComponent(ruleId)}/${encodeURIComponent(img.id || '0')}?token=${SESSION_TOKEN}&style=${encodeURIComponent(style)}&v=${mtime}`;
    }

    function buildPayload() {
      const cfg = loadEffectiveConfig();
      const style = cfg.backgroundStyle === 'background' ? 'background' : 'skin';
      return {
        ...cfg,
        backgroundStyle: style,
        rules: (cfg.rules || []).map((rule) => ({
          ...rule,
          images: (rule.images || []).map((img) => ({
            ...img,
            resolvedUrl: buildImageUrl(rule.id, img, style),
          })),
        })),
      };
    }

    const server = http.createServer((req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405);
        res.end();
        return;
      }
      let parsed;
      try {
        parsed = new URL(req.url || '/', 'http://127.0.0.1');
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      if (parsed.searchParams.get('token') !== SESSION_TOKEN) {
        res.writeHead(403);
        res.end();
        return;
      }
      const m = parsed.pathname.match(/^\/img\/([^/]+)\/([^/]+)$/);
      if (!m) {
        res.writeHead(404);
        res.end();
        return;
      }
      const ruleId = decodeURIComponent(m[1]);
      const imgId = decodeURIComponent(m[2]);
      const cfg = loadEffectiveConfig();
      const rule = (cfg.rules || []).find((r) => r && r.id === ruleId);
      const img = rule && Array.isArray(rule.images)
        ? rule.images.find((item) => item && (item.id || '0') === imgId)
        : null;
      const reqStyle = parsed.searchParams.get('style');
      const style = reqStyle === 'background' || reqStyle === 'skin'
        ? reqStyle
        : (cfg.backgroundStyle === 'background' ? 'background' : 'skin');
      const fp = resolveImgPath(img, style);
      if (!fp) {
        res.writeHead(404);
        res.end();
        return;
      }
      try {
        const stat = fs.statSync(fp);
        const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
        const headers = {
          'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream',
          'Content-Length': stat.size,
          'Cache-Control': 'public, max-age=86400',
          'ETag': etag,
          'Access-Control-Allow-Origin': '*',
          'Cross-Origin-Resource-Policy': 'cross-origin',
        };
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, headers);
          res.end();
          return;
        }
        res.writeHead(200, headers);
        fs.createReadStream(fp).pipe(res);
      } catch {
        res.writeHead(500);
        res.end();
      }
    });

    server.listen(0, '127.0.0.1', () => {
      try {
        const addr = server.address();
        serverPort = typeof addr === 'object' && addr ? addr.port : 0;
        broadcastConfig();
      } catch {}
    });

    function broadcastConfig() {
      if (!BrowserWindow || typeof BrowserWindow.getAllWindows !== 'function') return;
      const payload = buildPayload();
      for (const win of BrowserWindow.getAllWindows()) {
        try {
          if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
            win.webContents.send('agy-which-gemi:config-updated', payload);
          }
        } catch {}
      }
    }

    ipcMain.handle('agy-which-gemi:get-payload', () => buildPayload());
    ipcMain.handle('agy-which-gemi:report-state', (_evt, report) => {
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        const next = {
          cdpConnected: false,
          preloadConnected: true,
          pageCount: BrowserWindow ? BrowserWindow.getAllWindows().length : 1,
          imageServerUrl: serverPort ? `http://127.0.0.1:${serverPort}` : '',
          activeModel: String(report?.activeModel || ''),
          matchedRuleId: String(report?.matchedRuleId || ''),
          matchedRuleName: String(report?.matchedRuleName || ''),
          matchedKeyword: String(report?.matchedKeyword || ''),
          matchedBy: String(report?.matchedBy || 'none'),
          updatedAt: Date.now(),
        };
        fs.writeFileSync(STATE_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
      } catch {}
      return { ok: true };
    });

    // Watch config.json & host config.json for instant live updates
    let lastMtime = 0;
    let lastHostMtime = 0;
    const poll = setInterval(() => {
      let changed = false;
      try {
        const m = fs.existsSync(CONFIG_PATH) ? fs.statSync(CONFIG_PATH).mtimeMs : 0;
        if (m !== lastMtime) { lastMtime = m; changed = true; }
      } catch {}
      try {
        const hm = fs.existsSync(HOST_CONFIG_PATH) ? fs.statSync(HOST_CONFIG_PATH).mtimeMs : 0;
        if (hm !== lastHostMtime) { lastHostMtime = hm; changed = true; }
      } catch {}
      if (changed) broadcastConfig();
    }, 800);
    if (poll.unref) poll.unref();
  } catch (err) {
    try { console.error('[agy-which-gemi main-bridge]', err); } catch {}
  }
})();
// ===== AGY_WHICH_GEMI_END =====
