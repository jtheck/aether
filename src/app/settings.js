import { DEFAULT_SKIN_ID, isDlcPackId, sanitizeBuildingSkins, sanitizeSkins } from './dlcCatalog.js';
import {
  DECAL_NONE,
  LOGO_DEFAULT_ID,
  TRIBE_DEFAULT_ID,
  findLogoDecal,
  findTribeDecal,
} from './decalCatalog.js';

// Player + graphics preferences, following v1's paradigm: one localStorage key
// per setting holding a plain string, read back through a getter with a default.
// Keys are kept identical to v1 (`shadowMode`, `playerName`, `playerColor`) so a
// browser that already played v1 carries its profile over.

const SHADOW_KEY = 'shadowMode';
const FX_KEY = 'fxMode';
const AA_KEY = 'aaLevel';
const EDGE_SCROLL_KEY = 'edgeScroll';
const LOCALE_KEY = 'locale';
const VOLUME_KEY = 'volumeLevel';
const VOLUME_BEFORE_MUTE_KEY = 'volumeBeforeMute';
const NAME_KEY = 'playerName';
const COLOR_KEY = 'playerColor';
const UNIT_SKINS_KEY = 'unitSkins';
const BUILDING_SKINS_KEY = 'buildingSkins';
const LOGO_DECAL_KEY = 'logoDecal';
const TRIBE_DECAL_KEY = 'tribeDecal';
const DECAL_NONE_STORE = 'none';

/** v1 label set, kept verbatim so the slider reads the same in both versions. */
export const SHADOW_LABELS = ['Off', 'Low', 'Med', 'Full'];

// v1's Low/Med were blob shadows drawn under each unit; Lite only ships CSM, so
// the tiers are cascade count x map size instead. Two cascades is the floor -
// a single cascade renders the scene black.
//
// Index 0 (Off) still carries dimensions: the generator is always constructed
// (see renderer.js - detaching it poisons the near cascade on re-enable), so Off
// allocates the cheapest depth texture we can and just stops feeding it casters.
export const SHADOW_TIERS = [
  { numCascades: 2, mapSize: 1024 },
  { numCascades: 2, mapSize: 1024 },
  { numCascades: 3, mapSize: 2048 },
  { numCascades: 4, mapSize: 2048 },
];

/** Fallback when the GPU is unrecognised or storage is unavailable. */
export const DEFAULT_SHADOW_MODE = 2;

/** Particles / socket fire / aura sparkles - live-applied (unlike shadow map size). */
export const FX_LABELS = ['Off', 'Low', 'Med', 'Full'];

/**
 * hardMax: particle pool ceiling (GPU billboard buffers still ratchet up to peak).
 * distance: camera cull for continuous FX (socket fire, sparkles). Stay ≤ PARTICLE_CULL_MAX_RANGE.
 * emitChance: keep-probability for continuous emitters (combat bursts stay full).
 * cullRangeScale: tightens size-aware particle camera cull.
 */
export const FX_TIERS = [
  {
    hardMax: 0,
    initial: 1,
    unitFxIntervalMs: 99999,
    groundFireIntervalMs: 99999,
    sparkleIntervalMs: 99999,
    emitChance: 0,
    distance: 0,
    cullRangeScale: 0,
    socketFire: false,
  },
  {
    hardMax: 2048,
    initial: 512,
    unitFxIntervalMs: 220,
    groundFireIntervalMs: 140,
    sparkleIntervalMs: 160,
    emitChance: 0.4,
    distance: 160,
    cullRangeScale: 0.55,
    socketFire: true,
  },
  {
    hardMax: 8192,
    initial: 2048,
    unitFxIntervalMs: 120,
    groundFireIntervalMs: 80,
    sparkleIntervalMs: 100,
    emitChance: 0.7,
    distance: 240,
    cullRangeScale: 0.75,
    socketFire: true,
  },
  {
    hardMax: 65536,
    initial: 8192,
    unitFxIntervalMs: 80,
    groundFireIntervalMs: 55,
    sparkleIntervalMs: 70,
    emitChance: 1,
    distance: 360,
    cullRangeScale: 1,
    socketFire: true,
  },
];

/** Fallback when the GPU is unrecognised or storage is unavailable. */
export const DEFAULT_FX_MODE = 3;

/**
 * Lite only distinguishes 1× (off) vs 4× MSAA. Same v1 key (`aaLevel`); any
 * positive stored value is on so a browser that used FXAA / 2× / 4× stays on.
 */
