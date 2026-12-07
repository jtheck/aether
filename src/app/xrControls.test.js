import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  XR_HELD_CAST_REPEAT_MS,
  XR_HELD_ORDER_REPEAT_MS,
  XR_SWAP_FACE_BUTTONS,
  XR_SWAP_TRIGGER_GRIP,
} from './controlMods.js';
import { createXrControls } from './xrControls.js';
import { QUEUE_HOLD_DELAY_MS, QUEUE_HOLD_INTERVAL_MS } from './input/queueHold.js';
import { handleButtonPoint, pickHandleButton } from '../render/xrLasso.js';
import { sourceRay } from './xrSelect.js';

const EYE_Y = 100;

function rayMatrix(ox, oy, oz, dx, dy, dz) {
  const m = new Float32Array(16);
  m[0] = m[5] = m[15] = 1;
  m[8] = dx;
  m[9] = dy;
  m[10] = dz;
  m[12] = ox;
  m[13] = oy;
  m[14] = oz;
  return m;
}

/** Quest Touch: trigger, grip, stick click, X / A, Y / B. Stick on axes 2 and 3. */
function makeHand(handedness) {
  const buttons = [0, 1, 2, 3, 4].map(() => ({ pressed: false, touched: false, value: 0 }));
  const pad = { buttons, axes: [0, 0, 0, 0] };
  const src = {
    source: {},
    handedness,
    targetRayTracked: true,
    targetRayMatrix: rayMatrix(0, EYE_Y, 0, 0, -1, 0),
    gamepad: pad,
  };
  const set = (i) => (on) => { buttons[i].pressed = on; };
  const selectIdx = XR_SWAP_TRIGGER_GRIP ? 0 : 1;
  const actionIdx = XR_SWAP_TRIGGER_GRIP ? 1 : 0;
  return {
    src,
    trigger: set(0),
    grip: set(1),
    select: set(selectIdx),
    action: set(actionIdx),
    stickClick: set(2),
    primary: set(XR_SWAP_FACE_BUTTONS ? 3 : 4),
    secondary: set(XR_SWAP_FACE_BUTTONS ? 4 : 3),
    touch(on) { buttons[0].touched = on; },
    stick(x, y) {
      pad.axes[2] = x;
      pad.axes[3] = y;
    },
    aim(x, z) {
      const len = Math.hypot(x, EYE_Y, z);
      src.targetRayMatrix = rayMatrix(0, EYE_Y, 0, x / len, -EYE_Y / len, z / len);
    },
  };
}

function harness() {
  const shown = [];
  const calls = [];
  const followed = [];
  const altitudes = [];
  const pauses = [];
  const note = (kind) => (...args) => {
    calls.push({ kind, args });
    return true;
  };
  const state = { placing: false, radial: false, anchor: null, beamPick: null, selectHit: false };
  const renderer = {
    groundHeight: () => 0,
    rayToGround: (ray) => {
      if (!(ray.dy < 0)) return null;
      const t = -ray.oy / ray.dy;
      return { x: ray.ox + ray.dx * t, y: 0, z: ray.oz + ray.dz * t };
    },
    setXrSelect: (hand, s) => shown.push({ hand, s }),
  };
  const input = {
    groundLoopSelect: note('loop'),
    selectAtRay: (...args) => {
      calls.push({ kind: 'select', args });
      return !!state.selectHit;
    },
    wouldSelectAtRay: () => !!state.selectHit,
    attackMoveAtRay: note('attackMove'),
    forceMoveAtRay: note('forceMove'),
    castAbilityAtRay: note('cast'),
    clearSelection: note('clear'),
    isPlacing: () => state.placing,
    previewPlacementAtRay: note('preview'),
    rotatePlacementAtRay: note('rotate'),
    confirmPlacementAtRay: note('confirmPlace'),
    cancelPlacement: note('cancelPlace'),
    getPlacementAnchor: () => state.anchor,
    isRadialOpen: () => state.radial,
    getRadialStickTargets: () => ({
      outer: [
        { kind: 'building', id: 'top', ang: -Math.PI / 2 },
        { kind: 'building', id: 'bottom', ang: Math.PI / 2 },
      ],
    }),
    pickRadialAtRay: () => state.beamPick,
    hoverRadialPick: note('hover'),
    confirmRadialPick: note('confirmRadial'),
    cancelRadial: note('cancelRadial'),
    pressControlGroup: note('group'),
    handleControlGroupDown: note('groupDown'),
    handleControlGroupUp: note('groupUp'),
    handleControlGroupCancel: note('groupCancel'),
  };
  let nowMs = 0;
  const controls = createXrControls({
    renderer,
    getInput: () => input,
    onFollowToggle: () => followed.push(1),
    onAltitude: () => altitudes.push(1),
    onPauseToggle: () => pauses.push(1),
    now: () => nowMs,
  });
  const left = makeHand('left');
  const right = makeHand('right');
  const ctx = { input: { inputSources: [left.src, right.src] } };
  return {
    controls, state, left, right, shown, calls, ctx, followed, altitudes, pauses,
    step: () => controls.step(ctx),
    advance: (ms) => { nowMs += ms; },
    kinds: () => calls.map((c) => c.kind),
    of: (kind) => calls.filter((c) => c.kind === kind),
    lastShown: (hand) => shown.filter((e) => e.hand === hand).at(-1)?.s,
  };
}

