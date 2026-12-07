import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld as _createWorld, spawn, ORDER } from './world.js';
import { applyCommands, CMD } from './commands.js';
import { addResource, getResource, grantStartingResources } from './resources.js';
import {
  buildField,
  isPassable,
  isSlowTile,
  TILE_SIZE_F,
  worldToTile,
  tileCenterX,
  tileCenterY,
} from './field.js';
import * as fx from './fixed.js';
import { SCENERY } from './scenery.js';
import {
  serializeBuildings,
  isPlaceableBuilding,
  applyStructureOccupancyAt,
  applyWorldStructureOccupancy,
  canPlaceBuildingAt,
  canPreviewPlaceBuilding,
  buildingFootprintBounds,
  buildingMeshOrigin,
  snapBuildingWorld,
  buildingAimYaw,
  buildingPlacementTravelYaw,
  buildingPlacementFootprintHopYaw,
  buildingTileYaw,
  buildingAimSpan,
  buildingFootprintCenterWorld,
  placementAimBand,
  snapBuildingYaw,
  BUILDING_YAW_SNAP,
  holdBuildingSnap,
  BUILDING_FOOTPRINTS,
  getBuildingDisplayName,
  buildingCanRally,
  TRAIN_TICKS,
  VILLAGE_VILLAGER_TICKS,
  VILLAGE_FIRST_VILLAGER_ACC,
  BUILDING_MENUS,
  getBuildingMenu,
  actionMenuForSelection,
  mergeBuildingMenus,
  buildingOffersMenuItem,
  capActionMenu,
  createBuilding,
  getBuildingHp,
  getBuildTime,
  getBuildingUpgradeCost,
  DERRICK_LIFE_TICKS,
  WELL_MINERAL_INTERVAL,
  tickBuildingMorphs,
  getBuildingRequires,
  ownerHasBuildingType,
  ownerMeetsBuildingRequires,
  ownedFinishedBuildingTypes,
} from './buildings.js';
import { menuGateState } from './menuGate.js';
import { POP_PER_VILLAGE } from './pop.js';
import { buildingProductionSystem, villageVillagerProgress } from './buildingProduction.js';
import { takeStorageOverflow } from './storage.js';
import { createAgoras } from './agora.js';
import { UNIT, getUnitCost } from './unitTypes.js';
import { grantTech } from './tech.js';
import { planPathBudget } from './path.js';
import { step } from './step.js';

// Placement/training now charge resources - fund every test world generously so
// these mechanics tests stay about footprints/production, not affordability.
function createWorld(seed) {
  const w = _createWorld(seed);
  const rich = { wood: 5000, stone: 5000, mineral: 5000, food: 5000 };
  for (const owner of [0, 1, 2]) grantStartingResources(w, owner, rich);
  return w;
}

function seedOwned(w, type) {
  w.buildings.push(createBuilding({ owner: 0, type, x: -80, z: -80 }));
}

function snapFloat(type, xF, zF) {
  const s = snapBuildingWorld(type, fx.fromFloat(xF), fx.fromFloat(zF));
  return { x: fx.toFloat(s.x), z: fx.toFloat(s.z), xFixed: s.x, zFixed: s.z };
}

// Buildings now place as construction sites; these production/rally tests are
// about what a *finished* building does, so raise them instantly.
function finishAllBuildings(w) {
  for (const b of w.buildings ?? []) {
    b.built = 1;
    b.buildProgress = b.buildTime | 0;
  }
}

function clearClaim(field, type, xF, zF) {
  const { xFixed, zFixed } = snapFloat(type, xF, zF);
  const b = buildingFootprintBounds(type, xFixed, zFixed);
  for (let dz = 0; dz < b.h; dz++) {
    for (let dx = 0; dx < b.w; dx++) {
      const tx = b.x0 + dx;
      const tz = b.z0 + dz;
      const i = tz * field.width + tx;
      field.pass[i] = 1;
      field.slowMask[i] = 0;
      if (field.structureSlowMask) field.structureSlowMask[i] = 0;
      if (field.activeMask) field.activeMask[i] = 1;
    }
  }
}

function footprintTiles(type, xF, zF) {
  const { xFixed, zFixed } = snapFloat(type, xF, zF);
  const b = buildingFootprintBounds(type, xFixed, zFixed);
  const tiles = [];
  for (let dz = 0; dz < b.coreH; dz++) {
    for (let dx = 0; dx < b.coreW; dx++) {
      tiles.push({ tx: b.coreX0 + dx, tz: b.coreZ0 + dz });
    }
  }
  return tiles;
}

