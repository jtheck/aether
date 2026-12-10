import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fx from './fixed.js';
import { createWorld } from './world.js';
import { createBuilding } from './buildings.js';
import { addResource, getResource, grantStartingResources } from './resources.js';
import {
  BASE_SLOTS,
  FULL_STACK_BANK,
  MAX_RESOURCE_SLOTS,
  SLOT_AMOUNT,
  SLOT_VIS,
  SILO_ATTACH_DRAYAGE_BONUS_F,
  SILO_ATTACH_RANGE_F,
  addGatherIncome,
  countSiloPairs,
  filledSlotCount,
  overflowCredit,
  bankShortfallHintLabel,
  overflowHintLabel,
  ownerOverflowCap,
  ownerResourceCap,
  ownerSlotCount,
  ownerStorageView,
  siloIsAttached,
  silosAttachedTo,
  liveSiloSources,
  sourcesAttachableAt,
  slotVisual,
  sourcesAttachedToSilo,
  takeStorageOverflow,
  unpairedSiloSource,
} from './storage.js';
import { grantTech } from './tech.js';

function worldWith(buildings) {
  const w = createWorld(1);
  w.buildings = buildings;
  return w;
}

function camp(x, z, extra = {}) {
  return createBuilding({ owner: 0, type: 'camp', x, z, ...extra });
}
function farm(x, z, extra = {}) {
  return createBuilding({ owner: 0, type: 'farm', x, z, ...extra });
}
function mine(x, z, extra = {}) {
  return createBuilding({ owner: 0, type: 'mine', x, z, ...extra });
}
function silo(x, z, extra = {}) {
  return createBuilding({ owner: 0, type: 'silo', x, z, ...extra });
}
function well(x, z, extra = {}) {
  return createBuilding({ owner: 0, type: 'well', x, z, ...extra });
}

