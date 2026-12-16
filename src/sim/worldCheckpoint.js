// Deterministic world + mutable field checkpoint for mid-match catch-up.
// Serialize enough state that checksum(world, field) matches after import.

import { MAX_WAYPOINTS } from './path.js';
import { MAX_PATH_HITS } from './projectiles.js';
import { getProjectileDef } from './projectileTypes.js';
import { createPendingLightningStore } from './lightning.js';
import { rebuildSpatialGrid } from './spatialGrid.js';
import { ensureTreeArrays } from './trees.js';
import { applyRockOccupancyFromStock } from './scenery.js';
import { applyWorldStructureOccupancy, defaultRallyWorld, getBuildTime, getBuildingHp } from './buildings.js';
import { exportDoorState, importDoorState } from './doorCombat.js';
import { ORDER } from './world.js';
import { exportMatchSnapState, importMatchSnapState } from './matchSnapshot.js';
import * as fx from './fixed.js';
import { applySerializedTech, serializeTech } from './tech.js';
import { applySerializedResources, serializeResources } from './resources.js';
import { applySerializedFoodUpkeep, serializeFoodUpkeep } from './foodUpkeep.js';
import { ensureKothShape } from './kothMeta.js';
import { ensureFrogCapacity } from './frogs.js';
import { ensureFireZoneCapacity } from './fireZones.js';
import { capacityFor } from './capacity.js';
import { SPORE_PENDING_INITIAL } from './sporeBloom.js';
import { isManaCaster, MANA_MAX } from './mana.js';
import { ensureDamageCreditPool, resetDamageCredit } from './champion.js';
import { bodyScaleMul } from './namedUnit.js';

export const CHECKPOINT_FORMAT = 1;

const ENTITY_I32 = [
  'px', 'py', 'vx', 'vy', 'faceX', 'faceY', 'tx', 'ty', 'speed', 'targetEntity', 'targetBuilding', 'targetDoor', 'engagementTarget',
  'navDestX', 'navDestY', 'lastPx', 'lastPy', 'hp', 'carriedBy', 'transportTarget',
  'rallyHop1X', 'rallyHop1Y', 'rallyHop2X', 'rallyHop2Y',
  'dotSource', 'locustSource', 'lobFromX', 'lobFromY', 'lobToX', 'lobToY', 'squadId',
  'gatherTile', 'carriedAmt', 'leashX', 'leashY', 'leashDrop',
];
const ENTITY_I16 = [
  'engagementSlot', 'attackCd', 'abilityCd', 'mana', 'manaAcc', 'distractCd', 'shieldHp', 'shieldTicks',
  'dotTicks', 'dotDamage', 'dotPeriod', 'dotAcc', 'locustTicks', 'locustStacks', 'locustAcc', 'locustHops',
  'frostTicks', 'lobTicks', 'lobDur', 'lobPeak',
  'gatherCd', 'brigandIdle',
];
const ENTITY_U16 = ['engagementMask', 'targetLoad', 'bodyScale'];
const ENTITY_U8 = [
  'hasTarget', 'order', 'navWpCount', 'navWpIndex', 'pathRequest', 'pathSlowAware',
  'rallyHopCount', 'rallyHop1Order', 'rallyHop2Order',
  'stuckTicks', 'repathCount', 'lobTrail', 'type', 'owner', 'alive', 'carriedKind',
  'gatherDefensive', 'gatherAct', 'manualHold', 'attackFocus', 'named', 'leashActive', 'transportWait',
  'kills', 'fireTakenAcc',
];

/**
 * @param {object} w
 * @param {object} field
 * @param {number} checksum
 */