describe('buildings place', () => {
  it('keeps the mesh ground center on the placement point at authored scale', () => {
    const cx = -0.265;
    const cz = 2.235;
    const scale = 1.25;
    const yaw = 0.7;
    const origin = buildingMeshOrigin(10, 20, yaw, scale, cx, cz);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const wx = origin.x + scale * (c * cx + s * cz);
    const wz = origin.z + scale * (-s * cx + c * cz);
    assert.ok(Math.abs(wx - 10) < 1e-6);
    assert.ok(Math.abs(wz - 20) < 1e-6);
  });

  it('PLACE_BUILDING snaps odd footprints to tile centers', () => {
    const w = createWorld(1);
    w.buildings = [];
    const field = buildField(1, { width: 64, height: 64 });
    // Off-center hit; barracks is 3×3 (odd).
    const hitX = 10.7;
    const hitZ = 20.2;
    clearClaim(field, 'barracks', hitX, hitZ);
    seedOwned(w, 'village');
    const expected = snapFloat('barracks', hitX, hitZ);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'barracks',
        tx: fx.fromFloat(hitX),
        ty: fx.fromFloat(hitZ),
        yaw: 0,
      },
    ]);
    assert.equal(w.buildings.length, 2);
    assert.equal(w.buildings[1].type, 'barracks');
    assert.equal(w.buildings[1].owner, 0);
    const ser = serializeBuildings([w.buildings[1]]);
    assert.ok(Math.abs(ser[0].x - expected.x) < 1e-4);
    assert.ok(Math.abs(ser[0].z - expected.z) < 1e-4);
    // Odd snap lands on tile centers (… + 2 mod 4).
    const mod = (v) => ((v % TILE_SIZE_F) + TILE_SIZE_F) % TILE_SIZE_F;
    assert.ok(Math.abs(mod(expected.x) - TILE_SIZE_F / 2) < 1e-4);
    assert.ok(Math.abs(mod(expected.z) - TILE_SIZE_F / 2) < 1e-4);
  });

  it('PLACE_BUILDING snaps even footprints to tile intersections', () => {
    const w = createWorld(11);
    w.buildings = [];
    const field = buildField(11, { width: 64, height: 64 });
    const hitX = 41.3;
    const hitZ = 39.1;
    // Mine is 2×2 (even); farm is 3×3 (odd).
    clearClaim(field, 'mine', hitX, hitZ);
    const expected = snapFloat('mine', hitX, hitZ);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'mine',
        tx: fx.fromFloat(hitX),
        ty: fx.fromFloat(hitZ),
      },
    ]);
    assert.equal(w.buildings.length, 1);
    const ser = serializeBuildings(w.buildings);
    assert.ok(Math.abs(ser[0].x - expected.x) < 1e-4);
    assert.ok(Math.abs(ser[0].z - expected.z) < 1e-4);
    const mod = (v) => ((v % TILE_SIZE_F) + TILE_SIZE_F) % TILE_SIZE_F;
    assert.ok(mod(expected.x) < 1e-4);
    assert.ok(mod(expected.z) < 1e-4);
    const b = buildingFootprintBounds('mine', expected.xFixed, expected.zFixed);
    assert.equal(b.coreW, 2);
    assert.equal(b.coreH, 2);
    assert.equal(footprintTiles('mine', hitX, hitZ).length, 4);
  });

  it('even footprints use the depth half on a rectangular board', () => {
    const width = 80;
    const height = 144;
    buildField(3, { width, height });
    const snapped = snapFloat('mine', 12, -40);
    const b = buildingFootprintBounds('mine', snapped.xFixed, snapped.zFixed);
    const halfX = (width * TILE_SIZE_F) / 2;
    const halfZ = (height * TILE_SIZE_F) / 2;
    const lineX = Math.round((snapped.x + halfX) / TILE_SIZE_F);
    const lineZ = Math.round((snapped.z + halfZ) / TILE_SIZE_F);
    assert.equal(b.coreX0, lineX - 1);
    assert.equal(b.coreZ0, lineZ - 1);
  });

  it('rejects advanced buildings until the required building exists', () => {
    const w = createWorld(4);
    w.buildings = [];
    const field = buildField(4, { width: 64, height: 64 });
    clearClaim(field, 'tower', 32, 32);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'tower',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    assert.equal(w.buildings.length, 0);
    seedOwned(w, 'camp');
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'tower',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    assert.equal(w.buildings.some((b) => b.type === 'tower'), true);
  });

  it('rejects advanced buildings until the required building is finished', () => {
    const w = createWorld(5);
    w.buildings = [];
    const field = buildField(5, { width: 64, height: 64 });
    clearClaim(field, 'barracks', 32, 32);
    w.buildings.push(createBuilding({ owner: 0, type: 'village', x: -80, z: -80, built: 0 }));
    assert.equal(ownerHasBuildingType(w.buildings, 0, 'village'), false);
    assert.equal(ownerMeetsBuildingRequires(w.buildings, 0, 'barracks'), false);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'barracks',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    assert.equal(w.buildings.some((b) => b.type === 'barracks'), false);
    w.buildings[0].built = 1;
    assert.equal(ownerMeetsBuildingRequires(w.buildings, 0, 'barracks'), true);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'barracks',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    assert.equal(w.buildings.some((b) => b.type === 'barracks'), true);
  });

  it('rejects unknown types', () => {
    assert.equal(isPlaceableBuilding('nope'), false);
    assert.equal(isPlaceableBuilding('agora'), false);
    const w = createWorld(2);
    w.buildings = [];
    const field = buildField(2, { width: 64, height: 64 });
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'castle',
        tx: 0,
        ty: 0,
      },
    ]);
    assert.equal(w.buildings.length, 0);
  });

  it('barracks footprint blocks core only (no slow pad)', () => {
    const w = createWorld(3);
    w.buildings = [];
    const field = buildField(3, { width: 64, height: 64 });
    const x = 32;
    const z = 32;
    clearClaim(field, 'barracks', x, z);
    seedOwned(w, 'village');
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'barracks',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    const core = footprintTiles('barracks', x, z);
    assert.equal(core.length, 9);
    for (const { tx, tz } of core) {
      assert.equal(isPassable(field, tx, tz), false, `blocked ${tx},${tz}`);
    }
    const snapped = snapFloat('barracks', x, z);
    const b = buildingFootprintBounds('barracks', snapped.xFixed, snapped.zFixed);
    assert.equal(b.w, 3);
    assert.equal(b.h, 3);
    // Neighbors stay passable and are not structure-slow.
    for (const [dx, dz] of [
      [-1, 0],
      [3, 0],
      [0, -1],
      [0, 3],
    ]) {
      const tx = b.coreX0 + dx;
      const tz = b.coreZ0 + dz;
      assert.equal(isPassable(field, tx, tz), true, `neighbor passable ${tx},${tz}`);
      assert.equal(
        field.structureSlowMask?.[tz * field.width + tx] ?? 0,
        0,
        `neighbor not structure-slow ${tx},${tz}`,
      );
    }
  });

  it('ejects units standing in a newly blocked footprint', () => {
    const w = createWorld(11);
    w.buildings = [];
    const field = buildField(11, { width: 64, height: 64 });
    const x = 32;
    const z = 32;
    clearClaim(field, 'tower', x, z);
    seedOwned(w, 'camp');
    const tiles = footprintTiles('tower', x, z);
    assert.ok(tiles.length >= 1);
    const stand = tiles[0];
    const u = spawn(w, {
      x: tileCenterX(stand.tx),
      y: tileCenterY(stand.tz),
      type: UNIT.WARRIOR,
      owner: 0,
    });
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'tower',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    assert.equal(w.buildings.length, 2);
    assert.equal(w.buildings[1].type, 'tower');
    assert.equal(w.order[u], ORDER.MOVE);
    assert.equal(w.hasTarget[u], 1);
    // Path + a few steps should leave the blocked core.
    planPathBudget(w, field);
    for (let t = 0; t < 40; t++) step(w, field);
    const tx = worldToTile(w.px[u]);
    const tz = worldToTile(w.py[u]);
    assert.equal(isPassable(field, tx, tz), true, `escaped to ${tx},${tz}`);
    assert.equal(
      tiles.some((c) => c.tx === tx && c.tz === tz),
      false,
      'left the footprint',
    );
  });

  it('silo footprint is slow but passable, like a camp', () => {
    const w = createWorld(4);
    w.buildings = [];
    const field = buildField(4, { width: 64, height: 64 });
    const x = 32;
    const z = 32;
    clearClaim(field, 'silo', x, z);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'silo',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    const tiles = footprintTiles('silo', x, z);
    assert.equal(tiles.length, 4);
    for (const { tx, tz } of tiles) {
      assert.equal(isPassable(field, tx, tz), true, `passable ${tx},${tz}`);
      assert.equal(isSlowTile(field, tx, tz), true, `slow ${tx},${tz}`);
      assert.equal(field.structureSlowMask[tz * field.width + tx], 1);
    }
  });

  it('farm footprint is slow but passable', () => {
    const w = createWorld(4);
    w.buildings = [];
    const field = buildField(4, { width: 64, height: 64 });
    const x = 40;
    const z = 40;
    clearClaim(field, 'farm', x, z);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'farm',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    const tiles = footprintTiles('farm', x, z);
    assert.equal(tiles.length, 9);
    for (const { tx, tz } of tiles) {
      assert.equal(isPassable(field, tx, tz), true, `passable ${tx},${tz}`);
      assert.equal(isSlowTile(field, tx, tz), true, `slow ${tx},${tz}`);
      assert.equal(field.structureSlowMask[tz * field.width + tx], 1);
    }
  });

  it('agora footprint is slow', () => {
    const field = buildField(5, { width: 64, height: 64 });
    const x = 20;
    const z = 20;
    clearClaim(field, 'agora', x, z);
    const w = createWorld(5);
    w.agoras = createAgoras([{ owner: 0, x, z }]);
    w.buildings = [];
    applyWorldStructureOccupancy(field, w);
    const tiles = footprintTiles('agora', x, z);
    assert.equal(tiles.length, 16);
    for (const { tx, tz } of tiles) {
      assert.equal(isPassable(field, tx, tz), true);
      assert.equal(isSlowTile(field, tx, tz), true);
    }
  });

  it('fells trees on the pad and leaves a nearby rock', () => {
    const field = buildField(9, { width: 64, height: 64 });
    const x = 40;
    const z = 40;
    clearClaim(field, 'tower', x, z);
    const tiles = footprintTiles('tower', x, z);
    const tree = tiles[0];
    const treeTile = tree.tz * field.width + tree.tx;
    field.sceneryType[treeTile] = SCENERY.TREE;
    field.treeStock[treeTile] = 40;
    const rockTx = tiles[tiles.length - 1].tx + 2;
    const rockTz = tiles[tiles.length - 1].tz;
    const rockTile = rockTz * field.width + rockTx;
    field.sceneryType[rockTile] = SCENERY.ROCK_MOSS;
    field.rockStock[rockTile] = 270;
    const snap = snapFloat('tower', x, z);
    applyStructureOccupancyAt(field, 'tower', snap.xFixed, snap.zFixed, false);
    assert.equal(field.treeStock[treeTile], 0);
    assert.equal(field.sceneryType[rockTile], SCENERY.ROCK_MOSS);
    assert.equal(field.rockStock[rockTile], 270);
  });

  it('rejects place on blocked or structure-slow tiles, allows tree slow', () => {
    const w = createWorld(7);
    w.buildings = [];
    const field = buildField(7, { width: 64, height: 64 });
    const x = 28;
    const z = 28;
    clearClaim(field, 'farm', x, z);
    const tiles = footprintTiles('farm', x, z);
    const farmSnap = snapFloat('farm', x, z);
    field.pass[tiles[0].tz * field.width + tiles[0].tx] = 0;
    assert.equal(
      canPlaceBuildingAt(field, 'farm', farmSnap.xFixed, farmSnap.zFixed),
      false,
    );
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'farm',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    assert.equal(w.buildings.length, 0);

    clearClaim(field, 'barracks', x, z);
    const barracksTiles = footprintTiles('barracks', x, z);
    const barracksSnap = snapFloat('barracks', x, z);
    // Tree / shore yellow alone must NOT block placement.
    field.slowMask[barracksTiles[0].tz * field.width + barracksTiles[0].tx] = 1;
    assert.equal(
      canPlaceBuildingAt(field, 'barracks', barracksSnap.xFixed, barracksSnap.zFixed),
      true,
    );
    // Structure yellow (farm/agora/slow building) does block.
    field.structureSlowMask[barracksTiles[0].tz * field.width + barracksTiles[0].tx] = 1;
    assert.equal(
      canPlaceBuildingAt(field, 'barracks', barracksSnap.xFixed, barracksSnap.zFixed),
      false,
    );
  });

  it('rejects stacking on existing farm slow zone', () => {
    const w = createWorld(8);
    w.buildings = [];
    const field = buildField(8, { width: 64, height: 64 });
    const x = 36;
    const z = 36;
    clearClaim(field, 'farm', x, z);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'farm',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    assert.equal(w.buildings.length, 1);
    const snapped = snapFloat('farm', x, z);
    assert.equal(
      canPlaceBuildingAt(field, 'farm', snapped.xFixed, snapped.zFixed),
      false,
    );
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'farm',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    assert.equal(w.buildings.length, 1);
  });

  it('clears trees under a placed footprint', () => {
    const w = createWorld(9);
    w.buildings = [];
    const field = buildField(9, { width: 64, height: 64 });
    const x = 44;
    const z = 44;
    clearClaim(field, 'farm', x, z);
    const tiles = footprintTiles('farm', x, z);
    for (const { tx, tz } of tiles) {
      const i = tz * field.width + tx;
      field.sceneryType[i] = 1; // TREE
      field.treeStock[i] = 40;
      field.slowMask[i] = 1;
    }
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'farm',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    assert.equal(w.buildings.length, 1);
    for (const { tx, tz } of tiles) {
      const i = tz * field.width + tx;
      assert.equal(field.treeStock[i], 0, `tree cleared ${tx},${tz}`);
      assert.equal(field.sceneryType[i], 0, `scenery cleared ${tx},${tz}`);
      assert.equal(field.structureSlowMask[i], 1);
      assert.equal(field.slowMask[i], 1);
    }
  });

  it('applyStructureOccupancyAt is idempotent', () => {
    const field = buildField(6, { width: 64, height: 64 });
    clearClaim(field, 'church', 24, 24);
    const snapped = snapFloat('church', 24, 24);
    applyStructureOccupancyAt(field, 'church', snapped.xFixed, snapped.zFixed);
    applyStructureOccupancyAt(field, 'church', snapped.xFixed, snapped.zFixed);
    const tiles = footprintTiles('church', 24, 24);
    assert.equal(tiles.length, 9);
    for (const { tx, tz } of tiles) {
      assert.equal(field.pass[tz * field.width + tx], 0);
    }
  });

  it('1×1 and 6×6 centering math is size-agnostic', () => {
    buildField(12, { width: 64, height: 64 });
    BUILDING_FOOTPRINTS.__wall = { w: 1, h: 1, mode: 'block' };
    BUILDING_FOOTPRINTS.__keep = { w: 6, h: 6, mode: 'block' };
    try {
      const mod = (v) => ((v % TILE_SIZE_F) + TILE_SIZE_F) % TILE_SIZE_F;
      const wall = snapFloat('__wall', 12.4, -3.1);
      const wallB = buildingFootprintBounds('__wall', wall.xFixed, wall.zFixed);
      assert.equal(wallB.coreW, 1);
      assert.equal(wallB.coreH, 1);
      assert.ok(Math.abs(mod(wall.x) - TILE_SIZE_F / 2) < 1e-4);

      const keep = snapFloat('__keep', 8.9, 8.1);
      const keepB = buildingFootprintBounds('__keep', keep.xFixed, keep.zFixed);
      assert.equal(keepB.coreW, 6);
      assert.equal(keepB.coreH, 6);
      assert.ok(mod(keep.x) < 1e-4);
      assert.ok(mod(keep.z) < 1e-4);
      // Six tiles centered on the intersection: indices i-3 .. i+2.
      assert.equal(keepB.coreX0 + keepB.coreW / 2, keepB.coreX0 + 3);
      assert.equal(keepB.coreZ0 + keepB.coreH / 2, keepB.coreZ0 + 3);
    } finally {
      delete BUILDING_FOOTPRINTS.__wall;
      delete BUILDING_FOOTPRINTS.__keep;
    }
  });

  it('preview is red when the bank cannot pay, even on a clear tile', () => {
    const field = buildField(12, { width: 64, height: 64 });
    const x = 20;
    const z = 20;
    clearClaim(field, 'lab', x, z);
    const snap = snapFloat('lab', x, z);
    assert.equal(canPlaceBuildingAt(field, 'lab', snap.xFixed, snap.zFixed), true);
    const broke = { wood: 200, stone: 200, mineral: 0, food: 200 };
    const funded = { wood: 200, stone: 200, mineral: 10, food: 200 };
    assert.equal(canPreviewPlaceBuilding(field, 'lab', snap.xFixed, snap.zFixed, broke), false);
    assert.equal(canPreviewPlaceBuilding(field, 'lab', snap.xFixed, snap.zFixed, funded), true);
    const tile = footprintTiles('lab', x, z)[0];
    field.pass[tile.tz * field.width + tile.tx] = 0;
    assert.equal(canPreviewPlaceBuilding(field, 'lab', snap.xFixed, snap.zFixed, funded), false);
  });

  it('rejects agora within half a chunk of the table rim', () => {
    const field = buildField(13, { width: 64, height: 64 });
    const inland = snapFloat('agora', 0, 0);
    clearClaim(field, 'agora', inland.x, inland.z);
    assert.equal(canPlaceBuildingAt(field, 'agora', inland.xFixed, inland.zFixed), true);

    const rim = snapFloat('agora', fx.toFloat(tileCenterX(2)), fx.toFloat(tileCenterY(2)));
    clearClaim(field, 'agora', rim.x, rim.z);
    assert.equal(canPlaceBuildingAt(field, 'agora', rim.xFixed, rim.zFixed), false);
  });
});

