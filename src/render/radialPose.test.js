import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  frameRadialCenterOnAnchor,
  poseRadialFramingBuilding,
  radialNearRingLift,
  fitRadialInViewport,
  fitRadialMenuXr,
  radialMenuViewDepth,
  xrRadialFar,
  XR_RADIAL_FAR_SCREEN_FRAC,
  XR_RADIAL_HIDE_DEPTH,
  XR_RADIAL_MAX_SCREEN_FRAC,
  XR_RADIAL_SCALE_MUL,
  apparentScreenRadius,
  stepRadialEdgeOpacity,
  radialHudFadeAlpha,
  radialHudPremulRgba,
  RADIAL_HUD_BLEND_ALPHA,
  RADIAL_ICON_RENDER_ORDER,
  radialIconBounds,
  radialIconAnchor,
  radialIconFitScale,
  menuOverlayAnchor,
  MENU_OVERLAY_DEPTH,
  layoutBlockNearPoint,
  COMMAND_PANEL_GAP,
  COMMAND_PANEL_MARGIN_BOTTOM,
  COMMAND_PANEL_MARGIN_TOP,
  COMMAND_PANEL_MARGIN_X,
} from './radialPose.js';

function colinear(a, b, c, eps = 1e-5) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const acz = c.z - a.z;
  const cx = aby * acz - abz * acy;
  const cy = abz * acx - abx * acz;
  const cz = abx * acy - aby * acx;
  return Math.hypot(cx, cy, cz) < eps;
}

describe('radialPose framing', () => {
  it('places the hub on the camera→building ray above the building', () => {
    const eye = { x: -80, y: 50, z: -80 };
    const c = frameRadialCenterOnAnchor(eye, 0, 2.4, 0, 10);
    assert.ok(c.y > 2.4);
    assert.ok(colinear(eye, c, { x: 0, y: 2.4, z: 0 }));
    assert.ok(c.x < 0 && c.x > -80);
    assert.ok(c.z < 0 && c.z > -80);
  });

  it('falls back to the building XZ when the camera is level with it', () => {
    const eye = { x: -40, y: 2.4, z: 0 };
    const c = frameRadialCenterOnAnchor(eye, 0, 2.4, 0, 8);
    assert.equal(c.x, 0);
    assert.equal(c.z, 0);
    assert.equal(c.y, 10.4);
  });

  it('keeps HUD scale tied to the posed center, not the building', () => {
    const eye = { x: -80, y: 50, z: -80 };
    const scaleForDist = (d) => Math.max(0.35, d / 110);
    const posed = poseRadialFramingBuilding(
      eye,
      0,
      2.4,
      0,
      scaleForDist,
      16.1,
      0.56,
      1.2,
    );
    const distC = Math.hypot(eye.x - posed.x, eye.y - posed.y, eye.z - posed.z);
    assert.ok(Math.abs(posed.hudScale - scaleForDist(distC)) < 1e-6);
    assert.ok(
      posed.hudScale <
        scaleForDist(Math.hypot(eye.x, eye.y - 2.4, eye.z)),
    );
    assert.ok(radialNearRingLift(0.56, 16.1, 1, 1.2) > 8);
  });
});