describe('silo pairing', () => {
  it('counts a silo next to a camp as one wood pair', () => {
    const buildings = [camp(0, 0), silo(8, 0)];
    assert.equal(countSiloPairs(buildings, 0, 'camp'), 1);
    assert.equal(ownerSlotCount(buildings, 0, 'wood'), BASE_SLOTS + 3);
  });

  it('ignores a silo sitting past attach range', () => {
    const buildings = [camp(0, 0), silo(SILO_ATTACH_RANGE_F + 8, 0)];
    assert.equal(countSiloPairs(buildings, 0, 'camp'), 0);
    assert.equal(ownerSlotCount(buildings, 0, 'wood'), BASE_SLOTS);
  });

  it('needs two farms and two silos for the second food row', () => {
    const one = [farm(0, 0), silo(8, 0), farm(40, 0)];
    assert.equal(countSiloPairs(one, 0, 'farm'), 1);
    assert.equal(ownerSlotCount(one, 0, 'food'), 9);

    const two = [farm(0, 0), silo(8, 0), farm(40, 0), silo(48, 0)];
    assert.equal(countSiloPairs(two, 0, 'farm'), 2);
    assert.equal(ownerSlotCount(two, 0, 'food'), MAX_RESOURCE_SLOTS);
  });

  it('one silo between two farms still counts as one pair', () => {
    const buildings = [farm(0, 0), farm(12, 0), silo(6, 0)];
    assert.equal(countSiloPairs(buildings, 0, 'farm'), 1);
  });

  it('two silos on one farm stay at one pair', () => {
    const buildings = [farm(0, 0), silo(8, 0), silo(0, 8)];
    assert.equal(countSiloPairs(buildings, 0, 'farm'), 1);
    assert.ok(unpairedSiloSource(buildings, 0, 'farm') == null);
  });

  it('stone and mineral share mine pairs', () => {
    const buildings = [mine(0, 0), silo(8, 0)];
    assert.equal(ownerSlotCount(buildings, 0, 'stone'), 9);
    assert.equal(ownerSlotCount(buildings, 0, 'mineral'), 9);
    assert.equal(ownerSlotCount(buildings, 0, 'wood'), BASE_SLOTS);
  });

  it('a silo beside a well unlocks mineral, not stone', () => {
    const buildings = [well(0, 0), silo(8, 0)];
    assert.equal(siloIsAttached(buildings, buildings[1]), true);
    assert.equal(ownerSlotCount(buildings, 0, 'mineral'), 9);
    assert.equal(ownerSlotCount(buildings, 0, 'stone'), BASE_SLOTS);
    assert.equal(ownerSlotCount(buildings, 0, 'wood'), BASE_SLOTS);
  });

  it('ignores an unfinished well', () => {
    const buildings = [well(0, 0, { built: 0 }), silo(8, 0)];
    assert.equal(siloIsAttached(buildings, buildings[1]), false);
    assert.equal(ownerSlotCount(buildings, 0, 'mineral'), BASE_SLOTS);
  });

  it('one silo between a mine and a well is a single mineral pair', () => {
    const buildings = [mine(0, 0), well(12, 0), silo(6, 0)];
    assert.equal(countSiloPairs(buildings, 0, ['mine', 'well']), 1);
    assert.equal(ownerSlotCount(buildings, 0, 'mineral'), 9);
    assert.equal(ownerSlotCount(buildings, 0, 'stone'), 9);
    assert.ok(unpairedSiloSource(buildings, 0, ['mine', 'well']));
  });

  it('a mine pair and a well pair fill the mineral bank', () => {
    const buildings = [mine(0, 0), silo(8, 0), well(40, 0), silo(48, 0)];
    assert.equal(ownerSlotCount(buildings, 0, 'mineral'), MAX_RESOURCE_SLOTS);
    assert.equal(ownerSlotCount(buildings, 0, 'stone'), 9);
  });

  it('attaches a camp placed beside a silo that is already standing', () => {
    const buildings = [silo(0, 0), camp(8, 0)];
    assert.equal(siloIsAttached(buildings, buildings[0]), true);
    assert.equal(countSiloPairs(buildings, 0, 'camp'), 1);
    assert.equal(ownerSlotCount(buildings, 0, 'wood'), BASE_SLOTS + 3);
  });

  it('skips unbuilt silos and wrecks', () => {
    const buildings = [
      farm(0, 0),
      silo(8, 0, { built: 0 }),
      silo(0, 8, { hp: 0 }),
    ];
    assert.equal(countSiloPairs(buildings, 0, 'farm'), 0);
  });

  it('does not pair another owner\'s silo', () => {
    const buildings = [
      camp(0, 0),
      createBuilding({ owner: 1, type: 'silo', x: 8, z: 0 }),
    ];
    assert.equal(countSiloPairs(buildings, 0, 'camp'), 0);
  });

  it('lists every in-range silo as attached, even a second on one source', () => {
    const buildings = [farm(0, 0), silo(8, 0), silo(0, 8)];
    const attached = silosAttachedTo(buildings, buildings[0]);
    assert.equal(attached.length, 2);
    assert.ok(siloIsAttached(buildings, buildings[1]));
    assert.equal(sourcesAttachedToSilo(buildings, buildings[1])[0], buildings[0]);
  });

  it('does not treat a distant silo as attached', () => {
    const buildings = [camp(0, 0), silo(SILO_ATTACH_RANGE_F + 8, 0)];
    assert.equal(silosAttachedTo(buildings, buildings[0]).length, 0);
    assert.equal(siloIsAttached(buildings, buildings[1]), false);
  });

  it('drayage links a silo one tile farther', () => {
    const gap = SILO_ATTACH_RANGE_F + SILO_ATTACH_DRAYAGE_BONUS_F;
    const buildings = [camp(0, 0), silo(gap, 0)];
    assert.equal(countSiloPairs(buildings, 0, 'camp'), 0);
    assert.equal(siloIsAttached(buildings, buildings[1]), false);
    const w = worldWith(buildings);
    grantTech(w, 0, 'drayage');
    assert.equal(countSiloPairs(buildings, 0, 'camp', 'fixed', w), 1);
    assert.equal(siloIsAttached(buildings, buildings[1], 'fixed', w), true);
    assert.equal(ownerSlotCount(buildings, 0, 'wood', 'fixed', w), BASE_SLOTS + 3);
    const past = [camp(0, 0), silo(gap + SILO_ATTACH_DRAYAGE_BONUS_F, 0)];
    assert.equal(siloIsAttached(past, past[1], 'fixed', w), false);
  });

  it('lists every live source a ghost silo can attach to', () => {
    const ghostX = 8;
    const farX = ghostX + SILO_ATTACH_RANGE_F + 8;
    const buildings = [camp(0, 0), farm(farX, 0), mine(0, 8), well(8, 8)];
    const near = sourcesAttachableAt(buildings, 0, fx.fromFloat(ghostX), 0);
    assert.equal(near.length, 3);
    assert.deepEqual(near.map((b) => b.type).sort(), ['camp', 'mine', 'well']);
    assert.equal(sourcesAttachableAt(buildings, 0, fx.fromFloat(farX), 0).length, 1);
    assert.equal(sourcesAttachableAt(buildings, 0, fx.fromFloat(farX + SILO_ATTACH_RANGE_F + 8), 0).length, 0);
  });

  it('skips unfinished, wrecked, and foreign sources', () => {
    const buildings = [
      camp(0, 0, { built: 0 }),
      farm(0, 0, { hp: 0 }),
      createBuilding({ owner: 1, type: 'mine', x: 0, z: 0 }),
    ];
    assert.equal(liveSiloSources(buildings, 0).length, 0);
    assert.equal(sourcesAttachableAt(buildings, 0, 0, 0).length, 0);
  });
});