describe('getBuildingDisplayName', () => {
  it('names agora and placeables, and falls back to the type id', () => {
    assert.equal(getBuildingDisplayName('agora'), 'Agora');
    assert.equal(getBuildingDisplayName('moonwell'), 'Moon Well');
    assert.equal(getBuildingDisplayName('camp'), 'Camp');
    assert.equal(getBuildingDisplayName('unknown-keep'), 'unknown-keep');
  });
});

describe('menu gate', () => {
  it('locks on missing building requires, then marks unaffordable', () => {
    assert.deepEqual(getBuildingRequires('tower'), ['camp']);
    assert.deepEqual(getBuildingRequires('barracks'), ['village']);
    assert.deepEqual(getBuildingRequires('camp'), []);
    assert.equal(
      menuGateState({ cost: { wood: 30 }, requires: ['camp'], bank: { wood: 200 }, ownedTypes: new Set() }),
      'locked',
    );
    assert.equal(
      menuGateState({ cost: { wood: 30 }, requires: ['camp'], bank: { wood: 5 }, ownedTypes: new Set(['camp']) }),
      'unafford',
    );
    assert.equal(
      menuGateState({ cost: { wood: 30 }, requires: ['camp'], bank: { wood: 40 }, ownedTypes: new Set(['camp']) }),
      'ok',
    );
  });

  it('finished-only ownership ignores construction sites', () => {
    const site = [createBuilding({ owner: 0, type: 'village', x: 0, z: 0, built: 0 })];
    const raised = [createBuilding({ owner: 0, type: 'village', x: 0, z: 0, built: 1 })];
    assert.equal(ownerHasBuildingType(site, 0, 'village'), false);
    assert.equal(ownerHasBuildingType(raised, 0, 'village'), true);
    assert.deepEqual([...ownedFinishedBuildingTypes(site, 0)], []);
    assert.deepEqual([...ownedFinishedBuildingTypes(raised, 0)], ['village']);
  });
});

