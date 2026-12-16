import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EDGE_SCROLL_PX,
  createEdgeScroll,
  edgeScrollActiveStick,
  edgeScrollStick,
  emptyEdgeSample,
  reduceEdgeSample,
} from './edgeScroll.js';
import { PAD_HIDE_CURSOR_CLASS } from './gamepadCursor.js';

const VIEW = { left: 0, top: 0, width: 800, height: 600 };

describe('edgeScrollStick', () => {
  it('stays still in the field and eases across the band', () => {
    assert.deepEqual(edgeScrollStick(400, 300, VIEW), { panX: 0, panZ: 0 });
    const mid = edgeScrollStick(EDGE_SCROLL_PX / 2, 300, VIEW);
    assert.equal(mid.panZ, 0);
    assert.ok(Math.abs(mid.panX - 0.25) < 1e-9);
    const near = edgeScrollStick(1, 300, VIEW);
    assert.ok(near.panX > mid.panX && near.panX < 1);
    assert.deepEqual(edgeScrollStick(0, 300, VIEW), { panX: 1, panZ: 0 });
    assert.deepEqual(edgeScrollStick(800, 300, VIEW), { panX: -1, panZ: 0 });
    assert.deepEqual(edgeScrollStick(400, 0, VIEW), { panX: 0, panZ: 1 });
    assert.deepEqual(edgeScrollStick(400, 600, VIEW), { panX: 0, panZ: -1 });
  });

  it('holds a full key once the pointer has left the window', () => {
    assert.deepEqual(edgeScrollStick(-8, -4, VIEW), { panX: 1, panZ: 1 });
    assert.deepEqual(edgeScrollStick(840, 640, VIEW), { panX: -1, panZ: -1 });
  });

  it('rejects an empty view', () => {
    assert.deepEqual(edgeScrollStick(0, 0, { width: 0, height: 600 }), { panX: 0, panZ: 0 });
    assert.deepEqual(edgeScrollStick(Number.NaN, 10, VIEW), { panX: 0, panZ: 0 });
  });
});

describe('edge sample', () => {
  it('pans through an open menu in the band, and stays still in the menu body', () => {
    const idle = emptyEdgeSample();
    const body = reduceEdgeSample(idle, { type: 'pointermove', clientX: 160, clientY: 300 });
    assert.deepEqual(edgeScrollActiveStick(body, VIEW), { panX: 0, panZ: 0 });
    const menuEdge = reduceEdgeSample(body, { type: 'pointermove', clientX: 4, clientY: 300 });
    const resting = edgeScrollActiveStick(menuEdge, VIEW);
    assert.ok(resting.panX > 0.5 && resting.panZ === 0);
    const left = reduceEdgeSample(menuEdge, { type: 'pointerleave', clientX: -3, clientY: 300 });
    assert.deepEqual(edgeScrollActiveStick(left, VIEW), { panX: 1, panZ: 0 });
    const back = reduceEdgeSample(left, { type: 'pointerenter', clientX: 400, clientY: 300 });
    assert.deepEqual(edgeScrollActiveStick(back, VIEW), { panX: 0, panZ: 0 });
  });

  it('drops the sample for a touch', () => {
    const field = reduceEdgeSample(emptyEdgeSample(), { type: 'pointermove', clientX: 0, clientY: 10 });
    const touch = reduceEdgeSample(field, { type: 'pointermove', pointerType: 'touch', clientX: 0, clientY: 10 });
    assert.equal(touch.live, false);
  });
});

function bus() {
  /** @type {Map<string, Function[]>} */
  const map = new Map();
  return {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener(type, fn) {
      const list = map.get(type) ?? [];
      list.push(fn);
      map.set(type, list);
    },
    removeEventListener(type, fn) {
      map.set(type, (map.get(type) ?? []).filter((f) => f !== fn));
    },
    emit(type, event) {
      for (const fn of [...(map.get(type) ?? [])]) fn(event);
    },
  };
}

describe('createEdgeScroll', () => {
  it('nudges while the pointer rests on the canvas edge', () => {
    const win = bus();
    const doc = bus();
    const canvas = {
      contains() { return false; },
      getBoundingClientRect() { return VIEW; },
    };
    doc.documentElement = { classList: { contains() { return false; } } };
    const pans = [];
    const edge = createEdgeScroll({
      window: win,
      document: doc,
      canvas,
      camera: { nudgeLookPan: (x, z) => pans.push([x, z]) },
    });
    win.emit('pointermove', { pointerType: 'mouse', clientX: 0, clientY: 300, target: canvas });
    edge.tick();
    edge.tick();
    assert.deepEqual(pans, [[1, 0], [1, 0]]);
    win.emit('pointermove', { pointerType: 'mouse', clientX: 0, clientY: 300, target: { id: 'side_menu' } });
    edge.tick();
    assert.deepEqual(pans, [[1, 0], [1, 0], [1, 0]]);
    win.emit('pointermove', { pointerType: 'mouse', clientX: 160, clientY: 300, target: { id: 'side_menu' } });
    edge.tick();
    assert.equal(pans.length, 3);
    doc.emit('pointerout', { pointerType: 'mouse', clientX: -6, clientY: 300, relatedTarget: null, target: { id: 'side_menu' } });
    edge.tick();
    assert.deepEqual(pans[3], [1, 0]);
    edge.dispose();
    win.emit('pointermove', { pointerType: 'mouse', clientX: 0, clientY: 300, target: canvas });
    edge.tick();
    assert.equal(pans.length, 4);
  });

  it('keeps panning after the pointer slips off the playfield', () => {
    const win = bus();
    const doc = bus();
    const canvas = {
      contains() { return false; },
      getBoundingClientRect() { return VIEW; },
    };
    doc.documentElement = { classList: { contains() { return false; } } };
    const pans = [];
    const edge = createEdgeScroll({
      window: win,
      document: doc,
      canvas,
      camera: { nudgeLookPan: (x, z) => pans.push([x, z]) },
    });
    win.emit('pointermove', { pointerType: 'mouse', clientX: 12, clientY: 300, target: canvas });
    doc.emit('pointerout', { pointerType: 'mouse', clientX: -2, clientY: 280, relatedTarget: null });
    edge.tick();
    assert.deepEqual(pans, [[1, 0]]);
    edge.dispose();
  });

  it('stays quiet while the pad cursor is hidden', () => {
    const win = bus();
    const doc = bus();
    const canvas = {
      contains() { return false; },
      getBoundingClientRect() { return VIEW; },
    };
    doc.documentElement = { classList: { contains: (name) => name === PAD_HIDE_CURSOR_CLASS } };
    const pans = [];
    const edge = createEdgeScroll({
      window: win,
      document: doc,
      canvas,
      camera: { nudgeLookPan: (x, z) => pans.push([x, z]) },
    });
    win.emit('pointermove', { pointerType: 'mouse', clientX: 0, clientY: 300, target: canvas });
    edge.tick();
    assert.equal(pans.length, 0);
    edge.dispose();
  });
});
