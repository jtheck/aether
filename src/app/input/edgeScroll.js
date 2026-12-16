// Mouse edge scroll. A band inside the screen edge pans like an arrow key,
// faster as the pointer nears the bezel. The open menu sits in front of that
// band and does not block it. Slipping off the window keeps that pan until
// the pointer comes back.
// Touch owns the rim for zoom and orbit, so a touch sample clears this.
// The hidden pad cursor suppresses it here. Callers also block a right-drag pan.

import { PAD_HIDE_CURSOR_CLASS } from './gamepadCursor.js';

/** CSS px. Inner rim is still, the screen edge matches one arrow key. */
export const EDGE_SCROLL_PX = 20;

/**
 * @returns {{ x: number, y: number, live: boolean, inside: boolean, outside: boolean }}
 */
export function emptyEdgeSample() {
  return { x: 0, y: 0, live: false, inside: false, outside: false };
}

function ease(dist, band) {
  const t = Math.max(0, Math.min(1, dist / band));
  return t * t;
}

/**
 * Arrow-key pan while the pointer is in the edge band.
 * Positive panX is ArrowLeft. Positive panZ is ArrowUp.
 * Past the rect, that side is a full key.
 * @param {number} clientX
 * @param {number} clientY
 * @param {{ left?: number, top?: number, width?: number, height?: number } | null | undefined} rect
 * @param {number} [bandPx]
 * @returns {{ panX: number, panZ: number }}
 */
