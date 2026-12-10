// v1-style RTS camera: velocity + momentum for pan/zoom/yaw.
// Touch / gamepad call nudgePan / nudgeLookPan / nudgeZoom / nudgeRotate.

import { DRAG_THRESHOLD_PX } from '../app/input/dragThreshold.js';
import { WORLD_HALF_F, TILE_SIZE_F } from '../sim/field.js';

const ZOOM_WHEEL = 0.025;
const ROT_WHEEL = 0.0003;
const ROT_WHEEL_MAX = 0.08;
const INVERSE_ROT = -1;
const INVERSE_ZOOM = 1;

const MOMENTUM = 0.95;
const DAMPING = 0.998;
const PAN_DECAY = 0.8;
const PAN_DAMP = 0.975;

const ROT_THRESHOLD = 0.01;
const ZOOM_THRESHOLD = 0.1;
const PAN_THRESHOLD = 0.001;

const KEY_ROT_SPEED = 0.12;
const KEY_ZOOM_SPEED = 0.35;
const KEY_PAN_BASE = 5 * 1.2;
const CAMERA_KEYS = new Set([
  'w', 'r', 'z', 'v', 'e', 's', 'd', 'f',
  'pageup', 'pagedown',
  'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
]);
const RMB_PAN_BASE = 5;
// Same break as left-click vs lasso: travel inside DRAG_THRESHOLD_PX stays
// a command. Past it, pan latches and the click does not fire.
export const RMB_PAN_DRAG_THRESHOLD_PX = DRAG_THRESHOLD_PX;
// A settled hold also starts pan, a bit longer than the old 200ms gate, so a
// slow command click still lands. The latch sample does not move the camera.
export const RMB_PAN_MIN_HOLD_MS = 300;

// Beta: 0 = straight down, π/2 = horizon. Horizon at both ends; play sits in
// a look-down trough. Smoothstep both legs so zoom never slams pitch.
// Horizon ends stay put. The trough drops by the old gap between them (1.2 − 0.82).
export const CAMERA_HORIZON_BETA = 1.2;
export const CAMERA_LOOK_DOWN_BETA = 0.82 - (CAMERA_HORIZON_BETA - 0.82);
const MAX_BETA = CAMERA_HORIZON_BETA;
const CLOSE_BETA = MAX_BETA;
const MIN_BETA = CAMERA_LOOK_DOWN_BETA;
/** Normalized zoom where the look-down trough bottoms (0 = closest). */
export const CAMERA_CLOSE_SPAN = 0.32;
const CLOSE_SPAN = CAMERA_CLOSE_SPAN;
/** Lite / Babylon default - farthest zoom sits here. */
export const CAMERA_BASE_FOV = 0.8;
/** Widest vertical FOV at min radius (~66°). */
export const CAMERA_CLOSE_FOV = 1.15;
/** Close-in slice that still holds most of the FOV punch. */
export const CAMERA_CLOSE_FOV_SPAN = 0.08;
const CLOSE_FOV_SPAN = CAMERA_CLOSE_FOV_SPAN;
/** Closest slice sits on max FOV - no ease-off / bounce at the zoom floor. */
export const CAMERA_CLOSE_FOV_HOLD = 0.02;
const CLOSE_FOV_HOLD = CAMERA_CLOSE_FOV_HOLD;
/** FOV delta already in when that close slice begins. The long zoom only creeps. */
export const CAMERA_FOV_LEAD = 0.22;
const FOV_SPAN_T = 1 - (CLOSE_FOV_SPAN - CLOSE_FOV_HOLD) / (1 - CLOSE_FOV_HOLD);
const FOV_POWER = Math.log(CAMERA_FOV_LEAD) / Math.log(Math.max(1e-6, FOV_SPAN_T));
/**
 * Lens stays with zoom, same follow as the pitch. A floor stop should not
 * leave a long widen to watch, still short of opening the whole lens in one frame.
 */
export const FOV_CHASE_RATE = 36;
const FOV_CHASE_EPS = 1e-4;
/**
 * Pitch stays with zoom. Fast enough that a floor stop does not leave a long
 * look to watch, still short of snapping the horizon in one frame.
 */
export const BETA_CHASE_RATE = 36;
/** Quiet ms after the last zoom impulse before a landing may stick on the trough. */
export const ZOOM_TEND_IDLE_MS = 100;
/** Normalized: must already be on the dest to hold. Never reach out and pull. */
export const ZOOM_TEND_HOME = 0.05;
/** Normalized: already-there, or a tiny overshoot we may settle. Beyond this, fly-through. */
export const ZOOM_TEND_NEAR = 0.045;
/** Exponential settle once we are on the dest - slower than follow-zip. */
export const ZOOM_TEND_RATE = 4;
/** Gentle, centered bowl - small mid/edge gap so the whole range feels even. */
const ZOOM_MID_SPEED = 0.72;
const ZOOM_EDGE_SPEED = 1.06;