describe('overflow credit', () => {
  it('averages 25% over a den of ticks', () => {
    let sum = 0;
    for (let t = 0; t < 4; t++) sum += overflowCredit(10, t);
    assert.equal(sum, 10);
    let bites = 0;
    for (let t = 0; t < 4; t++) bites += overflowCredit(2, t);
    assert.equal(bites, 2);
  });

  it('cuts gather income once the unlocked cap is full', () => {
    const w = worldWith([]);
    grantStartingResources(w, 0, { wood: 0, stone: 0, mineral: 0, food: 0 });
    const cap = ownerResourceCap(w.buildings, 0, 'wood');
    addResource(w, 0, 'wood', cap);
    w.tick = 0;
    const got = addGatherIncome(w, 0, 'wood', 10);
    assert.equal(got, overflowCredit(10, 0));
    assert.equal(getResource(w, 0, 'wood'), cap + got);
  });

  it('banks in full under the cap, then 25% of the spill', () => {
    const w = worldWith([]);
    grantStartingResources(w, 0, { wood: 0, stone: 0, mineral: 0, food: 0 });
    const cap = ownerResourceCap(w.buildings, 0, 'wood');
    addResource(w, 0, 'wood', cap - 4);
    w.tick = 1;
    const got = addGatherIncome(w, 0, 'wood', 10);
    assert.equal(got, 4 + overflowCredit(6, 1));
  });

  it('refunds still use addResource and ignore the cap', () => {
    const w = worldWith([]);
    const cap = ownerResourceCap(w.buildings, 0, 'wood');
    addResource(w, 0, 'wood', cap + 80);
    assert.equal(getResource(w, 0, 'wood'), cap + 80);
  });

  it('a silo pair raises the wood cap', () => {
    const bare = worldWith([camp(0, 0)]);
    const paired = worldWith([camp(0, 0), silo(8, 0)]);
    assert.equal(ownerResourceCap(bare.buildings, 0, 'wood'), BASE_SLOTS * SLOT_AMOUNT.wood);
    assert.equal(ownerResourceCap(paired.buildings, 0, 'wood'), 9 * SLOT_AMOUNT.wood);
  });
});

describe('slot fill and blink', () => {
  it('shows an icon as soon as that slot has any stock', () => {
    assert.equal(filledSlotCount(0, 6, 'wood'), 0);
    assert.equal(filledSlotCount(1, 6, 'wood'), 1);
    assert.equal(filledSlotCount(20, 6, 'wood'), 1);
    assert.equal(filledSlotCount(21, 6, 'wood'), 2);
    assert.equal(filledSlotCount(200, 6, 'wood'), 6);
  });

  it('names 7 then a as the next locked slot', () => {
    assert.equal(overflowHintLabel(6), '7');
    assert.equal(overflowHintLabel(9), 'a');
    assert.equal(overflowHintLabel(12), null);
    assert.equal(slotVisual(0, 6, 6, true), SLOT_VIS.ON);
    assert.equal(slotVisual(6, 6, 6, true), SLOT_VIS.OFF);
  });

  it('picks the stack being filled for a bank shortfall flash', () => {
    assert.equal(bankShortfallHintLabel(0, 6, 'food'), '1');
    assert.equal(bankShortfallHintLabel(14, 6, 'food'), '1');
    assert.equal(bankShortfallHintLabel(21, 6, 'food'), '2');
  });

  it('notes a wasted haul return, not an in-place bite', () => {
    const w = worldWith([]);
    grantStartingResources(w, 0, { wood: 0, stone: 0, mineral: 0, food: 0 });
    addResource(w, 0, 'wood', ownerResourceCap(w.buildings, 0, 'wood'));
    w.tick = 0;
    addGatherIncome(w, 0, 'wood', 10, true);
    const ev = takeStorageOverflow(w);
    assert.equal(ev?.length, 1);
    assert.equal(ev[0].kind, 'wood');
    assert.equal(ev[0].hint, '7');
    addGatherIncome(w, 0, 'wood', 10, false);
    assert.equal(takeStorageOverflow(w), null);
  });

  it('notes overflow with no slot hint once every slot is unlocked', () => {
    const w = worldWith([
      farm(0, 0),
      silo(8, 0),
      farm(40, 0),
      silo(48, 0),
    ]);
    grantStartingResources(w, 0, { wood: 0, stone: 0, mineral: 0, food: 0 });
    addResource(w, 0, 'food', ownerResourceCap(w.buildings, 0, 'food'));
    w.tick = 0;
    addGatherIncome(w, 0, 'food', 10, true);
    const ev = takeStorageOverflow(w);
    assert.equal(ev?.length, 1);
    assert.equal(ev[0].kind, 'food');
    assert.equal(ev[0].hint, null);
  });
});