/** Press, step, release, step. */
function tap(h, press) {
  press(true);
  h.step();
  press(false);
  h.step();
}

describe('xr controls: play', () => {
  it('left action force-moves and right action attack-moves at their own beams', () => {
    const h = harness();
    h.left.aim(-20, 0);
    h.right.aim(30, 0);
    tap(h, h.left.action);
    tap(h, h.right.action);
    assert.deepEqual(h.kinds(), ['forceMove', 'attackMove']);
    assert.ok(h.of('forceMove')[0].args[0].dx < 0);
    assert.ok(h.of('attackMove')[0].args[0].dx > 0);
  });

  it('a held pointer on open ground repeats attack-/force-move after the first beat', () => {
    const h = harness();
    h.right.trigger(true);
    h.step();
    assert.equal(h.of('attackMove').length, 0);
    h.advance(XR_HELD_ORDER_REPEAT_MS);
    h.step();
    assert.equal(h.of('attackMove').length, 1);
    h.advance(XR_HELD_ORDER_REPEAT_MS);
    h.step();
    assert.equal(h.of('attackMove').length, 2);
    h.step();
    assert.equal(h.of('attackMove').length, 2);
  });

  it('held face primary repeats cast', () => {
    const h = harness();
    h.right.primary(true);
    h.step();
    assert.equal(h.of('cast').length, 1);
    h.advance(XR_HELD_CAST_REPEAT_MS);
    h.step();
    assert.equal(h.of('cast').length, 2);
  });

  it('face primary casts the unit ability at that hand', () => {
    const h = harness();
    h.left.aim(-20, 0);
    h.right.aim(30, 0);
    tap(h, h.left.primary);
    tap(h, h.right.primary);
    const casts = h.of('cast');
    assert.equal(casts.length, 2);
    assert.ok(casts[0].args[0].dx < 0);
    assert.ok(casts[1].args[0].dx > 0);
  });

  it('the other action button on a group pad selects that control group', () => {
    const h = harness();
    const beam = {
      ox: 0, oy: 1.5, oz: 0, dx: 0, dy: 0, dz: 1, ux: 0, uy: 1, uz: 0, hand: 'left',
    };
    h.left.src.targetRayMatrix = rayMatrix(0, 1.5, 0, 0, 0, 1);
    const grp = handleButtonPoint(beam, 2);
    h.right.src.targetRayMatrix = rayMatrix(grp.x, grp.y, grp.z, 0, -1, 0);
    assert.equal(pickHandleButton(beam, sourceRay(h.right.src)), 2);
    h.left.touch(true);
    h.step();
    h.calls.length = 0;
    tap(h, h.right.action);
    assert.equal(h.of('group').length, 1);
    assert.equal(h.of('group')[0].args[0], 0);
    assert.equal(h.of('groupUp').length, 1);
  });

  it('the other action button on pause toggles pause, and the face pads are gone', () => {
    const h = harness();
    const aim = { ox: 0, oy: 1.5, oz: 0, dx: 0, dy: 0, dz: 1, ux: 0, uy: 1, uz: 0, hand: 'left' };
    h.left.src.targetRayMatrix = rayMatrix(aim.ox, aim.oy, aim.oz, aim.dx, aim.dy, aim.dz);
    assert.equal(handleButtonPoint(aim, 0), null);
    const pad = handleButtonPoint(aim, 5);
    h.right.src.targetRayMatrix = rayMatrix(pad.x, pad.y, pad.z, 0, -1, 0);
    h.step();
    h.calls.length = 0;
    tap(h, h.right.action);
    assert.equal(h.pauses.length, 1);
    assert.equal(h.of('cast').length, 0);
    assert.equal(h.of('forceMove').length, 0);
  });

  it('face secondary clears the selection', () => {
    const h = harness();
    tap(h, h.left.secondary);
    tap(h, h.right.secondary);
    assert.deepEqual(h.kinds(), ['clear', 'clear']);
  });
});