function smooth01(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

/** Zoom 0 = closest, 1 = farthest. */
export function cameraZoomNormalized(radius, minR, maxR) {
  const span = Math.max(1e-3, (maxR ?? 0) - (minR ?? 0));
  return Math.max(0, Math.min(1, ((radius ?? 0) - (minR ?? 0)) / span));
}

/**
 * Visual-only unit size mul. Stays at base through the closest pocket, then
 * ease-out growth to the cap; holds that size through the far vista.
 */
export const UNIT_ZOOM_SCALE_MAX = 2.28;
/** Wagons / APC / air - same curve, much less growth. */
export const VEHICLE_ZOOM_SCALE_MAX = 1.48;
/** Closest zoom stays at base - first 14% of the radius range. */
export const UNIT_ZOOM_SCALE_HOLD = 0.14;
/**
 * Normalized zoom where the mul hits the cap (0 = closest, 1 = farthest).
 * Keep the mid-zoom band below full size so projected unit fill does not peak
 * while the camera is still closing from the normal play radius.
 */
export const UNIT_ZOOM_SCALE_CAP = 0.75;
export function unitZoomScale(normalizedZoom, max = UNIT_ZOOM_SCALE_MAX) {
  const n = Math.max(0, Math.min(1, normalizedZoom));
  if (n <= UNIT_ZOOM_SCALE_HOLD) return 1;
  const span = Math.max(1e-6, UNIT_ZOOM_SCALE_CAP - UNIT_ZOOM_SCALE_HOLD);
  const t = Math.max(0, Math.min(1, (n - UNIT_ZOOM_SCALE_HOLD) / span));
  // Ease-out 1.5: first half of the grow window does ~65% of the size change.
  const u = 1 - (1 - t) ** 1.5;
  const hi = Number.isFinite(max) && max > 0 ? max : UNIT_ZOOM_SCALE_MAX;
  return 1 + u * (hi - 1);
}

/** Mechanical / transport / air use the milder vehicle cap. */
export function unitZoomScaleMaxForDef(def) {
  if (!def) return UNIT_ZOOM_SCALE_MAX;
  if (def.mechanical || (def.transportCapacity | 0) > 0 || def.category === 'vehicle' || def.category === 'air') {
    return VEHICLE_ZOOM_SCALE_MAX;
  }
  return UNIT_ZOOM_SCALE_MAX;
}

/** Radius at the look-down trough (play gaze). */
export function cameraPlayRadius(minR, maxR) {
  const lo = minR ?? 0;
  return lo + CLOSE_SPAN * Math.max(1e-3, (maxR ?? 0) - lo);
}

/**
 * After a toward-trough toss goes idle: hold only if we are already on the dest.
 * Never pull a stop-short in. `predicted` is where current zoom momentum would rest.
 */
export function zoomTendCatch(radius, dest, predicted, home, near) {
  const toDest = dest - radius;
  if (!Number.isFinite(toDest) || !Number.isFinite(predicted)) return false;
  if (Math.abs(radius - dest) > home) return false;
  const dir = toDest !== 0 ? Math.sign(toDest) : Math.sign(predicted - dest) || 1;
  const overshoot = (predicted - dest) * dir;
  if (overshoot > near) return false;
  return Math.abs(predicted - dest) <= home;
}

/**
 * 0 at play-down / close-in, 1 at max zoom-out look-up.
 * Close-in horizon tilt does not count.
 * @param {number} normalizedZoom
 */
export function farHorizonAmount(normalizedZoom) {
  const n = Math.max(0, Math.min(1, normalizedZoom));
  if (n <= CLOSE_SPAN) return 0;
  return (n - CLOSE_SPAN) / (1 - CLOSE_SPAN);
}

/** @param {number} normalized 0 = closest, 1 = farthest */
function betaForNormalizedZoom(normalized) {
  const n = Math.max(0, Math.min(1, normalized));
  if (n < CLOSE_SPAN) {
    return CLOSE_BETA + smooth01(n / CLOSE_SPAN) * (MIN_BETA - CLOSE_BETA);
  }
  return MIN_BETA + smooth01((n - CLOSE_SPAN) / (1 - CLOSE_SPAN)) * (MAX_BETA - MIN_BETA);
}

/**
 * FOV is a pure function of zoom for the whole travel: 0 = closest / wide,
 * 1 = farthest / base. Most of the widening waits until near the ground;
 * the rest of the range only creeps so the punch is already connected.
 * @param {number} normalizedZoom 0 = closest, 1 = farthest
 */
export function fovForNormalizedZoom(normalizedZoom) {
  const n = Math.max(0, Math.min(1, normalizedZoom));
  if (n <= CLOSE_FOV_HOLD) return CAMERA_CLOSE_FOV;
  const t = 1 - (n - CLOSE_FOV_HOLD) / (1 - CLOSE_FOV_HOLD);
  return CAMERA_BASE_FOV + Math.pow(t, FOV_POWER) * (CAMERA_CLOSE_FOV - CAMERA_BASE_FOV);
}

/** Centered cosine: slowest at mid-zoom, barely quicker at either extreme. */
function zoomSpeedForNormalized(normalized) {
  const n = Math.max(0, Math.min(1, normalized));
  const edge = Math.abs(n - 0.5) * 2;
  const t = 0.5 - 0.5 * Math.cos(Math.PI * edge);
  return ZOOM_MID_SPEED + t * (ZOOM_EDGE_SPEED - ZOOM_MID_SPEED);
}

/** Far catch-up while Space is held. */
export const FOLLOW_ZIP_RATE = 18;
/**
 * Once the look target is on the unit, ride looser. A collision shove is a
 * short position kick; a tight spring copies it into the frame.
 */
export const FOLLOW_NEAR_RATE = 7;
/** Inside this distance the loose rate is full. */
export const FOLLOW_NEAR_DIST = 4;
/** At and beyond this distance, follow is full zip. */
export const FOLLOW_ZIP_DIST = 18;

/** Light default distance: a step out from the closest zoom. */
export const CAMERA_DETENT_LIFT = 20;
/** Outward drift while following, when closer than the detent. Slow on purpose. */
export const FOLLOW_DETENT_RATE = 0.6;
/** Quiet ms after the last zoom impulse before follow may ease toward the detent. */
export const FOLLOW_DETENT_IDLE_MS = 240;

/**
 * @param {number} dist world units from the look target to the follow point
 */
export function followChaseRate(dist) {
  const d = Math.max(0, Number(dist) || 0);
  if (d <= FOLLOW_NEAR_DIST) return FOLLOW_NEAR_RATE;
  if (d >= FOLLOW_ZIP_DIST) return FOLLOW_ZIP_RATE;
  const t = (d - FOLLOW_NEAR_DIST) / (FOLLOW_ZIP_DIST - FOLLOW_NEAR_DIST);
  const s = t * t * (3 - 2 * t);
  return FOLLOW_NEAR_RATE + s * (FOLLOW_ZIP_RATE - FOLLOW_NEAR_RATE);
}

/**
 * Default close distance. A little past the zoom floor, still well inside the
 * look-down trough. Clamped into the live radius limits.
 * @param {number} minR
 * @param {number} maxR
 */
export function cameraDetentRadius(minR, maxR) {
  const lo = Number(minR) || 0;
  const hi = Number.isFinite(Number(maxR)) ? Number(maxR) : lo + CAMERA_DETENT_LIFT;
  return Math.min(Math.max(lo, hi), Math.max(lo, lo + CAMERA_DETENT_LIFT));
}

/**
 * Look-target shift that keeps `aim` under the cursor while zooming in.
 * Zooming out leaves the look-at where it is - pushing away from the cursor
 * makes the view flee the pointer.
 * @param {number} targetX
 * @param {number} targetZ
 * @param {number} aimX
 * @param {number} aimZ
 * @param {number} oldRadius
 * @param {number} newRadius
 */
export function zoomFocusShift(targetX, targetZ, aimX, aimZ, oldRadius, newRadius) {
  const oldR = Math.max(1e-3, Number(oldRadius) || 0);
  const newR = Number(newRadius) || 0;
  if (newR >= oldR) return { x: 0, z: 0 };
  const k = 1 - newR / oldR;
  return { x: (aimX - targetX) * k, z: (aimZ - targetZ) * k };
}

/**
 * Frame-rate-independent chase. `rate` is the exponential time-constant.
 * @param {number} x
 * @param {number} z
 * @param {number} tx
 * @param {number} tz
 * @param {number} dtSec
 * @param {number} [rate]
 */
export function chaseToward(x, z, tx, tz, dtSec, rate = FOLLOW_ZIP_RATE) {
  const u = 1 - Math.exp(-rate * Math.max(0, dtSec));
  return { x: x + (tx - x) * u, z: z + (tz - z) * u };
}

/** Soft story nudge - slower than Space-follow so the player can still steer. */
export const STORY_EASE_RATE = 5;
export const STORY_EASE_MS = 900;

function lerpAngle(a, b, u) {
  let d = (Number(b) || 0) - (Number(a) || 0);
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return (Number(a) || 0) + d * u;
}

const DEFAULT_ALPHA = -Math.PI / 2.1;
const DEFAULT_BETA = Math.PI / 3.2;
const LOWER_RADIUS = 50;
/** v1's typical play radius; used to remap (60/r)^1.5 onto v2's larger default zoom. */
const V1_REF_RADIUS = 80;

/**
 * Pan/zoom half-extent. Missing / 0 follows the table; authored values clamp inside it.
 * @param {number} tableHalfF
 * @param {number} [authoredHalfF]
 */
export function resolveCameraHalfF(tableHalfF, authoredHalfF) {
  const table = Math.max(1, Number(tableHalfF) || 0);
  const authored = Number(authoredHalfF);
  if (!Number.isFinite(authored) || authored <= 0) return table;
  return Math.min(table, Math.max(TILE_SIZE_F * 2, authored));
}

/** Camera box for a board. A single authored half scales both axes by the same fraction. */
export function resolveCameraExtents(tableHalfX, tableHalfZ, authoredHalfF) {
  const tx = Math.max(1, Number(tableHalfX) || 0);
  const tz = Math.max(1, Number(tableHalfZ) || tx);
  const authored = Number(authoredHalfF);
  if (!Number.isFinite(authored) || authored <= 0) return { x: tx, z: tz };
  const x = Math.min(tx, Math.max(TILE_SIZE_F * 2, authored));
  const z = Math.min(tz, Math.max(TILE_SIZE_F * 2, tz * (x / tx)));
  return { x, z };
}

/**
 * @param {object} camera Lite ArcRotateCamera
 * @param {HTMLCanvasElement} canvas
 * @param {{ worldHalfF?: number, worldHalfZF?: number, betaBias?: number }} [opts]
 * `betaBias` subtracts radians from the zoom pitch (positive looks more straight down).
 */
export function createCameraController(camera, canvas, opts = {}) {
  let poseListener = null;
  let worldHalfF = opts.worldHalfF ?? WORLD_HALF_F;
  let worldHalfZF = opts.worldHalfZF ?? worldHalfF;
  // Zoom follows the longer axis so a rectangle still fits. Pan clamps per axis.
  let DEFAULT_RADIUS = Math.max(worldHalfF, worldHalfZF) * 1.55;
  let RESET_RADIUS = Math.max(worldHalfF, worldHalfZF) * 1.8;
  /** Max zoom-out - keep the look-up view near the table, not a wide pullback. */
  let UPPER_RADIUS = Math.max(worldHalfF, worldHalfZF) * 2.15;
  /** 1 = the play pullback. Preview framing raises this, then puts it back. */
  let upperScale = 1;
  /**
   * Pitch and FOV use this far radius when set, even if the zoom clamp is farther.
   * Extra preview pullback then holds the in-game far tilt instead of looking down.
   */
  let pitchRadiusLimit = null;
  let betaBias = Number.isFinite(opts.betaBias) ? opts.betaBias : 0;
  /** Preview framing: drag orbits, wheel dollies, pitch is not tied to zoom. */
  let arcRotate = false;
  let savedArcLimits = null;
  let orbitActive = false;
  let orbitPointerId = null;
  let orbitLast = { x: 0, y: 0 };
  const ARC_BETA_MIN = 0.05;
  const ARC_BETA_MAX = 1.52;
  const ARC_DRAG = 0.005;
  const ARC_MIN_RADIUS = 12;
  const velocity = { alpha: 0, radius: 0, panX: 0, panZ: 0 };
  const keyStates = Object.create(null);
  let nudged = false;
  let zoomIdleMs = 0;
  let zoomInputThisTick = false;
  let lastZoomSign = 0;
  let zoomTend = false;
  /** Player pan/zoom/rotate - distinct from a followed pose we applied. */
  let userAimed = false;
  /** Hit min radius - stay there until a zoom-out. Stops the wall bounce. */
  let zoomFloored = false;
  let zoomOutThisTick = false;
  /** Ground under the pointer - zoom-in drifts the look target toward it. */
  /** @type {{ x: number, z: number } | null} */
  let zoomFocus = null;
  let followActive = false;
  let followX = 0;
  let followZ = 0;
  /** Set when a pan gesture drops follow. Caller consumes it so the next selection can re-lock. */
  let followBrokenByPan = false;
  /** @type {{ x?: number, z?: number, radius?: number, alpha?: number, unclamped?: boolean, left: number, rate: number } | null} */
  let ease = null;
  let inputObserver = typeof opts.onInput === 'function' ? opts.onInput : null;
  let canvasRectCache = null;

  let rmbPanActive = false;
  let rmbDidPan = false;
  let rmbLastScreen = { x: 0, y: 0 };
  let rmbDownScreen = { x: 0, y: 0 };
  let rmbDownAt = 0;
  let rmbHoldMs = 0;
  let rmbPointerId = null;

  camera.lowerRadiusLimit = LOWER_RADIUS;
  camera.upperRadiusLimit = UPPER_RADIUS;
  camera.lowerBetaLimit ??= 0.1;
  camera.upperBetaLimit ??= 1.5;

  function applyWorldHalf(next, nextZ) {
    const half = Number(next);
    if (!Number.isFinite(half) || half <= 0) return;
    const z = Number(nextZ);
    worldHalfF = half;
    worldHalfZF = Number.isFinite(z) && z > 0 ? z : half;
    const span = Math.max(worldHalfF, worldHalfZF);
    DEFAULT_RADIUS = span * 1.55;
    RESET_RADIUS = span * 1.8;
    UPPER_RADIUS = span * 2.15 * upperScale;
    camera.upperRadiusLimit = UPPER_RADIUS;
  }

  function setBetaBias(next) {
    betaBias = Number.isFinite(next) ? next : 0;
    snapBeta();
  }

  function setPitchRadiusLimit(next) {
    const n = Number(next);
    pitchRadiusLimit = Number.isFinite(n) && n > 0 ? n : null;
    snapBeta();
  }

  function setUpperRadiusScale(scale) {
    const n = Number(scale);
    upperScale = Number.isFinite(n) && n > 0 ? n : 1;
    applyWorldHalf(worldHalfF, worldHalfZF);
    const { minR, maxR } = radiusLimits();
    if (Number.isFinite(camera.radius)) {
      camera.radius = Math.max(minR, Math.min(maxR, camera.radius));
    }
    if (arcRotate) return;
    snapBeta();
    snapFov();
  }

  function setArcRotate(on) {
    const next = !!on;
    if (next === arcRotate) return;
    arcRotate = next;
    orbitActive = false;
    orbitPointerId = null;
    if (next) {
      savedArcLimits = {
        lo: camera.lowerBetaLimit,
        hi: camera.upperBetaLimit,
        loR: camera.lowerRadiusLimit,
      };
      camera.lowerBetaLimit = ARC_BETA_MIN;
      camera.upperBetaLimit = ARC_BETA_MAX;
      camera.lowerRadiusLimit = ARC_MIN_RADIUS;
      camera.beta = Math.max(ARC_BETA_MIN, Math.min(ARC_BETA_MAX, camera.beta));
      writeFov(CAMERA_BASE_FOV);
      velocity.radius = 0;
      velocity.alpha = 0;
      zoomTend = false;
      clearZoomFocus();
      return;
    }
    if (savedArcLimits) {
      camera.lowerBetaLimit = savedArcLimits.lo;
      camera.upperBetaLimit = savedArcLimits.hi;
      camera.lowerRadiusLimit = savedArcLimits.loR;
      savedArcLimits = null;
    }
    const { minR, maxR } = radiusLimits();
    if (Number.isFinite(camera.radius)) {
      camera.radius = Math.max(minR, Math.min(maxR, camera.radius));
    }
  }

  /** Live board swap (skirmish → stress, etc.) - pan + zoom limits follow the table. */
  function setWorldHalfF(next, nextZ) {
    applyWorldHalf(next, nextZ);
    const { minR, maxR } = radiusLimits();
    if (Number.isFinite(camera.radius)) {
      camera.radius = Math.max(minR, Math.min(maxR, camera.radius));
    }
    snapFov();
    const t = getTarget();
    const margin = 2 * TILE_SIZE_F;
    setTargetXZ(
      Math.max(-worldHalfF + margin, Math.min(worldHalfF - margin, t.x)),
      Math.max(-worldHalfZF + margin, Math.min(worldHalfZF - margin, t.z)),
    );
  }

  function markNudged() {
    nudged = true;
  }

  function noteInput(kind, eventAt) {
    inputObserver?.(kind, eventAt);
  }

  function canvasRect() {
    if (canvasRectCache) return canvasRectCache;
    if (typeof canvas.getBoundingClientRect !== 'function') return null;
    canvasRectCache = canvas.getBoundingClientRect();
    return canvasRectCache;
  }

  function noteUserAim() {
    userAimed = true;
    markNudged();
  }

  function takeUserAim() {
    const aimed = userAimed;
    userAimed = false;
    return aimed;
  }

  function getTarget() {
    const t = camera.target;
    if (!t) return { x: 0, y: 0, z: 0 };
    return { x: t.x ?? 0, y: t.y ?? 0, z: t.z ?? 0 };
  }

  /**
   * Lite target is an observable vec3 (`set` / property setters call markLocalDirty).
   * Replacing `camera.target` or calling a missing `setTarget` leaves the view matrix
   * stale until the next alpha/radius write - pan looks broken until you zoom.
   */
  function setTargetXZ(x, z) {
    const t = camera.target;
    if (!t) return;
    const y = t.y ?? 0;
    if (typeof t.set === 'function') t.set(x, y, z);
    else {
      t.x = x;
      t.y = y;
      t.z = z;
    }
  }

  /** Lite: pos = target + (r·cosα·sinβ, r·cosβ, r·sinα·sinβ). */
  function cameraPosition() {
    const t = getTarget();
    const a = camera.alpha ?? 0;
    const b = camera.beta ?? DEFAULT_BETA;
    const r = camera.radius ?? DEFAULT_RADIUS;
    let sb = Math.sin(b);
    if (sb === 0) sb = 1e-4;
    const cb = Math.cos(b);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    return {
      x: t.x + r * ca * sb,
      y: t.y + r * cb,
      z: t.z + r * sa * sb,
    };
  }

  /** v1 RMB/keyboard: flatten(toTarget), right = (−fz, fx). */
  function groundAxes() {
    const t = getTarget();
    const p = cameraPosition();
    let fx = t.x - p.x;
    let fz = t.z - p.z;
    const len = Math.hypot(fx, fz) || 1;
    fx /= len;
    fz /= len;
    return { rightX: -fz, rightZ: fx, forwardX: fx, forwardZ: fz };
  }

  function clampTargetPan(nx, nz) {
    const margin = 2 * TILE_SIZE_F;
    const minX = -worldHalfF + margin;
    const maxX = worldHalfF - margin;
    const minZ = -worldHalfZF + margin;
    const maxZ = worldHalfZF - margin;
    let px = velocity.panX;
    let pz = velocity.panZ;
    const t = getTarget();
    let x = t.x;
    let z = t.z;
    if (nx >= minX && nx <= maxX) x = nx;
    else px = 0;
    if (nz >= minZ && nz <= maxZ) z = nz;
    else pz = 0;
    velocity.panX = px;
    velocity.panZ = pz;
    setTargetXZ(x, z);
  }

  function followXZ(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    followActive = true;
    followX = x;
    followZ = z;
    velocity.panX = 0;
    velocity.panZ = 0;
    markNudged();
  }

  /** Instant cinematic pose. `unclamped` keeps authored story radii. */
  function setPose(pose = {}, opts = {}) {
    ease = null;
    followActive = false;
    velocity.alpha = 0;
    velocity.radius = 0;
    velocity.panX = 0;
    velocity.panZ = 0;
    zoomTend = false;
    lastZoomSign = 0;
    zoomIdleMs = 0;
    zoomInputThisTick = false;
    zoomOutThisTick = false;
    clearZoomFocus();
    if (Number.isFinite(pose.x) && Number.isFinite(pose.z)) setTargetXZ(pose.x, pose.z);
    if (Number.isFinite(pose.alpha)) camera.alpha = pose.alpha;
    if (Number.isFinite(pose.radius)) {
      if (opts.unclamped) {
        camera.radius = Math.max(8, pose.radius);
        zoomFloored = false;
      } else {
        const { minR, maxR } = radiusLimits();
        camera.radius = Math.max(minR, Math.min(maxR, pose.radius));
        zoomFloored = camera.radius <= minR + 1e-3;
      }
    }
    snapFov();
    snapBeta();
    markNudged();
    poseListener?.();
  }

  /** Soft pull toward a story beat. Player pan/zoom still applies on top. */
  function easePose(pose = {}, opts = {}) {
    followActive = false;
    const ms = Number.isFinite(opts.ms) ? Math.max(0, opts.ms) : STORY_EASE_MS;
    ease = {
      x: pose.x,
      z: pose.z,
      radius: pose.radius,
      alpha: pose.alpha,
      unclamped: !!opts.unclamped,
      left: ms,
      rate: Number.isFinite(opts.rate) ? opts.rate : STORY_EASE_RATE,
    };
    markNudged();
  }

  function getPose() {
    const t = getTarget();
    return {
      x: t.x,
      z: t.z,
      radius: camera.radius ?? DEFAULT_RADIUS,
      alpha: camera.alpha ?? 0,
    };
  }

  /** Instant snap to a ground point (control-group double-tap). */
  function lookAtXZ(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    velocity.panX = 0;
    velocity.panZ = 0;
    clampTargetPan(x, z);
    if (followActive) {
      followX = x;
      followZ = z;
    }
    markNudged();
  }

  function stopFollow() {
    followActive = false;
  }

  function isFollowing() {
    return followActive;
  }

  /** Pan drops Space / spectator follow. Selection or Space re-locks on the next followXZ. */
  function breakFollowForPan() {
    if (!followActive) return;
    followActive = false;
    followBrokenByPan = true;
  }

  function consumePanBrokeFollow() {
    const broken = followBrokenByPan;
    followBrokenByPan = false;
    return broken;
  }

  function nudgePan(dx, dz) {
    if (!dx && !dz) return;
    noteInput('pan');
    noteUserAim();
    breakFollowForPan();
    markNudged();
    velocity.panX += dx;
    velocity.panZ += dz;
  }

  /** Camera-relative analog pan (WASD / left stick). right = screen-right, forward = into the map. */
  function nudgeLookPan(right, forward) {
    if (right || forward) noteInput('analog-pan');
    applyLookPan(right, forward);
  }

  function applyLookPan(panX, panZ) {
    if (!panX && !panZ) return;
    noteUserAim();
    breakFollowForPan();
    markNudged();
    const { rightX, rightZ, forwardX, forwardZ } = groundAxes();
    const zoomFactor = Math.max(0.3, Math.min(2.0, camera.radius / 80));
    const panSens = KEY_PAN_BASE * zoomFactor;
    const wx = (rightX * panX + forwardX * panZ) * panSens;
    const wz = (rightZ * panX + forwardZ * panZ) * panSens;
    velocity.panX += wx * 0.25;
    velocity.panZ += wz * 0.25;
    const maxVel = panSens * 8.0;
    velocity.panX = Math.max(-maxVel, Math.min(maxVel, velocity.panX));
    velocity.panZ = Math.max(-maxVel, Math.min(maxVel, velocity.panZ));
  }

  function radiusLimits() {
    const minR = camera.lowerRadiusLimit ?? LOWER_RADIUS;
    const maxR = camera.upperRadiusLimit ?? UPPER_RADIUS;
    return { minR, maxR, span: Math.max(1e-6, maxR - minR) };
  }

  function zoomNormalized() {
    const { minR, maxR } = radiusLimits();
    const hi = pitchRadiusLimit == null ? maxR : Math.min(maxR, pitchRadiusLimit);
    return cameraZoomNormalized(camera.radius, minR, hi);
  }

  function writeFov(value) {
    const v = Number(value);
    if (!Number.isFinite(v)) return;
    camera.fov = Math.min(CAMERA_CLOSE_FOV, Math.max(CAMERA_BASE_FOV, v));
  }

  function fovDest() {
    if (zoomFloored && !zoomOutThisTick) return CAMERA_CLOSE_FOV;
    return Math.min(CAMERA_CLOSE_FOV, fovForNormalizedZoom(zoomNormalized()));
  }

  function snapFov() {
    writeFov(fovDest());
  }

  function destBeta() {
    const loB = camera.lowerBetaLimit ?? 0.1;
    const hiB = camera.upperBetaLimit ?? 1.5;
    return Math.max(loB, Math.min(hiB, betaForNormalizedZoom(zoomNormalized()) - betaBias));
  }

  function snapBeta() {
    camera.beta = destBeta();
  }

  function chaseBeta(dtSec) {
    const dest = destBeta();
    const cur = Number.isFinite(camera.beta) ? camera.beta : dest;
    const u = 1 - Math.exp(-BETA_CHASE_RATE * Math.max(0, dtSec));
    const next = cur + (dest - cur) * u;
    const loB = camera.lowerBetaLimit ?? 0.1;
    const hiB = camera.upperBetaLimit ?? 1.5;
    camera.beta = Math.max(loB, Math.min(hiB, Math.abs(next - dest) < 1e-4 ? dest : next));
  }

  function pinZoomFloor() {
    if (ease?.unclamped || zoomOutThisTick || !zoomFloored) return;
    const { minR } = radiusLimits();
    camera.radius = minR;
    velocity.radius = 0;
    camera.inertialRadiusOffset = 0;
  }

  function fovCatching() {
    const dest = fovDest();
    const cur = Number.isFinite(camera.fov) ? camera.fov : dest;
    return Math.abs(cur - dest) > FOV_CHASE_EPS;
  }

  function chaseFov(dtSec) {
    const dest = fovDest();
    const cur = Number.isFinite(camera.fov) ? camera.fov : dest;
    const u = 1 - Math.exp(-FOV_CHASE_RATE * Math.max(0, dtSec));
    const next = cur + (dest - cur) * u;
    writeFov(Math.abs(next - dest) < FOV_CHASE_EPS ? dest : next);
  }

  function playRadius() {
    const { minR, maxR } = radiusLimits();
    return cameraPlayRadius(minR, maxR);
  }

  /**
   * While follow is locked, ease outward toward the close detent if we are
   * inside it. Farther zooms stay where the player left them. An active zoom
   * owns the radius until it goes quiet.
   */
  function applyFollowDetent(dt, minR, maxR) {
    if (!followActive || zoomTend || ease || arcRotate) return;
    if (zoomIdleMs < FOLLOW_DETENT_IDLE_MS) return;
    if (Math.abs(velocity.radius) >= ZOOM_THRESHOLD) return;
    const dest = cameraDetentRadius(minR, maxR);
    if (camera.radius >= dest - 0.05) return;
    zoomFloored = false;
    const u = 1 - Math.exp(-FOLLOW_DETENT_RATE * Math.max(0, dt));
    camera.radius += (dest - camera.radius) * u;
    if (camera.radius > dest - 0.12) camera.radius = dest;
  }

  function predictZoomRestRadius() {
    const { minR, maxR, span } = radiusLimits();
    let r = camera.radius;
    let v = velocity.radius;
    for (let i = 0; i < 80 && Math.abs(v) >= ZOOM_THRESHOLD; i++) {
      const n = Math.max(0, Math.min(1, (r - minR) / span));
      r += v * zoomSpeedForNormalized(n);
      v *= MOMENTUM * DAMPING;
      if (r <= minR) return minR;
      if (r >= maxR) return maxR;
    }
    return r;
  }

  function clearZoomFocus() {
    zoomFocus = null;
  }

  /** Keep the pointer pivot under the cursor when the look-at pans. */
  function carryPointerFocus(dx, dz) {
    if (!zoomFocus) return;
    if (Math.abs(dx) < 1e-8 && Math.abs(dz) < 1e-8) return;
    zoomFocus.x += dx;
    zoomFocus.z += dz;
  }

  /**
   * Ground hit under a screen point, using the same orbit as pan (Y=target plane).
   * @param {number} clientX
   * @param {number} clientY
   * @returns {{ x: number, z: number } | null}
   */
  function screenToGround(clientX, clientY) {
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    const rect = canvasRect();
    if (!rect) return null;
    const w = rect.width || 1;
    const h = rect.height || 1;
    const ndcX = (2 * (clientX - (rect.left || 0))) / w - 1;
    const ndcY = 1 - (2 * (clientY - (rect.top || 0))) / h;
    const p = cameraPosition();
    const t = getTarget();
    let lx = t.x - p.x;
    let ly = (t.y ?? 0) - p.y;
    let lz = t.z - p.z;
    const llen = Math.hypot(lx, ly, lz) || 1;
    lx /= llen;
    ly /= llen;
    lz /= llen;
    // right = worldUp × look; camera-up = look × right. NDC +Y is the top of the screen.
    let rx = lz;
    let rz = -lx;
    const rlen = Math.hypot(rx, rz);
    if (rlen < 1e-8) return null;
    rx /= rlen;
    rz /= rlen;
    const ux = ly * rz;
    const uy = lz * rx - lx * rz;
    const uz = -ly * rx;
    const fov = camera.fov ?? CAMERA_BASE_FOV;
    const tanY = Math.tan(fov / 2);
    const tanX = tanY * (w / h);
    const dx = lx + rx * ndcX * tanX + ux * ndcY * tanY;
    const dy = ly + uy * ndcY * tanY;
    const dz = lz + rz * ndcX * tanX + uz * ndcY * tanY;
    if (Math.abs(dy) < 1e-8) return null;
    const s = ((t.y ?? 0) - p.y) / dy;
    if (s < 0) return null;
    return { x: p.x + dx * s, z: p.z + dz * s };
  }

  function setZoomFocusFromScreen(clientX, clientY) {
    if (followActive) return;
    const g = screenToGround(clientX, clientY);
    if (!g) return;
    zoomFocus = g;
  }

  function applyPointerFocusPan(rBefore, rAfter) {
    if (!zoomFocus || followActive) return;
    const zooming =
      Math.abs(rAfter - rBefore) > 1e-4 ||
      zoomTend ||
      Math.abs(velocity.radius) >= ZOOM_THRESHOLD;
    if (!zooming) {
      clearZoomFocus();
      return;
    }
    const t = getTarget();
    const zoomShift = zoomFocusShift(t.x, t.z, zoomFocus.x, zoomFocus.z, rBefore, rAfter);
    const x = t.x + zoomShift.x;
    const z = t.z + zoomShift.z;
    if (Math.abs(x - t.x) < 1e-8 && Math.abs(z - t.z) < 1e-8) return;
    clampTargetPan(x, z);
  }

  /** @param {{ x: number, y: number }} [screen] client coords (cursor or pinch centroid) */
  function applyZoomInput(delta, screen) {
    noteUserAim();
    markNudged();
    zoomTend = false;
    zoomIdleMs = 0;
    zoomInputThisTick = true;
    if (delta !== 0) lastZoomSign = Math.sign(delta);
    if (screen && Number.isFinite(screen.x) && Number.isFinite(screen.y)) {
      setZoomFocusFromScreen(screen.x, screen.y);
    }
    const { minR, maxR } = radiusLimits();
    const r = camera.radius;
    if (delta > 0) {
      zoomFloored = false;
      zoomOutThisTick = true;
    }
    // At a zoom stop, drop momentum into the wall instead of banking it.
    if (delta < 0 && (zoomFloored || r <= minR + 1e-3)) {
      velocity.radius = 0;
      camera.radius = minR;
      zoomFloored = true;
      return;
    }
    if (delta > 0 && r >= maxR - 1e-3) {
      if (velocity.radius > 0) velocity.radius = 0;
      return;
    }
    velocity.radius += delta;
  }

  function nudgeZoom(delta, screen) {
    if (delta) noteInput('analog-zoom');
    applyZoomInput(delta, screen);
  }

  /** Yaw stays on the current look target. */
  function applyRotateInput(deltaAlpha) {
    noteUserAim();
    velocity.alpha += deltaAlpha;
  }

  function nudgeRotate(deltaAlpha) {
    if (deltaAlpha) noteInput('analog-rotate');
    applyRotateInput(deltaAlpha);
  }

  /** Immediate yaw - rim drag tracks the finger. Does not bank coast velocity. */
  function rotateBy(deltaAlpha) {
    if (!deltaAlpha) return;
    noteInput('direct-rotate');
    noteUserAim();
    camera.alpha += deltaAlpha;
  }

  /** Immediate radius - rim drag tracks the finger. Does not bank coast velocity. */
  function zoomBy(delta) {
    if (!delta) return;
    noteInput('direct-zoom');
    noteUserAim();
    zoomTend = false;
    zoomIdleMs = 0;
    zoomInputThisTick = true;
    lastZoomSign = Math.sign(delta);
    const { minR, maxR } = radiusLimits();
    const r = camera.radius;
    if (delta > 0) {
      zoomFloored = false;
      zoomOutThisTick = true;
    }
    if (delta < 0 && (zoomFloored || r <= minR + 1e-3)) {
      camera.radius = minR;
      zoomFloored = true;
      return;
    }
    if (delta > 0 && r >= maxR - 1e-3) return;
    camera.radius = Math.max(minR, Math.min(maxR, r + delta));
    if (camera.radius <= minR + 1e-3) zoomFloored = true;
  }

  function handleWheel(e) {
    if (!camera) return;
    if (arcRotate && (e.buttons & 2) === 0 && !e.shiftKey) {
      noteInput('wheel-zoom', e.timeStamp);
      markNudged();
      e.preventDefault();
      const step = INVERSE_ZOOM * e.deltaY * 0.0015 * Math.max(ARC_MIN_RADIUS, camera.radius || DEFAULT_RADIUS);
      zoomBy(step);
      return;
    }
    noteInput((e.buttons & 2) !== 0 || e.shiftKey ? 'wheel-rotate' : 'wheel-zoom', e.timeStamp);
    markNudged();
    e.preventDefault();
    const delta = e.deltaY;
    const screen = { x: e.clientX, y: e.clientY };
    if ((e.buttons & 2) !== 0 || e.shiftKey) {
      const impulse = INVERSE_ROT * delta * ROT_WHEEL;
      applyRotateInput(Math.max(-ROT_WHEEL_MAX, Math.min(ROT_WHEEL_MAX, impulse)));
    } else {
      applyZoomInput(INVERSE_ZOOM * delta * ZOOM_WHEEL, screen);
    }
  }

  function endRmbPan() {
    rmbHoldMs = 0;
    if (!rmbPanActive) return false;
    rmbPanActive = false;
    rmbPointerId = null;
    return rmbDidPan;
  }

  function eventNow(e) {
    const t = e?.timeStamp;
    return typeof t === 'number' && Number.isFinite(t) ? t : performance.now();
  }

  function rmbHeldMs(e) {
    return Math.max(rmbHoldMs, Math.max(0, eventNow(e) - rmbDownAt));
  }

  function handlePointerDown(e) {
    if (e.pointerType === 'touch') return false;
    if (arcRotate && e.button === 0) {
      orbitActive = true;
      orbitPointerId = e.pointerId;
      orbitLast = { x: e.clientX, y: e.clientY };
      canvas?.setPointerCapture?.(e.pointerId);
      e.preventDefault();
      return true;
    }
    if (e.button !== 2) return false;

    rmbPanActive = true;
    rmbDidPan = false;
    rmbPointerId = e.pointerId;
    rmbLastScreen = { x: e.clientX, y: e.clientY };
    rmbDownScreen = { x: e.clientX, y: e.clientY };
    rmbDownAt = eventNow(e);
    rmbHoldMs = 0;
    e.preventDefault();
    return true;
  }

  /** Screen-space px delta → ground-plane world delta (camera-relative axes, current zoom). */
  function screenDeltaToGroundPan(screenDx, screenDy) {
    const cam = camera;
    const rect = canvasRect();
    if (!rect) return { wx: 0, wz: 0 };
    const fov = cam.fov ?? CAMERA_BASE_FOV;
    const pixelsToWorld =
      (2 * (cam.radius || DEFAULT_RADIUS) * Math.tan(fov / 2)) / Math.max(1, rect.height);
    const { rightX, rightZ, forwardX, forwardZ } = groundAxes();
    return {
      wx: (rightX * screenDx + forwardX * screenDy) * pixelsToWorld,
      wz: (rightZ * screenDx + forwardZ * screenDy) * pixelsToWorld,
    };
  }

  /** v1: basePanSens * min(1, (60/r)^1.5), with r remapped so DEFAULT_RADIUS ≈ v1's ~80. */
  function panZoomFactor() {
    const r = Math.max(1, camera.radius || DEFAULT_RADIUS);
    const effectiveR = r * (V1_REF_RADIUS / DEFAULT_RADIUS);
    return Math.min(1.0, Math.pow(60 / effectiveR, 1.5));
  }

  /** Shared by RMB drag and touch centroid-pan - same feel, one formula. */
  function panByScreenDelta(screenDx, screenDy, sensBase) {
    if (!screenDx && !screenDy) return;
    noteInput('pointer-pan');
    noteUserAim();
    breakFollowForPan();
    const { wx, wz } = screenDeltaToGroundPan(screenDx, screenDy);
    const panSens = sensBase * panZoomFactor();
    markNudged();
    velocity.panX += wx * panSens;
    velocity.panZ += wz * panSens;
  }

  function rmbTravelPx(clientX, clientY) {
    return Math.hypot(clientX - rmbDownScreen.x, clientY - rmbDownScreen.y);
  }

  /**
   * Pan starts where the camera already is. Distance past the lasso break, or
   * a settled hold, only decides that this press is a drag.
   */
  function applyRmbPanTo(clientX, clientY, heldMs) {
    if (!rmbDidPan) {
      rmbLastScreen = { x: clientX, y: clientY };
      const travel = rmbTravelPx(clientX, clientY);
      if (travel <= RMB_PAN_DRAG_THRESHOLD_PX && heldMs < RMB_PAN_MIN_HOLD_MS) return;
      rmbDidPan = true;
      return;
    }
    const screenDx = clientX - rmbLastScreen.x;
    const screenDy = clientY - rmbLastScreen.y;
    rmbLastScreen = { x: clientX, y: clientY };
    if (screenDx !== 0 || screenDy !== 0) {
      panByScreenDelta(screenDx, screenDy, RMB_PAN_BASE);
    }
  }

  function handlePointerMove(e) {
    if (orbitActive && (orbitPointerId == null || e.pointerId === orbitPointerId)) {
      const dx = e.clientX - orbitLast.x;
      const dy = e.clientY - orbitLast.y;
      orbitLast = { x: e.clientX, y: e.clientY };
      camera.alpha -= dx * ARC_DRAG;
      const lo = camera.lowerBetaLimit ?? ARC_BETA_MIN;
      const hi = camera.upperBetaLimit ?? ARC_BETA_MAX;
      camera.beta = Math.max(lo, Math.min(hi, camera.beta - dy * ARC_DRAG));
      return true;
    }
    if (!rmbPanActive) return false;
    if (rmbPointerId != null && e.pointerId !== rmbPointerId) return false;
    applyRmbPanTo(e.clientX, e.clientY, rmbHeldMs(e));
    return true;
  }

  function endOrbit() {
    if (!orbitActive) return false;
    const id = orbitPointerId;
    orbitActive = false;
    orbitPointerId = null;
    if (id != null) {
      try { canvas?.releasePointerCapture?.(id); } catch { /* pointer already released */ }
    }
    return true;
  }

  function handlePointerUp(e) {
    if (orbitActive && (e.button === 0 || e.type === 'pointercancel')) {
      if (orbitPointerId == null || e.pointerId === orbitPointerId || e.type === 'pointercancel') {
        return endOrbit();
      }
    }
    if (!rmbPanActive) return false;
    if (e.type !== 'pointercancel' && e.button !== 2) return false;
    if (rmbPointerId != null && e.pointerId !== rmbPointerId && e.type !== 'pointercancel') {
      return false;
    }
    // Last sample - a drag can skip moves and land past the latch only on up.
    if (e.type !== 'pointercancel' && e.clientX != null && e.clientY != null) {
      applyRmbPanTo(e.clientX, e.clientY, rmbHeldMs(e));
    }
    return endRmbPan();
  }

  function clearKeyStates() {
    for (const k of Object.keys(keyStates)) keyStates[k] = false;
  }

  /** Drop coasting velocity (e.g. input unlock after splash) without resetting the camera pose. */
  function clearVelocity() {
    velocity.alpha = 0;
    velocity.radius = 0;
    velocity.panX = 0;
    velocity.panZ = 0;
    zoomTend = false;
    lastZoomSign = 0;
    zoomIdleMs = 0;
    zoomInputThisTick = false;
    clearZoomFocus();
    camera.inertialPanningX = 0;
    camera.inertialPanningY = 0;
    camera.inertialAlphaOffset = 0;
    camera.inertialBetaOffset = 0;
    camera.inertialRadiusOffset = 0;
  }

  function isRmbPanning() {
    return rmbPanActive;
  }

  function handleKeyDown(e) {
    if (e.repeat) return;
    // Let browser shortcuts through (e.g. Ctrl+Shift+R hard reload).
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    // BUTTON stays eligible - HUD clicks leave buttons focused and used to
    // freeze pan until the canvas was clicked.
    if (active && ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName)) return;
    const key = e.key.toLowerCase();
    if (!CAMERA_KEYS.has(key)) return;
    noteInput('keyboard', e.timeStamp);
    e.preventDefault();
    keyStates[key] = true;
    noteUserAim();
    if (key === 'r' || key === 'pageup') {
      camera.alpha += KEY_ROT_SPEED;
    } else if (key === 'w' || key === 'pagedown') {
      camera.alpha -= KEY_ROT_SPEED;
    } else if (key === 'z') {
      applyZoomInput(3.0);
    } else if (key === 'v') {
      applyZoomInput(-3.0);
    }
  }

  function handleKeyUp(e) {
    keyStates[e.key.toLowerCase()] = false;
  }

  function applyHeldKeys() {
    if (keyStates.r || keyStates.pageup) {
      markNudged();
      camera.alpha += KEY_ROT_SPEED;
    } else if (keyStates.w || keyStates.pagedown) {
      markNudged();
      camera.alpha -= KEY_ROT_SPEED;
    }
    if (keyStates.z) applyZoomInput(KEY_ZOOM_SPEED);
    if (keyStates.v) applyZoomInput(-KEY_ZOOM_SPEED);

    let panX = 0;
    let panZ = 0;
    if (keyStates.e) panZ += 1.0;
    if (keyStates.d) panZ -= 1.0;
    if (keyStates.s) panX += 1.0;
    if (keyStates.f) panX -= 1.0;
    if (keyStates.arrowup) panZ += 1.0;
    if (keyStates.arrowdown) panZ -= 1.0;
    if (keyStates.arrowleft) panX += 1.0;
    if (keyStates.arrowright) panX -= 1.0;

    applyLookPan(panX, panZ);
  }

  function velocitiesIdle() {
    return (
      velocity.alpha === 0 &&
      velocity.radius === 0 &&
      velocity.panX === 0 &&
      velocity.panZ === 0
    );
  }

  function anyKeyHeld() {
    for (const k of Object.keys(keyStates)) {
      if (keyStates[k]) return true;
    }
    return false;
  }

  function tick(dtMs) {
    // Reuse layout geometry across high-rate events, never across rendered frames.
    canvasRectCache = null;
    // Idle frames still count a held right button. Latch in place: no catch-up.
    if (rmbPanActive && !rmbDidPan) {
      rmbHoldMs += Number(dtMs) || 16;
      if (rmbHoldMs >= RMB_PAN_MIN_HOLD_MS) rmbDidPan = true;
    }
    if (!nudged && !followActive && !anyKeyHeld() && !ease && !fovCatching()) {
      pinZoomFloor();
      return;
    }

    pinZoomFloor();
    applyHeldKeys();

    const dt = Math.min(0.05, Math.max(0, (Number(dtMs) || 16) / 1000));
    if (!zoomInputThisTick) zoomIdleMs += Number(dtMs) || 16;
    zoomInputThisTick = false;

    const { minR, maxR, span } = radiusLimits();
    const normalized = Math.max(0, Math.min(1, (camera.radius - minR) / span));

    velocity.alpha *= MOMENTUM;
    velocity.radius *= MOMENTUM;
    if (followActive) {
      velocity.panX = 0;
      velocity.panZ = 0;
    } else {
      velocity.panX *= PAN_DECAY;
      velocity.panZ *= PAN_DECAY;
      velocity.panX *= PAN_DAMP;
      velocity.panZ *= PAN_DAMP;
    }
    velocity.alpha *= DAMPING;
    velocity.radius *= DAMPING;

    if (Math.abs(velocity.alpha) < ROT_THRESHOLD) velocity.alpha = 0;
    if (Math.abs(velocity.radius) < ZOOM_THRESHOLD) velocity.radius = 0;
    if (Math.abs(velocity.panX) < PAN_THRESHOLD) velocity.panX = 0;
    if (Math.abs(velocity.panZ) < PAN_THRESHOLD) velocity.panZ = 0;

    if (!zoomTend && lastZoomSign !== 0 && zoomIdleMs >= ZOOM_TEND_IDLE_MS) {
      const destR = playRadius();
      const toDest = destR - camera.radius;
      const tossedToward = lastZoomSign * toDest > 0;
      const homeR = ZOOM_TEND_HOME * span;
      const nearR = ZOOM_TEND_NEAR * span;
      if (tossedToward && zoomTendCatch(camera.radius, destR, predictZoomRestRadius(), homeR, nearR)) {
        zoomTend = true;
      } else {
        lastZoomSign = 0;
      }
    }

    const dAlpha = velocity.alpha;
    camera.alpha += dAlpha;

    const t = getTarget();
    if (followActive) {
      const dist = Math.hypot(followX - t.x, followZ - t.z);
      const next = chaseToward(t.x, t.z, followX, followZ, dt, followChaseRate(dist));
      clampTargetPan(next.x, next.z);
    } else {
      clampTargetPan(t.x + velocity.panX, t.z + velocity.panZ);
      const after = getTarget();
      carryPointerFocus(after.x - t.x, after.z - t.z);
    }

    const rBefore = camera.radius;
    if (zoomTend) {
      const destR = playRadius();
      const u = 1 - Math.exp(-ZOOM_TEND_RATE * dt);
      camera.radius += (destR - camera.radius) * u;
      velocity.radius *= 0.8;
      if (Math.abs(velocity.radius) < ZOOM_THRESHOLD) velocity.radius = 0;
      if (Math.abs(camera.radius - destR) < 0.4 && velocity.radius === 0) {
        camera.radius = destR;
        zoomTend = false;
        lastZoomSign = 0;
      }
    } else {
      const next = camera.radius + velocity.radius * zoomSpeedForNormalized(normalized);
      if (ease?.unclamped) camera.radius = Math.max(8, next);
      else if (next <= minR) {
        camera.radius = minR;
        velocity.radius = 0;
        zoomFloored = true;
      } else if (next >= maxR) {
        camera.radius = maxR;
        if (velocity.radius > 0) velocity.radius = 0;
      } else {
        camera.radius = next;
      }
    }

    if (!ease?.unclamped) {
      if (zoomFloored && !zoomOutThisTick) {
        camera.radius = minR;
        velocity.radius = 0;
      } else if (camera.radius <= minR + 1e-3) {
        camera.radius = minR;
        zoomFloored = true;
        if (velocity.radius < 0 || !zoomOutThisTick) velocity.radius = 0;
      } else if (camera.radius >= maxR - 1e-3) {
        camera.radius = maxR;
        if (velocity.radius > 0) velocity.radius = 0;
      } else {
        zoomFloored = false;
      }
    } else if (camera.radius < 8) {
      camera.radius = 8;
      zoomFloored = false;
    }

    applyPointerFocusPan(rBefore, camera.radius);
    if (ease) {
      const u = 1 - Math.exp(-ease.rate * dt);
      const now = getTarget();
      if (Number.isFinite(ease.x) && Number.isFinite(ease.z)) {
        clampTargetPan(now.x + (ease.x - now.x) * u, now.z + (ease.z - now.z) * u);
      }
      if (Number.isFinite(ease.alpha)) camera.alpha = lerpAngle(camera.alpha, ease.alpha, u);
      if (Number.isFinite(ease.radius)) {
        const dest = ease.unclamped
          ? Math.max(8, ease.radius)
          : Math.max(minR, Math.min(maxR, ease.radius));
        camera.radius += (dest - camera.radius) * u;
      }
      ease.left -= Number(dtMs) || 16;
      if (ease.left <= 0) ease = null;
    }

    if (!ease?.unclamped) {
      if (zoomFloored && !zoomOutThisTick) {
        camera.radius = minR;
        velocity.radius = 0;
      } else if (camera.radius <= minR) {
        camera.radius = minR;
        zoomFloored = true;
        if (velocity.radius < 0) velocity.radius = 0;
      } else if (camera.radius >= maxR) {
        camera.radius = maxR;
        if (velocity.radius > 0) velocity.radius = 0;
      }
    } else if (camera.radius < 8) {
      camera.radius = 8;
    }

    zoomOutThisTick = false;
    applyFollowDetent(dt, minR, maxR);

    if (!arcRotate) {
      chaseBeta(dt);
      chaseFov(dt);
    } else {
      writeFov(CAMERA_BASE_FOV);
    }

    // Clear Lite inertial leftovers so they never fight us.
    camera.inertialPanningX = 0;
    camera.inertialPanningY = 0;
    camera.inertialAlphaOffset = 0;
    camera.inertialBetaOffset = 0;
    camera.inertialRadiusOffset = 0;

    if (!followActive && !rmbPanActive && !anyKeyHeld() && velocitiesIdle() && !zoomTend && lastZoomSign === 0 && !ease) {
      nudged = false;
    }
  }

  function reset() {
    ease = null;
    followActive = false;
    followBrokenByPan = false;
    velocity.alpha = 0;
    velocity.radius = 0;
    velocity.panX = 0;
    velocity.panZ = 0;
    zoomTend = false;
    lastZoomSign = 0;
    zoomIdleMs = 0;
    zoomInputThisTick = false;
    zoomOutThisTick = false;
    zoomFloored = false;
    userAimed = false;
    clearZoomFocus();
    camera.alpha = DEFAULT_ALPHA;
    camera.radius = RESET_RADIUS;
    {
      const { minR, span } = radiusLimits();
      const n = Math.max(0, Math.min(1, (RESET_RADIUS - minR) / span));
      camera.beta = betaForNormalizedZoom(n);
      snapFov();
      snapBeta();
    }
    setTargetXZ(0, 0);
    camera.inertialPanningX = 0;
    camera.inertialPanningY = 0;
    camera.inertialAlphaOffset = 0;
    camera.inertialBetaOffset = 0;
    camera.inertialRadiusOffset = 0;
    nudged = false;
    endRmbPan();
  }

  if (camera.radius == null) camera.radius = DEFAULT_RADIUS;
  snapFov();
  if (betaBias !== 0) snapBeta();

  return {
    handleWheel,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleKeyDown,
    handleKeyUp,
    clearKeyStates,
    clearVelocity,
    isRmbPanning,
    followXZ,
    lookAtXZ,
    setPose,
    easePose,
    getPose,
    stopFollow,
    isFollowing,
    consumePanBrokeFollow,
    nudgePan,
    nudgeLookPan,
    nudgeZoom,
    nudgeRotate,
    rotateBy,
    zoomBy,
    panByScreenDelta,
    getRadius: () => camera.radius,
    setWorldHalfF,
    setBetaBias,
    setPitchRadiusLimit,
    setUpperRadiusScale,
    setArcRotate,
    tick,
    reset,
    markNudged,
    takeUserAim,
    setInputObserver(observer) {
      inputObserver = typeof observer === 'function' ? observer : null;
    },
    /** Orbit eye and look target after the latest pose write. */
    cameraEye() {
      const p = cameraPosition();
      const t = getTarget();
      return { eye: [p.x, p.y, p.z], target: { x: t.x, y: t.y, z: t.z } };
    },
    /** Fires after an authored pose lands (level load, campaign shot, replay). */
    setPoseListener(fn) {
      poseListener = typeof fn === 'function' ? fn : null;
    },
  };
}
