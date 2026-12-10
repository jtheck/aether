import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  boxSelectWinner,
  canAcceptIssuedCommands,
  canInspectBoard,
  inspectForeignOnClick,
  mergeBuildingSels,
  placementDownKind,
  placementHoverFollowsPointer,
  placementReleaseKind,
  TOUCH_PLACE_LIFT_PX,
  placementTapKind,
  radialBuildingPickAction,
  buildingDoubleTapThroughMenu,
  radialClickKind,
  radialHubFramedBuilding,
  lassoPrefersLoop,
  lassoStaysLoop,
  screenPosInPoly,
  screenPosInRect,
  twoFingerConsumesBuildUi,
} from './buildingSelect.js';
import { ABILITY_HOLD_MS, createGameInput } from './gameInput.js';
import { CONTROL_GROUP_RED } from './controlGroups.js';
import { CMD } from '../../sim/commands.js';
import { ORDER } from '../../sim/world.js';

describe('building multi / box select helpers', () => {
  it('shift-add merges buildings without duplicating keys', () => {
    const current = [
      { kind: 'building', index: 0 },
      { kind: 'agora', index: 0 },
    ];
    const extra = [
      { kind: 'agora', index: 0 },
      { kind: 'building', index: 2 },
    ];
    assert.deepEqual(mergeBuildingSels(current, extra), [
      { kind: 'building', index: 0 },
      { kind: 'agora', index: 0 },
      { kind: 'building', index: 2 },
    ]);
    assert.deepEqual(
      mergeBuildingSels(
        [{ kind: 'rally', index: 0, hop: 0 }],
        [{ kind: 'rally', index: 0, hop: 0 }, { kind: 'rally', index: 0, hop: 1 }],
      ),
      [{ kind: 'rally', index: 0, hop: 0 }, { kind: 'rally', index: 0, hop: 1 }],
    );
  });

  it('units win a mixed box; flags beat buildings; empty is none', () => {
    assert.equal(boxSelectWinner(2, 3, 1), 'units');
    assert.equal(boxSelectWinner(0, 2, 1), 'flags');
    assert.equal(boxSelectWinner(0, 2), 'buildings');
    assert.equal(boxSelectWinner(0, 0), 'none');
  });

  it('screen-rect test matches canvas-local box edges', () => {
    assert.equal(screenPosInRect({ x: 10, y: 20 }, 10, 40, 20, 50), true);
    assert.equal(screenPosInRect({ x: 9, y: 20 }, 10, 40, 20, 50), false);
    assert.equal(screenPosInRect(null, 0, 10, 0, 10), false);
  });

  it('polygon test hits the interior of a closed loop', () => {
    const loop = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 50, y: 30 },
      { x: 10, y: 40 },
    ];
    assert.equal(screenPosInPoly({ x: 20, y: 15 }, loop), true);
    assert.equal(screenPosInPoly({ x: 60, y: 15 }, loop), false);
    assert.equal(screenPosInPoly(null, loop), false);
  });

  it('keeps a rubber-band as a box and a scenic path as a lasso', () => {
    const rubber = [
      { x: 0, y: 0 },
      { x: 20, y: 20 },
      { x: 40, y: 40 },
      { x: 80, y: 80 },
    ];
    assert.equal(lassoPrefersLoop(rubber), false);
    const loop = [
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 40 },
      { x: 80, y: 80 },
      { x: 40, y: 80 },
      { x: 0, y: 80 },
      { x: 0, y: 40 },
    ];
    assert.equal(lassoPrefersLoop(loop), true);
    assert.equal(lassoStaysLoop(false, rubber), false);
    assert.equal(lassoStaysLoop(true, rubber), true);
  });

  it('a same-spot second tap still belongs to the building under the menu', () => {
    const prev = { kind: 'building', t: 1000, x: 40, y: 50, buildingTypeKey: 'camp' };
    assert.equal(buildingDoubleTapThroughMenu(prev, 1200, 48, 54, 350, 14), true);
    assert.equal(buildingDoubleTapThroughMenu(prev, 1400, 40, 50, 350, 14), false);
    assert.equal(buildingDoubleTapThroughMenu(prev, 1100, 80, 50, 350, 14), false);
    assert.equal(
      buildingDoubleTapThroughMenu({ kind: 'unit', t: 1000, x: 40, y: 50 }, 1100, 40, 50, 350, 14),
      false,
    );
  });

  it('hub click-through beats radial chrome so the building stays pickable', () => {
    assert.equal(radialClickKind({ picked: true, onHub: true, onChrome: true }), 'pick');
    assert.equal(radialClickKind({ picked: false, onHub: true, onChrome: true }), 'hub');
    assert.equal(radialClickKind({ picked: false, onHub: false, onChrome: true }), 'chrome');
    assert.equal(radialClickKind({ picked: false, onHub: false, onChrome: false }), 'world');
    assert.equal(
      radialBuildingPickAction({ kind: 'building', id: 'camp' }, { buildRadialOpen: true }),
      'place',
    );
    assert.equal(
      radialBuildingPickAction({ kind: 'building', id: 'keep' }, { buildRadialOpen: false }),
      'upgradeBuilding',
    );
  });

  it('agora tap while placing is an exit; a world tap is not', () => {
    assert.equal(placementTapKind('pick', null), 'pick');
    assert.equal(placementTapKind('hub', null), 'exit');
    assert.equal(placementTapKind('chrome', { kind: 'agora' }), 'chrome');
    assert.equal(placementTapKind('world', { kind: 'agora' }), 'exit');
    assert.equal(placementTapKind('world', { kind: 'building' }), 'stay');
    assert.equal(placementTapKind('world', null), 'stay');
  });

  it('a mouse tap stamps; touch places on the tap after the ghost is sitting', () => {
    assert.equal(placementReleaseKind({
      downKind: 'preview',
      tap: true,
      pointerType: 'mouse',
    }), 'confirm');
    assert.equal(placementReleaseKind({
      downKind: 'preview',
      tap: true,
      pointerType: 'touch',
      ghostReady: true,
    }), 'confirm');
    assert.equal(placementReleaseKind({
      downKind: 'preview',
      tap: true,
      pointerType: 'touch',
    }), 'stay');
    assert.equal(placementReleaseKind({ tap: true, pointerType: 'mouse' }), 'stay');
    assert.equal(placementReleaseKind({
      downKind: 'preview',
      tap: false,
      pointerType: 'mouse',
    }), 'stay');
    assert.equal(placementReleaseKind({
      downKind: 'preview',
      tap: false,
      pointerType: 'touch',
      ghostReady: true,
    }), 'stay');
    assert.equal(placementReleaseKind({
      downKind: 'preview',
      tap: true,
      tapKind: 'exit',
      radialKind: 'world',
    }), 'confirm');
    assert.equal(placementReleaseKind({
      downKind: 'preview',
      tap: true,
      tapKind: 'exit',
      radialKind: 'hub',
    }), 'exit');
    assert.equal(placementReleaseKind({ downKind: 'preview', tap: true, tapKind: 'pick' }), 'pick');
    assert.equal(placementReleaseKind({ downKind: 'preview', tap: false, tapKind: 'chrome' }), 'chrome');
  });

  it('a press walks the ghost; facing comes from the aim, not the press', () => {
    assert.equal(placementDownKind(), 'preview');
    assert.equal(placementDownKind({ hasGhost: true, hitConfirm: true, hitGhost: true }), 'preview');
    assert.equal(placementDownKind({ hasGhost: true, touch: true }), 'preview');
  });

  it('mouse hover walks the ghost; touch only walks during a preview drag', () => {
    assert.equal(placementHoverFollowsPointer({ pointerType: 'mouse' }), true);
    assert.equal(placementHoverFollowsPointer({ pointerType: 'touch' }), false);
    assert.equal(placementHoverFollowsPointer({ pointerType: 'touch', previewDragging: true }), true);
    assert.equal(placementHoverFollowsPointer({ rotating: true, pointerType: 'mouse' }), false);
    assert.equal(placementHoverFollowsPointer({ confirming: true, pointerType: 'mouse' }), false);
  });

  it('hub miss still picks the framed building', () => {
    const framed = { kind: 'building', index: 3 };
    assert.deepEqual(
      radialHubFramedBuilding({ picked: false, onHub: true }, framed),
      framed,
    );
    assert.equal(
      radialHubFramedBuilding({ picked: true, onHub: true }, framed),
      null,
    );
    assert.equal(
      radialHubFramedBuilding({ picked: false, onHub: false }, framed),
      null,
    );
    assert.equal(
      radialHubFramedBuilding({ picked: false, onHub: true }, null),
      null,
    );
  });

  it('foreign LMB inspects when idle and stays an order click with troops selected', () => {
    assert.equal(inspectForeignOnClick(false), true);
    assert.equal(inspectForeignOnClick(true), false);
    assert.equal(inspectForeignOnClick(true, false), true);
  });

  it('paused / story / spectator / replay still inspect, but do not accept orders', () => {
    const live = { role: 'player', localPlayerId: 0 };
    assert.equal(canInspectBoard(live), true);
    assert.equal(canAcceptIssuedCommands(live), true);
    assert.equal(canInspectBoard({ ...live, pauseLockstep: true }), true);
    assert.equal(canAcceptIssuedCommands({ ...live, pauseLockstep: true }), false);
    assert.equal(canInspectBoard({ ...live, storyDriving: true }), true);
    assert.equal(canAcceptIssuedCommands({ ...live, storyDriving: true }), false);
    assert.equal(canInspectBoard({ ...live, replayingCatchUp: true }), false);
    assert.equal(canInspectBoard({ ...live, resetting: true }), false);
    assert.equal(canInspectBoard({ ...live, watchingReplay: true }), true);
    assert.equal(canAcceptIssuedCommands({ ...live, watchingReplay: true }), false);
    assert.equal(canInspectBoard({ role: 'spectator', localPlayerId: 0 }), true);
    assert.equal(canAcceptIssuedCommands({ role: 'spectator', localPlayerId: 0 }), false);
    assert.equal(canInspectBoard({ role: 'spectator', localPlayerId: -1 }), true);
    assert.equal(canAcceptIssuedCommands({ role: 'spectator', localPlayerId: -1 }), false);
  });

  it('2-finger tap consumes placement, building selection, and an open radial', () => {
    assert.equal(twoFingerConsumesBuildUi(true, false, false), true);
    assert.equal(twoFingerConsumesBuildUi(false, true, false), true);
    assert.equal(twoFingerConsumesBuildUi(false, false, true), true);
    assert.equal(twoFingerConsumesBuildUi(false, false, false), false);
  });
});

