/**
 * Pose helpers so a tilted radial's hub hole stays on the selected building.
 * Scale is refined from the posed center so HUD size stays stable.
 */

import { CAMERA_HORIZON_BETA, CAMERA_LOOK_DOWN_BETA } from './cameraController.js';

/** Recline off the gaze at the look-down. */
export const MENU_LEAN_BACK = 0.26;
/** Opposite lean off the gaze toward the horizon. */
export const MENU_LEAN_FORWARD = 0.41;
// the previous two variables are named backwards for what they do, possibly the numbers run the wrong way also

/**
 * World tilt of an in-game menu, radians from horizontal toward the camera.
 * Tracks the camera pitch with some slack: a recline at the look-down, and a
 * smaller lean the other way toward the horizon.
 * @param {number} beta
 */
export function menuTiltForBeta(beta) {
  const b = Number.isFinite(beta) ? beta : Math.PI / 3.2;
  const span = Math.max(1e-3, CAMERA_HORIZON_BETA - CAMERA_LOOK_DOWN_BETA);
  const t = Math.max(0, Math.min(1, (b - CAMERA_LOOK_DOWN_BETA) / span));
  const u = t * t * (3 - 2 * t);
  return b + (1 - u) * MENU_LEAN_BACK - u * MENU_LEAN_FORWARD;
}

/**
 * Slide `liftY` above the building onto the camera→building ray.
 * The hub hole then shares the building's screen position.
 *
 * @param {{ x: number, y: number, z: number }} eye
 * @param {number} anchorX
 * @param {number} anchorY
 * @param {number} anchorZ
 * @param {number} liftY
 * @returns {{ x: number, y: number, z: number }}
 */
export function frameRadialCenterOnAnchor(eye, anchorX, anchorY, anchorZ, liftY) {
  const desiredY = anchorY + liftY;
  const dy = anchorY - eye.y;
  if (!Number.isFinite(desiredY) || Math.abs(dy) < 1e-5) {
    return { x: anchorX, y: desiredY, z: anchorZ };
  }
  let t = (desiredY - eye.y) / dy;
  if (!Number.isFinite(t)) {
    return { x: anchorX, y: desiredY, z: anchorZ };
  }
  // Stay between the eye and the building so the hole frames it.
  t = Math.max(0.08, Math.min(0.97, t));
  return {
    x: eye.x + t * (anchorX - eye.x),
    y: eye.y + t * (anchorY - eye.y),
    z: eye.z + t * (anchorZ - eye.z),
  };
}

/**
 * Near-ring ground clearance used by both radials (sin(tilt) * rim + pad).
 * @param {number} tilt
 * @param {number} rimR
 * @param {number} hudScale
 * @param {number} [extraLift]
 */
export function radialNearRingLift(tilt, rimR, hudScale, extraLift = 1.2) {
  return Math.sin(tilt) * rimR * hudScale + extraLift;
}

/**
 * Frame the selected building in the hub hole and return the posed center + scale.
 *
 * @param {{ x: number, y: number, z: number }} eye
 * @param {number} anchorX
 * @param {number} anchorY
 * @param {number} anchorZ
 * @param {(dist: number) => number} scaleForDist
 * @param {number} rimR
 * @param {number} tilt
 * @param {number} [extraLift]
 * @returns {{ x: number, y: number, z: number, hudScale: number }}
 */
export function poseRadialFramingBuilding(
  eye,
  anchorX,
  anchorY,
  anchorZ,
  scaleForDist,
  rimR,
  tilt,
  extraLift = 1.2,
) {
  const distA =
    Math.hypot(eye.x - anchorX, eye.y - anchorY, eye.z - anchorZ) || 110;
  let hudScale = scaleForDist(distA);
  let center = frameRadialCenterOnAnchor(
    eye,
    anchorX,
    anchorY,
    anchorZ,
    radialNearRingLift(tilt, rimR, hudScale, extraLift),
  );
  const distC =
    Math.hypot(eye.x - center.x, eye.y - center.y, eye.z - center.z) || 110;
  hudScale = scaleForDist(distC);
  center = frameRadialCenterOnAnchor(
    eye,
    anchorX,
    anchorY,
    anchorZ,
    radialNearRingLift(tilt, rimR, hudScale, extraLift),
  );
  const distFinal =
    Math.hypot(eye.x - center.x, eye.y - center.y, eye.z - center.z) || 110;
  return {
    x: center.x,
    y: center.y,
    z: center.z,
    hudScale: scaleForDist(distFinal),
  };
}

