// Touch gesture adapter - v1's "grab the rim to orbit, center to play" model,
// rebuilt on v2's surfaces instead of globals.
//
// Parallel by default (per pointerId), with one narrow merge exception:
//   - Edge band: a rim *start* is a candidate, not a commit. A still lift is a
//     tap (units / HUD near the bezel). A still hold → pan (same as center).
//     A mostly-tangential drag: left/right zoom, top/bottom orbit. Full
//     strength in the rim, then a 2× fade so it does not carry into the field.
//     A mostly-inward drag falls through to play. Mouse LMB on the rim uses
//     this same path; field LMB stays on gameInput.
//   - Center finger: still hold → pan; a drag that gets going before that lock
//     → synth LMB (box). Travel during the hold postpones the lock so a
//     selection drag is not stolen. Still lift (even after the timer) → tap.
//   - Camera chord: two uncommitted center fingers pinch/zoom/rotate. A second
//     finger on a live pan does not select; it keeps the pan until that finger
//     moves, then the pair pinches. A finger already boxing does not join.
//     Lifting the extra finger before it moves leaves the pan alone.
//     With build UI up, a second center finger may pull a placing solo into a
//     chord so a 2-finger tap can cancel placement / building selection.
//     While placing, a 1-finger drag or the first tap sits the ghost above
//     the finger. A later tap places it. A second finger still cancels.
//   - Stationary 2-finger tap → back out of placement / building selection;
//     otherwise force-move.
//   - Parallel orders while a camera chord is already live:
//       • 1 extra finger tap → a-move / select
//       • 1 extra finger drag → box-select
//       • 2 extra fingers (simultaneous, stationary) → same as 2-finger tap
//         (second pair; does not steal the camera chord)
//   - Gameplay LMB is a single seat (gameInput): at most one solo stream;
//     a new solo take over cancels the previous. Camera pan has no such limit.
//
// Double-tap cast vs select-all lives in gameInput, not here.

import { DRAG_THRESHOLD_PX } from './gameInput.js';

/** Screen-rim band that *candidates* a finger for camera (commit on drag). */
export const EDGE_ZONE_PX = 47;
/** Visual rails sit closer to the bezel than the hit band. */
export const EDGE_ZONE_GUIDE_PX = 14;
/** After the full-strength rim, fade over this many px (2× zone). */
export const EDGE_FADE_PX = EDGE_ZONE_PX * 2;
/** Follow while the fade still has weight - not into the open field. */
const EDGE_FOLLOW_PX = EDGE_ZONE_PX + EDGE_FADE_PX;
/** v1 cameraFingerDragThreshold - move this far before rim vs tap is decided. */
export const EDGE_COMMIT_PX = 10;
const EDGE_COMMIT_SQ = EDGE_COMMIT_PX * EDGE_COMMIT_PX;
/**
 * |tangential| / path at or above this (≈63° from inward) commits camera.
 * Sloppier rim swipes still grab; a mostly-inward stroke stays a play drag.
 */
export const EDGE_ROTATE_ALIGN = 0.45;
/** Edge-drag ramps from this to 100% - short so a real grab isn't mushy. */
const EDGE_RAMP_MS = 140;
const EDGE_RAMP_START = 0.55;
/**
 * Direct yaw per tangential px (v1 zoneRotateSensitivity).
 * The old 0.00093 fed the ~19× velocity integrator; sub-threshold moves
 * died, then coalesced pointer jumps landed as steps.
 */
const EDGE_ROTATE_SENS = 0.018;
/** Direct radius per px × current radius (v1 zoneZoomSensitivity). */
const EDGE_ZOOM_SENS = 0.015;

/**
 * Full in the rim, then a smoothstep drop across the fade buffer.
 * @param {number} distPx distance to the active screen edge
 */
export function edgeCommandWeight(distPx, zonePx = EDGE_ZONE_PX, fadePx = EDGE_FADE_PX) {
  if (!(distPx > zonePx)) return 1;
  if (!(fadePx > 0) || distPx >= zonePx + fadePx) return 0;
  const t = (distPx - zonePx) / fadePx;
  return 1 - t * t * (3 - 2 * t);
}

function edgeAxisZooms(axis) {
  return axis === 'left' || axis === 'right';
}

/** Point on start→current at the latch - later deltas start here, not at pointer-down. */
function pointAtThreshold(startX, startY, x, y, thresholdPx) {
  const dx = x - startX;
  const dy = y - startY;
  const path = Math.hypot(dx, dy);
  if (!(path > 1e-6) || !(thresholdPx > 0)) return { x, y };
  const s = Math.min(1, thresholdPx / path);
  return { x: startX + dx * s, y: startY + dy * s };
}

function overshoot1d(current, start, deadzone) {
  const delta = current - start;
  const mag = Math.abs(delta);
  if (!(mag > deadzone)) return 0;
  return Math.sign(delta) * (mag - deadzone);
}