export const DEFAULT_AA_ENABLED = true;
/** Screen-edge pan. Missing storage stays on. */
export const DEFAULT_EDGE_SCROLL = true;
export const MSAA_SAMPLES_OFF = 1;
export const MSAA_SAMPLES_ON = 4;

/** Master volume 0–100. Same key and default as v1. */
export const DEFAULT_VOLUME_LEVEL = 25;

export const PLAYER_NAMES = [
  'Cultivator', 'Gardener', 'Bloomwarden',
  'Planter', 'Weaver', 'Luminary',
  'Void-Caller', 'Astral Heart', 'Aetherean',
  'Architect', 'Steward', 'Warden',
  'Overseer', 'Commander', 'Strategist',
  'Sovereign', 'Chancellor', 'Arbiter',
  'Verdantheart', 'Greenwarden', 'Rootwarden',
  'Sporecaller', 'Starweaver', 'Voidbinder',
  'Aetherium', 'Starchild', 'Regent',
  'Magistrate', 'Highwarden', 'Ordinator',
  'Director', 'Conductor', 'Oathkeeper',
  'Dawncaller', 'Sunstone', 'Moonshadow',
  'Genesis', 'Nexus', 'Crucible',
  'Lodestar', 'Keystone', 'Player',
];

const CYAN = { hex: '#12A8B4', name: 'Cyan' };
const AMETHYST = { hex: '#6E28B0', name: 'Amethyst' };
const GOLD = { hex: '#E0A000', name: 'Gold' };
const EMERALD = { hex: '#0B9E5A', name: 'Emerald' };
const COPPER = { hex: '#D4784A', name: 'Copper' };

/**
 * Richer originals for the hues the SC2 set leaves dull: teal, purple,
 * yellow, green, and brown. A fresh profile rolls from this list.
 */
export const PLAYER_COLOR_DEFAULTS = [CYAN, AMETHYST, GOLD, EMERALD, COPPER];

/**
 * SC2 melee / versus lobby colours, deepened so they read as jewel tones
 * on TeamColor meshes instead of the chalky in-game picker swatches.
 * The originals above sit beside the dull slot they answer.
 * White is first so an invalid choice falls back to a readable default.
 */
export const PLAYER_COLORS = [
  { hex: '#C8CBD0', name: 'White' },
  { hex: '#951018', name: 'Red' },
  { hex: '#0A38B8', name: 'Blue' },
  { hex: '#127088', name: 'Teal' },
  CYAN,
  { hex: '#4E0078', name: 'Purple' },
  AMETHYST,
  { hex: '#C4A810', name: 'Yellow' },
  GOLD,
  { hex: '#C8600C', name: 'Orange' },
  { hex: '#147000', name: 'Green' },
  EMERALD,
  { hex: '#B850B0', name: 'Light Pink' },
  { hex: '#1C08A0', name: 'Violet' },
  { hex: '#4A4C72', name: 'Light Grey' },
  { hex: '#0C4E38', name: 'Dark Green' },
  { hex: '#4E2A04', name: 'Brown' },
  COPPER,
  { hex: '#3CB038', name: 'Light Green' },
  { hex: '#232323', name: 'Dark Grey' },
  { hex: '#000000', name: 'Black' },
  { hex: '#B82880', name: 'Pink' },
];

function normalizeHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

/** Storage throws in private-mode Safari and when cookies are blocked. */
function read(key) {
  try {
    return globalThis.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    globalThis.localStorage.setItem(key, value);
  } catch {
    /* preference just won't survive the session */
  }
}

/** @returns {number} 0..3 */
export function getShadowMode() {
  const raw = Number.parseInt(read(SHADOW_KEY) ?? '', 10);
  if (!Number.isInteger(raw) || raw < 0 || raw >= SHADOW_TIERS.length) {
    return DEFAULT_SHADOW_MODE;
  }
  return raw;
}

export function setShadowMode(mode) {
  const clamped = Math.max(0, Math.min(SHADOW_TIERS.length - 1, mode | 0));
  write(SHADOW_KEY, String(clamped));
  return clamped;
}

/**
 * Shadow mode for this session. `?shadows=0` is a one-off override for
 * profiling - it forces Off without overwriting the saved preference.
 */
export function resolveShadowMode() {
  if (new URLSearchParams(location.search).get('shadows') === '0') return 0;
  return getShadowMode();
}

