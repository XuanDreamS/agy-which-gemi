// Configuration persistence and image asset registry for agy-which-gemi.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseKeywords } = require('./matcher');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const CURRENT_SCHEMA_VERSION = 1;

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp', '.svg']);
const MIME_BY_EXT = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
});

function expandedPath(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  return raw.includes('${') ? '' : raw;
}

function resolvePluginDataDir(env = process.env, pluginRoot = PLUGIN_ROOT) {
  const explicit = expandedPath(env.AGY_WHICH_GEMI_PLUGIN_DATA);
  if (explicit) return path.resolve(explicit);

  const sidecarData = expandedPath(env.ANTIGRAVITY_EXECUTABLE_DATA_DIR);
  if (sidecarData) {
    const resolvedSidecar = path.resolve(sidecarData);
    let cur = resolvedSidecar;
    let prevChild = '';
    for (let depth = 0; depth < 8 && cur && path.dirname(cur) !== cur; depth += 1) {
      const base = path.basename(cur);
      if (base.toLowerCase() === 'sidecar_data' && prevChild) {
        return path.join(path.dirname(cur), 'plugin_data', prevChild);
      }
      prevChild = base;
      cur = path.dirname(cur);
    }
    return resolvedSidecar;
  }

  return path.join(pluginRoot, 'data');
}

function resolveHostPluginConfigPath(env = process.env, homeDir = os.homedir()) {
  const override = String(env.AGY_WHICH_GEMI_ANTIGRAVITY_CONFIG || '').trim();
  return override ? path.resolve(override) : path.join(homeDir, '.gemini', 'config', 'config.json');
}

function atomicWriteFileSync(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {}
    fs.writeFileSync(filePath, content, 'utf8');
  }
}

function clampNumber(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function createDefaultRules() {
  return [
    {
      id: 'rule-neon',
      name: 'Gemini 4 Neon',
      enabled: true,
      matchMode: 'substring',
      keywords: ['Neon'],
      images: [
        {
          id: 'img-neon-default',
          type: 'bundled',
          path: 'skin/NeGemi.png',
          label: 'NeGemi.png',
        },
      ],
      opacity: null,
      blur: null,
      brightness: null,
      fit: null,
      position: null,
    },
    {
      id: 'rule-argon',
      name: 'Gemini 4 Argon',
      enabled: true,
      matchMode: 'substring',
      keywords: ['Argon'],
      images: [
        {
          id: 'img-argon-default',
          type: 'bundled',
          path: 'skin/ArGemi.png',
          label: 'ArGemi.png',
        },
      ],
      opacity: null,
      blur: null,
      brightness: null,
      fit: null,
      position: null,
    },
    {
      id: 'rule-carbon',
      name: 'Gemini 4 Carbon',
      enabled: true,
      matchMode: 'substring',
      keywords: ['Carbon'],
      images: [
        {
          id: 'img-carbon-default',
          type: 'bundled',
          path: 'skin/CGemi.png',
          label: 'CGemi.png',
        },
      ],
      opacity: null,
      blur: null,
      brightness: null,
      fit: null,
      position: null,
    },
    {
      id: 'rule-hydrogen',
      name: 'Gemini 4 Hydrogen',
      enabled: true,
      matchMode: 'substring',
      keywords: ['Hydrogen'],
      images: [
        {
          id: 'img-hydrogen-default',
          type: 'bundled',
          path: 'skin/HGemi.png',
          label: 'HGemi.png',
        },
      ],
      opacity: null,
      blur: null,
      brightness: null,
      fit: null,
      position: null,
    },
    {
      id: 'rule-opus',
      name: 'Claude Opus',
      enabled: true,
      matchMode: 'substring',
      keywords: ['Opus'],
      images: [
        {
          id: 'img-opus-default',
          type: 'bundled',
          path: 'skin/opus_right.png',
          label: 'opus_right.png',
        },
      ],
      opacity: null,
      blur: null,
      brightness: null,
      fit: null,
      position: null,
    },
    {
      id: 'rule-sonnet',
      name: 'Claude Sonnet',
      enabled: true,
      matchMode: 'substring',
      keywords: ['Sonnet'],
      images: [
        {
          id: 'img-sonnet-default',
          type: 'bundled',
          path: 'skin/sonnet_right.png',
          label: 'sonnet_right.png',
        },
      ],
      opacity: null,
      blur: null,
      brightness: null,
      fit: null,
      position: null,
    },
  ];
}

function createDefaultConfig() {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    enabled: true,
    backgroundStyle: 'skin', // 'skin' | 'background'
    fallbackMode: 'first', // 'none' | 'first'
    transition: 'fade', // 'fade' | 'zoom' | 'instant'
    transitionMs: 420,
    layerMode: 'overlay', // 'backdrop' | 'overlay'
    opacity: 0.3,
    scrimOpacity: 0.5,
    blur: 0,
    brightness: 0.9,
    fit: 'cover', // 'cover' | 'contain' | 'center'
    position: 'center center',
    previewRuleId: '',
    rules: createDefaultRules(),
  };
}

