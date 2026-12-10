// Resource bank slots + silo attach.
//
// Each kind has 12 icons (1–9, a–c). The first 6 are always unlocked. A silo
// paired with a source building (camp / mine / farm / well) unlocks 7–9; a
// second pair unlocks a–c. KOTH skips the silo gate and treats every bank as
// the full 12. Stone pairs with mines. Mineral pairs with a mine or a well.
// Caps are soft: income past the unlocked cap is cut to 25% (see overflowCredit)
// instead of being hard
// rejected, so refunds and spends stay on the uncapped addResource path.
// Scribes doubles that tax line only - icons and silo unlocks stay the same.
//
// An attached silo is also a haul drop-off and a satellite gather circle of
// the source's work radius (see gather.js). Slot pairing stays unique; every
// in-range silo still counts as attached for drop-off / reach.

import * as fx from './fixed.js';
import { TILE_SIZE_F } from './field.js';
import { addResource, getResource, RESOURCE_KINDS } from './resources.js';
import { noteGathered } from './ownerStats.js';
import { ownerHasTech, TECH, techBitsHas } from './tech.js';

export const RESOURCE_SLOT_LABELS = Object.freeze([
  '1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c',
]);

export const BASE_SLOTS = 6;
export const SLOTS_PER_SILO = 3;
export const MAX_SILO_PAIRS = 2;
export const MAX_RESOURCE_SLOTS = RESOURCE_SLOT_LABELS.length;

/** World units per filled icon. Mineral is scarce; the others match a ~6-icon start. */
export const SLOT_AMOUNT = Object.freeze({
  wood: 20,
  stone: 15,
  mineral: 5,
  food: 20,
});

/** A filled 6-icon pyramid - the soft cap before any silo pair. */
export const BASE_PYRAMID_BANK = Object.freeze({
  wood: BASE_SLOTS * SLOT_AMOUNT.wood,
  stone: BASE_SLOTS * SLOT_AMOUNT.stone,
  mineral: BASE_SLOTS * SLOT_AMOUNT.mineral,
  food: BASE_SLOTS * SLOT_AMOUNT.food,
});

/** Both silo rows unlocked - 12 icons. */
export const FULL_STACK_BANK = Object.freeze({
  wood: MAX_RESOURCE_SLOTS * SLOT_AMOUNT.wood,
  stone: MAX_RESOURCE_SLOTS * SLOT_AMOUNT.stone,
  mineral: MAX_RESOURCE_SLOTS * SLOT_AMOUNT.mineral,
  food: MAX_RESOURCE_SLOTS * SLOT_AMOUNT.food,
});

/** KOTH opening bank - two agora purses, and a double food stash. */
export const KOTH_STARTING_RESOURCES = Object.freeze({
  wood: BASE_PYRAMID_BANK.wood * 2,
  stone: BASE_PYRAMID_BANK.stone * 2,
  mineral: BASE_PYRAMID_BANK.mineral * 2,
  food: FULL_STACK_BANK.food,
});

/** KOTH (or an explicit flag) treats every bank as fully unlocked. */
export function storageUnlocksAllSlots(ctx) {
  return !!(ctx && (ctx.koth || (ctx.freeSiloSlots | 0)));
}

/** Primary building a silo pairs with, per bank kind. Mineral also accepts a well. */
export const SILO_SOURCE_TYPE = Object.freeze({
  wood: 'camp',
  stone: 'mine',
  mineral: 'mine',
  food: 'farm',
});

/** Every source type that can pair for a bank. Mineral counts a mine or a well, once. */
const SILO_SOURCES_BY_KIND = Object.freeze({
  wood: Object.freeze(['camp']),
  stone: Object.freeze(['mine']),
  mineral: Object.freeze(['mine', 'well']),
  food: Object.freeze(['farm']),
});
const EMPTY_SILO_SOURCES = Object.freeze([]);

/**
 * Source types a silo pairs with for this bank. One silo still pairs once.
 * @param {string} kind
 * @returns {readonly string[]}
 */
