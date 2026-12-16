// FNV-1a-style 32-bit hash over the full simulation state.
//
// In v1 checksums existed to DETECT desync after the fact. Here determinism is
// guaranteed by construction (fixed-point + seeded rng + fixed iteration order),
// so this is a VERIFICATION/debugging tool: two peers should produce the exact
// same checksum every tick. A mismatch means a bug in the sim, not a sync drift
// to paper over.

import { mixKothChecksum } from './kothMeta.js';
import { mixOwnerStats } from './ownerStats.js';
import { mixAgoraChecksum } from './agora.js';
import { mixBuildingChecksum } from './buildings.js';
import { mixTreeChecksum } from './trees.js';
import { mixRockChecksum } from './scenery.js';
import { mixFireZoneChecksum } from './fireZones.js';
import { mixFrogChecksum } from './frogs.js';
import { mixHolyArmorChecksum } from './holyArmor.js';
import { mixSporeGrowthChecksum } from './sporeBloom.js';
import { mixMonkLobChecksum } from './monkKick.js';
import { mixPendingLightningChecksum } from './lightning.js';
import { mixCombatStatusChecksum } from './combatStatus.js';
import { mixTechChecksum } from './tech.js';
import { mixResourceChecksum } from './resources.js';
import { mixFoodUpkeepChecksum } from './foodUpkeep.js';