function normalizeImageEntry(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const type = ['bundled', 'custom', 'file', 'url'].includes(raw.type) ? raw.type : 'bundled';
  const rawPath = String(raw.path || raw.url || '').trim();
  if (!rawPath) return null;
  const id = String(raw.id || `img-${idx}-${crypto.createHash('sha1').update(`${type}:${rawPath}`).digest('hex').slice(0, 8)}`).trim();
  const label = String(raw.label || path.basename(rawPath) || rawPath).trim().slice(0, 120);
  return { id, type, path: rawPath, label };
}

function normalizeRule(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || `rule-${idx + 1}-${Date.now().toString(36)}`).trim();
  const name = String(raw.name || `Rule ${idx + 1}`).trim().slice(0, 80);
  const enabled = raw.enabled !== false;
  const matchMode = raw.matchMode === 'regex' ? 'regex' : 'substring';
  const keywords = parseKeywords(raw.keywords);

  const rawImages = Array.isArray(raw.images)
    ? raw.images
    : raw.image
      ? [raw.image]
      : [];
  const images = rawImages.map((img, i) => normalizeImageEntry(img, i)).filter(Boolean);

  return {
    id,
    name,
    enabled,
    matchMode,
    keywords,
    images,
    opacity: raw.opacity === null || raw.opacity === undefined || raw.opacity === '' ? null : clampNumber(raw.opacity, 0.05, 1, 0.32),
    blur: raw.blur === null || raw.blur === undefined || raw.blur === '' ? null : clampNumber(raw.blur, 0, 30, 0),
    brightness: raw.brightness === null || raw.brightness === undefined || raw.brightness === '' ? null : clampNumber(raw.brightness, 0.2, 2, 1),
    fit: ['cover', 'contain', 'center'].includes(raw.fit) ? raw.fit : null,
    position: typeof raw.position === 'string' && raw.position.trim() ? raw.position.trim().slice(0, 40) : null,
  };
}

function normalizeConfig(raw) {
  const base = createDefaultConfig();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const rules = Array.isArray(raw.rules)
    ? raw.rules.map((r, i) => normalizeRule(r, i)).filter(Boolean)
    : base.rules;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    enabled: raw.enabled !== false,
    backgroundStyle: raw.backgroundStyle === 'background' ? 'background' : 'skin',
    fallbackMode: raw.fallbackMode === 'first' ? 'first' : 'none',
    transition: ['fade', 'zoom', 'instant'].includes(raw.transition) ? raw.transition : base.transition,
    transitionMs: clampNumber(raw.transitionMs, 0, 2000, base.transitionMs),
    layerMode: raw.layerMode === 'overlay' ? 'overlay' : 'backdrop',
    opacity: clampNumber(raw.opacity, 0.05, 1, base.opacity),
    scrimOpacity: clampNumber(raw.scrimOpacity, 0, 0.95, base.scrimOpacity),
    blur: clampNumber(raw.blur, 0, 30, base.blur),
    brightness: clampNumber(raw.brightness, 0.2, 2, base.brightness),
    fit: ['cover', 'contain', 'center'].includes(raw.fit) ? raw.fit : base.fit,
    position: typeof raw.position === 'string' && raw.position.trim() ? raw.position.trim().slice(0, 40) : base.position,
    previewRuleId: typeof raw.previewRuleId === 'string' ? raw.previewRuleId.trim() : '',
    rules,
  };
}