describe('scribes overflow line', () => {
  it('doubles the tax line without unlocking slots', () => {
    const w = worldWith([]);
    const cap = ownerResourceCap(w.buildings, 0, 'wood');
    assert.equal(ownerOverflowCap(w, 0, 'wood'), cap);
    assert.equal(grantTech(w, 0, 'scribes'), true);
    assert.equal(ownerOverflowCap(w, 0, 'wood'), cap * 2);
    assert.equal(ownerSlotCount(w.buildings, 0, 'wood'), BASE_SLOTS);
    assert.equal(ownerResourceCap(w.buildings, 0, 'wood'), cap);
    const view = ownerStorageView(w.buildings, 0, { wood: cap + 10 }, 'fixed');
    assert.equal(view.wood.slots, BASE_SLOTS);
    assert.equal(view.wood.cap, cap);
    assert.equal(view.wood.filled, BASE_SLOTS);
  });

  it('banks a full load once the icons are full', () => {
    const w = worldWith([]);
    grantStartingResources(w, 0, { wood: 0, stone: 0, mineral: 0, food: 0 });
    grantTech(w, 0, 'scribes');
    const cap = ownerResourceCap(w.buildings, 0, 'wood');
    addResource(w, 0, 'wood', cap);
    w.tick = 0;
    assert.equal(addGatherIncome(w, 0, 'wood', 10, true), 10);
    assert.equal(getResource(w, 0, 'wood'), cap + 10);
    assert.equal(takeStorageOverflow(w), null);
  });

  it('taxes and flashes only past the doubled line', () => {
    const w = worldWith([]);
    grantStartingResources(w, 0, { wood: 0, stone: 0, mineral: 0, food: 0 });
    grantTech(w, 0, 'scribes');
    const tax = ownerOverflowCap(w, 0, 'wood');
    addResource(w, 0, 'wood', tax);
    w.tick = 0;
    const got = addGatherIncome(w, 0, 'wood', 10, true);
    assert.equal(got, overflowCredit(10, 0));
    const ev = takeStorageOverflow(w);
    assert.equal(ev?.length, 1);
    assert.equal(ev[0].hint, '7');
  });

  it('still stacks with a silo pair', () => {
    const w = worldWith([camp(0, 0), silo(8, 0)]);
    grantTech(w, 0, 'scribes');
    const slots = ownerResourceCap(w.buildings, 0, 'wood');
    assert.equal(slots, 9 * SLOT_AMOUNT.wood);
    assert.equal(ownerOverflowCap(w, 0, 'wood'), slots * 2);
  });
});

describe('KOTH free silo cap', () => {
  it('unlocks every icon without a silo pair', () => {
    const w = worldWith([]);
    w.koth = { kingOwner: 0 };
    assert.equal(ownerSlotCount(w.buildings, 0, 'wood', 'fixed', w), MAX_RESOURCE_SLOTS);
    assert.equal(ownerResourceCap(w.buildings, 0, 'wood', 'fixed', w), FULL_STACK_BANK.wood);
    assert.equal(ownerOverflowCap(w, 0, 'wood'), FULL_STACK_BANK.wood);
    const view = ownerStorageView(w.buildings, 0, { food: FULL_STACK_BANK.food }, 'fixed', w);
    assert.equal(view.food.slots, MAX_RESOURCE_SLOTS);
    assert.equal(view.food.filled, MAX_RESOURCE_SLOTS);
    assert.equal(view.food.hint, null);
  });

  it('banks a haul in full past the old 6-icon line', () => {
    const w = worldWith([]);
    w.koth = { kingOwner: 0 };
    grantStartingResources(w, 0, { wood: 0, stone: 0, mineral: 0, food: 0 });
    addResource(w, 0, 'wood', BASE_SLOTS * SLOT_AMOUNT.wood);
    w.tick = 0;
    assert.equal(addGatherIncome(w, 0, 'wood', 10, true), 10);
    assert.equal(getResource(w, 0, 'wood'), BASE_SLOTS * SLOT_AMOUNT.wood + 10);
    assert.equal(takeStorageOverflow(w), null);
  });
});