/**
 * Camera-right / camera-up at a world point (world Y is up).
 * @param {{ x: number, y: number, z: number }} eye
 */
export function cameraRightUp(eye, x, y, z) {
  let vx = x - eye.x;
  let vy = y - eye.y;
  let vz = z - eye.z;
  const vlen = Math.hypot(vx, vy, vz);
  if (vlen < 1e-6) return { rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0 };
  vx /= vlen;
  vy /= vlen;
  vz /= vlen;
  let rx = vz;
  let ry = 0;
  let rz = -vx;
  const rlen = Math.hypot(rx, rz);
  if (rlen < 1e-4) {
    rx = 1;
    rz = 0;
  } else {
    rx /= rlen;
    rz /= rlen;
  }
  let ux = vy * rz - vz * ry;
  let uy = vz * rx - vx * rz;
  let uz = vx * ry - vy * rx;
  const ulen = Math.hypot(ux, uy, uz) || 1;
  ux /= ulen;
  uy /= ulen;
  uz /= ulen;
  return { rx, ry, rz, ux, uy, uz };
}

/**
 * Apparent CSS-px radius of a world-space disc at `hud` depth.
 * @param {(x: number, y: number, z: number) => { x: number, y: number } | null} worldToScreen
 */
export function apparentScreenRadius(eye, x, y, z, worldR, worldToScreen) {
  const c = worldToScreen?.(x, y, z);
  if (!c || !(worldR > 0)) return 0;
  const { rx, ry, rz, ux, uy, uz } = cameraRightUp(eye, x, y, z);
  const pR = worldToScreen(x + rx * worldR, y + ry * worldR, z + rz * worldR);
  const pU = worldToScreen(x + ux * worldR, y + uy * worldR, z + uz * worldR);
  let r = 0;
  if (pR) r = Math.max(r, Math.hypot(pR.x - c.x, pR.y - c.y));
  if (pU) r = Math.max(r, Math.hypot(pU.x - c.x, pU.y - c.y));
  return r;
}

function smoothstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function screenToWorldDelta(eye, x, y, z, dx, dy, worldToScreen) {
  if (!dx && !dy) return { x: 0, y: 0, z: 0 };
  const { rx, ry, rz, ux, uy, uz } = cameraRightUp(eye, x, y, z);
  const probe = 8;
  const c = worldToScreen(x, y, z);
  if (!c) return { x: 0, y: 0, z: 0 };
  const pR = worldToScreen(x + rx * probe, y + ry * probe, z + rz * probe);
  const pU = worldToScreen(x + ux * probe, y + uy * probe, z + uz * probe);
  const pxR = pR ? Math.hypot(pR.x - c.x, pR.y - c.y) / probe : 0;
  const pxU = pU ? Math.hypot(pU.x - c.x, pU.y - c.y) / probe : 0;
  const alongR = pxR > 1e-6 ? dx / pxR : 0;
  const alongU = pxU > 1e-6 ? -dy / pxU : 0;
  return {
    x: rx * alongR + ux * alongU,
    y: ry * alongR + uy * alongU,
    z: rz * alongR + uz * alongU,
  };
}

