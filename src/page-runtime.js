// Injected browser runtime for agy-which-gemi.
// Runs inside Antigravity Desktop / IDE pages, detects active model changes,
// matches keyword rules via globalThis.__agyWhichGemiMatcher, and renders smooth wallpapers.
(function initAgyWhichGemi() {
  if (globalThis.__AGY_WHICH_GEMI_PRELOAD__) {
    return;
  }
  const ROOT_ID = 'agy-which-gemi-bg';
  const STYLE_ID = 'agy-which-gemi-style';
  const ATTR_ACTIVE = 'data-agy-which-gemi';
  const ATTR_MODE = 'data-agy-which-gemi-mode';

  if (window.__agyWhichGemi && typeof window.__agyWhichGemi.destroy === 'function') {
    try {
      window.__agyWhichGemi.destroy();
    } catch {}
  }

  let config = null;
  let activeSlot = 0; // 0 or 1 for dual-layer crossfade
  let currentUrl = '';
  let lastModelKey = '';
  let lastReportJson = '';
  let observer = null;
  let pollTimer = null;
  let debounceTimer = null;
  let clickTimers = [];
  let destroyed = false;

  function ensureStyleEl() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    return el;
  }

  function ensureBgContainer() {
    let root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement('div');
      root.id = ROOT_ID;
      root.setAttribute('aria-hidden', 'true');
      root.setAttribute('translate', 'no');
      root.setAttribute('data-ag-zh-skip', '1');
      root.setAttribute('data-agy-no-i18n', '1');
      root.innerHTML =
        '<div class="awg-base"></div>' +
        '<div class="awg-layer awg-layer-0"></div>' +
        '<div class="awg-layer awg-layer-1"></div>' +
        '<div class="awg-scrim"></div>';
      const host = document.body || document.documentElement;
      if (host.firstChild) {
        host.insertBefore(root, host.firstChild);
      } else {
        host.appendChild(root);
      }
    }
    return root;
  }

  function buildStylesheet(cfg, effectiveRule) {
    const mode = cfg.layerMode === 'overlay' ? 'overlay' : 'backdrop';
    const transitionMs = cfg.transition === 'instant' ? 0 : Math.max(0, Number(cfg.transitionMs) || 420);
    const opacity = effectiveRule && effectiveRule.opacity !== null && effectiveRule.opacity !== undefined
      ? effectiveRule.opacity
      : cfg.opacity;
    const blur = effectiveRule && effectiveRule.blur !== null && effectiveRule.blur !== undefined
      ? effectiveRule.blur
      : cfg.blur;
    const brightness = effectiveRule && effectiveRule.brightness !== null && effectiveRule.brightness !== undefined
      ? effectiveRule.brightness
      : cfg.brightness;
    const fit = (effectiveRule && effectiveRule.fit) || cfg.fit || 'cover';
    const position = (effectiveRule && effectiveRule.position) || cfg.position || 'center center';
    const scrimOpacity = mode === 'overlay' ? 0 : Math.min(0.95, Math.max(0, Number(cfg.scrimOpacity) || 0));
    const surfaceAlphaPct = Math.round((1 - Math.min(0.85, Math.max(0.15, opacity))) * 100);
    const bgSize = fit === 'center' ? 'auto' : fit;
    const filterParts = [];
    if (blur > 0) filterParts.push(`blur(${blur}px)`);
    if (brightness !== 1) filterParts.push(`brightness(${brightness})`);
    const filterCss = filterParts.length ? filterParts.join(' ') : 'none';
    const blurScale = blur > 0 ? (1 + blur * 0.008).toFixed(3) : '1';

    const zoomEnter = cfg.transition === 'zoom' ? `scale(${(Number(blurScale) * 1.05).toFixed(3)})` : `scale(${blurScale})`;
    const activeTransform = `scale(${blurScale})`;

    return `
#${ROOT_ID} {
  position: fixed !important;
  inset: 0 !important;
  pointer-events: none !important;
  overflow: hidden !important;
  z-index: ${mode === 'overlay' ? 9999 : 0} !important;
  opacity: ${cfg.enabled && currentUrl ? 1 : 0};
  transition: opacity ${transitionMs}ms ease;
}
#${ROOT_ID} .awg-base {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: var(--shell-canvas, var(--background, #fafafa));
  display: ${mode === 'overlay' ? 'none' : 'block'};
}
#${ROOT_ID} .awg-layer {
  position: absolute;
  inset: 0;
  background-repeat: no-repeat;
  background-size: ${bgSize};
  background-position: ${position};
  opacity: 0;
  transform: ${zoomEnter};
  filter: ${filterCss};
  will-change: opacity, transform;
  transition: opacity ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1);
}
#${ROOT_ID} .awg-layer.is-visible {
  opacity: ${opacity};
  transform: ${activeTransform};
}
#${ROOT_ID} .awg-scrim {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: var(--shell-canvas, var(--background, #fafafa));
  opacity: ${scrimOpacity};
  transition: opacity ${transitionMs}ms ease;
}
html[${ATTR_ACTIVE}="on"][${ATTR_MODE}="backdrop"],
html[${ATTR_ACTIVE}="on"][${ATTR_MODE}="backdrop"] > body {
  background-color: transparent !important;
  background-image: none !important;
}
html[${ATTR_ACTIVE}="on"][${ATTR_MODE}="backdrop"] #root,
html[${ATTR_ACTIVE}="on"][${ATTR_MODE}="backdrop"] #app,
html[${ATTR_ACTIVE}="on"][${ATTR_MODE}="backdrop"] .agy-inset-shell,
html[${ATTR_ACTIVE}="on"][${ATTR_MODE}="backdrop"] .agy-sheet {
  position: relative;
  z-index: 1;
  background-color: transparent !important;
  background-image: none !important;
}
html[${ATTR_ACTIVE}="on"][${ATTR_MODE}="backdrop"] .agy-sheet main {
  background-color: transparent !important;
}
`;
  }

  function extractModelFromFiber(btn) {
    if (!btn) return '';
    try {
      const fk = Object.keys(btn).find((k) => k.startsWith('__reactFiber$'));
      if (!fk) return '';
      for (let cur = btn[fk], depth = 0; cur && depth < 40; cur = cur.return, depth += 1) {
        const mp = cur.memoizedProps;
        const candidate =
          (mp && mp.selectedModel) ||
          (mp && mp.value && mp.value.selectedModel) ||
          null;
        if (candidate) {
          if (typeof candidate === 'string') return candidate.trim();
          if (typeof candidate === 'object') {
            const parts = [
              candidate.label,
              candidate.displayName,
              candidate.name,
              candidate.title,
              candidate.modelId,
              candidate.model,
              candidate.id,
            ]
              .map((v) => (typeof v === 'string' ? v.trim() : ''))
              .filter(Boolean);
            if (parts.length) return Array.from(new Set(parts)).join(' ');
          }
        }
      }
    } catch {}
    return '';
  }

  function detectActiveModel() {
    const triggers = Array.from(document.querySelectorAll('[data-testid="model-selector-trigger"]'));
    let chosenBtn = null;
    for (const btn of triggers) {
      const rect = btn.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        chosenBtn = btn;
        break;
      }
    }
    if (!chosenBtn && triggers.length > 0) chosenBtn = triggers[0];

    // Fallback search if data-testid changes in future Antigravity builds
    if (!chosenBtn) {
      const buttons = Array.from(document.querySelectorAll('button[aria-haspopup], button[aria-label]'));
      chosenBtn = buttons.find((b) => {
        const aria = String(b.getAttribute('aria-label') || '').toLowerCase();
        const txt = String(b.textContent || '').trim();
        return /model|模型/.test(aria) || /\b(gemini|claude|gpt|deepseek|o1|o3|o4|qwen|kimi|llama|sonnet|opus|haiku|neon|argon|carbon|hydrogen)\b/i.test(txt);
      }) || null;
    }

    if (!chosenBtn) return { displayText: '', matchText: '' };

    const fiberText = extractModelFromFiber(chosenBtn);
    const domText = String(chosenBtn.innerText || chosenBtn.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    const ariaText = String(chosenBtn.getAttribute('aria-label') || '').trim();

    const parts = [domText, fiberText, ariaText].filter(Boolean);
    const matchText = Array.from(new Set(parts)).join(' ').trim();
    const displayText = domText || fiberText || ariaText || '';
    return { displayText, matchText };
  }

  function applyImageUrl(nextUrl, cfg, matchedRule) {
    const root = ensureBgContainer();
    const styleEl = ensureStyleEl();
    const html = document.documentElement;

    const showBg = Boolean(cfg.enabled && nextUrl);
    html.setAttribute(ATTR_ACTIVE, showBg ? 'on' : 'off');
    html.setAttribute(ATTR_MODE, cfg.layerMode === 'overlay' ? 'overlay' : 'backdrop');

    const layers = [
      root.querySelector('.awg-layer-0'),
      root.querySelector('.awg-layer-1'),
    ];

    if (!showBg) {
      currentUrl = '';
      styleEl.textContent = buildStylesheet(cfg, matchedRule);
      layers.forEach((l) => l && l.classList.remove('is-visible'));
      return;
    }

    if (nextUrl === currentUrl) {
      styleEl.textContent = buildStylesheet(cfg, matchedRule);
      const curLayer = layers[activeSlot];
      if (curLayer && !curLayer.classList.contains('is-visible')) {
        curLayer.classList.add('is-visible');
      }
      return;
    }

    const commitSwap = () => {
      if (destroyed) return;
      currentUrl = nextUrl;
      const nextSlot = activeSlot === 0 ? 1 : 0;
      const prevLayer = layers[activeSlot];
      const nextLayer = layers[nextSlot];
      styleEl.textContent = buildStylesheet(cfg, matchedRule);
      if (nextLayer) {
        nextLayer.style.backgroundImage = `url("${nextUrl.replace(/"/g, '\\"')}")`;
        // Force reflow so CSS transition runs smoothly.
        void nextLayer.offsetWidth;
        nextLayer.classList.add('is-visible');
      }
      if (prevLayer) {
        prevLayer.classList.remove('is-visible');
      }
      activeSlot = nextSlot;
    };

    const preloader = new Image();
    preloader.onload = commitSwap;
    preloader.onerror = commitSwap;
    preloader.src = nextUrl;
  }

  function reportState(state) {
    try {
      const json = JSON.stringify(state);
      if (json === lastReportJson) return;
      lastReportJson = json;
      if (typeof window.__agyWhichGemiReport === 'function') {
        window.__agyWhichGemiReport(json);
      }
    } catch {}
  }

  function evaluateNow(force = false) {
    if (destroyed || !config) return;
    const { displayText, matchText } = detectActiveModel();
    const modelKey = `${displayText}||${matchText}`;
    if (!force && modelKey === lastModelKey) return;
    lastModelKey = modelKey;

    const matcher = globalThis.__agyWhichGemiMatcher;
    const result = matcher
      ? matcher.matchModelRule(matchText, config.rules, {
          fallbackMode: config.fallbackMode,
          previewRuleId: config.previewRuleId,
        })
      : { rule: null, matchedKeyword: '', matchedBy: 'none' };

    const matchedRule = result.rule || null;
    const firstImg = matchedRule && Array.isArray(matchedRule.images) ? matchedRule.images[0] : null;
    const nextUrl = firstImg && firstImg.resolvedUrl ? firstImg.resolvedUrl : '';

    applyImageUrl(nextUrl, config, matchedRule);

    reportState({
      activeModel: displayText || matchText || '',
      matchedRuleId: matchedRule ? matchedRule.id : '',
      matchedRuleName: matchedRule ? matchedRule.name : '',
      matchedKeyword: result.matchedKeyword || '',
      matchedBy: result.matchedBy || 'none',
    });
  }

  function scheduleEvaluate(delayMs = 60) {
    if (destroyed) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => evaluateNow(false), delayMs);
  }

  function onUserInteraction() {
    for (const t of clickTimers) clearTimeout(t);
    clickTimers = [
      setTimeout(() => evaluateNow(false), 90),
      setTimeout(() => evaluateNow(false), 320),
    ];
  }

  function startObservers() {
    if (observer) observer.disconnect();
    observer = new MutationObserver(() => scheduleEvaluate(60));
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    window.addEventListener('click', onUserInteraction, true);
    window.addEventListener('keydown', onUserInteraction, true);
    pollTimer = setInterval(() => evaluateNow(false), 1500);
  }

  function destroy() {
    destroyed = true;
    clearTimeout(debounceTimer);
    clearInterval(pollTimer);
    for (const t of clickTimers) clearTimeout(t);
    clickTimers = [];
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    window.removeEventListener('click', onUserInteraction, true);
    window.removeEventListener('keydown', onUserInteraction, true);
    const root = document.getElementById(ROOT_ID);
    if (root) root.remove();
    const styleEl = document.getElementById(STYLE_ID);
    if (styleEl) styleEl.remove();
    document.documentElement.removeAttribute(ATTR_ACTIVE);
    document.documentElement.removeAttribute(ATTR_MODE);
    delete window.__agyWhichGemi;
  }

  window.__agyWhichGemi = {
    version: '1.0.0',
    update(nextConfig) {
      config = nextConfig;
      lastModelKey = '';
      evaluateNow(true);
    },
    getStatus() {
      const { displayText, matchText } = detectActiveModel();
      return { displayText, matchText, currentUrl };
    },
    destroy,
  };

  startObservers();
})();