describe('xr controls: holds', () => {
  it('right stick click toggles follow and left stick click cycles altitude', () => {
    const h = harness();
    tap(h, h.right.stickClick);
    tap(h, h.left.stickClick);
    assert.equal(h.followed.length, 1);
    assert.equal(h.altitudes.length, 1);
  });

  it('follow click fires once per press; held altitude click repeats', () => {
    const h = harness();
    h.right.stickClick(true);
    h.step();
    h.step();
    assert.equal(h.followed.length, 1);
    h.left.stickClick(true);
    h.step();
    assert.equal(h.altitudes.length, 1);
    h.advance(450);
    h.step();
    assert.equal(h.altitudes.length, 2);
    h.advance(450);
    h.step();
    assert.equal(h.altitudes.length, 3);
  });

  it('stick clicks still latch while placing or in a pie menu', () => {
    const h = harness();
    h.state.placing = true;
    tap(h, h.right.stickClick);
    h.state.placing = false;
    h.state.radial = true;
    tap(h, h.left.stickClick);
    assert.equal(h.followed.length, 1);
    assert.equal(h.altitudes.length, 1);
  });

  it('trigger and grip both order open ground on the hand that pressed', () => {
    const h = harness();
    h.left.aim(-20, 0);
    h.right.aim(30, 0);
    tap(h, h.left.trigger);
    tap(h, h.right.grip);
    assert.deepEqual(h.kinds(), ['forceMove', 'attackMove']);
    assert.ok(h.of('forceMove')[0].args[0].dx < 0);
    assert.ok(h.of('attackMove')[0].args[0].dx > 0);
  });

  it('a pointer tap selects when the beam is on a unit and orders when it is not', () => {
    const h = harness();
    tap(h, h.right.trigger);
    assert.deepEqual(h.kinds(), ['attackMove']);
    h.state.selectHit = true;
    tap(h, h.right.grip);
    tap(h, h.left.trigger);
    assert.equal(h.of('select').length, 2);
    assert.equal(h.of('attackMove').length, 1);
    assert.equal(h.of('forceMove').length, 0);
  });
});

describe('xr controls: pie menu', () => {
  it('an action press picks the slice under the beam, and the stick does not', () => {
    const h = harness();
    h.state.radial = true;
    h.state.beamPick = { kind: 'building', id: 'wall' };
    h.right.stick(0, -1);
    h.step();
    assert.equal(h.of('hover').at(-1).args[0].id, 'wall');
    h.state.beamPick = null;
    h.step();
    assert.equal(h.of('hover').at(-1).args[0], null);
    tap(h, h.left.action);
    assert.equal(h.of('confirmRadial').length, 0);
    assert.equal(h.of('attackMove').length, 0);
    assert.equal(h.of('forceMove').length, 1);
    h.state.beamPick = { kind: 'building', id: 'wall' };
    tap(h, h.left.action);
    assert.deepEqual(h.of('confirmRadial').map((c) => c.args[0].id), ['wall']);
    assert.equal(h.of('forceMove').length, 1);
  });

  it('a beam on a slice hovers and select on it picks without selecting', () => {
    const h = harness();
    h.state.radial = true;
    h.state.beamPick = { kind: 'category', id: 'basic' };
    h.right.stick(0, -1);
    h.step();
    assert.equal(h.of('hover').at(-1).args[0].id, 'basic');
    tap(h, h.right.select);
    assert.deepEqual(h.of('confirmRadial').map((c) => c.args[0].id), ['basic']);
    assert.equal(h.of('select').length, 0);
  });

  it('off the menu, a unit tap selects and open ground orders', () => {
    const h = harness();
    h.state.radial = true;
    h.state.selectHit = true;
    tap(h, h.right.trigger);
    assert.equal(h.of('select').length, 1);
    assert.equal(h.of('attackMove').length, 0);
    h.state.selectHit = false;
    tap(h, h.right.grip);
    assert.equal(h.of('select').length, 1);
    assert.equal(h.of('attackMove').length, 1);
  });

  it('only re-sends hover when the pick changes', () => {
    const h = harness();
    h.state.radial = true;
    h.state.beamPick = { kind: 'building', id: 'top' };
    h.step();
    h.step();
    h.step();
    assert.equal(h.of('hover').length, 1);
  });

  it('face secondary backs out of the pie, and primary does not cast', () => {
    const h = harness();
    h.state.radial = true;
    tap(h, h.right.primary);
    tap(h, h.right.secondary);
    assert.equal(h.of('cancelRadial').length, 1);
    assert.equal(h.of('cast').length, 0);
  });

  it('holding the action button on a unit keeps queuing', () => {
    const h = harness();
    h.state.radial = true;
    h.state.beamPick = { kind: 'unit', id: 'archer' };
    h.right.action(true);
    h.step();
    assert.equal(h.of('confirmRadial').length, 1);
    assert.equal(h.of('attackMove').length, 0);
    h.advance(QUEUE_HOLD_DELAY_MS - 1);
    h.step();
    assert.equal(h.of('confirmRadial').length, 1);
    h.advance(1);
    h.step();
    assert.equal(h.of('confirmRadial').length, 2);
    h.advance(QUEUE_HOLD_INTERVAL_MS);
    h.step();
    assert.equal(h.of('confirmRadial').length, 3);
    h.right.action(false);
    h.step();
    h.advance(2000);
    h.step();
    assert.equal(h.of('confirmRadial').length, 3);
  });

  it('holding the action button on a building picks once', () => {
    const h = harness();
    h.state.radial = true;
    h.state.beamPick = { kind: 'building', id: 'wall' };
    h.right.action(true);
    h.step();
    h.advance(2000);
    h.step();
    h.step();
    assert.equal(h.of('confirmRadial').length, 1);
  });

  it('an action press that misses the pie still force-moves and attack-moves', () => {
    const h = harness();
    h.state.radial = true;
    h.left.aim(-20, 0);
    h.right.aim(30, 0);
    tap(h, h.left.action);
    tap(h, h.right.action);
    assert.deepEqual(h.kinds(), ['forceMove', 'attackMove']);
    assert.ok(h.of('forceMove')[0].args[0].dx < 0);
    assert.ok(h.of('attackMove')[0].args[0].dx > 0);
  });
});

