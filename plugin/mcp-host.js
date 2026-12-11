// Zero-tool MCP Stdio lifecycle host for agy-which-gemi.
// - Exposes 0 tools (`tools/list -> []`) so it consumes 0 context tokens.
// - Starts the loopback image server and CDP watcher within the Antigravity plugin lifecycle.
// - Cleans up injected UI when the plugin is disabled, and exits cleanly when Antigravity exits.
const fs = require('fs');
const path = require('path');
const { loadConfig, resolveHostPluginConfigPath } = require('../src/config');
const { createImageServer } = require('../src/image-server');
const { createWatcher } = require('../src/watcher');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const PLUGIN_NAME = 'agy-which-gemi';
const SUPPORTED_MCP_VERSIONS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

function readPluginVersion() {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'plugin.json'), 'utf8'));
    if (typeof manifest?.version === 'string' && manifest.version.trim()) return manifest.version.trim();
  } catch {}
  return '1.0.0';
}

function isPluginDisabledInHostConfig() {
  try {
    const cfgPath = resolveHostPluginConfigPath();
    if (!fs.existsSync(cfgPath)) return false;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
    return parsed?.plugins?.[PLUGIN_NAME]?.enabled === false;
  } catch {
    return false;
  }
}

function normalizeLsHealthzUrl(addr) {
  const raw = String(addr || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return `${raw.replace(/\/+$/, '')}/healthz`;
  return `http://${raw}/healthz`;
}

function handleJsonRpc(msg, version) {
  if (!msg || typeof msg !== 'object') return null;
  if (!Object.prototype.hasOwnProperty.call(msg, 'id') || msg.id === undefined) return null;

  const { id } = msg;
  const method = String(msg.method || '');

  if (method === 'initialize') {
    const requested = String(msg.params?.protocolVersion || '').trim();
    const protocolVersion = SUPPORTED_MCP_VERSIONS.has(requested) ? requested : '2025-03-26';
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'agy-which-gemi-host', version },
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: [] } };
  if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: [] } };
  if (method === 'resources/templates/list') return { jsonrpc: '2.0', id, result: { resourceTemplates: [] } };
  if (method === 'prompts/list') return { jsonrpc: '2.0', id, result: { prompts: [] } };

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

function writeJsonRpc(obj) {
  if (!obj) return;
  try {
    process.stdout.write(`${JSON.stringify(obj)}\n`);
  } catch {}
}

async function main() {
  const version = readPluginVersion();
  const configOpts = { pluginRoot: PLUGIN_ROOT };

  let watcherRef = null;
  const imageServer = createImageServer({
    getConfig: () => (watcherRef ? watcherRef.getConfig() : loadConfig(configOpts)),
    configOpts,
  });

  await imageServer.start();
  watcherRef = createWatcher({ imageServer, configOpts });
  await watcherRef.start();

  let shuttingDown = false;
  let lsTimer = null;
  let lsFailures = 0;

  async function shutdown(reason) {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(lsTimer);
    const forceTimer = setTimeout(() => process.exit(0), 2000);
    forceTimer.unref?.();

    try {
      const shouldRemoveUi = reason !== 'ls-dead' && isPluginDisabledInHostConfig();
      await watcherRef.stop({ removeUi: shouldRemoveUi });
      await imageServer.stop();
    } catch {} finally {
      clearTimeout(forceTimer);
      process.exit(0);
    }
  }

  // Stdio JSON-RPC framing (newline-delimited JSON per MCP stdio spec)
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let nlIdx;
    while ((nlIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        const reply = handleJsonRpc(msg, version);
        if (reply) writeJsonRpc(reply);
      } catch {}
    }
  });

  process.stdin.on('end', () => void shutdown('stdin-end'));
  process.stdin.on('close', () => void shutdown('stdin-close'));
  process.stdout.on('error', () => void shutdown('stdout-error'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  const healthzUrl = normalizeLsHealthzUrl(process.env.ANTIGRAVITY_LS_ADDRESS);
  if (healthzUrl) {
    lsTimer = setInterval(async () => {
      try {
        const res = await fetch(healthzUrl, { signal: AbortSignal.timeout(1000) });
        if (res.ok) {
          lsFailures = 0;
          return;
        }
      } catch {}
      lsFailures += 1;
      if (lsFailures >= 3) {
        void shutdown('ls-dead');
      }
    }, 4000);
    lsTimer.unref?.();
  }
}

main().catch(() => process.exit(1));
