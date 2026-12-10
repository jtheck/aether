/** World-float slop for flags planted by one shared click. */
const RALLY_SHARE_EPS2 = 0.05 * 0.05;

/**
 * Every visible flag that is the same hop on the same point as `flag`.
 * A multi-select plants one rally per building; those stacks are one flag.
 * @param {{ hop?: number, x: number, z: number } | null | undefined} flag
 * @param {{ hop?: number, x: number, z: number }[] | null | undefined} flags
 */
export function rallyFlagsSharingPoint(flag, flags) {
  if (!flag) return [];
  const hop = flag.hop | 0;
  const out = [];
  const list = flags ?? [];
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if ((f.hop | 0) !== hop) continue;
    const dx = f.x - flag.x;
    const dz = f.z - flag.z;
    if (dx * dx + dz * dz > RALLY_SHARE_EPS2) continue;
    out.push(f);
  }
  return out.length ? out : [flag];
}

/** @param {{ kind: string, index: number, hop?: number }} s */
export function buildingSelKey(s) {
  if (s.kind === 'rally') return `rally:${s.index}:${s.hop | 0}`;
  return `${s.kind}:${s.index}`;
}

/**
 * Shift-add buildings without duplicates, preserving current order.
 * @param {{ kind: string, index: number }[]} current
 * @param {{ kind: string, index: number }[]} extra
 */
export function mergeBuildingSels(current, extra) {
  const seen = new Set(current.map(buildingSelKey));
  const merged = current.slice();
  for (let i = 0; i < extra.length; i++) {
    const s = extra[i];
    const k = buildingSelKey(s);
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(s);
  }
  return merged;
}

/** Canvas-local point inside an axis-aligned drag box. */
export function screenPosInRect(p, minX, maxX, minY, maxY) {
  return !!p && p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
}

/** Closed-path length in the same space as the points. */
export function lassoPathLength(pts) {
  if (!pts || pts.length < 2) return 0;
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}

/** Signed area of a closed loop (Y-down canvas is fine). */
export function lassoSignedArea(pts) {
  if (!pts || pts.length < 3) return 0;
  let a = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a * 0.5;
}

/**
 * Even-odd point-in-polygon. `pts` is an open path; the close edge is implied.
 * @param {{ x: number, y: number } | null | undefined} p
 * @param {{ x: number, y: number }[]} pts
 */
export function screenPosInPoly(p, pts) {
  if (!p || !pts || pts.length < 3) return false;
  let inside = false;
  const n = pts.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const yi = pts[i].y;
    const yj = pts[j].y;
    const xi = pts[i].x;
    const xj = pts[j].x;
    const denom = yj - yi;
    const hit =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (denom === 0 ? 1e-12 : denom) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

/**
 * Corner-to-corner rubber-band stays a box. A scenic loop (long path +
 * real area) becomes a lasso. The hatch rides the outer hull.
 */
export function lassoPrefersLoop(pts) {
  if (!pts || pts.length < 6) return false;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const q = pts[i];
    if (q.x < minX) minX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.x > maxX) maxX = q.x;
    if (q.y > maxY) maxY = q.y;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (!(diag > 8)) return false;
  if (lassoPathLength(pts) < diag * 1.45) return false;
  return Math.abs(lassoSignedArea(pts)) > diag * 12;
}

/** Once a drag breaks out of the rubber-band, it stays a lasso until release. */
export function lassoStaysLoop(latched, pts) {
  return !!latched || lassoPrefersLoop(pts);
}

/** Units win a mixed drag box so boxing an army does not also grab an agora.
 *  Planted rally flags beat their parent building so a box around a flag
 *  can select it to extend the chain.
 */
export function boxSelectWinner(unitHits, buildingHits, flagHits = 0) {
  if (unitHits > 0) return 'units';
  if (flagHits > 0) return 'flags';
  if (buildingHits > 0) return 'buildings';
  return 'none';
}

/**
 * Radial option miss: the hub frames the selected building (world click);
 * ring / pad chrome keeps the menu. Hub wins over chrome because hitAtRay
 * includes the hole so box-select does not start there.
 * @param {{ picked?: boolean, onHub?: boolean, onChrome?: boolean }} h
 * @returns {'pick' | 'hub' | 'chrome' | 'world'}
 */
export function radialClickKind(h) {
  if (h.picked) return 'pick';
  if (h.onHub) return 'hub';
  if (h.onChrome) return 'chrome';
  return 'world';
}

/**
 * Agora pads and action-radial building upgrades both emit kind: 'building'.
 * The open menu decides which one it is - do not let upgrade handling run
 * first or agora clicks no-op when no production building is selected.
 * @param {{ kind?: string, id?: string } | string | null | undefined} picked
 * @param {{ buildRadialOpen?: boolean }} [ctx]
 * @returns {'place' | 'upgradeBuilding' | 'other'}
 */
