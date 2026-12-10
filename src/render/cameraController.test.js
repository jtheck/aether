import { describe, it } from 'node:test';
import {
  SKIRMISH_MAP_W,
  STRESS_CAMERA_CHUNKS,
  STRESS_CAMERA_HALF_F,
  STRESS_MAP_W,
  tilesForOddChunks,
  worldHalfFFromMap,
} from '../sim/field.js';
import assert from 'node:assert/strict';
import {
  CAMERA_BASE_FOV,
  CAMERA_CLOSE_FOV,
  CAMERA_CLOSE_FOV_HOLD,
  CAMERA_CLOSE_FOV_SPAN,
  CAMERA_FOV_LEAD,
  FOLLOW_ZIP_RATE,
  FOLLOW_NEAR_RATE,
  FOLLOW_ZIP_DIST,
  CAMERA_DETENT_LIFT,
  FOLLOW_DETENT_IDLE_MS,
  RMB_PAN_DRAG_THRESHOLD_PX,
  RMB_PAN_MIN_HOLD_MS,
  ZOOM_TEND_HOME,
  ZOOM_TEND_NEAR,
  cameraPlayRadius,
  cameraDetentRadius,
  followChaseRate,
  chaseToward,
  STORY_EASE_MS,
  createCameraController,
  fovForNormalizedZoom,
  resolveCameraHalfF,
  zoomFocusShift,
  UNIT_ZOOM_SCALE_CAP,
  UNIT_ZOOM_SCALE_HOLD,
  UNIT_ZOOM_SCALE_MAX,
  VEHICLE_ZOOM_SCALE_MAX,
  unitZoomScale,
  unitZoomScaleMaxForDef,
  zoomTendCatch,
} from './cameraController.js';

function fakeCamera() {
  const target = {
    x: 0,
    y: 0,
    z: 0,
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
    },
  };
  return { target, alpha: 0, beta: 1, radius: 80 };
}

describe('unitZoomScale', () => {
  it('stays at base through the closest pocket, then caps past mid-pull', () => {
    assert.equal(unitZoomScale(0), 1);
    assert.equal(unitZoomScale(UNIT_ZOOM_SCALE_HOLD), 1);
    assert.equal(unitZoomScale(UNIT_ZOOM_SCALE_HOLD * 0.5), 1);
    assert.equal(unitZoomScale(UNIT_ZOOM_SCALE_CAP), UNIT_ZOOM_SCALE_MAX);
    assert.equal(unitZoomScale(1), UNIT_ZOOM_SCALE_MAX);
    assert.ok(unitZoomScale(-1) === 1);
    assert.ok(unitZoomScale(2) === UNIT_ZOOM_SCALE_MAX);
  });

  it('ramps a bit slower than ease-out quad, still front-loaded', () => {
    const midN = UNIT_ZOOM_SCALE_HOLD + (UNIT_ZOOM_SCALE_CAP - UNIT_ZOOM_SCALE_HOLD) * 0.5;
    const mid = unitZoomScale(midN);
    const half = 1 + 0.5 * (UNIT_ZOOM_SCALE_MAX - 1);
    const midAmt = 1 + (1 - 0.5 ** 1.5) * (UNIT_ZOOM_SCALE_MAX - 1);
    const threeQ = 1 + 0.75 * (UNIT_ZOOM_SCALE_MAX - 1);
    assert.ok(Math.abs(mid - midAmt) < 1e-9);
    assert.ok(mid > half);
    assert.ok(mid < threeQ);
    assert.ok(unitZoomScale(0.8) === UNIT_ZOOM_SCALE_MAX);
  });

  it('grows vehicles less than infantry', () => {
    assert.ok(VEHICLE_ZOOM_SCALE_MAX < UNIT_ZOOM_SCALE_MAX);
    assert.equal(unitZoomScale(1, VEHICLE_ZOOM_SCALE_MAX), VEHICLE_ZOOM_SCALE_MAX);
    assert.equal(unitZoomScaleMaxForDef({ mechanical: true }), VEHICLE_ZOOM_SCALE_MAX);
    assert.equal(unitZoomScaleMaxForDef({ category: 'air' }), VEHICLE_ZOOM_SCALE_MAX);
    assert.equal(unitZoomScaleMaxForDef({ category: 'military' }), UNIT_ZOOM_SCALE_MAX);
  });
});

describe('chaseToward', () => {
  it('moves toward the target without overshooting in one frame', () => {
    const a = chaseToward(0, 0, 100, 0, 1 / 60, FOLLOW_ZIP_RATE);
    assert.ok(a.x > 0 && a.x < 100);
    assert.equal(a.z, 0);
  });

  it('settles on the target after a short hold', () => {
    let x = 0;
    let z = 0;
    for (let i = 0; i < 30; i++) {
      ({ x, z } = chaseToward(x, z, 80, -40, 1 / 60, FOLLOW_ZIP_RATE));
    }
    assert.ok(Math.abs(x - 80) < 0.5);
    assert.ok(Math.abs(z + 40) < 0.5);
  });

  it('stays put when already on the target', () => {
    const a = chaseToward(5, 7, 5, 7, 0.016, FOLLOW_ZIP_RATE);
    assert.equal(a.x, 5);
    assert.equal(a.z, 7);
  });
});