describe('building rally order', () => {
  it('only production buildings that train units can rally', () => {
    assert.equal(buildingCanRally('camp'), true);
    assert.equal(buildingCanRally('barracks'), true);
    assert.equal(buildingCanRally('lab'), false);
    assert.equal(buildingCanRally('moonwell'), false);
    assert.equal(buildingCanRally('agora'), false);
  });

  it('SET_RALLY stores attack-move and trains walk out on that order', () => {
    const w = createWorld(21);
    w.buildings = [];
    const field = buildField(21, { width: 64, height: 64 });
    const x = 32;
    const z = 32;
    clearClaim(field, 'camp', x, z);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'camp',
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
      },
    ]);
    assert.equal(w.buildings.length, 1);
    finishAllBuildings(w);
    const b = w.buildings[0];
    const rx = fx.fromFloat(fx.toFloat(b.x) + 16);
    const rz = fx.fromFloat(fx.toFloat(b.z) + 16);
    applyCommands(w, field, [
      {
        type: CMD.SET_RALLY,
        playerId: 0,
        buildingIndex: 0,
        tx: rx,
        ty: rz,
        order: ORDER.ATTACK_MOVE,
      },
    ]);
    assert.equal(w.buildings[0].hasRally, 1);
    assert.equal(w.buildings[0].rallyOrder, ORDER.ATTACK_MOVE);
    const ser = serializeBuildings(w.buildings);
    assert.equal(ser[0].rallyOrder, ORDER.ATTACK_MOVE);

    applyCommands(w, field, [
      {
        type: CMD.QUEUE_TRAIN,
        playerId: 0,
        buildingIndex: 0,
        unitKey: 'myco',
      },
    ]);
    for (let i = 0; i < TRAIN_TICKS + 2; i++) buildingProductionSystem(w, field);
    assert.ok(w.count >= 1);
    const spawned = w.count - 1;
    assert.equal(w.order[spawned], ORDER.ATTACK_MOVE);
  });

  it('SET_RALLY without order defaults to force-move', () => {
    const w = createWorld(22);
    w.buildings = [];
    const field = buildField(22, { width: 64, height: 64 });
    clearClaim(field, 'camp', 32, 32);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'camp',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    const b = w.buildings[0];
    applyCommands(w, field, [
      {
        type: CMD.SET_RALLY,
        playerId: 0,
        buildingIndex: 0,
        tx: fx.fromFloat(fx.toFloat(b.x) + 16),
        ty: fx.fromFloat(fx.toFloat(b.z) + 16),
      },
    ]);
    assert.equal(w.buildings[0].rallyOrder, ORDER.MOVE);
  });

  it('SET_RALLY hopFrom plants one extra hop, and a second only with Drayage', () => {
    const w = createWorld(40);
    w.buildings = [];
    const field = buildField(40, { width: 64, height: 64 });
    clearClaim(field, 'camp', 32, 32);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'camp',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    finishAllBuildings(w);
    const b = w.buildings[0];
    const r0x = fx.fromFloat(fx.toFloat(b.x) + 16);
    const r0z = fx.fromFloat(fx.toFloat(b.z));
    const r1x = fx.fromFloat(fx.toFloat(b.x) + 32);
    const r1z = fx.fromFloat(fx.toFloat(b.z));
    const r2x = fx.fromFloat(fx.toFloat(b.x) + 48);
    const r2z = fx.fromFloat(fx.toFloat(b.z));
    applyCommands(w, field, [
      { type: CMD.SET_RALLY, playerId: 0, buildingIndex: 0, tx: r0x, ty: r0z },
      {
        type: CMD.SET_RALLY,
        playerId: 0,
        buildingIndex: 0,
        tx: r1x,
        ty: r1z,
        hopFrom: 0,
        order: ORDER.ATTACK_MOVE,
      },
    ]);
    assert.equal(w.buildings[0].rallyHopCount, 1, 'one extra hop without Drayage');
    assert.equal(w.buildings[0].rallyHop1Order, ORDER.ATTACK_MOVE);
    applyCommands(w, field, [
      {
        type: CMD.SET_RALLY,
        playerId: 0,
        buildingIndex: 0,
        tx: r2x,
        ty: r2z,
        hopFrom: 1,
      },
    ]);
    assert.equal(w.buildings[0].rallyHopCount, 1, 'second hop rejected without Drayage');
    grantTech(w, 0, 'drayage');
    applyCommands(w, field, [
      {
        type: CMD.SET_RALLY,
        playerId: 0,
        buildingIndex: 0,
        tx: r2x,
        ty: r2z,
        hopFrom: 1,
      },
    ]);
    assert.equal(w.buildings[0].rallyHopCount, 2, 'Drayage unlocks the second hop');
    applyCommands(w, field, [
      { type: CMD.SET_RALLY, playerId: 0, buildingIndex: 0, tx: r0x, ty: r0z },
    ]);
    assert.equal(w.buildings[0].rallyHopCount, 0, 're-rally from the building clears hops');
  });

  it('trained units walk extra rally hops after the first flag', () => {
    const w = createWorld(41);
    w.buildings = [];
    const field = buildField(41, { width: 64, height: 64 });
    field.pass.fill(1);
    clearClaim(field, 'camp', 16, 16);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'camp',
        tx: fx.fromFloat(16),
        ty: fx.fromFloat(16),
      },
    ]);
    finishAllBuildings(w);
    const b = w.buildings[0];
    const r0x = fx.fromFloat(fx.toFloat(b.x) + 12);
    const r0z = fx.fromFloat(fx.toFloat(b.z));
    const r1x = fx.fromFloat(fx.toFloat(b.x) + 28);
    const r1z = fx.fromFloat(fx.toFloat(b.z));
    applyCommands(w, field, [
      { type: CMD.SET_RALLY, playerId: 0, buildingIndex: 0, tx: r0x, ty: r0z },
      {
        type: CMD.SET_RALLY,
        playerId: 0,
        buildingIndex: 0,
        tx: r1x,
        ty: r1z,
        hopFrom: 0,
      },
    ]);
    applyCommands(w, field, [
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 0, unitKey: 'myco' },
    ]);
    for (let i = 0; i < TRAIN_TICKS + 2; i++) buildingProductionSystem(w, field);
    const u = w.count - 1;
    assert.ok(u >= 0);
    assert.equal(w.rallyHopCount[u], 1, 'spawn stamps the extra hop');
    let reachedHop = false;
    for (let t = 0; t < 400; t++) {
      step(w, field, []);
      if (fx.dist2(w.px[u], w.py[u], r1x, r1z) < fx.mul(fx.fromFloat(4), fx.fromFloat(4))) {
        reachedHop = true;
        break;
      }
    }
    assert.ok(reachedHop, 'unit walks past the first flag to the extra hop');
  });
});