describe('layoutBlockNearPoint', () => {
  it('sits the panel above the building instead of on the view center', () => {
    const vw = 800;
    const vh = 1000;
    const blockW = 220;
    const blockH = 160;
    const at = layoutBlockNearPoint(vw * 0.5, vh * 0.5, blockW, blockH, vw, vh);
    const oldTop = vh * 0.56 - blockH * 0.5;
    assert.ok(Math.abs(at.left + blockW * 0.5 - vw * 0.5) < 1e-6);
    assert.ok(at.top + blockH + COMMAND_PANEL_GAP - vh * 0.5 < 1e-6);
    assert.ok(Math.abs(at.top - oldTop) > 20);
  });

  it('follows a building toward the side, and stops at the margin', () => {
    const vw = 800;
    const vh = 1000;
    const blockW = 220;
    const blockH = 160;
    const near = layoutBlockNearPoint(280, 560, blockW, blockH, vw, vh);
    assert.ok(near.left < vw * 0.5 - blockW * 0.5);
    assert.equal(near.left, 280 - blockW * 0.5);
    const hung = layoutBlockNearPoint(-400, 1600, blockW, blockH, vw, vh);
    assert.equal(hung.left, COMMAND_PANEL_MARGIN_X);
    assert.equal(hung.top, vh - COMMAND_PANEL_MARGIN_BOTTOM - blockH);
    const high = layoutBlockNearPoint(vw * 0.5, 40, blockW, blockH, vw, vh);
    assert.equal(high.top, COMMAND_PANEL_MARGIN_TOP);
    assert.ok(COMMAND_PANEL_MARGIN_TOP > COMMAND_PANEL_MARGIN_X);
    assert.ok(COMMAND_PANEL_MARGIN_TOP > COMMAND_PANEL_MARGIN_BOTTOM);
  });
});

describe('fitRadialInViewport', () => {
  const vw = 400;
  const vh = 400;
  const worldToScreen = (x, y) => ({ x: vw * 0.5 + x, y: vh * 0.5 - y });
  const getViewport = () => ({ width: vw, height: vh });
  const eyeAt = (x) => ({ x, y: 0, z: -100 });

  it('leaves a centered disc alone', () => {
    const out = fitRadialInViewport({
      eye: eyeAt(0),
      x: 0,
      y: 0,
      z: 0,
      hudScale: 1,
      worldRadius: 80,
      worldToScreen,
      getViewport,
      marginPx: 10,
    });
    assert.equal(out.hudScale, 1);
    assert.equal(out.opacity, 1);
    assert.equal(out.hidden, false);
    assert.equal(out.x, 0);
    assert.equal(out.y, 0);
  });

  it('slides inward before shrinking', () => {
    const out = fitRadialInViewport({
      eye: eyeAt(-122),
      x: -122,
      y: 0,
      z: 0,
      hudScale: 1,
      worldRadius: 80,
      worldToScreen,
      getViewport,
      marginPx: 10,
    });
    // Screen x = 78. Need = 12. Slide-only budget ≈ 20.
    assert.equal(out.hudScale, 1);
    assert.equal(out.opacity, 1);
    assert.ok(Math.abs(out.x - (-110)) < 0.6);
  });

  it('mixes in shrink after the slide-only band', () => {
    const out = fitRadialInViewport({
      eye: eyeAt(-144),
      x: -144,
      y: 0,
      z: 0,
      hudScale: 1,
      worldRadius: 80,
      worldToScreen,
      getViewport,
      marginPx: 10,
    });
    // Screen x = 56. Need = 34. Past slide-only, into the mix.
    assert.ok(out.hudScale < 0.98);
    assert.ok(out.hudScale > 0.78);
    assert.ok(out.x > -144);
    assert.equal(out.opacity, 1);
    assert.equal(out.hidden, false);
  });

  it('stops sliding and fades after max slide and shrink', () => {
    const out = fitRadialInViewport({
      eye: eyeAt(-190),
      x: -190,
      y: 0,
      z: 0,
      hudScale: 1,
      worldRadius: 80,
      worldToScreen,
      getViewport,
      marginPx: 10,
    });
    assert.equal(out.hudScale, 0.78);
    assert.ok(out.x > -190);
    assert.ok(out.x < -190 + 40);
    assert.equal(out.opacity, 0);
    assert.equal(out.hidden, true);
  });

  it('can shrink at the edge without sliding the center', () => {
    const out = fitRadialInViewport({
      eye: eyeAt(-144),
      x: -144,
      y: 0,
      z: 0,
      hudScale: 1,
      worldRadius: 80,
      worldToScreen,
      getViewport,
      marginPx: 10,
      slide: false,
    });
    assert.equal(out.x, -144);
    assert.ok(out.hudScale < 1);
  });

  it('lets the disc hang past the viewport before sliding', () => {
    const tight = fitRadialInViewport({
      eye: eyeAt(-118),
      x: -118,
      y: 0,
      z: 0,
      hudScale: 1,
      worldRadius: 80,
      worldToScreen,
      getViewport,
      marginPx: 10,
    });
    const hang = fitRadialInViewport({
      eye: eyeAt(-118),
      x: -118,
      y: 0,
      z: 0,
      hudScale: 1,
      worldRadius: 80,
      worldToScreen,
      getViewport,
    });
    assert.equal(hang.hudScale, 1);
    assert.equal(hang.x, -118);
    assert.equal(tight.hudScale, 1);
    assert.ok(tight.x > -118);
  });

  it('keeps HUD mesh alpha below 1 so Lite enables blending', () => {
    assert.equal(radialHudFadeAlpha(1, 1), RADIAL_HUD_BLEND_ALPHA);
    assert.equal(radialHudFadeAlpha(1, 0.5), 0.5);
    assert.equal(radialHudFadeAlpha(0.62, 1), 0.62);
    assert.equal(radialHudFadeAlpha(1, 0), 0);
    assert.deepEqual(radialHudPremulRgba([0.8, 1, 1, 1], 0.5), [0.4, 0.5, 0.5, 0.5]);
    assert.deepEqual(radialHudPremulRgba([1, 1, 1, 0.5], 0.5), [0.25, 0.25, 0.25, 0.25]);
  });

  it('eases displayed opacity toward the target', () => {
    const mid = stepRadialEdgeOpacity(1, 0, 0.05);
    assert.ok(mid < 1);
    assert.ok(mid > 0.6);
    assert.equal(stepRadialEdgeOpacity(0.4, 0.4, 0.016), 0.4);
    assert.equal(stepRadialEdgeOpacity(1, 0, 1), 0);
  });

  it('reports a positive apparent radius along camera right', () => {
    const r = apparentScreenRadius(eyeAt(0), 0, 0, 0, 40, worldToScreen);
    assert.ok(Math.abs(r - 40) < 1e-6);
  });
});