describe('spectator inspect input', () => {
  it('lets an unseated spectator use select/inspect', () => {
    let interact = true;
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: () => ({ x: 0, z: 0, y: 0 }),
        setSelectionBox: () => {},
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: -1,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      canInteract: () => interact,
      canIssueCommands: () => false,
      getAgoras: () => [],
      getBuildings: () => [],
    });
    input.setRole('spectator');
    assert.equal(input.canUseInput(), true);
    interact = false;
    assert.equal(input.canUseInput(), false);
  });
});

function makePlaceHarness(opts = {}) {
  let placing = 'camp';
  let yaw = 0;
  const confirms = [];
  const parks = [];
  const agoras = opts.agora ? [{ owner: 0, x: 20, z: 20, yaw: 0 }] : [];
  const renderer = {
    pickSelectionHud: () => null,
    pickControlGroupHud: () => null,
    screenToGround: (x, y) => ({ x: x / 10, z: y / 10 }),
    clientPickingRay: (cx, cy) => {
      const x = cx / 10;
      const z = cy / 10;
      return { ox: x, oy: 20, oz: z, dx: 0, dy: -1, dz: 0 };
    },
    groundYAt: () => 0,
    setSelectionBox: () => {},
  };
  const input = createGameInput({
    canvas: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    },
    renderer,
    world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
    selected: new Uint8Array(8),
    localPlayerId: 0,
    getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
    enqueueCommand: () => {},
    getPlacingType: () => placing,
    setPlacingType: (t) => { placing = t; },
    onPlacementMove: (x, z) => ({ x, z, valid: true }),
    onPlacementConfirm: (x, z, y) => {
      confirms.push({ x, z, y });
      return true;
    },
    onPlacementParked: (on) => { parks.push(on); },
    getPlacementYaw: () => yaw,
    setPlacementYaw: (y) => { yaw = y; },
    isPlacingRally: () => false,
    isRadialOpen: () => false,
    getAgoras: () => agoras,
    getBuildings: () => [],
  });
  return {
    input,
    confirms,
    parks,
    getYaw: () => yaw,
  };
}

function placePtr(partial) {
  return {
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
    type: 'pointerdown',
    clientX: 200,
    clientY: 200,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    ...partial,
  };
}