describe('building production pause', () => {
  function placeCamp(w, field) {
    clearClaim(field, 'camp', 32, 32);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'camp',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    finishAllBuildings(w);
    applyCommands(w, field, [
      {
        type: CMD.QUEUE_TRAIN,
        playerId: 0,
        buildingIndex: 0,
        unitKey: 'myco',
      },
    ]);
  }

  it('PAUSE_TRAIN still cooks, then holds the finished unit until resumed', () => {
    const w = createWorld(23);
    w.buildings = [];
    const field = buildField(23, { width: 64, height: 64 });
    placeCamp(w, field);
    const before = w.count;
    applyCommands(w, field, [
      {
        type: CMD.PAUSE_TRAIN,
        playerId: 0,
        buildingIndex: 0,
        paused: 1,
      },
    ]);
    assert.equal(w.buildings[0].prodPaused, 1);
    assert.equal(serializeBuildings(w.buildings)[0].prodPaused, 1);
    for (let i = 0; i < (TRAIN_TICKS >> 1); i++) buildingProductionSystem(w, field);
    const mid = Number(w.buildings[0].tracks?.[0]?.progress) || 0;
    assert.ok(mid > 0 && mid < 1, 'progress still advances while paused');
    assert.equal(w.count, before);
    for (let i = 0; i < TRAIN_TICKS; i++) buildingProductionSystem(w, field);
    assert.equal(w.count, before, 'finished unit stays inside while paused');
    assert.ok((w.buildings[0].tracks?.[0]?.count | 0) >= 1);
    assert.equal(Number(w.buildings[0].tracks?.[0]?.progress) || 0, 1);
    applyCommands(w, field, [
      {
        type: CMD.PAUSE_TRAIN,
        playerId: 0,
        buildingIndex: 0,
        paused: 0,
      },
    ]);
    assert.equal(w.buildings[0].prodPaused, 0);
    buildingProductionSystem(w, field);
    assert.ok(w.count > before, 'held unit walks out on the resume tick');
  });

  it('CANCEL_TRAIN clears a paused queue', () => {
    const w = createWorld(24);
    w.buildings = [];
    const field = buildField(24, { width: 64, height: 64 });
    placeCamp(w, field);
    applyCommands(w, field, [
      {
        type: CMD.PAUSE_TRAIN,
        playerId: 0,
        buildingIndex: 0,
        paused: 1,
      },
    ]);
    applyCommands(w, field, [
      { type: CMD.CANCEL_TRAIN, playerId: 0, buildingIndex: 0 },
    ]);
    assert.equal(w.buildings[0].tracks.length, 0);
    assert.equal(w.buildings[0].prodPaused, 0);
  });
});