describe('radial icon pose', () => {
  it('paints icons after pad hit circles', () => {
    assert.ok(RADIAL_ICON_RENDER_ORDER > 220);
    assert.ok(RADIAL_ICON_RENDER_ORDER < 230);
  });

  it('plants a mesh whose geometry hangs below the authored origin', () => {
    const b = radialIconBounds([
      { boundMin: [-2, -4, -1], boundMax: [2, 0, 1] },
    ]);
    assert.equal(b.cx, 0);
    assert.equal(b.cy, -4);
    assert.equal(b.cz, 0);
    assert.equal(b.hx, 2);
    assert.equal(b.hy, 4);
    assert.equal(b.hz, 1);
    const at = radialIconAnchor(10, 5, 0, 1, 0, 0, 0, 0, 1, 2, b.cx, b.cy, b.cz);
    assert.equal(at.x, 10);
    assert.equal(at.y, 13);
    assert.equal(at.z, 0);
  });

  it('falls back to the authored origin when bounds are missing', () => {
    assert.deepEqual(radialIconBounds([]), { cx: 0, cy: 0, cz: 0, hx: 0, hy: 0, hz: 0 });
    const at = radialIconAnchor(3, 4, 5, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0);
    assert.deepEqual(at, { x: 3, y: 4, z: 5 });
  });

  it('shrinks tall buildings to the pad without scaling units up', () => {
    const derrick = { hx: 4.33, hy: 17.72, hz: 4.28 };
    const warrior = { hx: 1.35, hy: 2.14, hz: 1.35 };
    assert.equal(radialIconFitScale(warrior, 6.7, 1.8), 1.8);
    assert.ok(Math.abs(radialIconFitScale(derrick, 6.7, 1.8) - 6.7 / 17.72) < 1e-6);
    assert.equal(radialIconFitScale({ hx: 0, hy: 0, hz: 0 }, 6.7, 1.8), 1.8);
  });

});