/** Max relative shrink vs unconstrained HUD scale. */
export const RADIAL_EDGE_SHRINK_FLOOR = 0.78;
/** Unconstrained fit fraction used to size the fade band. */
export const RADIAL_EDGE_FADE_OUT = 0.38;
/** Hang this fraction of min(vw, vh) past the viewport before slide starts. */
export const RADIAL_EDGE_OVERFLOW_FRAC = 0.08;
/** Max hub slide, as a fraction of the unconstrained disc's screen radius. */
export const RADIAL_EDGE_SLIDE_FRAC = 0.45;
/** First this fraction of max slide is slide-only; then shrink mixes in. */
export const RADIAL_EDGE_SLIDE_ONLY_FRAC = 0.55;
export const RADIAL_EDGE_FADE_OUT_TAU = 0.18;
export const RADIAL_EDGE_FADE_IN_TAU = 0.12;
/** Picks turn off before the menu is fully gone. */
export const RADIAL_EDGE_PICK_ALPHA = 0.22;
/**
 * Lite bakes opaque vs blend from `alpha < 1` on first draw. HUD meshes that
 * later fade must stay strictly below 1 or they pop off instead of fading.
 */
export const RADIAL_HUD_BLEND_ALPHA = 0.999;
/** After pad rings (~220) / progress (~225), before lock slashes (~230). */
export const RADIAL_ICON_RENDER_ORDER = 226;

/**
 * Pad-local anchor for a baked icon. XZ is the AABB center so the mesh sits
 * in the disc; Y is the lowest bound so feet (or a low origin) don't hang
 * under the hit circle.
 * @param {Iterable<{ boundMin?: number[], boundMax?: number[] } | null | undefined>} meshes
 */
export function radialIconBounds(meshes) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes ?? []) {
    if (!mesh?.boundMin || !mesh?.boundMax) continue;
    for (let a = 0; a < 3; a++) {
      if (mesh.boundMin[a] < min[a]) min[a] = mesh.boundMin[a];
      if (mesh.boundMax[a] > max[a]) max[a] = mesh.boundMax[a];
    }
  }
  if (!Number.isFinite(min[0])) return { cx: 0, cy: 0, cz: 0, hx: 0, hy: 0, hz: 0 };
  return {
    cx: (min[0] + max[0]) * 0.5,
    cy: min[1],
    cz: (min[2] + max[2]) * 0.5,
    hx: (max[0] - min[0]) * 0.5,
    hy: max[1] - min[1],
    hz: (max[2] - min[2]) * 0.5,
  };
}

/**
 * Uniform scale so a mesh AABB fits in `targetExtent`. Never grows past
 * `fallback` - unit-tuned menus stay put; tall buildings shrink to the pad.
 * @param {{ hx?: number, hy?: number, hz?: number } | null | undefined} bounds
 */
export function radialIconFitScale(bounds, targetExtent, fallback = 1) {
  const span = Math.max((bounds?.hx ?? 0) * 2, bounds?.hy ?? 0, (bounds?.hz ?? 0) * 2);
  if (!(span > 1e-6) || !(targetExtent > 0)) return fallback;
  return Math.min(fallback, targetExtent / span);
}

/**
 * Thin-instance translation so local (cx,cy,cz) lands at (ax,ay,az).
 * Basis is Y-up facing: right, +Y, forward.
 */
export function radialIconAnchor(ax, ay, az, rx, ry, rz, fx, fy, fz, scale, cx, cy, cz) {
  return {
    x: ax - scale * (rx * cx + fx * cz),
    y: ay - scale * (ry * cx + cy + fy * cz),
    z: az - scale * (rz * cx + fz * cz),
  };
}

/**
 * Mesh fade alpha. Text/DOM can use `base * edgeOpacity` directly.
 * @param {number} [base]
 * @param {number} edgeOpacity
 */
export function radialHudFadeAlpha(base, edgeOpacity) {
  const a = (base ?? 1) * edgeOpacity;
  if (!(a > 0)) return 0;
  return a >= 1 ? RADIAL_HUD_BLEND_ALPHA : a;
}

/**
 * Lite text blends premultiplied (`src=one`) but only multiplies *alpha* by
 * layer.opacity, so names stay solid unless RGB is premultiplied here.
 * @param {number[] | null | undefined} rgba
 * @param {number} opacity
 * @returns {number[]}
 */