export function siloSourcesForKind(kind) {
  return SILO_SOURCES_BY_KIND[kind] || EMPTY_SILO_SOURCES;
}

/** Camp / mine / farm / well - a silo beside one of these is "attached". */
export const SILO_SOURCE_TYPES = Object.freeze(['camp', 'mine', 'farm', 'well']);
const SILO_SOURCE_TYPE_SET = new Set(SILO_SOURCE_TYPES);

/**
 * Center-to-center reach. Adjacent farm (3) + silo (2) is 10; this allows a
 * few tiles of slack so a silo can sit on the path beside the worksite.
 * Drayage adds one tile.
 */
export const SILO_ATTACH_RANGE_F = 44;
export const SILO_ATTACH_DRAYAGE_BONUS_F = TILE_SIZE_F;
const SILO_ATTACH_DRAYAGE_F = SILO_ATTACH_RANGE_F + SILO_ATTACH_DRAYAGE_BONUS_F;
const SILO_ATTACH_RANGE = fx.fromFloat(SILO_ATTACH_RANGE_F);
const SILO_ATTACH_RANGE_SQ = fx.mul(SILO_ATTACH_RANGE, SILO_ATTACH_RANGE);
const SILO_ATTACH_RANGE_SQ_F = SILO_ATTACH_RANGE_F * SILO_ATTACH_RANGE_F;
const SILO_ATTACH_DRAYAGE = fx.fromFloat(SILO_ATTACH_DRAYAGE_F);
const SILO_ATTACH_DRAYAGE_SQ = fx.mul(SILO_ATTACH_DRAYAGE, SILO_ATTACH_DRAYAGE);
const SILO_ATTACH_DRAYAGE_SQ_F = SILO_ATTACH_DRAYAGE_F * SILO_ATTACH_DRAYAGE_F;

/** Overflow income = 1/4, with leftover spread across ticks so bites of 2 still trickle. */
export const OVERFLOW_NUM = 1;
export const OVERFLOW_DEN = 4;

export const SLOT_VIS = Object.freeze({ OFF: 0, ON: 1, OVERFLOW: 2 });

/**
 * @param {object | null | undefined} b
 * @returns {boolean}
 */
export function isLiveStorageBuilding(b) {
  if (!b) return false;
  if (b.built != null && (b.built | 0) === 0) return false;
  if (b.hp != null && (b.hp | 0) <= 0) return false;
  return true;
}

/**
 * @param {object} a
 * @param {object} b
 * @param {'fixed' | 'world'} space
 */
function distSq(a, b, space) {
  if (space === 'world') {
    const dx = +a.x - +b.x;
    const dz = +a.z - +b.z;
    return dx * dx + dz * dz;
  }
  return fx.dist2(a.x, a.z, b.x, b.z);
}

/**
 * @param {'fixed' | 'world'} space
 * @param {boolean} drayage
 */
function rangeSq(space, drayage) {
  if (drayage) return space === 'world' ? SILO_ATTACH_DRAYAGE_SQ_F : SILO_ATTACH_DRAYAGE_SQ;
  return space === 'world' ? SILO_ATTACH_RANGE_SQ_F : SILO_ATTACH_RANGE_SQ;
}

/** @param {object | null | undefined} ctx @param {number} owner */
function ownerHasDrayage(ctx, owner) {
  return techBitsHas(ctx?.tech, owner, TECH.DRAYAGE);
}

/**
 * Link reach in world units. Drayage adds one tile.
 * @param {object | null | undefined} [ctx]
 * @param {number} [owner]
 */
export function siloAttachRangeF(ctx, owner) {
  return ownerHasDrayage(ctx, owner) ? SILO_ATTACH_DRAYAGE_F : SILO_ATTACH_RANGE_F;
}

/**
 * @param {object} a
 * @param {object} b
 * @param {'fixed' | 'world'} [space]
 * @param {boolean} [drayage]
 */