export function exportWorldCheckpoint(w, field, checksum) {
  ensureTreeArrays(field);
  const n = w.count | 0;
  const entities = {
    count: n,
    nextSquadId: w.nextSquadId | 0,
    pathLosCursor: w.pathLosCursor | 0,
    pathAstarCursor: w.pathAstarCursor | 0,
    rng: w.rng.s >>> 0,
    kothMatchOver: w.kothMatchOver | 0,
    matchWinner: w.matchWinner ?? -1,
    agoraOccupyEndsMatch: w.agoraOccupyEndsMatch ?? 1,
    storyProtect: w.storyProtect | 0,
    arrays: {},
  };
  for (const key of ENTITY_I32) entities.arrays[key] = encodeTA(w[key], n);
  for (const key of ENTITY_I16) entities.arrays[key] = encodeTA(w[key], n);
  for (const key of ENTITY_U16) entities.arrays[key] = encodeTA(w[key], n);
  for (const key of ENTITY_U8) entities.arrays[key] = encodeTA(w[key], n);
  entities.arrays.navWx = encodeTA(w.navWx, n * MAX_WAYPOINTS);
  entities.arrays.navWy = encodeTA(w.navWy, n * MAX_WAYPOINTS);
  const damageTop = w.damagedByTop | 0;
  entities.damagedBy = w.damagedByHead ? {
    top: damageTop,
    free: w.damagedByFree ?? -1,
    head: encodeTA(w.damagedByHead, n),
    atk: encodeTA(w.damagedByAtk, damageTop),
    next: encodeTA(w.damagedByNext, damageTop),
  } : null;

  return {
    format: CHECKPOINT_FORMAT,
    tick: w.tick | 0,
    checksum: checksum >>> 0,
    entities,
    projectiles: exportPoolStore(w.projectiles, {
      u8: ['alive', 'type', 'owner', 'hitCount', 'despawnReason', 'power', 'launchWait'],
      u16: ['age', 'lifetime'],
      u32: ['generation'],
      i32: [
        'source', 'target', 'targetBuilding', 'targetDoor', 'px', 'py', 'vx', 'vy', 'aimX', 'aimY',
        'wanderOx', 'wanderOy', 'damage', 'speed',
      ],
      pathHits: true,
    }),
    fireZones: exportPoolStore(w.fireZones, {
      u8: ['alive', 'owner', 'friendlyMulQ8'],
      u16: ['ttl', 'damage'],
      u32: ['generation'],
      i32: ['source', 'px', 'py', 'radius'],
    }),
    frogs: exportPoolStore(w.frogs, {
      u8: ['alive', 'owner', 'phase', 'hopsLeft', 'hopsDone', 'landPulse', 'escaping', 'escapeHops', 'swimStrokes'],
      u16: ['hopAge', 'hopDuration', 'waitTicks', 'damage'],
      u32: ['generation'],
      i32: [
        'source', 'px', 'py', 'originX', 'originY', 'destX', 'destY',
        'dirX', 'dirY', 'waterX', 'waterY',
      ],
    }),
    treeGrowth: exportTreeGrowth(w.treeGrowth),
    koth: exportKoth(w.koth),
    agoras: exportAgoras(w.agoras),
    buildings: exportBuildings(w.buildings),
    doors: exportDoorState(w.doors),
    tech: serializeTech(w),
    resources: serializeResources(w),
    foodUpkeepAcc: serializeFoodUpkeep(w),
    ownerStats: exportOwnerStats(w),
    snap: exportMatchSnapState(w),
    field: exportFieldMutable(field),
    pendingLightning: exportPendingLightning(w.pendingLightning),
    waveSpawners: exportWaveSpawners(w.waveSpawners),
  };
}

/**
 * Restore into an already-initialized worker world/field (same seed/map).
 * Rebuilds spatial grid; clears render-only FX queues.
 * @returns {number} checkpoint tick
 */
