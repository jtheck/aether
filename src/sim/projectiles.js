// Deterministic pooled projectile simulation. Projectiles are not entities.

import * as fx from './fixed.js';
import { applyDamage, applyFireDamage } from './damage.js';
import {
  applyDamageBuilding,
  buildingFootprintHalf,
  FARM_FIRE_DAMAGE_MUL,
  FARM_LOCUST_DAMAGE_MUL,
  scaleFarmHazardDamage,
} from './buildingCombat.js';
import { isBuildingAlive } from './buildings.js';
import { lineClear, TILE_SIZE_F, worldToTile, worldToTileZ } from './field.js';
import { applyDamageDoor, damageDoorsInRadius, isDoorAlive } from './doorCombat.js';
import { getProjectileDef, PROJECTILE } from './projectileTypes.js';
import { isHostile } from './teams.js';
import { applyTreeSplash, tileIsWater } from './trees.js';
import { spawnFireZone } from './fireZones.js';
import { fireballBlastLob } from './monkKick.js';
import { rngFrac, rngRange } from './rng.js';
import {
  queryCellBounds,
  rebuildSpatialGrid,
  spatialCellId,
} from './spatialGrid.js';
import {
  applyFrost,
  applyShadowDot,
  LOCUST_DISTRACT_TICKS,
  spreadLocust,
} from './combatStatus.js';
import { applyDistract } from './frogs.js';
import { pushSporeHeadFx, queueTreeSeedAt } from './sporeBloom.js';

export const MAX_PROJECTILES = 32768;
/** Max unique entities a path-hit projectile can damage. */
export const MAX_PATH_HITS = 8;

/** Rank 1–4 splash scale for compounded fireballs (authoring). */
const FIREBALL_SPLASH_MUL = [
  fx.ONE,
  fx.fromFloat(1.28),
  fx.fromFloat(1.58),
  fx.fromFloat(1.90),
];

export const PROJECTILE_DESPAWN = {
  NONE: 0,
  HIT: 1,
  MISS: 2,
  TERRAIN: 3,
};

export function createProjectileStore(capacity = MAX_PROJECTILES) {
  const freeStack = new Int32Array(capacity);
  for (let i = 0; i < capacity; i++) freeStack[i] = capacity - 1 - i;
  const pathHits = new Int32Array(capacity * MAX_PATH_HITS);
  pathHits.fill(-1);
  return {
    capacity,
    activeCount: 0,
    highWater: 0,
    allocatorHash: 0x811c9dc5 | 0,
    freeTop: capacity,
    freeStack,
    alive: new Uint8Array(capacity),
    type: new Uint8Array(capacity),
    owner: new Uint8Array(capacity),
    generation: new Uint32Array(capacity),
    source: new Int32Array(capacity),
    target: new Int32Array(capacity),
    targetBuilding: new Int32Array(capacity).fill(-1),
    targetDoor: new Int32Array(capacity).fill(-1),
    px: new Int32Array(capacity),
    py: new Int32Array(capacity),
    vx: new Int32Array(capacity),
    vy: new Int32Array(capacity),
    aimX: new Int32Array(capacity),
    aimY: new Int32Array(capacity),
    wanderOx: new Int32Array(capacity),
    wanderOy: new Int32Array(capacity),
    damage: new Int32Array(capacity),
    speed: new Int32Array(capacity),
    power: new Uint8Array(capacity),
    launchWait: new Uint8Array(capacity),
    age: new Uint16Array(capacity),
    lifetime: new Uint16Array(capacity),
    hitCount: new Uint8Array(capacity),
    despawnReason: new Uint8Array(capacity),
    pathHits,
  };
}

