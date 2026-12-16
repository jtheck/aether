// Shared deterministic damage/death path for melee and projectile impacts.

import { clearPath, queuePath, attackStandPoint } from './path.js';
import { claimEngagement } from './engagement.js';
import { meleeMissesAir } from './attackMode.js';
import { FIRE_TAKEN_DEN, fireTakenNum, getUnitDef, isTransport, UNIT } from './unitTypes.js';
import { isHostile } from './teams.js';
import { storyProtectsOwner } from './storyProtect.js';
import { releaseTransportPickup, unloadPassengers } from './transport.js';
import { onMycoDeath } from './sporeBloom.js';
import { armChaseLeash } from './leash.js';
import { creditDamagedBy, noteWarriorDamage } from './champion.js';
import { noteOwnerKill, noteOwnerLoss } from './ownerStats.js';
import { noteDeathFlee } from './deathFlee.js';

const retaliateStand = { x: 0, y: 0 };

/**
 * @param {object} w
 * @param {number} target
 * @param {number} amount
 * @param {number} [source] attacker entity id (−1 if none)
 */
export function applyDamage(w, target, amount, source = -1) {
  if (target < 0 || target >= w.count || !w.alive[target] || amount <= 0) return false;
  if (storyProtectsOwner(w, w.owner[target])) return false;
  noteWarriorDamage(w, source, target);
  let remain = amount;
  const shield = w.shieldHp?.[target] ?? 0;
  if (shield > 0) {
    if (shield >= remain) {
      w.shieldHp[target] = shield - remain;
      if (w.shieldHp[target] <= 0) {
        w.shieldHp[target] = 0;
        w.shieldTicks[target] = 0;
      }
      if (source >= 0) tryRetaliate(w, target, source);
      return true;
    }
    remain -= shield;
    w.shieldHp[target] = 0;
    w.shieldTicks[target] = 0;
  }
  w.hp[target] -= remain;
  if (w.hp[target] <= 0) {
    const victimOwner = w.owner[target] | 0;
    const killerOwner = source >= 0 && source < w.count ? w.owner[source] | 0 : -1;
    kill(w, target, source);
    if (killerOwner >= 0 && killerOwner !== victimOwner && isHostile(killerOwner, victimOwner)) {
      noteOwnerKill(w, killerOwner);
    }
    return true;
  }
  if (source >= 0) tryRetaliate(w, target, source);
  return true;
}

/**
 * Fire damage. Units with fireTaken below FIRE_TAKEN_DEN keep that fraction
 * and bank the remainder, so a 2-damage ground pulse still adds up on a tank.
 */
export function applyFireDamage(w, target, amount, source = -1) {
  if (amount <= 0 || target < 0 || target >= w.count || !w.alive[target]) return false;
  const num = fireTakenNum(w.type[target]);
  if (num >= FIRE_TAKEN_DEN) return applyDamage(w, target, amount, source);
  if (num <= 0) return false;
  if (storyProtectsOwner(w, w.owner[target])) return false;

  const acc = w.fireTakenAcc;
  const prev = acc ? acc[target] : 0;
  const bank = amount * num + prev;
  const dealt = Math.floor(bank / FIRE_TAKEN_DEN);
  const rem = bank - dealt * FIRE_TAKEN_DEN;
  if (dealt <= 0) {
    if (acc) acc[target] = rem;
    return false;
  }
  if (!applyDamage(w, target, dealt, source)) return false;
  if (acc && w.alive[target]) acc[target] = rem;
  return true;
}

/** Idle / attack-move victims chase the unit that just hurt them. */
function tryRetaliate(w, victim, attacker) {
  if (attacker < 0 || attacker >= w.count || !w.alive[attacker]) return;
  if (!isHostile(w.owner[victim], w.owner[attacker])) return;
  // Too busy staring at frogs.
  if (w.distractCd?.[victim] > 0) return;
  const order = w.order[victim];
  if (order !== w.ORDER.IDLE && order !== w.ORDER.ATTACK_MOVE) return;
  if ((w.leashDrop?.[victim] ?? -1) === attacker) return;
  const def = getUnitDef(w.type[victim]);
  if (def.category !== 'military' && !def.firesOnMove) return;
  if (meleeMissesAir(w.type[victim], w.type[attacker])) return;

  w.targetEntity[victim] = attacker;
  w.order[victim] = w.ORDER.ATTACK;
  armChaseLeash(w, victim);
  claimEngagement(w, victim, attacker);
  const stand = attackStandPoint(w, victim, attacker, retaliateStand);
  queuePath(w, victim, stand.x, stand.y);
}

export function kill(w, i, source = -1) {
  if (i < 0 || i >= w.count || !w.alive[i]) return;
  // Heading for the flee exit. Captured before the target is cleared.
  noteDeathFlee(w, i, source);
  const deathType = w.type[i];
  const deathX = w.px[i];
  const deathY = w.py[i];
  // Spill passengers alive before clearing the hull.
  if (isTransport(w.type[i])) {
    releaseTransportPickup(w, i);
    unloadPassengers(w, i, null, null);
  }
  // Drop out of a living transport's passenger set.
  if (w.carriedBy) w.carriedBy[i] = -1;
  if (w.transportTarget) w.transportTarget[i] = -1;
  if (w.transportWait) w.transportWait[i] = 0;
  w.alive[i] = 0;
  w.order[i] = w.ORDER.IDLE;
  w.targetEntity[i] = -1;
  if (w.targetBuilding) w.targetBuilding[i] = -1;
  if (w.attackFocus) w.attackFocus[i] = 0;
  w.hasTarget[i] = 0;
  w.vx[i] = 0;
  w.vy[i] = 0;
  if (w.shieldHp) w.shieldHp[i] = 0;
  if (w.shieldTicks) w.shieldTicks[i] = 0;
  if (w.locustTicks) w.locustTicks[i] = 0;
  if (w.locustStacks) w.locustStacks[i] = 0;
  if (w.locustHops) w.locustHops[i] = 0;
  if (w.locustAcc) w.locustAcc[i] = 0;
  if (w.fireTakenAcc) w.fireTakenAcc[i] = 0;
  if (w.locustSource) w.locustSource[i] = -1;
  if (w.engagementTarget) w.engagementTarget[i] = -1;
  if (w.engagementSlot) w.engagementSlot[i] = -1;
  if (w.leashActive) w.leashActive[i] = 0;
  if (w.leashDrop) w.leashDrop[i] = -1;
  clearPath(w, i);
  if (deathType === UNIT.MYCO) onMycoDeath(w, deathX, deathY);
  creditDamagedBy(w, i);
  noteOwnerLoss(w, w.owner[i]);
}