export function importWorldCheckpoint(w, field, checkpoint) {
  if (!checkpoint || checkpoint.format !== CHECKPOINT_FORMAT) {
    throw new Error(`unsupported checkpoint format ${checkpoint?.format}`);
  }
  ensureTreeArrays(field);
  const ent = checkpoint.entities;
  const n = ent.count | 0;
  w.tick = checkpoint.tick | 0;
  w.count = n;
  w.nextSquadId = ent.nextSquadId | 0;
  w.pathLosCursor = ent.pathLosCursor | 0;
  w.pathAstarCursor = ent.pathAstarCursor | 0;
  w.rng.s = ent.rng >>> 0;
  w.kothMatchOver = ent.kothMatchOver | 0;
  w.matchWinner = ent.matchWinner ?? -1;
  if (ent.agoraOccupyEndsMatch != null) w.agoraOccupyEndsMatch = ent.agoraOccupyEndsMatch | 0;
  w.storyProtect = ent.storyProtect | 0;

  for (const key of Object.keys(ent.arrays)) {
    if (w[key]) decodeTAInto(w[key], ent.arrays[key]);
  }
  // Older checkpoints omit pathSlowAware - clear so restore stays geometric.
  if (!ent.arrays.pathSlowAware && w.pathSlowAware) w.pathSlowAware.fill(0);
  if (!ent.arrays.attackFocus && w.attackFocus) w.attackFocus.fill(0);
  if (!ent.arrays.leashActive && w.leashActive) w.leashActive.fill(0);
  if (!ent.arrays.leashX && w.leashX) w.leashX.fill(0);
  if (!ent.arrays.leashY && w.leashY) w.leashY.fill(0);
  // 0 would ignore entity 0. A missing rope means "no one".
  if (!ent.arrays.leashDrop && w.leashDrop) w.leashDrop.fill(-1);
  if (!ent.arrays.gatherAct && w.gatherAct) w.gatherAct.fill(0);
  if (!ent.arrays.manualHold && w.manualHold) w.manualHold.fill(0);
  if (!ent.arrays.transportWait && w.transportWait) w.transportWait.fill(0);
  if (!ent.arrays.brigandIdle && w.brigandIdle) w.brigandIdle.fill(0);
  if (!ent.arrays.kills && w.kills) w.kills.fill(0);
  resetDamageCredit(w);
  if (ent.damagedBy && w.damagedByHead) {
    const top = ent.damagedBy.top | 0;
    ensureDamageCreditPool(w, top);
    decodeTAInto(w.damagedByHead, ent.damagedBy.head);
    decodeTAInto(w.damagedByAtk, ent.damagedBy.atk);
    decodeTAInto(w.damagedByNext, ent.damagedBy.next);
    w.damagedByTop = top;
    w.damagedByFree = ent.damagedBy.free ?? -1;
  }
  if (!ent.arrays.named && w.named) w.named.fill(0);
  if (!ent.arrays.bodyScale && w.bodyScale) w.bodyScale.fill(0);
  if (!ent.arrays.targetBuilding && w.targetBuilding) w.targetBuilding.fill(-1);
  if (!ent.arrays.locustTicks && w.locustTicks) w.locustTicks.fill(0);
  if (!ent.arrays.locustStacks && w.locustStacks) w.locustStacks.fill(0);
  if (!ent.arrays.locustAcc && w.locustAcc) w.locustAcc.fill(0);
  if (!ent.arrays.locustHops && w.locustHops) w.locustHops.fill(0);
  if (!ent.arrays.locustSource && w.locustSource) w.locustSource.fill(-1);
  if (!ent.arrays.fireTakenAcc && w.fireTakenAcc) w.fireTakenAcc.fill(0);
  if (!ent.arrays.mana && w.mana) {
    for (let i = 0; i < n; i++) {
      w.mana[i] = w.alive[i] && isManaCaster(w.type[i]) ? MANA_MAX : 0;
      if (w.manaAcc) w.manaAcc[i] = 0;
    }
  }

  importPoolStore(w.projectiles, checkpoint.projectiles, {
    u8: ['alive', 'type', 'owner', 'hitCount', 'despawnReason', 'power', 'launchWait'],
    u16: ['age', 'lifetime'],
    u32: ['generation'],
    i32: [
      'source', 'target', 'targetBuilding', 'px', 'py', 'vx', 'vy', 'aimX', 'aimY',
      'wanderOx', 'wanderOy', 'damage', 'speed',
    ],
    pathHits: true,
  });
  if (!checkpoint.projectiles?.arrays?.targetBuilding && w.projectiles.targetBuilding) {
    w.projectiles.targetBuilding.fill(-1);
  }
  if (w.projectiles.speed && !checkpoint.projectiles?.arrays?.speed) {
    for (let i = 0; i < w.projectiles.highWater; i++) {
      if (!w.projectiles.alive[i]) continue;
      w.projectiles.speed[i] = getProjectileDef(w.projectiles.type[i]).speed;
      if (w.projectiles.power) w.projectiles.power[i] = 1;
    }
  }
  if (w.projectiles.launchWait && !checkpoint.projectiles?.arrays?.launchWait) {
    w.projectiles.launchWait.fill(0);
  }
  importPendingLightning(w, checkpoint.pendingLightning);
  if (w.fireZones && checkpoint.fireZones) {
    const need = Math.max(
      checkpoint.fireZones.highWater | 0,
      checkpoint.fireZones.freeStack?.n | 0,
    );
    ensureFireZoneCapacity(w.fireZones, need);
  }
  importPoolStore(w.fireZones, checkpoint.fireZones, {
    u8: ['alive', 'owner', 'friendlyMulQ8'],
    u16: ['ttl', 'damage'],
    u32: ['generation'],
    i32: ['source', 'px', 'py', 'radius'],
  });
  if (w.fireZones) w.fireZones.dirty = [];
  if (w.frogs && checkpoint.frogs) {
    const need = Math.max(
      checkpoint.frogs.highWater | 0,
      checkpoint.frogs.freeStack?.n | 0,
    );
    ensureFrogCapacity(w.frogs, need);
  }
  importPoolStore(w.frogs, checkpoint.frogs, {
    u8: ['alive', 'owner', 'phase', 'hopsLeft', 'hopsDone', 'landPulse', 'escaping', 'escapeHops', 'swimStrokes'],
    u16: ['hopAge', 'hopDuration', 'waitTicks', 'damage'],
    u32: ['generation'],
    i32: [
      'source', 'px', 'py', 'originX', 'originY', 'destX', 'destY',
      'dirX', 'dirY', 'waterX', 'waterY',
    ],
  });
  if (w.frogs) {
    w.frogs.dirty = [];
    if (w.frogs.dirtyFlag) w.frogs.dirtyFlag.fill(0);
  }
  importTreeGrowth(w.treeGrowth, checkpoint.treeGrowth);
  importKoth(w, checkpoint.koth);
  importAgoras(w, checkpoint.agoras);
  importBuildings(w, checkpoint.buildings);
  importWaveSpawners(w, checkpoint.waveSpawners);
  applySerializedTech(w, checkpoint.tech);
  applySerializedResources(w, checkpoint.resources);
  applySerializedFoodUpkeep(w, checkpoint.foodUpkeepAcc);
  importOwnerStats(w, checkpoint.ownerStats);
  importMatchSnapState(w, checkpoint.snap);
  importFieldMutable(field, checkpoint.field);
  // pass is not checkpointed; shrink rock discs to remaining stock, then OR buildings.
  applyRockOccupancyFromStock(field);
  applyWorldStructureOccupancy(field, w);
  importDoorState(w, field, checkpoint.doors);
  if (w.projectiles?.targetDoor && !checkpoint.projectiles?.arrays?.targetDoor) {
    w.projectiles.targetDoor.fill(-1);
  }

  // Render-only queues - empty after restore.
  clearFxStore(w.lightningFx);
  clearFxStore(w.holyArmorFx);
  clearFxStore(w.priestHealFx);
  clearSporeFx(w.sporeBloomFx);
  clearMonkFx(w.monkKickFx);

  rebuildSpatialGrid(w.spatial, w);
  return w.tick;
}