describe('fitRadialMenuXr', () => {
  const worldToScreen = (x, y) => ({ x: 200 + x * 0.5, y: 200 - y * 0.5 });
  const getViewport = () => ({ width: 400, height: 400 });
  const scaleForDist = (d) => Math.max(0.35, d / 110);
  const eye = { x: -400, y: 80, z: -400 };
  const posed = { x: -40, y: 12, z: -40, hudScale: 1.2 };
  const wm = new Float32Array(16);
  wm[0] = 1;
  wm[5] = 1;
  wm[10] = 1;
  wm[15] = 1;
  wm[12] = eye.x;
  wm[13] = eye.y;
  wm[14] = eye.z;
  wm[8] = posed.x - eye.x;
  wm[9] = posed.y - eye.y;
  wm[10] = posed.z - eye.z;
  const fl = Math.hypot(wm[8], wm[9], wm[10]);
  wm[8] /= fl;
  wm[9] /= fl;
  wm[10] /= fl;
  const camera = { worldMatrix: wm };

  it('caps scale below the uncapped distance pose', () => {
    const dist = Math.hypot(eye.x - posed.x, eye.y - posed.y, eye.z - posed.z);
    const loose = scaleForDist(dist);
    const out = fitRadialMenuXr({
      posed,
      eye,
      camera,
      scaleForDist,
      placeDist: 70,
      worldRadius: 80,
      worldToScreen,
      getViewport,
    });
    assert.ok(out.hudScale < loose * XR_RADIAL_SCALE_MUL + 1e-6);
    assert.equal(out.x, posed.x);
  });

  it('grows a far menu and leaves a close one on the tight cap', () => {
    const close = xrRadialFar(12);
    assert.equal(close.scaleMul, XR_RADIAL_SCALE_MUL);
    assert.equal(close.screenFrac, XR_RADIAL_MAX_SCREEN_FRAC);
    const far = xrRadialFar(120);
    assert.equal(far.scaleMul, 1);
    assert.equal(far.screenFrac, XR_RADIAL_FAR_SCREEN_FRAC);
    assert.ok(far.distCapFrac > close.distCapFrac);
  });

  it('hides when the menu is at or behind the eye along view', () => {
    const behind = { x: eye.x + wm[8] * 1, y: eye.y + wm[9] * 1, z: eye.z + wm[10] * 1, hudScale: 1 };
    assert.ok(radialMenuViewDepth(eye, camera, behind.x, behind.y, behind.z) <= XR_RADIAL_HIDE_DEPTH);
    const out = fitRadialMenuXr({
      posed: behind,
      eye,
      camera,
      scaleForDist,
      placeDist: 70,
      worldRadius: 80,
      worldToScreen,
      getViewport,
    });
    assert.equal(out.hidden, true);
    assert.equal(out.opacity, 0);
  });
});

describe('menu overlay anchor', () => {
  it('sits just in front of the eye, behind the screen HUD', () => {
    const wm = new Float32Array(16);
    wm[0] = 1;
    wm[5] = 1;
    wm[10] = 1;
    wm[15] = 1;
    wm[12] = 10;
    wm[13] = 20;
    wm[14] = 30;
    const a = menuOverlayAnchor({ worldMatrix: wm });
    assert.equal(a.ok, true);
    assert.equal(a.x, 10);
    assert.equal(a.y, 20);
    assert.equal(a.z, 30 + MENU_OVERLAY_DEPTH);
    assert.ok(MENU_OVERLAY_DEPTH > 0.8);
    assert.ok(MENU_OVERLAY_DEPTH < 8);
    assert.equal(menuOverlayAnchor(null).ok, false);
  });
});