function getConfigPaths({ env = process.env, pluginRoot = PLUGIN_ROOT, dataDir } = {}) {
  const resolvedDataDir = dataDir ? path.resolve(dataDir) : resolvePluginDataDir(env, pluginRoot);
  return {
    pluginRoot: path.resolve(pluginRoot),
    dataDir: resolvedDataDir,
    configPath: path.join(resolvedDataDir, 'config.json'),
    customImagesDir: path.join(resolvedDataDir, 'custom-images'),
    statePath: path.join(resolvedDataDir, 'runtime-state.json'),
  };
}

function loadConfig(opts = {}) {
  const { configPath } = getConfigPaths(opts);
  try {
    if (fs.existsSync(configPath)) {
      const text = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
      return normalizeConfig(JSON.parse(text));
    }
  } catch {
    // Fall back to defaults on corrupted file.
  }
  const defaults = createDefaultConfig();
  saveConfig(defaults, opts);
  return defaults;
}

function saveConfig(nextConfig, opts = {}) {
  const { configPath } = getConfigPaths(opts);
  const normalized = normalizeConfig(nextConfig);
  atomicWriteFileSync(configPath, `${JSON.stringify(normalized, null, 2)}\n`);
  return normalized;
}

function listBundledImages(pluginRoot = PLUGIN_ROOT) {
  const results = [];
  const root = path.resolve(pluginRoot);
  const dirsToScan = [
    root,
    path.join(root, 'skin'),
    path.join(root, 'background'),
    path.join(root, 'wallpapers'),
  ];
  for (const dir of dirsToScan) {
    if (!fs.existsSync(dir)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
      const rel = path.relative(root, path.join(dir, entry.name)).replace(/\\/g, '/');
      const label = rel.startsWith('background/')
        ? `纯背景 · ${entry.name}`
        : rel.startsWith('skin/')
          ? `立绘 · ${entry.name}`
          : entry.name;
      results.push({
        type: 'bundled',
        path: rel,
        label,
      });
    }
  }
  return results;
}