function makeOrderHarness({ unitHit = -1 } = {}) {
  const cmds = [];
  let unitPicks = 0;
  const selected = new Uint8Array(4);
  const world = {
    count: 1,
    alive: [1],
    owner: [0],
    type: [1],
    carriedBy: [-1],
    px: [0],
    py: [0],
  };
  const renderer = {
    pickSelectionHud: () => null,
    pickControlGroupHud: () => null,
    screenToGround: (x, y) => ({ x: x / 10, z: y / 10, y: 0 }),
    clientPickingRay: (cx, cy) => ({
      ox: cx / 10,
      oy: 20,
      oz: cy / 10,
      dx: 0,
      dy: -1,
      dz: 0,
    }),
    rayHitSpheresAllInto: (_ray, _spheres, _count, outIds, outTs) => {
      unitPicks++;
      if (unitHit < 0) return 0;
      outIds[0] = unitHit;
      outTs[0] = 1;
      return 1;
    },
    groundYAt: () => 0,
    setSelectionBox: () => {},
  };
  const input = createGameInput({
    canvas: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    },
    renderer,
    world,
    selected,
    localPlayerId: 0,
    getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
    enqueueCommand: (cmd) => cmds.push(cmd),
    getAgoras: () => [],
    getBuildings: () => [],
  });
  selected[0] = 1;
  input.setSelectedBuffer(selected);
  return { input, cmds, getUnitPicks: () => unitPicks };
}

function makePadSelectHarness(opts = {}) {
  const selected = new Uint8Array(4);
  const paths = [];
  const boxes = [];
  const brushes = [];
  const world = {
    count: 2,
    alive: [1, 1],
    owner: [0, 0],
    type: [1, 1],
    carriedBy: [-1, -1],
    px: [0, 0],
    py: [0, 0],
  };
  const xs = opts.worldX ?? [0, 800];
  const input = createGameInput({
    canvas: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    },
    renderer: {
      pickSelectionHud: () => null,
      pickControlGroupHud: () => null,
      screenToGround: () => ({ x: 0, z: 0, y: 0 }),
      worldToScreen: (x) => ({ x: 200 + x, y: 200 }),
      setSelectionBox: (a, b, c, d) => {
        if (a != null) boxes.push([a, b, c, d]);
      },
      setSelectionPath: (pts) => {
        if (pts) paths.push(pts);
      },
      setGamepadCursorBrush: (r) => {
        if (r > 0) brushes.push(r);
      },
    },
    world,
    selected,
    localPlayerId: 0,
    getUnitWorldPos: (i, out) => {
      out.x = xs[i] ?? 0;
      out.y = 0;
      out.z = 0;
      return out;
    },
    enqueueCommand: () => {},
    getAgoras: () => [],
    getBuildings: () => [],
  });
  return { input, selected, paths, boxes, brushes };
}

describe('gamepad select drag', () => {
  it('paints a brush lasso instead of a rubber-band and selects under the stroke', () => {
    const { input, selected, paths, boxes, brushes } = makePadSelectHarness();
    assert.equal(input.beginSelectDrag(200, 200), true);
    assert.equal(input.updateSelectDrag(260, 260), true);
    assert.equal(boxes.length, 0);
    assert.ok(paths.some((p) => p.length >= 3));
    assert.ok(brushes.at(-1) >= 24);
    assert.ok(brushes.at(-1) <= 72);
    assert.equal(input.endSelectDrag(260, 260), true);
    assert.equal(selected[0], 1);
    assert.equal(selected[1], 0);
  });

  it('walks a painted loop around the aim and keeps the hatch on the outer hull', () => {
    const { input, selected, paths } = makePadSelectHarness();
    assert.equal(input.beginSelectDrag(160, 160), true);
    const walk = [
      [240, 160],
      [240, 200],
      [240, 240],
      [200, 240],
      [160, 240],
      [160, 200],
    ];
    for (const [x, y] of walk) input.updateSelectDrag(x, y);
    assert.ok(paths.some((p) => p.length >= 3));
    assert.equal(input.endSelectDrag(160, 200), true);
    assert.equal(selected[0], 1);
    assert.equal(selected[1], 0);
  });

  it('fills the brush on a full trigger squeeze', () => {
    const { input, selected, brushes } = makePadSelectHarness({ worldX: [100, 800] });
    assert.equal(input.beginSelectDrag(200, 200, { pressure: 1 }), true);
    assert.equal(input.updateSelectDrag(200, 200, { pressure: 1 }), true);
    assert.equal(brushes.at(-1), 144);
    assert.equal(input.endSelectDrag(200, 200), true);
    assert.equal(selected[0], 1);
    assert.equal(selected[1], 0);
  });

  it('leaves a far unit outside a short light-trigger stroke', () => {
    const { input, selected, brushes } = makePadSelectHarness({ worldX: [100, 800] });
    assert.equal(input.beginSelectDrag(200, 200), true);
    assert.equal(input.updateSelectDrag(232, 200), true);
    assert.ok(brushes.at(-1) <= 72);
    assert.equal(input.endSelectDrag(232, 200), true);
    assert.equal(selected[0], 0);
    assert.equal(selected[1], 0);
  });
});