function exportPendingLightning(store) {
  if (!store?.count) return null;
  return {
    count: store.count | 0,
    strikeAt: store.strikeAt.slice(0, store.count),
    owner: store.owner.slice(0, store.count),
    source: store.source.slice(0, store.count),
    aimX: store.aimX.slice(0, store.count),
    aimY: store.aimY.slice(0, store.count),
    damage: store.damage.slice(0, store.count),
    radius: (store.radius ?? []).slice(0, store.count),
  };
}

function importPendingLightning(w, data) {
  const store = w.pendingLightning ?? createPendingLightningStore();
  w.pendingLightning = store;
  store.count = 0;
  store.strikeAt.length = 0;
  store.owner.length = 0;
  store.source.length = 0;
  store.aimX.length = 0;
  store.aimY.length = 0;
  store.damage.length = 0;
  if (store.radius) store.radius.length = 0;
  else store.radius = [];
  if (!data?.count) return;
  const n = data.count | 0;
  for (let i = 0; i < n; i++) {
    store.strikeAt.push(data.strikeAt[i] | 0);
    store.owner.push(data.owner[i] & 0xff);
    store.source.push(data.source[i] | 0);
    store.aimX.push(data.aimX[i] | 0);
    store.aimY.push(data.aimY[i] | 0);
    store.damage.push(data.damage[i] | 0);
    store.radius.push((data.radius?.[i] ?? 0) | 0);
  }
  store.count = n;
}

function exportPoolStore(store, spec) {
  if (!store) return null;
  const hw = store.highWater | 0;
  const out = {
    activeCount: store.activeCount | 0,
    highWater: hw,
    allocatorHash: store.allocatorHash | 0,
    freeTop: store.freeTop | 0,
    freeStack: encodeTA(store.freeStack, store.capacity),
    arrays: {},
  };
  for (const key of spec.u8 ?? []) out.arrays[key] = encodeTA(store[key], hw);
  for (const key of spec.u16 ?? []) out.arrays[key] = encodeTA(store[key], hw);
  for (const key of spec.u32 ?? []) out.arrays[key] = encodeTA(store[key], hw);
  for (const key of spec.i32 ?? []) out.arrays[key] = encodeTA(store[key], hw);
  if (spec.pathHits) {
    out.arrays.pathHits = encodeTA(store.pathHits, hw * MAX_PATH_HITS);
  }
  return out;
}

function importPoolStore(store, data, spec) {
  if (!store || !data) return;
  store.activeCount = data.activeCount | 0;
  store.highWater = data.highWater | 0;
  store.allocatorHash = data.allocatorHash | 0;
  store.freeTop = data.freeTop | 0;
  decodeTAInto(store.freeStack, data.freeStack);
  // Clear beyond highWater so stale slots don't linger.
  for (const key of [...(spec.u8 ?? []), ...(spec.u16 ?? []), ...(spec.u32 ?? []), ...(spec.i32 ?? [])]) {
    store[key].fill(0);
  }
  if (spec.pathHits) store.pathHits.fill(-1);
  for (const key of Object.keys(data.arrays ?? {})) {
    decodeTAInto(store[key], data.arrays[key]);
  }
}

function exportTreeGrowth(store) {
  if (!store) return null;
  const n = store.count | 0;
  return {
    count: n,
    tile: encodeTA(store.tile, n),
    growAtTick: encodeTA(store.growAtTick, n),
    stock: encodeTA(store.stock, n),
  };
}

