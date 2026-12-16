import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from './en.js';
import { LOCALES } from './i18n.js';

const SAME_OK = new Set([
  'Steam', 'WebGPU', 'XR', 'KOTH', '1v1', '2v2', 'APM', 'MMR', 'Menu', 'Chat',
]);

test('every Steam language has a full terse catalog', () => {
  const keys = Object.keys(en);
  assert.equal(LOCALES.length, 31);
  for (const row of LOCALES) {
    assert.ok(row.messages, row.id);
    assert.deepEqual(Object.keys(row.messages), keys, row.id);
    if (row.id === 'english') continue;
    let same = 0;
    for (const key of keys) {
      if (row.messages[key] === key && !SAME_OK.has(key) && key.length > 12) same += 1;
    }
    assert.ok(same < 40, `${row.id} left ${same} long strings in English`);
  }
});

test('regional pairs are not copies', () => {
  const pairs = [
    ['spanish', 'latam'],
    ['schinese', 'tchinese'],
    ['brazilian', 'portuguese'],
    ['indonesian', 'malay'],
    ['russian', 'ukrainian'],
    ['danish', 'norwegian'],
  ];
  const byId = Object.fromEntries(LOCALES.map((row) => [row.id, row.messages]));
  for (const [a, b] of pairs) {
    let differ = 0;
    for (const key of Object.keys(en)) {
      if (byId[a][key] !== byId[b][key]) differ += 1;
    }
    assert.ok(differ > 30, `${a} vs ${b} only differ in ${differ} strings`);
  }
});