export function radialBuildingPickAction(picked, ctx = {}) {
  if (!picked) return 'other';
  if (typeof picked === 'string') return 'place';
  if (picked.kind !== 'building') return 'other';
  return ctx.buildRadialOpen ? 'place' : 'upgradeBuilding';
}

/**
 * While ghost-placing, an agora mesh click exits place mode. Hub / chrome
 * only apply if a radial is still claiming hits (rally).
 * @param {'pick' | 'hub' | 'chrome' | 'world'} radialKind
 * @param {{ kind?: string } | null | undefined} buildingHit
 * @returns {'pick' | 'chrome' | 'exit' | 'stay'}
 */
export function placementTapKind(radialKind, buildingHit) {
  if (radialKind === 'pick') return 'pick';
  if (radialKind === 'hub') return 'exit';
  if (radialKind === 'chrome') return 'chrome';
  if (buildingHit?.kind === 'agora') return 'exit';
  return 'stay';
}

/**
 * Pointer-down while a building ghost is up. The press walks the ghost.
 * Facing comes from where the aim sits in the plot, not from the press.
 * @returns {'preview'}
 */
export function placementDownKind() {
  return 'preview';
}

/**
 * Lift while placing. A mouse tap stamps, even when the ray hits the agora
 * under the plot. Touch has no hover: a drag, or the first tap, only sits
 * the ghost, and a later tap places it. A press that started before
 * placement (the agora hold) does not stamp on the way up. A menu option
 * still picks. The hub leaves.
 * @param {{
 *   downKind?: 'preview' | null,
 *   tap?: boolean,
 *   pointerType?: string,
 *   ghostReady?: boolean,
 *   tapKind?: 'pick' | 'chrome' | 'exit' | 'stay',
 *   radialKind?: 'pick' | 'hub' | 'chrome' | 'world',
 * }} s
 * @returns {'confirm' | 'pick' | 'chrome' | 'exit' | 'stay'}
 */
export function placementReleaseKind(s = {}) {
  const tapKind = s.tapKind ?? 'stay';
  if (s.downKind !== 'preview') return 'stay';
  if (tapKind === 'pick' || tapKind === 'chrome') return tapKind;
  if (!s.tap) return 'stay';
  if (tapKind === 'exit' && s.radialKind === 'hub') return 'exit';
  if (s.pointerType === 'touch' && !s.ghostReady) return 'stay';
  return 'confirm';
}

/** CSS pixels above a finger. The plot sits clear of the contact. */
export const TOUCH_PLACE_LIFT_PX = 49;

/**
 * Touch aims above the contact so the finger does not cover the ghost.
 * Mouse, pad, and headset stay on the pointer.
 * @param {number} clientX
 * @param {number} clientY
 * @param {string} [pointerType]
 */
export function touchPlacementPoint(clientX, clientY, pointerType) {
  const x = Number(clientX) || 0;
  const y = Number(clientY) || 0;
  if (pointerType !== 'touch') return { x, y };
  return { x, y: y - TOUCH_PLACE_LIFT_PX };
}

/**
 * Ghost follows aim unless a rotate / confirm press owns it. Touch has no
 * hover - only a live preview drag walks the ghost.
 * @param {{
 *   confirming?: boolean,
 *   rotating?: boolean,
 *   previewDragging?: boolean,
 *   pointerType?: string,
 * } | boolean} [s]
 * @param {boolean} [previewDragging]
 */
export function placementHoverFollowsPointer(s = {}, previewDragging) {
  if (typeof s === 'boolean') {
    return !s || !!previewDragging;
  }
  if (s.confirming || s.rotating) return false;
  if (s.previewDragging) return true;
  return s.pointerType !== 'touch';
}

/**
 * Empty hub around a framed building still counts as that building when the
 * footprint pick misses (yard inside a village ring, etc.).
 * @param {{ picked?: boolean, onHub?: boolean }} h
 * @param {{ kind: string, index: number } | null | undefined} framed
 */
export function radialHubFramedBuilding(h, framed) {
  if (h.picked || !h.onHub) return null;
  return framed ?? null;
}

/**
 * Second tap on the spot that just selected a building. The menu opened on
 * that spot, so the tap still belongs to the building.
 * @param {{ kind?: string, t?: number, x?: number, y?: number } | null | undefined} prev
 * @param {number} t
 * @param {number} x
 * @param {number} y
 * @param {number} doubleMs
 * @param {number} doublePx
 */
