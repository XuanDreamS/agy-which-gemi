// Minimal zero-dependency Chrome DevTools Protocol (CDP) client for Antigravity Desktop / IDE.
// Requires Node >= 20 (uses built-in fetch and WebSocket).
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function getDevToolsPortFileCandidates() {
  const home = os.homedir();
  const candidates = [];
  if (process.env.AGY_BROWSER_ACTIVE_PORT_FILE) {
    candidates.push(path.resolve(process.env.AGY_BROWSER_ACTIVE_PORT_FILE));
  }
  if (IS_WIN) {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    candidates.push(
      path.join(appData, 'Antigravity', 'DevToolsActivePort'),
      path.join(localAppData, 'Antigravity', 'DevToolsActivePort'),
      path.join(appData, 'Antigravity IDE', 'DevToolsActivePort'),
      path.join(localAppData, 'Antigravity IDE', 'DevToolsActivePort')
    );
  } else if (IS_MAC) {
    const appSupport = path.join(home, 'Library', 'Application Support');
    candidates.push(
      path.join(appSupport, 'Antigravity', 'DevToolsActivePort'),
      path.join(appSupport, 'Antigravity IDE', 'DevToolsActivePort')
    );
  } else {
    const xdg = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
    candidates.push(
      path.join(xdg, 'Antigravity', 'DevToolsActivePort'),
      path.join(xdg, 'Antigravity IDE', 'DevToolsActivePort')
    );
  }
  return candidates;
}

function readPortFromFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return 0;
    const firstLine = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)[0].trim();
    const port = Number.parseInt(firstLine, 10);
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : 0;
  } catch {
    return 0;
  }
}

function isLoopbackHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isAntigravityPageTarget(t) {
  if (!t || typeof t !== 'object' || !t.webSocketDebuggerUrl) return false;
  const type = String(t.type || '').trim().toLowerCase();
  const url = String(t.url || '').trim();
  const title = String(t.title || '').trim();
  if (!url) return false;
  if (/^(?:devtools|chrome|chrome-extension|data|about|blob|view-source|vscode-webview|plugin|agy-favicon|agy-browser):/i.test(url)) {
    return false;
  }
  if (/sharedProcess\.html/i.test(url)) return false;
  if (/(?:^|[/?#&=._-])wcvbrowser(?:[/?#&=._-]|$)/i.test(url) || /\bwcvbrowser\b/i.test(title)) {
    return false;
  }
  let pathname = url;
  try {
    pathname = new URL(url).pathname || '';
  } catch {}
  if (/\/sidecars?\//i.test(pathname)) return false;

  if (type === 'iframe' || type === 'webview') {
    if (!isLoopbackHttpUrl(url)) return false;
    return (
      /[?&]extension(?:View|Variant)=/i.test(url) ||
      /\/c\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:[/?#]|$)/i.test(url)
    );
  }
  if (type !== 'page') return false;
  if (/^https?:/i.test(url)) return isLoopbackHttpUrl(url);
  return /^(?:file|vscode-file):\/\//i.test(url);
}

async function listPagesOnPort(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(1800),
  });
  if (!res.ok) return [];
  const targets = await res.json();
  if (!Array.isArray(targets)) return [];
  return targets.filter(isAntigravityPageTarget);
}

async function discoverAntigravityPages() {
  const seenPorts = new Set();
  const portsToTry = [];

  if (process.env.AGY_WHICH_GEMI_CDP_PORT) {
    const envPort = Number.parseInt(process.env.AGY_WHICH_GEMI_CDP_PORT, 10);
    if (envPort > 0 && envPort < 65536) portsToTry.push(envPort);
  }

  for (const file of getDevToolsPortFileCandidates()) {
    const p = readPortFromFile(file);
    if (p && !seenPorts.has(p)) {
      seenPorts.add(p);
      portsToTry.push(p);
    }
  }

  for (const fallback of [9222, 9223, 9229]) {
    if (!seenPorts.has(fallback)) {
      seenPorts.add(fallback);
      portsToTry.push(fallback);
    }
  }

  for (const port of portsToTry) {
    try {
      const pages = await listPagesOnPort(port);
      if (pages.length > 0) {
        return { port, pages };
      }
    } catch {
      // Port not reachable; try next candidate.
    }
  }

  return { port: 0, pages: [] };
}

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    this.onClose = null;

    ws.addEventListener('message', (evt) => {
      let msg;
      try {
        msg = JSON.parse(String(evt.data));
      } catch {
        return;
      }
      if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const fn of set) {
            try {
              fn(msg.params || {});
            } catch {}
          }
        }
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(timer);
        if (msg.error) {
          reject(new Error(msg.error.message || 'CDP error'));
        } else {
          resolve(msg.result || {});
        }
      }
    });

    const handleClose = () => {
      if (this.closed) return;
      this.closed = true;
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error('CDP socket closed'));
      }
      this.pending.clear();
      if (typeof this.onClose === 'function') {
        try {
          this.onClose();
        } catch {}
      }
    };

    ws.addEventListener('close', handleClose);
    ws.addEventListener('error', handleClose);
  }

  static connect(wsUrl, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        reject(new Error('CDP connect timeout'));
      }, timeoutMs);

      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new CdpSession(ws));
        },
        { once: true }
      );
      ws.addEventListener(
        'error',
        (err) => {
          clearTimeout(timer);
          reject(new Error(err?.message || 'CDP connect error'));
        },
        { once: true }
      );
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  send(method, params = {}, timeoutMs = 5000) {
    if (this.closed) return Promise.reject(new Error('CDP session closed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async evaluate(expression, { awaitPromise = false } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime.evaluate exception');
    }
    return res.result?.value;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws.close();
    } catch {}
  }
}

module.exports = {
  getDevToolsPortFileCandidates,
  isAntigravityPageTarget,
  discoverAntigravityPages,
  CdpSession,
};