export function radialHudPremulRgba(rgba, opacity) {
  const r = rgba?.[0] ?? 1;
  const g = rgba?.[1] ?? 1;
  const b = rgba?.[2] ?? 1;
  const a = Math.max(0, Math.min(1, (rgba?.[3] ?? 1) * opacity));
  return [r * a, g * a, b * a, a];
}

/**
 * @param {number} wantMul unconstrained fit (1 = on-screen, 0 = center at the edge)
 */
export function radialEdgeOpacity(
  wantMul,
  shrinkFloor = RADIAL_EDGE_SHRINK_FLOOR,
  fadeOut = RADIAL_EDGE_FADE_OUT,
) {
  if (!(wantMul > fadeOut)) return 0;
  if (wantMul >= shrinkFloor) return 1;
  return smoothstep(fadeOut, shrinkFloor, wantMul);
}

/**
 * Ease displayed opacity toward the spatial target.
 * @param {number} current
 * @param {number} target
 * @param {number} dt seconds
 */
export function stepRadialEdgeOpacity(
  current,
  target,
  dt,
  outTau = RADIAL_EDGE_FADE_OUT_TAU,
  inTau = RADIAL_EDGE_FADE_IN_TAU,
) {
  const cur = Math.max(0, Math.min(1, current));
  const dest = Math.max(0, Math.min(1, target));
  if (!(dt > 0) || dt >= 1) return dest;
  const tau = dest < cur ? outTau : inTau;
  const next = cur + (dest - cur) * (1 - Math.exp(-dt / Math.max(1e-4, tau)));
  return Math.abs(dest - next) < 0.008 ? dest : Math.max(0, Math.min(1, next));
}

/**
 * Slide in, then mix in shrink, then freeze the slide and fade.
 *
 * @param {{
 *   eye: { x: number, y: number, z: number },
 *   x: number, y: number, z: number,
 *   hudScale: number,
 *   worldRadius: number,
 *   worldToScreen?: (x: number, y: number, z: number) => { x: number, y: number } | null,
 *   getViewport?: () => { width: number, height: number } | null,
 *   marginPx?: number,
 *   shrinkFloor?: number,
 *   fadeOut?: number,
 *   overflowFrac?: number,
 *   slideFrac?: number,
 *   slideOnlyFrac?: number,
 *   slide?: boolean,
 * }} opts
 * @returns {{ x: number, y: number, z: number, hudScale: number, opacity: number, hidden: boolean }}
 */