describe('easePose', () => {
  it('eases toward a beat without snapping, then lets the player keep the offset', () => {
    const cam = fakeCamera();
    cam.target.set(0, 0, 0);
    cam.radius = 80;
    cam.alpha = 0;
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.easePose({ x: 40, z: -20, radius: 200, alpha: 1 }, { unclamped: true, ms: STORY_EASE_MS });
    ctrl.tick(16);
    assert.ok(cam.target.x > 0 && cam.target.x < 40);
    assert.ok(cam.radius > 80 && cam.radius < 200);
    for (let i = 0; i < 80; i++) ctrl.tick(16);
    assert.ok(Math.abs(cam.target.x - 40) < 1);
    assert.ok(Math.abs(cam.radius - 200) < 2);
    ctrl.nudgePan(8, 0);
    ctrl.tick(16);
    assert.ok(cam.target.x > 40);
  });
});

describe('setPose', () => {
  it('writes target, radius, and alpha without follow', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.setPose({ x: 12, z: -8, radius: 45, alpha: 0.5 }, { unclamped: true });
    assert.equal(cam.target.x, 12);
    assert.equal(cam.target.z, -8);
    assert.equal(cam.radius, 45);
    assert.equal(cam.alpha, 0.5);
    assert.equal(ctrl.isFollowing(), false);
    assert.deepEqual(ctrl.getPose(), { x: 12, z: -8, radius: 45, alpha: 0.5 });
  });
});

describe('resolveCameraHalfF', () => {
  it('follows the table when no bound is authored', () => {
    assert.equal(resolveCameraHalfF(416, 0), 416);
    assert.equal(resolveCameraHalfF(416), 416);
  });

  it('keeps an authored box inside the table', () => {
    assert.equal(resolveCameraHalfF(416, 288), 288);
    assert.equal(resolveCameraHalfF(200, 800), 200);
  });

  it('gives stress a play box that covers the pie ring', () => {
    const loading = worldHalfFFromMap(SKIRMISH_MAP_W);
    const table = worldHalfFFromMap(STRESS_MAP_W);
    assert.equal(STRESS_CAMERA_HALF_F, worldHalfFFromMap(tilesForOddChunks(STRESS_CAMERA_CHUNKS)));
    assert.ok(STRESS_CAMERA_HALF_F > loading);
    assert.ok(STRESS_CAMERA_HALF_F < table);
  });
});

describe('setWorldHalfF', () => {
  it('relaxes pan and zoom when the board grows', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.lookAtXZ(180, 0);
    assert.equal(cam.target.x, 180);
    const oldZoomOut = cam.upperRadiusLimit;
    ctrl.setWorldHalfF(800);
    ctrl.lookAtXZ(600, 0);
    assert.equal(cam.target.x, 600);
    assert.ok(cam.upperRadiusLimit > oldZoomOut);
    ctrl.reset();
    assert.ok(Math.abs(cam.radius - 800 * 1.8) < 1e-6);
  });

  it('snaps the target onto the new table when the board shrinks', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 800 });
    ctrl.lookAtXZ(600, 0);
    assert.equal(cam.target.x, 600);
    ctrl.setWorldHalfF(200);
    assert.ok(cam.target.x <= 200 - 8);
    assert.ok(cam.target.x >= -200 + 8);
    assert.ok(cam.upperRadiusLimit <= 200 * 2.15 + 1e-6);
  });
});

function keyEvent(key) {
  return {
    key,
    code: `Key${key.toUpperCase()}`,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault() {},
  };
}

describe('camera keys', () => {
  it('S/F strafe the look target and W/R rotate yaw', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const startAlpha = cam.alpha;
    const startX = cam.target.x;
    const startZ = cam.target.z;

    ctrl.handleKeyDown(keyEvent('w'));
    ctrl.tick(16);
    ctrl.handleKeyUp(keyEvent('w'));
    assert.notEqual(cam.alpha, startAlpha);
    assert.equal(cam.target.x, startX);
    assert.equal(cam.target.z, startZ);

    const afterRot = cam.alpha;
    ctrl.handleKeyDown(keyEvent('s'));
    ctrl.tick(16);
    ctrl.handleKeyUp(keyEvent('s'));
    assert.equal(cam.alpha, afterRot);
    assert.ok(cam.target.x !== startX || cam.target.z !== startZ);
  });

  it('pans from a cold idle without a prior rotate or zoom', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const startX = cam.target.x;
    const startZ = cam.target.z;
    ctrl.handleKeyDown(keyEvent('e'));
    ctrl.tick(16);
    ctrl.handleKeyUp(keyEvent('e'));
    assert.ok(cam.target.x !== startX || cam.target.z !== startZ);
  });

  it('nudgeLookPan strafes like WASD', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const startX = cam.target.x;
    const startZ = cam.target.z;
    ctrl.nudgeLookPan(1, 0);
    ctrl.tick(16);
    assert.ok(cam.target.x !== startX || cam.target.z !== startZ);
  });

  it('wakes pan after the camera has coasted idle', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.handleKeyDown(keyEvent('e'));
    ctrl.tick(16);
    ctrl.handleKeyUp(keyEvent('e'));
    for (let i = 0; i < 180; i++) ctrl.tick(16);
    const restX = cam.target.x;
    const restZ = cam.target.z;
    ctrl.handleKeyDown(keyEvent('s'));
    ctrl.tick(16);
    ctrl.handleKeyUp(keyEvent('s'));
    assert.ok(cam.target.x !== restX || cam.target.z !== restZ);
  });
});