function isPathInside(parentDir, targetPath) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function resolveImageFilePath(imageSpec, opts = {}) {
  if (!imageSpec || typeof imageSpec !== 'object') return null;
  const { pluginRoot, customImagesDir } = getConfigPaths(opts);
  const rawPath = String(imageSpec.path || '').trim();
  if (!rawPath) return null;

  if (imageSpec.type === 'bundled') {
    const full = path.resolve(pluginRoot, rawPath);
    if (!isPathInside(pluginRoot, full)) return null;
    if (!ALLOWED_IMAGE_EXTS.has(path.extname(full).toLowerCase())) return null;

    const style = opts.backgroundStyle === 'background'
      ? 'background'
      : opts.backgroundStyle === 'skin'
        ? 'skin'
        : '';
    const baseName = path.basename(rawPath);
    if (style === 'background') {
      const bgCandidate = path.resolve(pluginRoot, 'background', baseName);
      if (isPathInside(pluginRoot, bgCandidate) && fs.existsSync(bgCandidate)) return bgCandidate;
    } else if (style === 'skin') {
      const skinCandidate = path.resolve(pluginRoot, 'skin', baseName);
      if (isPathInside(pluginRoot, skinCandidate) && fs.existsSync(skinCandidate)) return skinCandidate;
    }

    if (fs.existsSync(full)) return full;
    // Backward-compatible fallback if image was moved into skin/ or background/
    const skinFallback = path.resolve(pluginRoot, 'skin', baseName);
    if (isPathInside(pluginRoot, skinFallback) && fs.existsSync(skinFallback)) return skinFallback;
    const bgFallback = path.resolve(pluginRoot, 'background', baseName);
    if (isPathInside(pluginRoot, bgFallback) && fs.existsSync(bgFallback)) return bgFallback;
    return null;
  }

  if (imageSpec.type === 'custom') {
    const full = path.resolve(customImagesDir, rawPath);
    if (!isPathInside(customImagesDir, full)) return null;
    if (!ALLOWED_IMAGE_EXTS.has(path.extname(full).toLowerCase())) return null;
    return fs.existsSync(full) ? full : null;
  }

  if (imageSpec.type === 'file') {
    if (!path.isAbsolute(rawPath)) return null;
    const full = path.resolve(rawPath);
    if (!ALLOWED_IMAGE_EXTS.has(path.extname(full).toLowerCase())) return null;
    return fs.existsSync(full) ? full : null;
  }

  return null;
}

function saveCustomImage({ filename = 'wallpaper.png', dataBase64 }, opts = {}) {
  const { customImagesDir } = getConfigPaths(opts);
  const rawB64 = String(dataBase64 || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!rawB64) throw new Error('Empty image data');
  const buf = Buffer.from(rawB64, 'base64');
  if (!buf.length) throw new Error('Invalid base64 image data');
  if (buf.length > 25 * 1024 * 1024) throw new Error('Image exceeds 25 MB limit');

  let ext = path.extname(String(filename || '')).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) ext = '.png';

  const baseClean = path
    .basename(String(filename || 'custom'), path.extname(String(filename || '')))
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'wallpaper';

  const id = `custom-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const storedName = `${baseClean}-${id}${ext}`;
  fs.mkdirSync(customImagesDir, { recursive: true });
  fs.writeFileSync(path.join(customImagesDir, storedName), buf);

  return {
    id,
    type: 'custom',
    path: storedName,
    label: String(filename || storedName).slice(0, 120),
  };
}

function getMimeType(filePath) {
  return MIME_BY_EXT[path.extname(String(filePath || '')).toLowerCase()] || 'application/octet-stream';
}

function readRuntimeState(opts = {}) {
  const { statePath } = getConfigPaths(opts);
  try {
    if (fs.existsSync(statePath)) {
      return JSON.parse(fs.readFileSync(statePath, 'utf8'));
    }
  } catch {}
  return {
    updatedAt: 0,
    cdpConnected: false,
    preloadConnected: false,
    pageCount: 0,
    activeModel: '',
    matchedRuleId: '',
    matchedRuleName: '',
    matchedKeyword: '',
    matchedBy: 'none',
    imageServerUrl: '',
  };
}

function writeRuntimeState(state, opts = {}) {
  const { statePath } = getConfigPaths(opts);
  atomicWriteFileSync(statePath, `${JSON.stringify({ ...state, updatedAt: Date.now() }, null, 2)}\n`);
}

module.exports = {
  PLUGIN_ROOT,
  CURRENT_SCHEMA_VERSION,
  ALLOWED_IMAGE_EXTS,
  resolvePluginDataDir,
  resolveHostPluginConfigPath,
  atomicWriteFileSync,
  createDefaultRules,
  createDefaultConfig,
  normalizeConfig,
  getConfigPaths,
  loadConfig,
  saveConfig,
  listBundledImages,
  resolveImageFilePath,
  saveCustomImage,
  getMimeType,
  readRuntimeState,
  writeRuntimeState,
};