describe('gamepad orders', () => {
  it('attack-moves and force-moves at the aim', async () => {
    const { input, cmds } = makeOrderHarness();
    assert.equal(input.attackMoveAt(200, 300), true);
    await new Promise((r) => setImmediate(r));
    assert.equal(cmds[0]?.type, CMD.ATTACK_MOVE);

    cmds.length = 0;
    assert.equal(input.forceMoveAt(200, 300), true);
    await new Promise((r) => setImmediate(r));
    assert.equal(cmds[0]?.type, CMD.MOVE);
  });

  it('casts the primary ability at the aim', () => {
    const { input, cmds } = makeOrderHarness();
    input.castAbilityAt(200, 300);
    assert.equal(cmds[0]?.type, CMD.CAST);
  });

  it('defers the hold pick and suppresses a cast started on an own unit', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { input, cmds, getUnitPicks } = makeOrderHarness({ unitHit: 0 });
    input.handlePointerDown(placePtr({ clientX: 200, clientY: 300 }));
    assert.equal(getUnitPicks(), 0);

    t.mock.timers.tick(ABILITY_HOLD_MS);
    assert.equal(getUnitPicks(), 1);
    assert.equal(cmds.length, 0);
  });

  function makeAgoraComboHarness(opts = {}) {
    const cmds = [];
    const ghosts = [];
    const parks = [];
    const confirms = [];
    let placing = null;
    let combo = null;
    const selected = new Uint8Array(6);
    const world = {
      count: 5,
      alive: [1, 1, 1, 1, 1],
      owner: [0, 0, 0, 0, 0],
      type: [0, 0, 0, 0, 9],
      carriedBy: [-1, -1, -1, -1, -1],
      px: [0, 0, 0, 0, 0],
      py: [0, 0, 0, 0, 0],
    };
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: (x, y) => ({ x: x / 10, z: y / 10, y: 0 }),
        setSelectionBox: () => {},
      },
      world,
      selected,
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => [],
      getOwnerBank: () => opts.bank ?? { wood: 40, stone: 20, mineral: 30, food: 10 },
      getPlacingType: () => placing,
      setPlacingType: (t) => { placing = t; },
      onComboPlacement: (type, entities) => { combo = { type, entities }; },
      onPlacementMove: (x, z) => {
        ghosts.push({ x, z });
        return { x, z, valid: true };
      },
      onPlacementParked: (on) => { parks.push(on); },
      onPlacementConfirm: (x, z) => {
        confirms.push({ x, z });
        return true;
      },
    });
    selected.fill(1, 0, 5);
    input.setSelectedBuffer(selected);
    return { input, cmds, ghosts, parks, confirms, getPlacing: () => placing, getCombo: () => combo };
  }

  it('opens agora placement for an engineer crew and does not CAST', () => {
    const { input, cmds, ghosts, getPlacing, getCombo } = makeAgoraComboHarness();
    input.castAbilityAt(200, 300);
    assert.equal(cmds.length, 0);
    assert.equal(getPlacing(), 'agora');
    assert.equal(getCombo()?.type, 'agora');
    assert.deepEqual(getCombo()?.entities, [0, 1, 2, 3, 4]);
    assert.deepEqual(ghosts[0], { x: 20, z: 30 });
  });

  it('shows the agora ghost when the special hold readies, not on release', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { input, cmds, ghosts, parks, confirms, getPlacing } = makeAgoraComboHarness();
    input.handlePointerDown(placePtr({ clientX: 200, clientY: 300 }));
    assert.equal(getPlacing(), null);
    assert.equal(ghosts.length, 0);
    t.mock.timers.tick(ABILITY_HOLD_MS);
    assert.equal(cmds.length, 0);
    assert.equal(getPlacing(), 'agora');
    assert.deepEqual(ghosts[0], { x: 20, z: 30 });
    return input.handlePointerUp(placePtr({
      type: 'pointerup',
      clientX: 200,
      clientY: 300,
    })).then(() => {
      assert.equal(confirms.length, 0);
      assert.equal(parks.at(-1), false);
      assert.equal(getPlacing(), 'agora');
    });
  });

  it('does not CAST or place agora when the mineral bank is short', () => {
    const cmds = [];
    let placing = null;
    const selected = new Uint8Array(6);
    const world = {
      count: 5,
      alive: [1, 1, 1, 1, 1],
      owner: [0, 0, 0, 0, 0],
      type: [0, 0, 0, 0, 9],
      carriedBy: [-1, -1, -1, -1, -1],
      px: [0, 0, 0, 0, 0],
      py: [0, 0, 0, 0, 0],
    };
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: (x, y) => ({ x: x / 10, z: y / 10, y: 0 }),
        setSelectionBox: () => {},
      },
      world,
      selected,
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => [],
      getOwnerBank: () => ({ wood: 40, stone: 20, mineral: 29, food: 10 }),
      setPlacingType: (t) => { placing = t; },
    });
    selected.fill(1, 0, 5);
    input.setSelectedBuffer(selected);
    input.castAbilityAt(200, 300);
    assert.equal(cmds.length, 0);
    assert.equal(placing, null);
  });
});

describe('gamepad control groups', () => {
  function makeGroupHarness() {
    const selected = new Uint8Array(4);
    const world = {
      count: 1,
      alive: [1],
      owner: [0],
      type: [1],
      carriedBy: [-1],
      px: [0],
      py: [0],
    };
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: () => ({ x: 0, z: 0, y: 0 }),
        setSelectionBox: () => {},
        setControlGroupHold: () => {},
        setControlGroupCount: () => {},
      },
      world,
      selected,
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getAgoras: () => [],
      getBuildings: () => [],
    });
    selected[0] = 1;
    input.setSelectedBuffer(selected);
    return { input, selected };
  }

  it('shift-add merges selected units into an existing group', () => {
    const selected = new Uint8Array(4);
    const world = {
      count: 2,
      alive: [1, 1],
      owner: [0, 0],
      type: [1, 1],
      carriedBy: [-1, -1],
      px: [0, 0],
      py: [0, 0],
    };
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: () => ({ x: 0, z: 0, y: 0 }),
        setSelectionBox: () => {},
        setControlGroupHold: () => {},
        setControlGroupCount: () => {},
      },
      world,
      selected,
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getAgoras: () => [],
      getBuildings: () => [],
    });
    selected[0] = 1;
    input.setSelectedBuffer(selected);
    assert.equal(input.handleControlGroupDown(0, { assignNow: true }), true);

    selected[0] = 0;
    selected[1] = 1;
    input.setSelectedBuffer(selected);
    assert.equal(input.handleControlGroupDown(0, { addNow: true }), true);
    assert.equal(input.handleControlGroupUp(0), true);

    selected[0] = 0;
    selected[1] = 0;
    input.setSelectedBuffer(selected);
    assert.equal(input.pressControlGroup(0), true);
    assert.equal(selected[0], 1);
    assert.equal(selected[1], 1);
    assert.equal(input.handleControlGroupUp(0), true);
  });

  it('a number key selects on keydown and does not tap again on keyup', () => {
    const jumps = [];
    const selected = new Uint8Array(4);
    const world = {
      count: 1,
      alive: [1],
      owner: [0],
      type: [1],
      carriedBy: [-1],
      px: [0],
      py: [0],
    };
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: () => ({ x: 0, z: 0, y: 0 }),
        setSelectionBox: () => {},
        setControlGroupHold: () => {},
        setControlGroupCount: () => {},
      },
      world,
      selected,
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getAgoras: () => [],
      getBuildings: () => [],
      onControlGroupJump: (id) => jumps.push(id),
    });
    selected[0] = 1;
    input.setSelectedBuffer(selected);
    assert.equal(input.handleControlGroupDown(0, { assignNow: true }), true);
    input.clearSelection();
    assert.equal(selected[0], 0);

    const down = {
      code: 'Digit1',
      repeat: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      preventDefault() {},
    };
    assert.equal(input.handleControlGroupKeyDown(down), true);
    assert.equal(selected[0], 1);
    assert.equal(input.handleControlGroupKeyUp({ code: 'Digit1' }), true);
    assert.deepEqual(jumps, []);

    assert.equal(input.handleControlGroupKeyDown(down), true);
    assert.equal(input.handleControlGroupKeyUp({ code: 'Digit1' }), true);
    assert.deepEqual(jumps, [0]);
  });

  it('hold-assign then press-selects; release does not select again', () => {
    const { input, selected } = makeGroupHarness();
    assert.equal(input.handleControlGroupDown(0, { assignNow: true }), true);
    input.clearSelection();
    assert.equal(selected[0], 0);

    assert.equal(input.pressControlGroup(0), true);
    assert.equal(selected[0], 1);
    input.clearSelection();
    assert.equal(input.handleControlGroupUp(0), true);
    assert.equal(selected[0], 0);
  });

  it('binds the owned agora to the red group on wire-up and after a reset', () => {
    const selected = new Uint8Array(4);
    const world = {
      count: 0,
      alive: [],
      owner: [],
      type: [],
      carriedBy: [],
      px: [],
      py: [],
    };
    const agoras = [{ owner: 1 }, { owner: 0 }];
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: () => ({ x: 0, z: 0, y: 0 }),
        setSelectionBox: () => {},
        setControlGroupHold: () => {},
        setControlGroupCount: () => {},
      },
      world,
      selected,
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getAgoras: () => agoras,
      getBuildings: () => [],
    });

    assert.equal(input.pressControlGroup(CONTROL_GROUP_RED), true);
    assert.deepEqual(input.getSelectedBuilding(), { kind: 'agora', index: 1 });
    assert.equal(input.handleControlGroupUp(CONTROL_GROUP_RED), true);

    input.clearSelection();
    input.clearControlGroups();
    assert.equal(input.pressControlGroup(CONTROL_GROUP_RED), true);
    assert.deepEqual(input.getSelectedBuilding(), { kind: 'agora', index: 1 });
    assert.equal(input.handleControlGroupUp(CONTROL_GROUP_RED), true);
  });
});