function importTreeGrowth(store, data) {
  if (!store || !data) return;
  const n = data.count | 0;
  if (n > store.capacity) {
    const newCap = capacityFor(n, { initial: SPORE_PENDING_INITIAL });
    store.tile = new Int32Array(newCap);
    store.growAtTick = new Int32Array(newCap);
    store.stock = new Uint8Array(newCap);
    store.capacity = newCap;
  }
  store.count = n;
  store.tile.fill(0);
  store.growAtTick.fill(0);
  store.stock.fill(0);
  decodeTAInto(store.tile, data.tile);
  decodeTAInto(store.growAtTick, data.growAtTick);
  decodeTAInto(store.stock, data.stock);
}

function cloneRoster(r) {
  if (!r) return null;
  return {
    base: Array.isArray(r.base) ? r.base.map((t) => t | 0) : [],
    caster: Array.isArray(r.caster) ? r.caster.map((t) => t | 0) : [],
    casterPct: r.casterPct | 0,
    casterWave: r.casterWave | 0,
  };
}

function exportWaveSpawners(list) {
  if (!list?.length) return null;
  return list.map((s) => ({
    owner: s.owner | 0,
    cx: s.cx | 0,
    cz: s.cz | 0,
    ringF: s.ringF | 0,
    waves: s.waves | 0,
    count: s.count | 0,
    interval: s.interval | 0,
    spawned: s.spawned | 0,
    nextTick: s.nextTick | 0,
    baseDir: s.baseDir | 0,
    route: (s.route ?? []).map((wp) => ({ x: wp.x | 0, z: wp.z | 0 })),
    roster: cloneRoster(s.roster),
  }));
}

function importWaveSpawners(w, data) {
  // Older checkpoints predate wave spawners - keep the init-built schedule.
  if (data === undefined) return;
  if (!data) {
    w.waveSpawners = null;
    return;
  }
  w.waveSpawners = data.map((s) => ({
    owner: s.owner | 0,
    cx: s.cx | 0,
    cz: s.cz | 0,
    ringF: s.ringF | 0,
    waves: s.waves | 0,
    count: s.count | 0,
    interval: s.interval | 0,
    spawned: s.spawned | 0,
    nextTick: s.nextTick | 0,
    baseDir: s.baseDir | 0,
    route: Array.isArray(s.route) ? s.route.map((wp) => ({ x: wp.x | 0, z: wp.z | 0 })) : [],
    roster: cloneRoster(s.roster),
  }));
}

function exportOwnerStats(w) {
  if (!w.ownerKills) return null;
  return {
    kills: encodeTA(w.ownerKills, w.ownerKills.length),
    razes: encodeTA(w.ownerRazes, w.ownerRazes.length),
    trained: encodeTA(w.ownerTrained, w.ownerTrained.length),
    losses: w.ownerLosses ? encodeTA(w.ownerLosses, w.ownerLosses.length) : null,
    buildingsLost: w.ownerBuildingsLost ? encodeTA(w.ownerBuildingsLost, w.ownerBuildingsLost.length) : null,
    gathered: w.ownerGathered ? encodeTA(w.ownerGathered, w.ownerGathered.length) : null,
    spent: w.ownerSpent ? encodeTA(w.ownerSpent, w.ownerSpent.length) : null,
  };
}

function importOwnerStats(w, data) {
  if (!data?.kills) return;
  const n = data.kills.n | 0;
  w.ownerKills = new Int32Array(n);
  w.ownerRazes = new Int32Array(data.razes?.n ?? n);
  w.ownerTrained = new Int32Array(data.trained?.n ?? n);
  w.ownerLosses = new Int32Array(data.losses?.n ?? n);
  w.ownerBuildingsLost = new Int32Array(data.buildingsLost?.n ?? n);
  w.ownerGathered = new Int32Array(data.gathered?.n ?? 0);
  w.ownerSpent = new Int32Array(data.spent?.n ?? 0);
  decodeTAInto(w.ownerKills, data.kills);
  decodeTAInto(w.ownerRazes, data.razes);
  decodeTAInto(w.ownerTrained, data.trained);
  if (data.losses) decodeTAInto(w.ownerLosses, data.losses);
  if (data.buildingsLost) decodeTAInto(w.ownerBuildingsLost, data.buildingsLost);
  if (data.gathered) decodeTAInto(w.ownerGathered, data.gathered);
  if (data.spent) decodeTAInto(w.ownerSpent, data.spent);
}