describe('village and workshop menus', () => {
  it('trains engineers and monks at the village, wagons at the workshop', () => {
    assert.deepEqual(BUILDING_MENUS.village.units, ['engineer', 'monk']);
    assert.deepEqual(BUILDING_MENUS.workshop.units, ['wagon', 'siege_wagon']);
    assert.deepEqual(BUILDING_MENUS.factory.units, ['apc', 'tank']);
    assert.deepEqual(BUILDING_MENUS.perch.units, ['dirigible', 'war_balloon']);
    assert.ok(!BUILDING_MENUS.village.units.includes('villager'));
    assert.ok(!BUILDING_MENUS.workshop.units.includes('engineer'));
  });

  it('refuses the tank and war balloon until artillery is researched', () => {
    const factory = getBuildingMenu('factory');
    const perch = getBuildingMenu('perch');
    assert.equal(factory.units.find((u) => u.id === 'tank').tech, 'artillery');
    assert.equal(perch.units.find((u) => u.id === 'war_balloon').tech, 'artillery');
    assert.equal(factory.units.find((u) => u.id === 'apc').tech, null);
    assert.equal(
      menuGateState({
        cost: { wood: 50 },
        tech: 'artillery',
        bank: { wood: 200 },
        researched: new Set(),
      }),
      'locked',
    );
    assert.equal(
      menuGateState({
        cost: { wood: 50 },
        tech: 'artillery',
        bank: { wood: 200 },
        researched: new Set(['artillery']),
      }),
      'ok',
    );

    const w = createWorld(4);
    w.buildings = [];
    const field = buildField(4, { width: 64, height: 64 });
    clearClaim(field, 'factory', 20, 20);
    clearClaim(field, 'perch', 40, 20);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'factory',
        tx: fx.fromFloat(20),
        ty: fx.fromFloat(20),
      },
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'perch',
        tx: fx.fromFloat(40),
        ty: fx.fromFloat(20),
      },
    ]);
    finishAllBuildings(w);
    const wood = getResource(w, 0, 'wood');
    applyCommands(w, field, [
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 0, unitKey: 'tank' },
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 1, unitKey: 'war_balloon' },
    ]);
    assert.equal(w.buildings[0].tracks?.length ?? 0, 0);
    assert.equal(w.buildings[1].tracks?.length ?? 0, 0);
    assert.equal(getResource(w, 0, 'wood'), wood);
    grantTech(w, 0, 'artillery');
    applyCommands(w, field, [
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 0, unitKey: 'tank' },
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 1, unitKey: 'war_balloon' },
    ]);
    assert.equal(w.buildings[0].tracks[0].id, 'tank');
    assert.equal(w.buildings[0].tracks[0].unitType, UNIT.TANK);
    assert.equal(w.buildings[1].tracks[0].id, 'war_balloon');
    assert.equal(w.buildings[1].tracks[0].unitType, UNIT.WAR_BALLOON);
  });

  it('trickles a villager from a completed village and charges the train cost', () => {
    const w = createWorld(25);
    w.buildings = [];
    const field = buildField(25, { width: 64, height: 64 });
    clearClaim(field, 'village', 32, 32);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'village',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    finishAllBuildings(w);
    const before = w.count;
    const foodBefore = getResource(w, 0, 'food');
    const cost = getUnitCost(UNIT.VILLAGER);
    assert.equal(
      w.buildings[0].villageSpawnAcc,
      VILLAGE_FIRST_VILLAGER_ACC,
      'first villager starts 30% done',
    );
    const firstWait = VILLAGE_VILLAGER_TICKS - VILLAGE_FIRST_VILLAGER_ACC;
    for (let i = 0; i < firstWait - 1; i++) buildingProductionSystem(w, field);
    assert.equal(w.count, before, 'no villager before the remaining interval');
    buildingProductionSystem(w, field);
    assert.equal(w.count, before + 1, 'village spawns a villager');
    assert.equal(w.type[before], UNIT.VILLAGER);
    assert.equal(w.owner[before], 0);
    assert.equal(getResource(w, 0, 'food'), foodBefore - (cost.food | 0), 'trickle charges food');
    assert.equal(w.buildings[0].villageSpawnAcc, 0, 'later villagers start from empty');
    for (let i = 0; i < VILLAGE_VILLAGER_TICKS - 1; i++) buildingProductionSystem(w, field);
    assert.equal(w.count, before + 1, 'the next villager takes the full interval');
    buildingProductionSystem(w, field);
    assert.equal(w.count, before + 2, 'the second villager arrives on time');
  });

  it('holds a ready villager until the owner can pay', () => {
    const w = createWorld(28);
    w.buildings = [];
    const field = buildField(28, { width: 64, height: 64 });
    clearClaim(field, 'village', 32, 32);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'village',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    finishAllBuildings(w);
    addResource(w, 0, 'food', -getResource(w, 0, 'food'));
    const before = w.count;
    const firstWait = VILLAGE_VILLAGER_TICKS - VILLAGE_FIRST_VILLAGER_ACC;
    for (let i = 0; i < firstWait; i++) buildingProductionSystem(w, field);
    assert.equal(w.count, before, 'unpaid villager stays in the village');
    assert.equal(getResource(w, 0, 'food'), 0, 'broke trickle spends nothing');
    assert.equal(
      w.buildings[0].villageSpawnAcc,
      VILLAGE_VILLAGER_TICKS * 2,
      'timer sits at the end of the interval',
    );
    assert.equal(villageVillagerProgress(w, w.buildings[0]), 1, 'the villager pad stays full');
    const flash = takeStorageOverflow(w);
    assert.equal(flash?.length, 1);
    assert.equal(flash[0].kind, 'food');
    assert.equal(flash[0].hint, '1');
    assert.equal(flash[0].tone, 'short');
    for (let i = 0; i < 40; i++) buildingProductionSystem(w, field);
    assert.equal(w.count, before, 'waiting does not drop the villager');
    assert.equal(w.buildings[0].villageSpawnAcc, VILLAGE_VILLAGER_TICKS * 2);
    assert.equal(takeStorageOverflow(w), null, 'the short flash does not repeat every tick');
    addResource(w, 0, 'food', getUnitCost(UNIT.VILLAGER).food | 0);
    buildingProductionSystem(w, field);
    assert.equal(w.count, before + 1, 'food releases the waiting villager');
    assert.equal(w.type[before], UNIT.VILLAGER);
    assert.equal(getResource(w, 0, 'food'), 0, 'release spends the villager cost');
    assert.equal(w.buildings[0].villageSpawnAcc, 0, 'the next villager starts from empty');
  });

  it('rejects training villagers or workshop engineers', () => {
    const w = createWorld(26);
    w.buildings = [];
    const field = buildField(26, { width: 64, height: 64 });
    clearClaim(field, 'village', 24, 32);
    clearClaim(field, 'workshop', 40, 32);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'village',
        tx: fx.fromFloat(24),
        ty: fx.fromFloat(32),
      },
    ]);
    finishAllBuildings(w);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'workshop',
        tx: fx.fromFloat(40),
        ty: fx.fromFloat(32),
      },
    ]);
    finishAllBuildings(w);
    applyCommands(w, field, [
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 0, unitKey: 'villager' },
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 0, unitKey: 'engineer' },
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 1, unitKey: 'engineer' },
    ]);
    const village = w.buildings[0];
    const workshop = w.buildings[1];
    assert.equal(village.tracks?.length | 0, 1);
    assert.equal(village.tracks[0].id, 'engineer');
    assert.equal(workshop.tracks?.length | 0, 0);
  });

  it('shows pop on village engineer and monk costs', () => {
    const menu = getBuildingMenu('village');
    assert.equal(menu.units.find((u) => u.id === 'engineer')?.cost.pop, 1);
    assert.equal(menu.units.find((u) => u.id === 'monk')?.cost.pop, 1);
  });

  it('merges mixed-type action menus and keeps units and upgrades grouped', () => {
    const menu = mergeBuildingMenus(['barracks', 'tavern']);
    assert.deepEqual(menu.units.map((u) => u.id), ['warrior', 'archer', 'warlock']);
    assert.deepEqual(menu.upgrades.map((u) => u.id), ['drayage', 'patronage']);
    assert.deepEqual(menu.buildings, []);
    assert.equal(mergeBuildingMenus(['farm']), null);
    const mineMenu = mergeBuildingMenus(['mine']);
    assert.deepEqual(mineMenu.buildings.map((b) => b.id), ['derrick']);
    assert.equal(mineMenu.buildings[0].name, 'Well');
    assert.equal(buildingOffersMenuItem('barracks', 'unit', 'warrior'), true);
    assert.equal(buildingOffersMenuItem('barracks', 'unit', 'warlock'), false);
    assert.equal(buildingOffersMenuItem('tavern', 'upgrade', 'patronage'), true);
    assert.equal(buildingOffersMenuItem('mine', 'building', 'derrick'), true);
    assert.equal(buildingOffersMenuItem('barracks', 'building', 'derrick'), false);
  });

  it('drops upgrades when several buildings share a menu', () => {
    const menu = mergeBuildingMenus(['barracks', 'tavern', 'mine']);
    const shared = actionMenuForSelection(menu, 3);
    assert.deepEqual(shared.units.map((u) => u.id), ['warrior', 'archer', 'warlock']);
    assert.deepEqual(shared.upgrades, []);
    assert.deepEqual(shared.buildings, []);
    assert.equal(actionMenuForSelection(menu, 1), menu);
    assert.equal(actionMenuForSelection(null, 2), null);
  });

  it('caps a combined menu without dropping an entire side', () => {
    const menu = {
      units: [1, 2, 3, 4, 5, 6].map((i) => ({ id: `u${i}` })),
      upgrades: [1, 2, 3, 4].map((i) => ({ id: `g${i}` })),
    };
    const capped = capActionMenu(menu, 8);
    assert.equal(capped.units.length + capped.upgrades.length, 8);
    assert.ok(capped.units.length >= 1);
    assert.ok(capped.upgrades.length >= 1);
    assert.deepEqual(capped.buildings, []);
    const three = capActionMenu({
      units: [1, 2, 3, 4, 5].map((i) => ({ id: `u${i}` })),
      upgrades: [1, 2, 3].map((i) => ({ id: `g${i}` })),
      buildings: [1, 2].map((i) => ({ id: `b${i}` })),
    }, 8);
    assert.equal(three.units.length + three.upgrades.length + three.buildings.length, 8);
    assert.ok(three.units.length >= 1);
    assert.ok(three.upgrades.length >= 1);
    assert.ok(three.buildings.length >= 1);
  });

  it('slows the villager trickle at the soft cap but still trains', () => {
    const w = createWorld(27);
    w.buildings = [];
    const field = buildField(27, { width: 64, height: 64 });
    clearClaim(field, 'village', 32, 32);
    applyCommands(w, field, [
      {
        type: CMD.PLACE_BUILDING,
        playerId: 0,
        buildingType: 'village',
        tx: fx.fromFloat(32),
        ty: fx.fromFloat(32),
      },
    ]);
    finishAllBuildings(w);
    for (let i = 0; i < POP_PER_VILLAGE; i++) {
      spawn(w, { x: 0, y: 0, type: UNIT.VILLAGER, owner: 0 });
    }
    const before = w.count;
    for (let i = 0; i < VILLAGE_VILLAGER_TICKS; i++) buildingProductionSystem(w, field);
    assert.equal(w.count, before, 'over-cap trickle is not full speed');
    for (let i = 0; i < VILLAGE_VILLAGER_TICKS; i++) buildingProductionSystem(w, field);
    assert.equal(w.count, before + 1, 'over-cap trickle still arrives at half speed');
    applyCommands(w, field, [
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 0, unitKey: 'engineer' },
      { type: CMD.QUEUE_TRAIN, playerId: 0, buildingIndex: 0, unitKey: 'monk' },
    ]);
    assert.equal(w.buildings[0].tracks?.length | 0, 2, 'village still trains past the soft cap');
  });

  it('collapses a finished mine into a derrick site, then a well', () => {
    const w = _createWorld(4);
    grantStartingResources(w, 0, { wood: 80, stone: 80, mineral: 0, food: 0 });
    const mine = createBuilding({ owner: 0, type: 'mine', x: 4, z: 8 });
    const spot = { x: mine.x, z: mine.z };
    w.buildings = [mine];
    const cost = getBuildingUpgradeCost('derrick');
    applyCommands(w, null, [{
      type: CMD.UPGRADE_BUILDING,
      playerId: 1,
      buildingIndex: 0,
      upgradeId: 'derrick',
    }]);
    assert.equal(w.buildings[0].type, 'mine', 'another owner cannot upgrade it');
    const site = createBuilding({ owner: 0, type: 'mine', x: 4, z: 8, built: 0 });
    w.buildings = [site];
    applyCommands(w, null, [{
      type: CMD.UPGRADE_BUILDING,
      playerId: 0,
      buildingIndex: 0,
      upgradeId: 'derrick',
    }]);
    assert.equal(w.buildings[0].type, 'mine', 'an unfinished mine stays a mine');

    w.buildings = [mine];
    applyCommands(w, null, [{
      type: CMD.UPGRADE_BUILDING,
      playerId: 0,
      buildingIndex: 0,
      upgradeId: 'derrick',
    }]);
    const derrick = w.buildings[0];
    assert.equal(derrick.type, 'derrick');
    assert.equal(derrick.built, 0);
    assert.equal(derrick.hp, 1);
    assert.equal(derrick.x, spot.x);
    assert.equal(derrick.z, spot.z);
    assert.equal(derrick.morphTicks, 0);
    assert.equal(getResource(w, 0, 'wood'), 80 - cost.wood);
    assert.equal(getResource(w, 0, 'stone'), 80 - cost.stone);

    applyCommands(w, null, [{
      type: CMD.CANCEL_CONSTRUCTION,
      playerId: 0,
      buildingIndex: 0,
    }]);
    assert.equal(derrick.hp, 0);
    assert.equal(getResource(w, 0, 'wood'), 80);
    assert.equal(getResource(w, 0, 'stone'), 80);

    const fresh = createBuilding({ owner: 0, type: 'derrick', x: 0, z: 0, built: 0 });
    fresh.built = 1;
    fresh.hp = fresh.maxHp;
    fresh.morphTicks = 0;
    w.buildings = [fresh];
    tickBuildingMorphs(w);
    assert.equal(fresh.type, 'derrick', 'finishing the site starts the derrick life');
    assert.equal(fresh.morphTicks, DERRICK_LIFE_TICKS - 1);

    const raised = createBuilding({ owner: 0, type: 'derrick', x: 4, z: 8 });
    assert.equal(raised.morphTicks, DERRICK_LIFE_TICKS);
    w.buildings = [raised];
    w.tick = 0;
    for (let i = 0; i < DERRICK_LIFE_TICKS - 1; i++) tickBuildingMorphs(w);
    assert.equal(w.buildings[0].type, 'derrick');
    assert.equal(w.buildings[0].morphTicks, 1);
    tickBuildingMorphs(w);
    const well = w.buildings[0];
    assert.equal(well.type, 'well');
    assert.equal(well.built, 0);
    assert.equal(well.hp, 1);
    assert.equal(well.buildProgress, 0);
    assert.equal(well.buildTime, getBuildTime('well'));
    assert.equal(well.x, spot.x);
    assert.equal(serializeBuildings([well])[0].morphTicks, 0);

    well.built = 1;
    well.hp = getBuildingHp('well');
    const before = getResource(w, 0, 'mineral');
    for (let i = 0; i < WELL_MINERAL_INTERVAL; i++) {
      tickBuildingMorphs(w);
      w.tick++;
    }
    assert.equal(getResource(w, 0, 'mineral'), before + 1);

    const dead = createBuilding({ owner: 0, type: 'derrick', x: 12, z: 0 });
    dead.hp = 0;
    w.buildings = [dead];
    for (let i = 0; i < 3; i++) tickBuildingMorphs(w);
    assert.equal(dead.type, 'derrick', 'a wrecked derrick does not become a well');
  });
});