export function spawnProjectile(w, {
  type,
  owner,
  source,
  target,
  targetBuilding = -1,
  targetDoor = -1,
  x,
  y,
  aimX,
  aimY,
  damage,
  speed,
  power = 1,
  aimScatter,
  launchWait = 0,
}) {
  const store = w.projectiles;
  if (store.freeTop <= 0) {
    w.metrics.projectileOverflow++;
    return -1;
  }
  const slot = store.freeStack[--store.freeTop];
  const def = getProjectileDef(type);
  store.generation[slot] = (store.generation[slot] + 1) >>> 0 || 1;
  if (slot + 1 > store.highWater) store.highWater = slot + 1;
  store.allocatorHash = Math.imul(
    (store.allocatorHash ^ slot ^ store.generation[slot]) | 0,
    0x01000193,
  );
  store.alive[slot] = 1;
  store.type[slot] = type;
  store.owner[slot] = owner;
  store.source[slot] = source;
  store.target[slot] = target;
  store.targetBuilding[slot] = targetBuilding | 0;
  if (store.targetDoor) store.targetDoor[slot] = targetDoor | 0;
  store.px[slot] = x;
  store.py[slot] = y;
  const scatter = aimScatter !== undefined ? aimScatter : def.aimScatter;
  const aimed = applyAimScatter(w, x, y, aimX, aimY, scatter);
  store.aimX[slot] = aimed.aimX;
  store.aimY[slot] = aimed.aimY;
  store.wanderOx[slot] = 0;
  store.wanderOy[slot] = 0;
  if (def.lineRange > 0) {
    const extended = extendAimToLineRange(x, y, aimed.aimX, aimed.aimY, def.lineRange);
    store.aimX[slot] = extended.aimX;
    store.aimY[slot] = extended.aimY;
  }
  store.damage[slot] = damage;
  const flySpeed = speed != null && speed > 0 ? speed : def.speed;
  store.speed[slot] = flySpeed;
  store.power[slot] = Math.max(1, Math.min(4, power | 0));
  store.launchWait[slot] = Math.max(0, launchWait | 0);
  store.age[slot] = 0;
  store.hitCount[slot] = 0;
  store.despawnReason[slot] = PROJECTILE_DESPAWN.NONE;
  const hitBase = slot * MAX_PATH_HITS;
  for (let h = 0; h < MAX_PATH_HITS; h++) store.pathHits[hitBase + h] = -1;

  const finalAimX = store.aimX[slot];
  const finalAimY = store.aimY[slot];
  const dx = finalAimX - x;
  const dy = finalAimY - y;
  const dist = fx.len(dx, dy);
  setVelocity(store, slot, dx, dy, dist, flySpeed);
  const travelTicks = dist > 0 ? Math.ceil(dist / Math.max(1, flySpeed)) + 2 : 1;
  const maxTicks = flySpeed < def.speed ? Math.max(def.maxTicks, 140) : def.maxTicks;
  store.lifetime[slot] = Math.min(maxTicks, Math.max(1, travelTicks));
  store.activeCount++;
  w.metrics.projectileSpawned++;
  return slot;
}

/** Side offsets and reach, authored once. Index 0 is unused. */
const FAN_BY_COUNT = (() => {
  /** @type {({ side: Int32Array, reach: Int32Array } | null)[]} */
  const table = [null];
  for (let n = 1; n <= 12; n++) {
    const side = new Int32Array(n);
    const reach = new Int32Array(n);
    const last = Math.max(1, n - 1);
    for (let k = 0; k < n; k++) {
      const t = (k / last) * 2 - 1;
      side[k] = fx.fromFloat(t);
      reach[k] = fx.fromFloat(1 + (1 - Math.abs(t)) * 0.24);
    }
    table.push({ side, reach });
  }
  return table;
})();

/** Extra ticks between balls when the shot is sporadic. Clumps, then a hole. */
const SPORADIC_GAP = [1, 3, 1, 4, 2, 5, 1];

/**
 * One attack shot. `volley` > 1 spits a fan: edges land short and wide,
 * the middle ball reaches a little farther. Sporadic shots also wobble and
 * leave uneven gaps.
 */
export function spawnAttackShot(w, shot) {
  const n = shot.volley | 0;
  if (!(n > 1)) return spawnProjectile(w, shot);
  const fan = FAN_BY_COUNT[Math.min(n, FAN_BY_COUNT.length - 1)];
  const count = fan.side.length;
  const spread = shot.volleySpread | 0;
  const sporadic = !!getProjectileDef(shot.type).sporadic;
  const x = shot.x | 0;
  const y = shot.y | 0;
  const dx = (shot.aimX | 0) - x;
  const dy = (shot.aimY | 0) - y;
  let dist = fx.len(dx, dy);
  if (dist <= 0) dist = fx.ONE;
  const nx = fx.div(dx, dist);
  const ny = fx.div(dy, dist);
  const px = -ny;
  const py = nx;
  let first = -1;
  let wait = 1;
  for (let k = 0; k < count; k++) {
    const along = fx.mul(dist, fan.reach[k]);
    let side = fx.mul(spread, fan.side[k]);
    if (sporadic && w?.rng) {
      const wobble = (rngFrac(w.rng) - fx.HALF) * 2;
      side += fx.mul(fx.fromFloat(12), wobble);
    }
    const slot = spawnProjectile(w, {
      ...shot,
      aimX: x + fx.mul(nx, along) + fx.mul(px, side),
      aimY: y + fx.mul(ny, along) + fx.mul(py, side),
      aimScatter: 0,
      launchWait: wait,
    });
    if (first < 0) first = slot;
    wait += sporadic ? SPORADIC_GAP[k % SPORADIC_GAP.length] : 1;
  }
  return first;
}