describe('lookAtXZ', () => {
  it('snaps the target without entering follow', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.lookAtXZ(40, -20);
    assert.equal(cam.target.x, 40);
    assert.equal(cam.target.z, -20);
    assert.equal(ctrl.isFollowing(), false);
  });

  it('updates an active follow target so Space stay-lock does not snap back', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.followXZ(10, 10);
    ctrl.lookAtXZ(30, 12);
    assert.equal(cam.target.x, 30);
    assert.equal(cam.target.z, 12);
    assert.equal(ctrl.isFollowing(), true);
  });

  it('drops follow when the player pans', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.followXZ(10, 12);
    for (let i = 0; i < 40; i++) ctrl.tick(16);
    assert.equal(ctrl.isFollowing(), true);
    const lockedX = cam.target.x;
    const lockedZ = cam.target.z;
    ctrl.nudgeLookPan(1, 0);
    ctrl.tick(16);
    assert.equal(ctrl.isFollowing(), false);
    assert.equal(ctrl.consumePanBrokeFollow(), true);
    assert.ok(cam.target.x !== lockedX || cam.target.z !== lockedZ);
    ctrl.followXZ(80, -40);
    ctrl.tick(16);
    assert.equal(ctrl.isFollowing(), true);
  });

  it('lets zoom reach the floor while follow is locked', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.followXZ(10, 12);
    cam.radius = cameraPlayRadius(cam.lowerRadiusLimit, cam.upperRadiusLimit);
    ctrl.zoomBy(-(cam.radius - cam.lowerRadiusLimit));
    assert.equal(cam.radius, cam.lowerRadiusLimit);
    assert.equal(ctrl.isFollowing(), true);
    for (let i = 0; i < 8; i++) ctrl.tick(16);
    assert.equal(cam.radius, cam.lowerRadiusLimit);
    assert.ok(cam.target.x > 5 && cam.target.x < 10);
    assert.ok(cam.target.z > 6 && cam.target.z < 12);
  });

  it('takes a short collision kick more softly than the far zip', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.followXZ(0, 0);
    for (let i = 0; i < 20; i++) ctrl.tick(16);
    ctrl.followXZ(1.6, 0);
    ctrl.tick(16);
    const zip = chaseToward(0, 0, 1.6, 0, 0.016, FOLLOW_ZIP_RATE);
    const near = chaseToward(0, 0, 1.6, 0, 0.016, FOLLOW_NEAR_RATE);
    assert.ok(cam.target.x > 0);
    assert.ok(cam.target.x < zip.x);
    assert.ok(Math.abs(cam.target.x - near.x) < 0.02);
  });

  it('still closes a far follow', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.followXZ(80, -40);
    for (let i = 0; i < 50; i++) ctrl.tick(16);
    assert.ok(Math.hypot(80 - cam.target.x, -40 - cam.target.z) < 1.5);
    assert.equal(followChaseRate(FOLLOW_ZIP_DIST + 4), FOLLOW_ZIP_RATE);
    assert.ok(followChaseRate(0) < FOLLOW_ZIP_RATE);
  });
});

