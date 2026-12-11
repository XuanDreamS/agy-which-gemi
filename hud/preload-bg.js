// ===== AGY_WHICH_GEMI_BEGIN =====
(function () {
  try {
    if (window.top !== window || globalThis.__AGY_WHICH_GEMI_PRELOAD__) return;
    globalThis.__AGY_WHICH_GEMI_PRELOAD__ = true;

    const { ipcRenderer } = require('electron');
    const ROOT_ID = 'agy-which-gemi-bg';
    const STYLE_ID = 'agy-which-gemi-style';
    const ATTR_ACTIVE = 'data-agy-which-gemi';
    const ATTR_MODE = 'data-agy-which-gemi-mode';

    let config = null;
    let activeSlot = 0;
    let currentUrl = '';
    let lastModelKey = '';
    let lastReportJson = '';
    let debounceTimer = null;
    let clickTimers = [];

    function parseKeywords(raw) {
      if (Array.isArray(raw)) return raw.map((s) => String(s ?? '').trim()).filter(Boolean);
      if (typeof raw === 'string') return raw.split(/[,;\n\r，；]+/).map((s) => s.trim()).filter(Boolean);
      return [];
    }

    function matchModelRule(modelText, rules, options) {
      const list = Array.isArray(rules) ? rules : [];
      const fallbackMode = options && options.fallbackMode === 'first' ? 'first' : 'none';
      const previewRuleId = String((options && options.previewRuleId) || '').trim();
      if (previewRuleId) {
        const pv = list.find((r) => r && r.id === previewRuleId);
        if (pv) return { rule: pv, matchedKeyword: '', matchedBy: 'preview' };
      }
      const enabledRules = list.filter((r) => r && r.enabled !== false);
      if (!enabledRules.length) return { rule: null, matchedKeyword: '', matchedBy: 'none' };

      const haystack = String(modelText || '').trim();
      const haystackLower = haystack.toLowerCase();
      let firstCatchAll = null;

      if (haystack) {
        for (const rule of enabledRules) {
          const keywords = parseKeywords(rule.keywords);
          if (!keywords.length) {
            if (!firstCatchAll) firstCatchAll = rule;
            continue;
          }
          const isRegex = rule.matchMode === 'regex';
          for (const kw of keywords) {
            let hit = false;
            if (isRegex) {
              try { hit = new RegExp(kw, 'i').test(haystack); } catch {}
            } else {
              hit = haystackLower.includes(kw.toLowerCase());
            }
            if (hit) return { rule, matchedKeyword: kw, matchedBy: 'keyword' };
          }
        }
      }
      if (firstCatchAll) return { rule: firstCatchAll, matchedKeyword: '', matchedBy: 'catchall' };
      if (fallbackMode === 'first') return { rule: enabledRules[0], matchedKeyword: '', matchedBy: 'fallback' };
      return { rule: null, matchedKeyword: '', matchedBy: 'none' };
    }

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
        if (host.firstChild) host.insertBefore(root, host.firstChild);
        else host.appendChild(root);
      }
      return root;
    }

    function buildStylesheet(cfg, effectiveRule) {
      const mode = cfg.layerMode === 'overlay' ? 'overlay' : 'backdrop';
      const transitionMs = cfg.transition === 'instant' ? 0 : Math.max(0, Number(cfg.transitionMs) || 420);
      const opacity = effectiveRule && effectiveRule.opacity != null ? effectiveRule.opacity : cfg.opacity;
      const blur = effectiveRule && effectiveRule.blur != null ? effectiveRule.blur : cfg.blur;
      const brightness = effectiveRule && effectiveRule.brightness != null ? effectiveRule.brightness : cfg.brightness;
      const fit = (effectiveRule && effectiveRule.fit) || cfg.fit || 'cover';
      const position = (effectiveRule && effectiveRule.position) || cfg.position || 'center center';
      const scrimOpacity = mode === 'overlay' ? 0 : Math.min(0.95, Math.max(0, Number(cfg.scrimOpacity) || 0));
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

    function detectActiveModel() {
      const triggers = Array.from(document.querySelectorAll('[data-testid="model-selector-trigger"]'));
      let chosenBtn = triggers.find((btn) => {
        const r = btn.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }) || triggers[0] || null;

      if (!chosenBtn) {
        const buttons = Array.from(document.querySelectorAll('button[aria-haspopup], button[aria-label], button'));
        chosenBtn = buttons.find((b) => {
          const aria = String(b.getAttribute('aria-label') || '').toLowerCase();
          const txt = String(b.textContent || '').trim();
          return /model|模型/.test(aria) || /\b(gemini|claude|gpt|deepseek|qwen|kimi|sonnet|opus|haiku|neon|argon|carbon|hydrogen)\b/i.test(txt);
        }) || null;
      }

      if (!chosenBtn) return { displayText: '', matchText: '' };
      const domText = String(chosenBtn.innerText || chosenBtn.textContent || '').replace(/\s+/g, ' ').trim();
      const ariaText = String(chosenBtn.getAttribute('aria-label') || '').trim();
      const parts = [domText, ariaText].filter(Boolean);
      const matchText = Array.from(new Set(parts)).join(' ').trim();
      return { displayText: domText || ariaText, matchText };
    }

    function applyImageUrl(nextUrl, cfg, matchedRule) {
      if (!document.body) return;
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
        currentUrl = nextUrl;
        const nextSlot = activeSlot === 0 ? 1 : 0;
        const prevLayer = layers[activeSlot];
        const nextLayer = layers[nextSlot];
        styleEl.textContent = buildStylesheet(cfg, matchedRule);
        if (nextLayer) {
          nextLayer.style.backgroundImage = `url("${nextUrl.replace(/"/g, '\\"')}")`;
          void nextLayer.offsetWidth;
          nextLayer.classList.add('is-visible');
        }
        if (prevLayer) prevLayer.classList.remove('is-visible');
        activeSlot = nextSlot;
      };

      const preloader = new Image();
      preloader.onload = commitSwap;
      preloader.onerror = commitSwap;
      preloader.src = nextUrl;
    }

    function evaluateNow(force) {
      if (!config || !document.body) return;
      const { displayText, matchText } = detectActiveModel();
      const modelKey = `${displayText}||${matchText}`;
      if (!force && modelKey === lastModelKey) return;
      lastModelKey = modelKey;

      const result = matchModelRule(matchText, config.rules, {
        fallbackMode: config.fallbackMode,
        previewRuleId: config.previewRuleId,
      });
      const matchedRule = result.rule || null;
      const firstImg = matchedRule && Array.isArray(matchedRule.images) ? matchedRule.images[0] : null;
      const nextUrl = firstImg && firstImg.resolvedUrl ? firstImg.resolvedUrl : '';
      applyImageUrl(nextUrl, config, matchedRule);

      const report = {
        activeModel: displayText || matchText || '',
        matchedRuleId: matchedRule ? matchedRule.id : '',
        matchedRuleName: matchedRule ? matchedRule.name : '',
        matchedKeyword: result.matchedKeyword || '',
        matchedBy: result.matchedBy || 'none',
      };
      const json = JSON.stringify(report);
      if (json !== lastReportJson) {
        lastReportJson = json;
        ipcRenderer.invoke('agy-which-gemi:report-state', report).catch(() => {});
      }
    }

    function scheduleEvaluate(delayMs) {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => evaluateNow(false), delayMs || 60);
    }

    function bootDom() {
      const observer = new MutationObserver(() => scheduleEvaluate(60));
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      const onInteract = () => {
        for (const t of clickTimers) clearTimeout(t);
        clickTimers = [
          setTimeout(() => evaluateNow(false), 90),
          setTimeout(() => evaluateNow(false), 320),
        ];
      };
      window.addEventListener('click', onInteract, true);
      window.addEventListener('keydown', onInteract, true);
      setInterval(() => evaluateNow(false), 1500);

      ipcRenderer.on('agy-which-gemi:config-updated', (_evt, nextCfg) => {
        config = nextCfg;
        lastModelKey = '';
        evaluateNow(true);
      });

      ipcRenderer.invoke('agy-which-gemi:get-payload').then((initial) => {
        config = initial;
        lastModelKey = '';
        evaluateNow(true);
      }).catch(() => {});
    }

    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', bootDom, { once: true });
    } else {
      bootDom();
    }
  } catch (err) {
    try { console.error('[agy-which-gemi preload]', err); } catch {}
  }
})();
// ===== AGY_WHICH_GEMI_END =====