/** @returns {number} 0..3 */
export function getFxMode() {
  const raw = Number.parseInt(read(FX_KEY) ?? '', 10);
  if (!Number.isInteger(raw) || raw < 0 || raw >= FX_TIERS.length) {
    return DEFAULT_FX_MODE;
  }
  return raw;
}

export function setFxMode(mode) {
  const clamped = Math.max(0, Math.min(FX_TIERS.length - 1, mode | 0));
  write(FX_KEY, String(clamped));
  return clamped;
}

/**
 * FX mode for this session. `?fx=0` is a one-off override for profiling -
 * it forces Off without overwriting the saved preference.
 */
export function resolveFxMode() {
  const q = new URLSearchParams(location.search).get('fx');
  if (q === '0') return 0;
  if (q != null) {
    const n = Number.parseInt(q, 10);
    if (Number.isInteger(n) && n >= 0 && n < FX_TIERS.length) return n;
  }
  return getFxMode();
}

export function fxTier(mode) {
  return FX_TIERS[Math.max(0, Math.min(FX_TIERS.length - 1, mode | 0))];
}

export function getAaEnabled() {
  const raw = Number.parseInt(read(AA_KEY) ?? '', 10);
  if (!Number.isInteger(raw) || raw < 0) return DEFAULT_AA_ENABLED;
  return raw > 0;
}

export function setAaEnabled(on) {
  const next = !!on;
  write(AA_KEY, next ? String(MSAA_SAMPLES_ON) : '0');
  return next;
}

export function getEdgeScroll() {
  const raw = read(EDGE_SCROLL_KEY);
  if (raw == null) return DEFAULT_EDGE_SCROLL;
  return raw !== '0';
}

export function setEdgeScroll(on) {
  const next = !!on;
  write(EDGE_SCROLL_KEY, next ? '1' : '0');
  return next;
}

/** Saved Steam language code, such as `english` or `schinese`. Empty when unset. */
export function getLocaleSetting() {
  const raw = String(read(LOCALE_KEY) ?? '').trim();
  if (!/^[a-z]{2,16}(?:-[a-z0-9]{1,8}){0,3}$/i.test(raw)) return '';
  return raw;
}

export function setLocaleSetting(id) {
  const next = String(id ?? '').trim();
  if (!/^[a-z]{2,16}(?:-[a-z0-9]{1,8}){0,3}$/i.test(next)) return '';
  write(LOCALE_KEY, next);
  return next;
}

/**
 * AA for this session. `?aa=0` / `?aa=1` are one-off overrides for profiling -
 * they do not overwrite the saved preference.
 */
export function resolveAaEnabled() {
  const q = new URLSearchParams(location.search).get('aa');
  if (q === '0') return false;
  if (q === '1' || q === '4') return true;
  return getAaEnabled();
}

/** Lite swapchain sample count: 1 or 4. */
export function msaaSamples(enabled = getAaEnabled()) {
  return enabled ? MSAA_SAMPLES_ON : MSAA_SAMPLES_OFF;
}

/** @returns {number} 0..100 */
export function getVolumeLevel() {
  const raw = Number.parseInt(read(VOLUME_KEY) ?? '', 10);
  if (!Number.isInteger(raw)) return DEFAULT_VOLUME_LEVEL;
  return Math.max(0, Math.min(100, raw));
}

export function setVolumeLevel(level) {
  const clamped = Math.max(0, Math.min(100, level | 0));
  write(VOLUME_KEY, String(clamped));
  return clamped;
}

/** @returns {{ muted: boolean, level: number }} */
export function toggleVolumeMute() {
  const level = getVolumeLevel();
  if (level > 0) {
    write(VOLUME_BEFORE_MUTE_KEY, String(level));
    const next = setVolumeLevel(0);
    return { muted: true, level: next };
  }
  const raw = Number.parseInt(read(VOLUME_BEFORE_MUTE_KEY) ?? '', 10);
  const restore = Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_VOLUME_LEVEL;
  const next = setVolumeLevel(restore);
  return { muted: false, level: next };
}

/**
 * First-run tier, inferred from the GPU's reported class.
 *
 * WebGPU exposes no performance metric by design, and measuring at boot is
 * actively misleading on power-limited laptops: the first several seconds run
 * on a burst power budget, so a probe samples the boosted clock and picks a
 * tier the machine cannot sustain once it settles. Vendor + architecture is
 * coarse but honest, costs one await, and only seeds the initial value.
 *
 * @param {{ vendor?: string, architecture?: string } | null} info
 */
