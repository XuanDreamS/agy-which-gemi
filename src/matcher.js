// Pure keyword-to-rule matching engine for agy-which-gemi.
// Universal module (CommonJS + browser global) so both Node tests and injected page runtime share identical logic.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.__agyWhichGemiMatcher = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  function parseKeywords(raw) {
    if (Array.isArray(raw)) {
      return raw
        .map((item) => String(item ?? '').trim())
        .filter(Boolean);
    }
    if (typeof raw === 'string') {
      return raw
        .split(/[,;\n\r，；]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  }

  function testKeyword(haystack, haystackLower, keyword, matchMode) {
    if (!keyword) return false;
    if (matchMode === 'regex') {
      try {
        const re = new RegExp(keyword, 'i');
        return re.test(haystack);
      } catch {
        return false;
      }
    }
    return haystackLower.includes(keyword.toLowerCase());
  }

  /**
   * Match an active model identifier/label against ordered rules (top-down, first hit wins).
   *
   * @param {string} modelText - Combined model label + modelId text detected from Antigravity UI.
   * @param {Array<object>} rules - Ordered list of wallpaper rules.
   * @param {object} [options]
   * @param {'none'|'first'} [options.fallbackMode='none']
   * @param {string} [options.previewRuleId='']
   */
  function matchModelRule(modelText, rules, options = {}) {
    const list = Array.isArray(rules) ? rules : [];
    const fallbackMode = options.fallbackMode === 'first' ? 'first' : 'none';
    const previewRuleId = String(options.previewRuleId || '').trim();

    if (previewRuleId) {
      const previewRule = list.find((r) => r && r.id === previewRuleId);
      if (previewRule) {
        return {
          rule: previewRule,
          matchedKeyword: '',
          matchedBy: 'preview',
        };
      }
    }

    const enabledRules = list.filter((r) => r && r.enabled !== false);
    if (enabledRules.length === 0) {
      return { rule: null, matchedKeyword: '', matchedBy: 'none' };
    }

    const haystack = String(modelText || '').trim();
    const haystackLower = haystack.toLowerCase();
    let firstCatchAll = null;

    if (haystack) {
      for (const rule of enabledRules) {
        const keywords = parseKeywords(rule.keywords);
        if (keywords.length === 0) {
          if (!firstCatchAll) firstCatchAll = rule;
          continue;
        }
        const mode = rule.matchMode === 'regex' ? 'regex' : 'substring';
        for (const kw of keywords) {
          if (testKeyword(haystack, haystackLower, kw, mode)) {
            return {
              rule,
              matchedKeyword: kw,
              matchedBy: 'keyword',
            };
          }
        }
      }
    }

    if (firstCatchAll) {
      return {
        rule: firstCatchAll,
        matchedKeyword: '',
        matchedBy: 'catchall',
      };
    }

    if (fallbackMode === 'first') {
      return {
        rule: enabledRules[0],
        matchedKeyword: '',
        matchedBy: 'fallback',
      };
    }

    return {
      rule: null,
      matchedKeyword: '',
      matchedBy: 'none',
    };
  }

  return {
    parseKeywords,
    matchModelRule,
  };
});
