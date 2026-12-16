// Localization for menu, lobby, settings, and HUD copy.
//
// Ask for a string with t('Leave lobby') or t('Starting in {n}', { n }).
// The English text is the key. A missing translation falls back to English,
// then to the key, so an uncatalogued string still shows in English.
//
// Static markup: data-i18n="Leave lobby" on an element whose only content is
// that phrase. data-i18n-title, data-i18n-aria, data-i18n-alt, and
// data-i18n-placeholder do the same for those attributes.
// data-i18n-block walks the text inside a static region (the manual, the
// privacy policy). data-i18n-skip keeps a nested region, such as the unit
// roster, out of that walk.
//
// The menu lists every language Steam supports for an interface.
// Each catalog is the terse UI (menu, lobby, settings, HUD, manual, privacy).
// Adventure lines, unit names, and building names are not in these files.
// Labels are each language's own name, so they are not passed through t().

import { en } from './en.js';
import { arabic } from './arabic.js';
import { brazilian } from './brazilian.js';
import { bulgarian } from './bulgarian.js';
import { czech } from './czech.js';
import { danish } from './danish.js';
import { dutch } from './dutch.js';
import { finnish } from './finnish.js';
import { french } from './french.js';
import { german } from './german.js';
import { greek } from './greek.js';
import { hungarian } from './hungarian.js';
import { indonesian } from './indonesian.js';
import { italian } from './italian.js';
import { japanese } from './japanese.js';
import { koreana } from './koreana.js';
import { latam } from './latam.js';
import { malay } from './malay.js';
import { norwegian } from './norwegian.js';
import { polish } from './polish.js';
import { portuguese } from './portuguese.js';
import { romanian } from './romanian.js';
import { russian } from './russian.js';
import { schinese } from './schinese.js';
import { spanish } from './spanish.js';
import { swedish } from './swedish.js';
import { tchinese } from './tchinese.js';
import { thai } from './thai.js';
import { turkish } from './turkish.js';
import { ukrainian } from './ukrainian.js';
import { vietnamese } from './vietnamese.js';
import { STEAM_LOCALES, canonicalLocaleId } from './steamLocales.js';
import { getLocaleSetting, setLocaleSetting } from '../app/settings.js';

const PACKS = {
  english: en,
  french,
  italian,
  german,
  spanish,
  arabic,
  bulgarian,
  czech,
  danish,
  dutch,
  finnish,
  greek,
  hungarian,
  indonesian,
  japanese,
  koreana,
  malay,
  norwegian,
  polish,
  brazilian,
  portuguese,
  romanian,
  russian,
  schinese,
  latam,
  swedish,
  thai,
  tchinese,
  turkish,
  ukrainian,
  vietnamese,
};

/** @type {{ id: string, label: string, htmlLang: string, messages: Record<string, string> }[]} */
export const LOCALES = STEAM_LOCALES.map((row) => ({
  id: row.id,
  label: row.label,
  htmlLang: row.htmlLang,
  messages: PACKS[row.id],
}));

let locale = 'en';
/** @type {Set<(locale: string) => void>} */
const listeners = new Set();

const TEXT_ORIGIN = new WeakMap();

function findLocale(id) {
  const key = canonicalLocaleId(id);
  if (!key) return null;
  return LOCALES.find((row) => row.id === key) ?? null;
}

export function listLocales() {
  return LOCALES.map((row) => ({ id: row.id, label: row.label }));
}

export function getActiveLocale() {
  return locale;
}

function activeMessages() {
  return findLocale(locale)?.messages || en;
}

function applyDocumentLanguage() {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  const row = findLocale(locale);
  root.lang = row?.htmlLang || 'en';
}

/**
 * @param {string} message English key, with {placeholders} when needed
 * @param {Record<string, unknown>} [vars]
 */
export function t(message, vars) {
  if (message == null || message === '') return '';
  const key = String(message);
  const table = activeMessages();
  let text = table[key];
  if (text == null) text = en[key];
  if (text == null) text = key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (_, name) => {
    const value = vars[name];
    return value == null ? '' : String(value);
  });
}

export function hasMessage(message) {
  const key = String(message ?? '');
  return Object.prototype.hasOwnProperty.call(en, key)
    || Object.prototype.hasOwnProperty.call(activeMessages(), key);
}