export function buildingDoubleTapThroughMenu(prev, t, x, y, doubleMs, doublePx) {
  if (!prev || prev.kind !== 'building') return false;
  if (!(t - prev.t <= doubleMs)) return false;
  const dx = x - prev.x;
  const dy = y - prev.y;
  return dx * dx + dy * dy <= doublePx * doublePx;
}

/**
 * LMB on a foreign unit/building: inspect (collar + HP) when idle;
 * keep attack / a-move when the player already has orderable troops.
 * When order gestures are off (`canIssueOrders` false) the click inspects
 * even with a selection - select/look, do not issue.
 * @param {boolean} hasOwnOrderableSelection
 * @param {boolean} [canIssueOrders]
 */
export function inspectForeignOnClick(hasOwnOrderableSelection, canIssueOrders = true) {
  return !hasOwnOrderableSelection || !canIssueOrders;
}

/**
 * Select / menus / order markers while the sim is paused, a story reel is up,
 * or while watching (spectator / replay). Catch-up and reset stay locked so we
 * don't write into a live ledger.
 * @param {{
 *   role?: string,
 *   localPlayerId?: number,
 *   resetting?: boolean,
 *   replayingCatchUp?: boolean,
 *   watchingReplay?: boolean,
 * }} s
 */
export function canInspectBoard(s = {}) {
  if (s.resetting || s.replayingCatchUp) return false;
  if ((s.role ?? 'player') === 'spectator' || s.watchingReplay) return true;
  if ((s.role ?? 'player') !== 'player') return false;
  if ((s.localPlayerId ?? 0) < 0) return false;
  return true;
}

/**
 * Sim actually takes MOVE / train / place. False while paused, story-driving,
 * spectating, or watching a replay.
 * @param {{
 *   role?: string,
 *   localPlayerId?: number,
 *   resetting?: boolean,
 *   replayingCatchUp?: boolean,
 *   watchingReplay?: boolean,
 *   pauseLockstep?: boolean,
 *   storyDriving?: boolean,
 * }} s
 */
export function canAcceptIssuedCommands(s = {}) {
  if ((s.role ?? 'player') !== 'player') return false;
  if ((s.localPlayerId ?? 0) < 0) return false;
  if (s.watchingReplay) return false;
  return canInspectBoard(s) && !s.pauseLockstep && !s.storyDriving;
}

/**
 * Mobile 2-finger tap leaves build UI instead of force-moving.
 * Rally selections are included - RMB dismissMenus leaves those for force-move.
 * @param {boolean} placing
 * @param {boolean} hasBuildingSelection
 * @param {boolean} radialOpen
 */
export function twoFingerConsumesBuildUi(placing, hasBuildingSelection, radialOpen) {
  return Boolean(placing || hasBuildingSelection || radialOpen);
}

function buildingAlive(b) {
  return !!b && (b.hp == null || (b.hp | 0) > 0);
}

/**
 * Own living placeables of one type. Rally flags are ignored; agora / mixed
 * types / foreign owners return null so the action radial stays closed.
 * @param {{ kind?: string, index?: number }[] | null | undefined} list
 * @param {{ owner?: number, type?: string, hp?: number }[] | null | undefined} buildings
 * @param {number} owner
 * @returns {{ type: string, indices: number[] } | null}
 */
export function sameOwnedBuildingType(list, buildings, owner) {
  /** @type {number[]} */
  const indices = [];
  let type = null;
  for (let i = 0; i < (list?.length ?? 0); i++) {
    const sel = list[i];
    if (sel?.kind === 'rally') continue;
    if (sel?.kind !== 'building') return null;
    const b = buildings?.[sel.index];
    if (!buildingAlive(b) || (b.owner | 0) !== (owner | 0)) return null;
    if (type == null) type = b.type;
    else if (b.type !== type) return null;
    indices.push(sel.index | 0);
  }
  return type != null && indices.length ? { type, indices } : null;
}

/**
 * Own living placeables for one action radial. Mixed types merge; agora is
 * skipped so its build menu never mixes in. Rally flags are ignored.
 * Foreign / dead buildings are skipped rather than rejecting the group.
 * @param {{ kind?: string, index?: number }[] | null | undefined} list
 * @param {{ owner?: number, type?: string, hp?: number }[] | null | undefined} buildings
 * @param {number} owner
 * @returns {{ types: string[], indices: number[] } | null}
 */
export function ownedActionBuildingGroup(list, buildings, owner) {
  /** @type {number[]} */
  const indices = [];
  /** @type {string[]} */
  const types = [];
  const seenIdx = new Set();
  const seenType = new Set();
  for (let i = 0; i < (list?.length ?? 0); i++) {
    const sel = list[i];
    if (sel?.kind === 'rally' || sel?.kind === 'agora') continue;
    if (sel?.kind !== 'building') continue;
    const idx = sel.index | 0;
    if (seenIdx.has(idx)) continue;
    const b = buildings?.[idx];
    if (!buildingAlive(b) || (b.owner | 0) !== (owner | 0)) continue;
    seenIdx.add(idx);
    indices.push(idx);
    const type = b.type;
    if (type != null && !seenType.has(type)) {
      seenType.add(type);
      types.push(type);
    }
  }
  return indices.length ? { types, indices } : null;
}