export function edgeScrollStick(clientX, clientY, rect, bandPx = EDGE_SCROLL_PX) {
  const left = rect?.left || 0;
  const top = rect?.top || 0;
  const width = rect?.width ?? 0;
  const height = rect?.height ?? 0;
  if (!(width > 0) || !(height > 0) || !(bandPx > 0)) return { panX: 0, panZ: 0 };
  const x = Number(clientX);
  const y = Number(clientY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { panX: 0, panZ: 0 };
  const right = left + width;
  const bottom = top + height;
  let panX = 0;
  let panZ = 0;
  if (x <= left) panX = 1;
  else if (x >= right) panX = -1;
  else if (x < left + bandPx) panX = ease(left + bandPx - x, bandPx);
  else if (x > right - bandPx) panX = -ease(x - (right - bandPx), bandPx);
  if (y <= top) panZ = 1;
  else if (y >= bottom) panZ = -1;
  else if (y < top + bandPx) panZ = ease(top + bandPx - y, bandPx);
  else if (y > bottom - bandPx) panZ = -ease(y - (bottom - bandPx), bandPx);
  return { panX, panZ };
}

/**
 * @param {{ x: number, y: number, live: boolean, inside: boolean, outside: boolean } | null | undefined} sample
 * @param {{ left?: number, top?: number, width?: number, height?: number } | null | undefined} rect
 * @param {number} [bandPx]
 */
export function edgeScrollActiveStick(sample, rect, bandPx = EDGE_SCROLL_PX) {
  if (!sample?.live) return { panX: 0, panZ: 0 };
  if (!sample.outside && !sample.inside) return { panX: 0, panZ: 0 };
  return edgeScrollStick(sample.x, sample.y, rect, bandPx);
}

function isMouse(event) {
  const type = event?.pointerType;
  return !type || type === 'mouse';
}

/**
 * @param {{ x: number, y: number, live: boolean, inside: boolean, outside: boolean }} sample
 * @param {{ type?: string, pointerType?: string, clientX?: number, clientY?: number } | null | undefined} event
 */
export function reduceEdgeSample(sample, event) {
  const prev = sample ?? emptyEdgeSample();
  if (!isMouse(event)) {
    return { x: prev.x, y: prev.y, live: false, inside: false, outside: false };
  }
  const x = Number.isFinite(event?.clientX) ? event.clientX : prev.x;
  const y = Number.isFinite(event?.clientY) ? event.clientY : prev.y;
  if (event?.type === 'pointerleave') {
    if (prev.outside && prev.live) return { x, y, live: true, inside: false, outside: true };
    if (!prev.live || !prev.inside) {
      return { x, y, live: false, inside: false, outside: false };
    }
    return { x, y, live: true, inside: false, outside: true };
  }
  if (event?.type === 'hide') {
    return { x: prev.x, y: prev.y, live: false, inside: false, outside: false };
  }
  if (event?.type === 'pointermove' || event?.type === 'pointerenter') {
    return { x, y, live: true, inside: true, outside: false };
  }
  return prev;
}

/**
 * @param {object} opts
 * @param {Window | null | undefined} [opts.window]
 * @param {Document | null | undefined} [opts.document]
 * @param {HTMLCanvasElement} opts.canvas
 * @param {{ nudgeLookPan?: (right: number, forward: number) => void, isRmbPanning?: () => boolean }} opts.camera
 * @param {() => boolean} [opts.active]
 * @param {() => boolean} [opts.blocked]
 */
export function createEdgeScroll(opts) {
  const win = opts.window ?? null;
  const doc = opts.document ?? null;
  const canvas = opts.canvas;
  const camera = opts.camera;
  const active = opts.active ?? (() => true);
  const blocked = opts.blocked ?? (() => false);
  let sample = emptyEdgeSample();
  /** @type {{ left: number, top: number, width: number, height: number, w: number, h: number } | null} */
  let rectCache = null;

  function readRect() {
    const w = win?.innerWidth ?? 0;
    const h = win?.innerHeight ?? 0;
    if (rectCache && rectCache.w === w && rectCache.h === h && rectCache.width > 0) return rectCache;
    const next = canvas?.getBoundingClientRect?.();
    if (!next || !(next.width > 0) || !(next.height > 0)) return null;
    rectCache = { left: next.left, top: next.top, width: next.width, height: next.height, w, h };
    return rectCache;
  }

  function pointerSample(e, type) {
    return {
      type,
      pointerType: e?.pointerType,
      clientX: e?.clientX,
      clientY: e?.clientY,
    };
  }

  function onMove(e) {
    sample = reduceEdgeSample(sample, pointerSample(e, 'pointermove'));
  }

  function onOut(e) {
    if (e.relatedTarget) return;
    sample = reduceEdgeSample(sample, pointerSample(e, 'pointerleave'));
  }

  function onOver(e) {
    if (e.relatedTarget) return;
    sample = reduceEdgeSample(sample, pointerSample(e, 'pointerenter'));
  }

  function onResize() {
    rectCache = null;
  }

  function onHide() {
    if (doc?.hidden || doc?.visibilityState === 'hidden') {
      sample = reduceEdgeSample(sample, { type: 'hide' });
    }
  }

  function tick() {
    if (!sample.live || !active() || blocked()) return;
    if (doc?.hidden || doc?.visibilityState === 'hidden') return;
    if (doc?.documentElement?.classList?.contains(PAD_HIDE_CURSOR_CLASS)) return;
    const rect = readRect();
    const stick = edgeScrollActiveStick(sample, rect);
    if (!stick.panX && !stick.panZ) return;
    camera?.nudgeLookPan?.(stick.panX, stick.panZ);
  }

  win?.addEventListener?.('pointermove', onMove, { passive: true });
  win?.addEventListener?.('resize', onResize);
  doc?.addEventListener?.('pointerout', onOut, { passive: true });
  doc?.addEventListener?.('pointerover', onOver, { passive: true });
  doc?.addEventListener?.('visibilitychange', onHide);

  return {
    tick,
    dispose() {
      win?.removeEventListener?.('pointermove', onMove);
      win?.removeEventListener?.('resize', onResize);
      doc?.removeEventListener?.('pointerout', onOut);
      doc?.removeEventListener?.('pointerover', onOver);
      doc?.removeEventListener?.('visibilitychange', onHide);
      rectCache = null;
      sample = emptyEdgeSample();
    },
  };
}