describe('xr controls: ghost-place', () => {
  it('the beam walks the ghost and an action press stamps it', () => {
    const h = harness();
    h.state.placing = true;
    h.step();
    assert.equal(h.of('preview').length, 1);
    tap(h, h.left.action);
    assert.equal(h.of('confirmPlace').length, 1);
    assert.equal(h.of('attackMove').length, 0);
  });

  it('either pointer stamps the ghost, and a hold does not select', () => {
    const h = harness();
    h.state.placing = true;
    h.right.select(true);
    h.right.aim(40, 0);
    h.step();
    assert.equal(h.of('confirmPlace').length, 1);
    assert.equal(h.of('preview').length, 1);
    assert.equal(h.of('rotate').length, 0);
    assert.equal(h.of('select').length, 0);
    h.right.aim(80, 0);
    h.step();
    assert.equal(h.of('preview').length, 2);
    assert.equal(h.of('select').length, 0);
    assert.equal(h.of('confirmPlace').length, 1);
  });

  it('a pointer tap stamps the ghost and does not select', () => {
    const h = harness();
    h.state.placing = true;
    tap(h, h.right.trigger);
    assert.equal(h.of('select').length, 0);
    assert.equal(h.of('loop').length, 0);
    assert.equal(h.of('confirmPlace').length, 1);
  });

  it('a select sweep while placing lassoes the field', () => {
    const h = harness();
    h.state.placing = true;
    h.right.select(true);
    for (const [x, z] of [[0, 0], [20, 0], [20, 20], [0, 20]]) {
      h.right.aim(x, z);
      h.step();
    }
    h.right.select(false);
    h.step();
    assert.equal(h.of('select').length, 0);
    assert.equal(h.of('loop').length, 1);
    assert.ok(h.of('preview').length > 0);
  });

  it('face secondary cancels the ghost', () => {
    const h = harness();
    h.state.placing = true;
    tap(h, h.left.secondary);
    assert.equal(h.of('cancelPlace').length, 1);
  });
});

describe('xr controls: beams', () => {
  it('bracer and stub beam stay up while the controller tracks', () => {
    const h = harness();
    h.step();
    assert.ok(h.lastShown('left')?.ray);
    assert.ok(h.lastShown('right')?.ray);
    h.right.touch(true);
    h.step();
    const long = h.lastShown('right');
    assert.ok(long?.ray);
    assert.ok((long?.length ?? 0) > 1);
    h.right.touch(false);
    h.step();
    assert.ok(h.lastShown('right')?.ray);
  });

  it('a pie menu shows both beams', () => {
    const h = harness();
    h.state.radial = true;
    h.step();
    assert.ok(h.lastShown('left')?.ray);
    assert.ok(h.lastShown('right')?.ray);
  });
});