function exportKoth(k) {
  if (!k) return null;
  ensureKothShape(k);
  return {
    kingOwner: k.kingOwner | 0,
    active: encodeTA(k.active, k.active.length),
    eliminated: encodeTA(k.eliminated, k.eliminated.length),
    joinedAtTick: encodeTA(k.joinedAtTick, k.joinedAtTick.length),
    scores: encodeTA(k.scores, k.scores.length),
    established: encodeTA(k.established, k.established.length),
    killsAtJoin: encodeTA(k.killsAtJoin, k.killsAtJoin.length),
    razesAtJoin: encodeTA(k.razesAtJoin, k.razesAtJoin.length),
    trainedAtJoin: encodeTA(k.trainedAtJoin, k.trainedAtJoin.length),
    agoraSeen: encodeTA(k.agoraSeen, k.agoraSeen.length),
    exposed: encodeTA(k.exposed, k.exposed.length),
    bountyCount: k.bountyCount | 0,
    bountyTick: encodeTA(k.bountyTick, k.bountyTick.length),
    bountyVictim: encodeTA(k.bountyVictim, k.bountyVictim.length),
    bountyPoints: encodeTA(k.bountyPoints, k.bountyPoints.length),
    opened: k.opened | 0,
  };
}

function importKoth(w, data) {
  if (!data) {
    w.koth = null;
    return;
  }
  if (!w.koth) {
    w.koth = {
      kingOwner: 0,
      active: new Uint8Array(data.active?.n ?? 5),
      eliminated: new Uint8Array(data.eliminated?.n ?? 5),
      joinedAtTick: new Int32Array(data.joinedAtTick?.n ?? 5),
      scores: new Int32Array(data.scores?.n ?? 5),
      established: new Uint8Array(data.established?.n ?? 5),
    };
  }
  ensureKothShape(w.koth);
  w.koth.kingOwner = data.kingOwner | 0;
  decodeTAInto(w.koth.active, data.active);
  decodeTAInto(w.koth.eliminated, data.eliminated);
  decodeTAInto(w.koth.joinedAtTick, data.joinedAtTick);
  decodeTAInto(w.koth.scores, data.scores);
  decodeTAInto(w.koth.established, data.established);
  if (data.killsAtJoin) decodeTAInto(w.koth.killsAtJoin, data.killsAtJoin);
  if (data.razesAtJoin) decodeTAInto(w.koth.razesAtJoin, data.razesAtJoin);
  if (data.trainedAtJoin) decodeTAInto(w.koth.trainedAtJoin, data.trainedAtJoin);
  if (data.agoraSeen) decodeTAInto(w.koth.agoraSeen, data.agoraSeen);
  if (data.exposed) decodeTAInto(w.koth.exposed, data.exposed);
  if (data.bountyTick) {
    decodeTAInto(w.koth.bountyTick, data.bountyTick);
    decodeTAInto(w.koth.bountyVictim, data.bountyVictim);
    decodeTAInto(w.koth.bountyPoints, data.bountyPoints);
    w.koth.bountyCount = data.bountyCount | 0;
  }
  w.koth.opened = data.opened | 0;
}

function exportAgoras(agoras) {
  if (!agoras?.length) return [];
  return agoras.map((a) => ({
    owner: a.owner | 0,
    x: a.x | 0,
    z: a.z | 0,
    founder: a.founder | 0,
    progress: a.progress | 0,
    tug: a.tug | 0,
    capturer: a.capturer | 0,
    contested: a.contested | 0,
    captured: a.captured | 0,
    phase: a.phase | 0,
    direction: a.direction | 0,
    hold: a.hold | 0,
    rite: a.rite | 0,
  }));
}

function importAgoras(w, data) {
  if (!data?.length) {
    w.agoras = [];
    return;
  }
  w.agoras = data.map((a) => ({
    owner: a.owner | 0,
    founder: (a.founder ?? a.owner) | 0,
    x: a.x | 0,
    z: a.z | 0,
    progress: a.progress | 0,
    tug: a.tug | 0,
    capturer: a.capturer | 0,
    contested: a.contested | 0,
    captured: a.captured | 0,
    phase: a.phase | 0,
    direction: a.direction | 0,
    hold: a.hold | 0,
    rite: a.rite | 0,
  }));
}