describe('follow distance detent', () => {
  it('sits a little past closest zoom, inside the look-down trough', () => {
    const lo = 50;
    const hi = 430;
    const detent = cameraDetentRadius(lo, hi);
    assert.equal(detent, lo + CAMERA_DETENT_LIFT);
    assert.ok(detent < cameraPlayRadius(lo, hi));
    assert.equal(cameraDetentRadius(50, 60), 60);
  });

  it('eases a close follow out to the detent and holds there', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const detent = cameraDetentRadius(cam.lowerRadiusLimit, cam.upperRadiusLimit);
    ctrl.setPose({ radius: cam.lowerRadiusLimit });
    ctrl.followXZ(4, -2);
    const quietTicks = Math.ceil(FOLLOW_DETENT_IDLE_MS / 16) - 2;
    for (let i = 0; i < quietTicks; i++) ctrl.tick(16);
    assert.equal(cam.radius, cam.lowerRadiusLimit);
    for (let i = 0; i < 700; i++) ctrl.tick(16);
    assert.ok(Math.abs(cam.radius - detent) < 0.2, `radius ${cam.radius} detent ${detent}`);
    const held = cam.radius;
    for (let i = 0; i < 40; i++) ctrl.tick(16);
    assert.equal(cam.radius, held);
  });

  it('does not pull in when follow is already past the detent', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const detent = cameraDetentRadius(cam.lowerRadiusLimit, cam.upperRadiusLimit);
    ctrl.setPose({ radius: detent + 36 });
    ctrl.followXZ(4, -2);
    for (let i = 0; i < 90; i++) ctrl.tick(16);
    assert.ok(Math.abs(cam.radius - (detent + 36)) < 0.05);
  });

  it('leaves an in-progress zoom alone', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const detent = cameraDetentRadius(cam.lowerRadiusLimit, cam.upperRadiusLimit);
    ctrl.setPose({ radius: detent });
    ctrl.followXZ(0, 0);
    for (let i = 0; i < 30; i++) ctrl.tick(16);
    const start = cam.radius;
    for (let i = 0; i < 12; i++) {
      ctrl.zoomBy(-1.5);
      ctrl.tick(16);
    }
    assert.ok(cam.radius < start - 8);
    assert.ok(cam.radius < detent - 4);
  });
});

function fakeCanvas() {
  return {
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
    },
  };
}

function rmb(partial = {}) {
  return {
    pointerType: 'mouse',
    pointerId: 1,
    button: 2,
    clientX: 400,
    clientY: 300,
    preventDefault() {},
    ...partial,
  };
}

describe('RMB click vs pan', () => {
  it('treats travel inside the lasso break as a click, not a pan', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    const slip = RMB_PAN_DRAG_THRESHOLD_PX - 7;
    ctrl.handlePointerDown(rmb());
    ctrl.handlePointerMove(rmb({ clientX: 400 + slip, clientY: 300 }));
    ctrl.tick(16);
    assert.equal(cam.target.x, 0);
    assert.equal(cam.target.z, 0);
    assert.equal(ctrl.handlePointerUp(rmb({ clientX: 400 + slip, clientY: 300 })), false);
  });

  it('keeps a quick pointer-up inside the lasso break a click', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.handlePointerDown(rmb());
    assert.equal(
      ctrl.handlePointerUp(rmb({ clientX: 400 + RMB_PAN_DRAG_THRESHOLD_PX, clientY: 300 })),
      false,
    );
    assert.equal(cam.target.x, 0);
    assert.equal(cam.target.z, 0);
  });

  it('latches a drag so pointer-up does not count as a click', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.handlePointerDown(rmb());
    ctrl.handlePointerMove(rmb({ clientX: 400 + RMB_PAN_DRAG_THRESHOLD_PX + 4, clientY: 300 }));
    assert.equal(
      ctrl.handlePointerUp(rmb({ clientX: 400 + RMB_PAN_DRAG_THRESHOLD_PX + 4, clientY: 300 })),
      true,
    );
  });

  it('commits on pointer-up when travel skipped move events', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.handlePointerDown(rmb());
    assert.equal(
      ctrl.handlePointerUp(rmb({ clientX: 400 + RMB_PAN_DRAG_THRESHOLD_PX + 8, clientY: 300 })),
      true,
    );
    ctrl.tick(16);
    assert.equal(cam.target.x, 0);
    assert.equal(cam.target.z, 0);
  });

  it('starts pan after a short hold without catching up', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    const slip = 12;
    const held = 1000 + RMB_PAN_MIN_HOLD_MS;
    ctrl.handlePointerDown(rmb({ timeStamp: 1000 }));
    ctrl.handlePointerMove(rmb({ clientX: 400 + slip, clientY: 300, timeStamp: held }));
    for (let i = 0; i < 8; i++) ctrl.tick(16);
    assert.equal(cam.target.x, 0);
    assert.equal(cam.target.z, 0);
    ctrl.handlePointerMove(rmb({ clientX: 400 + slip + 16, clientY: 300, timeStamp: held + 20 }));
    for (let i = 0; i < 8; i++) ctrl.tick(16);
    assert.ok(Math.hypot(cam.target.x, cam.target.z) > 0);
    assert.equal(
      ctrl.handlePointerUp(rmb({ clientX: 400 + slip + 16, clientY: 300, timeStamp: held + 40 })),
      true,
    );
  });

  it('a still hold starts pan in place, then follows the next movement', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.handlePointerDown(rmb());
    ctrl.tick(RMB_PAN_MIN_HOLD_MS - 16);
    ctrl.handlePointerMove(rmb({ clientX: 408, clientY: 300 }));
    ctrl.tick(16);
    assert.equal(cam.target.x, 0);
    assert.equal(cam.target.z, 0);
    ctrl.tick(16);
    assert.equal(cam.target.x, 0);
    assert.equal(cam.target.z, 0);
    ctrl.handlePointerMove(rmb({ clientX: 424, clientY: 300 }));
    ctrl.tick(16);
    assert.ok(Math.hypot(cam.target.x, cam.target.z) > 0);
  });

  it('pans only movement after the drag latches', () => {
    const smallCam = fakeCamera();
    const small = createCameraController(smallCam, fakeCanvas(), { worldHalfF: 200 });
    small.handlePointerDown(rmb());
    small.handlePointerMove(rmb({ clientX: 400 + RMB_PAN_DRAG_THRESHOLD_PX + 2, clientY: 300 }));
    for (let i = 0; i < 24; i++) small.tick(16);
    assert.equal(smallCam.target.x, 0);
    assert.equal(smallCam.target.z, 0);

    const followCam = fakeCamera();
    const follow = createCameraController(followCam, fakeCanvas(), { worldHalfF: 200 });
    follow.handlePointerDown(rmb());
    follow.handlePointerMove(rmb({ clientX: 400 + RMB_PAN_DRAG_THRESHOLD_PX + 2, clientY: 300 }));
    follow.handlePointerMove(rmb({ clientX: 400 + RMB_PAN_DRAG_THRESHOLD_PX + 22, clientY: 300 }));
    for (let i = 0; i < 24; i++) follow.tick(16);
    assert.ok(Math.hypot(followCam.target.x, followCam.target.z) > 0);
  });
});