function mountEdgeZoneGuides(canvas) {
  if (typeof document === 'undefined' || !document.body) return () => {};
  if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return () => {};

  const layer = document.createElement('div');
  layer.id = 'edge-zone-guides';
  layer.setAttribute('aria-hidden', 'true');
  // Above the WebGPU canvas; below HUD (10001+). pointer-events stay off.
  layer.style.cssText = 'position:fixed;pointer-events:none;z-index:10000;';

  const fade =
    'linear-gradient(to bottom,transparent,rgba(244,240,228,0.08) 28%,rgba(244,240,228,0.32) 50%,rgba(244,240,228,0.08) 72%,transparent)';

  function makeRail() {
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;top:0;bottom:0;width:2px;background:${fade};`;
    layer.appendChild(el);
    return el;
  }
  const left = makeRail();
  const right = makeRail();
  document.body.appendChild(layer);

  function layout() {
    const r = canvas.getBoundingClientRect();
    layer.style.left = `${r.left}px`;
    layer.style.top = `${r.top}px`;
    layer.style.width = `${r.width}px`;
    layer.style.height = `${r.height}px`;
    left.style.left = `${EDGE_ZONE_GUIDE_PX}px`;
    right.style.right = `${EDGE_ZONE_GUIDE_PX}px`;
  }
  layout();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
  if (ro && canvas instanceof Element) ro.observe(canvas);
  window.addEventListener('resize', layout);

  return () => {
    window.removeEventListener('resize', layout);
    ro?.disconnect();
    layer.remove();
  };
}

/** Extra pair, while a camera chord is already live, must land together (v1: twoFingerChordMaxStaggerMs). */
const CHORD_MAX_STAGGER_MS = 90;
/** Fraction of radius zoomed per px of pinch span change. */
const PINCH_ZOOM_SENS = 0.0012;
/** nudgeRotate multiplier per radian of finger-pair rotation. */
const PINCH_ROTATE_SENS = 0.16;
/** Same feel as RMB drag-pan (cameraController.panByScreenDelta, RMB_PAN_BASE). */
const TOUCH_PAN_BASE = 5.0;
/** Total span/angle/centroid change before a chord engages that axis (tap vs gesture). */
export const PINCH_DIST_DEADZONE_PX = 10;
/** ~0.45° - engage twist almost immediately (cumulative |dangle| also counts). */
export const PINCH_ANGLE_DEADZONE_RAD = 0.008;
/** Per-frame twist that counts even before total-from-start crosses the deadzone. */
const PINCH_ANGLE_FRAME_ENGAGE_RAD = 0.0035;
/** 2-finger pan engage distance - keep low so chord pan feels as immediate as 1-finger hold-pan. */
export const PINCH_PAN_DEADZONE_PX = 8;
/**
 * A finger added during a one-finger pan must travel this far before the pair
 * becomes a pinch. Until then the first finger keeps panning and the new one
 * does not select.
 */
const JOIN_PAN_PX = 8;
const JOIN_PAN_SQ = JOIN_PAN_PX * JOIN_PAN_PX;
/** 1 rad of twist ≈ this many px of "emphasis" when ranking pan/zoom/rotate. */
const PINCH_ROT_EMPHASIS_PX = 380;
/** EMA blend for per-frame emphasis scores (higher = snappier handoff). */
const PINCH_EMPHASIS_EMA = 0.45;
/** Winner emphasis exponent - >1 favors the strongest axis without zeroing the others. */
const PINCH_EMPHASIS_POWER = 1.75;
/** Floor so a non-dominant engaged axis still contributes a little (blend, not either/or). */
const PINCH_WEIGHT_FLOOR = 0.18;
/**
 * Two-finger tap → back out of build UI, else force-move. Judged from total
 * motion, not engage latches (rotate/pan latch on tiny jitter and were killing
 * legitimate taps).
 */
const TWO_FINGER_TAP_MAX_MS = 420;
/** Cumulative centroid path while both fingers down. */
const TWO_FINGER_TAP_MAX_PATH_PX = 40;
/** Net centroid drift from chord start. */
const TWO_FINGER_TAP_MAX_CENTROID_PX = 32;
/** |span change| from chord start. */
const TWO_FINGER_TAP_MAX_SPAN_DELTA_PX = 28;
/** Cumulative |dangle| - ~7° of jitter still counts as a tap. */
const TWO_FINGER_TAP_MAX_ANGLE_RAD = 0.12;
/** Per-frame jump beyond this resyncs the chord baseline instead of applying it (event coalescing hiccups). */
const ANOMALY_CENTROID_PX = 140;
const ANOMALY_DIST_PX = 80;

/**
 * Still this long → commit one-finger pan. Longer than v1's 95ms so a
 * selection drag can start moving before the finger is locked as a panner.
 */
export const CENTER_PAN_HOLD_MS = 240;
/** Rim hold stays past the center grace so a late zoom/rotate swipe still wins. */
export const EDGE_PAN_HOLD_MS = CENTER_PAN_HOLD_MS + 100;
/** v1 centerPanHoldMaxMovePx - move farther before hold fires → cancel pan arm. */
const CENTER_PAN_HOLD_MAX_MOVE_PX = 10;
const CENTER_PAN_HOLD_MAX_MOVE_SQ = CENTER_PAN_HOLD_MAX_MOVE_PX * CENTER_PAN_HOLD_MAX_MOVE_PX;
/** Travel inside one hold window that means a selection drag is already underway. */
const PAN_DRAG_INTENT_PX = 4;
const PAN_DRAG_INTENT_SQ = PAN_DRAG_INTENT_PX * PAN_DRAG_INTENT_PX;
/**
 * Pan-role lift within this of pointer-down is still a tap. Real fingers and
 * the device simulator often stay down longer than CENTER_PAN_HOLD_MS with
 * a couple px of jitter - that used to become a zero-travel pan and drop.
 */
const PAN_LIFT_TAP_MAX_PX = 16;
const PAN_LIFT_TAP_MAX_SQ = PAN_LIFT_TAP_MAX_PX * PAN_LIFT_TAP_MAX_PX;
const BOX_DRAG_THRESHOLD_SQ = DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX;

/**
 * @param {object} opts
 * @param {HTMLCanvasElement} opts.canvas
 * @param {ReturnType<import('../../render/cameraController.js').createCameraController>} opts.camera
 * @param {ReturnType<import('./gameInput.js').createGameInput>} opts.game
 */
export function createTouchAdapter({ canvas, camera, game }) {
  const unmountGuides = mountEdgeZoneGuides(canvas);

  /**
   * role:
   *   edge     - rim camera
   *   pending  - center, pan-hold vs tap/box not decided
   *   pan      - center camera pan
   *   solo     - synth LMB into gameInput
   *   pinch    - member of active two-finger camera chord
   *   join     - second finger on a live pan, waiting to pinch
   *   tapChord - member of a parallel 2-finger force-move tap (while camera chords)
   *
   * @typedef {{
   *   x: number, y: number, startX: number, startY: number, startTime: number,
   *   lastX: number, lastY: number, panArmX?: number, panArmY?: number,
   *   isEdge: boolean, startedInEdge: boolean,
   *   edgeAxis: 'left'|'right'|'top'|'bottom'|null,
   *   role: 'edge' | 'pending' | 'pan' | 'solo' | 'pinch' | 'tapChord' | 'join',
   *   joinPanId?: number,
   *   joinDist?: number, joinAngle?: number,
   *   joinPanX?: number, joinPanY?: number,
   *   joinCentroid?: { x: number, y: number },
   *   suppressTap?: boolean,
   * }} TouchState
   * @type {Map<number, TouchState>}
   */
  const touches = new Map();

  /** Per-pointer pan-hold timers (parallel center fingers each get their own). */
  const panHoldTimers = new Map();

  /** At most one gameplay LMB stream (gameInput single dragPointerId). */
  let soloId = null;
  /** @type {[number, number] | null} */
  let pinchIds = null;
  let pinchBaseline = null;
  /** Parallel 2-finger force-move tap while a camera chord is already live. */
  /** @type {[number, number] | null} */
  let tapChordIds = null;
  /** @type {{ startTime: number, startCentroid: {x:number,y:number}, dist: number, movedPx: number, angleAccum: number, lastAngle: number } | null} */
  let tapChordBaseline = null;

  function hitsBlockingHud(clientX, clientY) {
    return !!(
      game.hitControlGroupHud?.(clientX, clientY)
      || game.hitSelectionHud?.(clientX, clientY)
    );
  }

  function edgeDists(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const lx = clientX - r.left;
    const ly = clientY - r.top;
    return { left: lx, right: r.width - lx, top: ly, bottom: r.height - ly };
  }

  function edgeAxisAt(clientX, clientY, maxDist = EDGE_ZONE_PX) {
    // Pads / selection chips sit on the rim - they are buttons, not orbit.
    if (hitsBlockingHud(clientX, clientY)) return null;
    const d = edgeDists(clientX, clientY);
    const dist = Math.min(d.left, d.right, d.top, d.bottom);
    if (dist >= maxDist) return null;
    if (dist === d.left) return 'left';
    if (dist === d.right) return 'right';
    if (dist === d.top) return 'top';
    return 'bottom';
  }

  function tangentialDelta(axis, dx, dy) {
    switch (axis) {
      case 'left': return -dy;
      case 'right': return dy;
      case 'top': return dx;
      case 'bottom': return -dx;
      default: return 0;
    }
  }

  /** Nearby rim whose tangent best matches this stroke (corners hand off). */
  function bestAxisForDelta(clientX, clientY, dx, dy, maxDist) {
    const d = edgeDists(clientX, clientY);
    let best = null;
    let bestTan = -1;
    for (const axis of ['left', 'right', 'top', 'bottom']) {
      if (d[axis] >= maxDist) continue;
      const tan = Math.abs(tangentialDelta(axis, dx, dy));
      if (tan > bestTan) {
        bestTan = tan;
        best = axis;
      }
    }
    return best;
  }

  function edgeDragIsCamera(axis, dx, dy) {
    if (!axis) return false;
    const path = Math.hypot(dx, dy);
    if (path < 1e-6) return false;
    return Math.abs(tangentialDelta(axis, dx, dy)) >= path * EDGE_ROTATE_ALIGN;
  }

  function synthMouse(type, clientX, clientY, pointerId) {
    return {
      type,
      clientX,
      clientY,
      button: 0,
      pointerId,
      pointerType: 'touch',
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
    };
  }

  function clearPanHoldTimerFor(id) {
    const t = panHoldTimers.get(id);
    if (t != null) {
      clearTimeout(t);
      panHoldTimers.delete(id);
    }
  }

  function clearAllPanHoldTimers() {
    for (const t of panHoldTimers.values()) clearTimeout(t);
    panHoldTimers.clear();
  }

  /**
   * Center finger that can merge into pinch/zoom/rotate.
   * A live pan may be joined by a finger that landed in the rim.
   */
  function fingerCanChord(t, allowEdgeStart = false) {
    if (!t || t.isEdge) return false;
    if (t.role !== 'pending' && t.role !== 'pan') return false;
    if (t.startedInEdge && !allowEdgeStart) return false;
    // A drag already on its way to a selection box is not a camera chord.
    if (t.role === 'pending') {
      const mdx = t.x - t.startX;
      const mdy = t.y - t.startY;
      if (mdx * mdx + mdy * mdy > CENTER_PAN_HOLD_MAX_MOVE_SQ) return false;
    }
    return true;
  }

  function fingerClaimsButton(clientX, clientY) {
    return !!(
      game.isPlacing?.()
      || game.hitControlGroupHud?.(clientX, clientY)
      || game.hitSelectionHud?.(clientX, clientY)
      || game.hitRadial?.(clientX, clientY)
    );
  }

  function beginSolo(id, t, clientX = t.startX, clientY = t.startY) {
    clearPanHoldTimerFor(id);
    // Single gameplay seat - take over if another finger was boxing/tapping.
    if (soloId != null && soloId !== id) {
      const prev = touches.get(soloId);
      soloId = null;
      game.cancelDrag();
      if (prev && prev.role === 'solo') {
        prev.role = 'pan';
        prev.lastX = prev.x;
        prev.lastY = prev.y;
      }
    }
    soloId = id;
    t.role = 'solo';
    game.handlePointerDown(synthMouse('pointerdown', clientX, clientY, id));
  }

  function endSolo(type, t) {
    const id = soloId;
    soloId = null;
    if (id == null) return;
    const touch = t && t.role === 'solo' ? t : touches.get(id);
    if (!touch) {
      game.cancelDrag();
      return;
    }
    if (touch.role === 'solo') touch.role = 'pending';
    void game.handlePointerUp(synthMouse(type, touch.x, touch.y, id));
  }

  function cancelSolo() {
    if (soloId == null) return;
    const id = soloId;
    soloId = null;
    const t = touches.get(id);
    if (t && t.role === 'solo') t.role = 'pending';
    game.cancelDrag();
  }

  function startPanHoldTimer(id, delayMs = CENTER_PAN_HOLD_MS) {
    clearPanHoldTimerFor(id);
    const delay = Math.max(1, delayMs);
    const armed = touches.get(id);
    if (armed) {
      armed.panArmX = armed.x;
      armed.panArmY = armed.y;
    }
    const timeoutId = setTimeout(() => {
      panHoldTimers.delete(id);
      const t = touches.get(id);
      if (!t || t.role !== 'pending') return;
      const mdx = t.x - t.startX;
      const mdy = t.y - t.startY;
      const movedSq = mdx * mdx + mdy * mdy;
      if (movedSq > CENTER_PAN_HOLD_MAX_MOVE_SQ) return;
      // Wind-up along the rim is a camera grab, not a pan hold.
      if (t.startedInEdge && movedSq >= 16 && edgeDragIsCamera(t.edgeAxis, mdx, mdy)) return;
      const adx = t.x - (t.panArmX ?? t.startX);
      const ady = t.y - (t.panArmY ?? t.startY);
      // Still traveling — keep the selection-box window open.
      if (adx * adx + ady * ady > PAN_DRAG_INTENT_SQ) {
        startPanHoldTimer(id, delay);
        return;
      }
      t.role = 'pan';
      t.startedInEdge = false;
      t.edgeAxis = null;
      t.lastX = t.x;
      t.lastY = t.y;
    }, delay);
    panHoldTimers.set(id, timeoutId);
  }

  function reanchorTouch(t) {
    t.startX = t.x;
    t.startY = t.y;
    t.startTime = performance.now();
    t.lastX = t.x;
    t.lastY = t.y;
  }

  function armCenterFinger(id, t) {
    if (fingerClaimsButton(t.startX, t.startY)) {
      // A menu pad is a button. Hold stays down so a unit can keep queuing
      // instead of the finger turning into a camera pan.
      beginSolo(id, t);
      return;
    }
    t.role = 'pending';
    startPanHoldTimer(id);
  }

  /** After chord break - fresh ambient baseline so survivors don't inherit a huge drag. */
  function armSurvivor(id, t) {
    reanchorTouch(t);
    armCenterFinger(id, t);
  }

  /** Pinch ended on top of a one-finger pan — keep panning, don't fall back into a box. */
  function resumeLivePan(t) {
    t.role = 'pan';
    t.suppressTap = true;
    t.startedInEdge = false;
    t.edgeAxis = null;
    reanchorTouch(t);
  }

  function applyCenterPan(t) {
    const dx = t.x - t.lastX;
    const dy = t.y - t.lastY;
    t.lastX = t.x;
    t.lastY = t.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    camera.panByScreenDelta(dx, dy, TOUCH_PAN_BASE);
  }

  function updatePendingMove(id, t) {
    const mdx = t.x - t.startX;
    const mdy = t.y - t.startY;
    const movedSq = mdx * mdx + mdy * mdy;

    if (t.startedInEdge && t.role === 'pending') {
      if (movedSq >= 16 && edgeDragIsCamera(t.edgeAxis, mdx, mdy)) {
        clearPanHoldTimerFor(id);
      }
      if (movedSq < EDGE_COMMIT_SQ) return;
      const axis = bestAxisForDelta(t.x, t.y, mdx, mdy, EDGE_FOLLOW_PX) ?? t.edgeAxis;
      if (edgeDragIsCamera(axis, mdx, mdy)) {
        clearPanHoldTimerFor(id);
        t.role = 'edge';
        t.isEdge = true;
        t.edgeAxis = axis;
        // last* is still pointer-down; apply only the travel past the commit.
        const origin = pointAtThreshold(t.startX, t.startY, t.x, t.y, EDGE_COMMIT_PX);
        t.lastX = origin.x;
        t.lastY = origin.y;
        applyEdgeCamera(t);
        return;
      }
      // Mostly inward - this was a play stroke that happened to start on the bezel.
      t.startedInEdge = false;
      t.edgeAxis = null;
      startPanHoldTimer(id);
    }

    if (panHoldTimers.has(id) && movedSq > CENTER_PAN_HOLD_MAX_MOVE_SQ) {
      clearPanHoldTimerFor(id);
    }
    if (movedSq < BOX_DRAG_THRESHOLD_SQ) return;
    beginSolo(id, t, t.startX, t.startY);
    game.handlePointerMove(synthMouse('pointermove', t.x, t.y, id));
  }

  function fireTap(id, t, cancelled) {
    clearPanHoldTimerFor(id);
    // Chord survivors must not synth-LMB on lift - that was issuing a-move after pinch/rotate.
    if (cancelled || t.suppressTap) {
      if (t.role === 'pending') t.role = 'pan';
      return;
    }
    beginSolo(id, t, t.startX, t.startY);
    endSolo('pointerup', t);
  }

  function isCameraChordId(id) {
    return pinchIds != null && (pinchIds[0] === id || pinchIds[1] === id);
  }

  function isTapChordId(id) {
    return tapChordIds != null && (tapChordIds[0] === id || tapChordIds[1] === id);
  }

  /** Second simultaneous pair while a camera chord is live → force-move tap only. */
  function findTapChordPartner(id, t) {
    if (pinchIds == null || tapChordIds != null) return null;
    for (const [otherId, other] of touches) {
      if (otherId === id) continue;
      if (other.isEdge || other.startedInEdge || other.role !== 'pending') continue;
      if (isCameraChordId(otherId)) continue;
      if (Math.abs(t.startTime - other.startTime) > CHORD_MAX_STAGGER_MS) continue;
      return otherId;
    }
    return null;
  }

  function beginTapChord(idA, idB) {
    const a = touches.get(idA);
    const b = touches.get(idB);
    if (!a || !b) return;
    clearPanHoldTimerFor(idA);
    clearPanHoldTimerFor(idB);
    if (soloId === idA || soloId === idB) cancelSolo();
    a.role = 'tapChord';
    b.role = 'tapChord';
    a.suppressTap = true;
    b.suppressTap = true;
    tapChordIds = [idA, idB];
    const c0 = centroidOf(a, b);
    tapChordBaseline = {
      startTime: performance.now(),
      startCentroid: c0,
      dist: distOf(a, b),
      movedPx: 0,
      angleAccum: 0,
      lastAngle: angleOf(a, b),
      lastCentroid: c0,
    };
  }

  function updateTapChord(movedId) {
    if (!tapChordIds || !tapChordBaseline) return;
    const a = touches.get(tapChordIds[0]);
    const b = touches.get(tapChordIds[1]);
    if (!a || !b) return;
    const b0 = tapChordBaseline;
    const c = centroidOf(a, b);
    const ang = angleOf(a, b);
    let dangle = ang - b0.lastAngle;
    if (dangle > Math.PI) dangle -= 2 * Math.PI;
    if (dangle < -Math.PI) dangle += 2 * Math.PI;
    b0.movedPx += Math.hypot(c.x - b0.lastCentroid.x, c.y - b0.lastCentroid.y);
    b0.angleAccum += Math.abs(dangle);
    b0.lastCentroid = c;
    b0.lastAngle = ang;
    void movedId;
  }

  function endTapChord() {
    if (!tapChordIds || !tapChordBaseline) {
      tapChordIds = null;
      tapChordBaseline = null;
      return;
    }
    const [idA, idB] = tapChordIds;
    const a = touches.get(idA);
    const b = touches.get(idB);
    const b0 = tapChordBaseline;
    tapChordIds = null;
    tapChordBaseline = null;
    if (a) {
      a.role = 'pending';
      a.suppressTap = true;
    }
    if (b) {
      b.role = 'pending';
      b.suppressTap = true;
    }
    if (!a || !b) return;
    const dur = performance.now() - b0.startTime;
    const spanDelta = Math.abs(distOf(a, b) - b0.dist);
    const c = centroidOf(a, b);
    const centroidDrift = Math.hypot(c.x - b0.startCentroid.x, c.y - b0.startCentroid.y);
    const wasTap =
      dur < TWO_FINGER_TAP_MAX_MS &&
      b0.movedPx < TWO_FINGER_TAP_MAX_PATH_PX &&
      centroidDrift < TWO_FINGER_TAP_MAX_CENTROID_PX &&
      spanDelta < TWO_FINGER_TAP_MAX_SPAN_DELTA_PX &&
      b0.angleAccum < TWO_FINGER_TAP_MAX_ANGLE_RAD;
    if (wasTap) emitTwoFingerTap(c.x, c.y);
  }

  function centroidOf(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  function distOf(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  function angleOf(a, b) {
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  function clearEdgeCandidate(t) {
    t.isEdge = false;
    t.startedInEdge = false;
    t.edgeAxis = null;
  }

  function beginPinch(idA, idB) {
    const a = touches.get(idA);
    const b = touches.get(idB);
    if (!a || !b) return;
    clearPanHoldTimerFor(idA);
    clearPanHoldTimerFor(idB);
    if (soloId === idA || soloId === idB) cancelSolo();
    const upgradedFromPan = a.role === 'pan' || b.role === 'pan';
    clearEdgeCandidate(a);
    clearEdgeCandidate(b);
    a.role = 'pinch';
    b.role = 'pinch';
    pinchIds = [idA, idB];
    const c0 = centroidOf(a, b);
    pinchBaseline = {
      startTime: performance.now(),
      movedPx: 0,
      dist: distOf(a, b),
      angle: angleOf(a, b),
      startCentroid: c0,
      lastCentroid: c0,
      lastDist: distOf(a, b),
      lastAngle: angleOf(a, b),
      angleAccum: 0,
      emaZoom: 0,
      emaRotate: 0,
      emaPan: 0,
      engagedZoom: false,
      engagedRotate: false,
      engagedPan: false,
      upgradedFromPan,
    };
  }

  function endPinch() {
    if (!pinchIds || !pinchBaseline) {
      pinchIds = null;
      pinchBaseline = null;
      return { wasTap: false, keepPanning: false };
    }
    const [idA, idB] = pinchIds;
    const a = touches.get(idA);
    const b = touches.get(idB);
    const b0 = pinchBaseline;
    const keepPanning = !!b0.upgradedFromPan;
    pinchIds = null;
    pinchBaseline = null;
    // Never treat a post-chord lift as a 1-finger tap (a-move / select).
    if (a) {
      a.role = 'pending';
      a.suppressTap = true;
    }
    if (b) {
      b.role = 'pending';
      b.suppressTap = true;
    }
    let wasTap = false;
    if (a && b) {
      const dur = performance.now() - b0.startTime;
      const spanDelta = Math.abs(distOf(a, b) - b0.dist);
      const centroidDrift = Math.hypot(
        centroidOf(a, b).x - b0.startCentroid.x,
        centroidOf(a, b).y - b0.startCentroid.y,
      );
      wasTap =
        dur < TWO_FINGER_TAP_MAX_MS &&
        b0.movedPx < TWO_FINGER_TAP_MAX_PATH_PX &&
        centroidDrift < TWO_FINGER_TAP_MAX_CENTROID_PX &&
        spanDelta < TWO_FINGER_TAP_MAX_SPAN_DELTA_PX &&
        b0.angleAccum < TWO_FINGER_TAP_MAX_ANGLE_RAD;
      // A finger added onto a live pan is camera-only. A still lift must not
      // force-move; the finger that stays down keeps panning.
      if (wasTap && !keepPanning) {
        const c = centroidOf(a, b);
        // Stationary 2-finger tap - back out of build UI, else force-move.
        emitTwoFingerTap(c.x, c.y);
      }
    }
    return { wasTap, keepPanning };
  }

  /**
   * Soft weights from EMA'd emphasis scores. Dominant axis gets most of the
   * motion; others keep a floor so you can zoom→pan→twist in one chord.
   */
  function chordAxisWeights(b0) {
    const z = Math.pow(Math.max(0, b0.emaZoom), PINCH_EMPHASIS_POWER);
    const r = Math.pow(Math.max(0, b0.emaRotate), PINCH_EMPHASIS_POWER);
    const p = Math.pow(Math.max(0, b0.emaPan), PINCH_EMPHASIS_POWER);
    const sum = z + r + p;
    if (sum < 1e-6) return { zoom: 1, rotate: 1, pan: 1 };
    const floor = PINCH_WEIGHT_FLOOR;
    const scale = 1 - floor;
    return {
      zoom: floor + (scale * z) / sum,
      rotate: floor + (scale * r) / sum,
      pan: floor + (scale * p) / sum,
    };
  }

  function updatePinch() {
    if (!pinchIds || !pinchBaseline) return;
    const a = touches.get(pinchIds[0]);
    const b = touches.get(pinchIds[1]);
    if (!a || !b) return;
    const b0 = pinchBaseline;

    const centroid = centroidOf(a, b);
    const dist = distOf(a, b);
    const angle = angleOf(a, b);

    const cdx = centroid.x - b0.lastCentroid.x;
    const cdy = centroid.y - b0.lastCentroid.y;
    const ddist = dist - b0.lastDist;
    let dangle = angle - b0.lastAngle;
    if (dangle > Math.PI) dangle -= 2 * Math.PI;
    if (dangle < -Math.PI) dangle += 2 * Math.PI;

    if (Math.hypot(cdx, cdy) > ANOMALY_CENTROID_PX || Math.abs(ddist) > ANOMALY_DIST_PX) {
      b0.lastCentroid = centroid;
      b0.lastDist = dist;
      b0.lastAngle = angle;
      return;
    }

    const panPxRaw = Math.hypot(cdx, cdy);
    const absDangle = Math.abs(dangle);
    b0.movedPx += panPxRaw;
    b0.angleAccum += absDangle;

    // Latch engagement - once an axis has proven intent, it stays available
    // for the rest of the chord (no restart needed to switch).
    let totalAngle = angle - b0.angle;
    if (totalAngle > Math.PI) totalAngle -= 2 * Math.PI;
    if (totalAngle < -Math.PI) totalAngle += 2 * Math.PI;
    const justZoom = !b0.engagedZoom && Math.abs(dist - b0.dist) > PINCH_DIST_DEADZONE_PX;
    if (justZoom) b0.engagedZoom = true;
    const justRotate =
      !b0.engagedRotate &&
      (Math.abs(totalAngle) > PINCH_ANGLE_DEADZONE_RAD ||
        b0.angleAccum > PINCH_ANGLE_DEADZONE_RAD ||
        absDangle > PINCH_ANGLE_FRAME_ENGAGE_RAD);
    if (justRotate) b0.engagedRotate = true;
    const justPan =
      !b0.engagedPan &&
      Math.hypot(centroid.x - b0.startCentroid.x, centroid.y - b0.startCentroid.y) >
        PINCH_PAN_DEADZONE_PX;
    if (justPan) b0.engagedPan = true;

    // Twist always drifts the centroid a bit - don't let that steal emphasis from rotate.
    const rotPx = absDangle * PINCH_ROT_EMPHASIS_PX;
    const panPx = Math.max(0, panPxRaw - rotPx * 0.4);

    // Dynamic emphasis: whichever motion is strongest right now leads.
    const aEma = PINCH_EMPHASIS_EMA;
    b0.emaZoom += (Math.abs(ddist) - b0.emaZoom) * aEma;
    b0.emaRotate += (rotPx - b0.emaRotate) * aEma;
    b0.emaPan += (panPx - b0.emaPan) * aEma;
    const w = chordAxisWeights(b0);

    if (b0.engagedZoom) {
      const applyDist = justZoom ? overshoot1d(dist, b0.dist, PINCH_DIST_DEADZONE_PX) : ddist;
      if (Math.abs(applyDist) > 0.05) {
        camera.nudgeZoom(-applyDist * PINCH_ZOOM_SENS * camera.getRadius() * w.zoom, {
          x: centroid.x,
          y: centroid.y,
        });
      }
    }
    if (b0.engagedRotate) {
      const applyAngle = justRotate
        ? overshoot1d(totalAngle, 0, PINCH_ANGLE_DEADZONE_RAD)
        : dangle;
      if (Math.abs(applyAngle) > 1e-4) {
        camera.nudgeRotate(applyAngle * PINCH_ROTATE_SENS * w.rotate);
      }
    }
    // Pan: full 1-finger strength when slide leads; only soften when zoom/twist dominate.
    if (b0.engagedPan) {
      let applyCdx = cdx;
      let applyCdy = cdy;
      if (justPan) {
        const origin = pointAtThreshold(
          b0.startCentroid.x,
          b0.startCentroid.y,
          centroid.x,
          centroid.y,
          PINCH_PAN_DEADZONE_PX,
        );
        applyCdx = centroid.x - origin.x;
        applyCdy = centroid.y - origin.y;
      }
      const panLeads =
        b0.emaPan >= b0.emaZoom * 0.85 && b0.emaPan >= b0.emaRotate * 0.85;
      const panScale = panLeads ? 1 : w.pan;
      if (Math.hypot(applyCdx, applyCdy) > 0.05) {
        camera.panByScreenDelta(applyCdx * panScale, applyCdy * panScale, TOUCH_PAN_BASE);
      }
    }

    b0.lastCentroid = centroid;
    b0.lastDist = dist;
    b0.lastAngle = angle;
  }

  function applyEdgeCamera(t) {
    const dx = t.x - t.lastX;
    const dy = t.y - t.lastY;
    // Don't eat sub-pixel samples - they must accumulate or the rim feels stepped.
    if (Math.abs(dx) < 0.4 && Math.abs(dy) < 0.4) return;
    t.lastX = t.x;
    t.lastY = t.y;

    const follow = bestAxisForDelta(t.x, t.y, dx, dy, EDGE_FOLLOW_PX);
    if (follow) t.edgeAxis = follow;

    const axis = t.edgeAxis;
    if (!axis) return;
    const weight = edgeCommandWeight(edgeDists(t.x, t.y)[axis]);
    if (weight <= 1e-4) return;

    const ramp = Math.min(
      1,
      EDGE_RAMP_START + (1 - EDGE_RAMP_START) * ((performance.now() - t.startTime) / EDGE_RAMP_MS),
    );
    const gain = ramp * weight;
    if (edgeAxisZooms(axis)) {
      camera.zoomBy(-dy * EDGE_ZOOM_SENS * camera.getRadius() * gain);
      return;
    }
    const tangential = tangentialDelta(axis, dx, dy);
    camera.rotateBy(tangential * EDGE_ROTATE_SENS * gain);
  }

  /** Second finger on a live pan. Camera stays a one-finger pan until it moves. */
  function armJoin(panId, id, t) {
    const pan = touches.get(panId);
    if (!pan) return;
    clearPanHoldTimerFor(id);
    clearEdgeCandidate(t);
    t.role = 'join';
    t.joinPanId = panId;
    t.suppressTap = true;
    t.joinPanX = pan.x;
    t.joinPanY = pan.y;
    t.joinDist = distOf(pan, t);
    t.joinAngle = angleOf(pan, t);
    t.joinCentroid = centroidOf(pan, t);
  }

  function releaseJoinersOf(panId) {
    for (const [jid, o] of touches) {
      if (o.role !== 'join' || o.joinPanId !== panId) continue;
      o.joinPanId = null;
      o.suppressTap = true;
      reanchorTouch(o);
      o.role = 'pending';
      startPanHoldTimer(jid);
    }
  }

  function releaseOtherJoiners(keepId) {
    for (const [jid, o] of touches) {
      if (jid === keepId || o.role !== 'join') continue;
      o.joinPanId = null;
      o.suppressTap = false;
      o.role = 'pending';
      armCenterFinger(jid, o);
    }
  }

  function promoteJoin(id, t) {
    const pan = t.joinPanId != null ? touches.get(t.joinPanId) : null;
    if (pinchIds != null || !pan || pan.role !== 'pan') {
      t.joinPanId = null;
      t.suppressTap = false;
      t.role = 'pending';
      armCenterFinger(id, t);
      updatePendingMove(id, t);
      return;
    }
    const panDrift = Math.hypot(pan.x - (t.joinPanX ?? pan.x), pan.y - (t.joinPanY ?? pan.y));
    const landing = {
      dist: t.joinDist,
      angle: t.joinAngle,
      centroid: t.joinCentroid,
    };
    beginPinch(t.joinPanId, id);
    // Pan finger stayed put, so the spread/twist already traveled counts.
    // last* stays at the current sample so this frame does not also step it.
    if (panDrift <= PAN_DRAG_INTENT_PX && pinchBaseline && landing.centroid) {
      pinchBaseline.dist = landing.dist ?? pinchBaseline.dist;
      pinchBaseline.angle = landing.angle ?? pinchBaseline.angle;
      pinchBaseline.startCentroid = landing.centroid;
    }
    releaseOtherJoiners(id);
    updatePinch();
  }

  /**
   * Another center finger to pinch with. A live pan joins at any time so a
   * second finger can zoom or rotate. An in-progress box (solo) does not.
   */
  function findChordPartner(id, t) {
    if (pinchIds != null) return null;
    let pendingPartner = null;
    for (const [otherId, other] of touches) {
      if (otherId === id) continue;
      if (!fingerCanChord(other)) continue;
      const livePan = other.role === 'pan';
      if (!fingerCanChord(t, livePan)) continue;
      if (livePan) return otherId;
      pendingPartner = otherId;
    }
    return pendingPartner;
  }

  /**
   * Placement (and radial presses) solo the first finger immediately.
   * A second center finger may still join it into a chord so a 2-finger tap
   * can cancel instead of stealing the solo and confirming a place / order.
   */
  function findPlaceChordPartner(id, t) {
    if (!(game.hasBuildUi?.() || game.isPlacing?.()) || pinchIds != null) return null;
    if (t.isEdge || soloId == null || soloId === id) return null;
    const other = touches.get(soloId);
    if (!other || other.isEdge || other.role !== 'solo') return null;
    return soloId;
  }

  function emitTwoFingerTap(clientX, clientY) {
    if (!game.backOutBuildUi?.()) game.forceMoveAt?.(clientX, clientY);
  }

  function handlePointerDown(e) {
    const id = e.pointerId;
    const isTouch = e.pointerType === 'touch';
    const edgeAxis = edgeAxisAt(e.clientX, e.clientY);
    // Mouse/pen only claim the rim - field LMB stays with gameInput.
    if (!isTouch && !edgeAxis) return false;

    // Replace any ghost with the same id (OS reuse after a missed up).
    if (touches.has(id)) releasePointer(id, 'pointercancel', /*emitTap*/ false);
    /** @type {TouchState} */
    const t = {
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      lastX: e.clientX,
      lastY: e.clientY,
      isEdge: false,
      startedInEdge: edgeAxis != null,
      edgeAxis,
      role: 'pending',
    };
    touches.set(id, t);

    // Buttons and placement stay play clicks. Anything else may join a pan
    // into pinch/zoom/rotate, even if this finger landed in the rim.
    if (!fingerClaimsButton(e.clientX, e.clientY)) {
      const partnerId = findChordPartner(id, t);
      if (partnerId != null) {
        const partner = touches.get(partnerId);
        if (partner?.role === 'pan') armJoin(partnerId, id, t);
        else beginPinch(partnerId, id);
        return true;
      }
    }

    // Candidate only - still lift is a tap, still hold is pan.
    if (t.startedInEdge) {
      startPanHoldTimer(id, EDGE_PAN_HOLD_MS);
      return true;
    }

    // While placing, a solo finger can still join so a 2-finger tap cancels.
    // Second free pair while camera chords → force-move / back-out tap.
    const placePartnerId = findPlaceChordPartner(id, t);
    if (placePartnerId != null) {
      beginPinch(placePartnerId, id);
      return true;
    }
    const tapPartnerId = findTapChordPartner(id, t);
    if (tapPartnerId != null) {
      beginTapChord(tapPartnerId, id);
      return true;
    }

    // No camera partner: tap / box, or a third finger beside a live chord.
    armCenterFinger(id, t);
    return true;
  }

  function handlePointerMove(e) {
    const id = e.pointerId;
    const t = touches.get(id);
    if (!t) return;
    t.x = e.clientX;
    t.y = e.clientY;

    switch (t.role) {
      case 'edge':
        applyEdgeCamera(t);
        return;
      case 'pan':
        applyCenterPan(t);
        return;
      case 'pending':
        updatePendingMove(id, t);
        return;
      case 'solo':
        game.handlePointerMove(synthMouse('pointermove', t.x, t.y, id));
        return;
      case 'pinch':
        if (isCameraChordId(id)) updatePinch();
        return;
      case 'join': {
        const jdx = t.x - t.startX;
        const jdy = t.y - t.startY;
        if (jdx * jdx + jdy * jdy >= JOIN_PAN_SQ) promoteJoin(id, t);
        return;
      }
      case 'tapChord':
        if (isTapChordId(id)) updateTapChord(id);
        return;
      default:
        return;
    }
  }

  /**
   * Fully detach a pointer. Always safe to call - clears role seats, timers,
   * synth LMB, and pinch membership so nothing stays "stuck active".
   */
  function releasePointer(id, upType, emitTap) {
    const t = touches.get(id);
    if (!t) {
      clearPanHoldTimerFor(id);
      if (soloId === id) {
        soloId = null;
        game.cancelDrag();
      }
      return;
    }

    const cancelled = upType === 'pointercancel';
    clearPanHoldTimerFor(id);
    if (t.role === 'pan') releaseJoinersOf(id);

    if (t.role === 'join') {
      touches.delete(id);
      return;
    }

    if (t.role === 'pinch' && isCameraChordId(id)) {
      const otherId = pinchIds[0] === id ? pinchIds[1] : pinchIds[0];
      const ended = endPinch();
      touches.delete(id);
      const other = touches.get(otherId);
      if (!cancelled && other && !other.isEdge && other.role === 'pending') {
        if (ended.keepPanning) resumeLivePan(other);
        else armSurvivor(otherId, other);
      }
      return;
    }

    if (t.role === 'tapChord' && isTapChordId(id)) {
      endTapChord();
      touches.delete(id);
      return;
    }

    if (t.role === 'solo' || soloId === id) {
      endSolo(cancelled ? 'pointercancel' : upType, t);
      touches.delete(id);
      return;
    }

    if (t.role === 'pending' && emitTap && !cancelled) {
      fireTap(id, t, false);
      touches.delete(id);
      return;
    }

    // Pan hold without a real pan (slow tap / simulator click).
    if (t.role === 'pan' && emitTap && !cancelled) {
      const mdx = t.x - t.startX;
      const mdy = t.y - t.startY;
      if (mdx * mdx + mdy * mdy <= PAN_LIFT_TAP_MAX_SQ) {
        fireTap(id, t, false);
        touches.delete(id);
        return;
      }
    }

    // Moved pan / edge / cancelled pending - drop quietly
    if (soloId === id) {
      soloId = null;
      game.cancelDrag();
    }
    touches.delete(id);
  }

  function handlePointerUp(e) {
    const id = e.pointerId;
    const cancelled = e.type === 'pointercancel';
    releasePointer(id, cancelled ? 'pointercancel' : 'pointerup', /*emitTap*/ true);
  }

  /** Blur / focus loss / visibility - hard clear so no ghost blocks future gestures. */
  function reset() {
    clearAllPanHoldTimers();
    if (soloId != null) {
      soloId = null;
      game.cancelDrag();
    }
    pinchIds = null;
    pinchBaseline = null;
    tapChordIds = null;
    tapChordBaseline = null;
    touches.clear();
  }

  function dispose() {
    reset();
    unmountGuides();
  }

  return {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    owns: (id) => touches.has(id),
    reset,
    dispose,
  };
}