/** Patterns for HUD lines that are already composed in English. */
const PATTERNS = [
  { re: /^Volume (\d+)%$/, fill: (m) => t('Volume {level}%', { level: m[1] }) },
  { re: /^Defeat - (.+)$/, fill: (m, depth) => t('Defeat - {reason}', { reason: localize(m[1], depth + 1) }) },
  { re: /^Need (\d+) players$/, fill: (m) => t('Need {n} players', { n: m[1] }) },
  { re: /^Waiting for (\d+) players$/, fill: (m) => t('Waiting for {n} players', { n: m[1] }) },
  { re: /^VAT ready - (\d+) villagers$/, fill: (m) => t('VAT ready - {count} villagers', { count: m[1] }) },
  { re: /^VAT shards (\d+)\/(\d+) for (\d+) villagers…$/, fill: (m) => t('VAT shards {done}/{total} for {count} villagers…', { done: m[1], total: m[2], count: m[3] }) },
  { re: /^1v1 vs AI · (.+?) · (.+)$/, fill: (m, depth) => t('1v1 vs AI · {temper} · {diff}', { temper: localize(m[1], depth + 1), diff: localize(m[2], depth + 1) }) },
  { re: /^1v1 vs AI · (.+)$/, fill: (m, depth) => t('1v1 vs AI · {temper}', { temper: localize(m[1], depth + 1) }) },
  { re: /^Lobby - waiting for (\d+) players$/, fill: (m) => t('Lobby - waiting for {n} players', { n: m[1] }) },
  { re: /^Connecting to match… \((\d+) players heard\)$/, fill: (m) => t('Connecting to match… ({n} players heard)', { n: m[1] }) },
  { re: /^Seat offered \(L(\d+)\) - J to claim$/, fill: (m) => t('Seat offered (L{n}) - J to claim', { n: m[1] }) },
  { re: /^Waiting for offer \(L(\d+)\)…$/, fill: (m) => t('Waiting for offer (L{n})…', { n: m[1] }) },
  { re: /^Joined match - player (\d+)$/, fill: (m) => t('Joined match - player {n}', { n: m[1] }) },
  { re: /^In the match - player (\d+)$/, fill: (m) => t('In the match - player {n}', { n: m[1] }) },
  { re: /^Synced - player (\d+)$/, fill: (m) => t('Synced - player {n}', { n: m[1] }) },
  { re: /^Claiming seat \(retry (\d+)\)…$/, fill: (m) => t('Claiming seat (retry {n})…', { n: m[1] }) },
  { re: /^Joining at tick (\d+)…$/, fill: (m) => t('Joining at tick {n}…', { n: m[1] }) },
  { re: /^Attaching at (.+)…$/, fill: (m) => t('Attaching at {time}…', { time: m[1] }) },
  { re: /^Replaying (.+) \/ (.+)…$/, fill: (m) => t('Replaying {elapsed} / {total}…', { elapsed: m[1], total: m[2] }) },
  { re: /^(Receiving host world|Receiving catch-up ledger) (\d+)\/(\d+)…$/, fill: (m, depth) => t('{label} {got}/{want}…', { label: localize(m[1], depth + 1), got: m[2], want: m[3] }) },
  { re: /^(.+) - new staging$/, fill: (m, depth) => t('{reason} - new staging', { reason: localize(m[1], depth + 1) }) },
  { re: /^(.+) - match on$/, fill: (m, depth) => t('{label} - match on', { label: localize(m[1], depth + 1) }) },
  { re: /^Starting in (\d+)$/, fill: (m) => t('Starting in {n}', { n: m[1] }) },
  { re: /^XR failed: (.+)$/, fill: (m) => t('XR failed: {detail}', { detail: m[1] }) },
];

/**
 * Translate a finished English HUD line. Unknown copy, including campaign
 * text, is returned unchanged.
 * @param {unknown} message
 * @param {number} [depth]
 */
export function localize(message, depth = 0) {
  const text = message == null ? '' : String(message);
  if (!text || depth > 4) return text;
  if (hasMessage(text)) return t(text);
  for (const pattern of PATTERNS) {
    const match = pattern.re.exec(text);
    if (match) return pattern.fill(match, depth);
  }
  return text;
}