describe('zoomTendCatch', () => {
  const dest = 170;
  const home = 12;
  const near = 10;

  it('does not pull a stop-short toward the dest', () => {
    assert.equal(zoomTendCatch(dest + 40, dest, dest + 22, home, near), false);
  });

  it('holds a landing that is already on the dest', () => {
    assert.equal(zoomTendCatch(dest + 8, dest, dest + 4, home, near), true);
  });

  it('lets a fly-through keep going', () => {
    assert.equal(zoomTendCatch(dest + 8, dest, dest - 80, home, near), false);
  });

  it('ignores a toss that would stop far short of the trough', () => {
    assert.equal(zoomTendCatch(dest + 200, dest, dest + 160, home, near), false);
  });

  it('holds when already on the trough if leftover would only drift', () => {
    assert.equal(zoomTendCatch(dest, dest, dest + 6, home, near), true);
  });
});

describe('zoom tend to play gaze', () => {
  function playDest(cam) {
    return cameraPlayRadius(cam.lowerRadiusLimit, cam.upperRadiusLimit);
  }

  function coast(ctrl, ms) {
    const steps = Math.ceil(ms / 16);
    for (let i = 0; i < steps; i++) ctrl.tick(16);
  }

  it('does not pull a stop-short toward the look-down trough', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const dest = playDest(cam);
    cam.radius = dest + 45;
    ctrl.nudgeZoom(-1.2);
    coast(ctrl, 1200);
    assert.ok(cam.radius > dest + 5, `radius ${cam.radius} should stay short of ${dest}`);
  });

  it('does not pull back a toss that flies through the trough', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const dest = playDest(cam);
    cam.radius = dest + 45;
    ctrl.nudgeZoom(-14);
    coast(ctrl, 1200);
    assert.ok(cam.radius < dest - 20, `radius ${cam.radius} should stay past ${dest}`);
  });

  it('does not pull back a toss away from the trough', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const dest = playDest(cam);
    cam.radius = dest + 12;
    ctrl.nudgeZoom(2.4);
    coast(ctrl, 1200);
    assert.ok(cam.radius > dest + 20, `radius ${cam.radius} should keep going out from ${dest}`);
  });

  it('leaves an active scroll alone', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const dest = playDest(cam);
    cam.radius = dest + 70;
    const start = cam.radius;
    for (let i = 0; i < 20; i++) {
      ctrl.nudgeZoom(-2);
      ctrl.tick(16);
    }
    assert.ok(cam.radius < start - 15);
    assert.ok(Math.abs(cam.radius - dest) > ZOOM_TEND_NEAR * (cam.upperRadiusLimit - cam.lowerRadiusLimit));
  });

  it('does not pull a short zoom-out onto the trough', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const dest = playDest(cam);
    cam.radius = dest - 45;
    ctrl.nudgeZoom(1.2);
    coast(ctrl, 1200);
    assert.ok(cam.radius < dest - 5, `radius ${cam.radius} should stay short of ${dest}`);
  });

  it('stays on the zoom floor after a slam instead of bouncing out', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    cam.radius = cam.lowerRadiusLimit + 40;
    ctrl.nudgeZoom(-25);
    for (let i = 0; i < 80; i++) ctrl.tick(16);
    assert.equal(cam.radius, cam.lowerRadiusLimit);
  });

  it('stays on the floor after a hard throw and does not whip pitch in one frame', () => {
    const cam = fakeCamera();
    cam.beta = 0.82;
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    cam.radius = cam.lowerRadiusLimit + 28;
    ctrl.nudgeZoom(-80);
    ctrl.tick(16);
    assert.equal(cam.radius, cam.lowerRadiusLimit);
    assert.ok(cam.beta < 1.12, `beta ${cam.beta} snapped to the floor pitch`);
    assert.ok(cam.beta > 0.9, `beta ${cam.beta} did not start toward the floor gaze`);
    for (let i = 0; i < 6; i++) ctrl.tick(16);
    assert.ok(cam.beta > 1.15, `beta ${cam.beta} still catching up after the floor hit`);
    for (let i = 0; i < 74; i++) ctrl.tick(16);
    assert.equal(cam.radius, cam.lowerRadiusLimit);
    assert.ok(cam.beta > 1.15);
  });

  it('can still zoom out after sitting on the floor', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.setPose({ radius: cam.lowerRadiusLimit });
    ctrl.nudgeZoom(6);
    for (let i = 0; i < 40; i++) ctrl.tick(16);
    assert.ok(cam.radius > cam.lowerRadiusLimit + 8, `radius ${cam.radius} should leave the floor`);
  });

  it('holds a toss that actually lands on the trough', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    const dest = playDest(cam);
    const span = cam.upperRadiusLimit - cam.lowerRadiusLimit;
    cam.radius = dest + ZOOM_TEND_HOME * span * 0.5;
    ctrl.nudgeZoom(-0.25);
    coast(ctrl, 800);
    assert.ok(Math.abs(cam.radius - dest) < 1, `radius ${cam.radius} should stay on ${dest}`);
  });
});