export function withinSiloAttach(a, b, space = 'fixed', drayage = false) {
  return distSq(a, b, space) <= rangeSq(space, drayage);
}

/** @param {string | null | undefined} type */
export function isSiloSourceType(type) {
  return SILO_SOURCE_TYPE_SET.has(type);
}

/**
 * Live silos sitting next to `source` (same owner). Slot pairing is separate -
 * every in-range silo is a satellite drop-off and an extra gather circle.
 * @param {object[] | null | undefined} buildings
 * @param {object | null | undefined} source
 * @param {'fixed' | 'world'} [space]
 * @param {object | null | undefined} [ctx] world or session, for Drayage
 * @returns {object[]}
 */
export function silosAttachedTo(buildings, source, space = 'fixed', ctx = null) {
  if (!buildings?.length || !source || !isSiloSourceType(source.type)) return [];
  if (!isLiveStorageBuilding(source)) return [];
  const o = source.owner | 0;
  const drayage = ownerHasDrayage(ctx, o);
  /** @type {object[]} */
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if ((b.owner | 0) !== o || b.type !== 'silo' || !isLiveStorageBuilding(b)) continue;
    if (withinSiloAttach(b, source, space, drayage)) out.push(b);
  }
  return out;
}

/**
 * Live camp / mine / farm / well this silo sits next to (same owner).
 * @param {object[] | null | undefined} buildings
 * @param {object | null | undefined} silo
 * @param {'fixed' | 'world'} [space]
 * @param {object | null | undefined} [ctx]
 * @returns {object[]}
 */
export function sourcesAttachedToSilo(buildings, silo, space = 'fixed', ctx = null) {
  if (!buildings?.length || !silo || silo.type !== 'silo' || !isLiveStorageBuilding(silo)) {
    return [];
  }
  const o = silo.owner | 0;
  const drayage = ownerHasDrayage(ctx, o);
  /** @type {object[]} */
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if ((b.owner | 0) !== o || !isSiloSourceType(b.type) || !isLiveStorageBuilding(b)) continue;
    if (withinSiloAttach(silo, b, space, drayage)) out.push(b);
  }
  return out;
}

/**
 * Live camp / mine / farm / well a silo of this owner can sit next to.
 * @param {object[] | null | undefined} buildings
 * @param {number} owner
 * @returns {object[]}
 */
export function liveSiloSources(buildings, owner) {
  if (!buildings?.length) return [];
  const o = owner | 0;
  /** @type {object[]} */
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if ((b.owner | 0) !== o || !isSiloSourceType(b.type) || !isLiveStorageBuilding(b)) continue;
    out.push(b);
  }
  return out;
}

/**
 * Live sources whose attach ring covers the ghost point (world or fixed).
 * @param {object[] | null | undefined} buildings
 * @param {number} owner
 * @param {number} x
 * @param {number} z
 * @param {'fixed' | 'world'} [space]
 * @param {object | null | undefined} [ctx]
 * @returns {object[]}
 */
export function sourcesAttachableAt(buildings, owner, x, z, space = 'fixed', ctx = null) {
  const sources = liveSiloSources(buildings, owner);
  if (!sources.length) return [];
  const ghost = { x, z };
  const drayage = ownerHasDrayage(ctx, owner);
  /** @type {object[]} */
  const out = [];
  for (let i = 0; i < sources.length; i++) {
    if (withinSiloAttach(ghost, sources[i], space, drayage)) out.push(sources[i]);
  }
  return out;
}

/**
 * True when a live silo sits next to a live camp / mine / farm / well of its owner.
 * Checked from positions each time, so a source raised later still connects.
 * @param {object[] | null | undefined} buildings
 * @param {object | null | undefined} silo
 * @param {'fixed' | 'world'} [space]
 * @param {object | null | undefined} [ctx]
 */
