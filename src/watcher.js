// CDP watcher that injects agy-which-gemi into Antigravity windows,
// watches config.json for live updates, and cleanly removes UI when disabled.
const fs = require('fs');
const path = require('path');
const { discoverAntigravityPages, CdpSession } = require('./cdp');
const {
  getConfigPaths,
  loadConfig,
  writeRuntimeState,
} = require('./config');

const MATCHER_SOURCE = fs.readFileSync(path.join(__dirname, 'matcher.js'), 'utf8');
const RUNTIME_SOURCE = fs.readFileSync(path.join(__dirname, 'page-runtime.js'), 'utf8');

function buildClientConfigPayload(cfg, imageServer) {
  const backgroundStyle = cfg && cfg.backgroundStyle === 'background' ? 'background' : 'skin';
  return {
    ...cfg,
    backgroundStyle,
    rules: (cfg.rules || []).map((rule) => ({
      ...rule,
      images: (rule.images || []).map((img) => ({
        ...img,
        resolvedUrl: imageServer.buildImageUrl(rule.id, img, { backgroundStyle }),
      })),
    })),
  };
}

function createWatcher({ imageServer, configOpts = {}, onLog = () => {} } = {}) {
  const { configPath } = getConfigPaths(configOpts);
  const sessions = new Map(); // targetId -> { session, page }
  let currentConfig = loadConfig(configOpts);
  let lastConfigMtime = 0;
  let running = false;
  let scanTimer = null;
  let configTimer = null;
  let fsWatcher = null;
  let latestReport = {
    activeModel: '',
    matchedRuleId: '',
    matchedRuleName: '',
    matchedKeyword: '',
    matchedBy: 'none',
  };

  function persistState() {
    try {
      writeRuntimeState(
        {
          cdpConnected: sessions.size > 0,
          pageCount: sessions.size,
          imageServerUrl: imageServer.getBaseUrl(),
          ...latestReport,
        },
        configOpts
      );
    } catch {}
  }

  async function pushConfigToSession(session, cfg, { autoReinject = true } = {}) {
    const payload = buildClientConfigPayload(cfg, imageServer);
    const expr = `(function(){ if (!window.__agyWhichGemi || typeof window.__agyWhichGemi.update !== 'function') return false; window.__agyWhichGemi.update(${JSON.stringify(payload)}); return true; })()`;
    const ok = await session.evaluate(expr);
    if (!ok && autoReinject && !session.closed) {
      await injectRuntimeAndConfig(session, cfg);
    }
  }

  async function injectRuntimeAndConfig(session, cfg) {
    await session.send('Runtime.addBinding', { name: '__agyWhichGemiReport' }).catch(() => {});
    await session.evaluate(`${MATCHER_SOURCE}\n;${RUNTIME_SOURCE}`);
    await pushConfigToSession(session, cfg, { autoReinject: false });
  }

  async function injectSession(session, cfg) {
    await session.send('Runtime.enable').catch(() => {});
    await session.send('Page.enable').catch(() => {});

    session.on('Runtime.bindingCalled', (evt) => {
      if (evt.name !== '__agyWhichGemiReport') return;
      try {
        const parsed = JSON.parse(String(evt.payload || '{}'));
        latestReport = {
          activeModel: String(parsed.activeModel || ''),
          matchedRuleId: String(parsed.matchedRuleId || ''),
          matchedRuleName: String(parsed.matchedRuleName || ''),
          matchedKeyword: String(parsed.matchedKeyword || ''),
          matchedBy: String(parsed.matchedBy || 'none'),
        };
        persistState();
      } catch {}
    });

    // Re-inject automatically whenever the page reloads (e.g. triggered by agy-zh-pack's maybeReload or Ctrl+R).
    let reinjectTimer = null;
    const scheduleReinject = () => {
      if (!running || session.closed) return;
      clearTimeout(reinjectTimer);
      reinjectTimer = setTimeout(() => {
        if (!running || session.closed) return;
        void injectRuntimeAndConfig(session, currentConfig).catch(() => {});
      }, 140);
    };
    session.on('Page.domContentEventFired', scheduleReinject);
    session.on('Page.loadEventFired', scheduleReinject);

    await injectRuntimeAndConfig(session, cfg);
  }

  async function attachPage(page) {
    if (!page || !page.id || !page.webSocketDebuggerUrl) return;
    if (sessions.has(page.id)) return;
    try {
      const session = await CdpSession.connect(page.webSocketDebuggerUrl);
      sessions.set(page.id, { session, page });
      session.onClose = () => {
        sessions.delete(page.id);
        persistState();
      };
      await injectSession(session, currentConfig);
      onLog(`Attached to page ${page.title || page.url}`);
      persistState();
    } catch (err) {
      sessions.delete(page.id);
      onLog(`Attach failed (${page.id}): ${err.message}`);
    }
  }

  async function scanPages() {
    if (!running) return;
    try {
      const { pages } = await discoverAntigravityPages();
      const aliveIds = new Set(pages.map((p) => p.id));

      for (const [id, entry] of sessions.entries()) {
        if (!aliveIds.has(id) || entry.session.closed) {
          entry.session.close();
          sessions.delete(id);
        }
      }

      for (const page of pages) {
        if (!sessions.has(page.id)) {
          await attachPage(page);
        } else {
          // Verify runtime is still alive on existing session (guards against missed reload events).
          const entry = sessions.get(page.id);
          if (entry && !entry.session.closed) {
            const alive = await entry.session
              .evaluate('Boolean(window.__agyWhichGemi && document.getElementById("agy-which-gemi-bg"))')
              .catch(() => true);
            if (alive === false) {
              await injectRuntimeAndConfig(entry.session, currentConfig).catch(() => {});
            }
          }
        }
      }
      persistState();
    } catch (err) {
      onLog(`Scan error: ${err.message}`);
    }
  }

  async function reloadConfigAndBroadcast(force = false) {
    let mtime = 0;
    try {
      mtime = fs.statSync(configPath).mtimeMs;
    } catch {}
    if (!force && mtime && mtime === lastConfigMtime) return;
    lastConfigMtime = mtime;

    currentConfig = loadConfig(configOpts);
    const jobs = [];
    for (const [id, entry] of sessions.entries()) {
      if (entry.session.closed) {
        sessions.delete(id);
        continue;
      }
      jobs.push(
        pushConfigToSession(entry.session, currentConfig).catch(() => {
          entry.session.close();
          sessions.delete(id);
        })
      );
    }
    await Promise.all(jobs);
    persistState();
  }

  async function removeFromAllPages() {
    const destroyExpr = `window.__agyWhichGemi && window.__agyWhichGemi.destroy && window.__agyWhichGemi.destroy()`;
    const activeSessions = Array.from(sessions.values());
    await Promise.all(
      activeSessions.map(({ session }) =>
        session.evaluate(destroyExpr).catch(() => {})
      )
    );

    // Also attempt a one-shot sweep on any currently reachable pages.
    try {
      const { pages } = await discoverAntigravityPages();
      await Promise.all(
        pages.map(async (page) => {
          if (sessions.has(page.id)) return;
          let tmp = null;
          try {
            tmp = await CdpSession.connect(page.webSocketDebuggerUrl, 2000);
            await tmp.evaluate(destroyExpr);
          } catch {} finally {
            tmp?.close();
          }
        })
      );
    } catch {}
  }

  async function start() {
    if (running) return;
    running = true;
    currentConfig = loadConfig(configOpts);
    try {
      lastConfigMtime = fs.statSync(configPath).mtimeMs;
    } catch {}

    await scanPages();
    scanTimer = setInterval(() => {
      void scanPages();
    }, 3500);
    scanTimer.unref?.();

    configTimer = setInterval(() => {
      void reloadConfigAndBroadcast(false);
    }, 900);
    configTimer.unref?.();

    try {
      const dir = path.dirname(configPath);
      fs.mkdirSync(dir, { recursive: true });
      const baseName = path.basename(configPath);
      fsWatcher = fs.watch(dir, (_, filename) => {
        if (!filename || filename === baseName) {
          void reloadConfigAndBroadcast(true);
        }
      });
    } catch {}
  }

  async function stop({ removeUi = false } = {}) {
    running = false;
    clearInterval(scanTimer);
    clearInterval(configTimer);
    scanTimer = null;
    configTimer = null;
    if (fsWatcher) {
      try {
        fsWatcher.close();
      } catch {}
      fsWatcher = null;
    }
    if (removeUi) {
      await removeFromAllPages();
    }
    for (const entry of sessions.values()) {
      entry.session.close();
    }
    sessions.clear();
    persistState();
  }

  return {
    start,
    stop,
    scanPages,
    reloadConfigAndBroadcast,
    removeFromAllPages,
    getConfig: () => currentConfig,
  };
}

module.exports = {
  createWatcher,
  buildClientConfigPayload,
};
