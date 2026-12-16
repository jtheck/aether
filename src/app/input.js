// app/input.js - wires camera + game selection behind a single pointer hub.
// Mouse + touch + standard-mapping gamepad (leash cursor, LB/RB orders, LT/RT
// paint-select, B / D-pad Left cast and cancel, D-pad Up is the red group,
// L3 / R3 tap arms rally mode; hold one and press a group to add).
// Place overlay: aim walks the ghost; A / LB / RB stamp, B cancels, triggers yaw.
// Pad play hides the OS pointer and shows the field mark. Mouse motion or
// click yields both so a pad on the desk cannot steal the camera.
// The mouse pans from a band at the screen edge (arrow-key speed at the rim).
// Menu A on a text field opens the in-game keyboard.

import { createGameInput } from './input/gameInput.js';
import { setupPointerHub } from './input/pointerHub.js';
import { createTouchAdapter } from './input/touchAdapter.js';
import { canvasAimClient, setPadOsCursorHidden, shouldYieldPadToPointer } from './input/gamepadCursor.js';
import { createGamepadAdapter } from './input/gamepad.js';
import { createEdgeScroll } from './input/edgeScroll.js';
import { getEdgeScroll } from './settings.js';
import { openOsKbd } from './osKbd.js';
import { aetherSteam, createSteamOverlayGuard } from './steam.js';
import { cameraLatency } from './cameraLatency.js';
import { noteHelpControlsDevice } from './helpControlsDevice.js';

/**
 * @param {object} opts
 * @param {HTMLCanvasElement} opts.canvas
 * @param {object} opts.renderer - must expose cameraController (from createRenderer)
 * @param {object|(() => object)} opts.world
 * @param {Uint8Array} opts.selected
 * @param {number} opts.localPlayerId
 * @param {(i: number, out: {x:number,y:number,z:number}) => {x:number,y:number,z:number}} opts.getUnitWorldPos
 * @param {(cmd: object) => void} opts.enqueueCommand
 * @param {() => void} [opts.onSelectionChanged]
 * @param {(x: number, z: number, y?: number) => void} [opts.onOrder]
 * @param {(x: number, z: number, y?: number) => void} [opts.onAbilityHold]
 * @param {() => boolean} [opts.canInteract]
 * @param {() => boolean} [opts.canIssueCommands] - when false, select/inspect only (no order markers)
 * @param {() => boolean} [opts.inputActive] - gates camera + game (boot splash)
 */
