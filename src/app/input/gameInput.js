// Selection + orders (LMB). Camera pan / force-move on RMB via pointerHub.
// Touch later synthesizes into the hub; gamepad LB/RB orders, LT/RT paint-select,
// B / D-pad Left cast and cancel, D-pad Up is the red group (home agora), Right / Down + Y/X/A
// are the other control groups. Placement is the
// same loop on every device: aim walks the ghost; facing updates on footprint
// hops only (BUILDING_YAW_SNAP steps, smoothed mesh). Mouse tap,
// pad A, and LB / RB stamp.
// Touch sits the ghost on a drag or the first tap, then a later tap places
// it. B / back / agora hub leaves. After a stamp the type stays so you can
// plant more.

import * as fx from '../../sim/fixed.js';
import { CMD } from '../../sim/commands.js';
import { classifyCastSelection, COMBO, canAffordAgoraFound } from '../../sim/combos.js';
import {
  BUILDING_YAW_SNAP,
  buildingPlacementFootprintHopYaw,
  snapBuildingYaw,
  snapBuildingWorld,
  holdBuildingSnap,
  BUILDING_FOOTPRINTS,
  buildingCanRally,
  isBuildingAlive,
  isRallyBeyondBuilding,
  isRallyBeyondPoint,
  listRallyFlags,
  RALLY_EXTRA_HOP_MAX,
} from '../../sim/buildings.js';
import {
  CONTROL_GROUP_RED,
  CONTROL_GROUP_COUNT,
  CONTROL_GROUP_HOLD_MS,
  addUnitsToControlGroup,
  assignControlGroup,
  controlGroupFilled,
  controlGroupIdFromCode,
  createEmptyControlGroups,
  firstOwnedAgoraIndex,
  isControlGroupDoubleTap,
  livingControlGroup,
} from './controlGroups.js';
import { MAX_ENTITIES, ORDER } from '../../sim/world.js';
import { isMechanical, isTransport, UNIT, getUnitDef, isVillagerLine, unitAttacksBuildings } from '../../sim/unitTypes.js';
import { namedScaleOf } from '../../sim/namedUnit.js';
import { isHostile } from '../../sim/teams.js';
import { canRideTransport, passengerCount, assignNearestRidersToTransport, assignTransportsToRiders, listPassengers, listPickupCandidates, transportCapacityOf } from '../../sim/transport.js';
import { playVillagerMove } from '../audio.js';
import { TILE_SIZE_F } from '../../sim/field.js';
import { siloIsAttached } from '../../sim/storage.js';
import { SCENERY, rockFootprintRadiusForStock } from '../../sim/scenery.js';
import { USE_GPU_PICK } from '../../render/pickMode.js';
import { inputLatency } from '../inputLatency.js';
import {
  boxSelectWinner,
  rallyFlagsSharingPoint,
  inspectForeignOnClick,
  lassoStaysLoop,
  mergeBuildingSels,
  placementDownKind,
  placementHoverFollowsPointer,
  placementReleaseKind,
  placementTapKind,
  touchPlacementPoint,
  buildingDoubleTapThroughMenu,
  radialClickKind,
  radialHubFramedBuilding,
  screenPosInPoly,
  screenPosInRect,
  twoFingerConsumesBuildUi,
} from './buildingSelect.js';
import {
  appendBrushStamps,
  brushOuterLoop,
  brushRadiusTarget,
  brushViewStamps,
  lassoOuterLoop,
  stepBrushRadius,
} from './gamepadLasso.js';
import { projectWorldToCanvas } from '../../render/screenProject.js';
import { pickGatherNodeOnRay, rayHitYawBox, rayTToPoint } from './gatherPick.js';
import { DRAG_THRESHOLD_PX } from './dragThreshold.js';
import { createQueueHoldTimer, unitQueueKey } from './queueHold.js';

/** Footprint box height - tall enough for a tower, not a circumcircle. */
const BUILDING_PICK_HEIGHT = 10;
/** Slight pad so a click on the eaves still counts. */
const BUILDING_PICK_HALO = 0.35;
/** Click volume for a planted rally flag. */
const RALLY_FLAG_PICK_R = 2.8;
const RALLY_FLAG_PICK_H = 5.2;
/** Reused empty hit list - never mutate. */
const EMPTY_HITS = Object.freeze([]);

export { DRAG_THRESHOLD_PX };
/** Sentinel so a trigger drag does not collide with a live mouse pointerId. */
const PAD_SELECT_PTR = -2;
/** Squeeze past this and a still aim paints the disk instead of a point click. */
const BRUSH_PAINT_PRESSURE = 0.12;
const LASSO_SAMPLE_PX = 10;
const LASSO_MAX_PTS = 80;
/** Manual double-tap window - PointerEvent.detail is not a click count. */
const DOUBLE_MS = 350;
const DOUBLE_PX = 14;
/** Tap+hold on ground with selection → primary ability cast. */
export const ABILITY_HOLD_MS = 400;

/**
 * @param {object} opts
 * @param {HTMLCanvasElement} opts.canvas
 * @param {object} opts.renderer
 * @param {object|(() => object)} opts.world
 * @param {Uint8Array} opts.selected
 * @param {number} opts.localPlayerId
 * @param {(i: number, out: {x:number,y:number,z:number}) => {x:number,y:number,z:number}} opts.getUnitWorldPos
 * @param {(cmd: object) => void} opts.enqueueCommand
 * @param {() => void} [opts.onSelectionChanged]
 * @param {(x: number, z: number, y?: number, cmdType?: number, tile?: number, extra?: { arrow?: number }) => void} [opts.onOrder]
 * @param {(x: number, z: number, y?: number) => void} [opts.onAbilityHold]
 * @param {() => boolean} [opts.canInteract]
 * @param {() => boolean} [opts.canIssueCommands] - when false, select/inspect only (no order markers)
 * @param {() => { owner: number, x: number, z: number }[]} [opts.getAgoras]
 * @param {() => { owner: number, type: string, x: number, z: number, yaw?: number }[]} [opts.getBuildings]
 * @param {(sel: { kind: 'agora' | 'building', index: number } | null, ptr?: { clientX: number, clientY: number }, all?: { kind: 'agora' | 'building', index: number }[]) => void} [opts.onBuildingSelected]
 * @param {() => string | null} [opts.getPlacingType]
 * @param {(buildingType: string | null) => void} [opts.setPlacingType]
 * @param {() => { wood?: number, stone?: number, mineral?: number, food?: number }} [opts.getOwnerBank]
 * @param {(type: string, entities: number[]) => void} [opts.onComboPlacement]
 * @param {(x: number, z: number, yaw?: number) => { x: number, z: number, valid?: boolean } | null | void} [opts.onPlacementMove]
 * @param {(x: number, z: number, yaw?: number) => boolean | void} [opts.onPlacementConfirm]
 * @param {(parked: boolean) => void} [opts.onPlacementParked]
 * @param {() => void} [opts.onPlacementCancel]
 * @param {() => boolean} [opts.isPlacingRally]
 * @param {(x: number, z: number) => void} [opts.onRallyMove]
 * @param {(x: number, z: number) => void} [opts.onRallyConfirm]
 * @param {() => void} [opts.onRallyCancel]
 * @param {(armed: boolean) => void} [opts.onBuildingWaypoint] - second select of a production building
 * @param {() => number} [opts.rallyHopCap] - extra hops after the first flag (Drayage adds one)
 * @param {() => void} [opts.clearRallyPlacement]
 * @param {() => number} [opts.getPlacementYaw]
 * @param {(yaw: number) => void} [opts.setPlacementYaw]
 * @param {() => boolean} [opts.isRadialOpen]
 * @param {() => void} [opts.onRadialCancel] - pad rally mode closes the building pie
 * @param {(clientX: number, clientY: number) => (string | null) | Promise<string | null>} [opts.pickRadialOption]
 * @param {(pick: string | { kind: 'building' | 'category' | 'unit' | 'upgrade' | 'pause' | 'cancel', id?: string }) => void} [opts.onRadialPick]
 * @param {(clientX: number, clientY: number) => void} [opts.onRadialHover]
 * @param {(clientX: number, clientY: number) => boolean} [opts.hitRadial]
 * @param {(clientX: number, clientY: number) => boolean} [opts.hitRadialHub]
 * @param {(i: number) => boolean} [opts.isUnitVisible] - skip fog-hidden hostiles
 * @param {(owner: number, x: number, z: number) => boolean} [opts.isStructureVisible] - skip fog-hidden hostiles
 * @param {(id: number) => void} [opts.onControlGroupJump] - second tap of the same group
 */