describe('aim then stamp placement', () => {
  it('hover walks the ghost; a tap stamps; a drag does not', async () => {
    const { input, confirms } = makePlaceHarness();
    input.handlePointerMove(placePtr({ type: 'pointermove', clientX: 200, clientY: 200 }));
    assert.equal(confirms.length, 0);

    input.handlePointerDown(placePtr({ clientX: 200, clientY: 200 }));
    await input.handlePointerUp(placePtr({ type: 'pointerup', clientX: 200, clientY: 200 }));
    assert.equal(confirms.length, 1);
    assert.equal(confirms[0].x, 20);
    assert.equal(confirms[0].z, 20);

    input.handlePointerMove(placePtr({ type: 'pointermove', clientX: 200, clientY: 200 }));
    input.handlePointerDown(placePtr({ clientX: 200, clientY: 200 }));
    input.handlePointerMove(placePtr({ type: 'pointermove', clientX: 260, clientY: 200 }));
    await input.handlePointerUp(placePtr({ type: 'pointerup', clientX: 260, clientY: 200 }));
    assert.equal(confirms.length, 1);
  });

  it('mouse tap stamps even when the click ray hits the agora under the ghost', async () => {
    const { input, confirms } = makePlaceHarness({ agora: true });
    input.handlePointerMove(placePtr({ type: 'pointermove', clientX: 200, clientY: 200 }));
    input.handlePointerDown(placePtr({ clientX: 200, clientY: 200 }));
    await input.handlePointerUp(placePtr({ type: 'pointerup', clientX: 200, clientY: 200 }));
    assert.equal(confirms.length, 1);
  });

  it('touch drag or a first tap sits the ghost; the next tap places it', async () => {
    const { input, confirms } = makePlaceHarness();
    input.handlePointerDown(placePtr({ pointerType: 'touch', clientX: 200, clientY: 200 }));
    await input.handlePointerUp(placePtr({
      pointerType: 'touch',
      type: 'pointerup',
      clientX: 200,
      clientY: 200,
    }));
    assert.equal(confirms.length, 0);

    input.handlePointerDown(placePtr({ pointerType: 'touch', clientX: 200, clientY: 200 }));
    input.handlePointerMove(placePtr({
      pointerType: 'touch',
      type: 'pointermove',
      clientX: 280,
      clientY: 200,
    }));
    await input.handlePointerUp(placePtr({
      pointerType: 'touch',
      type: 'pointerup',
      clientX: 280,
      clientY: 200,
    }));
    assert.equal(confirms.length, 0);

    input.handlePointerDown(placePtr({ pointerType: 'touch', clientX: 280, clientY: 200 }));
    await input.handlePointerUp(placePtr({
      pointerType: 'touch',
      type: 'pointerup',
      clientX: 280,
      clientY: 200,
    }));
    assert.equal(confirms.length, 1);
    assert.equal(confirms[0].x, 28);
    assert.equal(confirms[0].z, (200 - TOUCH_PLACE_LIFT_PX) / 10);
  });

  it('touch confirm tap keeps the sitting ghost; it does not re-aim on down', async () => {
    const { input, confirms } = makePlaceHarness();
    const sitX = 200;
    const sitY = 220;
    const sitZ = (sitY - TOUCH_PLACE_LIFT_PX) / 10;

    input.handlePointerDown(placePtr({ pointerType: 'touch', clientX: sitX, clientY: sitY }));
    await input.handlePointerUp(placePtr({
      pointerType: 'touch',
      type: 'pointerup',
      clientX: sitX,
      clientY: sitY,
    }));
    assert.equal(confirms.length, 0);
    assert.deepEqual(input.getPlacementAnchor(), { x: sitX / 10, z: sitZ });

    // Tap elsewhere (e.g. on the ghost sprite) must confirm in place, not jump.
    input.handlePointerDown(placePtr({ pointerType: 'touch', clientX: 320, clientY: 320 }));
    assert.deepEqual(input.getPlacementAnchor(), { x: sitX / 10, z: sitZ });
    await input.handlePointerUp(placePtr({
      pointerType: 'touch',
      type: 'pointerup',
      clientX: 320,
      clientY: 320,
    }));
    assert.equal(confirms.length, 1);
    assert.equal(confirms[0].x, sitX / 10);
    assert.equal(confirms[0].z, sitZ);
  });
});

describe('gamepad placement', () => {
  it('preview follows the aim and A stamps that ghost', () => {
    const { input, confirms, getYaw } = makePlaceHarness();
    assert.equal(input.previewPlacementAt(200, 300), true);
    assert.equal(input.rotatePlacementAt(200, 300), true);
    const yaw = getYaw();
    assert.equal(input.confirmPlacementAt(220, 310), true);
    assert.equal(confirms.length, 1);
    assert.equal(confirms[0].x, 20);
    assert.equal(confirms[0].z, 30);
    assert.equal(confirms[0].y, yaw);
    assert.equal(input.cancelPlacement(), true);
    assert.equal(input.isPlacing(), false);
  });

  it('does not stamp when the ghost is blocked', () => {
    let placing = 'camp';
    const stamps = [];
    const blocked = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: (x, y) => ({ x: x / 10, z: y / 10 }),
        setSelectionBox: () => {},
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(8),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getPlacingType: () => placing,
      setPlacingType: (t) => { placing = t; },
      onPlacementMove: (x, z) => ({ x, z, valid: false }),
      onPlacementConfirm: () => {
        stamps.push(1);
        return false;
      },
      getAgoras: () => [],
      getBuildings: () => [],
    });
    assert.equal(blocked.previewPlacementAt(100, 100), true);
    assert.equal(blocked.confirmPlacementAt(100, 100), false);
    assert.equal(stamps.length, 1);
  });

  it('walks and plants a rally at the aim', () => {
    const moves = [];
    const plants = [];
    let rallying = true;
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: (x, y) => ({ x: x / 10, z: y / 10 }),
        setSelectionBox: () => {},
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(8),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getPlacingType: () => null,
      isPlacingRally: () => rallying,
      onRallyMove: (x, z) => moves.push({ x, z }),
      onRallyConfirm: (x, z) => plants.push({ x, z }),
      onRallyCancel: () => { rallying = false; },
      getAgoras: () => [],
      getBuildings: () => [],
    });
    assert.equal(input.isPlacing(), true);
    assert.equal(input.previewPlacementAt(80, 90), true);
    assert.deepEqual(moves.at(-1), { x: 8, z: 9 });
    assert.equal(input.nudgePlacementYaw(1), false);
    assert.equal(input.confirmPlacementAt(80, 90), true);
    assert.deepEqual(plants.at(-1), { x: 8, z: 9 });
    assert.equal(input.cancelPlacement(), true);
    assert.equal(rallying, false);
  });
});

