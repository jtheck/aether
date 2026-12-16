// Per-entity path storage + following helpers.

import * as fx from './fixed.js';
import { findPath, lineClear, worldToTile, worldToTileZ, TILE } from './field.js';
import { getUnitDef, isFlyer, unitAvoidsSlow } from './unitTypes.js';
import { ORDER } from './world.js';
import { inMeleeReach, meleeMissesAir } from './attackMode.js';
import { effectiveAttackRange, engagementPoint } from './engagement.js';
import {
  attackBuildingInRange,
  attackBuildingStandPoint,
} from './buildingCombat.js';
import { attackDoorInRange, attackDoorStandPoint, isDoorAlive } from './doorCombat.js';

function liveBuilding(w, bi) {
  const b = w.buildings?.[bi];
  if (!b) return null;
  if (b.hp == null) return b;
  return (b.hp | 0) > 0 ? b : null;
}

export const MAX_WAYPOINTS = 64;
export const MAX_REPATHS = 8;
export const PATH_REQUEST = {
  NONE: 0,
  LOS: 1,
  ASTAR: 2,
};
/** Stored on world.pathSlowAware (0/1/2). Geometric vs cost-aware A*. */
export const PATH_STYLE = {
  GEOMETRIC: 0,
  SLOW_AWARE: 1,
  TREE_SEEK: 2,
};
/** Floor / hard cap when auto-scaling LOS. Never drain a 5k queue in one tick. */
export const LOS_PATH_BUDGET = 256;
export const LOS_PATH_BUDGET_MAX = 1024;
export const ASTAR_PATH_BUDGET = 4;
/** Soft ceiling when auto-scaling A* for mass move backlogs. */
export const ASTAR_PATH_BUDGET_MAX = 128;
const STUCK_MOVE2 = fx.fromFloat(0.01);

/** Waypoint accept: same tile OR within half a tile (v1 TILE²×0.25). */
const WAYPOINT_RADIUS_SQ = fx.mul(fx.mul(TILE, TILE), fx.fromFloat(0.25));
/** Final order completion radius (v1 WalkBehavior arrivalRadius 0.5). */
export const FINAL_ARRIVE = fx.fromFloat(1.2);
export const FINAL_ARRIVE_SQ = fx.mul(FINAL_ARRIVE, FINAL_ARRIVE);

/**
 * Soft gather disk for a multi-unit move. Big enough to cover a relaxed soft-sep
 * pack so a click inside the blob does not yank everyone onto one pixel.
 * Tuning: docs/unit-separation.md
 * @param {number} groupSize
 */
export function groupArriveRadius(groupSize) {
  const n = Math.max(1, groupSize | 0);
  return fx.fromFloat(Math.max(fx.toFloat(FINAL_ARRIVE), 1.4 * Math.sqrt(n)));
}

export function groupArriveRadiusSq(groupSize) {
  const r = groupArriveRadius(groupSize);
  return fx.mul(r, r);
}

export function wpBase(i) {
  return i * MAX_WAYPOINTS;
}

export function clearPath(w, i) {
  w.navWpCount[i] = 0;
  w.navWpIndex[i] = 0;
  w.pathRequest[i] = PATH_REQUEST.NONE;
}

export function attackInRange(w, i) {
  if (w.order[i] !== ORDER.ATTACK) return false;
  if (w.targetEntity[i] >= 0) {
    const t = w.targetEntity[i];
    if (!w.alive[t]) return false;
    if (meleeMissesAir(w.type[i], w.type[t])) return false;
    const def = getUnitDef(w.type[i]);
    const d2 = fx.dist2(w.px[i], w.py[i], w.px[t], w.py[t]);
    if (inMeleeReach(w, i, w.px[t], w.py[t], t)) return true;
    const range = effectiveAttackRange(w, i, t);
    const range2 = fx.mul(range, range);
    if (d2 > range2) return false;
    if (def.minRange > 0) {
      const min2 = fx.mul(def.minRange, def.minRange);
      if (d2 < min2) return false;
    }
    return true;
  }
  const di = w.targetDoor?.[i] ?? -1;
  if (di >= 0) return attackDoorInRange(w, i, w.doors?.[di]);
  const bi = w.targetBuilding?.[i] ?? -1;
  if (bi >= 0) return attackBuildingInRange(w, i, liveBuilding(w, bi));
  return false;
}

/** Stand just inside attack range of a target - avoids dog-piling on its center. */
export function attackStandPoint(w, i, target, out = null) {
  return engagementPoint(w, i, target, out);
}

const _stand = { x: 0, y: 0 };

function pointAt(out, x, y) {
  if (!out) return { x, y };
  out.x = x;
  out.y = y;
  return out;
}