export function fitRadialInViewport(opts) {
  let x = opts.x;
  let y = opts.y;
  let z = opts.z;
  const unconstrained = opts.hudScale;
  let hudScale = unconstrained;
  const eye = opts.eye;
  const worldR1 = opts.worldRadius;
  const w2s = opts.worldToScreen;
  const vp = opts.getViewport?.();
  const vw = vp?.width ?? 0;
  const vh = vp?.height ?? 0;
  const shrinkFloor = opts.shrinkFloor ?? RADIAL_EDGE_SHRINK_FLOOR;
  const fadeOut = opts.fadeOut ?? RADIAL_EDGE_FADE_OUT;
  const slideFrac = opts.slideFrac ?? RADIAL_EDGE_SLIDE_FRAC;
  const slideOnlyFrac = opts.slideOnlyFrac ?? RADIAL_EDGE_SLIDE_ONLY_FRAC;
  const allowSlide = opts.slide !== false;
  if (!w2s || vw < 8 || vh < 8 || !(worldR1 > 0) || !eye) {
    return { x, y, z, hudScale, opacity: 1, hidden: false };
  }
  const overflow = opts.overflowFrac ?? RADIAL_EDGE_OVERFLOW_FRAC;
  const margin =
    opts.marginPx ?? -Math.min(vw, vh) * overflow;

  const c = w2s(x, y, z);
  if (!c) return { x, y, z, hudScale, opacity: 1, hidden: false };
  const r = apparentScreenRadius(eye, x, y, z, worldR1 * unconstrained, w2s);
  if (!(r > 1e-3)) return { x, y, z, hudScale, opacity: 1, hidden: false };

  let dx = 0;
  let dy = 0;
  if (c.x - r < margin) dx += margin + r - c.x;
  if (c.x + r > vw - margin) dx += vw - margin - r - c.x;
  if (c.y - r < margin) dy += margin + r - c.y;
  if (c.y + r > vh - margin) dy += vh - margin - r - c.y;
  const need = Math.hypot(dx, dy);

  const slideMax = r * slideFrac;
  const slideOnly = slideMax * Math.max(0, Math.min(1, slideOnlyFrac));
  const shrinkPx = (1 - shrinkFloor) * r;
  const mixSpan = slideMax - slideOnly + shrinkPx;

  let slideLen = 0;
  let scaleMul = 1;
  let opacity = 1;
  if (need > 0.5) {
    if (need <= slideOnly) {
      slideLen = need;
    } else if (need <= slideOnly + mixSpan) {
      const u = mixSpan > 1e-6 ? (need - slideOnly) / mixSpan : 1;
      slideLen = slideOnly + u * (slideMax - slideOnly);
      scaleMul = 1 - u * (1 - shrinkFloor);
    } else {
      slideLen = slideMax;
      scaleMul = shrinkFloor;
      const extra = need - slideMax - shrinkPx;
      const leftover = Math.max(0, shrinkFloor * r - slideMax);
      const fadePx = Math.max(1e-3, Math.min((shrinkFloor - fadeOut) * r, leftover));
      opacity = extra >= fadePx ? 0 : 1 - smoothstep(0, fadePx, extra);
    }
  }

  if (allowSlide && slideLen > 1e-4 && need > 1e-4) {
    const k = slideLen / need;
    const w = screenToWorldDelta(eye, x, y, z, dx * k, dy * k, w2s);
    x += w.x;
    y += w.y;
    z += w.z;
  }
  hudScale = unconstrained * scaleMul;

  return { x, y, z, hudScale, opacity, hidden: opacity <= 0 };
}

/** Slightly smaller than desktop steady-state in the headset, up close. */
export const XR_RADIAL_SCALE_MUL = 0.86;
/** Stop growing world scale beyond this eye distance (screen size falls off after). */
export const XR_RADIAL_DIST_CAP_FRAC = 0.88;
/** Max on-screen disc radius as a fraction of the shorter viewport axis, up close. */
export const XR_RADIAL_MAX_SCREEN_FRAC = 0.34;
/** View depth where the far-menu growth starts and finishes. */
export const XR_RADIAL_FAR_START = 36;
export const XR_RADIAL_FAR_END = 96;
/** On-screen cap once the menu is far. A bit larger than the close cap. */
export const XR_RADIAL_FAR_SCREEN_FRAC = 0.42;

/**
 * Close menus keep the tight cap. Farther ones grow toward desktop scale
 * and a slightly larger on-screen size.
 * @param {number} depth
 */
export function xrRadialFar(depth) {
  const t = smoothstep(XR_RADIAL_FAR_START, XR_RADIAL_FAR_END, depth);
  return {
    scaleMul: XR_RADIAL_SCALE_MUL + (1 - XR_RADIAL_SCALE_MUL) * t,
    distCapFrac: XR_RADIAL_DIST_CAP_FRAC + (1 - XR_RADIAL_DIST_CAP_FRAC) * t,
    screenFrac: XR_RADIAL_MAX_SCREEN_FRAC
      + (XR_RADIAL_FAR_SCREEN_FRAC - XR_RADIAL_MAX_SCREEN_FRAC) * t,
  };
}
/** View depth at or behind the eye: menu is hidden (world units). */
export const XR_RADIAL_HIDE_DEPTH = 2.5;
/** Fade out while closer than this along the view axis (world units). */
export const XR_RADIAL_APPROACH_FADE = 18;
/** Smallest XR world scale; fade instead of shrinking further. */
export const XR_RADIAL_MIN_HUD_SCALE = 0.14;