describe('headset select', () => {
  function makeXrHarness() {
    const selected = new Uint8Array(4);
    const pos = [[0, 0], [50, 50], [1, 1]];
    let rayHits = [];
    const world = {
      count: 3,
      alive: [1, 1, 1],
      owner: [0, 0, 1],
      type: [1, 1, 1],
      carriedBy: [-1, -1, -1],
    };
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
        rayHitSpheresAllInto: (_ray, _spheres, _n, outIds) => {
          rayHits.forEach((id, k) => { outIds[k] = id; });
          return rayHits.length;
        },
      },
      world,
      selected,
      localPlayerId: 0,
      getUnitWorldPos: (i, out) => {
        out.x = pos[i][0];
        out.y = 0;
        out.z = pos[i][1];
        return out;
      },
      enqueueCommand: () => {},
      getAgoras: () => [],
      getBuildings: () => [],
    });
    return { input, selected, setRayHits: (ids) => { rayHits = ids; } };
  }

  const ray = { ox: 0, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };

  it('lasso on the field selects own units inside the loop only', () => {
    const { input, selected } = makeXrHarness();
    const loop = [{ x: -5, z: -5 }, { x: 5, z: -5 }, { x: 5, z: 5 }, { x: -5, z: 5 }];
    assert.equal(input.groundLoopSelect(loop), true);
    assert.deepEqual([...selected.subarray(0, 3)], [1, 0, 0]);
  });

  it('additive lasso keeps the earlier pick', () => {
    const { input, selected } = makeXrHarness();
    input.groundLoopSelect([{ x: -5, z: -5 }, { x: 5, z: -5 }, { x: 0, z: 5 }]);
    input.groundLoopSelect([{ x: 45, z: 45 }, { x: 55, z: 45 }, { x: 50, z: 55 }], true);
    assert.deepEqual([...selected.subarray(0, 3)], [1, 1, 0]);
  });

  it('an empty field lasso cancels building placement', () => {
    let placing = 'camp';
    let cancelled = 0;
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getPlacingType: () => placing,
      setPlacingType: (t) => { placing = t; },
      onPlacementCancel: () => { cancelled += 1; },
      getAgoras: () => [],
      getBuildings: () => [],
    });
    const loop = [{ x: -5, z: -5 }, { x: 5, z: -5 }, { x: 5, z: 5 }, { x: -5, z: 5 }];
    assert.equal(input.groundLoopSelect(loop), true);
    assert.equal(placing, null);
    assert.equal(cancelled, 1);
    assert.equal(input.isPlacing(), false);
  });

  it('a field lasso that catches a unit leaves placement without cancelling', () => {
    let placing = 'camp';
    let cancelled = 0;
    const selected = new Uint8Array(2);
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
      },
      world: { count: 1, alive: [1], owner: [0], type: [1], carriedBy: [-1] },
      selected,
      localPlayerId: 0,
      getUnitWorldPos: (i, out) => {
        out.x = 0;
        out.y = 0;
        out.z = 0;
        return out;
      },
      enqueueCommand: () => {},
      getPlacingType: () => placing,
      setPlacingType: (t) => { placing = t; },
      onPlacementCancel: () => { cancelled += 1; },
      getAgoras: () => [],
      getBuildings: () => [],
    });
    const loop = [{ x: -5, z: -5 }, { x: 5, z: -5 }, { x: 5, z: 5 }, { x: -5, z: 5 }];
    assert.equal(input.groundLoopSelect(loop), true);
    assert.equal(selected[0], 1);
    assert.equal(placing, null);
    assert.equal(cancelled, 0);
  });

  it('an empty field lasso cancels rally placement', () => {
    let rallying = true;
    let cancelled = 0;
    let cleared = 0;
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getPlacingType: () => null,
      isPlacingRally: () => rallying,
      onRallyCancel: () => {
        rallying = false;
        cancelled += 1;
      },
      clearRallyPlacement: () => {
        rallying = false;
        cleared += 1;
      },
      getAgoras: () => [],
      getBuildings: () => [],
    });
    const loop = [{ x: -5, z: -5 }, { x: 5, z: -5 }, { x: 5, z: 5 }, { x: -5, z: 5 }];
    assert.equal(input.groundLoopSelect(loop), true);
    assert.equal(cancelled, 1);
    assert.equal(cleared, 0);
    assert.equal(rallying, false);
  });

  it('trigger tap selects the unit on the ray and an empty tap clears', () => {
    const { input, selected, setRayHits } = makeXrHarness();
    setRayHits([1]);
    assert.equal(input.selectAtRay(ray), true);
    assert.deepEqual([...selected.subarray(0, 3)], [0, 1, 0]);
    setRayHits([]);
    input.selectAtRay(ray);
    assert.deepEqual([...selected.subarray(0, 3)], [0, 0, 0]);
  });

  it('a tap that misses lands on the nearest selectable unit within the slop', () => {
    const { input, selected, setRayHits } = makeXrHarness();
    setRayHits([]);
    input.selectAtRay(ray, false, { x: 50, z: 50, slop: 2 });
    assert.deepEqual([...selected.subarray(0, 3)], [0, 1, 0]);
    // Enemy 2 is nearer the hit, but with own troops up it is skipped.
    input.selectAtRay(ray, false, { x: 1.5, z: 1.5, slop: 6 });
    assert.deepEqual([...selected.subarray(0, 3)], [1, 0, 0]);
    input.selectAtRay(ray, false, { x: 25, z: 25, slop: 2 });
    assert.deepEqual([...selected.subarray(0, 3)], [0, 0, 0]);
    // Nothing selected: the nearest unit wins even if it is foreign (inspect).
    input.selectAtRay(ray, false, { x: 1.5, z: 1.5, slop: 6 });
    assert.deepEqual([...selected.subarray(0, 3)], [0, 0, 1]);
  });

  it('a building tap follows the mesh and ignores the footprint when the mesh misses', () => {
    let sel = null;
    let meshHit = false;
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
        rayHitSpheresAllInto: () => 0,
        pickStructureOnRay: (_ray, allow) => {
          const hit = { kind: 'agora', index: 0 };
          if (!allow(hit)) return null;
          return meshHit ? hit : null;
        },
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getAgoras: () => [{ owner: 0, x: 0, z: 0, yaw: 0 }],
      getBuildings: () => [],
      onBuildingSelected: (s) => { sel = s; },
    });
    const ray = { ox: 0, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    meshHit = true;
    assert.equal(input.selectAtRay(ray), true);
    assert.deepEqual(sel, { kind: 'agora', index: 0 });
    meshHit = false;
    input.selectAtRay(ray);
    assert.equal(sel, null);
  });

  it('a tap on an enemy keeps own troops selected', () => {
    const { input, selected, setRayHits } = makeXrHarness();
    setRayHits([0]);
    input.selectAtRay(ray);
    setRayHits([2]);
    assert.equal(input.selectAtRay(ray), false);
    assert.deepEqual([...selected.subarray(0, 3)], [1, 0, 0]);
  });
});