/**
 * @param {object} w
 * @param {number} i
 * @param {number} destX
 * @param {number} destY
 * @param {{ slowAware?: boolean, treeSeek?: boolean }} [opts]
 */
export function queuePath(w, i, destX, destY, opts = null) {
  w.navDestX[i] = destX;
  w.navDestY[i] = destY;
  w.repathCount[i] = 0;
  w.stuckTicks[i] = 0;
  clearPath(w, i);
  let style = PATH_STYLE.GEOMETRIC;
  if (opts?.treeSeek) style = PATH_STYLE.TREE_SEEK;
  else if (opts?.slowAware || unitAvoidsSlow(w.type[i])) style = PATH_STYLE.SLOW_AWARE;
  if (w.pathSlowAware) w.pathSlowAware[i] = style;
  // Cost-aware styles skip LOS (trees are passable but priced).
  w.pathRequest[i] = style === PATH_STYLE.GEOMETRIC ? PATH_REQUEST.LOS : PATH_REQUEST.ASTAR;
}

export function pathStyleOf(w, i) {
  return w.pathSlowAware?.[i] | 0;
}

const PATH_OPTS_SLOW = { slowAware: true };
const PATH_OPTS_TREE = { treeSeek: true };

function findPathOptsForStyle(style) {
  if (style === PATH_STYLE.SLOW_AWARE) return PATH_OPTS_SLOW;
  if (style === PATH_STYLE.TREE_SEEK) return PATH_OPTS_TREE;
  return null;
}

/** One straight-line waypoint if LOS is clear (always for flyers). */
export function tryQuickPath(w, field, i) {
  w.metrics.losAttempts++;
  const destX = w.navDestX[i];
  const destY = w.navDestY[i];
  if (!isFlyer(w.type[i]) && !lineClear(field, w.px[i], w.py[i], destX, destY)) {
    return false;
  }
  setSingleWaypoint(w, i, destX, destY);
  return true;
}

function setSingleWaypoint(w, i, x, y) {
  const base = wpBase(i);
  w.navWx[base] = x;
  w.navWy[base] = y;
  w.navWpCount[i] = 1;
  w.navWpIndex[i] = 0;
  w.pathRequest[i] = PATH_REQUEST.NONE;
}

/**
 * Compute and store a path from entity i to (destX, destY).
 * @param {boolean} [forceAstar] skip LOS shortcut (stuck/exhaustion repath)
 */
export function planPath(w, field, i, destX, destY, forceAstar = false) {
  w.navDestX[i] = destX;
  w.navDestY[i] = destY;
  const style = pathStyleOf(w, i);
  // Air units fly straight - never A* around ground blockers.
  if (isFlyer(w.type[i])) {
    setSingleWaypoint(w, i, destX, destY);
    w.stuckTicks[i] = 0;
    return;
  }
  if (!forceAstar && style === PATH_STYLE.GEOMETRIC && tryQuickPath(w, field, i)) {
    w.stuckTicks[i] = 0;
    return;
  }
  w.metrics.astarSearches++;
  const base = wpBase(i);
  const count = findPath(
    field,
    w.px[i],
    w.py[i],
    destX,
    destY,
    w.navWx.subarray(base, base + MAX_WAYPOINTS),
    w.navWy.subarray(base, base + MAX_WAYPOINTS),
    MAX_WAYPOINTS,
    findPathOptsForStyle(style),
  );
  w.stuckTicks[i] = 0;
  if (count > 0) {
    w.navWpCount[i] = count;
    w.navWpIndex[i] = 0;
    w.pathRequest[i] = PATH_REQUEST.NONE;
    return;
  }
  // No path - hold. Never aim straight through water/blocked tiles.
  clearPath(w, i);
}

/**
 * Spread path work across ticks so mass move orders don't spike CPU.
 * When limits are omitted, LOS drains at up to LOS_PATH_BUDGET_MAX per tick
 * (flat cap). A* still scales with the backlog up to ASTAR_PATH_BUDGET_MAX.
 * Units already slide toward dest while a request is queued.
 * Pass explicit `{ losLimit, astarLimit }` to pin hard caps (tests / determinism).
 */