export function shadowModeForAdapter(info) {
  const vendor = String(info?.vendor ?? '').toLowerCase();
  const arch = String(info?.architecture ?? '').toLowerCase();
  if (!vendor) return DEFAULT_SHADOW_MODE;
  // Software rasterisers (WARP, SwiftShader, llvmpipe) can't afford any.
  if (vendor === 'microsoft' || vendor === 'mesa' || arch.includes('swiftshader')) return 0;
  // Tile-based mobile parts.
  if (vendor === 'qualcomm' || vendor === 'arm' || vendor === 'imagination' || vendor === 'broadcom') {
    return 1;
  }
  // Intel names its integrated parts gen-9 / gen-11 / gen-12lp (this laptop's
  // Iris Xe); the Arc/Xe line uses other strings and is a class above.
  if (vendor === 'intel') return arch.startsWith('gen-') ? 1 : 2;
  if (vendor === 'nvidia') return 3;
  // AMD reuses architecture names across APUs and discrete cards, and Apple
  // silicon spans a wide range - neither can be split apart from here.
  return DEFAULT_SHADOW_MODE;
}

/**
 * 4× MSAA is cheap on discrete parts and Lite's own default. Skip it on
 * software rasterisers and tile-based mobile GPUs.
 */
export function aaEnabledForAdapter(info) {
  const vendor = String(info?.vendor ?? '').toLowerCase();
  const arch = String(info?.architecture ?? '').toLowerCase();
  if (!vendor) return DEFAULT_AA_ENABLED;
  if (vendor === 'microsoft' || vendor === 'mesa' || arch.includes('swiftshader')) return false;
  if (vendor === 'qualcomm' || vendor === 'arm' || vendor === 'imagination' || vendor === 'broadcom') {
    return false;
  }
  if (vendor === 'intel') return !arch.startsWith('gen-');
  return true;
}

/** Same GPU-class heuristic as shadows; mobile parts start on Low FX. */
export function fxModeForAdapter(info) {
  const vendor = String(info?.vendor ?? '').toLowerCase();
  const arch = String(info?.architecture ?? '').toLowerCase();
  if (!vendor) return DEFAULT_FX_MODE;
  if (vendor === 'microsoft' || vendor === 'mesa' || arch.includes('swiftshader')) return 0;
  if (vendor === 'qualcomm' || vendor === 'arm' || vendor === 'imagination' || vendor === 'broadcom') {
    return 1;
  }
  if (vendor === 'intel') return arch.startsWith('gen-') ? 1 : 2;
  if (vendor === 'nvidia') return 3;
  return DEFAULT_FX_MODE;
}

/**
 * Seed the saved shadow mode from the GPU on first run. No-op once the user (or
 * a previous run) has a stored preference, so it never overrides a real choice.
 */
async function probeAdapterInfo() {
  try {
    const adapter = await globalThis.navigator?.gpu?.requestAdapter();
    if (!adapter) return { fallback: true, info: null };
    if (adapter.isFallbackAdapter) return { fallback: true, info: null };
    // adapter.info is the current surface; requestAdapterInfo() the older one.
    const info = adapter.info ?? (await adapter.requestAdapterInfo?.()) ?? null;
    return { fallback: false, info };
  } catch {
    return { fallback: false, info: null };
  }
}

export async function ensureShadowModeDefault() {
  if (read(SHADOW_KEY) !== null) return getShadowMode();

  let mode = DEFAULT_SHADOW_MODE;
  const { fallback, info } = await probeAdapterInfo();
  if (fallback) mode = 0;
  else mode = shadowModeForAdapter(info);

  return setShadowMode(mode);
}

/**
 * Seed the saved FX mode from the GPU on first run. No-op once a preference
 * exists. Shares the adapter probe with shadows when both are unset.
 */
export async function ensureFxModeDefault() {
  if (read(FX_KEY) !== null) return getFxMode();

  let mode = DEFAULT_FX_MODE;
  const { fallback, info } = await probeAdapterInfo();
  if (fallback) mode = 0;
  else mode = fxModeForAdapter(info);

  return setFxMode(mode);
}

/**
 * Seed AA from the GPU on first run. No-op once a preference exists, including
 * a leftover v1 `aaLevel`.
 */
export async function ensureAaEnabledDefault() {
  if (read(AA_KEY) !== null) return getAaEnabled();

  let enabled = DEFAULT_AA_ENABLED;
  const { fallback, info } = await probeAdapterInfo();
  if (fallback) enabled = false;
  else enabled = aaEnabledForAdapter(info);

  return setAaEnabled(enabled);
}

