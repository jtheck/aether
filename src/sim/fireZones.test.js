import assert from 'node:assert/strict';
import * as fx from './fixed.js';
import { createWorld, spawn } from './world.js';
import { UNIT } from './unitTypes.js';
import { PROJECTILE } from './projectileTypes.js';
import { spawnProjectile, projectileSystem } from './projectiles.js';
import { step } from './step.js';
import { createBuilding } from './buildings.js';
import { FARM_FIRE_DAMAGE_MUL, pulseFireZoneBuildings } from './buildingCombat.js';
import { createField, TERRAIN, worldToTile } from './field.js';
import {
  FIRE_ZONE_DAMAGE,
  FIRE_ZONE_DAMAGE_INTERVAL,
  FIRE_ZONE_TTL,
  fireZoneSystem,
  spawnFireZone,
  takeFireZoneUpdates,
} from './fireZones.js';

function makeArena() {
  const w = createWorld(1);
  const field = createField(1);
  return { w, field };
}

function spawnDamagesUnitsInRadius() {
  const { w } = makeArena();
  const caster = spawn(w, { type: UNIT.WARLOCK, owner: 0, x: 0, y: 0 });
  const foe = spawn(w, {
    type: UNIT.WARRIOR,
    owner: 1,
    x: fx.fromFloat(2),
    y: 0,
  });
  const hpBefore = w.hp[foe];
  spawnFireZone(w, {
    x: fx.fromFloat(0),
    y: fx.fromFloat(0),
    radius: fx.fromFloat(4),
    owner: 0,
    source: caster,
    damage: FIRE_ZONE_DAMAGE,
    friendlyMul: 0,
  });
  // Advance to first damage pulse (ttl % INTERVAL === 0).
  for (let t = 0; t < FIRE_ZONE_DAMAGE_INTERVAL; t++) fireZoneSystem(w);
  assert.ok(w.hp[foe] < hpBefore, 'hostile in zone takes damage');
  assert.equal(w.hp[foe], hpBefore - FIRE_ZONE_DAMAGE);
}

function friendlyFireUsesMultiplier() {
  const { w } = makeArena();
  const caster = spawn(w, { type: UNIT.WARLOCK, owner: 0, x: 0, y: 0 });
  const ally = spawn(w, {
    type: UNIT.WARRIOR,
    owner: 0,
    x: fx.fromFloat(1),
    y: 0,
  });
  const hpBefore = w.hp[ally];
  spawnFireZone(w, {
    x: fx.fromFloat(0),
    y: fx.fromFloat(0),
    radius: fx.fromFloat(4),
    owner: 0,
    source: caster,
    damage: 8,
    friendlyMul: 0.25,
  });
  for (let t = 0; t < FIRE_ZONE_DAMAGE_INTERVAL; t++) fireZoneSystem(w);
  assert.equal(w.hp[ally], hpBefore - 2);
}

function expiresAndPublishes() {
  const { w } = makeArena();
  spawnFireZone(w, {
    x: fx.fromFloat(10),
    y: fx.fromFloat(10),
    radius: fx.fromFloat(3),
    owner: 0,
  });
  const spawnPatch = takeFireZoneUpdates(w);
  assert.ok(spawnPatch);
  assert.equal(spawnPatch.alive[0], 1);
  assert.ok(spawnPatch.ttl[0] > 0);

  for (let t = 0; t < FIRE_ZONE_TTL; t++) fireZoneSystem(w);
  assert.equal(w.fireZones.activeCount, 0);
  const endPatch = takeFireZoneUpdates(w);
  assert.ok(endPatch);
  assert.equal(endPatch.alive[0], 0);
}

function fireballSplashLeavesZone() {
  const { w, field } = makeArena();
  const caster = spawn(w, { type: UNIT.WARLOCK, owner: 0, x: 0, y: 0 });
  spawnProjectile(w, {
    type: PROJECTILE.FIREBALL,
    owner: 0,
    source: caster,
    target: -1,
    x: fx.fromFloat(0),
    y: fx.fromFloat(0),
    aimX: fx.fromFloat(8),
    aimY: fx.fromFloat(0),
    damage: 12,
  });
  for (let t = 0; t < 120; t++) {
    projectileSystem(w, field);
    if (w.fireZones.activeCount > 0) break;
  }
  assert.ok(w.fireZones.activeCount > 0, 'fireball impact spawns ground fire');
}

function fireballOnWaterLeavesNoZone() {
  const { w, field } = makeArena();
  const aimX = fx.fromFloat(8);
  const aimY = fx.fromFloat(0);
  const tx = worldToTile(aimX);
  const tz = worldToTile(aimY);
  field.terrainTypes[tz * field.width + tx] = TERRAIN.WATER;
  const caster = spawn(w, { type: UNIT.WARLOCK, owner: 0, x: 0, y: 0 });
  spawnProjectile(w, {
    type: PROJECTILE.FIREBALL,
    owner: 0,
    source: caster,
    target: -1,
    x: fx.fromFloat(0),
    y: fx.fromFloat(0),
    aimX,
    aimY,
    aimScatter: 0,
    damage: 12,
  });
  for (let t = 0; t < 120 && w.projectiles.activeCount; t++) projectileSystem(w, field);
  assert.equal(w.projectiles.activeCount, 0);
  assert.equal(w.fireZones.activeCount, 0, 'water does not keep a ground fire');
}