export function planPathBudget(w, field, opts = {}) {
  let pendingLos = 0;
  let pendingAstar = 0;
  if (opts.losLimit == null || opts.astarLimit == null) {
    for (let i = 0; i < w.count; i++) {
      if (!w.alive[i]) continue;
      const req = w.pathRequest[i];
      if (req === PATH_REQUEST.LOS) pendingLos++;
      else if (req === PATH_REQUEST.ASTAR) pendingAstar++;
    }
  }
  // Flat cap - do not decay with pending/2. That dribbled the last half of a
  // mass order over extra ticks and read as stop-and-go on the stress ring.
  const losLimit = opts.losLimit ?? Math.min(LOS_PATH_BUDGET_MAX, pendingLos);
  const astarLimit = opts.astarLimit ?? Math.min(
    ASTAR_PATH_BUDGET_MAX,
    Math.max(ASTAR_PATH_BUDGET, Math.ceil(pendingAstar / 2)),
  );
  w.pathLosCursor = processPathRequests(
    w,
    field,
    PATH_REQUEST.LOS,
    losLimit,
    w.pathLosCursor,
  );
  w.pathAstarCursor = processPathRequests(
    w,
    field,
    PATH_REQUEST.ASTAR,
    astarLimit,
    w.pathAstarCursor,
  );
}

function processPathRequests(w, field, requestType, limit, cursor) {
  if (w.count === 0 || limit <= 0) return cursor;
  let serviced = 0;
  let scanned = 0;
  let i = cursor % w.count;
  while (serviced < limit && scanned < w.count) {
    const next = i + 1 >= w.count ? 0 : i + 1;
    scanned++;
    if (w.alive[i] && w.pathRequest[i] === requestType && needsPath(w, i)) {
      refreshAttackDestination(w, i);
      if (requestType === PATH_REQUEST.LOS) {
        if (!tryQuickPath(w, field, i)) w.pathRequest[i] = PATH_REQUEST.ASTAR;
      } else {
        planPath(w, field, i, w.navDestX[i], w.navDestY[i], true);
      }
      serviced++;
    } else if (!w.alive[i] || !needsPath(w, i)) {
      w.pathRequest[i] = PATH_REQUEST.NONE;
    }
    i = next;
  }
  return i;
}

function refreshAttackDestination(w, i) {
  if (w.order[i] !== ORDER.ATTACK) return;
  if (w.targetEntity[i] >= 0 && w.alive[w.targetEntity[i]]) {
    const stand = attackStandPoint(w, i, w.targetEntity[i], _stand);
    w.navDestX[i] = stand.x;
    w.navDestY[i] = stand.y;
    return;
  }
  const di = w.targetDoor?.[i] ?? -1;
  const door = di >= 0 ? w.doors?.[di] : null;
  if (isDoorAlive(door)) {
    const stand = attackDoorStandPoint(w, i, door, _stand);
    w.navDestX[i] = stand.x;
    w.navDestY[i] = stand.y;
    return;
  }
  const bi = w.targetBuilding?.[i] ?? -1;
  const b = liveBuilding(w, bi);
  if (!b) return;
  const stand = attackBuildingStandPoint(w, i, b, _stand);
  w.navDestX[i] = stand.x;
  w.navDestY[i] = stand.y;
}

function needsPath(w, i) {
  const order = w.order[i];
  if (order === ORDER.IDLE) return false;
  if (order === ORDER.MOVE || order === ORDER.WANDER || order === ORDER.ATTACK_MOVE) {
    return w.hasTarget[i] !== 0;
  }
  if (order === ORDER.ATTACK) {
    return w.targetEntity[i] >= 0
      || (w.targetBuilding?.[i] ?? -1) >= 0
      || (w.targetDoor?.[i] ?? -1) >= 0;
  }
  if (order === ORDER.REPAIR) return w.targetEntity[i] >= 0;
  if (order === ORDER.GATHER) {
    return w.gatherTile[i] >= 0 || (w.carriedAmt?.[i] | 0) > 0;
  }
  if (order === ORDER.BUILD) return w.buildTarget[i] >= 0;
  return false;
}

export function atFinalDest(w, i) {
  return fx.dist2(w.px[i], w.py[i], w.navDestX[i], w.navDestY[i]) <= FINAL_ARRIVE_SQ;
}

export function waypointReached(w, i) {
  if (w.navWpCount[i] === 0) return false;
  const base = wpBase(i) + w.navWpIndex[i];
  const wx = w.navWx[base];
  const wy = w.navWy[base];
  if (worldToTile(w.px[i]) === worldToTile(wx) && worldToTileZ(w.py[i]) === worldToTileZ(wy)) {
    return true;
  }
  return fx.dist2(w.px[i], w.py[i], wx, wy) <= WAYPOINT_RADIUS_SQ;
}

/** When waypoints are done but still far from click - repath (never charge through water). */
export function onPathExhausted(w, field, i) {
  const remaining2 = fx.dist2(w.px[i], w.py[i], w.navDestX[i], w.navDestY[i]);
  if (remaining2 <= FINAL_ARRIVE_SQ) {
    clearPath(w, i);
    return;
  }
  if (w.repathCount[i] < MAX_REPATHS) {
    w.repathCount[i]++;
    clearPath(w, i);
    w.pathRequest[i] = PATH_REQUEST.ASTAR;
    return;
  }
  // Out of repaths and no LOS - stop. Better than walking into water.
  clearPath(w, i);
}