/**
 * Pick a registered locale. Query wins, then the saved setting, then the
 * browser language, then English.
 * @param {string} [query]
 * @param {string} [stored]
 * @param {string} [navigatorLanguage]
 */
export function pickLocale(query, stored, navigatorLanguage) {
  const fromQuery = findLocale(query);
  if (fromQuery) return fromQuery.id;
  const fromStore = findLocale(stored);
  if (fromStore) return fromStore.id;
  const lang = String(navigatorLanguage ?? '').toLowerCase();
  const fromFull = findLocale(lang);
  if (fromFull) return fromFull.id;
  const fromBase = findLocale(lang.split('-')[0]);
  if (fromBase) return fromBase.id;
  return 'en';
}

/**
 * Switch the active language, refresh static markup, then notify listeners
 * so lobby, menu, and HUD painters can rewrite the lines they own.
 * @param {string} id
 * @param {{ persist?: boolean }} [opts]
 */
export function setActiveLocale(id, { persist = false } = {}) {
  const next = findLocale(id)?.id ?? 'en';
  const changed = next !== locale;
  locale = next;
  if (persist) setLocaleSetting(next);
  applyDocumentLanguage();
  if (!changed) return next;
  applyI18n();
  for (const fn of listeners) fn(locale);
  return next;
}

/** @param {(locale: string) => void} fn @returns {() => void} */
export function onLocaleChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function applyElement(el) {
  const textKey = el.getAttribute('data-i18n');
  if (textKey && el.children.length === 0) el.textContent = t(textKey);
  const titleKey = el.getAttribute('data-i18n-title');
  if (titleKey) el.setAttribute('title', t(titleKey));
  const ariaKey = el.getAttribute('data-i18n-aria');
  if (ariaKey) el.setAttribute('aria-label', t(ariaKey));
  const altKey = el.getAttribute('data-i18n-alt');
  if (altKey) el.setAttribute('alt', t(altKey));
  const placeholderKey = el.getAttribute('data-i18n-placeholder');
  if (placeholderKey) el.setAttribute('placeholder', t(placeholderKey));
}

function applyBlock(el) {
  const doc = el.ownerDocument;
  if (!doc?.createTreeWalker) return;
  const walker = doc.createTreeWalker(el, 4 /* SHOW_TEXT */);
  /** @type {Text[]} */
  const nodes = [];
  let node = walker.nextNode();
  while (node) {
    const parent = /** @type {Text} */ (node).parentElement;
    if (parent && !parent.closest('[data-i18n-skip]')) nodes.push(/** @type {Text} */ (node));
    node = walker.nextNode();
  }
  for (const textNode of nodes) {
    const raw = textNode.nodeValue ?? '';
    let origin = TEXT_ORIGIN.get(textNode);
    if (!origin) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const at = raw.indexOf(trimmed);
      origin = {
        key: trimmed,
        lead: raw.slice(0, at),
        tail: raw.slice(at + trimmed.length),
      };
      TEXT_ORIGIN.set(textNode, origin);
    }
    textNode.nodeValue = origin.lead + t(origin.key) + origin.tail;
  }
}

/** Fill data-i18n markup under root. Defaults to the document. */
export function applyI18n(root = globalThis.document) {
  if (!root?.querySelectorAll) return;
  root.querySelectorAll('[data-i18n], [data-i18n-title], [data-i18n-aria], [data-i18n-alt], [data-i18n-placeholder]').forEach((el) => {
    applyElement(/** @type {HTMLElement} */ (el));
  });
  root.querySelectorAll('[data-i18n-block]').forEach((el) => {
    applyBlock(/** @type {HTMLElement} */ (el));
  });
}

/** Read the saved language, or the browser language, and fill static markup. */
export function bootI18n() {
  let query = '';
  let nav = '';
  try {
    query = new URLSearchParams(globalThis.location?.search ?? '').get('lang') ?? '';
  } catch {
    query = '';
  }
  try {
    nav = globalThis.navigator?.language ?? '';
  } catch {
    nav = '';
  }
  locale = pickLocale(query, getLocaleSetting(), nav);
  applyDocumentLanguage();
  applyI18n();
}