/**
 * Distance from the eye to a world point along the camera forward axis (+Z in
 * view space). Negative when the point is behind the headset.
 * @param {{ x: number, y: number, z: number }} eye
 * @param {object | null | undefined} camera
 * @param {number} x
 * @param {number} y
 * @param {number} z
 */
export function radialMenuViewDepth(eye, camera, x, y, z) {
  const wm = camera?.worldMatrix;
  if (wm && wm.length >= 11) {
    let fx = wm[8];
    let fy = wm[9];
    let fz = wm[10];
    const fl = Math.hypot(fx, fy, fz);
    if (fl > 1e-6) {
      fx /= fl;
      fy /= fl;
      fz /= fl;
      return (x - eye.x) * fx + (y - eye.y) * fy + (z - eye.z) * fz;
    }
  }
  return Math.hypot(x - eye.x, y - eye.y, z - eye.z);
}

/**
 * World-pinned radial in XR: cap distance-driven scale, clamp apparent size,
 * shrink at viewport edges without sliding off the building.
 *
 * @param {{
 *   posed: { x: number, y: number, z: number, hudScale: number },
 *   eye: { x: number, y: number, z: number },
 *   camera?: object | null,
 *   scaleForDist: (dist: number) => number,
 *   placeDist: number,
 *   worldRadius: number,
 *   worldToScreen?: (x: number, y: number, z: number) => { x: number, y: number } | null,
 *   getViewport?: () => { width: number, height: number } | null,
 * }} opts
 */
export function fitRadialMenuXr(opts) {
  const { posed, eye, scaleForDist, placeDist, worldRadius } = opts;
  const depth = radialMenuViewDepth(eye, opts.camera, posed.x, posed.y, posed.z);
  if (!(depth > XR_RADIAL_HIDE_DEPTH)) {
    return {
      x: posed.x,
      y: posed.y,
      z: posed.z,
      hudScale: XR_RADIAL_MIN_HUD_SCALE,
      opacity: 0,
      hidden: true,
    };
  }

  const far = xrRadialFar(depth);
  const cap = (Number.isFinite(placeDist) ? placeDist : 70) * far.distCapFrac;
  const dist = Math.min(Math.max(depth, XR_RADIAL_HIDE_DEPTH), cap);
  let hudScale = scaleForDist(dist) * far.scaleMul;
  let shrinkFade = 1;
  const w2s = opts.worldToScreen;
  const vp = opts.getViewport?.();
  const vw = vp?.width ?? 0;
  const vh = vp?.height ?? 0;
  if (w2s && vw >= 8 && vh >= 8 && worldRadius > 0) {
    const maxR = Math.min(vw, vh) * far.screenFrac;
    const r = apparentScreenRadius(
      eye,
      posed.x,
      posed.y,
      posed.z,
      worldRadius * hudScale,
      w2s,
    );
    if (r > maxR && r > 1e-3) {
      const scaled = hudScale * (maxR / r);
      if (scaled < XR_RADIAL_MIN_HUD_SCALE) {
        shrinkFade = Math.max(0, scaled / XR_RADIAL_MIN_HUD_SCALE);
        hudScale = XR_RADIAL_MIN_HUD_SCALE;
      } else {
        hudScale = scaled;
      }
    }
  }
  hudScale = Math.max(XR_RADIAL_MIN_HUD_SCALE, hudScale);

  const approachFade = depth < XR_RADIAL_APPROACH_FADE
    ? smoothstep(XR_RADIAL_HIDE_DEPTH, XR_RADIAL_APPROACH_FADE, depth)
    : 1;
  const fade = approachFade * shrinkFade;

  const fitted = fitRadialInViewport({
    eye,
    x: posed.x,
    y: posed.y,
    z: posed.z,
    hudScale,
    worldRadius,
    worldToScreen: w2s,
    getViewport: opts.getViewport,
    slide: false,
  });
  fitted.opacity = (fitted.opacity ?? 1) * fade;
  fitted.hidden = fitted.hidden || fitted.opacity <= 0;
  return fitted;
}