export function siloIsAttached(buildings, silo, space = 'fixed', ctx = null) {
  if (!silo || silo.type !== 'silo' || !isLiveStorageBuilding(silo) || !buildings?.length) {
    return false;
  }
  const o = silo.owner | 0;
  const drayage = ownerHasDrayage(ctx, o);
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if ((b.owner | 0) !== o || !isSiloSourceType(b.type) || !isLiveStorageBuilding(b)) continue;
    if (withinSiloAttach(silo, b, space, drayage)) return true;
  }
  return false;
}

/**
 * @param {string | readonly string[] | null | undefined} sourceType
 * @returns {readonly string[] | null}
 */
function sourceTypeList(sourceType) {
  if (!sourceType) return null;
  if (typeof sourceType === 'string') return [sourceType];
  return sourceType.length ? sourceType : null;
}

/**
 * @param {string} type
 * @param {readonly string[]} types
 */
function isListedSource(type, types) {
  for (let i = 0; i < types.length; i++) {
    if (types[i] === type) return true;
  }
  return false;
}

/**
 * How many unique silo↔source pairs this owner has. Each silo and each source
 * may pair at most once, nearest-first in building-array order. `sourceType`
 * may be one type or several that share a bank (mine and well for mineral).
 * @param {object[] | null | undefined} buildings
 * @param {number} owner
 * @param {string | readonly string[]} sourceType
 * @param {'fixed' | 'world'} [space]
 * @param {object | null | undefined} [ctx]
 */
export function countSiloPairs(buildings, owner, sourceType, space = 'fixed', ctx = null) {
  const types = sourceTypeList(sourceType);
  if (!buildings?.length || !types) return 0;
  const o = owner | 0;
  const drayage = ownerHasDrayage(ctx, o);
  /** @type {object[]} */
  const silos = [];
  /** @type {object[]} */
  const sources = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if ((b.owner | 0) !== o || !isLiveStorageBuilding(b)) continue;
    if (b.type === 'silo') silos.push(b);
    else if (isListedSource(b.type, types)) sources.push(b);
  }
  if (!silos.length || !sources.length) return 0;

  const used = new Uint8Array(sources.length);
  const limit = rangeSq(space, drayage);
  let pairs = 0;
  for (let s = 0; s < silos.length && pairs < MAX_SILO_PAIRS; s++) {
    let best = -1;
    let bestD = 0;
    for (let t = 0; t < sources.length; t++) {
      if (used[t]) continue;
      const d = distSq(silos[s], sources[t], space);
      if (d > limit) continue;
      if (best < 0 || d < bestD) {
        best = t;
        bestD = d;
      }
    }
    if (best < 0) continue;
    used[best] = 1;
    pairs++;
  }
  return pairs;
}

/**
 * First live source of `sourceType` that is not already paired with a silo.
 * @param {object[] | null | undefined} buildings
 * @param {number} owner
 * @param {string | readonly string[]} sourceType
 * @param {'fixed' | 'world'} [space]
 * @returns {object | null}
 */
export function unpairedSiloSource(buildings, owner, sourceType, space = 'fixed', ctx = null) {
  const types = sourceTypeList(sourceType);
  if (!buildings?.length || !types) return null;
  const o = owner | 0;
  const drayage = ownerHasDrayage(ctx, o);
  /** @type {object[]} */
  const silos = [];
  /** @type {object[]} */
  const sources = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if ((b.owner | 0) !== o || !isLiveStorageBuilding(b)) continue;
    if (b.type === 'silo') silos.push(b);
    else if (isListedSource(b.type, types)) sources.push(b);
  }
  if (!sources.length) return null;

  const used = new Uint8Array(sources.length);
  const limit = rangeSq(space, drayage);
  for (let s = 0; s < silos.length; s++) {
    let best = -1;
    let bestD = 0;
    for (let t = 0; t < sources.length; t++) {
      if (used[t]) continue;
      const d = distSq(silos[s], sources[t], space);
      if (d > limit) continue;
      if (best < 0 || d < bestD) {
        best = t;
        bestD = d;
      }
    }
    if (best >= 0) used[best] = 1;
  }
  for (let t = 0; t < sources.length; t++) {
    if (!used[t]) return sources[t];
  }
  return null;
}