describe('headset rally', () => {
  it('trigger rays plant rallies only after the barracks is selected again', () => {
    const cmds = [];
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
        rayToGround: (ray) => {
          const t = -ray.oy / ray.dy;
          return { x: ray.ox + ray.dx * t, y: 0, z: ray.oz + ray.dz * t };
        },
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => [{ owner: 0, type: 'barracks', x: 0, z: 0, hp: 100 }],
    });
    input.setSelectedBuilding({ kind: 'building', index: 0 });
    const aim = { ox: 40, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    const next = { ox: 80, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    assert.equal(input.forceMoveAtRay(aim), false);
    assert.equal(cmds.some((c) => c.type === CMD.SET_RALLY), false);
    assert.equal(input.selectAtRay({ ox: 0, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 }), true);
    assert.equal(input.forceMoveAtRay(aim), true);
    assert.equal(input.attackMoveAtRay(next), true);
    const planted = cmds.filter((c) => c.type === CMD.SET_RALLY);
    assert.equal(planted.length, 2);
    assert.equal(planted[0].type, CMD.SET_RALLY);
    assert.equal(planted[0].order, ORDER.MOVE);
    assert.equal(planted[1].type, CMD.SET_RALLY);
    assert.equal(planted[1].order, ORDER.ATTACK_MOVE);
    assert.equal(planted[0].buildingIndex, 0);
    assert.equal(planted[0].hopFrom, -1);
    assert.equal(planted[1].hopFrom, 0);
    assert.equal(input.forceMoveAtRay({ ox: 120, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 }), false);
  });

  it('drayage keeps the chain open for one more hop', () => {
    const cmds = [];
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
        rayToGround: (ray) => {
          const t = -ray.oy / ray.dy;
          return { x: ray.ox + ray.dx * t, y: 0, z: ray.oz + ray.dz * t };
        },
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => [{ owner: 0, type: 'barracks', x: 0, z: 0, hp: 100 }],
      rallyHopCap: () => 2,
    });
    input.setSelectedBuilding({ kind: 'building', index: 0 });
    assert.equal(input.selectAtRay({ ox: 0, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 }), true);
    const rays = [40, 80, 120];
    for (let i = 0; i < rays.length; i++) {
      assert.equal(
        input.forceMoveAtRay({ ox: rays[i], oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 }),
        true,
      );
    }
    const planted = cmds.filter((c) => c.type === CMD.SET_RALLY);
    assert.deepEqual(planted.map((c) => c.hopFrom), [-1, 0, 1]);
    assert.equal(input.forceMoveAtRay({ ox: 160, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 }), false);
  });

  it('a stick click arms rally on the selected production building', () => {
    const cmds = [];
    const closed = [];
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        setSelectionBox: () => {},
        screenToGround: (x, y) => ({ x, z: y }),
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => [{ owner: 0, type: 'barracks', x: 0, z: 0, hp: 100 }],
      onRadialCancel: () => closed.push(1),
    });
    assert.equal(input.armPadRally(40, 0), false);
    assert.deepEqual(closed, []);
    input.applyFollowSelection([], [{ kind: 'building', index: 0 }]);
    assert.equal(input.armPadRally(40, 0), true);
    assert.deepEqual(closed, [1]);
    assert.equal(input.forceMoveAt(40, 0), true);
    assert.equal(cmds.filter((c) => c.type === CMD.SET_RALLY).length, 1);
  });

  it('the first building select does not arm a rally, the second does', () => {
    const cmds = [];
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
        rayToGround: (ray) => {
          const t = -ray.oy / ray.dy;
          return { x: ray.ox + ray.dx * t, y: 0, z: ray.oz + ray.dz * t };
        },
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => [{ owner: 0, type: 'barracks', x: 0, z: 0, hp: 100 }],
    });
    const onBuilding = { ox: 0, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    const aim = { ox: 40, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    assert.equal(input.selectAtRay(onBuilding), true);
    assert.equal(input.forceMoveAtRay(aim), false);
    assert.equal(cmds.some((c) => c.type === CMD.SET_RALLY), false);
    assert.equal(input.selectAtRay(onBuilding), true);
    assert.equal(input.getSelectedBuilding()?.kind, 'building');
    assert.equal(input.forceMoveAtRay(aim), true);
    const planted = cmds.filter((c) => c.type === CMD.SET_RALLY);
    assert.equal(planted.length, 1);
    assert.equal(planted[0].hopFrom, -1);
  });

  it('selecting one building of a group again arms a rally for the whole group', () => {
    const cmds = [];
    const buildings = [
      { owner: 0, type: 'barracks', x: 0, z: 0, hp: 100 },
      { owner: 0, type: 'barracks', x: 30, z: 0, hp: 100 },
    ];
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
        rayToGround: (ray) => {
          const t = -ray.oy / ray.dy;
          return { x: ray.ox + ray.dx * t, y: 0, z: ray.oz + ray.dz * t };
        },
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => buildings,
    });
    input.applyFollowSelection([], [
      { kind: 'building', index: 0 },
      { kind: 'building', index: 1 },
    ]);
    assert.equal(input.forceMoveAtRay({ ox: 40, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 }), false);
    assert.equal(input.selectAtRay({ ox: 0, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 }), true);
    assert.equal(input.getFollowSelection().buildings.length, 2);
    assert.equal(input.forceMoveAtRay({ ox: 40, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 }), true);
    const rallies = cmds.filter((c) => c.type === CMD.SET_RALLY);
    assert.equal(rallies.length, 2);
    assert.deepEqual(rallies.map((c) => c.hopFrom), [-1, -1]);
  });

  it('a lasso around a planted flag selects it so the next order extends', () => {
    const cmds = [];
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
        rayToGround: (ray) => {
          const t = -ray.oy / ray.dy;
          return { x: ray.ox + ray.dx * t, y: 0, z: ray.oz + ray.dz * t };
        },
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => [{
        owner: 0,
        type: 'barracks',
        x: 0,
        z: 0,
        hp: 100,
        hasRally: 1,
        rallyX: 20,
        rallyZ: 0,
      }],
    });
    input.setSelectedBuilding({ kind: 'building', index: 0 });
    const aroundFlag = [
      { x: 16, z: -4 },
      { x: 24, z: -4 },
      { x: 24, z: 4 },
      { x: 16, z: 4 },
    ];
    assert.equal(input.groundLoopSelect(aroundFlag), true);
    assert.deepEqual(input.getSelectedBuilding(), { kind: 'rally', index: 0, hop: 0 });
    const aroundBoth = [
      { x: -4, z: -4 },
      { x: 24, z: -4 },
      { x: 24, z: 4 },
      { x: -4, z: 4 },
    ];
    assert.equal(input.groundLoopSelect(aroundBoth), true);
    assert.deepEqual(input.getSelectedBuilding(), { kind: 'rally', index: 0, hop: 0 });
    const aim = { ox: 40, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    assert.equal(input.forceMoveAtRay(aim), true);
    const rally = cmds.find((c) => c.type === CMD.SET_RALLY);
    assert.ok(rally);
    assert.equal(rally.hopFrom, 0);
  });

  it('a shared multi-select flag extends every building on the point', () => {
    const cmds = [];
    const buildings = [
      {
        owner: 0,
        type: 'barracks',
        x: 0,
        z: 0,
        hp: 100,
        hasRally: 1,
        rallyX: 20,
        rallyZ: 0,
        yaw: 0,
      },
      {
        owner: 0,
        type: 'barracks',
        x: 8,
        z: 0,
        hp: 100,
        hasRally: 1,
        rallyX: 20,
        rallyZ: 0,
        yaw: 1.2,
      },
    ];
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
        rayToGround: (ray) => {
          const t = -ray.oy / ray.dy;
          return { x: ray.ox + ray.dx * t, y: 0, z: ray.oz + ray.dz * t };
        },
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: (cmd) => cmds.push(cmd),
      getAgoras: () => [],
      getBuildings: () => buildings,
    });
    input.applyFollowSelection([], [
      { kind: 'building', index: 0 },
      { kind: 'building', index: 1 },
    ]);
    const ray = { ox: 20, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    assert.equal(input.selectAtRay(ray), true);
    const aim = { ox: 40, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    assert.equal(input.forceMoveAtRay(aim), true);
    const rallies = cmds.filter((c) => c.type === CMD.SET_RALLY);
    assert.equal(rallies.length, 2);
    assert.deepEqual(rallies.map((c) => c.buildingIndex).sort(), [0, 1]);
    assert.equal(rallies[0].hopFrom, 0);
    assert.equal(rallies[1].hopFrom, 0);
  });

  it('a grip tap on a planted flag selects it', () => {
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        groundYAt: () => 0,
        setSelectionBox: () => {},
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      getAgoras: () => [],
      getBuildings: () => [{
        owner: 0,
        type: 'barracks',
        x: 0,
        z: 0,
        hp: 100,
        hasRally: 1,
        rallyX: 20,
        rallyZ: 0,
      }],
    });
    input.setSelectedBuilding({ kind: 'building', index: 0 });
    const ray = { ox: 20, oy: 50, oz: 0, dx: 0, dy: -1, dz: 0 };
    assert.equal(input.selectAtRay(ray), true);
    const sel = input.getSelectedBuilding();
    assert.equal(sel?.kind, 'rally');
    assert.equal(sel?.index, 0);
    assert.equal(sel?.hop, 0);
  });
});