/** Deterministic aim wander; max offset grows with throw distance. */
function applyAimScatter(w, x, y, aimX, aimY, scatter) {
  if (!scatter || scatter <= 0 || !w?.rng) return { aimX, aimY };
  const dist = fx.len(aimX - x, aimY - y);
  if (dist <= 0) return { aimX, aimY };
  let maxOffset = fx.mul(dist, scatter);
  const cap = fx.fromFloat(20);
  if (maxOffset > cap) maxOffset = cap;
  // Signed [-1, 1) from the sim RNG - farther shots use a larger maxOffset.
  const nx = (rngFrac(w.rng) - fx.HALF) * 2;
  const ny = (rngFrac(w.rng) - fx.HALF) * 2;
  return {
    aimX: aimX + fx.mul(maxOffset, nx),
    aimY: aimY + fx.mul(maxOffset, ny),
  };
}

function extendAimToLineRange(x, y, aimX, aimY, lineRange) {
  const dx = aimX - x;
  const dy = aimY - y;
  const dist = fx.len(dx, dy);
  if (dist <= 0 || lineRange <= dist) return { aimX, aimY };
  const scale = fx.div(lineRange, dist);
  return {
    aimX: x + fx.mul(dx, scale),
    aimY: y + fx.mul(dy, scale),
  };
}

function setVelocity(store, slot, dx, dy, dist, speed) {
  if (dist <= 0) {
    store.vx[slot] = 0;
    store.vy[slot] = 0;
    return;
  }
  const step = dist < speed ? dist : speed;
  store.vx[slot] = fx.mul(fx.div(dx, dist), step);
  store.vy[slot] = fx.mul(fx.div(dy, dist), step);
}

function freeProjectile(w, slot, reason) {
  const store = w.projectiles;
  if (!store.alive[slot]) return;
  store.alive[slot] = 0;
  store.despawnReason[slot] = reason;
  store.activeCount--;
  store.freeStack[store.freeTop++] = slot;
  store.allocatorHash = Math.imul(
    (store.allocatorHash ^ slot ^ (reason << 24)) | 0,
    0x01000193,
  );
  if (reason === PROJECTILE_DESPAWN.HIT) w.metrics.projectileHits++;
  else w.metrics.projectileMisses++;
}

function alreadyPathHit(store, slot, entity) {
  const base = slot * MAX_PATH_HITS;
  const n = store.hitCount[slot];
  for (let h = 0; h < n; h++) {
    if (store.pathHits[base + h] === entity) return true;
  }
  return false;
}

function recordPathHit(store, slot, entity) {
  const n = store.hitCount[slot];
  if (n < MAX_PATH_HITS) store.pathHits[slot * MAX_PATH_HITS + n] = entity;
  store.hitCount[slot] = n + 1;
  return true;
}

function applyHitEffects(w, def, entity, source) {
  if (def.appliesDot) applyShadowDot(w, entity, { source });
  if (def.appliesFrost) applyFrost(w, entity);
  if (def.appliesDistract) applyDistract(w, entity, LOCUST_DISTRACT_TICKS);
}

function projectileBuildingDamage(def, buildingType, amount) {
  if (def.id === PROJECTILE.LOCUST_SWARM) {
    return scaleFarmHazardDamage(buildingType, amount, FARM_LOCUST_DAMAGE_MUL);
  }
  if (def.leavesGroundFire) {
    return scaleFarmHazardDamage(buildingType, amount, FARM_FIRE_DAMAGE_MUL);
  }
  return amount | 0;
}