describe('zoomFocusShift', () => {
  it('pulls toward the aim when zooming in and stays put when zooming out', () => {
    const inn = zoomFocusShift(0, 0, 40, -10, 100, 80);
    assert.ok(inn.x > 0 && inn.x < 40);
    assert.ok(inn.z < 0);
    assert.deepEqual(zoomFocusShift(0, 0, 40, -10, 80, 100), { x: 0, z: 0 });
    assert.deepEqual(zoomFocusShift(0, 0, 40, -10, 80, 80), { x: 0, z: 0 });
  });
});

function wheel(partial = {}) {
  return {
    deltaY: -120,
    buttons: 0,
    shiftKey: false,
    clientX: 400,
    clientY: 300,
    preventDefault() {},
    ...partial,
  };
}

describe('zoom toward cursor', () => {
  it('shares one canvas layout read across high-rate events until the next frame', () => {
    let reads = 0;
    const canvas = {
      getBoundingClientRect() {
        reads++;
        return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
      },
    };
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, canvas, { worldHalfF: 200 });
    ctrl.handleWheel(wheel({ clientX: 700, clientY: 300 }));
    ctrl.handleWheel(wheel({ clientX: 690, clientY: 300 }));
    assert.equal(reads, 1);

    ctrl.tick(16);
    ctrl.handleWheel(wheel({ clientX: 680, clientY: 300 }));
    assert.equal(reads, 2);
  });

  it('eases the look target toward the cursor while zooming in, without snapping', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    const startX = cam.target.x;
    const startZ = cam.target.z;
    for (let i = 0; i < 10; i++) {
      ctrl.handleWheel(wheel({ clientX: 700, clientY: 300, deltaY: -160 }));
      ctrl.tick(16);
    }
    const dx = cam.target.x - startX;
    const dz = cam.target.z - startZ;
    const moved = Math.hypot(dx, dz);
    assert.ok(moved > 1, `target should drift toward the cursor (moved ${moved})`);
    assert.ok(moved < 80, `target should not snap onto the cursor (moved ${moved})`);
  });

  it('does not flee the cursor while zooming out', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    for (let i = 0; i < 10; i++) {
      ctrl.handleWheel(wheel({ clientX: 700, clientY: 300, deltaY: 160 }));
      ctrl.tick(16);
    }
    assert.ok(Math.abs(cam.target.x) < 0.2);
    assert.ok(Math.abs(cam.target.z) < 0.2);
    assert.ok(cam.radius > 80);
  });

  it('does not pan when the wheel is at screen center', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    for (let i = 0; i < 8; i++) {
      ctrl.handleWheel(wheel({ clientX: 400, clientY: 300, deltaY: -160 }));
      ctrl.tick(16);
    }
    assert.ok(Math.abs(cam.target.x) < 0.2);
    assert.ok(Math.abs(cam.target.z) < 0.2);
  });

  it('keyboard zoom stays on the current look target', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.handleKeyDown(keyEvent('v'));
    for (let i = 0; i < 8; i++) ctrl.tick(16);
    ctrl.handleKeyUp(keyEvent('v'));
    assert.ok(Math.abs(cam.target.x) < 0.2);
    assert.ok(Math.abs(cam.target.z) < 0.2);
  });

  it('pinch-style nudgeZoom uses the gesture centroid', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    const startX = cam.target.x;
    const startZ = cam.target.z;
    for (let i = 0; i < 10; i++) {
      ctrl.nudgeZoom(-2.4, { x: 700, y: 300 });
      ctrl.tick(16);
    }
    const moved = Math.hypot(cam.target.x - startX, cam.target.z - startZ);
    assert.ok(moved > 1, `pinch zoom should drift toward the centroid (moved ${moved})`);
    assert.ok(moved < 80, `pinch zoom should not snap (moved ${moved})`);
  });
});