export function setupInput(opts) {
  const camera = opts.renderer.cameraController;
  if (!camera) {
    throw new Error('setupInput requires renderer.cameraController');
  }

  const game = createGameInput(opts);
  const touch = createTouchAdapter({ canvas: opts.canvas, camera, game });
  const renderer = opts.renderer;
  const canvas = opts.canvas;
  const doc = typeof document !== 'undefined' ? document : null;
  const win = typeof window !== 'undefined' ? window : null;
  let aimOx = 0;
  let aimOy = 0;
  let padAiming = false;
  function aimClient() {
    return canvasAimClient(canvas.getBoundingClientRect?.(), aimOx, aimOy);
  }
  function hideOsCursor() {
    setPadOsCursorHidden(true, doc);
  }
  function showOsCursor() {
    setPadOsCursorHidden(false, doc);
  }
  const overlay = createSteamOverlayGuard({
    steam: aetherSteam,
    window: win,
    root: win ?? globalThis,
  });
  const onCameraInput = (kind, eventAt) => {
    if (kind === 'keyboard') noteHelpControlsDevice('mouse');
    if (cameraLatency.enabled) cameraLatency.begin(kind, eventAt);
  };
  camera.setInputObserver?.(onCameraInput);
  const pad = createGamepadAdapter({
    camera,
    // Sample immediately before cameraController.tick in the renderer callback.
    // A second rAF registered after the engine can otherwise add one full frame.
    autoStart: false,
    active: opts.inputActive,
    yieldPad: () => overlay.isActive(),
    getViewport: () => canvas.getBoundingClientRect?.(),
    onAim(on, source) {
      renderer.setGamepadCursorFollow?.(on);
      // A radial still belongs to the pad. Revealing the OS pointer here leaves
      // an arrow on screen until the stick moves.
      if (on && !padAiming) hideOsCursor();
      else if (!on && padAiming && source !== 'radial') showOsCursor();
      padAiming = !!on;
    },
    onActivity() {
      noteHelpControlsDevice('gamepad');
      hideOsCursor();
    },
    onTextEdit(el) {
      openOsKbd(el);
    },
    onCursor(ox, oy) {
      aimOx = ox;
      aimOy = oy;
      renderer.setGamepadCursorOffset?.(ox, oy);
      if (!padAiming) return;
      const c = aimClient();
      if (c) game.previewArmedWaypoint?.(c.clientX, c.clientY);
    },
    onRallyArm() {
      const c = aimClient();
      game.armPadRally?.(c?.clientX ?? null, c?.clientY ?? null);
    },
    onAttackMove() {
      const c = aimClient();
      if (c) game.attackMoveAt?.(c.clientX, c.clientY);
    },
    onForceMove() {
      const c = aimClient();
      if (c) game.forceMoveAt?.(c.clientX, c.clientY);
    },
    onSelectStart(chord = {}) {
      const c = aimClient();
      if (c) game.beginSelectDrag?.(c.clientX, c.clientY, chord);
    },
    onSelectHold(chord = {}) {
      const c = aimClient();
      if (c) game.updateSelectDrag?.(c.clientX, c.clientY, chord);
    },
    onSelectEnd() {
      const c = aimClient();
      if (c) game.endSelectDrag?.(c.clientX, c.clientY);
    },
    onSelectCancel() {
      game.cancelSelectDrag?.();
    },
    onCast() {
      const c = aimClient();
      if (c) game.castAbilityAt?.(c.clientX, c.clientY);
    },
    onControlGroupDown(id) {
      game.pressControlGroup?.(id);
    },
    onControlGroupAdd(id) {
      game.handleControlGroupDown?.(id, { addNow: true });
    },
    onControlGroupUp(id) {
      game.handleControlGroupUp?.(id);
    },
    onControlGroupCancel() {
      game.handleControlGroupCancel?.();
    },
    radialOpen: () => opts.isRadialOpen?.() ?? false,
    getRadialTargets: () => opts.getRadialStickTargets?.() ?? null,
    onRadialHover: (pick) => opts.onRadialStickHover?.(pick),
    onRadialConfirm: (pick) => {
      if (pick) opts.onRadialPick?.(pick);
    },
    onRadialCancel: () => opts.onRadialCancel?.(),
    placing: () => game.isPlacing?.() ?? false,
    onPlaceAim() {
      const c = aimClient();
      if (c) game.previewPlacementAt?.(c.clientX, c.clientY);
    },
    onPlaceConfirm() {
      const c = aimClient();
      if (c) game.confirmPlacementAt?.(c.clientX, c.clientY);
    },
    onPlaceCancel() {
      game.cancelPlacement?.();
    },
    onPlaceRotateDrag() {
      const c = aimClient();
      if (c) game.rotatePlacementAt?.(c.clientX, c.clientY);
    },
  });

  function onPointerYield(e) {
    if (!shouldYieldPadToPointer(e)) return;
    showOsCursor();
    pad.yieldToPointer();
  }
  win?.addEventListener?.('pointermove', onPointerYield, { passive: true });
  win?.addEventListener?.('pointerdown', onPointerYield, { passive: true });
  win?.addEventListener?.('wheel', onPointerYield, { passive: true });

  const hub = setupPointerHub({
    canvas: opts.canvas,
    camera,
    game,
    touch,
    active: opts.inputActive,
  });

  const edgeScroll = createEdgeScroll({
    window: win,
    document: doc,
    canvas,
    camera,
    active: opts.inputActive,
    blocked: () => overlay.isActive() || !!camera.isRmbPanning?.() || !getEdgeScroll(),
  });

  return {
    pollGamepad: () => {
      pad.tick();
      edgeScroll.tick();
    },
    setLocalPlayerId: (id) => game.setLocalPlayerId(id),
    setSelectedBuffer: (buf) => game.setSelectedBuffer(buf),
    setInputEnabled: (enabled) => game.setInputEnabled(enabled),
    setRole: (role) => game.setRole(role),
    clearSelection: () => game.clearSelection(),
    clearControlGroups: () => game.clearControlGroups?.(),
    syncControlGroupMarks: () => game.syncControlGroupMarks?.(),
    handleControlGroupKeyDown: (e) => game.handleControlGroupKeyDown?.(e) ?? false,
    handleControlGroupKeyUp: (e) => game.handleControlGroupKeyUp?.(e) ?? false,
    deselectEntity: (i) => game.deselectEntity?.(i),
    cancelPlacement: () => game.cancelPlacement?.(),
    groundLoopSelect: (loop, add) => game.groundLoopSelect?.(loop, add) ?? false,
    selectAtRay: (ray, add, assist) => game.selectAtRay?.(ray, add, assist) ?? false,
    attackMoveAtRay: (ray) => game.attackMoveAtRay?.(ray) ?? false,
    forceMoveAtRay: (ray) => game.forceMoveAtRay?.(ray) ?? false,
    castAbilityAtRay: (ray) => game.castAbilityAtRay?.(ray),
    castAbilityAt: (clientX, clientY, pointerType) =>
      game.castAbilityAt?.(clientX, clientY, pointerType),
    isPlacing: () => game.isPlacing?.() ?? false,
    previewPlacementAtRay: (ray) => game.previewPlacementAtRay?.(ray) ?? false,
    rotatePlacementAtRay: (ray) => game.rotatePlacementAtRay?.(ray) ?? false,
    confirmPlacementAtRay: (ray) => game.confirmPlacementAtRay?.(ray) ?? false,
    getPlacementAnchor: () => game.getPlacementAnchor?.() ?? null,
    isRadialOpen: () => opts.isRadialOpen?.() ?? false,
    getRadialStickTargets: () => opts.getRadialStickTargets?.() ?? null,
    pickRadialAtRay: (ray) => renderer.pickRadialAtRay?.(ray) ?? null,
    hoverRadialPick: (pick) => opts.onRadialStickHover?.(pick),
    confirmRadialPick: (pick) => {
      if (pick) opts.onRadialPick?.(pick);
    },
    cancelRadial: () => opts.onRadialCancel?.(),
    pressControlGroup: (id) => game.pressControlGroup?.(id) ?? false,
    handleControlGroupDown: (id, opts) => game.handleControlGroupDown?.(id, opts) ?? false,
    handleControlGroupUp: (id) => game.handleControlGroupUp?.(id) ?? false,
    handleControlGroupCancel: () => game.handleControlGroupCancel?.() ?? false,
    getSelectedBuilding: () => game.getSelectedBuilding?.(),
    setSelectedBuilding: (sel) => game.setSelectedBuilding?.(sel),
    getFollowSelection: () => game.getFollowSelection?.() ?? { units: [], buildings: [] },
    applyFollowSelection: (units, buildings) => game.applyFollowSelection?.(units, buildings),
    dispose: () => {
      win?.removeEventListener?.('pointermove', onPointerYield);
      win?.removeEventListener?.('pointerdown', onPointerYield);
      win?.removeEventListener?.('wheel', onPointerYield);
      overlay.dispose();
      showOsCursor();
      renderer.setGamepadCursorFollow?.(false);
      camera.setInputObserver?.(null);
      pad.dispose();
      edgeScroll.dispose();
      hub.dispose();
    },
  };
}