function exportBuildings(buildings) {
  if (!buildings?.length) return [];
  return buildings.map((b) => ({
    owner: b.owner | 0,
    type: b.type,
    x: b.x | 0,
    z: b.z | 0,
    yaw: b.yaw | 0,
    hasRally: b.hasRally | 0,
    rallyX: b.rallyX | 0,
    rallyZ: b.rallyZ | 0,
    rallyOrder: b.rallyOrder | 0,
    rallyHopCount: b.rallyHopCount | 0,
    rallyHop1X: b.rallyHop1X | 0,
    rallyHop1Z: b.rallyHop1Z | 0,
    rallyHop1Order: b.rallyHop1Order | 0,
    rallyHop2X: b.rallyHop2X | 0,
    rallyHop2Z: b.rallyHop2Z | 0,
    rallyHop2Order: b.rallyHop2Order | 0,
    prodPaused: b.prodPaused | 0,
    built: b.built != null ? b.built | 0 : 1,
    buildProgress: b.buildProgress | 0,
    buildHalfAcc: b.buildHalfAcc | 0,
    buildIdleAcc: b.buildIdleAcc | 0,
    villageSpawnAcc: b.villageSpawnAcc | 0,
    gatherRallyAt: b.gatherRallyAt | 0,
    engBonus: b.engBonus | 0,
    engBonusUntil: b.engBonusUntil | 0,
    attackCd: b.attackCd | 0,
    maxHp: b.maxHp != null ? b.maxHp | 0 : getBuildingHp(b.type),
    hp: b.hp != null ? b.hp | 0 : getBuildingHp(b.type),
    locustTicks: b.locustTicks | 0,
    locustStacks: b.locustStacks | 0,
    locustAcc: b.locustAcc | 0,
    locustHops: b.locustHops | 0,
    locustSource: b.locustSource ?? -1,
    fireTicks: b.fireTicks | 0,
    morphTicks: b.morphTicks | 0,
    ...(bodyScaleMul(b.scale) === 1 ? null : { scale: bodyScaleMul(b.scale) }),
    refundCost: b.refundCost
      ? {
        wood: b.refundCost.wood | 0,
        stone: b.refundCost.stone | 0,
        mineral: b.refundCost.mineral | 0,
        food: b.refundCost.food | 0,
      }
      : null,
  }));
}

function importBuildings(w, data) {
  if (!data?.length) {
    w.buildings = [];
    return;
  }
  w.buildings = data.map((b) => {
    const type = String(b.type);
    const x = b.x | 0;
    const z = b.z | 0;
    const yaw = b.yaw | 0;
    const def = defaultRallyWorld(type, fx.toFloat(x), fx.toFloat(z), fx.toFloat(yaw));
    const hasRally = b.hasRally != null ? b.hasRally | 0 : 0;
    return {
      owner: b.owner | 0,
      type,
      x,
      z,
      yaw,
      hasRally,
      rallyX: hasRally && b.rallyX != null ? b.rallyX | 0 : fx.fromFloat(def.x),
      rallyZ: hasRally && b.rallyZ != null ? b.rallyZ | 0 : fx.fromFloat(def.z),
      rallyOrder:
        hasRally && (b.rallyOrder | 0) === ORDER.ATTACK_MOVE
          ? ORDER.ATTACK_MOVE
          : ORDER.MOVE,
      rallyHopCount: b.rallyHopCount | 0,
      rallyHop1X: b.rallyHop1X | 0,
      rallyHop1Z: b.rallyHop1Z | 0,
      rallyHop1Order:
        (b.rallyHop1Order | 0) === ORDER.ATTACK_MOVE ? ORDER.ATTACK_MOVE : ORDER.MOVE,
      rallyHop2X: b.rallyHop2X | 0,
      rallyHop2Z: b.rallyHop2Z | 0,
      rallyHop2Order:
        (b.rallyHop2Order | 0) === ORDER.ATTACK_MOVE ? ORDER.ATTACK_MOVE : ORDER.MOVE,
      prodPaused: b.prodPaused | 0,
      built: b.built != null ? b.built | 0 : 1,
      buildProgress: b.buildProgress != null ? b.buildProgress | 0 : getBuildTime(type),
      buildHalfAcc: b.buildHalfAcc | 0,
      buildIdleAcc: b.buildIdleAcc | 0,
      buildTime: getBuildTime(type),
      tracks: [],
      villageSpawnAcc: b.villageSpawnAcc | 0,
      gatherRallyAt: b.gatherRallyAt | 0,
      engBonus: b.engBonus | 0,
      engBonusUntil: b.engBonusUntil | 0,
      attackCd: b.attackCd | 0,
      maxHp: b.maxHp != null ? b.maxHp | 0 : getBuildingHp(type),
      hp: b.hp != null ? b.hp | 0 : getBuildingHp(type),
      locustTicks: b.locustTicks | 0,
      locustStacks: b.locustStacks | 0,
      locustAcc: b.locustAcc | 0,
      locustHops: b.locustHops | 0,
      locustSource: b.locustSource != null ? b.locustSource | 0 : -1,
      fireTicks: b.fireTicks | 0,
      morphTicks: b.morphTicks | 0,
      ...(bodyScaleMul(b.scale) === 1 ? null : { scale: bodyScaleMul(b.scale) }),
      refundCost: b.refundCost
        ? {
          wood: b.refundCost.wood | 0,
          stone: b.refundCost.stone | 0,
          mineral: b.refundCost.mineral | 0,
          food: b.refundCost.food | 0,
        }
        : null,
    };
  });
}