describe('rotate on look target', () => {
  it('yaws in place when the wheel is off screen center', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    const startR = cam.radius;
    for (let i = 0; i < 10; i++) {
      ctrl.handleWheel(wheel({ clientX: 700, clientY: 300, deltaY: -160, shiftKey: true }));
      ctrl.tick(16);
    }
    assert.ok(Math.abs(cam.target.x) < 0.2);
    assert.ok(Math.abs(cam.target.z) < 0.2);
    assert.ok(Math.abs(cam.radius - startR) < 1e-6, 'shift+wheel should not zoom');
    assert.notEqual(cam.alpha, 0);
  });

  it('does not pan when the rotate wheel is at screen center', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    for (let i = 0; i < 8; i++) {
      ctrl.handleWheel(wheel({ clientX: 400, clientY: 300, deltaY: -160, shiftKey: true }));
      ctrl.tick(16);
    }
    assert.ok(Math.abs(cam.target.x) < 0.2);
    assert.ok(Math.abs(cam.target.z) < 0.2);
  });

  it('keyboard rotate stays on the current look target', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.handleKeyDown(keyEvent('w'));
    for (let i = 0; i < 8; i++) ctrl.tick(16);
    ctrl.handleKeyUp(keyEvent('w'));
    assert.ok(Math.abs(cam.target.x) < 0.2);
    assert.ok(Math.abs(cam.target.z) < 0.2);
    assert.notEqual(cam.alpha, 0);
  });

  it('nudgeRotate stays on the current look target', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    for (let i = 0; i < 8; i++) {
      ctrl.nudgeRotate(0.12);
      ctrl.tick(16);
    }
    assert.ok(Math.abs(cam.target.x) < 0.2);
    assert.ok(Math.abs(cam.target.z) < 0.2);
    assert.notEqual(cam.alpha, 0);
  });

  it('rotateBy yaws immediately without banking coast', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    const a0 = cam.alpha;
    ctrl.rotateBy(0.2);
    assert.ok(Math.abs(cam.alpha - (a0 + 0.2)) < 1e-9);
    const after = cam.alpha;
    for (let i = 0; i < 8; i++) ctrl.tick(16);
    assert.ok(Math.abs(cam.alpha - after) < 1e-6);
  });
});

describe('fovForNormalizedZoom', () => {
  const fovDelta = CAMERA_CLOSE_FOV - CAMERA_BASE_FOV;

  it('is a monotonic function of zoom for the whole travel', () => {
    assert.equal(fovForNormalizedZoom(1), CAMERA_BASE_FOV);
    assert.equal(fovForNormalizedZoom(0), CAMERA_CLOSE_FOV);
    let prev = CAMERA_CLOSE_FOV + 1;
    for (let i = 0; i <= 40; i++) {
      const n = i / 40;
      const fov = fovForNormalizedZoom(n);
      assert.ok(fov <= prev + 1e-12, `fov rose at n=${n}`);
      prev = fov;
    }
  });

  it('only creeps through play / zoom-out so the punch is already connected', () => {
    const play = fovForNormalizedZoom(0.32);
    const mid = fovForNormalizedZoom(0.5);
    const far = fovForNormalizedZoom(1);
    assert.equal(far, CAMERA_BASE_FOV);
    assert.ok(play > CAMERA_BASE_FOV && play - CAMERA_BASE_FOV < fovDelta * 0.01);
    assert.ok(mid > CAMERA_BASE_FOV && mid < play);
  });

  it('opens the lens at min radius and puts most of the delta in the close slice', () => {
    assert.equal(fovForNormalizedZoom(0), CAMERA_CLOSE_FOV);
    const atSpan = fovForNormalizedZoom(CAMERA_CLOSE_FOV_SPAN);
    assert.ok(Math.abs(atSpan - (CAMERA_BASE_FOV + CAMERA_FOV_LEAD * fovDelta)) < 1e-9);
    const punch = CAMERA_CLOSE_FOV - atSpan;
    assert.ok(punch > fovDelta * 0.5);
    const midPunch = fovForNormalizedZoom((CAMERA_CLOSE_FOV_HOLD + CAMERA_CLOSE_FOV_SPAN) * 0.5);
    assert.ok(midPunch > atSpan && midPunch < CAMERA_CLOSE_FOV);
  });

  it('floors the wide FOV near min zoom instead of easing off the peak', () => {
    assert.equal(fovForNormalizedZoom(0), CAMERA_CLOSE_FOV);
    assert.equal(fovForNormalizedZoom(CAMERA_CLOSE_FOV_HOLD), CAMERA_CLOSE_FOV);
    assert.equal(fovForNormalizedZoom(CAMERA_CLOSE_FOV_HOLD * 0.4), CAMERA_CLOSE_FOV);
  });
});