export function shadowTier(mode) {
  return SHADOW_TIERS[Math.max(0, Math.min(SHADOW_TIERS.length - 1, mode | 0))];
}

function randomOf(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * v1 rolled a random name every boot and only persisted it once the field was
 * edited, so an untouched profile changed identity each session. Persist the
 * first roll instead.
 */
export function getPlayerName() {
  const saved = read(NAME_KEY);
  if (saved) return saved;
  const rolled = randomOf(PLAYER_NAMES);
  write(NAME_KEY, rolled);
  return rolled;
}

export function setPlayerName(name) {
  const trimmed = String(name ?? '').trim().slice(0, 24);
  const next = trimmed || randomOf(PLAYER_NAMES);
  write(NAME_KEY, next);
  return next;
}

export function getPlayerColor() {
  const saved = normalizeHex(read(COLOR_KEY));
  if (saved && PLAYER_COLORS.some((c) => c.hex === saved)) return saved;
  const rolled = randomOf(PLAYER_COLOR_DEFAULTS).hex;
  write(COLOR_KEY, rolled);
  return rolled;
}

export function setPlayerColor(hex) {
  const normalized = normalizeHex(hex);
  const next =
    (normalized && PLAYER_COLORS.some((c) => c.hex === normalized) && normalized) ||
    PLAYER_COLORS[0].hex;
  write(COLOR_KEY, next);
  return next;
}

/** Saved per-unit cosmetic picks. Explicit Default is `''`. */
export function getUnitSkins() {
  try {
    return sanitizeSkins(JSON.parse(read(UNIT_SKINS_KEY) || '{}'));
  } catch {
    return {};
  }
}

/** @param {number} typeId @param {string} packId */
export function setUnitSkin(typeId, packId) {
  const next = { ...getUnitSkins() };
  const id = typeId | 0;
  if (packId === DEFAULT_SKIN_ID || packId === 'default') next[id] = DEFAULT_SKIN_ID;
  else if (isDlcPackId(packId)) next[id] = packId;
  else delete next[id];
  write(UNIT_SKINS_KEY, JSON.stringify(next));
  return next;
}

/** Saved per-building cosmetic picks. Explicit Default is `''`. */
export function getBuildingSkins() {
  try {
    return sanitizeBuildingSkins(JSON.parse(read(BUILDING_SKINS_KEY) || '{}'));
  } catch {
    return {};
  }
}

/** @param {string} buildingId @param {string} packId */
export function setBuildingSkin(buildingId, packId) {
  const next = { ...getBuildingSkins() };
  const id = String(buildingId || '');
  if (!id) return next;
  if (packId === DEFAULT_SKIN_ID || packId === 'default') next[id] = DEFAULT_SKIN_ID;
  else if (isDlcPackId(packId)) next[id] = packId;
  else delete next[id];
  const clean = sanitizeBuildingSkins(next);
  write(BUILDING_SKINS_KEY, JSON.stringify(clean));
  return clean;
}

function readDecalId(key, find, fallback) {
  const raw = read(key);
  if (raw == null) return fallback;
  if (raw === DECAL_NONE_STORE || raw === DECAL_NONE) return DECAL_NONE;
  return find(raw) ? raw : fallback;
}

export function getLogoDecal() {
  return readDecalId(LOGO_DECAL_KEY, findLogoDecal, LOGO_DEFAULT_ID);
}

export function setLogoDecal(id) {
  if (id === DECAL_NONE || id === DECAL_NONE_STORE) {
    write(LOGO_DECAL_KEY, DECAL_NONE_STORE);
    return DECAL_NONE;
  }
  const next = findLogoDecal(id) ? id : LOGO_DEFAULT_ID;
  write(LOGO_DECAL_KEY, next);
  return next;
}

export function getTribeDecal() {
  return readDecalId(TRIBE_DECAL_KEY, findTribeDecal, TRIBE_DEFAULT_ID);
}

export function setTribeDecal(id) {
  if (id === DECAL_NONE || id === DECAL_NONE_STORE) {
    write(TRIBE_DECAL_KEY, DECAL_NONE_STORE);
    return DECAL_NONE;
  }
  const next = findTribeDecal(id) ? id : TRIBE_DEFAULT_ID;
  write(TRIBE_DECAL_KEY, next);
  return next;
}
