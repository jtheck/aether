import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { en } from './en.js';
import {
  LOCALES,
  getActiveLocale,
  localize,
  pickLocale,
  setActiveLocale,
  t,
} from './i18n.js';

test('english strings pass through and placeholders fill in', () => {
  assert.equal(t('Leave lobby'), 'Leave lobby');
  assert.equal(t('Starting in {n}', { n: 3 }), 'Starting in 3');
  assert.equal(t(''), '');
});

test('an unknown line is left alone so campaign copy is not rewritten', () => {
  assert.equal(localize('The wood is quiet.'), 'The wood is quiet.');
  assert.equal(localize('Volume 25%'), 'Volume 25%');
  assert.equal(localize('Need 2 players'), 'Need 2 players');
  assert.equal(localize('King of the Hill - match on'), 'King of the Hill - match on');
});

test('a saved language wins over the browser, and an unknown code stays English', () => {
  assert.equal(pickLocale('', '', 'en-US'), 'english');
  assert.equal(pickLocale('nope', '', 'en'), 'english');
  assert.equal(pickLocale('', 'en', 'fr'), 'english');
  assert.equal(pickLocale('', '', 'fr'), 'french');
  assert.equal(pickLocale('', '', 'zh-TW'), 'tchinese');
  assert.equal(pickLocale('', '', 'pt-BR'), 'brazilian');
  assert.equal(pickLocale('', '', 'es-MX'), 'latam');
  assert.equal(pickLocale('koreana', '', 'en'), 'koreana');
});

test('the language menu lists the languages Steam supports for an interface', () => {
  assert.deepEqual(LOCALES.map((row) => row.id), [
    'english', 'french', 'italian', 'german', 'spanish',
    'arabic', 'bulgarian', 'czech', 'danish', 'dutch', 'finnish', 'greek',
    'hungarian', 'indonesian', 'japanese', 'koreana', 'malay', 'norwegian',
    'polish', 'brazilian', 'portuguese', 'romanian', 'russian', 'schinese',
    'latam', 'swedish', 'thai', 'tchinese', 'turkish', 'ukrainian', 'vietnamese',
  ]);
  assert.equal(LOCALES.find((row) => row.id === 'french')?.label, 'Français');
  assert.equal(LOCALES.find((row) => row.id === 'schinese')?.label, '简体中文');
});

test('switching locale translates catalogued lines and falls back to English', () => {
  LOCALES.push({
    id: 'xx',
    label: 'Test',
    messages: { 'Leave lobby': 'Salir', 'Starting in {n}': 'En {n}' },
  });
  try {
    assert.equal(setActiveLocale('xx'), 'xx');
    assert.equal(getActiveLocale(), 'xx');
    assert.equal(t('Leave lobby'), 'Salir');
    assert.equal(t('Starting in {n}', { n: 4 }), 'En 4');
    assert.equal(t('Ready'), 'Ready');
    assert.equal(localize('Leave lobby'), 'Salir');
    assert.equal(localize('The wood is quiet.'), 'The wood is quiet.');
  } finally {
    setActiveLocale('en');
    LOCALES.pop();
  }
  assert.equal(t('Leave lobby'), 'Leave lobby');
});

test('static markup keys are in the English catalog', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const attrs = [...html.matchAll(/data-i18n(?:-title|-aria|-alt|-placeholder)?="([^"]+)"/g)];
  assert.ok(attrs.length > 20);
  for (const match of attrs) {
    assert.equal(en[match[1]], match[1], match[1]);
  }
});