describe('unit queue hold', () => {
  function holdHarness(pickAt) {
    const picks = [];
    const pending = [];
    let seq = 1;
    const input = createGameInput({
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      },
      renderer: {
        pickSelectionHud: () => null,
        pickControlGroupHud: () => null,
        screenToGround: () => ({ x: 0, z: 0, y: 0 }),
        setSelectionBox: () => {},
      },
      world: { count: 0, alive: [], owner: [], type: [], carriedBy: [] },
      selected: new Uint8Array(4),
      localPlayerId: 0,
      getUnitWorldPos: () => ({ x: 0, y: 0, z: 0 }),
      enqueueCommand: () => {},
      isRadialOpen: () => true,
      hitRadial: () => true,
      pickRadialOption: (x, y) => pickAt(x, y),
      onRadialPick: (pick) => picks.push(pick),
      setQueueTimer: (fn) => {
        const id = seq++;
        pending.push({ id, fn });
        return id;
      },
      clearQueueTimer: (id) => {
        const i = pending.findIndex((job) => job.id === id);
        if (i >= 0) pending.splice(i, 1);
      },
    });
    const ptr = (type, x, y) => ({
      type,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: x,
      clientY: y,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
    });
    return {
      picks,
      pending,
      down: (x, y) => input.handlePointerDown(ptr('pointerdown', x, y)),
      move: (x, y) => input.handlePointerMove(ptr('pointermove', x, y)),
      up: (x, y) => input.handlePointerUp(ptr('pointerup', x, y)),
      flush() {
        const job = pending.shift();
        assert.ok(job);
        job.fn();
      },
    };
  }

  it('a tap trains one and a hold keeps training the same unit', async () => {
    const h = holdHarness((x) => (
      x < 200 ? { kind: 'unit', id: 'archer' } : { kind: 'unit', id: 'warrior' }
    ));
    h.down(100, 100);
    assert.equal(h.pending.length, 1);
    assert.deepEqual(h.picks.map((p) => p.id), ['archer']);
    await h.up(100, 100);
    assert.equal(h.pending.length, 0);
    assert.deepEqual(h.picks.map((p) => p.id), ['archer']);

    h.down(100, 100);
    h.flush();
    h.flush();
    assert.deepEqual(h.picks.map((p) => p.id), ['archer', 'archer', 'archer', 'archer']);
    h.move(400, 100);
    h.flush();
    assert.deepEqual(h.picks.map((p) => p.id), ['archer', 'archer', 'archer', 'archer']);
    h.move(100, 100);
    h.flush();
    assert.deepEqual(h.picks.map((p) => p.id), ['archer', 'archer', 'archer', 'archer', 'archer']);
    await h.up(100, 100);
    assert.equal(h.picks.length, 5);
    assert.equal(h.pending.length, 0);
  });

  it('a building option does not repeat while held', async () => {
    const h = holdHarness(() => ({ kind: 'building', id: 'house' }));
    h.down(100, 100);
    assert.equal(h.pending.length, 0);
    await h.up(100, 100);
    assert.deepEqual(h.picks.map((p) => p.id), ['house']);
  });
});