describe('placement ghost aim', () => {
  it('faces travel direction at the nearest snap; holds yaw when aim is still', () => {
    const prior = snapBuildingYaw(Math.PI / 8);
    assert.equal(buildingPlacementTravelYaw(0, 0, prior), prior);
    assert.equal(buildingPlacementTravelYaw(4, 0, prior), Math.PI / 2);
    assert.equal(buildingPlacementTravelYaw(0, -8, prior), Math.PI);
    assert.equal(buildingPlacementTravelYaw(-3, 0, prior), -Math.PI / 2);
  });

  it('turns one snap step per footprint hop, not the full bearing at once', () => {
    const step = BUILDING_YAW_SNAP;
    assert.equal(buildingPlacementFootprintHopYaw(0, 0, 0), 0);
    assert.equal(snapBuildingYaw(buildingPlacementFootprintHopYaw(8, 0, 0)), snapBuildingYaw(step));
    assert.equal(
      snapBuildingYaw(buildingPlacementFootprintHopYaw(8, 0, step)),
      snapBuildingYaw(step * 2),
    );
    assert.equal(snapBuildingYaw(buildingPlacementFootprintHopYaw(0, -8, 0)), snapBuildingYaw(step));
  });
});

describe('placement facing from the aim', () => {
  it('holds the plot facing in the middle and follows the pointer outward', () => {
    const rest = buildingTileYaw(8, 12, 4);
    assert.equal(buildingAimYaw(8, 12, 8, 12, 4), rest);
    assert.equal(buildingAimYaw(8.4, 12.2, 8, 12, 4), rest);
    assert.equal(buildingAimYaw(11, 12, 8, 12, 4), Math.PI / 2);
    assert.equal(buildingAimYaw(8, 15, 8, 12, 4), 0);
    assert.equal(buildingAimYaw(8, 9, 8, 12, 4), Math.PI);
    assert.equal(buildingAimYaw(5, 12, 8, 12, 4), -Math.PI / 2);
    const steps = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i * Math.PI) / 4);
    assert.ok(steps.includes(rest));

    const y = buildingAimYaw(9.7, 12, 8, 12, 4);
    const toward = Math.atan2(Math.sin(Math.PI / 2 - rest), Math.cos(Math.PI / 2 - rest));
    const moved = Math.atan2(Math.sin(y - rest), Math.cos(y - rest));
    if (Math.abs(toward) > 0.05) {
      assert.ok(moved * toward > 0);
      assert.ok(Math.abs(moved) < Math.abs(toward) - 0.02);
    }
    const dx = 0.85;
    const dz = 0.85;
    const dist = Math.hypot(dx, dz);
    const dead = 4 * 0.3;
    const span = 4 * 0.56 - dead;
    const s = ((dist - dead) / span);
    const ease = s * s * (3 - 2 * s);
    const aim = Math.atan2(dx, dz);
    const sweep = Math.atan2(Math.sin(aim - rest), Math.cos(aim - rest));
    const expected = rest + sweep * ease;
    const got = buildingAimYaw(8 + dx, 12 + dz, 8, 12, 4);
    assert.ok(Math.abs(Math.atan2(Math.sin(got - expected), Math.cos(got - expected))) < 1e-9);
  });

  it('scales the turn band with footprint size', () => {
    assert.equal(buildingAimSpan('camp'), 8);
    assert.equal(buildingAimSpan('village'), 12);
    assert.equal(buildingAimSpan('agora'), 16);
    const band = placementAimBand('village');
    assert.equal(band.yawSnapSteps, 12);
    assert.ok(Math.abs(band.fullRadius - 12 * 0.56) < 1e-6);
  });

  it('yaws from the footprint center and reaches every yaw step at full radius', () => {
    buildField(3, { width: 64, height: 64 });
    for (const type of ['camp', 'village', 'agora']) {
      const snap = snapBuildingWorld(type, fx.fromFloat(24), fx.fromFloat(28));
      const pivot = buildingFootprintCenterWorld(type, snap.x, snap.z);
      const sx = fx.toFloat(snap.x);
      const sz = fx.toFloat(snap.z);
      assert.ok(Math.hypot(pivot.x - sx, pivot.z - sz) < 1e-3, `${type} pivot on snap`);
      const span = buildingAimSpan(type);
      const orbit = span * 0.5 + 1;
      const snaps = new Set();
      for (let deg = 0; deg < 360; deg++) {
        const rad = (deg * Math.PI) / 180;
        const ax = pivot.x + Math.sin(rad) * orbit;
        const az = pivot.z + Math.cos(rad) * orbit;
        snaps.add(snapBuildingYaw(buildingAimYaw(ax, az, pivot.x, pivot.z, span)).toFixed(5));
      }
      assert.equal(snaps.size, placementAimBand(type).yawSnapSteps + 1, type);
    }
  });

  it('gives a 2×2 the whole footprint to turn in, and leaves a 3×3 on its tile', () => {
    assert.deepEqual(holdBuildingSnap('camp', 3, 1, 4, 0, 0, 0), { x: 0, z: 0 });
    assert.deepEqual(holdBuildingSnap('camp', 5, 0, 4, 0, 0, 0), { x: 4, z: 0 });
    assert.deepEqual(holdBuildingSnap('village', 3, 0, 4, 0, 0, 0), { x: 4, z: 0 });
    assert.deepEqual(holdBuildingSnap('camp', 1, 0, 0, 0, null, null), { x: 0, z: 0 });
  });
});