function hitBuilding(w, field, bi, def, amount, source = -1, owner = 0) {
  const b = w.buildings?.[bi];
  const dealt = applyDamageBuilding(
    w,
    field,
    bi,
    projectileBuildingDamage(def, b?.type, amount),
    owner | 0,
  );
  if (dealt > 0 && def.appliesLocustDot) {
    spreadLocust(w, {
      owner,
      source,
      x: b.x,
      y: b.z,
      building: bi,
    });
  }
  return dealt;
}

function sporeHitOrigin(w, store, slot, x, y) {
  const src = store.source[slot];
  if (src >= 0 && src < w.count) return { x: w.px[src], y: w.py[src] };
  return { x, y };
}

function publishSporeHit(w, store, slot, x, y, entity, killed) {
  const from = sporeHitOrigin(w, store, slot, x, y);
  pushSporeHeadFx(w, entity, x, y, killed, from.x, from.y);
}

function hitEntity(w, store, slot, def, entity, field) {
  const wasAlive = !!w.alive[entity];
  applyDamage(w, entity, store.damage[slot], store.source[slot]);
  applyHitEffects(w, def, entity, store.source[slot]);
  if (def.appliesLocustDot && w.alive[entity]) {
    spreadLocust(w, {
      owner: store.owner[slot],
      source: store.source[slot],
      x: w.px[entity],
      y: w.py[entity],
      unit: entity,
    });
  }
  if (def.growsHeadMushroom) {
    const killed = wasAlive && !w.alive[entity];
    publishSporeHit(w, store, slot, w.px[entity], w.py[entity], entity, killed);
    if (killed) queueTreeSeedAt(w, field, w.px[entity], w.py[entity]);
  }
}

/** Cannon and fireball always. Cinder rolls groundFireChance on land only. */
function rollsGroundFire(w, def) {
  const chance = def.groundFireChance;
  if (chance == null) return !!def.leavesGroundFire;
  if (chance <= 0 || !w?.rng) return false;
  if (chance >= fx.ONE) return true;
  return rngFrac(w.rng) < chance;
}

function impactOnWater(field, x, y) {
  if (!field?.terrainTypes) return false;
  const tx = worldToTile(x);
  const tz = worldToTileZ(y);
  if (tx < 0 || tz < 0 || tx >= field.width || tz >= field.height) return false;
  return tileIsWater(field, tz * field.width + tx);
}

/** Splash at impact point; hostiles take full damage, friendlies use multiplier. */
function projectileSpeed(store, slot, def) {
  const stored = store.speed?.[slot];
  return stored > 0 ? stored : def.speed;
}

function applySplash(w, slot, impactX, impactY, def, field) {
  const store = w.projectiles;
  const power = store.power?.[slot] || 1;
  const splashMul = def.leavesGroundFire
    ? (FIREBALL_SPLASH_MUL[power - 1] ?? fx.ONE)
    : fx.ONE;
  const radius = fx.mul(def.splashRadius, splashMul);
  if (!radius || radius <= 0) return false;
  const radius2 = fx.mul(radius, radius);
  const baseDamage = store.damage[slot];
  const owner = store.owner[slot];
  const source = store.source[slot];
  const friendlyMul = def.friendlyFireMultiplier ?? 0;
  const fire = !!(def.fireball || def.leavesGroundFire);
  let hit = false;

  for (let i = 0; i < w.count; i++) {
    if (!w.alive[i]) continue;
    if (fx.dist2(impactX, impactY, w.px[i], w.py[i]) > radius2) continue;
    let dmg = baseDamage;
    if (!isHostile(owner, w.owner[i])) {
      if (friendlyMul <= 0) continue;
      dmg = Math.max(1, Math.round(baseDamage * friendlyMul));
    }
    const hurt = fire
      ? applyFireDamage(w, i, dmg, source)
      : applyDamage(w, i, dmg, source);
    if (hurt) hit = true;
  }
  const buildings = w.buildings;
  if (buildings?.length) {
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      if (!isBuildingAlive(b)) continue;
      const reach = radius + buildingFootprintHalf(b.type);
      if (fx.dist2(impactX, impactY, b.x, b.z) > fx.mul(reach, reach)) continue;
      const dmg = projectileBuildingDamage(def, b.type, baseDamage);
      if (applyDamageBuilding(w, field, bi, dmg) > 0) hit = true;
    }
  }
  if (damageDoorsInRadius(w, field, impactX, impactY, radius, baseDamage) > 0) hit = true;
  if (def.ignitesTrees && field && applyTreeSplash(field, impactX, impactY, radius)) {
    hit = true;
  }
  if (!impactOnWater(field, impactX, impactY) && rollsGroundFire(w, def)) {
    // Slightly tighter than splash so walking the rim isn't a free DoT.
    const zoneRadius = fx.mul(radius, fx.fromFloat(0.85));
    spawnFireZone(w, {
      x: impactX,
      y: impactY,
      radius: zoneRadius,
      owner,
      source,
      friendlyMul: friendlyMul,
    });
  }
  if (def.blastLob) {
    if (fireballBlastLob(w, field, impactX, impactY, radius) > 0) hit = true;
  }
  return hit;
}