export function createGameInput(opts) {
  const {
    canvas,
    renderer,
    world: worldOrGetter,
    selected,
    localPlayerId: initialPlayerId,
    getUnitWorldPos,
    enqueueCommand,
    onSelectionChanged,
    onOrder,
    onAbilityHold,
    canInteract,
    canIssueCommands,
    getAgoras,
    getBuildings,
    getDoors,
    onBuildingSelected,
    onFollowSelection,
    getPlacingType,
    setPlacingType,
    getOwnerBank,
    onComboPlacement,
    onPlacementMove,
    onPlacementConfirm,
    onPlacementParked,
    onPlacementCancel,
    isPlacingRally,
    onRallyMove,
    onRallyConfirm,
    onRallyCancel,
    onBuildingWaypoint,
    rallyHopCap,
    clearRallyPlacement,
    getPlacementYaw,
    setPlacementYaw,
    isRadialOpen,
    onRadialCancel,
    pickRadialOption,
    onRadialPick,
    onRadialHover,
    hitRadial,
    hitRadialHub,
    isUnitVisible,
    isStructureVisible,
    getField,
    onControlGroupJump,
    setQueueTimer,
    clearQueueTimer,
  } = opts;

  let localPlayerId = initialPlayerId;
  let selectedBuf = selected;
  let inputEnabled = true;
  const getWorld = typeof worldOrGetter === 'function' ? worldOrGetter : () => worldOrGetter;

  /** Dense selection list - bitset stays for O(1) membership; list for O(sel) orders. */
  const selIds = new Int32Array(MAX_ENTITIES);
  const selSlot = new Int32Array(MAX_ENTITIES);
  selSlot.fill(-1);
  let selCount = 0;

  function selectEntity(i, ping = true) {
    if (i < 0) return;
    if (ping) renderer.pingUnit?.(i);
    if (selSlot[i] >= 0) return;
    selSlot[i] = selCount;
    selIds[selCount++] = i;
    selectedBuf[i] = 1;
  }

  function deselectEntity(i) {
    const s = selSlot[i];
    if (s < 0) {
      selectedBuf[i] = 0;
      return;
    }
    const last = selIds[--selCount];
    selIds[s] = last;
    selSlot[last] = s;
    selSlot[i] = -1;
    selectedBuf[i] = 0;
  }

  /** Drop dead / externally cleared entries; keep carried (orders skip them). */
  function compactSelection() {
    const world = getWorld();
    let w = 0;
    for (let k = 0; k < selCount; k++) {
      const i = selIds[k];
      if (!selectedBuf[i] || !world.alive[i]) {
        selectedBuf[i] = 0;
        selSlot[i] = -1;
        continue;
      }
      if (w !== k) {
        selIds[w] = i;
        selSlot[i] = w;
      }
      w++;
    }
    selCount = w;
  }

  function rebuildDenseFromBuf() {
    selCount = 0;
    selSlot.fill(-1);
    const n = selectedBuf.length;
    for (let i = 0; i < n; i++) {
      if (!selectedBuf[i]) continue;
      selSlot[i] = selCount;
      selIds[selCount++] = i;
    }
  }

  /** @type {{ kind: 'agora' | 'building', index: number } | null} */
  let selectedBuilding = null;
  /** @type {{ kind: 'agora' | 'building', index: number }[]} */
  let selectedBuildings = [];
  /**
   * Production buildings are not in rally mode on the first select.
   * A second select (same as picking a flag to extend the chain) arms it.
   */
  let buildingWaypointArmed = false;
  /** hopFrom for the next plant while armed. -1 is the building; 0+ chains. */
  let buildingWaypointHop = -1;
  /** @type {{ x: number, z: number } | null} */
  let buildingWaypointFrom = null;

  let boxStart = null;
  /** Client-space samples for a freeform lasso (start first). */
  const lassoPts = [];
  const lassoView = [];
  /** True after this drag has broken out of the rubber-band. */
  let lassoLatched = false;
  /** Gamepad paint-select stamps `{ x, y, r }` (client px). */
  const brushStamps = [];
  const brushHullScratch = [];
  let brushR = 0;
  /** 0 = light trigger, 1 = full squeeze. */
  let brushPressure = 0;
  let dragPointerId = null;
  let lmbDownPos = null;
  /** Latched once pointer exceeds DRAG_THRESHOLD_PX - keeps box updating inside the grace. */
  let boxDragging = false;
  /** Pointer-down started on the build radial - never box-select this gesture. */
  let radialGesture = false;
  /**
   * Second press on the building the menu just covered. Pointer-down must not
   * train the option now sitting there; pointer-up selects the building.
   */
  let radialBuildingRepeat = false;
  /**
   * Unit pad held down. The press trains one immediately; after a beat,
   * more trains land until the button comes up.
   * @type {{ pointerId: number, id: string, x: number, y: number, fired: number } | null}
   */
  let unitHold = null;
  const unitHoldTimer = createQueueHoldTimer({
    setTimer: setQueueTimer,
    clearTimer: clearQueueTimer,
  });
  /** Pointer-down started on a bottom selection-strip chip - select that type on up. */
  let selHudGesture = false;
  /** Second press landed on the same chip, or where that chip was before the row recentered. */
  let selHudRepeat = false;
  /** @type {{ t: number, x: number, y: number, slot: object } | null} */
  let lastHudTap = null;
  /** Pad id (0..5) when pointer-down started on a control-group button. */
  let ctrlGroupGesture = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let ctrlGroupHoldTimer = null;
  let ctrlGroupHoldFired = false;
  /** @type {{ units: number[], buildings: { kind: string, index: number }[] }[]} */
  let controlGroups = createEmptyControlGroups();
  /** Last short tap on a pad / number key - second tap jumps the camera. */
  let lastCtrlGroupTap = null;
  /** @type {{ x: number, z: number } | null} */
  let placeAnchor = null;
  let placeParked = false;
  /** @type {'preview' | null} */
  let placeDownKind = null;
  /** Touch confirms only when the ghost was already sitting before this tap. */
  let placeTouchConfirm = false;
  /** Last snapped footprint origin — facing updates only when this moves. @type {{ x: number, z: number } | null} */
  let placeSnapPrev = null;
  let boxLastL = NaN;
  let boxLastT = NaN;
  let boxLastW = NaN;
  let boxLastH = NaN;
  /** @type {{ t: number, x: number, y: number, kind: 'unit' | 'ground' | 'enemy' | 'building', typeId?: number, buildingTypeKey?: string } | null} */
  let lastTap = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let abilityHoldTimer = null;
  let abilityHoldFired = false;
  let abilityHoldClientX = 0;
  let abilityHoldClientY = 0;
  /** Bumps to cancel in-flight ability-hold GPU picks. */
  let abilityHoldGen = 0;
  /**
   * Bumps when a newer LMB press/click supersedes an older one.
   * Under stress, click-1's GPU pick can finish after click-2's force-move and
   * re-issue attack-move - epoch checks drop those stale completions.
   */
  let worldClickEpoch = 0;

  function clickCurrent(epoch) {
    return epoch === worldClickEpoch;
  }

  function canUseInput() {
    return inputEnabled && (canInteract?.() ?? true);
  }

  /** Spectator / replay: pick any visible army, not just a seated owner. */
  function inspectingAnyOwner() {
    return !canIssueOrders();
  }

  /** Order gestures (arrows, menus, place/rally). Submit may still drop the command. */
  function canIssueOrders() {
    return canUseInput() && (canIssueCommands?.() ?? true);
  }

  function isPlacing() {
    return Boolean(getPlacingType?.()) || Boolean(isPlacingRally?.());
  }

  /**
   * Drop ghost placement without re-selecting the agora (unlike cancelPlacement).
   * Used when the player leaves build UI by selecting units / clearing.
   */
  function abandonPlacement() {
    if (!isPlacing()) return;
    clearPlacementPark();
    if (isPlacingRally?.()) {
      if (clearRallyPlacement) clearRallyPlacement();
      else onRallyCancel?.();
    } else setPlacingType?.(null);
  }

  function currentYaw() {
    return getPlacementYaw?.() ?? 0;
  }

  function emitPlacementGhost(x, z, yaw = currentYaw()) {
    const snapped = onPlacementMove?.(x, z, yaw);
    if (snapped && Number.isFinite(snapped.x) && Number.isFinite(snapped.z)) {
      return { x: snapped.x, z: snapped.z };
    }
    return { x, z };
  }

  function clearPlacementPark() {
    placeParked = false;
    placeAnchor = null;
    placeDownKind = null;
    placeTouchConfirm = false;
    placeSnapPrev = null;
    onPlacementParked?.(false);
  }

  /** In-flight press only - a sitting ghost survives cancelDrag / 2-finger camera. */
  function resetPlaceGesture() {
    placeDownKind = null;
    placeTouchConfirm = false;
  }

  function peekPlacementSnap(x, z) {
    const type = getPlacingType?.();
    if (!type) return null;
    const raw = snapBuildingWorld(type, fx.fromFloat(x), fx.fromFloat(z));
    const nextX = fx.toFloat(raw.x);
    const nextZ = fx.toFloat(raw.z);
    const curX = placeSnapPrev?.x;
    const curZ = placeSnapPrev?.z;
    const held = holdBuildingSnap(type, x, z, nextX, nextZ, curX ?? NaN, curZ ?? NaN);
    return { x: held.x, z: held.z };
  }

  /**
   * Walk the ghost to the snap. Facing is fixed on a footprint; it only
   * updates when the snap hops, from the hop direction (30° steps).
   */
  function posePlacement(x, z) {
    const peek = peekPlacementSnap(x, z) ?? { x, z };
    const yaw = currentYaw();

    if (!placeSnapPrev) {
      const snapped = emitPlacementGhost(x, z, yaw);
      placeSnapPrev = { x: snapped.x, z: snapped.z };
      return snapped;
    }

    const snapChanged =
      Math.abs(peek.x - placeSnapPrev.x) > 1e-4 ||
      Math.abs(peek.z - placeSnapPrev.z) > 1e-4;
    const target = snapChanged
      ? buildingPlacementFootprintHopYaw(
          peek.x - placeSnapPrev.x,
          peek.z - placeSnapPrev.z,
          yaw,
        )
      : yaw;

    const snapped = emitPlacementGhost(x, z, target);
    placeSnapPrev = { x: snapped.x, z: snapped.z };
    return snapped;
  }

  function resetLasso() {
    lassoPts.length = 0;
    lassoView.length = 0;
    lassoLatched = false;
  }

  function resetBrush() {
    brushStamps.length = 0;
    brushR = 0;
    brushPressure = 0;
    renderer.setGamepadCursorBrush?.(0);
  }

  function showBrushLasso(x, y) {
    const view = brushViewStamps(brushStamps, x, y, brushR);
    const loop = brushOuterLoop(view, brushHullScratch);
    if (loop.length >= 3) {
      renderer.setSelectionPath?.(loop, { tip: { x, y } });
    }
    renderer.setGamepadCursorBrush?.(brushR);
  }

  function noteLassoPoint(x, y) {
    const n = lassoPts.length;
    if (n === 0) {
      lassoPts.push({ x, y });
      return;
    }
    const last = lassoPts[n - 1];
    if (Math.hypot(x - last.x, y - last.y) < LASSO_SAMPLE_PX) return;
    if (n >= LASSO_MAX_PTS) {
      lassoPts[n - 1] = { x, y };
      return;
    }
    lassoPts.push({ x, y });
  }

  function fillLassoView(x, y) {
    lassoView.length = 0;
    for (let i = 0; i < lassoPts.length; i++) lassoView.push(lassoPts[i]);
    const last = lassoView[lassoView.length - 1];
    if (!last || last.x !== x || last.y !== y) lassoView.push({ x, y });
    return lassoView;
  }

  function showSelectionBox(x0, y0, x1, y1) {
    noteLassoPoint(x1, y1);
    const path = fillLassoView(x1, y1);
    if (lassoStaysLoop(lassoLatched, path)) {
      lassoLatched = true;
      boxLastL = NaN;
      renderer.setSelectionPath?.(lassoOuterLoop(path), { tip: { x: x1, y: y1 } });
      return;
    }
    const l = Math.min(x0, x1);
    const t = Math.min(y0, y1);
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    if (l === boxLastL && t === boxLastT && w === boxLastW && h === boxLastH) return;
    boxLastL = l;
    boxLastT = t;
    boxLastW = w;
    boxLastH = h;
    renderer.setSelectionBox?.(x0, y0, x1, y1);
  }

  function hideSelectionBox() {
    boxLastL = NaN;
    boxLastT = NaN;
    boxLastW = NaN;
    boxLastH = NaN;
    resetLasso();
    resetBrush();
    renderer.setSelectionBox?.(null);
  }

  function clearAbilityHold() {
    if (abilityHoldTimer != null) {
      clearTimeout(abilityHoldTimer);
      abilityHoldTimer = null;
    }
  }

  function clearCtrlGroupHold() {
    if (ctrlGroupHoldTimer != null) {
      clearTimeout(ctrlGroupHoldTimer);
      ctrlGroupHoldTimer = null;
    }
    renderer.setControlGroupHold?.(null);
  }

  function markControlGroupFilled(id) {
    const live = livingControlGroup(
      controlGroups[id],
      getWorld(),
      localPlayerId,
      getBuildings?.(),
      getAgoras?.(),
    );
    renderer.setControlGroupCount?.(id, live.units.length + live.buildings.length);
    return live;
  }

  function syncControlGroupMarks() {
    for (let i = 0; i < controlGroups.length; i++) {
      const g = controlGroups[i];
      if (!g.units.length && !g.buildings.length) {
        renderer.setControlGroupCount?.(i, 0);
        continue;
      }
      markControlGroupFilled(i);
    }
  }

  function snapshotControlGroupSelection() {
    compactSelection();
    const world = getWorld();
    /** @type {number[]} */
    const units = [];
    for (let k = 0; k < selCount; k++) {
      const i = selIds[k];
      if (!world.alive[i] || world.owner[i] !== localPlayerId) continue;
      units.push(i);
    }
    /** @type {{ kind: string, index: number }[]} */
    const buildings = [];
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      if (buildingOwnerOf(sel) !== localPlayerId) continue;
      if (sel.kind === 'building') {
        const b = getBuildings?.()?.[sel.index];
        if (!isBuildingAlive(b)) continue;
      } else if (sel.kind === 'agora') {
        if (!getAgoras?.()?.[sel.index]) continue;
      } else {
        continue;
      }
      buildings.push({ kind: sel.kind, index: sel.index });
    }
    return { units, buildings };
  }

  function assignCurrentToControlGroup(id) {
    const snap = snapshotControlGroupSelection();
    if (!assignControlGroup(controlGroups, id, snap.units, snap.buildings)) return;
    markControlGroupFilled(id);
  }

  function addCurrentUnitsToControlGroup(id) {
    const snap = snapshotControlGroupSelection();
    if (!snap.units.length) return;
    const live = livingControlGroup(
      controlGroups[id],
      getWorld(),
      localPlayerId,
      getBuildings?.(),
      getAgoras?.(),
    );
    assignControlGroup(controlGroups, id, live.units, live.buildings);
    addUnitsToControlGroup(controlGroups, id, snap.units);
    markControlGroupFilled(id);
  }

  function selectControlGroup(id) {
    const live = markControlGroupFilled(id);
    if (!controlGroupFilled(live)) return false;
    abandonPlacement();
    if (live.units.length > 0) {
      clearUnitSelectionBits();
      for (let k = 0; k < live.units.length; k++) selectEntity(live.units[k]);
      clearBuildingSelection();
      syncSelectionSquad();
      onSelectionChanged?.();
      return true;
    }
    clearUnitSelection();
    setBuildingSelection(live.buildings, false, live.buildings[0]);
    return true;
  }

  function tapControlGroup(id) {
    const now = performance.now();
    const jump = isControlGroupDoubleTap(lastCtrlGroupTap, id, now);
    lastCtrlGroupTap = { id, t: now };
    if (!selectControlGroup(id)) return false;
    if (jump) onControlGroupJump?.(id);
    return true;
  }

  function bindOwnedAgora() {
    const index = firstOwnedAgoraIndex(getAgoras?.(), localPlayerId);
    if (index < 0) return;
    if (!assignControlGroup(controlGroups, CONTROL_GROUP_RED, [], [{ kind: 'agora', index }])) return;
    markControlGroupFilled(CONTROL_GROUP_RED);
  }

  function resetControlGroups() {
    controlGroups = createEmptyControlGroups();
    lastCtrlGroupTap = null;
    for (let i = 0; i < controlGroups.length; i++) {
      renderer.setControlGroupCount?.(i, 0);
    }
    bindOwnedAgora();
  }

  function armCtrlGroupHold(id) {
    clearCtrlGroupHold();
    ctrlGroupHoldFired = false;
    renderer.setControlGroupHold?.(id);
    ctrlGroupHoldTimer = setTimeout(() => {
      ctrlGroupHoldTimer = null;
      if (ctrlGroupGesture !== id || dragPointerId == null) return;
      ctrlGroupHoldFired = true;
      assignCurrentToControlGroup(id);
    }, CONTROL_GROUP_HOLD_MS);
  }

  function hitControlGroupHud(clientX, clientY) {
    return renderer.pickControlGroupHud?.(clientX, clientY) != null;
  }

  function hitSelectionHud(clientX, clientY) {
    return renderer.pickSelectionHud?.(clientX, clientY) != null;
  }

  /** Number-key hold (1-6) - separate from the pad pointer gesture. */
  let ctrlGroupKeyId = null;
  let ctrlGroupKeyAssigned = false;
  /** Keyboard already selected on keydown; keyup must not tap again. */
  let ctrlGroupKeySelected = false;
  /**
   * Selection at press time. A hold assigns this, so a keydown select
   * does not overwrite the group with itself.
   * @type {{ units: number[], buildings: { kind: string, index: number }[] } | null}
   */
  let ctrlGroupKeySnap = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let ctrlGroupKeyTimer = null;

  function clearCtrlGroupKeyHold() {
    if (ctrlGroupKeyTimer != null) {
      clearTimeout(ctrlGroupKeyTimer);
      ctrlGroupKeyTimer = null;
    }
    if (ctrlGroupGesture == null) renderer.setControlGroupHold?.(null);
  }

  /**
   * Put the pre-press selection back after a keyboard hold assigns it.
   * Units skip the select ping; the player never left them on purpose.
   * @param {{ units: number[], buildings: { kind: string, index: number }[] }} snap
   */
  function restoreControlGroupSnap(snap) {
    const hasUnits = snap.units.length > 0;
    const hasBuildings = snap.buildings.length > 0;
    if (!hasUnits && !hasBuildings) {
      clearSelection();
      return;
    }
    if (hasUnits) {
      clearUnitSelectionBits();
      for (let k = 0; k < snap.units.length; k++) selectEntity(snap.units[k], false);
      syncSelectionSquad();
      onSelectionChanged?.();
    } else {
      clearUnitSelection();
    }
    if (hasBuildings) setBuildingSelection(snap.buildings, false, snap.buildings[0]);
    else clearBuildingSelection();
  }

  /**
   * Arms a hold-to-assign. Ctrl/Cmd assigns now; Shift adds now. A plain
   * press snapshots the current selection, then the caller selects. The hold
   * assigns that snapshot so the select does not overwrite the group.
   * @param {number} id
   * @param {{ assignNow?: boolean, addNow?: boolean }} [opts]
   */
  function handleControlGroupDown(id, opts = {}) {
    const i = id | 0;
    if (id == null || i !== +id || i < 0 || i >= CONTROL_GROUP_COUNT || !canUseInput()) return false;
    if (opts.assignNow) {
      clearCtrlGroupKeyHold();
      ctrlGroupKeyId = i;
      ctrlGroupKeyAssigned = true;
      ctrlGroupKeySelected = false;
      ctrlGroupKeySnap = null;
      assignCurrentToControlGroup(i);
      renderer.setControlGroupHold?.(i);
      return true;
    }
    if (opts.addNow) {
      clearCtrlGroupKeyHold();
      ctrlGroupKeyId = i;
      ctrlGroupKeyAssigned = true;
      ctrlGroupKeySelected = false;
      ctrlGroupKeySnap = null;
      addCurrentUnitsToControlGroup(i);
      renderer.setControlGroupHold?.(i);
      return true;
    }
    clearCtrlGroupKeyHold();
    ctrlGroupKeyId = i;
    ctrlGroupKeyAssigned = false;
    ctrlGroupKeySelected = false;
    const snap = snapshotControlGroupSelection();
    ctrlGroupKeySnap = snap;
    renderer.setControlGroupHold?.(i);
    ctrlGroupKeyTimer = setTimeout(() => {
      ctrlGroupKeyTimer = null;
      if (ctrlGroupKeyId !== i) return;
      ctrlGroupKeyAssigned = true;
      if (assignControlGroup(controlGroups, i, snap.units, snap.buildings)) {
        markControlGroupFilled(i);
      }
      if (!ctrlGroupKeySelected) return;
      ctrlGroupKeySelected = false;
      restoreControlGroupSnap(snap);
    }, CONTROL_GROUP_HOLD_MS);
    return true;
  }

  /** @param {number} id */
  function handleControlGroupUp(id) {
    const i = id | 0;
    if (id == null || i !== +id || ctrlGroupKeyId !== i) return false;
    const assigned = ctrlGroupKeyAssigned;
    const alreadySelected = ctrlGroupKeySelected;
    ctrlGroupKeyId = null;
    ctrlGroupKeyAssigned = false;
    ctrlGroupKeySelected = false;
    ctrlGroupKeySnap = null;
    clearCtrlGroupKeyHold();
    if (!assigned && !alreadySelected && canUseInput()) tapControlGroup(i);
    return true;
  }

  function handleControlGroupCancel() {
    if (ctrlGroupKeyId == null) return false;
    ctrlGroupKeyId = null;
    ctrlGroupKeyAssigned = false;
    ctrlGroupKeySelected = false;
    ctrlGroupKeySnap = null;
    clearCtrlGroupKeyHold();
    return true;
  }

  /**
   * Face / D-pad and number keys: the press selects. A second press jumps
   * the camera. Hold assigns the selection from before that select.
   * Release only ends the hold.
   * @param {number} id
   */
  function pressControlGroup(id) {
    if (!handleControlGroupDown(id, {})) return false;
    if (tapControlGroup(id)) ctrlGroupKeySelected = true;
    return true;
  }

  /**
   * Digit / numpad 1-6. Ctrl/Cmd+number assigns immediately; Shift+number
   * adds selected units to the group.
   * @param {KeyboardEvent} e
   */
  function handleControlGroupKeyDown(e) {
    if (e.altKey) return false;
    const id = controlGroupIdFromCode(e.code);
    if (id == null || !canUseInput()) return false;
    e.preventDefault();
    if (e.repeat) return true;
    if (e.ctrlKey || e.metaKey) {
      return handleControlGroupDown(id, { assignNow: true });
    }
    if (e.shiftKey) {
      return handleControlGroupDown(id, { addNow: true });
    }
    return pressControlGroup(id);
  }

  /** @param {KeyboardEvent} e */
  function handleControlGroupKeyUp(e) {
    return handleControlGroupUp(controlGroupIdFromCode(e.code));
  }

  // --- CPU pick scratch (no per-click allocations on the live path) ---
  /** @type {{ id: number, x: number, y: number, z: number, r: number }[]} */
  const unitSpherePool = [];
  /** @type {{ id: { kind: 'agora' | 'building', index: number }, x: number, y: number, z: number }[]} */
  const buildingPickPool = [];
  const unitHitIds = new Int32Array(MAX_ENTITIES);
  const unitHitTs = new Float32Array(MAX_ENTITIES);
  const resolvedHitIds = [];
  const posScratch = { x: 0, y: 0, z: 0 };
  const screenScratch = { x: 0, y: 0 };
  const seenStamp = new Uint32Array(MAX_ENTITIES);
  let seenGen = 1;

  function beginSeen() {
    seenGen++;
    if (seenGen === 0xffffffff) {
      seenStamp.fill(0);
      seenGen = 1;
    }
  }

  /** Fill unitSpherePool; returns live count. */
  function fillUnitPickSpheres() {
    const world = getWorld();
    let n = 0;
    for (let i = 0; i < world.count; i++) {
      if (!world.alive[i]) continue;
      if (world.carriedBy && world.carriedBy[i] >= 0) continue;
      if (isUnitVisible && !isUnitVisible(i)) continue;
      const def = getUnitDef(world.type[i]);
      getUnitWorldPos(i, posScratch);
      let sp = unitSpherePool[n];
      if (!sp) unitSpherePool[n] = sp = { id: 0, x: 0, y: 0, z: 0, r: 0 };
      sp.id = i;
      sp.x = posScratch.x;
      sp.y = posScratch.y;
      sp.z = posScratch.z;
      sp.r = (def?.pickRadius ?? 1.8) * namedScaleOf(world, i) * (renderer.unitZoomScale?.(def) ?? 1);
      n++;
    }
    return n;
  }

  function buildingFootHalf(typeKey) {
    const fp = BUILDING_FOOTPRINTS[typeKey];
    const w = fp?.w ?? 2;
    const h = fp?.h ?? 2;
    return {
      halfW: w * TILE_SIZE_F * 0.5 + BUILDING_PICK_HALO,
      halfD: h * TILE_SIZE_F * 0.5 + BUILDING_PICK_HALO,
    };
  }

  /** Own structures always; hostiles only when fog is not hiding them. */
  function structurePickable(owner, x, z) {
    return !isStructureVisible || isStructureVisible(owner | 0, x, z);
  }

  /** Fill buildingPickPool with structure centers (box-select). */
  function fillBuildingPickCenters() {
    const anyOwner = inspectingAnyOwner();
    let n = 0;
    const gy = (x, z) => renderer.groundYAt?.(x, z) ?? 0;
    const agoras = getAgoras?.() ?? [];
    for (let i = 0; i < agoras.length; i++) {
      const a = agoras[i];
      if (!anyOwner && (a.owner | 0) !== localPlayerId) continue;
      if (!structurePickable(a.owner, a.x, a.z)) continue;
      let sp = buildingPickPool[n];
      if (!sp) {
        buildingPickPool[n] = sp = { id: { kind: 'agora', index: 0 }, x: 0, y: 0, z: 0 };
      }
      sp.id.kind = 'agora';
      sp.id.index = i;
      sp.x = a.x;
      sp.y = gy(a.x, a.z) + 2.5;
      sp.z = a.z;
      n++;
    }
    const buildings = getBuildings?.() ?? [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!anyOwner && (b.owner | 0) !== localPlayerId) continue;
      if (!structurePickable(b.owner, b.x, b.z)) continue;
      let sp = buildingPickPool[n];
      if (!sp) {
        buildingPickPool[n] = sp = { id: { kind: 'building', index: 0 }, x: 0, y: 0, z: 0 };
      }
      sp.id.kind = 'building';
      sp.id.index = i;
      sp.x = b.x;
      sp.y = gy(b.x, b.z) + 2.5;
      sp.z = b.z;
      n++;
    }
    return n;
  }

  function considerBuildingHit(ray, x, z, yaw, typeKey, kind, index, best) {
    const { halfW, halfD } = buildingFootHalf(typeKey);
    const gy = renderer.groundYAt?.(x, z) ?? 0;
    const t = rayHitYawBox(ray, x, z, yaw || 0, halfW, gy - 0.2, halfD, gy + BUILDING_PICK_HEIGHT);
    if (t == null || t >= best.t) return;
    best.t = t;
    best.kind = kind;
    best.index = index;
  }

  /**
   * GPU mesh pick → alive entity id, or -1.
   * Kept for USE_GPU_PICK / dumpPickBench - not the live path.
   */
  async function pickUnitAtGpu(clientX, clientY) {
    if (!renderer.pickUnit) return -1;
    const id = await renderer.pickUnit(clientX, clientY);
    if (id < 0) return -1;
    const world = getWorld();
    if (!world.alive[id]) return -1;
    const carrier = world.carriedBy?.[id] ?? -1;
    if (carrier >= 0) {
      return world.alive[carrier] ? carrier : -1;
    }
    return id;
  }

  /**
   * CPU ray-vs-sphere → every alive entity under the ray, nearest first.
   * Passengers resolve to their transport (clicking the deck = click the vehicle).
   * @param {object | null} ray
   * @returns {number[]}
   */
  function pickUnitsAtRay(ray) {
    if (!ray || !renderer.rayHitSpheresAllInto) return EMPTY_HITS;
    const sphereN = fillUnitPickSpheres();
    const hitN = renderer.rayHitSpheresAllInto(
      ray,
      unitSpherePool,
      sphereN,
      unitHitIds,
      unitHitTs,
    );
    if (hitN === 0) return EMPTY_HITS;
    const world = getWorld();
    resolvedHitIds.length = 0;
    beginSeen();
    for (let k = 0; k < hitN; k++) {
      let id = unitHitIds[k];
      if (!world.alive[id]) continue;
      const carrier = world.carriedBy?.[id] ?? -1;
      if (carrier >= 0) id = world.alive[carrier] ? carrier : -1;
      if (id < 0 || seenStamp[id] === seenGen) continue;
      seenStamp[id] = seenGen;
      resolvedHitIds.push(id);
    }
    return resolvedHitIds;
  }

  /**
   * All entities under the cursor, nearest first.
   * Sync on the CPU path; returns a Promise only when USE_GPU_PICK.
   * @returns {number[] | Promise<number[]>}
   */
  function pickUnitsAt(clientX, clientY) {
    if (USE_GPU_PICK) {
      return pickUnitAtGpu(clientX, clientY).then((id) => (id >= 0 ? [id] : EMPTY_HITS));
    }
    const ray = renderer.clientPickingRay?.(clientX, clientY) ?? null;
    return pickUnitsAtRay(ray);
  }

  /** Nearest entity under the cursor, or -1. */
  function pickUnitAt(clientX, clientY) {
    if (USE_GPU_PICK) return pickUnitAtGpu(clientX, clientY);
    const hits = pickUnitsAt(clientX, clientY);
    return hits.length > 0 ? hits[0] : -1;
  }

  /**
   * Where an order points. Screen aims (mouse, touch, pad leash) read the
   * camera when asked; a headset aim is a fixed world ray.
   * @typedef {{ ray: () => object | null, ground: () => { x: number, y: number, z: number } | null, unit: () => number | Promise<number> }} OrderAim
   */

  /** @returns {OrderAim} */
  function clientAim(clientX, clientY) {
    let rayReady = false;
    let ray = null;
    let groundReady = false;
    let ground = null;
    const readRay = () => {
      if (!rayReady) {
        rayReady = true;
        ray = renderer.clientPickingRay?.(clientX, clientY) ?? null;
      }
      return ray;
    };
    return {
      ray: readRay,
      ground: () => {
        if (!groundReady) {
          groundReady = true;
          ground = renderer.rayToGround
            ? renderer.rayToGround(readRay())
            : renderer.screenToGround?.(clientX, clientY) ?? null;
        }
        return ground;
      },
      unit: () => {
        if (USE_GPU_PICK) return pickUnitAt(clientX, clientY);
        const hits = pickUnitsAtRay(readRay());
        return hits.length > 0 ? hits[0] : -1;
      },
    };
  }

  /** @returns {OrderAim} */
  function rayAim(ray) {
    return {
      ray: () => ray,
      ground: () => renderer.rayToGround?.(ray) ?? null,
      unit: () => {
        const hits = pickUnitsAtRay(ray);
        return hits.length > 0 ? hits[0] : -1;
      },
    };
  }

  /**
   * GPU mesh pick → visible agora / placeable under the cursor, or null.
   * Kept for USE_GPU_PICK - not the live path.
   */
  async function pickBuildingAtGpu(clientX, clientY) {
    if (!renderer.pickBuilding) return null;
    const hit = await renderer.pickBuilding(clientX, clientY);
    if (!hit) return null;
    if (hit.kind === 'agora') {
      const a = getAgoras?.()?.[hit.index];
      if (!a || !structurePickable(a.owner, a.x, a.z)) return null;
      return hit;
    }
    const b = getBuildings?.()?.[hit.index];
    if (!b || (b.hp != null && (b.hp | 0) <= 0) || !structurePickable(b.owner, b.x, b.z)) return null;
    return hit;
  }

  function acceptStructureHit(hit) {
    if (!hit || (hit.index | 0) < 0) return false;
    if (hit.kind === 'agora') {
      const a = getAgoras?.()?.[hit.index];
      return !!a && structurePickable(a.owner, a.x, a.z);
    }
    const b = getBuildings?.()?.[hit.index];
    if (!b || (b.hp != null && (b.hp | 0) <= 0)) return false;
    return structurePickable(b.owner, b.x, b.z);
  }

  /**
   * CPU ray vs the building mesh. Harnesses without mesh geometry still
   * use the footprint box.
   * @param {object | null} ray
   * @returns {{ kind: 'agora' | 'building', index: number } | null}
   */
  function pickBuildingAtRay(ray) {
    if (!ray) return null;
    if (renderer.pickStructureOnRay) return renderer.pickStructureOnRay(ray, acceptStructureHit);
    const best = { t: Infinity, kind: '', index: -1 };
    const agoras = getAgoras?.() ?? [];
    for (let i = 0; i < agoras.length; i++) {
      const a = agoras[i];
      if (!structurePickable(a.owner, a.x, a.z)) continue;
      considerBuildingHit(ray, a.x, a.z, a.yaw, 'agora', 'agora', i, best);
    }
    const buildings = getBuildings?.() ?? [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.hp != null && (b.hp | 0) <= 0) continue;
      if (!structurePickable(b.owner, b.x, b.z)) continue;
      considerBuildingHit(ray, b.x, b.z, b.yaw, b.type, 'building', i, best);
    }
    const doors = getDoors?.() ?? [];
    for (let i = 0; i < doors.length; i++) {
      const door = doors[i];
      if (!door || door.open || (door.hp | 0) <= 0) continue;
      const gy = renderer.groundYAt?.(door.x, door.z) ?? 0;
      const t = rayHitYawBox(ray, door.x, door.z, 0, 3.6, gy - 0.5, 3.6, gy + 6.5);
      if (t == null || t >= best.t) continue;
      best.t = t;
      best.kind = 'door';
      best.index = i;
    }
    if (best.index < 0) return null;
    return { kind: best.kind, index: best.index };
  }

  /** @returns {{ kind: 'agora' | 'building', index: number } | null | Promise<...>} */
  function pickBuildingAt(clientX, clientY) {
    if (USE_GPU_PICK) return pickBuildingAtGpu(clientX, clientY);
    const ray = renderer.clientPickingRay?.(clientX, clientY) ?? null;
    return pickBuildingAtRay(ray);
  }

  /**
   * @param {{ kind: 'agora' | 'building', index: number } | null} sel
   * @param {{ clientX: number, clientY: number } | undefined} [ptr]
   * @param {{ kind: 'agora' | 'building', index: number }[] | null | undefined} [all]
   */
  function pingStructure(sel) {
    if (!sel) return;
    if (sel.kind === 'agora') {
      renderer.pingAgora?.(sel.index);
      return;
    }
    if (sel.kind === 'rally') {
      const b = getBuildings?.()?.[sel.index];
      const f = b ? listRallyFlags(b).find((x) => x.hop === (sel.hop | 0)) : null;
      if (f) renderer.pingBuilding?.(f.x, f.z);
      return;
    }
    const b = getBuildings?.()?.[sel.index];
    if (b) renderer.pingBuilding?.(b.x, b.z);
  }

  function notifyBuildingSelected(sel, ptr, all) {
    selectedBuilding = sel;
    selectedBuildings = all ?? (sel ? [sel] : []);
    onBuildingSelected?.(sel, ptr, selectedBuildings);
    if (!sel) return;
    for (let i = 0; i < selectedBuildings.length; i++) {
      pingStructure(selectedBuildings[i]);
    }
  }

  function disarmBuildingWaypoint() {
    if (!buildingWaypointArmed) return;
    buildingWaypointArmed = false;
    buildingWaypointHop = -1;
    buildingWaypointFrom = null;
    onBuildingWaypoint?.(false);
  }

  function emitRallyMove(x, z) {
    onRallyMove?.(x, z, buildingWaypointHop | 0, buildingWaypointFrom);
  }

  /**
   * Own rally-capable building that is already in the selection.
   * The click that selects it the first time does not arm.
   * @param {{ kind?: string, index?: number } | null | undefined} hit
   */
  function buildingReselectArms(hit) {
    if (!hit || hit.kind !== 'building') return false;
    if (buildingOwnerOf(hit) !== localPlayerId) return false;
    const b = getBuildings?.()?.[hit.index];
    if (!b || !buildingCanRally(b.type)) return false;
    const idx = hit.index | 0;
    for (let i = 0; i < selectedBuildings.length; i++) {
      const s = selectedBuildings[i];
      if (s.kind === 'building' && (s.index | 0) === idx) return true;
    }
    return false;
  }

  /**
   * @param {number | null} clientX
   * @param {number | null} clientY
   */
  function armBuildingWaypoint(clientX, clientY) {
    const was = buildingWaypointArmed;
    buildingWaypointArmed = true;
    if (!was) {
      buildingWaypointHop = -1;
      buildingWaypointFrom = null;
      onBuildingWaypoint?.(true);
    }
    if (clientX == null || clientY == null) return;
    const g = renderer.screenToGround?.(clientX, clientY);
    if (g) emitRallyMove(g.x, g.z);
  }

  /**
   * Stick-click tap. The building is already selected; the cursor does not
   * have to sit on it. A production building is required.
   * @param {number | null} clientX
   * @param {number | null} clientY
   */
  function armPadRally(clientX, clientY) {
    if (!canIssueOrders()) return false;
    let capable = false;
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      if (sel?.kind !== 'building') continue;
      if (buildingOwnerOf(sel) !== localPlayerId) continue;
      const b = getBuildings?.()?.[sel.index];
      if (b && buildingCanRally(b.type)) {
        capable = true;
        break;
      }
    }
    if (!capable) return false;
    armBuildingWaypoint(clientX, clientY);
    onRadialCancel?.();
    return true;
  }

  function previewArmedWaypoint(clientX, clientY) {
    if (!buildingWaypointArmed || isPlacing()) return;
    const g = renderer.screenToGround?.(clientX, clientY);
    if (g) emitRallyMove(g.x, g.z);
  }

  /**
   * A plant while armed chains the next hop when the owner still has one.
   * @param {number} x
   * @param {number} z
   */
  function continueBuildingWaypoint(x, z) {
    const cap = rallyHopCap?.() ?? RALLY_EXTRA_HOP_MAX;
    const next = (buildingWaypointHop | 0) + 1;
    if (next >= cap) {
      disarmBuildingWaypoint();
      return;
    }
    buildingWaypointHop = next;
    buildingWaypointFrom = { x, z };
    emitRallyMove(x, z);
  }

  function clearBuildingSelection() {
    disarmBuildingWaypoint();
    abandonPlacement();
    if (!selectedBuilding && selectedBuildings.length === 0) {
      onBuildingSelected?.(null);
      return;
    }
    selectedBuilding = null;
    selectedBuildings = [];
    onBuildingSelected?.(null);
  }

  /**
   * Type key for double-click / ctrl select-all (agora or placeable id).
   * @param {{ kind: 'agora' | 'building', index: number }} hit
   * @returns {string | null}
   */
  function buildingTypeKeyOf(hit) {
    if (hit.kind === 'agora') return 'agora';
    const b = getBuildings?.()?.[hit.index];
    return b?.type ?? null;
  }

  function buildingOwnerOf(sel) {
    if (!sel) return -1;
    if (sel.kind === 'agora') return getAgoras?.()?.[sel.index]?.owner | 0;
    return getBuildings?.()?.[sel.index]?.owner | 0;
  }

  function visibleRallyFlags() {
    const buildings = getBuildings?.() ?? [];
    const seen = new Set();
    /** @type {{ kind: 'rally', index: number, hop: number, x: number, z: number }[]} */
    const out = [];
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      if (sel?.kind !== 'building' && sel?.kind !== 'rally') continue;
      const bi = sel.index | 0;
      if (seen.has(bi)) continue;
      seen.add(bi);
      const b = buildings[bi];
      if (!b || (b.owner | 0) !== localPlayerId) continue;
      const flags = listRallyFlags(b);
      for (let k = 0; k < flags.length; k++) {
        const f = flags[k];
        out.push({ kind: 'rally', index: bi, hop: f.hop, x: f.x, z: f.z });
      }
    }
    return out;
  }

  function pickRallyFlagAtRay(ray) {
    if (!ray) return null;
    const flags = visibleRallyFlags();
    const best = { t: Infinity, flag: /** @type {typeof flags[0] | null} */ (null) };
    for (let i = 0; i < flags.length; i++) {
      const f = flags[i];
      const gy = renderer.groundYAt?.(f.x, f.z) ?? 0;
      const t = rayHitYawBox(
        ray,
        f.x,
        f.z,
        0,
        RALLY_FLAG_PICK_R,
        gy - 0.2,
        RALLY_FLAG_PICK_R,
        gy + RALLY_FLAG_PICK_H,
      );
      if (t == null || t >= best.t) continue;
      best.t = t;
      best.flag = f;
    }
    return best.flag;
  }

  function pickRallyFlagAt(clientX, clientY) {
    const ray = renderer.clientPickingRay?.(clientX, clientY) ?? null;
    return pickRallyFlagAtRay(ray);
  }

  /**
   * A click on a stacked multi-select flag selects that hop for every
   * building sharing the point, so the next order extends them together.
   * @param {{ kind: 'rally', index: number, hop: number, x: number, z: number }} flag
   * @param {boolean} add
   * @param {{ clientX: number, clientY: number } | undefined} [ptr]
   */
  function selectSharedRallyFlag(flag, add, ptr) {
    const cluster = rallyFlagsSharingPoint(flag, visibleRallyFlags());
    clearUnitSelection();
    setBuildingSelection(cluster, add, cluster[0], ptr);
  }

  /**
   * Replace or shift-add buildings. Empty `list` is a no-op unless replacing
   * (`add` false), which clears. Shift-add refuses mixed owners.
   * @param {{ kind: 'agora' | 'building' | 'rally', index: number, hop?: number }[]} list
   * @param {boolean} add
   * @param {{ kind: 'agora' | 'building' | 'rally', index: number, hop?: number } | null | undefined} [primary]
   * @param {{ clientX: number, clientY: number } | undefined} [ptr]
   */
  function setBuildingSelection(list, add, primary, ptr) {
    disarmBuildingWaypoint();
    if (list.length === 0) {
      if (!add) clearBuildingSelection();
      return;
    }
    let adding = add && selectedBuildings.length > 0;
    if (adding) {
      const have = buildingOwnerOf(selectedBuildings[0]);
      const next = buildingOwnerOf(primary ?? list[0]);
      if (have !== next) adding = false;
    }
    if (adding) {
      notifyBuildingSelected(primary ?? list[0], ptr, mergeBuildingSels(selectedBuildings, list));
      return;
    }
    notifyBuildingSelected(primary ?? list[0], ptr, list);
  }

  /**
   * Own agora / placeable centers whose pick height projects into the canvas
   * rect. Copies ids out of the center pool.
   * @returns {{ kind: 'agora' | 'building', index: number }[]}
   */
  function buildingsInScreenHits(hit, proj) {
    /** @type {{ kind: 'agora' | 'building', index: number }[]} */
    const matched = [];
    const screen = proj ?? renderer.captureScreenProjection?.();
    const n = fillBuildingPickCenters();
    for (let i = 0; i < n; i++) {
      const sp = buildingPickPool[i];
      if (screen) {
        if (!projectWorldToCanvas(screen.vp, sp.x, sp.y, sp.z, screen.width, screen.height, screenScratch)) {
          continue;
        }
        if (!hit(screenScratch)) continue;
      } else {
        const p = renderer.worldToScreen(sp.x, sp.y, sp.z);
        if (!hit(p)) continue;
      }
      matched.push({ kind: sp.id.kind, index: sp.id.index });
    }
    return matched;
  }

  function buildingsInScreenRect(minX, maxX, minY, maxY, proj) {
    return buildingsInScreenHits((p) => screenPosInRect(p, minX, maxX, minY, maxY), proj);
  }

  /**
   * Planted rally flags whose stems project into the drag (visible only while
   * their building or a hop is selected).
   * @returns {{ kind: 'rally', index: number, hop: number }[]}
   */
  function flagsInScreenHits(hit, proj) {
    const vis = visibleRallyFlags();
    /** @type {{ kind: 'rally', index: number, hop: number }[]} */
    const matched = [];
    for (let i = 0; i < vis.length; i++) {
      const f = vis[i];
      const y = (renderer.groundYAt?.(f.x, f.z) ?? 0) + 2.5;
      if (proj) {
        if (!projectWorldToCanvas(proj.vp, f.x, y, f.z, proj.width, proj.height, screenScratch)) {
          continue;
        }
        if (!hit(screenScratch)) continue;
      } else {
        const p = renderer.worldToScreen?.(f.x, y, f.z);
        if (!hit(p)) continue;
      }
      matched.push({ kind: 'rally', index: f.index, hop: f.hop });
    }
    return matched;
  }

  function selectionOwnerForBuildingType(typeKey, primary) {
    if (primary) return buildingOwnerOf(primary);
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      if (typeKey === 'agora' && sel.kind === 'agora') return buildingOwnerOf(sel);
      if (sel.kind === 'building') {
        const b = getBuildings?.()?.[sel.index];
        if (b?.type === typeKey) return b.owner | 0;
      }
    }
    return localPlayerId;
  }

  /**
   * Select every visible building matching typeKey for one owner.
   * @param {string} typeKey
   * @param {boolean} add
   * @param {{ kind: 'agora' | 'building', index: number } | null | undefined} [primary]
   * @param {{ clientX: number, clientY: number } | undefined} [ptr]
   * @param {number} [ownerId]
   */
  function selectAllBuildingsOfType(typeKey, add, primary, ptr, ownerId) {
    const owner = ownerId ?? selectionOwnerForBuildingType(typeKey, primary);
    clearUnitSelection();
    /** @type {{ kind: 'agora' | 'building', index: number }[]} */
    const matched = [];
    if (typeKey === 'agora') {
      const agoras = getAgoras?.() ?? [];
      for (let i = 0; i < agoras.length; i++) {
        const a = agoras[i];
        if ((a.owner | 0) !== owner) continue;
        if (!structurePickable(a.owner, a.x, a.z)) continue;
        matched.push({ kind: 'agora', index: i });
      }
    } else {
      const buildings = getBuildings?.() ?? [];
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if ((b.owner | 0) !== owner) continue;
        if (b.type !== typeKey) continue;
        if (!structurePickable(b.owner, b.x, b.z)) continue;
        matched.push({ kind: 'building', index: i });
      }
    }
    if (matched.length === 0) {
      if (primary) notifyBuildingSelected(primary, ptr, [primary]);
      return;
    }
    setBuildingSelection(matched, add, primary ?? matched[0], ptr);
  }

  /**
   * Same portrait: a named chip is its own unit, otherwise the type.
   * @param {{ kind?: string, typeId?: number, typeKey?: string, entityId?: number } | null | undefined} a
   * @param {{ kind?: string, typeId?: number, typeKey?: string, entityId?: number } | null | undefined} b
   */
  function hudSlotSame(a, b) {
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'building') return a.typeKey === b.typeKey;
    if (a.entityId != null || b.entityId != null) return a.entityId === b.entityId;
    return a.typeId === b.typeId;
  }

  /**
   * Selection-strip chip. One click keeps the units or buildings already in
   * that portrait. A double click, or ctrl, selects every match on the map.
   * @param {{ kind?: string, typeId?: number, typeKey?: string, entityId?: number, ids?: number[], members?: { kind: string, index: number }[] } | number | null} slot
   * @param {boolean} add
   * @param {boolean} [allOnMap]
   */
  function selectHudSlot(slot, add, allOnMap) {
    if (slot == null) return;
    if (typeof slot === 'object' && slot.kind === 'building' && slot.typeKey) {
      if (allOnMap || !slot.members?.length) selectAllBuildingsOfType(slot.typeKey, add);
      else {
        clearUnitSelection();
        setBuildingSelection(slot.members.slice(), add, slot.members[0]);
      }
      return;
    }
    const typeId = typeof slot === 'number' ? slot : slot.typeId;
    if (allOnMap) {
      if (typeId != null) selectAllOfType(typeId, add);
      return;
    }
    if (typeof slot === 'object' && slot.ids?.length) {
      selectTheseUnits(slot.ids, add);
      return;
    }
    if (typeof slot === 'object' && slot.entityId != null) {
      selectHudEntity(slot.entityId | 0, add);
      return;
    }
    if (typeId != null) selectAllOfType(typeId, add);
  }

  /** Keep exactly these selected units (shift adds them). */
  function selectTheseUnits(ids, add) {
    const world = getWorld();
    let owner = -1;
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k] | 0;
      if (id >= 0 && id < world.count && world.alive[id]) {
        owner = world.owner[id] | 0;
        break;
      }
    }
    if (owner < 0) return;
    if (!add) clearUnitSelectionBits();
    else dropUnitsNotOwnedBy(owner);
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k] | 0;
      if (id < 0 || id >= world.count || !world.alive[id]) continue;
      if ((world.owner[id] | 0) !== owner) continue;
      selectEntity(id);
    }
    clearBuildingSelection();
    syncSelectionSquad();
    onSelectionChanged?.();
  }

  function selectHudEntity(id, add) {
    const world = getWorld();
    if (id < 0 || id >= world.count || !world.alive[id]) return;
    const owner = world.owner[id] | 0;
    if (!add) clearUnitSelectionBits();
    else dropUnitsNotOwnedBy(owner);
    if (world.owner[id] === owner) selectEntity(id);
    clearBuildingSelection();
    syncSelectionSquad();
    onSelectionChanged?.();
  }

  /**
   * Orderable selection (alive, not carried). O(sel), not O(world).
   * @param {Set<number>} [includeCarried] - unload handoff: keep these riders
   */
  function sameFollowUnits(ids) {
    if (ids.length !== selCount) return false;
    for (let k = 0; k < ids.length; k++) {
      if (selIds[k] !== ids[k]) return false;
    }
    return true;
  }

  function sameFollowBuildings(list) {
    if (list.length !== selectedBuildings.length) return false;
    for (let i = 0; i < list.length; i++) {
      const have = selectedBuildings[i];
      if (have.kind !== list[i].kind || (have.index | 0) !== list[i].index) return false;
    }
    return true;
  }

  function selectedIds(includeCarried) {
    compactSelection();
    const world = getWorld();
    const ids = [];
    for (let k = 0; k < selCount; k++) {
      const i = selIds[k];
      if (world.owner[i] !== localPlayerId) continue;
      if (world.carriedBy && world.carriedBy[i] >= 0 && !includeCarried?.has(i)) continue;
      ids.push(i);
    }
    return ids;
  }

  function hasOrderableSelection() {
    compactSelection();
    const world = getWorld();
    for (let k = 0; k < selCount; k++) {
      const i = selIds[k];
      if (world.owner[i] !== localPlayerId) continue;
      if (!(world.carriedBy && world.carriedBy[i] >= 0)) return true;
    }
    return false;
  }

  function dropUnitsNotOwnedBy(owner) {
    compactSelection();
    const world = getWorld();
    for (let k = selCount - 1; k >= 0; k--) {
      const i = selIds[k];
      if (world.owner[i] !== owner) deselectEntity(i);
    }
  }

  /** Own selected production buildings that can take a train rally. */
  function rallyCapableBuildings() {
    const buildings = getBuildings?.() ?? [];
    /** @type {{ index: number, type: string, x: number, z: number, hopFrom: number }[]} */
    const out = [];
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      if (sel.kind === 'rally') {
        const b = buildings[sel.index];
        if (!b || (b.owner | 0) !== localPlayerId) continue;
        if (!buildingCanRally(b.type)) continue;
        const flags = listRallyFlags(b);
        const f = flags.find((x) => x.hop === (sel.hop | 0));
        if (!f) continue;
        out.push({
          index: sel.index,
          type: b.type,
          x: f.x,
          z: f.z,
          hopFrom: sel.hop | 0,
        });
        continue;
      }
      if (sel.kind !== 'building' || !buildingWaypointArmed) continue;
      const b = buildings[sel.index];
      if (!b || (b.owner | 0) !== localPlayerId) continue;
      if (!buildingCanRally(b.type)) continue;
      const hopFrom = buildingWaypointHop | 0;
      const from = hopFrom >= 0 ? buildingWaypointFrom : null;
      out.push({
        index: sel.index,
        type: b.type,
        x: from ? from.x : b.x,
        z: from ? from.z : b.z,
        hopFrom,
      });
    }
    return out;
  }

  function hasRallySelection() {
    return rallyCapableBuildings().length > 0;
  }

  /**
   * Plant rally on every selected production building (LMB attack-move, RMB force-move).
   * @param {number} x
   * @param {number} z
   * @param {number} cmdType CMD.MOVE | CMD.ATTACK_MOVE
   */
  function rallyOrderAt(x, z, cmdType) {
    if (!canIssueOrders()) return false;
    const list = rallyCapableBuildings();
    const order = cmdType === CMD.ATTACK_MOVE ? ORDER.ATTACK_MOVE : ORDER.MOVE;
    let any = false;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const beyond =
        (b.hopFrom | 0) < 0
          ? isRallyBeyondBuilding(b.type, b.x, b.z, x, z)
          : isRallyBeyondPoint(b.x, b.z, x, z);
      if (!beyond) continue;
      enqueueCommand({
        type: CMD.SET_RALLY,
        playerId: localPlayerId,
        buildingIndex: b.index,
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
        order,
        hopFrom: b.hopFrom | 0,
      });
      any = true;
    }
    if (any) {
      onOrder?.(x, z, undefined, cmdType);
      if (buildingWaypointArmed) continueBuildingWaypoint(x, z);
    }
    return any;
  }

  /** Push current selection into the sim so monks skip co-selected friendlies. */
  function syncSelectionSquad(includeCarried) {
    if (!canUseInput()) return;
    enqueueCommand({
      type: CMD.SELECT,
      playerId: localPlayerId,
      entities: selectedIds(includeCarried),
    });
  }

  function clearUnitSelectionBits() {
    for (let k = 0; k < selCount; k++) {
      const i = selIds[k];
      selectedBuf[i] = 0;
      selSlot[i] = -1;
    }
    selCount = 0;
  }

  function clearUnitSelection() {
    clearUnitSelectionBits();
    syncSelectionSquad();
    onSelectionChanged?.();
  }

  function clearSelection() {
    clearUnitSelection();
    clearBuildingSelection();
  }

  function selectionOwnerForType(typeId) {
    compactSelection();
    const world = getWorld();
    for (let k = 0; k < selCount; k++) {
      const i = selIds[k];
      if (world.alive[i] && world.type[i] === typeId) return world.owner[i] | 0;
    }
    return localPlayerId;
  }

  /** Packed hits under one tap - keep one owner's units, never mix armies. */
  function applyUnitHits(hits, owner, add) {
    const world = getWorld();
    if (!add) clearUnitSelectionBits();
    else dropUnitsNotOwnedBy(owner);
    for (let k = 0; k < hits.length; k++) {
      const id = hits[k];
      if (world.owner[id] === owner) selectEntity(id);
    }
    clearBuildingSelection();
    syncSelectionSquad();
    onSelectionChanged?.();
  }

  function selectAllOfType(typeId, add, ownerId) {
    const world = getWorld();
    const owner = ownerId ?? selectionOwnerForType(typeId);
    if (!add) clearUnitSelectionBits();
    else dropUnitsNotOwnedBy(owner);
    for (let i = 0; i < world.count; i++) {
      if (!world.alive[i] || world.owner[i] !== owner) continue;
      if (owner !== localPlayerId && isUnitVisible && !isUnitVisible(i)) continue;
      if (world.carriedBy && world.carriedBy[i] >= 0) continue;
      if (world.type[i] === typeId) selectEntity(i);
    }
    clearBuildingSelection();
    syncSelectionSquad();
    onSelectionChanged?.();
  }

  function finishMarqueeSelect(unitHits, buildings, add, flags) {
    const winner = boxSelectWinner(unitHits, buildings.length, flags?.length ?? 0);
    // Nothing inside, and a ghost is out: same as Esc / X / A. Selecting
    // something still just leaves placement.
    if (winner === 'none' && isPlacing()) {
      cancelPlacement();
      syncSelectionSquad();
      onSelectionChanged?.();
      return;
    }
    if (winner === 'units') {
      clearBuildingSelection();
      syncSelectionSquad();
      onSelectionChanged?.();
      return;
    }
    if (winner === 'flags') {
      abandonPlacement();
      clearUnitSelection();
      setBuildingSelection(flags, add, flags[0]);
      return;
    }
    if (winner === 'buildings') {
      abandonPlacement();
      clearUnitSelection();
      setBuildingSelection(buildings, add, buildings[0]);
      return;
    }
    if (!add) clearBuildingSelection();
    syncSelectionSquad();
    onSelectionChanged?.();
  }

  function boxSelect(x0, y0, x1, y1, add) {
    if (!canUseInput()) return;
    const rect = canvas.getBoundingClientRect();
    const minX = Math.min(x0, x1) - rect.left;
    const maxX = Math.max(x0, x1) - rect.left;
    const minY = Math.min(y0, y1) - rect.top;
    const maxY = Math.max(y0, y1) - rect.top;
    const proj = renderer.captureScreenProjection?.(rect.width, rect.height);
    const ownerFilter = inspectingAnyOwner() ? null : localPlayerId;
    if (!add) clearUnitSelectionBits();
    else if (ownerFilter != null) dropUnitsNotOwnedBy(ownerFilter);
    const world = getWorld();
    let unitHits = 0;
    for (let i = 0; i < world.count; i++) {
      if (!world.alive[i]) continue;
      if (ownerFilter != null && world.owner[i] !== ownerFilter) continue;
      if (world.carriedBy && world.carriedBy[i] >= 0) continue;
      if ((ownerFilter == null || ownerFilter !== localPlayerId) && isUnitVisible && !isUnitVisible(i)) continue;
      getUnitWorldPos(i, posScratch);
      if (proj) {
        if (!projectWorldToCanvas(
          proj.vp,
          posScratch.x,
          posScratch.y,
          posScratch.z,
          proj.width,
          proj.height,
          screenScratch,
        )) continue;
        if (!screenPosInRect(screenScratch, minX, maxX, minY, maxY)) continue;
      } else {
        const p = renderer.worldToScreen(posScratch.x, posScratch.y, posScratch.z);
        if (!p || !screenPosInRect(p, minX, maxX, minY, maxY)) continue;
      }
      selectEntity(i, false);
      unitHits++;
    }
    const buildings = unitHits > 0 ? [] : buildingsInScreenRect(minX, maxX, minY, maxY, proj);
    const flags = unitHits > 0 ? [] : flagsInScreenHits(
      (p) => screenPosInRect(p, minX, maxX, minY, maxY),
      proj,
    );
    finishMarqueeSelect(unitHits, buildings, add, flags);
  }

  function polySelect(clientPts, add) {
    if (!canUseInput() || !clientPts || clientPts.length < 3) return;
    const rect = canvas.getBoundingClientRect();
    const pts = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < clientPts.length; i++) {
      const x = clientPts[i].x - rect.left;
      const y = clientPts[i].y - rect.top;
      pts.push({ x, y });
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const hit = (p) =>
      screenPosInRect(p, minX, maxX, minY, maxY) && screenPosInPoly(p, pts);
    const proj = renderer.captureScreenProjection?.(rect.width, rect.height);
    const ownerFilter = inspectingAnyOwner() ? null : localPlayerId;
    if (!add) clearUnitSelectionBits();
    else if (ownerFilter != null) dropUnitsNotOwnedBy(ownerFilter);
    const world = getWorld();
    let unitHits = 0;
    for (let i = 0; i < world.count; i++) {
      if (!world.alive[i]) continue;
      if (ownerFilter != null && world.owner[i] !== ownerFilter) continue;
      if (world.carriedBy && world.carriedBy[i] >= 0) continue;
      if ((ownerFilter == null || ownerFilter !== localPlayerId) && isUnitVisible && !isUnitVisible(i)) continue;
      getUnitWorldPos(i, posScratch);
      if (proj) {
        if (!projectWorldToCanvas(
          proj.vp,
          posScratch.x,
          posScratch.y,
          posScratch.z,
          proj.width,
          proj.height,
          screenScratch,
        )) continue;
        if (!hit(screenScratch)) continue;
      } else {
        const p = renderer.worldToScreen(posScratch.x, posScratch.y, posScratch.z);
        if (!hit(p)) continue;
      }
      selectEntity(i, false);
      unitHits++;
    }
    const buildings = unitHits > 0 ? [] : buildingsInScreenHits(hit, proj);
    const flags = unitHits > 0 ? [] : flagsInScreenHits(hit, proj);
    finishMarqueeSelect(unitHits, buildings, add, flags);
  }

  function marqueeSelect(x0, y0, x1, y1, add) {
    const path = fillLassoView(x1, y1);
    if (lassoStaysLoop(lassoLatched, path)) {
      polySelect(lassoOuterLoop(path), add);
      return;
    }
    boxSelect(x0, y0, x1, y1, add);
  }

  /**
   * Headset lasso: a closed loop on the field in world XZ. Same owner and fog
   * rules as polySelect, tested on the ground instead of the screen.
   * @param {{ x: number, z: number }[]} loop
   * @param {boolean} [add]
   */
  function groundLoopSelect(loop, add = false) {
    if (!canUseInput() || !loop || loop.length < 3) return false;
    const pts = [];
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < loop.length; i++) {
      const x = loop[i].x;
      const z = loop[i].z;
      pts.push({ x, y: z });
      if (x < minX) minX = x;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (z > maxZ) maxZ = z;
    }
    const hit = (x, z) => {
      screenScratch.x = x;
      screenScratch.y = z;
      return screenPosInRect(screenScratch, minX, maxX, minZ, maxZ) && screenPosInPoly(screenScratch, pts);
    };
    const ownerFilter = inspectingAnyOwner() ? null : localPlayerId;
    if (!add) clearUnitSelectionBits();
    else if (ownerFilter != null) dropUnitsNotOwnedBy(ownerFilter);
    const world = getWorld();
    let unitHits = 0;
    for (let i = 0; i < world.count; i++) {
      if (!world.alive[i]) continue;
      if (ownerFilter != null && world.owner[i] !== ownerFilter) continue;
      if (world.carriedBy && world.carriedBy[i] >= 0) continue;
      if ((ownerFilter == null || ownerFilter !== localPlayerId) && isUnitVisible && !isUnitVisible(i)) continue;
      getUnitWorldPos(i, posScratch);
      if (!hit(posScratch.x, posScratch.z)) continue;
      selectEntity(i, false);
      unitHits++;
    }
    /** @type {{ kind: 'agora' | 'building' | 'rally', index: number, hop?: number }[]} */
    const buildings = [];
    /** @type {{ kind: 'rally', index: number, hop: number }[]} */
    const flags = [];
    if (unitHits === 0) {
      const n = fillBuildingPickCenters();
      for (let i = 0; i < n; i++) {
        const sp = buildingPickPool[i];
        if (hit(sp.x, sp.z)) buildings.push({ kind: sp.id.kind, index: sp.id.index });
      }
      const vis = visibleRallyFlags();
      for (let i = 0; i < vis.length; i++) {
        const f = vis[i];
        if (hit(f.x, f.z)) flags.push({ kind: 'rally', index: f.index, hop: f.hop });
      }
    }
    finishMarqueeSelect(unitHits, buildings, add, flags);
    return true;
  }

  /**
   * Headset trigger tap along a world ray. Select-only: never issues orders.
   * A foreign unit only inspects when we hold no orderable troops (same as LMB).
   * A planted rally flag (visible on a selected trainer) beats a building
   * behind it so a grip tap can extend the chain.
   * A ray that misses every unit, flag, and building falls back to the nearest
   * selectable unit within `assist.slop` of the ground hit (hand aim is coarse).
   * An empty miss clears unless `add`.
   * @param {{ ox: number, oy: number, oz: number, dx: number, dy: number, dz: number } | null} ray
   * @param {boolean} [add]
   * @param {{ x: number, z: number, slop: number } | null} [assist]
   * @param {{ keepOnMiss?: boolean }} [opts] empty miss returns false and does not clear
   */
  function selectAtRay(ray, add = false, assist = null, opts = null) {
    if (!canUseInput() || !ray) return false;
    worldClickEpoch++;
    lastTap = null;
    const world = getWorld();
    const hits = pickUnitsAtRay(ray);
    const inspect = inspectForeignOnClick(hasOrderableSelection(), canIssueOrders());
    if (hits.length > 0) {
      const owner = world.owner[hits[0]];
      if (owner !== localPlayerId && !inspect) return false;
      applyUnitHits(hits, owner, add);
      return true;
    }
    const flag = pickRallyFlagAtRay(ray);
    if (flag) {
      selectSharedRallyFlag(flag, add);
      return true;
    }
    const bld = pickBuildingAtRay(ray);
    if (bld) {
      if (buildingOwnerOf(bld) !== localPlayerId && !inspect) return false;
      if (!add && buildingReselectArms(bld)) {
        clearUnitSelection();
        armBuildingWaypoint(null, null);
        return true;
      }
      clearUnitSelection();
      setBuildingSelection([bld], add, bld);
      return true;
    }
    const near = assist && assist.slop > 0 ? nearestUnitOnGround(assist.x, assist.z, assist.slop, inspect) : -1;
    if (near >= 0) {
      applyUnitHits([near], world.owner[near], add);
      return true;
    }
    if (opts?.keepOnMiss) return false;
    if (!add) clearSelection();
    return true;
  }

  /**
   * True when a pointer tap would select (unit, flag, building, or aim assist).
   * An empty miss is false so the same button can order instead of clearing.
   * @param {object | null} ray
   * @param {{ x: number, z: number, slop: number } | null} [assist]
   */
  function wouldSelectAtRay(ray, assist = null) {
    if (!canUseInput() || !ray) return false;
    const world = getWorld();
    const hits = pickUnitsAtRay(ray);
    const inspect = inspectForeignOnClick(hasOrderableSelection(), canIssueOrders());
    if (hits.length > 0) {
      const owner = world.owner[hits[0]];
      return owner === localPlayerId || !!inspect;
    }
    if (pickRallyFlagAtRay(ray)) return true;
    const bld = pickBuildingAtRay(ray);
    if (bld) return buildingOwnerOf(bld) === localPlayerId || !!inspect;
    const near = assist && assist.slop > 0
      ? nearestUnitOnGround(assist.x, assist.z, assist.slop, inspect)
      : -1;
    return near >= 0;
  }

  /** Closest pickable unit whose pick disk comes within `slop` of (x, z), or -1. */
  function nearestUnitOnGround(x, z, slop, allowForeign) {
    const world = getWorld();
    const n = fillUnitPickSpheres();
    let best = -1;
    let bestD = slop;
    for (let i = 0; i < n; i++) {
      const sp = unitSpherePool[i];
      if (!allowForeign && world.owner[sp.id] !== localPlayerId) continue;
      const d = Math.hypot(sp.x - x, sp.z - z) - sp.r;
      if (d <= bestD) {
        bestD = d;
        best = sp.id;
      }
    }
    return best;
  }

  /**
   * Everyone goes to the click. Units already inside the group's soft gather
   * disk stay put; the rest path in. Standing soft-sep blooms piles after
   * arrival - no parade grid, no centroid slide.
   * @param {number[]} ids
   * @param {number} gx
   * @param {number} gz
   */
  function moveDestinations(ids, gx, gz) {
    const n = ids.length;
    const tx = new Array(n);
    const ty = new Array(n);
    const x = fx.fromFloat(gx);
    const z = fx.fromFloat(gz);
    for (let k = 0; k < n; k++) {
      tx[k] = x;
      ty[k] = z;
    }
    return { tx, ty };
  }

  /**
   * @param {OrderAim} aim
   * @param {number} cmdType
   * @param {number} [preHit] entity id from an earlier pick this click, or -1
   * @param {number} [epoch] worldClickEpoch snapshot - drop if superseded
   * @param {{ kind: 'agora' | 'building', index: number } | null} [preBld]
   */
  async function orderAt(aim, cmdType, preHit, epoch, preBld) {
    if (!canIssueOrders() || isPlacing()) return;
    let ids = selectedIds();
    if (ids.length === 0) return;
    if (epoch !== undefined && !clickCurrent(epoch)) return;

    const world = getWorld();
    const hit = preHit !== undefined ? preHit : await aim.unit();
    if (epoch !== undefined && !clickCurrent(epoch)) return;

    // Force-move (CMD.MOVE) ignores enemies under the cursor; attack-move still hard-attacks.
    if (
      hit >= 0 &&
      cmdType === CMD.ATTACK_MOVE &&
      isHostile(localPlayerId, world.owner[hit])
    ) {
      if (epoch !== undefined && !clickCurrent(epoch)) return;
      enqueueCommand({ type: CMD.ATTACK, entities: ids, target: hit });
      renderer.pingUnit?.(hit);
      return;
    }

    // Shut door - attack-move breaks it open. Force-move still walks past the click.
    if (cmdType === CMD.ATTACK_MOVE && preBld?.kind === 'door') {
      const door = getDoors?.()?.[preBld.index];
      if (door && !door.open && (door.hp | 0) > 0) {
        const attackers = [];
        const rest = [];
        for (let k = 0; k < ids.length; k++) {
          const id = ids[k];
          if (unitAttacksBuildings(world.type[id])) attackers.push(id);
          else rest.push(id);
        }
        if (attackers.length > 0) {
          if (epoch !== undefined && !clickCurrent(epoch)) return;
          enqueueCommand({
            type: CMD.ATTACK,
            entities: attackers,
            target: -1,
            doorIndex: preBld.index,
          });
          renderer.pingBuilding?.(door.x, door.z);
        }
        if (rest.length === 0) return;
        ids = rest;
      }
    }

    // Hostile placeable - same hard attack + flash as a unit click.
    // Units that cannot hit buildings (priests) keep the ground attack-move.
    let moveIds = ids;
    if (cmdType === CMD.ATTACK_MOVE && preBld?.kind === 'building') {
      const b = getBuildings?.()?.[preBld.index];
      const hostile =
        b &&
        (b.hp == null || (b.hp | 0) > 0) &&
        buildingOwnerOf(preBld) !== localPlayerId;
      if (hostile) {
        const attackers = [];
        const rest = [];
        for (let k = 0; k < ids.length; k++) {
          const id = ids[k];
          if (unitAttacksBuildings(world.type[id])) attackers.push(id);
          else rest.push(id);
        }
        if (attackers.length > 0) {
          if (epoch !== undefined && !clickCurrent(epoch)) return;
          enqueueCommand({
            type: CMD.ATTACK,
            entities: attackers,
            target: -1,
            buildingIndex: preBld.index,
          });
          pingStructure(preBld);
        }
        if (rest.length === 0) return;
        moveIds = rest;
      }
    }

    // Click a friendly transport → nearest selected riders embark (up to capacity).
    // Includes engineers - repair falls through only when nobody can board (full / empty pick).
    if ((cmdType === CMD.MOVE || cmdType === CMD.ATTACK_MOVE) && issueBoardTransport(hit, ids, epoch)) {
      return;
    }

    // Engineers on a mechanical ally → repair. Mixed selections: only engineers
    // repair; everyone else still gets the ground order (old path returned early).
    if (
      hit >= 0 &&
      world.owner[hit] === localPlayerId &&
      isMechanical(world.type[hit])
    ) {
      const engineers = ids.filter((id) => world.type[id] === UNIT.ENGINEER);
      if (engineers.length > 0) {
        if (epoch !== undefined && !clickCurrent(epoch)) return;
        enqueueCommand({ type: CMD.ATTACK, entities: engineers, target: hit });
        renderer.pingUnit?.(hit);
        moveIds = ids.filter((id) => world.type[id] !== UNIT.ENGINEER);
        if (moveIds.length === 0) {
          playVillagerMove();
          return;
        }
      }
    }

    // Friendly under cursor that wasn't embark/repair - don't smash a ground
    // order onto them (caller should have re-selected instead).
    if (hit >= 0 && world.owner[hit] === localPlayerId) return;

    // A click on our own drop-off walks there. Carriers hand the load in.
    const dropPt = friendlyDepositCenter(preBld);
    if (dropPt && (cmdType === CMD.MOVE || cmdType === CMD.ATTACK_MOVE)) {
      if (epoch !== undefined && !clickCurrent(epoch)) return;
      onOrder?.(dropPt.x, dropPt.z, renderer.groundYAt?.(dropPt.x, dropPt.z) ?? 0, cmdType);
      const { tx, ty } = moveDestinations(moveIds, dropPt.x, dropPt.z);
      enqueueCommand({ type: cmdType, entities: moveIds, tx, ty });
      playVillagerMove();
      return;
    }

    // Attack-move onto a tree / rock: villagers gather (same volume pick as RMB).
    // Soldiers never mine - leftover army still gets the ground order.
    if (cmdType === CMD.ATTACK_MOVE && hasGatherVillager(moveIds)) {
      const node = resolveGatherAim(aim);
      // Left-click starts the job immediately. An attack-move onto the pad
      // never "arrives" when the tile is blocked, so they walk up and idle.
      if (node && issueGatherAtNode(moveIds, node, cmdType, epoch, true)) return;
    }

    const g = aim.ground();
    if (!g) return;
    if (epoch !== undefined && !clickCurrent(epoch)) return;
    onOrder?.(g.x, g.z, g.y, cmdType);

    const { tx, ty } = moveDestinations(moveIds, g.x, g.z);
    enqueueCommand({ type: cmdType, entities: moveIds, tx, ty });
    // Placeholder SFX - proves Howler works until real unit VO lands.
    playVillagerMove();
  }

  /**
   * Combo found is a ghost special: show the plot as soon as the cast
   * commits (hold ready / pad B / double-tap), not on pointer-up.
   */
  function beginAgoraComboPlacement(ids, ground) {
    onComboPlacement?.('agora', ids.slice());
    setPlacingType?.('agora');
    if (!ground) return;
    placeAnchor = posePlacement(ground.x, ground.z);
    placeParked = false;
    onPlacementParked?.(false);
  }

  /** Tap+hold - unload loaded transports, else cast primary ability. */
  function castAbilityAt(clientX, clientY, pointerType) {
    castAbilityWith(clientAim(clientX, clientY), { clientX, clientY, pointerType });
  }

  function castAbilityAtRay(ray) {
    if (ray) castAbilityWith(rayAim(ray));
  }

  /**
   * @param {OrderAim} aim
   * @param {{ clientX?: number, clientY?: number, pointerType?: string }} [src]
   */
  function castAbilityWith(aim, src = {}) {
    if (!canIssueOrders() || isPlacing()) return;
    const ids = selectedIds();
    if (ids.length === 0) return;
    const g = aim.ground();
    if (!g) return;

    const world = getWorld();
    const loadedTransports = ids.filter(
      (i) => isTransport(world.type[i]) && passengerCount(world, i) > 0,
    );
    if (loadedTransports.length > 0) {
      onAbilityHold?.(g.x, g.z, g.y);
      const spilled = [];
      for (const t of loadedTransports) {
        const riders = listPassengers(world, t);
        for (let k = 0; k < riders.length; k++) spilled.push(riders[k]);
      }
      enqueueCommand({
        type: CMD.UNLOAD,
        entities: loadedTransports,
        tx: fx.fromFloat(g.x),
        ty: fx.fromFloat(g.z),
      });
      // Drop the vehicles; keep the rest of the selection; add spilled riders.
      const spilledSet = new Set(spilled);
      for (let k = 0; k < loadedTransports.length; k++) {
        deselectEntity(loadedTransports[k]);
      }
      for (let k = 0; k < spilled.length; k++) selectEntity(spilled[k]);
      // selectedIds skips carried - include spilled even before sim unloads.
      syncSelectionSquad(spilledSet);
      onSelectionChanged?.();
      return;
    }

    if (classifyCastSelection(world, ids, localPlayerId) === COMBO.AGORA_FOUND) {
      if (!canAffordAgoraFound(getOwnerBank?.() ?? {})) return;
      const ghost = src.pointerType === 'touch'
        ? placementGround(src.clientX, src.clientY, 'touch') ?? g
        : g;
      beginAgoraComboPlacement(ids, ghost);
      return;
    }

    onAbilityHold?.(g.x, g.z, g.y);
    enqueueCommand({
      type: CMD.CAST,
      entities: ids,
      tx: fx.fromFloat(g.x),
      ty: fx.fromFloat(g.z),
    });
  }

  function finishAbilityHold(gen, hit) {
    if (gen !== abilityHoldGen) return;
    if (boxDragging || dragPointerId == null) return;
    const world = getWorld();
    if (hit >= 0 && world.owner[hit] === localPlayerId) return;
    abilityHoldFired = true;
    castAbilityAt(abilityHoldClientX, abilityHoldClientY);
  }

  function fireAbilityHold(gen, clientX, clientY) {
    if (gen !== abilityHoldGen) return;
    if (boxDragging || dragPointerId == null) return;
    const hit = pickUnitAt(clientX, clientY);
    if (hit && typeof hit.then === 'function') {
      void hit.then((id) => finishAbilityHold(gen, id));
      return;
    }
    finishAbilityHold(gen, hit);
  }

  function armAbilityHold(clientX, clientY) {
    clearAbilityHold();
    abilityHoldFired = false;
    abilityHoldClientX = clientX;
    abilityHoldClientY = clientY;
    if (isPlacing() || !hasOrderableSelection() || !canIssueOrders()) return;

    // Ordinary clicks never need this pick. Preserve the down-point ownership test,
    // but perform it only if the press actually survives to the hold deadline.
    const gen = ++abilityHoldGen;
    abilityHoldTimer = setTimeout(() => {
      abilityHoldTimer = null;
      if (USE_GPU_PICK) {
        if (gen !== abilityHoldGen || boxDragging || dragPointerId == null) return;
        abilityHoldFired = true;
        castAbilityAt(abilityHoldClientX, abilityHoldClientY);
      } else {
        fireAbilityHold(gen, clientX, clientY);
      }
    }, ABILITY_HOLD_MS);
    // Keep the dormant GPU mode's old behavior: start its asynchronous
    // cancellation pick at down-time so it cannot consume the hold deadline.
    if (USE_GPU_PICK) {
      void pickUnitAt(clientX, clientY).then((hit) => {
        if (gen !== abilityHoldGen) return;
        const world = getWorld();
        if (hit >= 0 && world.owner[hit] === localPlayerId) {
          clearAbilityHold();
          abilityHoldFired = false;
        }
      });
    }
  }

  function clearUnitQueueHold() {
    unitHold = null;
    unitHoldTimer.stop();
  }

  /** Press on a unit pad trains one now, then more for as long as it stays down. */
  function armUnitQueueHold(x, y, pointerId) {
    clearUnitQueueHold();
    const picked = pickRadialOption?.(x, y) ?? null;
    if (picked && typeof picked.then === 'function') return;
    const id = unitQueueKey(picked);
    if (!id) return;
    unitHold = { pointerId, id, x, y, fired: 1 };
    onRadialPick?.(picked);
    unitHoldTimer.start(id, () => {
      if (!unitHold) return;
      if (!isRadialOpen?.()) {
        clearUnitQueueHold();
        return;
      }
      const again = pickRadialOption?.(unitHold.x, unitHold.y) ?? null;
      if (again && typeof again.then === 'function') return;
      if (!unitHold || unitQueueKey(again) !== unitHold.id) return;
      unitHold.fired += 1;
      onRadialPick?.(again);
    });
  }

  function handlePointerDown(e) {
    if (!canUseInput()) return false;
    if (e.button !== 0) return false;
    if (inputLatency.enabled) inputLatency.begin(e.pointerType || 'pointer');
    // Raw touch is owned by touchAdapter (pointerHub). Synthetic touch objects
    // from the adapter are intentional and must be accepted here.

    // Latch pointer state synchronously - never await before this or pointerup is lost.
    boxStart = { x: e.clientX, y: e.clientY };
    resetLasso();
    lmbDownPos = { x: e.clientX, y: e.clientY };
    dragPointerId = e.pointerId;
    boxDragging = false;
    abilityHoldFired = false;
    ctrlGroupGesture = null;
    ctrlGroupHoldFired = false;
    clearCtrlGroupHold();
    hideSelectionBox();

    // Top selection strip acts as on-screen buttons: a press on a chip owns
    // the gesture (no box-select / ability-hold). One click keeps that
    // portrait's units; the second press selects the whole type.
    selHudRepeat = false;
    const hudSlot = renderer.pickSelectionHud?.(e.clientX, e.clientY) ?? null;
    const hudNow = performance.now();
    selHudRepeat = !!lastHudTap
      && hudNow - lastHudTap.t <= DOUBLE_MS
      && Math.hypot(e.clientX - lastHudTap.x, e.clientY - lastHudTap.y) <= DOUBLE_PX
      && (hudSlot == null || hudSlotSame(lastHudTap.slot, hudSlot));
    selHudGesture = hudSlot != null || selHudRepeat;
    if (selHudGesture) return true;
    lastHudTap = null;

    const ctrlId = renderer.pickControlGroupHud?.(e.clientX, e.clientY);
    if (ctrlId != null) {
      ctrlGroupGesture = ctrlId;
      armCtrlGroupHold(ctrlId);
      return true;
    }

    // Placement: aim walks the ghost and sets its facing from where the
    // aim sits in the plot. A mouse tap stamps. Touch sits the ghost above
    // the finger, then a later tap places it. Agora hub tap leaves. Rally
    // is still click-to-set.
    if (isPlacing()) {
      radialGesture = Boolean(isRadialOpen?.() && hitRadial?.(e.clientX, e.clientY));
      placeDownKind = null;
      placeTouchConfirm = false;
      if (isPlacingRally?.()) {
        if (!radialGesture) {
          const g = renderer.screenToGround?.(e.clientX, e.clientY);
          if (g) onRallyMove?.(g.x, g.z);
        }
        return true;
      }
      placeDownKind = placementDownKind();
      placeTouchConfirm = e.pointerType === 'touch' && !!placeAnchor;
      // Cancel (and any other menu control) must not walk or stamp the ghost.
      if (radialGesture) return true;
      if (placeParked) {
        placeParked = false;
        onPlacementParked?.(false);
      }
      const g = placementGround(e.clientX, e.clientY, e.pointerType);
      // Sitting ghost + touch: a tap confirms on up; do not re-aim on down.
      if (g && !placeTouchConfirm) placeAnchor = posePlacement(g.x, g.z);
      return true;
    }

    // Sync only - GPU picks here starve the picker and race pointerup.
    // Touch: still-hold is one-finger pan; cast is double-tap on enemy/ground.
    radialGesture = Boolean(isRadialOpen?.() && hitRadial?.(e.clientX, e.clientY));
    radialBuildingRepeat = buildingDoubleTapThroughMenu(
      lastTap,
      performance.now(),
      e.clientX,
      e.clientY,
      DOUBLE_MS,
      DOUBLE_PX,
    );
    // The option under this press appeared on the building. Don't train it.
    if (radialGesture && !radialBuildingRepeat) armUnitQueueHold(e.clientX, e.clientY, e.pointerId);
    else clearUnitQueueHold();
    if (!radialGesture && e.pointerType !== 'touch') void armAbilityHold(e.clientX, e.clientY);
    return true;
  }

  function handlePointerMove(e) {
    if (!canUseInput()) return false;
    if (unitHold && e.pointerId === unitHold.pointerId) {
      unitHold.x = e.clientX;
      unitHold.y = e.clientY;
    }

    // Chip / control-group press holds the gesture - no box-select.
    if (selHudGesture || ctrlGroupGesture != null) return true;

    previewArmedWaypoint(e.clientX, e.clientY);

    if (isPlacing()) {
      if (isRadialOpen?.()) void onRadialHover?.(e.clientX, e.clientY);
      if (radialGesture) return true;

      const g = isPlacingRally?.()
        ? renderer.screenToGround?.(e.clientX, e.clientY)
        : placementGround(e.clientX, e.clientY, e.pointerType);
      if (!g) return true;

      if (isPlacingRally?.()) {
        onRallyMove?.(g.x, g.z);
        return true;
      }

      if (
        placeTouchConfirm &&
        placeDownKind === 'preview' &&
        e.pointerType === 'touch' &&
        lmbDownPos &&
        Math.hypot(e.clientX - lmbDownPos.x, e.clientY - lmbDownPos.y) > DRAG_THRESHOLD_PX
      ) {
        placeTouchConfirm = false;
      }
      if (placementHoverFollowsPointer({
        confirming: placeTouchConfirm && placeDownKind === 'preview',
        previewDragging: placeDownKind === 'preview' && !placeTouchConfirm,
        pointerType: e.pointerType,
      })) {
        placeParked = false;
        placeAnchor = posePlacement(g.x, g.z);
      }
      return true;
    }

    if (isRadialOpen?.()) {
      void onRadialHover?.(e.clientX, e.clientY);
      if (radialGesture) return true;
    }

    if (dragPointerId !== e.pointerId || !boxStart) return false;
    if (radialGesture) return true;
    const moved = Math.hypot(e.clientX - boxStart.x, e.clientY - boxStart.y);
    if (!boxDragging && moved > DRAG_THRESHOLD_PX) {
      boxDragging = true;
      abilityHoldGen++;
      clearAbilityHold();
      noteLassoPoint(boxStart.x, boxStart.y);
    }
    if (boxDragging) showSelectionBox(boxStart.x, boxStart.y, e.clientX, e.clientY);
    else {
      abilityHoldClientX = e.clientX;
      abilityHoldClientY = e.clientY;
    }
    return true;
  }

  /**
   * Normal LMB click (select unit / building / order / clear).
   * Shared by free clicks and radial misses so the menu never traps selection.
   * @param {PointerEvent} e
   * @param {{ x: number, y: number } | null} d
   * @param {{
   *   tapAt?: number,
   *   forceMove?: boolean,
   *   prevTap?: { t: number, x: number, y: number, kind: 'unit' | 'ground' | 'enemy' | 'building', typeId?: number, buildingTypeKey?: string } | null,
   *   epoch?: number,
   *   hubPassThrough?: boolean,
   *   preferFramed?: boolean,
   *   selectOnly?: boolean,
   * }} [click]
   */
  async function handleWorldClick(e, d, click = {}) {
    const tapAt = click.tapAt ?? performance.now();
    const prevTap = click.prevTap !== undefined ? click.prevTap : lastTap;
    const epoch = click.epoch ?? worldClickEpoch;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > DRAG_THRESHOLD_PX) return;
    const world = getWorld();
    const aim = clientAim(e.clientX, e.clientY);
    // One unproject for unit + building miss - GPU path still goes through pickUnitsAt.
    // A double-tap whose spot the menu now covers stays on that building.
    let hits;
    let bld = null;
    if (click.preferFramed) {
      hits = EMPTY_HITS;
      bld = radialHubFramedBuilding(
        { picked: false, onHub: true },
        selectedBuilding,
      );
    } else if (USE_GPU_PICK) {
      hits = await pickUnitsAt(e.clientX, e.clientY);
    } else {
      const ray = aim.ray();
      hits = pickUnitsAtRay(ray);
      // Defer building fill until units miss (avoid wasted building scan).
      if (hits.length === 0 || world.owner[hits[0]] !== localPlayerId) {
        bld = pickBuildingAtRay(ray);
      }
    }
    const hit = hits.length > 0 ? hits[0] : -1;
    if (!clickCurrent(epoch)) return;
    if (hit >= 0 && world.owner[hit] === localPlayerId) {
      const selected = selectedIds();
      // Riders + room on transport → embark. Otherwise always re-select (never
      // ground-move onto a friendly - full vehicles / random infantry included).
      const canEmbark =
        !click.selectOnly &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        isTransport(world.type[hit]) &&
        passengerCount(world, hit) < transportCapacityOf(world.type[hit]) &&
        selected.some((id) => id !== hit && canRideTransport(world.type[id]));
      if (canEmbark && canIssueOrders()) {
        lastTap = null;
        if (!clickCurrent(epoch)) return;
        await orderAt(aim, CMD.ATTACK_MOVE, hit, epoch);
      } else {
        const typeId = world.type[hit];
        const selectAll =
          e.ctrlKey ||
          e.metaKey ||
          (!!prevTap &&
            prevTap.kind === 'unit' &&
            prevTap.typeId === typeId &&
            tapAt - prevTap.t <= DOUBLE_MS &&
            Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) <= DOUBLE_PX);
        if (!clickCurrent(epoch)) return;
        lastTap = { t: tapAt, x: e.clientX, y: e.clientY, kind: 'unit', typeId };
        if (selectAll) {
          selectAllOfType(typeId, e.shiftKey, localPlayerId);
        } else {
          applyUnitHits(hits, localPlayerId, e.shiftKey);
        }
      }
      return;
    }

    // Idle click on a visible foreign unit → inspect (collar + HP). With own
    // troops selected this stays an attack-move so combat LMB is unchanged.
    if (hit >= 0 && inspectForeignOnClick(hasOrderableSelection(), canIssueOrders())) {
      const owner = world.owner[hit];
      const typeId = world.type[hit];
      const selectAll =
        e.ctrlKey ||
        e.metaKey ||
        (!!prevTap &&
          prevTap.kind === 'unit' &&
          prevTap.typeId === typeId &&
          tapAt - prevTap.t <= DOUBLE_MS &&
          Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) <= DOUBLE_PX);
      if (!clickCurrent(epoch)) return;
      lastTap = { t: tapAt, x: e.clientX, y: e.clientY, kind: 'unit', typeId };
      if (selectAll) selectAllOfType(typeId, e.shiftKey, owner);
      else applyUnitHits(hits, owner, e.shiftKey);
      return;
    }

    if (!click.preferFramed && USE_GPU_PICK) bld = await pickBuildingAt(e.clientX, e.clientY);
    if (!clickCurrent(epoch)) return;
    if (!click.preferFramed && !hasOrderableSelection()) {
      const flag = pickRallyFlagAt(e.clientX, e.clientY);
      if (flag) bld = flag;
    }
    if (!bld && click.hubPassThrough) {
      bld = radialHubFramedBuilding(
        { picked: false, onHub: true },
        selectedBuilding,
      );
    }
    if (bld?.kind === 'door') {
      if (hasOrderableSelection() && canIssueOrders() && !click.selectOnly) {
        if (!clickCurrent(epoch)) return;
        await orderAt(aim, CMD.ATTACK_MOVE, -1, epoch, bld);
        if (!clickCurrent(epoch)) return;
        lastTap = { t: tapAt, x: e.clientX, y: e.clientY, kind: 'enemy' };
      }
      return;
    }
    if (bld?.kind === 'rally') {
      lastTap = { t: tapAt, x: e.clientX, y: e.clientY, kind: 'rally' };
      selectSharedRallyFlag(bld, false, { clientX: e.clientX, clientY: e.clientY });
      return;
    }
    if (bld) {
      const ownBld = buildingOwnerOf(bld) === localPlayerId;
      if (ownBld || inspectForeignOnClick(hasOrderableSelection(), canIssueOrders())) {
        const typeKey = buildingTypeKeyOf(bld);
        const selectAll =
          !!typeKey &&
          (e.ctrlKey ||
            e.metaKey ||
            (!!prevTap &&
              prevTap.kind === 'building' &&
              prevTap.buildingTypeKey === typeKey &&
              tapAt - prevTap.t <= DOUBLE_MS &&
              Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) <= DOUBLE_PX));
        if (!clickCurrent(epoch)) return;
        lastTap = typeKey
          ? { t: tapAt, x: e.clientX, y: e.clientY, kind: 'building', buildingTypeKey: typeKey }
          : null;
        const ptr = { clientX: e.clientX, clientY: e.clientY };
        if (selectAll && typeKey) {
          selectAllBuildingsOfType(typeKey, e.shiftKey, bld, ptr, buildingOwnerOf(bld));
        } else if (!e.shiftKey && ownBld && buildingReselectArms(bld)) {
          clearUnitSelection();
          armBuildingWaypoint(e.clientX, e.clientY);
        } else {
          clearUnitSelection();
          setBuildingSelection([bld], e.shiftKey, bld, ptr);
        }
        return;
      }
    }

    // Hub frames the selected building - a miss must not rally / deselect.
    if (click.hubPassThrough) return;

    // Bumper tap is select-only - do not a-move / rally / wipe on a miss.
    if (click.selectOnly) return;

    if (hasOrderableSelection() && canIssueOrders()) {
      if (!clickCurrent(epoch)) return;
      // Double-tap enemy/ground → cast (first tap already a-moved; do not delay it).
      const castEligible =
        !!prevTap &&
        (prevTap.kind === 'ground' || prevTap.kind === 'enemy') &&
        tapAt - prevTap.t <= DOUBLE_MS &&
        Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) <= DOUBLE_PX;
      if (castEligible) {
        lastTap = null;
        castAbilityAt(e.clientX, e.clientY, e.pointerType);
        return;
      }
      const hostileBld =
        bld?.kind === 'building' && buildingOwnerOf(bld) !== localPlayerId;
      const orderKind =
        (hit >= 0 && world.owner[hit] !== localPlayerId) || hostileBld
          ? 'enemy'
          : 'ground';
      await orderAt(aim, CMD.ATTACK_MOVE, hit, epoch, bld);
      if (!clickCurrent(epoch)) return;
      lastTap = { t: tapAt, x: e.clientX, y: e.clientY, kind: orderKind };
      return;
    }

    if (hasRallySelection() && canIssueOrders()) {
      if (!clickCurrent(epoch)) return;
      const g = renderer.screenToGround?.(e.clientX, e.clientY);
      if (g) rallyOrderAt(g.x, g.z, CMD.ATTACK_MOVE);
      lastTap = { t: tapAt, x: e.clientX, y: e.clientY, kind: 'ground' };
      return;
    }

    if (!clickCurrent(epoch)) return;
    lastTap = null;
    clearSelection();
  }

  async function handlePointerUp(e) {
    if (e.button !== 0 && e.type !== 'pointercancel') return false;
    if (dragPointerId === null) return false;
    if (e.pointerId !== dragPointerId && e.type !== 'pointercancel') return false;

    // Stop the hold before any await so a late tick cannot train after release.
    const releasedHold = unitHold;
    clearUnitQueueHold();
    const deliverRadialPick = (picked) => {
      if (releasedHold && releasedHold.fired > 0 && unitQueueKey(picked) === releasedHold.id) return;
      onRadialPick?.(picked);
    };

    // Capture before any await - GPU picks under stress can take longer than DOUBLE_MS.
    const tapAt = performance.now();
    const d = lmbDownPos;
    lmbDownPos = null;
    const wasDragging = boxDragging;
    const holdCast = abilityHoldFired;
    const wasRadialGesture = radialGesture;
    const wasBuildingRepeat = radialBuildingRepeat;
    const wasSelHud = selHudGesture;
    const wasCtrlGroup = ctrlGroupGesture;
    const ctrlHoldAssigned = ctrlGroupHoldFired;
    boxDragging = false;
    abilityHoldFired = false;
    radialGesture = false;
    radialBuildingRepeat = false;
    selHudGesture = false;
    ctrlGroupGesture = null;
    ctrlGroupHoldFired = false;
    abilityHoldGen++;
    clearAbilityHold();
    clearCtrlGroupHold();

    // Snapshot before this click mutates lastTap (unit/building double-select-all).
    const prevTap = lastTap;

    if (canUseInput() && e.type !== 'pointercancel') {
      if (wasCtrlGroup != null) {
        if (!ctrlHoldAssigned) tapControlGroup(wasCtrlGroup);
        lastTap = null;
      } else if (wasSelHud) {
        // One click keeps the units already in the portrait. Double-click
        // (or ctrl) selects every match on the map. The row recenters after
        // a narrow, so a second press on the first spot still counts.
        const slot = renderer.pickSelectionHud?.(e.clientX, e.clientY)
          ?? (selHudRepeat ? lastHudTap?.slot : null);
        if (slot != null) {
          const allOnMap = !!(
            e.ctrlKey
            || e.metaKey
            || (selHudRepeat && lastHudTap && hudSlotSame(lastHudTap.slot, slot))
          );
          selectHudSlot(slot, e.shiftKey, allOnMap);
          lastHudTap = { t: tapAt, x: e.clientX, y: e.clientY, slot };
        } else {
          lastHudTap = null;
        }
        selHudRepeat = false;
        lastTap = null;
      } else if (isPlacing()) {
        let radialHandled = false;
        let radialKind = 'world';
        let picked = null;
        if (isRadialOpen?.() || wasRadialGesture) {
          picked = await pickRadialOption?.(e.clientX, e.clientY);
          radialKind = radialClickKind({
            picked: !!picked,
            onHub: hitRadialHub?.(e.clientX, e.clientY),
            onChrome: wasRadialGesture || !!hitRadial?.(e.clientX, e.clientY),
          });
        }
        if (isPlacingRally?.()) {
          if (radialKind === 'pick') {
            lastTap = null;
            deliverRadialPick(picked);
            radialHandled = true;
          } else if (radialKind === 'hub' || radialKind === 'chrome') {
            lastTap = null;
            radialHandled = true;
          }
          if (!radialHandled) {
            if (
              d &&
              Math.hypot(e.clientX - d.x, e.clientY - d.y) <= DRAG_THRESHOLD_PX
            ) {
              const g = renderer.screenToGround?.(e.clientX, e.clientY);
              if (g && canIssueOrders()) onRallyConfirm?.(g.x, g.z);
            }
          }
        } else {
          const tap =
            d &&
            Math.hypot(e.clientX - d.x, e.clientY - d.y) <= DRAG_THRESHOLD_PX;
          const ray = tap
            ? renderer.clientPickingRay?.(e.clientX, e.clientY) ?? null
            : null;
          if (tap && hitRadialHub?.(e.clientX, e.clientY)) radialKind = 'hub';
          const release = placementReleaseKind({
            downKind: placeDownKind,
            tap,
            pointerType: e.pointerType,
            ghostReady: placeTouchConfirm,
            radialKind,
            tapKind: placementTapKind(
              radialKind,
              tap ? pickBuildingAtRay(ray) : null,
            ),
          });
          lastTap = null;
          if (release === 'pick') {
            deliverRadialPick(picked);
          } else if (release === 'exit') {
            cancelPlacement();
          } else if (release === 'confirm' && canIssueOrders()) {
            confirmPlacementOn(renderer.screenToGround?.(e.clientX, e.clientY));
          }
        }
        resetPlaceGesture();
      } else {
        let radialHandled = false;
        if (isRadialOpen?.() || wasRadialGesture) {
          // One radial pick on click only (not on move / down).
          const picked = await pickRadialOption?.(e.clientX, e.clientY);
          const kind = radialClickKind({
            picked: !!picked,
            onHub: hitRadialHub?.(e.clientX, e.clientY),
            onChrome: wasRadialGesture || !!hitRadial?.(e.clientX, e.clientY),
          });
          if (
            kind === 'hub'
            || ((kind === 'pick' || kind === 'chrome') && wasBuildingRepeat)
          ) {
            // Hole, or the same spot the menu just covered: re-select / select-all.
            const epoch = ++worldClickEpoch;
            await handleWorldClick(e, d, {
              tapAt,
              prevTap,
              epoch,
              hubPassThrough: true,
              preferFramed: wasBuildingRepeat,
            });
            radialHandled = true;
          } else if (kind === 'pick') {
            lastTap = null;
            deliverRadialPick(picked);
            radialHandled = true;
          } else if (kind === 'chrome') {
            // Ring / near-option gesture - keep menu, no world click.
            lastTap = null;
            radialHandled = true;
          }
        }

        if (!radialHandled) {
          if (holdCast) {
            // Ability already issued on hold - swallow click so we don't also attack-move.
            lastTap = null;
          } else if (wasDragging && boxStart) {
            lastTap = null;
            marqueeSelect(boxStart.x, boxStart.y, e.clientX, e.clientY, e.shiftKey);
          } else {
            const epoch = ++worldClickEpoch;
            await handleWorldClick(e, d, { tapAt, prevTap, epoch });
          }
        }
      }
    }

    hideSelectionBox();
    boxStart = null;
    dragPointerId = null;
    return true;
  }

  /**
   * Gamepad LB / explicit A-move at a screen point. Picks hostiles / nodes;
   * does not re-select friendlies (that's LMB).
   */
  function attackMoveAt(clientX, clientY) {
    return attackMoveWith(clientAim(clientX, clientY), USE_GPU_PICK ? { clientX, clientY } : null);
  }

  /** Headset trigger A-move along a world ray. */
  function attackMoveAtRay(ray) {
    return ray ? attackMoveWith(rayAim(ray), null) : false;
  }

  /**
   * @param {OrderAim} aim
   * @param {{ clientX: number, clientY: number } | null} gpu screen point for the GPU pick path
   */
  function attackMoveWith(aim, gpu) {
    if (!canIssueOrders() || isPlacing()) return false;
    if (inputLatency.enabled) {
      inputLatency.begin(gpu ? 'attack-move-pointer' : 'attack-move');
    }
    if (hasRallySelection()) {
      lastTap = null;
      const g = aim.ground();
      if (!g) return false;
      return rallyOrderAt(g.x, g.z, CMD.ATTACK_MOVE);
    }
    if (!hasOrderableSelection()) return false;
    lastTap = null;
    const epoch = ++worldClickEpoch;
    void (async () => {
      let hit = -1;
      let bld = null;
      if (gpu) {
        hit = await pickUnitAt(gpu.clientX, gpu.clientY);
        if (!clickCurrent(epoch)) return;
        bld = await pickBuildingAt(gpu.clientX, gpu.clientY);
      } else {
        const ray = aim.ray();
        const hits = pickUnitsAtRay(ray);
        hit = hits.length > 0 ? hits[0] : -1;
        bld = pickBuildingAtRay(ray);
      }
      if (!clickCurrent(epoch)) return;
      await orderAt(aim, CMD.ATTACK_MOVE, hit, epoch, bld);
    })();
    return true;
  }

  /**
   * Trigger pressure 0..1. Omitted opts keep the pressure from the last sample.
   * @param {{ pressure?: number }} [opts]
   */
  function readBrushPressure(opts) {
    if (opts && Number.isFinite(opts.pressure)) {
      const p = opts.pressure;
      brushPressure = p > 1 ? 1 : p < 0 ? 0 : p;
    }
    return brushPressure;
  }

  /**
   * Gamepad LT / RT - paint a brush lasso at the aim. Radius follows trigger
   * pressure. A squeeze paints the disk even when the aim stays put.
   * @param {number} clientX
   * @param {number} clientY
   * @param {{ pressure?: number }} [opts]
   */
  function beginSelectDrag(clientX, clientY, opts) {
    if (!canUseInput()) return false;
    if (dragPointerId != null && dragPointerId !== PAD_SELECT_PTR) return false;
    hideSelectionBox();
    boxStart = { x: clientX, y: clientY };
    lmbDownPos = { x: clientX, y: clientY };
    dragPointerId = PAD_SELECT_PTR;
    const pressure = readBrushPressure(opts);
    boxDragging = pressure >= BRUSH_PAINT_PRESSURE;
    brushR = stepBrushRadius(0, brushRadiusTarget(pressure));
    appendBrushStamps(brushStamps, clientX, clientY, brushR);
    showBrushLasso(clientX, clientY);
    return true;
  }

  /**
   * @param {number} clientX
   * @param {number} clientY
   * @param {{ pressure?: number }} [opts]
   */
  function updateSelectDrag(clientX, clientY, opts) {
    if (!canUseInput() || dragPointerId !== PAD_SELECT_PTR || !boxStart) return false;
    const pressure = readBrushPressure(opts);
    if (pressure >= BRUSH_PAINT_PRESSURE) boxDragging = true;
    brushR = stepBrushRadius(brushR, brushRadiusTarget(pressure));
    const moved = Math.hypot(clientX - boxStart.x, clientY - boxStart.y);
    if (!boxDragging && moved > DRAG_THRESHOLD_PX) boxDragging = true;
    appendBrushStamps(brushStamps, clientX, clientY, brushR);
    showBrushLasso(clientX, clientY);
    return true;
  }

  /**
   * @param {number} clientX
   * @param {number} clientY
   * @param {boolean} [add]
   */
  function endSelectDrag(clientX, clientY, add = false) {
    if (dragPointerId !== PAD_SELECT_PTR) return false;
    const start = boxStart;
    const wasDragging = boxDragging;
    const r = brushR;
    const stamps = brushStamps.slice();
    boxDragging = false;
    if (canUseInput() && start) {
      if (wasDragging) {
        lastTap = null;
        appendBrushStamps(stamps, clientX, clientY, r);
        const loop = brushOuterLoop(brushViewStamps(stamps, clientX, clientY, r));
        polySelect(loop, add);
      } else {
        const epoch = ++worldClickEpoch;
        void handleWorldClick(
          { clientX, clientY, shiftKey: !!add, ctrlKey: false, metaKey: false },
          start,
          { selectOnly: true, epoch },
        );
      }
    }
    hideSelectionBox();
    boxStart = null;
    dragPointerId = null;
    lmbDownPos = null;
    return true;
  }

  function cancelSelectDrag() {
    if (dragPointerId !== PAD_SELECT_PTR) return false;
    hideSelectionBox();
    boxStart = null;
    dragPointerId = null;
    lmbDownPos = null;
    boxDragging = false;
    return true;
  }

  /**
   * Right-click a friendly vehicle with riders selected: those riders walk in.
   * @returns {boolean} true when the click was a board (issued or dropped as stale)
   */
  function issueBoardTransport(hit, ids, epoch) {
    if (hit < 0 || !ids?.length) return false;
    const world = getWorld();
    if (world.owner[hit] !== localPlayerId || !isTransport(world.type[hit])) return false;
    if (ids.every((id) => id === hit)) return false;
    const assignments = assignNearestRidersToTransport(world, hit, ids);
    if (assignments.length === 0) return false;
    if (epoch !== undefined && !clickCurrent(epoch)) return true;
    const moveIds = [...assignments.map((a) => a.riderId), hit];
    const { tx, ty } = moveDestinations(
      moveIds,
      fx.toFloat(world.px[hit]),
      fx.toFloat(world.py[hit]),
    );
    enqueueCommand({
      type: CMD.MOVE,
      entities: moveIds,
      tx,
      ty,
      transportAssignments: assignments,
    });
    for (let a = 0; a < assignments.length; a++) deselectEntity(assignments[a].riderId);
    selectEntity(hit);
    clearBuildingSelection();
    syncSelectionSquad();
    onSelectionChanged?.();
    playVillagerMove();
    return true;
  }

  /** Selected units are vehicles with free seats and nobody who should walk in themselves. */
  function selectionIsPickupTransport(world, ids) {
    let room = false;
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k];
      if (!isTransport(world.type[id])) return false;
      if (passengerCount(world, id) < transportCapacityOf(world.type[id])) room = true;
    }
    return room;
  }

  /**
   * Vehicle selected: right-click drives it onto nearby friendly riders and loads them.
   * Riders hold. A click on empty ground with nobody close is not a pickup.
   */
  function issueTransportPickup(ids, aim, hit) {
    const world = getWorld();
    if (!selectionIsPickupTransport(world, ids)) return false;
    const g = aim.ground();
    if (!g) return false;
    const x = fx.fromFloat(g.x);
    const y = fx.fromFloat(g.z);
    const focus =
      hit >= 0 &&
      world.owner[hit] === localPlayerId &&
      canRideTransport(world.type[hit])
        ? hit
        : -1;
    const riders = listPickupCandidates(world, localPlayerId, focus, x, y);
    if (riders.length === 0) return false;
    const assignments = assignTransportsToRiders(world, ids, riders);
    if (assignments.length === 0) return false;
    const transports = [];
    const seen = new Set();
    for (let a = 0; a < assignments.length; a++) {
      const id = assignments[a].transportId;
      if (seen.has(id)) continue;
      seen.add(id);
      transports.push(id);
    }
    const { tx, ty } = moveDestinations(transports, g.x, g.z);
    enqueueCommand({
      type: CMD.MOVE,
      entities: transports,
      tx,
      ty,
      transportPickup: assignments,
    });
    onOrder?.(g.x, g.z, g.y, CMD.MOVE);
    playVillagerMove();
    return true;
  }

  /**
   * RMB tap (no pan) / touch 2-finger when no build UI - force MOVE to ground.
   * Ignores enemies. A friendly vehicle loads selected riders; a selected
   * vehicle drives over and picks riders up. Camera latches pan + click together.
   */
  function forceMoveAt(clientX, clientY) {
    return forceMoveWith(clientAim(clientX, clientY));
  }

  /** Headset trigger force-move along a world ray. */
  function forceMoveAtRay(ray) {
    return ray ? forceMoveWith(rayAim(ray)) : false;
  }

  /** @param {OrderAim} aim */
  function forceMoveWith(aim) {
    if (!canIssueOrders() || isPlacing()) return false;
    if (inputLatency.enabled) inputLatency.begin('force-move');
    if (hasRallySelection()) {
      lastTap = null;
      const g = aim.ground();
      if (!g) return false;
      return rallyOrderAt(g.x, g.z, CMD.MOVE);
    }
    if (!hasOrderableSelection()) return false;
    lastTap = null;
    const ids = selectedIds();
    const ray = aim.ray();
    const hits = pickUnitsAtRay(ray);
    const hit = hits.length > 0 ? hits[0] : -1;
    if (issueBoardTransport(hit, ids)) return true;
    if (issueTransportPickup(ids, aim, hit)) return true;
    const structHit = pickBuildingAtRay(ray);
    if (structHit?.kind === 'door') {
      const epoch = ++worldClickEpoch;
      void orderAt(aim, CMD.ATTACK_MOVE, -1, epoch, structHit);
      return true;
    }
    // Agora / camp / mine: aim at the building itself so a carried load is handed in.
    const dropPt = friendlyDepositCenter(structHit);
    if (dropPt) {
      const epoch = ++worldClickEpoch;
      void orderAt(aimAtPoint(aim, dropPt.x, dropPt.z), CMD.MOVE, -1, epoch);
      return true;
    }
    if (tryGatherAim(aim)) return true;
    const epoch = ++worldClickEpoch;
    void orderAt(aim, CMD.MOVE, -1, epoch);
    return true;
  }

  /**
   * Own finished agora, camp, mine, or attached silo under the cursor.
   * Coordinates are world floats (the client building snapshot).
   * @returns {{ x: number, z: number } | null}
   */
  function friendlyDepositCenter(hit) {
    if (!hit || hit.kind === 'door') return null;
    if (hit.kind === 'agora') {
      const a = getAgoras?.()?.[hit.index];
      if (!a || (a.owner | 0) !== (localPlayerId | 0)) return null;
      return { x: a.x, z: a.z };
    }
    if (hit.kind !== 'building') return null;
    const buildings = getBuildings?.() ?? [];
    const b = buildings[hit.index];
    if (!b || (b.owner | 0) !== (localPlayerId | 0) || !isBuildingAlive(b)) return null;
    if (b.built != null && (b.built | 0) === 0) return null;
    if (b.type !== 'camp' && b.type !== 'mine' && b.type !== 'silo') return null;
    if (b.type === 'silo' && !siloIsAttached(buildings, b, 'world', getWorld())) return null;
    return { x: b.x, z: b.z };
  }

  /** @param {OrderAim} aim @param {number} x @param {number} z @returns {OrderAim} */
  function aimAtPoint(aim, x, z) {
    const y = renderer.groundYAt?.(x, z) ?? aim.ground()?.y ?? 0;
    return {
      ray: () => aim.ray(),
      ground: () => ({ x, y, z }),
      unit: () => aim.unit(),
    };
  }

  function gatherNodeFromTile(field, tile, heightAt) {
    if (tile < 0) return null;
    const w = field.width | 0;
    const half = field.worldHalfF ?? (w * TILE_SIZE_F) / 2;
    const halfZ = ((field.height | 0) * TILE_SIZE_F) / 2 || half;
    const x = ((tile % w) + 0.5) * TILE_SIZE_F - half;
    const z = (((tile / w) | 0) + 0.5) * TILE_SIZE_F - halfZ;
    return { tile, x, z, y: heightAt(x, z) };
  }

  /** Built farm mesh → its food tile. -1 when the ray misses the barn. */
  function farmGatherTile(field, ray) {
    if (!ray || !renderer.pickStructureOnRay) return -1;
    const hit = renderer.pickStructureOnRay(ray, (h) => {
      if (h.kind !== 'building') return false;
      const b = getBuildings?.()?.[h.index];
      return b?.type === 'farm' && isBuildingAlive(b);
    });
    if (!hit) return -1;
    const b = getBuildings?.()?.[hit.index];
    if (!b) return -1;
    const half = field.worldHalfF ?? (field.width * TILE_SIZE_F) / 2;
    const tx = Math.floor((b.x + half) / TILE_SIZE_F);
    const tz = Math.floor((b.z + half) / TILE_SIZE_F);
    if (tx < 0 || tz < 0 || tx >= field.width || tz >= field.height) return -1;
    const tile = tz * field.width + tx;
    if (!field.foodNode?.[tile]) return -1;
    return tile;
  }

  /**
   * Harvestable under the cursor. Trees and rocks use their mesh; a farm uses
   * the barn mesh. A click that reaches the ground first is not a gather.
   * @returns {{ tile: number, x: number, z: number, y: number } | null}
   */
  function resolveGatherAim(aim) {
    const field = getField?.();
    if (!field?.treeStock) return null;
    const ray = aim.ray();
    const g = aim.ground();
    const half = field.worldHalfF ?? (field.width * TILE_SIZE_F) / 2;
    const heightAt = (x, z) => renderer.groundYAt?.(x, z) ?? 0;
    const groundT = ray && g ? rayTToPoint(ray, g.x, g.y, g.z) : null;
    const clip = groundT != null && groundT > 0 ? groundT + 0.05 : 400;
    let tile = -1;
    const meshTile = renderer.pickGatherOnRay?.(ray, clip);
    if (typeof meshTile === 'number' && meshTile >= 0) tile = meshTile;
    if (tile < 0) tile = farmGatherTile(field, ray);
    // Models not up yet - the shorter column is only a stand-in.
    if (tile < 0 && typeof meshTile !== 'number') {
      tile = pickGatherNodeOnRay(field, ray, { maxT: clip, heightAt });
    }
    // Ray missed the triangles (gap, or the click is the blocked pad under
    // the mesh). The node's own footprint still starts a gather; empty
    // ground beside it does not.
    if (tile < 0 && g) {
      const tx = Math.floor((g.x + half) / TILE_SIZE_F);
      const tz = Math.floor((g.z + half) / TILE_SIZE_F);
      if (tx >= 0 && tz >= 0 && tx < field.width && tz < field.height) {
        tile = gatherNodeTileAt(field, tx, tz);
      }
    }
    return gatherNodeFromTile(field, tile, heightAt);
  }

  /**
   * RMB on a tree / rock: villagers gather; everyone else still force-moves.
   * Returns true when any command was issued (skips the terrain force-move).
   */
  function tryGatherAim(aim) {
    if (!hasSelectedGatherVillager()) return false;
    const node = resolveGatherAim(aim);
    if (!node) return false;
    return issueGatherAtNode(selectedIds(), node, CMD.MOVE);
  }

  function hasGatherVillager(ids) {
    const world = getWorld();
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k];
      if (world.owner[id] === localPlayerId && isVillagerLine(world.type[id])) return true;
    }
    return false;
  }

  function hasSelectedGatherVillager() {
    compactSelection();
    const world = getWorld();
    for (let k = 0; k < selCount; k++) {
      const id = selIds[k];
      if (world.owner[id] !== localPlayerId) continue;
      if (world.carriedBy?.[id] >= 0) continue;
      if (isVillagerLine(world.type[id])) return true;
    }
    return false;
  }

  /** Villagers vs everyone else. Soldiers never take GATHER. */
  function splitGatherSelection(ids) {
    const world = getWorld();
    const villagers = [];
    const rest = [];
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k];
      if (world.owner[id] === localPlayerId && isVillagerLine(world.type[id])) {
        villagers.push(id);
      } else {
        rest.push(id);
      }
    }
    return { villagers, rest };
  }

  /**
   * Harvest the node with selected villagers. Non-villagers keep `cmdType` to
   * the node (mixed RMB used to return after gather and drop the army move).
   * @returns {boolean} true when a command was issued
   */
  function issueGatherAtNode(ids, node, cmdType, epoch, defensive = false) {
    const { villagers, rest } = splitGatherSelection(ids);
    if (villagers.length === 0) return false;
    if (epoch !== undefined && !clickCurrent(epoch)) return true;
    enqueueCommand({
      type: CMD.GATHER,
      entities: villagers,
      tile: node.tile,
      defensive: defensive ? 1 : 0,
    });
    pingGatherOrder(node, cmdType);
    if (rest.length > 0) {
      const { tx, ty } = moveDestinations(rest, node.x, node.z);
      enqueueCommand({ type: cmdType, entities: rest, tx, ty });
    }
    playVillagerMove();
    return true;
  }

  /**
   * Tree/rock flash always; attack/move arrow too when the selection isn't a
   * lone villager (group or mixed click).
   */
  function pingGatherOrder(node, sourceCmd) {
    const extra = selCount > 1 ? { arrow: sourceCmd } : undefined;
    onOrder?.(node.x, node.z, node.y, CMD.GATHER, node.tile, extra);
  }

  /**
   * Harvestable tile under a ground click, used before scenery meshes load.
   * A tree or food pad must be the tile itself (farms: the 3×3 pad). A rock
   * only counts when the click is inside that rock's footprint.
   */
  function gatherNodeTileAt(field, tx, tz) {
    const w = field.width;
    const inTile = tz * w + tx;
    if (inTile < 0 || inTile >= field.treeStock.length) return -1;
    if ((field.treeStock[inTile] | 0) > 0) return inTile;
    const foodNode = field.foodNode;
    if (foodNode) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = tx + dx;
          const z = tz + dz;
          if (x < 0 || z < 0 || x >= w || z >= field.height) continue;
          if (foodNode[z * w + x]) return z * w + x;
        }
      }
    }
    const rockStock = field.rockStock;
    const sceneryType = field.sceneryType;
    if (!rockStock || !sceneryType) return -1;
    let best = -1;
    let bestD = Infinity;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = tx + dx;
        const z = tz + dz;
        if (x < 0 || z < 0 || x >= w || z >= field.height) continue;
        const t = z * w + x;
        const kind = sceneryType[t] | 0;
        if (kind < SCENERY.ROCK_PLAIN) continue;
        const stock = rockStock[t] | 0;
        if (stock <= 0) continue;
        const foot = rockFootprintRadiusForStock(kind, stock);
        if (foot < 0 || dx * dx + dz * dz > (foot + 0.5) * (foot + 0.5)) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
    }
    return best;
  }

  function cancelDrag() {
    worldClickEpoch++;
    abilityHoldGen++;
    clearAbilityHold();
    clearCtrlGroupHold();
    clearUnitQueueHold();
    abilityHoldFired = false;
    radialGesture = false;
    radialBuildingRepeat = false;
    selHudGesture = false;
    ctrlGroupGesture = null;
    ctrlGroupHoldFired = false;
    resetPlaceGesture();
    hideSelectionBox();
    boxStart = null;
    dragPointerId = null;
    lmbDownPos = null;
    boxDragging = false;
  }

  /**
   * Ground under the aim. Touch reads above the finger; a miss there
   * falls back to the contact so the top edge of the screen still places.
   */
  function placementGround(clientX, clientY, pointerType) {
    const p = touchPlacementPoint(clientX, clientY, pointerType);
    const hit = renderer.screenToGround?.(p.x, p.y);
    if (hit || pointerType !== 'touch') return hit ?? null;
    return renderer.screenToGround?.(clientX, clientY) ?? null;
  }

  /**
   * Aim walks the ghost (mouse hover, touch preview, pad leash).
   */
  function previewPlacementAt(clientX, clientY) {
    if (!canUseInput() || !isPlacing()) return false;
    return previewPlacementOn(renderer.screenToGround?.(clientX, clientY));
  }

  function previewPlacementAtRay(ray) {
    if (!canUseInput() || !isPlacing() || !ray) return false;
    return previewPlacementOn(renderer.rayToGround?.(ray));
  }

  function previewPlacementOn(g) {
    if (!g) return false;
    if (isPlacingRally?.()) {
      onRallyMove?.(g.x, g.z);
      return true;
    }
    if (placeParked) {
      placeParked = false;
      onPlacementParked?.(false);
    }
    placeAnchor = posePlacement(g.x, g.z);
    return true;
  }

  /**
   * Pad trigger hold and the headset grip used to orbit the ghost. Facing
   * now comes from the aim inside the plot, so this is the same walk.
   */
  function rotatePlacementAt(clientX, clientY) {
    return previewPlacementAt(clientX, clientY);
  }

  function rotatePlacementAtRay(ray) {
    return previewPlacementAtRay(ray);
  }

  /**
   * Gamepad A / LB / RB - stamp at the aim (or last preview).
   */
  function confirmPlacementAt(clientX, clientY) {
    if (!canIssueOrders() || !isPlacing()) return false;
    return confirmPlacementOn(renderer.screenToGround?.(clientX, clientY));
  }

  function confirmPlacementAtRay(ray) {
    if (!canIssueOrders() || !isPlacing()) return false;
    return confirmPlacementOn(ray ? renderer.rayToGround?.(ray) : null);
  }

  function confirmPlacementOn(g) {
    if (isPlacingRally?.()) {
      if (!g) return false;
      onRallyConfirm?.(g.x, g.z);
      return true;
    }
    if (!placeAnchor && g) posePlacement(g.x, g.z);
    const at = placeAnchor;
    if (!at) return false;
    if (onPlacementConfirm?.(at.x, at.z, currentYaw()) === true) {
      placeParked = false;
      placeAnchor = null;
      onPlacementParked?.(false);
      return true;
    }
    return false;
  }

  /**
   * Legacy bumper snap. Rally has no facing. Aim inside the plot sets facing.
   */
  function nudgePlacementYaw(dir) {
    if (!canUseInput() || !isPlacing() || isPlacingRally?.()) return false;
    const sign = Math.sign(Number(dir) || 0);
    if (!sign) return false;
    const yaw = snapBuildingYaw(currentYaw() + BUILDING_YAW_SNAP * sign);
    setPlacementYaw?.(yaw);
    if (placeAnchor) emitPlacementGhost(placeAnchor.x, placeAnchor.z, yaw);
    return true;
  }

  /** Esc while placing - cancel ghost and return to the agora radial. */
  function cancelPlacement() {
    if (!isPlacing()) return false;
    clearPlacementPark();
    if (isPlacingRally?.()) {
      onRallyCancel?.();
      return true;
    }
    setPlacingType?.(null);
    onPlacementCancel?.();
    return true;
  }

  /**
   * RMB tap: cancel placement / close build UI. An armed production building
   * keeps its selection so forceMoveAt can plant a force-move rally.
   */
  function dismissMenus() {
    if (!canUseInput()) return false;
    if (isPlacing()) {
      lastTap = null;
      clearBuildingSelection();
      return true;
    }
    if (hasRallySelection()) return false;
    const hadUi =
      selectedBuilding != null ||
      selectedBuildings.length > 0 ||
      Boolean(isRadialOpen?.());
    if (!hadUi) return false;
    lastTap = null;
    clearBuildingSelection();
    return true;
  }

  function hasBuildUi() {
    return twoFingerConsumesBuildUi(
      isPlacing(),
      selectedBuilding != null || selectedBuildings.length > 0,
      Boolean(isRadialOpen?.()),
    );
  }

  /**
   * Touch 2-finger tap - leave placement and building selection (including
   * rally). Unlike dismissMenus, this does not spare production buildings
   * for a force-move rally.
   */
  function backOutBuildUi() {
    if (!canUseInput() || !hasBuildUi()) return false;
    lastTap = null;
    clearBuildingSelection();
    return true;
  }

  // Boot / first wire-up: home agora is already on the table. Match resets
  // go through resetControlGroups() and bind again.
  bindOwnedAgora();

  return {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    forceMoveAt,
    attackMoveAt,
    beginSelectDrag,
    updateSelectDrag,
    endSelectDrag,
    cancelSelectDrag,
    groundLoopSelect,
    selectAtRay,
    wouldSelectAtRay,
    attackMoveAtRay,
    forceMoveAtRay,
    castAbilityAtRay,
    castAbilityAt,
    cancelDrag,
    clearSelection,
    deselectEntity,
    cancelPlacement,
    previewPlacementAt,
    rotatePlacementAt,
    confirmPlacementAt,
    previewPlacementAtRay,
    rotatePlacementAtRay,
    confirmPlacementAtRay,
    getPlacementAnchor: () => (placeAnchor ? { x: placeAnchor.x, z: placeAnchor.z } : null),
    nudgePlacementYaw,
    dismissMenus,
    backOutBuildUi,
    hasBuildUi,
    isPlacing,
    getSelectedBuilding: () => selectedBuilding,
    setSelectedBuilding(sel) {
      disarmBuildingWaypoint();
      notifyBuildingSelected(sel);
    },
    canUseInput,
    setLocalPlayerId(id) {
      localPlayerId = id;
    },
    setSelectedBuffer(buf) {
      selectedBuf = buf;
      rebuildDenseFromBuf();
    },
    getFollowSelection() {
      const world = getWorld();
      const units = [];
      for (let k = 0; k < selCount && units.length < 48; k++) {
        const i = selIds[k];
        if (i < 0 || !world.alive[i]) continue;
        units.push(i);
      }
      return {
        units,
        buildings: selectedBuildings.map((b) => ({ kind: b.kind, index: b.index | 0 })),
      };
    },
    applyFollowSelection(unitIds, buildings) {
      const world = getWorld();
      const n = world?.count | 0;
      const units = [];
      if (unitIds) {
        const cap = Math.min(unitIds.length, 48);
        for (let k = 0; k < cap; k++) {
          const i = unitIds[k] | 0;
          if (i < 0 || i >= n || !world.alive[i]) continue;
          units.push(i);
        }
      }
      const list = [];
      if (buildings) {
        for (let i = 0; i < buildings.length && list.length < 12; i++) {
          const b = buildings[i];
          if (!b || (b.kind !== 'building' && b.kind !== 'agora')) continue;
          const index = b.index | 0;
          if (index < 0) continue;
          list.push({ kind: b.kind, index });
        }
      }
      if (sameFollowUnits(units) && sameFollowBuildings(list)) return;
      disarmBuildingWaypoint();
      clearUnitSelectionBits();
      for (let k = 0; k < units.length; k++) selectEntity(units[k], false);
      selectedBuilding = list[0] ?? null;
      selectedBuildings = list;
      onFollowSelection?.(list);
      onSelectionChanged?.();
    },
    setInputEnabled(enabled) {
      inputEnabled = Boolean(enabled);
      if (!inputEnabled) {
        abilityHoldGen++;
        clearAbilityHold();
        clearCtrlGroupHold();
        clearUnitQueueHold();
        handleControlGroupCancel();
        clearSelection();
      }
    },
    setRole(role) {
      inputEnabled = role === 'player' || role === 'livePlayer' || role === 'sandboxPlayer'
        || role === 'stagingPlayer' || role === 'spectator';
      if (!inputEnabled) {
        abilityHoldGen++;
        clearAbilityHold();
        clearCtrlGroupHold();
        clearUnitQueueHold();
        handleControlGroupCancel();
        clearSelection();
      }
    },
    hitControlGroupHud,
    hitSelectionHud,
    hitRadial(clientX, clientY) {
      return !!(isRadialOpen?.() && hitRadial?.(clientX, clientY));
    },
    handleControlGroupDown,
    pressControlGroup,
    armPadRally,
    previewArmedWaypoint,
    handleControlGroupUp,
    handleControlGroupCancel,
    handleControlGroupKeyDown,
    handleControlGroupKeyUp,
    clearControlGroups() {
      resetControlGroups();
    },
    syncControlGroupMarks,
  };
}
