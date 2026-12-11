// Aux Pane Sidecar UI server for agy-which-gemi.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const configMod = require('../../src/config.js');
const { matchModelRule } = require('../../src/matcher.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(__dirname, '..', '..');
const HTML_PATH = join(__dirname, 'index.html');
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Referrer-Policy': 'no-referrer',
};

async function startSidecar() {
  if (!process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN?.trim()) {
    throw new Error('Missing Antigravity sidecar UI token');
  }
  const { Response, SidecarApp } = await import('sidecar_sdk');
  const configOpts = { pluginRoot: PLUGIN_ROOT };
  const app = new SidecarApp();

  app.page('/', () => new Response(readFileSync(HTML_PATH, 'utf8'), {
    status: 200,
    contentType: 'text/html; charset=utf-8',
    headers: NO_STORE_HEADERS,
  }));

  const api = (route, handler) => app.api(route, handler, 'POST');

  api('/api/state', async () => {
    const config = configMod.loadConfig(configOpts);
    const runtime = configMod.readRuntimeState(configOpts);
    const bundledImages = configMod.listBundledImages(PLUGIN_ROOT);
    return {
      ok: true,
      config,
      runtime,
      bundledImages,
    };
  });

  api('/api/thumbnail', async (data) => {
    const imageSpec = data?.image;
    if (!imageSpec) return { ok: false, error: 'Missing image spec' };
    if (imageSpec.type === 'url') {
      return { ok: true, src: String(imageSpec.path || '') };
    }
    const cfg = configMod.loadConfig(configOpts);
    const backgroundStyle = data?.backgroundStyle === 'background' || data?.backgroundStyle === 'skin'
      ? data.backgroundStyle
      : cfg.backgroundStyle;
    const filePath = configMod.resolveImageFilePath(imageSpec, { ...configOpts, backgroundStyle });
    if (!filePath) return { ok: false, error: 'Image file not found' };
    try {
      const buf = readFileSync(filePath);
      const mime = configMod.getMimeType(filePath);
      return { ok: true, src: `data:${mime};base64,${buf.toString('base64')}` };
    } catch (err) {
      return { ok: false, error: err?.message || 'Read failed' };
    }
  });

  api('/api/save-config', async (data) => {
    const saved = configMod.saveConfig(data?.config || data, configOpts);
    return { ok: true, config: saved };
  });

  api('/api/reset-config', async () => {
    const defaults = configMod.createDefaultConfig();
    const saved = configMod.saveConfig(defaults, configOpts);
    return { ok: true, config: saved };
  });

  api('/api/upload-image', async (data) => {
    try {
      const savedImg = configMod.saveCustomImage(
        {
          filename: data?.filename || 'wallpaper.png',
          dataBase64: data?.dataBase64 || '',
        },
        configOpts
      );
      return { ok: true, image: savedImg };
    } catch (err) {
      return { ok: false, error: err?.message || 'Upload failed' };
    }
  });

  api('/api/test-match', async (data) => {
    const cfg = configMod.loadConfig(configOpts);
    const modelText = String(data?.modelText || '');
    const result = matchModelRule(modelText, cfg.rules, {
      fallbackMode: cfg.fallbackMode,
    });
    return {
      ok: true,
      matchedRuleId: result.rule?.id || '',
      matchedRuleName: result.rule?.name || '',
      matchedKeyword: result.matchedKeyword || '',
      matchedBy: result.matchedBy || 'none',
    };
  });

  // Clean shutdown when Antigravity LS exits
  const lsAddr = String(process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  let lsFailures = 0;
  let watchdog = null;
  if (lsAddr) {
    const healthUrl = /^https?:\/\//i.test(lsAddr) ? `${lsAddr.replace(/\/+$/, '')}/healthz` : `http://${lsAddr}/healthz`;
    watchdog = setInterval(async () => {
      try {
        const res = await fetch(healthUrl, { signal: AbortSignal.timeout(1000) });
        if (res.ok) {
          lsFailures = 0;
          return;
        }
      } catch {}
      lsFailures += 1;
      if (lsFailures >= 3) {
        clearInterval(watchdog);
        await app.close().catch(() => {});
        process.exit(0);
      }
    }, 4000);
    watchdog.unref?.();
  }

  await app.run();
}

startSidecar().catch((err) => {
  console.error('[agy-which-gemi sidecar] failed:', err?.message || err);
  process.exit(1);
});
