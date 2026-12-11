// Loopback-only local HTTP server for serving registered wallpaper images to Antigravity pages.
// Avoids pushing multi-megabyte Base64 images over CDP WebSocket frames.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const { URL } = require('url');
const {
  getMimeType,
  listBundledImages,
  resolveImageFilePath,
} = require('./config');

function createImageServer({ getConfig, configOpts = {} } = {}) {
  const token = crypto.randomBytes(16).toString('hex');
  let server = null;
  let port = 0;

  function findRegisteredImage(ruleId, imageId, styleOverride = '') {
    const cfg = typeof getConfig === 'function' ? getConfig() : null;
    if (!cfg || !Array.isArray(cfg.rules)) return null;
    const rule = cfg.rules.find((r) => r && r.id === ruleId);
    if (!rule || !Array.isArray(rule.images)) return null;
    const img = rule.images.find((item) => item && item.id === imageId);
    if (!img || img.type === 'url') return null;
    const backgroundStyle = styleOverride === 'background' || styleOverride === 'skin'
      ? styleOverride
      : (cfg.backgroundStyle === 'background' ? 'background' : 'skin');
    return resolveImageFilePath(img, { ...configOpts, backgroundStyle });
  }

  function findBundledImage(relPath) {
    const bundled = listBundledImages(configOpts.pluginRoot);
    const hit = bundled.find((b) => b.path === relPath);
    if (!hit) return null;
    return resolveImageFilePath(hit, configOpts);
  }

  function streamFile(req, res, filePath) {
    if (!filePath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    let stat;
    try {
      stat = fs.statSync(filePath);
      if (!stat.isFile()) throw new Error('Not a file');
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': getMimeType(filePath),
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
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
  }

  function handleRequest(req, res) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
      });
      res.end();
      return;
    }
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }

    let parsed;
    try {
      parsed = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }

    if (parsed.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (parsed.searchParams.get('token') !== token) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    // Route: /img/:ruleId/:imageId
    const imgMatch = parsed.pathname.match(/^\/img\/([^/]+)\/([^/]+)$/);
    if (imgMatch) {
      const ruleId = decodeURIComponent(imgMatch[1]);
      const imageId = decodeURIComponent(imgMatch[2]);
      const style = parsed.searchParams.get('style') || '';
      const filePath = findRegisteredImage(ruleId, imageId, style);
      streamFile(req, res, filePath);
      return;
    }

    // Route: /bundled/:relPath
    if (parsed.pathname.startsWith('/bundled/')) {
      const relPath = decodeURIComponent(parsed.pathname.slice('/bundled/'.length));
      const filePath = findBundledImage(relPath);
      streamFile(req, res, filePath);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }

  async function start() {
    if (server) return getBaseUrl();
    server = http.createServer(handleRequest);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
    return getBaseUrl();
  }

  async function stop() {
    if (!server) return;
    const srv = server;
    server = null;
    port = 0;
    await new Promise((resolve) => {
      srv.close(() => resolve());
      if (typeof srv.closeAllConnections === 'function') {
        srv.closeAllConnections();
      }
    });
  }

  function getBaseUrl() {
    return port ? `http://127.0.0.1:${port}` : '';
  }

  function buildImageUrl(ruleId, imageSpec, opts = {}) {
    if (!imageSpec) return '';
    if (imageSpec.type === 'url') {
      const u = String(imageSpec.path || '').trim();
      return /^(?:https?:|data:image\/)/i.test(u) ? u : '';
    }
    if (!port) return '';
    const cfg = typeof getConfig === 'function' ? getConfig() : null;
    const style = opts.backgroundStyle === 'background' || opts.backgroundStyle === 'skin'
      ? opts.backgroundStyle
      : (cfg && cfg.backgroundStyle === 'background' ? 'background' : 'skin');
    const filePath = resolveImageFilePath(imageSpec, { ...configOpts, backgroundStyle: style });
    let mtime = 0;
    if (filePath) {
      try {
        mtime = Math.trunc(fs.statSync(filePath).mtimeMs);
      } catch {}
    }
    return `${getBaseUrl()}/img/${encodeURIComponent(ruleId)}/${encodeURIComponent(imageSpec.id)}?token=${token}&style=${encodeURIComponent(style)}&v=${mtime}`;
  }

  return {
    start,
    stop,
    getBaseUrl,
    getToken: () => token,
    buildImageUrl,
  };
}

module.exports = {
  createImageServer,
};