function refreshWander(w, store, slot, def) {
  const period = def.wanderPeriod | 0;
  if (!period || !def.wanderAmount) return;
  if (store.age[slot] % period !== 0) return;
  if (!w?.rng) return;
  const nx = (rngFrac(w.rng) - fx.HALF) * 2;
  const ny = (rngFrac(w.rng) - fx.HALF) * 2;
  store.wanderOx[slot] = fx.mul(def.wanderAmount, nx);
  store.wanderOy[slot] = fx.mul(def.wanderAmount, ny);
}

const _cellBounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };

/** Damage hostiles near the projectile; skip already-hit entities. */
function applyPathHits(w, store, slot, def, field) {
  const grid = w.spatial;
  if (!grid) return false;
  const cx = store.px[slot];
  const cy = store.py[slot];
  const radius = def.hitRadius;
  const radius2 = fx.mul(radius, radius);
  const owner = store.owner[slot];
  const pierce = def.pierce || 1;
  queryCellBounds(cx, cy, radius, grid, _cellBounds);
  const minX = _cellBounds.minX;
  const maxX = _cellBounds.maxX;
  const minZ = _cellBounds.minZ;
  const maxZ = _cellBounds.maxZ;
  let any = false;

  for (let z = minZ; z <= maxZ; z++) {
    for (let x = minX; x <= maxX; x++) {
      let i = grid.head[spatialCellId(x, z, grid)];
      while (i >= 0) {
        if (
          w.alive[i] &&
          isHostile(owner, w.owner[i]) &&
          fx.dist2(cx, cy, w.px[i], w.py[i]) <= radius2 &&
          !alreadyPathHit(store, slot, i)
        ) {
          recordPathHit(store, slot, i);
          hitEntity(w, store, slot, def, i, field);
          any = true;
          if (store.hitCount[slot] >= pierce) return true;
        }
        i = grid.next[i];
      }
    }
  }
  return any;
}