/**
 * @param {object[] | null | undefined} buildings
 * @param {number} owner
 * @param {string} kind
 * @param {'fixed' | 'world'} [space]
 * @param {object | null | undefined} [ctx] world or `{ koth }` / `{ freeSiloSlots }`
 */
export function ownerSlotCount(buildings, owner, kind, space = 'fixed', ctx = null) {
  if (storageUnlocksAllSlots(ctx)) return MAX_RESOURCE_SLOTS;
  const pairs = countSiloPairs(buildings, owner, siloSourcesForKind(kind), space, ctx);
  return BASE_SLOTS + Math.min(MAX_SILO_PAIRS, pairs) * SLOTS_PER_SILO;
}

/**
 * @param {object[] | null | undefined} buildings
 * @param {number} owner
 * @param {string} kind
 * @param {'fixed' | 'world'} [space]
 * @param {object | null | undefined} [ctx]
 */
export function ownerResourceCap(buildings, owner, kind, space = 'fixed', ctx = null) {
  return ownerSlotCount(buildings, owner, kind, space, ctx) * (SLOT_AMOUNT[kind] | 0);
}

/** Scribes stretches the overflow-tax line; slot icons stay put. */
export const SCRIBES_OVERFLOW_MULT = 2;

/**
 * Soft cap used by gather income. Slot count / HUD fill still use
 * `ownerResourceCap`.
 * @param {object | null | undefined} w
 * @param {number} owner
 * @param {string} kind
 * @param {'fixed' | 'world'} [space]
 */
export function ownerOverflowCap(w, owner, kind, space = 'fixed') {
  const base = ownerResourceCap(w?.buildings, owner, kind, space, w);
  if (!w || !ownerHasTech(w, owner, TECH.SCRIBES)) return base;
  return base * SCRIBES_OVERFLOW_MULT;
}

/**
 * @param {number} amount
 * @param {number} unlocked
 * @param {string} kind
 */
export function filledSlotCount(amount, unlocked, kind) {
  const n = amount | 0;
  if (n <= 0 || (unlocked | 0) <= 0) return 0;
  const slot = SLOT_AMOUNT[kind] | 0;
  if (slot <= 0) return 0;
  const filled = Math.ceil(n / slot);
  return filled < unlocked ? filled : unlocked | 0;
}

/**
 * First locked slot to flash on a wasted return (`7` or `a`), or null
 * when every icon is already unlocked.
 * @param {number} unlocked
 */
export function overflowHintLabel(unlocked) {
  const u = unlocked | 0;
  if (u < 0 || u >= MAX_RESOURCE_SLOTS) return null;
  return RESOURCE_SLOT_LABELS[u] ?? null;
}

/**
 * Icon to flash when the bank is short (e.g. village trickle can't pay food).
 * Targets the stack being filled - not the next silo-locked slot.
 * @param {number} amount
 * @param {number} unlocked
 * @param {string} kind
 */
export function bankShortfallHintLabel(amount, unlocked, kind) {
  const filled = filledSlotCount(amount, unlocked, kind);
  if (filled <= 0) return RESOURCE_SLOT_LABELS[0] ?? null;
  const idx = Math.min(filled - 1, (unlocked | 0) - 1, MAX_RESOURCE_SLOTS - 1);
  return idx >= 0 ? RESOURCE_SLOT_LABELS[idx] ?? null : null;
}

/**
 * @param {number} slotIndex 0..11
 * @param {number} filled
 * @param {number} [_unlocked]
 * @param {boolean} [_atCap]
 */
export function slotVisual(slotIndex, filled, _unlocked, _atCap) {
  return (slotIndex | 0) < (filled | 0) ? SLOT_VIS.ON : SLOT_VIS.OFF;
}