/** Refresh path if empty - prefer full plan over LOS-only. */
export function ensurePath(w, field, i) {
  if (
    (w.navWpCount[i] === 0 || w.navWpIndex[i] >= w.navWpCount[i]) &&
    w.repathCount[i] < MAX_REPATHS &&
    w.pathRequest[i] === PATH_REQUEST.NONE
  ) {
    w.pathRequest[i] = nextPathRequest(w, i);
  }
}

function nextPathRequest(w, i) {
  if (pathStyleOf(w, i) !== PATH_STYLE.GEOMETRIC || w.stuckTicks[i] > 10) {
    return PATH_REQUEST.ASTAR;
  }
  return PATH_REQUEST.LOS;
}

/** Current movement goal - waypoint or final destination. Returns { x, y } fixed. */
export function movementGoal(w, field, i, out = null) {
  if (w.order[i] === ORDER.ATTACK && w.targetEntity[i] >= 0) {
    const t = w.targetEntity[i];
    if (w.alive[t]) {
      if (attackInRange(w, i)) {
        clearPath(w, i);
        return null;
      }
      const stand = attackStandPoint(w, i, t, _stand);
      w.navDestX[i] = stand.x;
      w.navDestY[i] = stand.y;
      if (w.navWpCount[i] === 0 && w.pathRequest[i] === PATH_REQUEST.NONE) {
        w.pathRequest[i] = nextPathRequest(w, i);
      }
    }
  } else if (w.order[i] === ORDER.ATTACK && (w.targetDoor?.[i] ?? -1) >= 0) {
    const door = w.doors?.[w.targetDoor[i]];
    if (isDoorAlive(door)) {
      if (attackInRange(w, i)) {
        clearPath(w, i);
        return null;
      }
      const stand = attackDoorStandPoint(w, i, door, _stand);
      w.navDestX[i] = stand.x;
      w.navDestY[i] = stand.y;
      if (w.navWpCount[i] === 0 && w.pathRequest[i] === PATH_REQUEST.NONE) {
        w.pathRequest[i] = nextPathRequest(w, i);
      }
    }
  } else if (w.order[i] === ORDER.ATTACK && (w.targetBuilding?.[i] ?? -1) >= 0) {
    const b = liveBuilding(w, w.targetBuilding[i]);
    if (b) {
      if (attackInRange(w, i)) {
        clearPath(w, i);
        return null;
      }
      const stand = attackBuildingStandPoint(w, i, b, _stand);
      w.navDestX[i] = stand.x;
      w.navDestY[i] = stand.y;
      if (w.navWpCount[i] === 0 && w.pathRequest[i] === PATH_REQUEST.NONE) {
        w.pathRequest[i] = nextPathRequest(w, i);
      }
    }
  } else if (needsPath(w, i)) {
    ensurePath(w, field, i);
  }
  if (w.navWpCount[i] === 0) {
    // Path pending - keep marching toward dest so orders don't freeze / stutter
    // while LOS→A* drains. Wall-slide blocks water/walls; A* corrects the route
    // when it lands. (LOS-only provisional used to zero vel on blocked clicks.)
    if (w.pathRequest[i] !== PATH_REQUEST.NONE && needsPath(w, i)) {
      return pointAt(out, w.navDestX[i], w.navDestY[i]);
    }
    return null;
  }
  const idx = w.navWpIndex[i];
  const base = wpBase(i) + idx;
  return pointAt(out, w.navWx[base], w.navWy[base]);
}

export function advanceWaypoint(w, i) {
  if (w.navWpCount[i] === 0) return false;
  if (w.navWpIndex[i] + 1 < w.navWpCount[i]) {
    w.navWpIndex[i]++;
    w.stuckTicks[i] = 0;
    return true;
  }
  return false;
}

/** Stuck detection - same-tick forced A* repath (v1: 30 ticks, cap 5). */
export function checkStuck(w, field, i) {
  const dx = w.px[i] - w.lastPx[i];
  const dy = w.py[i] - w.lastPy[i];
  const moved2 = fx.mul(dx, dx) + fx.mul(dy, dy);
  if (moved2 < STUCK_MOVE2) {
    w.stuckTicks[i]++;
  } else {
    w.stuckTicks[i] = 0;
  }
  w.lastPx[i] = w.px[i];
  w.lastPy[i] = w.py[i];
  if (w.stuckTicks[i] > 30 && w.repathCount[i] < MAX_REPATHS) {
    w.stuckTicks[i] = 0;
    w.repathCount[i]++;
    clearPath(w, i);
    w.pathRequest[i] = PATH_REQUEST.ASTAR;
  }
}