function exportFieldMutable(field) {
  const n = field.width * field.height;
  return {
    width: field.width,
    height: field.height,
    treeStockHash: field.treeStockHash | 0,
    treeStock: encodeTA(field.treeStock, n),
    treeLook: encodeTA(field.treeLook, n),
    treeBurn: encodeTA(field.treeBurn, n),
    rockStockHash: field.rockStockHash | 0,
    rockStock: encodeTA(field.rockStock, n),
    sceneryType: encodeTA(field.sceneryType, n),
    slowMask: encodeTA(field.slowMask, n),
    burningTrees: Array.from(field.burningTrees ?? []),
  };
}

function importFieldMutable(field, data) {
  if (!data) return;
  if (data.width !== field.width || data.height !== field.height) {
    throw new Error('checkpoint field size mismatch');
  }
  decodeTAInto(field.treeStock, data.treeStock);
  decodeTAInto(field.treeBurn, data.treeBurn);
  if (data.treeLook) {
    ensureTreeArrays(field);
    decodeTAInto(field.treeLook, data.treeLook);
  }
  decodeTAInto(field.sceneryType, data.sceneryType);
  decodeTAInto(field.slowMask, data.slowMask);
  field.treeStockHash = data.treeStockHash | 0;
  const nTiles = field.width * field.height;
  if (!(field.rockStock instanceof Uint16Array) || field.rockStock.length !== nTiles) {
    field.rockStock = new Uint16Array(nTiles);
  }
  if (data.rockStock?.t === 'Uint8Array') {
    const legacy = new Uint8Array(nTiles);
    decodeTAInto(legacy, data.rockStock);
    field.rockStock.set(legacy);
  } else {
    decodeTAInto(field.rockStock, data.rockStock);
  }
  field.rockStockHash = data.rockStockHash | 0;
  if (Array.isArray(field.rockDirty)) field.rockDirty.length = 0;
  field.burningTrees = Array.from(data.burningTrees ?? []);
  if (Array.isArray(field.treeDirty)) field.treeDirty.length = 0;
}

function clearFxStore(store) {
  if (!store) return;
  store.count = 0;
  if (store.x) store.x.length = 0;
  if (store.y) store.y.length = 0;
  if (store.kind) store.kind.length = 0;
  if (store.radius) store.radius.length = 0;
}

function clearSporeFx(store) {
  if (!store) return;
  store.dripCount = 0;
  store.seedCount = 0;
  store.arcCount = 0;
  store.headCount = 0;
  store.deathCount = 0;
  store.dripX.length = 0;
  store.dripY.length = 0;
  if (store.dripKind) store.dripKind.length = 0;
  if (store.deathX) store.deathX.length = 0;
  if (store.deathY) store.deathY.length = 0;
  store.seedX.length = 0;
  store.seedY.length = 0;
  store.seedGrowAt.length = 0;
  if (store.arcX) store.arcX.length = 0;
  if (store.arcY) store.arcY.length = 0;
  if (store.arcDirX) store.arcDirX.length = 0;
  if (store.arcDirY) store.arcDirY.length = 0;
  if (store.arcRadius) store.arcRadius.length = 0;
  if (store.headEntity) store.headEntity.length = 0;
  if (store.headX) store.headX.length = 0;
  if (store.headY) store.headY.length = 0;
  if (store.headKill) store.headKill.length = 0;
  if (store.headFromX) store.headFromX.length = 0;
  if (store.headFromY) store.headFromY.length = 0;
}

function clearMonkFx(store) {
  if (!store) return;
  store.count = 0;
  store.landCount = 0;
  store.entity.length = 0;
  store.progress.length = 0;
  store.peak.length = 0;
  store.trail.length = 0;
  store.landX.length = 0;
  store.landY.length = 0;
  store.landTrail.length = 0;
}

/** Encode first `count` elements of a TypedArray as base64. */
export function encodeTA(ta, count = ta.length) {
  const n = Math.max(0, Math.min(count | 0, ta.length));
  const bytes = new Uint8Array(ta.buffer, ta.byteOffset, n * ta.BYTES_PER_ELEMENT);
  return { t: ta.constructor.name, n, b: bytesToBase64(bytes) };
}

export function decodeTAInto(dest, encoded) {
  if (!encoded || !dest) return;
  const src = base64ToBytes(encoded.b);
  const view = new dest.constructor(src.buffer, src.byteOffset, encoded.n | 0);
  dest.set(view.subarray(0, Math.min(view.length, dest.length)));
}

function bytesToBase64(bytes) {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Split a JSON string into ~chunkSize character pieces for wire transfer. */
export function chunkJson(json, chunkSize = 48_000) {
  const chunks = [];
  for (let i = 0; i < json.length; i += chunkSize) {
    chunks.push(json.slice(i, i + chunkSize));
  }
  return chunks;
}