export function checksum(w, field = null) {
  let h = 0x811c9dc5 | 0;
  const mix = (v) => {
    h ^= v | 0;
    h = Math.imul(h, 0x01000193);
  };

  const n = w.count;
  const alive = w.alive;
  const px = w.px;
  const py = w.py;
  const vx = w.vx;
  const vy = w.vy;
  const faceX = w.faceX;
  const faceY = w.faceY;
  const order = w.order;
  const targetEntity = w.targetEntity;
  const targetBuilding = w.targetBuilding;
  const targetDoor = w.targetDoor;
  const attackFocus = w.attackFocus;
  const leashActive = w.leashActive;
  const leashX = w.leashX;
  const leashY = w.leashY;
  const leashDrop = w.leashDrop;
  const engagementTarget = w.engagementTarget;
  const engagementSlot = w.engagementSlot;
  const targetLoad = w.targetLoad;
  const engagementMask = w.engagementMask;
  const navWpCount = w.navWpCount;
  const navWpIndex = w.navWpIndex;
  const pathRequest = w.pathRequest;
  const pathSlowAware = w.pathSlowAware;
  const rallyHopCount = w.rallyHopCount;
  const rallyHop1X = w.rallyHop1X;
  const rallyHop1Y = w.rallyHop1Y;
  const rallyHop1Order = w.rallyHop1Order;
  const rallyHop2X = w.rallyHop2X;
  const rallyHop2Y = w.rallyHop2Y;
  const rallyHop2Order = w.rallyHop2Order;
  const navDestX = w.navDestX;
  const navDestY = w.navDestY;
  const attackCd = w.attackCd;
  const abilityCd = w.abilityCd;
  const mana = w.mana;
  const manaAcc = w.manaAcc;
  const distractCd = w.distractCd;
  const hp = w.hp;
  const type = w.type;
  const owner = w.owner;
  const named = w.named;
  const bodyScale = w.bodyScale;
  const carriedBy = w.carriedBy;
  const transportTarget = w.transportTarget;
  const transportWait = w.transportWait;
  const gatherTile = w.gatherTile;
  const carriedKind = w.carriedKind;
  const carriedAmt = w.carriedAmt;
  const gatherCd = w.gatherCd;
  const gatherDefensive = w.gatherDefensive;
  const manualHold = w.manualHold;

  mix(w.tick);
  mix(n);
  mix(w.rng.s);
  mix(w.pathLosCursor);
  mix(w.pathAstarCursor);

  for (let i = 0; i < n; i++) {
    mix(alive[i]);
    if (!alive[i]) continue;
    mix(px[i]);
    mix(py[i]);
    mix(vx[i]);
    mix(vy[i]);
    if (faceX) mix(faceX[i]);
    if (faceY) mix(faceY[i]);
    mix(order[i]);
    mix(targetEntity[i]);
    if (targetBuilding) mix(targetBuilding[i]);
    if (targetDoor) mix(targetDoor[i]);
    if (attackFocus) mix(attackFocus[i]);
    if (leashActive) mix(leashActive[i]);
    if (leashX) mix(leashX[i]);
    if (leashY) mix(leashY[i]);
    if (leashDrop) mix(leashDrop[i]);
    mix(engagementTarget[i]);
    mix(engagementSlot[i]);
    mix(targetLoad[i]);
    mix(engagementMask[i]);
    mix(navWpCount[i]);
    mix(navWpIndex[i]);
    mix(pathRequest[i]);
    if (pathSlowAware) mix(pathSlowAware[i]);
    if (rallyHopCount) {
      mix(rallyHopCount[i]);
      mix(rallyHop1X[i]);
      mix(rallyHop1Y[i]);
      mix(rallyHop1Order[i]);
      mix(rallyHop2X[i]);
      mix(rallyHop2Y[i]);
      mix(rallyHop2Order[i]);
    }
    mix(navDestX[i]);
    mix(navDestY[i]);
    mix(attackCd[i]);
    mix(abilityCd[i]);
    if (mana) mix(mana[i]);
    if (manaAcc) mix(manaAcc[i]);
    mix(distractCd[i]);
    mix(hp[i]);
    mix(type[i]);
    mix(owner[i]);
    if (named) mix(named[i]);
    if (bodyScale) mix(bodyScale[i]);
    if (carriedBy) mix(carriedBy[i]);
    if (transportTarget) mix(transportTarget[i]);
    if (transportWait) mix(transportWait[i]);
    if (gatherTile) mix(gatherTile[i]);
    if (carriedKind) mix(carriedKind[i]);
    if (carriedAmt) mix(carriedAmt[i]);
    if (gatherCd) mix(gatherCd[i]);
    if (gatherDefensive) mix(gatherDefensive[i]);
    if (manualHold) mix(manualHold[i]);
  }

  const p = w.projectiles;
  mix(p.activeCount);
  mix(p.freeTop);
  mix(p.highWater);
  mix(p.allocatorHash);
  for (let i = 0; i < p.highWater; i++) {
    mix(p.generation[i]);
    mix(p.alive[i]);
    if (!p.alive[i]) continue;
    mix(p.type[i]);
    mix(p.owner[i]);
    mix(p.source[i]);
    mix(p.target[i]);
    if (p.targetBuilding) mix(p.targetBuilding[i]);
    if (p.targetDoor) mix(p.targetDoor[i]);
    mix(p.px[i]);
    mix(p.py[i]);
    mix(p.vx[i]);
    mix(p.vy[i]);
    mix(p.aimX[i]);
    mix(p.aimY[i]);
    if (p.wanderOx) mix(p.wanderOx[i]);
    if (p.wanderOy) mix(p.wanderOy[i]);
    mix(p.damage[i]);
    if (p.speed) mix(p.speed[i]);
    if (p.power) mix(p.power[i]);
    if (p.launchWait) mix(p.launchWait[i]);
    mix(p.age[i]);
    mix(p.lifetime[i]);
    mix(p.hitCount[i]);
  }
  mix(w.kothMatchOver ?? 0);
  mix(w.matchWinner ?? -1);
  mix(w.agoraOccupyEndsMatch ?? 1);
  mix(w.storyProtect ?? 0);
  h = mixKothChecksum(h, mix, w.koth);
  h = mixOwnerStats(h, mix, w);
  h = mixAgoraChecksum(h, mix, w.agoras);
  h = mixBuildingChecksum(h, mix, w.buildings);
  mixTechChecksum(h, mix, w);
  mixResourceChecksum(h, mix, w);
  mixFoodUpkeepChecksum(h, mix, w);
  if (w.doors) {
    mix(w.doors.length);
    for (let d = 0; d < w.doors.length; d++) {
      const door = w.doors[d];
      mix(door.hp | 0);
      mix(door.open ? 1 : 0);
      mix(door.x | 0);
      mix(door.z | 0);
    }
  }
  if (field) mixTreeChecksum(mix, field);
  if (field) mixRockChecksum(mix, field);
  mixFireZoneChecksum(mix, w);
  mixFrogChecksum(mix, w);
  mixHolyArmorChecksum(mix, w);
  mixCombatStatusChecksum(mix, w);
  mixSporeGrowthChecksum(mix, w);
  mixMonkLobChecksum(mix, w);
  mixPendingLightningChecksum(mix, w);
  if (w.squadId) {
    mix(w.nextSquadId | 0);
    for (let i = 0; i < w.count; i++) {
      if (!w.alive[i]) continue;
      mix(w.squadId[i]);
    }
  }

  return h >>> 0;
}

