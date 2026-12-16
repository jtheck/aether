// Deterministic individual engagement claims and stand-off geometry.

import * as fx from './fixed.js';
import { namedScaleOf } from './namedUnit.js';
import { effectiveMeleeRange, prefersMeleeStand } from './attackMode.js';
import { ATTACK_DELIVERY, getUnitDef, UNIT_DEFS } from './unitTypes.js';

export const ENGAGEMENT_SLOTS = 16;

// Q16.16 unit-circle directions, hardcoded to avoid runtime trig in the sim.
const DIR_X = new Int32Array([
  65536, 60547, 46341, 25080, 0, -25080, -46341, -60547,
  -65536, -60547, -46341, -25080, 0, 25080, 46341, 60547,
]);
const DIR_Y = new Int32Array([
  0, 25080, 46341, 60547, 65536, 60547, 46341, 25080,
  0, -25080, -46341, -60547, -65536, -60547, -46341, -25080,
]);

const ENGAGE_RADIUS_MUL = fx.fromFloat(0.88);
const TYPE_N = UNIT_DEFS.length;
const MELEE_BODY_CLEAR = new Int32Array(TYPE_N * TYPE_N);
for (let a = 0; a < TYPE_N; a++) {
  const as = UNIT_DEFS[a].size;
  for (let b = 0; b < TYPE_N; b++) {
    const bs = UNIT_DEFS[b].size;
    MELEE_BODY_CLEAR[a * TYPE_N + b] = fx.fromFloat((as * 1 + bs * 1) * 0.35);
  }
}

export function clearEngagement(w, i) {
  w.engagementTarget[i] = -1;
  w.engagementSlot[i] = -1;
}

function chooseFreeSlot(mask, start) {
  for (let offset = 0; offset < ENGAGEMENT_SLOTS; offset++) {
    const slot = (start + offset) & (ENGAGEMENT_SLOTS - 1);
    if ((mask & (1 << slot)) === 0) return slot;
  }
  return start;
}

export function claimEngagement(w, attacker, target) {
  const def = getUnitDef(w.type[attacker]);
  w.targetLoad[target]++;
  if (def.attackDelivery !== ATTACK_DELIVERY.MELEE && !prefersMeleeStand(w, attacker, target, def)) {
    clearEngagement(w, attacker);
    return -1;
  }
  const oldSlot =
    w.engagementTarget[attacker] === target ? w.engagementSlot[attacker] : -1;
  const mask = w.engagementMask[target];
  let slot = oldSlot;
  if (slot < 0 || (mask & (1 << slot)) !== 0) {
    const start = (Math.imul(attacker, 13) + Math.imul(target, 7)) & 15;
    slot = chooseFreeSlot(mask, start);
  }
  w.engagementTarget[attacker] = target;
  w.engagementSlot[attacker] = slot;
  w.engagementMask[target] |= 1 << slot;
  return slot;
}

export function rebuildEngagementClaims(w) {
  w.targetLoad.fill(0, 0, w.count);
  w.engagementMask.fill(0, 0, w.count);
  for (let i = 0; i < w.count; i++) {
    if (!w.alive[i] || w.order[i] !== w.ORDER.ATTACK) {
      clearEngagement(w, i);
      continue;
    }
    const target = w.targetEntity[i];
    if (target < 0 || !w.alive[target]) {
      clearEngagement(w, i);
      continue;
    }
    claimEngagement(w, i, target);
  }
}

export function effectiveAttackRange(w, attacker, target) {
  const def = getUnitDef(w.type[attacker]);
  // Pure melee authors attackRange, not meleeRange. The staff helper returns 0
  // for that, which parked warriors on the target's center and never in range.
  if (def.attackDelivery === ATTACK_DELIVERY.MELEE) {
    const aScale = namedScaleOf(w, attacker);
    const tScale = namedScaleOf(w, target);
    const aType = w.type[attacker] | 0;
    const tType = w.type[target] | 0;
    const bodyClearance = aScale === 1 && tScale === 1
      && aType >= 0 && aType < TYPE_N && tType >= 0 && tType < TYPE_N
      ? MELEE_BODY_CLEAR[aType * TYPE_N + tType]
      : fx.fromFloat((def.size * aScale + getUnitDef(tType).size * tScale) * 0.35);
    return def.attackRange + bodyClearance;
  }
  if (prefersMeleeStand(w, attacker, target, def)) {
    return effectiveMeleeRange(w, attacker, target);
  }
  return def.attackRange;
}

export function engagementPoint(w, attacker, target, out = null) {
  const def = getUnitDef(w.type[attacker]);
  let slot = w.engagementSlot[attacker];
  if (slot < 0) slot = (Math.imul(attacker, 13) + Math.imul(target, 7)) & 15;
  const point = out || { x: 0, y: 0 };

  if (def.attackDelivery === ATTACK_DELIVERY.MELEE || prefersMeleeStand(w, attacker, target, def)) {
    const radius = fx.mul(effectiveAttackRange(w, attacker, target), ENGAGE_RADIUS_MUL);
    point.x = w.px[target] + fx.mul(DIR_X[slot], radius);
    point.y = w.py[target] + fx.mul(DIR_Y[slot], radius);
    return point;
  }

  const dx = w.px[attacker] - w.px[target];
  const dy = w.py[attacker] - w.py[target];
  const dist = fx.len(dx, dy);
  const nx = dist > 0 ? fx.div(dx, dist) : DIR_X[slot];
  const ny = dist > 0 ? fx.div(dy, dist) : DIR_Y[slot];
  point.x = w.px[target] + fx.mul(nx, def.preferredRange);
  point.y = w.py[target] + fx.mul(ny, def.preferredRange);
  return point;
}
