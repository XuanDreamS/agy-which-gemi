const test = require('node:test');
const assert = require('node:assert/strict');
const { parseKeywords, matchModelRule } = require('../src/matcher');
const { createDefaultRules } = require('../src/config');

test('parseKeywords splits English/Chinese commas and trims whitespace', () => {
  assert.deepEqual(parseKeywords(' Neon, NeGemi，gemini-4-neon ; \n '), [
    'Neon',
    'NeGemi',
    'gemini-4-neon',
  ]);
  assert.deepEqual(parseKeywords([' Argon ', '', null, 'Ar']), ['Argon', 'Ar']);
});

test('matchModelRule matches default Gemini 4 element keywords case-insensitively', () => {
  const rules = createDefaultRules();

  const neon = matchModelRule('Gemini 4 Neon (Medium)', rules);
  assert.equal(neon.rule.id, 'rule-neon');
  assert.equal(neon.matchedKeyword, 'Neon');
  assert.equal(neon.matchedBy, 'keyword');

  const argon = matchModelRule('gemini-4-argon-high', rules);
  assert.equal(argon.rule.id, 'rule-argon');
  assert.equal(argon.matchedKeyword, 'Argon');

  const carbon = matchModelRule('Gemini 4 Carbon', rules);
  assert.equal(carbon.rule.id, 'rule-carbon');

  const hydrogen = matchModelRule('Gemini 4 Hydrogen (Fast)', rules);
  assert.equal(hydrogen.rule.id, 'rule-hydrogen');
});

test('matchModelRule respects top-down priority, disabled rules, regex, and fallback modes', () => {
  const rules = [
    { id: 'r1', name: 'Disabled Neon', enabled: false, keywords: ['Neon'], matchMode: 'substring' },
    { id: 'r2', name: 'Flash', enabled: true, keywords: ['flash'], matchMode: 'substring' },
    { id: 'r3', name: 'Claude Regex', enabled: true, keywords: ['^claude-.*opus$'], matchMode: 'regex' },
  ];

  // Disabled rule is skipped
  assert.equal(matchModelRule('Gemini 4 Neon', rules, { fallbackMode: 'none' }).rule, null);

  // Fallback 'first' picks first enabled rule
  const fb = matchModelRule('Gemini 4 Neon', rules, { fallbackMode: 'first' });
  assert.equal(fb.rule.id, 'r2');
  assert.equal(fb.matchedBy, 'fallback');

  // Regex matching works
  const rx = matchModelRule('claude-4-opus', rules);
  assert.equal(rx.rule.id, 'r3');
  assert.equal(rx.matchedBy, 'keyword');

  // Preview override takes precedence even over disabled rules
  const pv = matchModelRule('anything', rules, { previewRuleId: 'r1' });
  assert.equal(pv.rule.id, 'r1');
  assert.equal(pv.matchedBy, 'preview');
});