describe('close-in FOV', () => {
  it('writes the wide FOV when posed at min radius', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.setPose({ radius: cam.lowerRadiusLimit });
    assert.ok(Math.abs(cam.fov - CAMERA_CLOSE_FOV) < 1e-6);
  });

  it('stays near base FOV at play and reset zoom', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, {}, { worldHalfF: 200 });
    ctrl.setPose({ radius: cameraPlayRadius(cam.lowerRadiusLimit, cam.upperRadiusLimit) });
    assert.ok(Math.abs(cam.fov - CAMERA_BASE_FOV) < 4e-3);
    cam.radius = cam.lowerRadiusLimit;
    ctrl.reset();
    assert.ok(Math.abs(cam.fov - CAMERA_BASE_FOV) < 4e-3);
  });

  it('chases the close FOV instead of mirroring a zoom slam', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.setPose({ radius: cameraPlayRadius(cam.lowerRadiusLimit, cam.upperRadiusLimit) });
    const startFov = cam.fov;
    assert.ok(Math.abs(startFov - CAMERA_BASE_FOV) < 4e-3);
    ctrl.zoomBy(-(cam.radius - cam.lowerRadiusLimit));
    assert.equal(cam.radius, cam.lowerRadiusLimit);
    assert.ok(Math.abs(cam.fov - startFov) < 1e-6);
    ctrl.tick(16);
    assert.ok(cam.fov > startFov + 0.08, `fov ${cam.fov} did not start toward the close lens`);
    assert.ok(cam.fov < CAMERA_CLOSE_FOV - 0.08, `fov ${cam.fov} opened the whole lens in one frame`);
    for (let i = 0; i < 6; i++) ctrl.tick(16);
    assert.ok(Math.abs(cam.fov - CAMERA_CLOSE_FOV) < 0.02, `fov ${cam.fov} still catching up after the floor hit`);
    for (let i = 0; i < 12; i++) ctrl.tick(16);
    assert.ok(Math.abs(cam.fov - CAMERA_CLOSE_FOV) < 1e-3);
  });

  it('holds max FOV while sitting on the zoom floor', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.setPose({ radius: cam.lowerRadiusLimit });
    assert.ok(Math.abs(cam.fov - CAMERA_CLOSE_FOV) < 1e-6);
    for (let i = 0; i < 20; i++) ctrl.tick(16);
    assert.ok(Math.abs(cam.fov - CAMERA_CLOSE_FOV) < 1e-6);
  });

  it('closes the lens along the blend when zooming out', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    ctrl.setPose({ radius: cam.lowerRadiusLimit });
    const span = cam.upperRadiusLimit - cam.lowerRadiusLimit;
    ctrl.zoomBy(CAMERA_CLOSE_FOV_SPAN * span * 0.7);
    for (let i = 0; i < 40; i++) ctrl.tick(16);
    assert.ok(cam.fov < CAMERA_CLOSE_FOV - 0.02);
    assert.ok(cam.fov > CAMERA_BASE_FOV);
  });
});

describe('zoomBy', () => {
  it('changes radius immediately without banking coast', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    const r0 = cam.radius;
    ctrl.zoomBy(12);
    assert.ok(Math.abs(cam.radius - (r0 + 12)) < 1e-9);
    const after = cam.radius;
    for (let i = 0; i < 8; i++) ctrl.tick(16);
    assert.ok(Math.abs(cam.radius - after) < 1e-6);
  });
});

describe('pointer focus stays with pan', () => {
  it('does not yank zoom back to the pre-pan world point', () => {
    const cam = fakeCamera();
    const ctrl = createCameraController(cam, fakeCanvas(), { worldHalfF: 200 });
    for (let i = 0; i < 6; i++) {
      ctrl.handleWheel(wheel({ clientX: 700, clientY: 300, deltaY: -160 }));
      ctrl.tick(16);
    }
    const pulledX = cam.target.x;
    const pulledZ = cam.target.z;
    const pulled = Math.hypot(pulledX, pulledZ);
    assert.ok(pulled > 1, `setup should have pulled toward the cursor (moved ${pulled})`);
    const s = 40 / pulled;
    ctrl.nudgePan(-pulledX * s, -pulledZ * s);
    ctrl.tick(16);
    const afterPanX = cam.target.x;
    const afterPanZ = cam.target.z;
    for (let i = 0; i < 10; i++) ctrl.tick(16);
    const backToOld = Math.hypot(cam.target.x - pulledX, cam.target.z - pulledZ);
    const stayWithPan = Math.hypot(cam.target.x - afterPanX, cam.target.z - afterPanZ);
    assert.ok(
      stayWithPan < backToOld,
      `coast should stay with the pan (from pan ${stayWithPan}, from old focus ${backToOld})`,
    );
  });
});