/**
 * HUD-only: wasted haul returns this tick. Drain with takeStorageOverflow.
 * @param {object} w
 * @param {number} owner
 * @param {string} kind
 * @param {string | null} hint
 * @param {'short' | undefined} [tone] `short` = red afford hint; default = silo overflow (yellow)
 */
export function noteStorageOverflow(w, owner, kind, hint, tone) {
  if (!w.storageOverflow) w.storageOverflow = [];
  const ev = { owner: owner | 0, kind, hint: hint || null };
  if (tone === 'short') ev.tone = 'short';
  w.storageOverflow.push(ev);
}

/**
 * @param {object | null | undefined} w
 * @returns {{ owner: number, kind: string, hint: string | null }[] | null}
 */
export function takeStorageOverflow(w) {
  const ev = w?.storageOverflow;
  if (!ev?.length) return null;
  w.storageOverflow = [];
  return ev;
}

/**
 * Deterministic 25% of `amount`. Remainder is paid on some ticks so a farm
 * bite of 2 still credits over time (floor(2/4) would otherwise be zero).
 * @param {number} amount
 * @param {number} tick
 */
export function overflowCredit(amount, tick) {
  const a = amount | 0;
  if (a <= 0) return 0;
  const q = (a * OVERFLOW_NUM / OVERFLOW_DEN) | 0;
  const r = a % OVERFLOW_DEN;
  const extra = r && ((tick | 0) % OVERFLOW_DEN) < r ? 1 : 0;
  return q + extra;
}

/**
 * Gather / farm income. Refunds and spends must keep using addResource.
 * @param {object} w
 * @param {number} owner
 * @param {string} kind
 * @param {number} amount
 * @param {boolean} [asReturn] haul drop-off (not an in-place farm bite)
 * @returns {number} amount actually banked
 */
export function addGatherIncome(w, owner, kind, amount, asReturn = false) {
  const add = amount | 0;
  if (add <= 0) return 0;
  const cap = ownerOverflowCap(w, owner, kind, 'fixed');
  const current = getResource(w, owner, kind);
  let credited = 0;
  if (current < cap) {
    const room = cap - current;
    if (add <= room) {
      addResource(w, owner, kind, add);
      noteGathered(w, owner, kind, add);
      return add;
    }
    addResource(w, owner, kind, room);
    const spill = overflowCredit(add - room, w.tick);
    if (spill) addResource(w, owner, kind, spill);
    credited = room + spill;
  } else {
    credited = overflowCredit(add, w.tick);
    if (credited) addResource(w, owner, kind, credited);
  }
  if (credited > 0) noteGathered(w, owner, kind, credited);
  if (asReturn && credited < add) {
    const slots = ownerSlotCount(w.buildings, owner, kind, 'fixed', w);
    noteStorageOverflow(w, owner, kind, overflowHintLabel(slots));
  }
  return credited;
}

/**
 * HUD snapshot for one owner. `space` is `world` for serialized buildings.
 * @param {object[] | null | undefined} buildings
 * @param {number} owner
 * @param {{ wood?: number, stone?: number, mineral?: number, food?: number }} bank
 * @param {'fixed' | 'world'} [space]
 * @param {object | null | undefined} [ctx]
 */
export function ownerStorageView(buildings, owner, bank, space = 'world', ctx = null) {
  /** @type {Record<string, { amount: number, slots: number, cap: number, filled: number, atCap: boolean, hint: string | null }>} */
  const out = {};
  for (let i = 0; i < RESOURCE_KINDS.length; i++) {
    const kind = RESOURCE_KINDS[i];
    const amount = bank?.[kind] | 0;
    const slots = ownerSlotCount(buildings, owner, kind, space, ctx);
    const cap = slots * (SLOT_AMOUNT[kind] | 0);
    const atCap = amount >= cap;
    out[kind] = {
      amount,
      slots,
      cap,
      filled: filledSlotCount(amount, slots, kind),
      atCap,
      hint: atCap ? overflowHintLabel(slots) : null,
    };
  }
  return out;
}