/**
 * View-depth of the shared menu sort point. Screen HUD chips sit at 0.8, so
 * they still draw after the menu. Health chips, work-radius rings, and fog
 * are all farther than this.
 */
export const MENU_OVERLAY_DEPTH = 1.25;

/** Air between a building's screen point and the bottom of the command panel. */
export const COMMAND_PANEL_GAP = 28;
/**
 * Side inset. Control-group pads start 26px in and are 54px wide, so this
 * keeps the panel outside that column.
 */
export const COMMAND_PANEL_MARGIN_X = 112;
/**
 * Top inset, larger than the sides. Unit portraits are centered at 108px
 * and their names end near 155, so the panel stays under that strip.
 */
export const COMMAND_PANEL_MARGIN_TOP = 208;
/** Bottom inset. The resource bank is about 88px tall off the bottom edge. */
export const COMMAND_PANEL_MARGIN_BOTTOM = 120;

/**
 * Sit a command panel just above a screen point (the building), then slide it
 * back inside the viewport. It follows the building and only lets go at the
 * edges, so it is not locked to the middle of the view.
 * `margin` is a uniform inset, or `{ left, right, top, bottom }` when the
 * panel's own chrome (corner badge, close row) needs extra room.
 * @returns {{ left: number, top: number }}
 */
export function layoutBlockNearPoint(
  ax,
  ay,
  blockW,
  blockH,
  vw,
  vh,
  gap = COMMAND_PANEL_GAP,
  margin,
) {
  const inset = commandPanelInset(margin);
  let left = ax - blockW * 0.5;
  let top = ay - blockH - gap;
  const maxLeft = Math.max(inset.left, vw - inset.right - blockW);
  const maxTop = Math.max(inset.top, vh - inset.bottom - blockH);
  if (left < inset.left) left = inset.left;
  if (left > maxLeft) left = maxLeft;
  if (top < inset.top) top = inset.top;
  if (top > maxTop) top = maxTop;
  return { left, top };
}

/**
 * @param {number | { left?: number, right?: number, top?: number, bottom?: number } | null | undefined} margin
 */
function commandPanelInset(margin) {
  if (typeof margin === 'number' && Number.isFinite(margin)) {
    return { left: margin, right: margin, top: margin, bottom: margin };
  }
  const m = margin && typeof margin === 'object' ? margin : null;
  return {
    left: Number.isFinite(m?.left) ? m.left : COMMAND_PANEL_MARGIN_X,
    right: Number.isFinite(m?.right) ? m.right : COMMAND_PANEL_MARGIN_X,
    top: Number.isFinite(m?.top) ? m.top : COMMAND_PANEL_MARGIN_TOP,
    bottom: Number.isFinite(m?.bottom) ? m.bottom : COMMAND_PANEL_MARGIN_BOTTOM,
  };
}

/**
 * One world point for every radial-menu mesh. Transparent sort uses the mesh
 * origin, so a shared point gives the whole menu one distance and render
 * order stacks its pieces. The material adds the visual position back.
 * @param {object | null | undefined} camera
 * @returns {{ x: number, y: number, z: number, ok: boolean }}
 */
export function menuOverlayAnchor(camera) {
  const none = { x: 0, y: 0, z: 0, ok: false };
  const wm = camera?.worldMatrix;
  if (!wm || wm.length < 15) return none;
  const ex = wm[12];
  const ey = wm[13];
  const ez = wm[14];
  const lx = wm[8];
  const ly = wm[9];
  const lz = wm[10];
  if (![ex, ey, ez, lx, ly, lz].every((n) => Number.isFinite(n))) return none;
  const llen = Math.hypot(lx, ly, lz);
  if (!(llen > 1e-6)) return none;
  const s = MENU_OVERLAY_DEPTH / llen;
  return { x: ex + lx * s, y: ey + ly * s, z: ez + lz * s, ok: true };
}
