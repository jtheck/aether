import { en } from './en.js';

const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(text) {
  return [...String(text).matchAll(PLACEHOLDER)].map((match) => match[1]).sort().join(',');
}

/** Every English key, translated. Missing keys and broken {placeholders} throw. */
export function catalog(translated) {
  /** @type {Record<string, string>} */
  const out = {};
  const missing = [];
  for (const key of Object.keys(en)) {
    if (!Object.prototype.hasOwnProperty.call(translated, key)) {
      missing.push(key);
      continue;
    }
    const value = translated[key];
    if (placeholders(key) !== placeholders(value)) {
      throw new Error(`placeholder mismatch: ${key} => ${value}`);
    }
    out[key] = value;
  }
  if (missing.length) {
    throw new Error(`missing ${missing.length} strings:\n${missing.join('\n')}`);
  }
  return out;
}