export function buildingTrackLoad(b) {
  let n = 0;
  for (const t of b?.tracks ?? []) n += t.count | 0;
  return n;
}

export function buildingHasWork(b) {
  for (const t of b?.tracks ?? []) {
    if ((t.count | 0) > 0 || (Number(t.progress) || 0) > 0) return true;
  }
  return false;
}

/** Units of this type sitting on the other buildings: `+3`. */
export function extraQueueBadge(extra) {
  const n = extra | 0;
  return n > 0 ? `+${n}` : '';
}

/**
 * Next train click goes on the least-loaded built site (stable index on ties).
 * @param {number[]} indices
 * @param {{ built?: number, hp?: number, tracks?: { count?: number }[] }[] | null | undefined} buildings
 */
export function pickLeastLoadedIndex(indices, buildings) {
  let best = -1;
  let bestLoad = Infinity;
  for (let k = 0; k < (indices?.length ?? 0); k++) {
    const i = indices[k] | 0;
    const b = buildings?.[i];
    if (!buildingAlive(b) || b.built === 0) continue;
    const load = buildingTrackLoad(b);
    if (load < bestLoad) {
      bestLoad = load;
      best = i;
    }
  }
  return best;
}

export function groupHasUpgradeQueued(indices, buildings, techId) {
  const id = String(techId ?? '');
  if (!id) return false;
  for (let k = 0; k < (indices?.length ?? 0); k++) {
    const b = buildings?.[indices[k]];
    for (const t of b?.tracks ?? []) {
      if (t.kind === 'upgrade' && t.id === id && (t.count | 0) > 0) return true;
    }
  }
  return false;
}

export function pickFirstBuiltIndex(indices, buildings) {
  for (let k = 0; k < (indices?.length ?? 0); k++) {
    const i = indices[k] | 0;
    const b = buildings?.[i];
    if (!buildingAlive(b) || b.built === 0) continue;
    return i;
  }
  return -1;
}

/**
 * Framed building's own queue, plus the same tracks on every other living
 * building of a selected type that this owner has. Selecting one barracks
 * still shows the other barracks in the extra tally.
 * `count` is the framed site. `extra` is the rest.
 * `progress` is the soonest selected site of that track (not unselected extras).
 * @param {number[]} indices
 * @param {{ owner?: number, type?: string, tracks?: { kind?: string, id?: string, count?: number, progress?: number }[], hp?: number }[] | null | undefined} buildings
 * @param {number} [primaryIndex]
 */
export function aggregateBuildingTracks(indices, buildings, primaryIndex = -1) {
  const primary = primaryIndex | 0;
  const selected = new Set();
  /** @type {Set<string>} */
  const types = new Set();
  for (let k = 0; k < (indices?.length ?? 0); k++) {
    const i = indices[k] | 0;
    selected.add(i);
    const t = buildings?.[i]?.type;
    if (t) types.add(t);
  }
  const ownerB = buildings?.[primary] ?? buildings?.[indices?.[0]];
  const owner = ownerB ? (ownerB.owner | 0) : 0;
  const scanAll = primary >= 0;
  /** @type {Record<string, { progress: number, count: number, extra: number }>} */
  const tracks = {};
  const n = buildings?.length ?? 0;
  for (let i = 0; i < n; i++) {
    if (!scanAll && !selected.has(i)) continue;
    const b = buildings[i];
    if (!buildingAlive(b) || (b.owner | 0) !== owner) continue;
    if (scanAll && !selected.has(i) && !types.has(b.type)) continue;
    const isPrimary = primary < 0 || i === primary;
    for (const t of b?.tracks ?? []) {
      if (!t?.id || (t.count | 0) < 1) continue;
      const key = `${t.kind}:${t.id}`;
      const count = t.count | 0;
      const progress = Number(t.progress) || 0;
      const prev = tracks[key];
      const selectedProg = selected.has(i) ? progress : 0;
      if (!prev) {
        tracks[key] = isPrimary
          ? { progress: selectedProg, count, extra: 0 }
          : { progress: selectedProg, count: 0, extra: count };
        continue;
      }
      if (isPrimary) prev.count += count;
      else prev.extra += count;
      if (selectedProg > prev.progress) prev.progress = selectedProg;
    }
  }
  return tracks;
}