export function projectileSystem(w, field) {
  const store = w.projectiles;
  let needPathGrid = false;
  for (let slot = 0; slot < store.highWater; slot++) {
    if (!store.alive[slot]) continue;
    if (getProjectileDef(store.type[slot]).pathHit) {
      needPathGrid = true;
      break;
    }
  }
  if (needPathGrid) rebuildSpatialGrid(w.spatial, w);

  for (let slot = 0; slot < store.capacity; slot++) {
    if (!store.alive[slot]) continue;
    if (store.launchWait?.[slot] > 0) {
      store.launchWait[slot]--;
      if (store.launchWait[slot] > 0) continue;
    }
    const def = getProjectileDef(store.type[slot]);
    const target = store.target[slot];
    const targetAlive = target >= 0 && target < w.count && w.alive[target];
    const bi = store.targetBuilding?.[slot] ?? -1;
    const b = bi >= 0 ? w.buildings?.[bi] : null;
    const buildingAlive = isBuildingAlive(b);
    const di = store.targetDoor?.[slot] ?? -1;
    const door = di >= 0 ? w.doors?.[di] : null;
    const doorAlive = isDoorAlive(door);

    if (targetAlive && def.homing) {
      store.aimX[slot] = w.px[target];
      store.aimY[slot] = w.py[target];
    } else if (buildingAlive && def.homing) {
      store.aimX[slot] = b.x;
      store.aimY[slot] = b.z;
    } else if (doorAlive && def.homing) {
      store.aimX[slot] = door.x;
      store.aimY[slot] = door.z;
    }

    refreshWander(w, store, slot, def);
    const aimX = store.aimX[slot] + store.wanderOx[slot];
    const aimY = store.aimY[slot] + store.wanderOy[slot];

    const dx = aimX - store.px[slot];
    const dy = aimY - store.py[slot];
    const dist = fx.len(dx, dy);
    const flySpeed = projectileSpeed(store, slot, def);
    setVelocity(store, slot, dx, dy, dist, flySpeed);
    const nextX = store.px[slot] + store.vx[slot];
    const nextY = store.py[slot] + store.vy[slot];

    if (
      def.blockedByTerrain &&
      !lineClear(field, store.px[slot], store.py[slot], nextX, nextY)
    ) {
      if (def.splashRadius > 0) {
        const hit = applySplash(w, slot, store.px[slot], store.py[slot], def, field);
        freeProjectile(w, slot, hit ? PROJECTILE_DESPAWN.HIT : PROJECTILE_DESPAWN.TERRAIN);
      } else {
        freeProjectile(w, slot, PROJECTILE_DESPAWN.TERRAIN);
      }
      continue;
    }

    store.px[slot] = nextX;
    store.py[slot] = nextY;
    store.age[slot]++;

    if (!(def.splashRadius > 0)) {
      if (def.pathHit) {
        applyPathHits(w, store, slot, def, field);
        const pierceCap = def.pierce | 0;
        if (pierceCap > 0 && store.hitCount[slot] >= pierceCap) {
          freeProjectile(w, slot, PROJECTILE_DESPAWN.HIT);
          continue;
        }
      } else if (targetAlive) {
        const hitRadius2 = fx.mul(def.hitRadius, def.hitRadius);
        if (fx.dist2(nextX, nextY, w.px[target], w.py[target]) <= hitRadius2) {
          hitEntity(w, store, slot, def, target, field);
          store.hitCount[slot]++;
          if (store.hitCount[slot] >= def.pierce) {
            freeProjectile(w, slot, PROJECTILE_DESPAWN.HIT);
            continue;
          }
        }
      } else if (buildingAlive) {
        const reach = def.hitRadius + buildingFootprintHalf(b.type);
        if (fx.dist2(nextX, nextY, b.x, b.z) <= fx.mul(reach, reach)) {
          hitBuilding(w, field, bi, def, store.damage[slot], store.source[slot], store.owner[slot]);
          if (def.growsHeadMushroom) publishSporeHit(w, store, slot, b.x, b.z, -1, false);
          store.hitCount[slot]++;
          if (store.hitCount[slot] >= def.pierce) {
            freeProjectile(w, slot, PROJECTILE_DESPAWN.HIT);
            continue;
          }
        }
      } else if (doorAlive) {
        const reach = def.hitRadius + fx.fromFloat(TILE_SIZE_F);
        if (fx.dist2(nextX, nextY, door.x, door.z) <= fx.mul(reach, reach)) {
          applyDamageDoor(w, field, di, store.damage[slot]);
          if (def.growsHeadMushroom) publishSporeHit(w, store, slot, door.x, door.z, -1, false);
          store.hitCount[slot]++;
          if (store.hitCount[slot] >= def.pierce) {
            freeProjectile(w, slot, PROJECTILE_DESPAWN.HIT);
            continue;
          }
        }
      }
    }

    const reachedAim = dist <= flySpeed;
    if (
      store.age[slot] >= store.lifetime[slot] ||
      (reachedAim && ((!targetAlive && !buildingAlive && !doorAlive) || !def.homing || def.splashRadius > 0))
    ) {
      if (def.splashRadius > 0) {
        const ix = reachedAim ? store.aimX[slot] : nextX;
        const iy = reachedAim ? store.aimY[slot] : nextY;
        const hit = applySplash(w, slot, ix, iy, def, field);
        freeProjectile(w, slot, hit ? PROJECTILE_DESPAWN.HIT : PROJECTILE_DESPAWN.MISS);
      } else {
        if (buildingAlive && store.hitCount[slot] === 0 && reachedAim) {
          hitBuilding(w, field, bi, def, store.damage[slot], store.source[slot], store.owner[slot]);
          store.hitCount[slot]++;
        } else if (doorAlive && store.hitCount[slot] === 0 && reachedAim) {
          applyDamageDoor(w, field, di, store.damage[slot]);
          store.hitCount[slot]++;
        }
        const hadHit = store.hitCount[slot] > 0;
        freeProjectile(w, slot, hadHit ? PROJECTILE_DESPAWN.HIT : PROJECTILE_DESPAWN.MISS);
      }
    }
  }
  w.metrics.projectileActive = store.activeCount;
}