function stepWalkThroughDamages() {
  const { w, field } = makeArena();
  const foe = spawn(w, { type: UNIT.WARRIOR, owner: 1, x: 0, y: 0 });
  const hpBefore = w.hp[foe];
  spawnFireZone(w, {
    x: fx.fromFloat(0),
    y: fx.fromFloat(0),
    radius: fx.fromFloat(3),
    owner: 0,
    source: -1,
    friendlyMul: 0,
  });
  for (let t = 0; t < FIRE_ZONE_DAMAGE_INTERVAL; t++) step(w, field, []);
  assert.ok(w.hp[foe] < hpBefore);
}

function tankResistsGroundFireAndFireballSplash() {
  const { w, field } = makeArena();
  const tank = spawn(w, { type: UNIT.TANK, owner: 1, x: fx.fromFloat(8), y: 0 });
  const foe = spawn(w, { type: UNIT.WARRIOR, owner: 1, x: fx.fromFloat(8), y: fx.fromFloat(1) });
  const tankHp = w.hp[tank];
  const foeHp = w.hp[foe];
  spawnFireZone(w, {
    x: fx.fromFloat(8),
    y: fx.fromFloat(0),
    radius: fx.fromFloat(4),
    owner: 0,
    source: -1,
    damage: FIRE_ZONE_DAMAGE,
    friendlyMul: 0,
  });
  // Five pulses of 2: the tank banks 2/10 each time and pays 1 HP on the fifth.
  const pulses = 5;
  for (let t = 0; t < FIRE_ZONE_DAMAGE_INTERVAL * pulses; t++) fireZoneSystem(w);
  assert.equal(w.hp[tank], tankHp - 1, 'ground fire chips the tank at 10%');
  assert.equal(w.hp[foe], foeHp - FIRE_ZONE_DAMAGE * pulses, 'ground fire still burns everyone else');

  const afterZone = w.hp[foe];
  const tankAfterZone = w.hp[tank];
  spawnProjectile(w, {
    type: PROJECTILE.CANNON,
    owner: 0,
    source: -1,
    target: -1,
    x: fx.fromFloat(8),
    y: fx.fromFloat(0),
    aimX: fx.fromFloat(8),
    aimY: fx.fromFloat(0),
    aimScatter: 0,
    damage: 16,
  });
  for (let t = 0; t < 40 && w.projectiles.activeCount; t++) projectileSystem(w, field);
  assert.equal(w.projectiles.activeCount, 0);
  assert.equal(w.hp[tank], tankAfterZone - 1, 'fireball splash chips the tank at 10%');
  assert.ok(w.hp[foe] < afterZone, 'fireball splash still hits everyone else');
}

function burnsFarmsHarderThanOtherBuildings() {
  const { w, field } = makeArena();
  const farm = createBuilding({ owner: 1, type: 'farm', x: 0, z: 0, hp: 200 });
  const camp = createBuilding({ owner: 1, type: 'camp', x: 0, z: 0, hp: 200 });
  const allyFarm = createBuilding({ owner: 0, type: 'farm', x: 0, z: 0, hp: 200 });
  w.buildings.push(farm, camp, allyFarm);
  spawnFireZone(w, {
    x: fx.fromFloat(0),
    y: fx.fromFloat(0),
    radius: fx.fromFloat(4),
    owner: 0,
    source: -1,
    damage: FIRE_ZONE_DAMAGE,
    friendlyMul: 0,
  });
  for (let t = 0; t < FIRE_ZONE_DAMAGE_INTERVAL; t++) {
    fireZoneSystem(w);
    pulseFireZoneBuildings(w, field);
  }
  assert.equal(farm.hp, 200 - FIRE_ZONE_DAMAGE * FARM_FIRE_DAMAGE_MUL, 'farm burns faster');
  assert.equal(camp.hp, 200 - FIRE_ZONE_DAMAGE, 'other buildings take base fire pulse');
  assert.equal(allyFarm.hp, 200 - FIRE_ZONE_DAMAGE * FARM_FIRE_DAMAGE_MUL, 'friendly farm burns too');
}

spawnDamagesUnitsInRadius();
friendlyFireUsesMultiplier();
expiresAndPublishes();
fireballSplashLeavesZone();
fireballOnWaterLeavesNoZone();
stepWalkThroughDamages();
tankResistsGroundFireAndFireballSplash();
burnsFarmsHarderThanOtherBuildings();
console.log('fireZones.test.js: ok');
