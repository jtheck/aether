// render/ - Babylon Lite view layer.
//
// Units are thin-instanced GLB meshes (one draw call per type × owner in KOTH).
// Skinned units with clips use Lite VAT on the same thin-instance path.

// Linux Vulkan rejects Lite's external-image upload and large mappedAtCreation
// buffers. Install the CPU fallbacks before any GPU resource is created.
import './externalImageUpload.js';
import './mappedBufferUpload.js';
import './linuxPresent.js';
import {
  createEngine,
  createSceneContext,
  createArcRotateCamera,
  createSphere,
  createGround,
  createCylinder,
  createStandardMaterial,
  createPbrMaterial,
  createTexture2DFromPixels,
  addToScene,
  setThinInstances,
  flushThinInstances,
  setThinInstanceColors,
  setThinInstanceColor,
  onBeforeRender,
  onSceneDispose,
  registerSceneWithShadowSupport,
  startEngine,
  setGpuTimingEnabled,
  getViewProjectionMatrix,
  invertMat4,
  loadFont,
  createCsmDirectionalShadowGenerator,
  setShadowTaskCasterMeshes,
  createGpuPicker,
  pickAsync,
  setPbrUnlit,
} from '../vendor/lite/liteVendor.js';
import { USE_GPU_PICK } from './pickMode.js';
import {
  xrEye,
  xrEyeVersion,
  xrFitFov,
  xrHudEye,
  xrHudChromeScale,
  xrHudEdgeScale,
  xrHudLayoutPoint,
  xrHudOvalLayoutPoint,
  xrHudProjection,
  xrShadowCover,
} from './xrEye.js';
import { projectWorldToCanvas } from './screenProject.js';
import { getUnitDef, UNIT } from '../sim/unitTypes.js';
import { GATHER_ACT } from '../sim/gather.js';
import { MAX_PROJECTILES, PROJECTILE_DESPAWN } from '../sim/projectiles.js';
import { getProjectileDef, PROJECTILE, PROJECTILE_MESH } from '../sim/projectileTypes.js';
import { HEIGHT_AMPLITUDE, TILE_SIZE_F, WORLD_HALF_F, worldHalfFFromField, worldHalfZFFromField } from '../sim/field.js';
import { cameraZoomNormalized, createCameraController, resolveCameraExtents, unitZoomScale, unitZoomScaleMaxForDef, UNIT_ZOOM_SCALE_MAX, VEHICLE_ZOOM_SCALE_MAX } from './cameraController.js';
import { MODEL_BASE_SCALE } from './modelScale.js';
import { capacityFor } from '../sim/capacity.js';
import {
  UNIT_MESH_LIFT,
  UNIT_MODEL_URLS,
  collectFxSockets,
  hasUnitModel,
  loadBakedUnitMeshParts,
  prefetchBakedMesh,
} from './unitModels.js';
import {
  allDlcMeshUrls,
  packForBuilding,
  packForUnit,
  resolveBuildingModelUrl,
  resolveUnitModelUrl,
  resolveVatDef,
  sanitizeSkins,
  selectedSkins,
} from '../app/dlcCatalog.js';
import { spawnSeatsFromSockets } from './transportSeats.js';
import { isTeamColorMaterial, prepareTeamColorMaterial } from './teamColor.js';
import {
  clipForVatState,
  fillVatInstanceParams,
  isVatUnitType,
  loadVatUnitTemplate,
  maxVatInstancesPerBatch,
  sniffVatDef,
  vatWant,
  vatWalkFps,
  VAT_CLIP,
  VAT_FROZEN,
  VAT_UNIT_DEFS,
  writeVatSlotParams,
} from './vatUnits.js';
import { createCelestialRig } from './celestial.js';
import { createTerrainFromField, createTileGridOverlay, createPlacementGridOverlay, primeFieldAssets, surfaceHeightAt, terrainChunkLodSpec } from './terrain.js';
import { createPlacementPivotOverlay } from './placementPivot.js';
import { createProjectileRenderer } from './projectiles.js';
import { createPickHitboxRenderer } from './pickHitboxes.js';
import { createHolyShieldMaterial, createHolyShieldMesh } from './holyShields.js';
import { createWorkRadiusRings } from './workRadiusRings.js';
import { createAgoraCaptureRings } from './agoraCaptureRing.js';
import { createXrLassoOverlay } from './xrLasso.js';
import { clipLaserHit, laserReach } from '../app/xrSelect.js';
import { assetUrl } from './assetRev.js';
import { createFrogRenderer } from './frogs.js';
import { createArrowTrails } from './arrowTrails.js';
import { emitFallingFrost } from './frostFx.js';
import { createPriestFx } from './priestFx.js';
import { createLightningBolts } from './lightningBolts.js';
import {
  createParticleSystem,
  particleEyeDistSq,
  SOCKET_FX_CULL_MIN,
} from './particleSystem.js';
import { createUnitAuras, AURA } from './unitAuras.js';
import { createMonkLobFx } from './monkLobFx.js';
import { createSporeBloomFx } from './sporeBloomFx.js';
import { createLocustFx } from './locustFx.js';
import { createBuildingFire } from './buildingFire.js';
import { forEachTreeFireAnchor, treeCrownCenterY, treeFireAnchorIndices } from './treeFire.js';
import { groundFireDetail, treeFireDetail, treeCanopySmokeBuild } from './fireBudget.js';
import { FIREBALL_TRAIL_CULL, createFireballFx } from './fireballFx.js';
import { createMushroomPreviews } from './mushrooms.js';
import { createCarryLoads } from './carryLoads.js';
import { createAgoraProps } from './agoras.js';
import { createNameDecal } from './nameDecal.js';
import {
  DECAL_NONE,
  LOGO_DEFAULT_ID,
  decalWorldSize,
  fillOwnerDecals,
  findLogoDecal,
  findTribeDecal,
  stampHashUnit,
} from '../app/decalCatalog.js';
import { AGORA_DECK_Y, agoraWalkPadsFromList, agoraWalkYAt } from './agoraWalk.js';
import { createBuildingProps } from './buildings.js';
import { createSceneActionMenu, createSceneBuildMenu } from './sceneCommandMenu.js';
import { createSelectionHud } from './selectionHud.js';
import { nextSelectionRingDrawCount } from './selectionRingDraw.js';
import { createControlGroupHud } from './controlGroupHud.js';
import { createResourcePileHud } from './resourcePileHud.js';
import { createScreenDomHud } from './screenDomHud.js';
import { createStorySpeechWorld } from './storySpeechWorld.js';
import { createXrFade } from './xrFade.js';
import { createSceneConfirm } from './sceneConfirm.js';
import { createGamepadCursor } from './gamepadCursor.js';
import { createSelectionBoxOverlay } from './selectionBox.js';
import {
  FX_DISTANCE_SQ,
  LOD_ENABLED,
  VAT_DISTANCE_SQ,
} from './lodDistances.js';
import {
  createHealthBars,
  DEFAULT_AGORA_ROOF,
  DEFAULT_BUILDING_ROOF,
  DEFAULT_UNIT_CHIP_LIFT,
  roofChipLift,
} from './healthBars.js';
import { HEALTH_BAR_CAPACITY, OVERLAY_MAX_SHIELDS } from './overlayLod.js';
import { LIGHTNING_HIT } from '../sim/lightning.js';
import { softDetachMesh } from './meshLifecycle.js';

/** Change active instance count without shrinking GPU buffer capacity. */
function setThinInstanceCount(mesh, count) {
  const ti = mesh.thinInstances;
  if (!ti) return;
  if (count > ti._capacity) {
    throw new Error(`thin-instance count ${count} exceeds capacity ${ti._capacity}`);
  }
  ti.count = count;
  ti._version++;
  ti._dirtyMin = 0;
  ti._dirtyMax = count;
  // Lite still records drawIndexed(..., 0) into render bundles - WebGPU warns.
  mesh.visible = count > 0;
}

/**
 * Expand Lite's dirty range for one instance slot.
 * Prefer this over flushThinInstances(), which always marks the full buffer dirty.
 */
function markThinInstanceSlotDirty(mesh, slot) {
  const ti = mesh?.thinInstances;
  if (!ti || slot < 0 || slot >= (ti.count ?? 0)) return;
  if (ti._version === ti._gpuVersion) {
    ti._version++;
    ti._dirtyMin = slot;
    ti._dirtyMax = slot + 1;
  } else {
    if (slot < ti._dirtyMin) ti._dirtyMin = slot;
    if (slot + 1 > ti._dirtyMax) ti._dirtyMax = slot + 1;
  }
}

// Column-major mat4 * vec4.
function matVec4(m, x, y, z, w) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    m[3] * x + m[7] * y + m[11] * z + m[15] * w,
  ];
}

function pickingRay(canvasX, canvasY, vp, width, height) {
  const inv = invertMat4(vp);
  if (!inv) return null;
  const ndcX = (2 * canvasX) / width - 1;
  const ndcY = 1 - (2 * canvasY) / height;
  const near = unproject(inv, ndcX, ndcY, 1);
  const far = unproject(inv, ndcX, ndcY, 0);
  const dx = far[0] - near[0];
  const dy = far[1] - near[1];
  const dz = far[2] - near[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-10) return null;
  return {
    ox: near[0],
    oy: near[1],
    oz: near[2],
    dx: dx / len,
    dy: dy / len,
    dz: dz / len,
  };
}

function unproject(inv, ndcX, ndcY, depth) {
  const x = inv[0] * ndcX + inv[4] * ndcY + inv[8] * depth + inv[12];
  const y = inv[1] * ndcX + inv[5] * ndcY + inv[9] * depth + inv[13];
  const z = inv[2] * ndcX + inv[6] * ndcY + inv[10] * depth + inv[14];
  const w = inv[3] * ndcX + inv[7] * ndcY + inv[11] * depth + inv[15];
  const iw = 1 / w;
  return [x * iw, y * iw, z * iw];
}

function rayHitSphere(ray, cx, cy, cz, radius) {
  const lx = ray.ox - cx;
  const ly = ray.oy - cy;
  const lz = ray.oz - cz;
  const b = 2 * (ray.dx * lx + ray.dy * ly + ray.dz * lz);
  const c = lx * lx + ly * ly + lz * lz - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  let t = (-b - root) * 0.5;
  if (t < 0) t = (-b + root) * 0.5;
  return t >= 0 ? t : null;
}

function rayHitGround(ray) {
  if (Math.abs(ray.dy) < 1e-8) return null;
  const t = -ray.oy / ray.dy;
  if (t < 0) return null;
  return { x: ray.ox + ray.dx * t, y: 0, z: ray.oz + ray.dz * t, t };
}

/**
 * Ray × heightfield. y=0 plane picks read "further away" on slopes - units and
 * markers must share this hit or the ping won't sit under the cursor.
 * @param {(x: number, z: number) => number} heightAt
 */
function rayCrossHeightfield(ray, heightAt) {
  // Sculpt can sit above the old 0–1 felt band and below a dug pad.
  const maxH = HEIGHT_AMPLITUDE * 2.5 + AGORA_DECK_Y;
  const minH = -HEIGHT_AMPLITUDE * 1.25;
  // Looking down: march from sky band to below min surface.
  let t0 = 0;
  let t1 = 8000;
  if (Math.abs(ray.dy) > 1e-8) {
    const tTop = (maxH - ray.oy) / ray.dy;
    const tBot = (minH - ray.oy) / ray.dy;
    t0 = Math.max(0, Math.min(tTop, tBot));
    t1 = Math.max(tTop, tBot);
  }
  if (!(t1 > t0)) return null;

  const steps = 56;
  let prevT = t0;
  let prevAbove = null;
  for (let i = 0; i <= steps; i++) {
    const t = t0 + ((t1 - t0) * i) / steps;
    const x = ray.ox + ray.dx * t;
    const y = ray.oy + ray.dy * t;
    const z = ray.oz + ray.dz * t;
    const above = y >= heightAt(x, z);
    if (prevAbove === true && !above) {
      let lo = prevT;
      let hi = t;
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) * 0.5;
        const mx = ray.ox + ray.dx * mid;
        const my = ray.oy + ray.dy * mid;
        const mz = ray.oz + ray.dz * mid;
        if (my >= heightAt(mx, mz)) lo = mid;
        else hi = mid;
      }
      const ht = (lo + hi) * 0.5;
      const hx = ray.ox + ray.dx * ht;
      const hz = ray.oz + ray.dz * ht;
      return { x: hx, y: heightAt(hx, hz), z: hz, t: ht };
    }
    prevAbove = above;
    prevT = t;
  }
  return null;
}

function rayHitTerrain(ray, heightAt) {
  if (!heightAt) return rayHitGround(ray);
  // Fallback: still return a plane hit so orders aren't dropped.
  return rayCrossHeightfield(ray, heightAt) ?? rayHitGround(ray);
}

function initThinInstances(mesh, activeCount, gpuCapacity) {
  const cap = Math.max(activeCount, gpuCapacity, 1);
  const matrices = new Float32Array(cap * 16);
  setThinInstances(mesh, matrices, cap);
  if (activeCount < cap) setThinInstanceCount(mesh, activeCount);
  const colors = new Float32Array(cap * 4);
  for (let s = 0; s < cap; s++) {
    colors[s * 4] = 1;
    colors[s * 4 + 1] = 1;
    colors[s * 4 + 2] = 1;
    colors[s * 4 + 3] = 1;
  }
  setThinInstanceColors(mesh, colors);
  return { matrices, colors, gpuCapacity: cap };
}

/** Small clearance above sampled terrain (instance origin at ground + this). */
const FOOT_CLEARANCE = 0.06;

/** Yaw, then pitch (somersault), then roll (barrel) - comic air tumble. */
function writeUnitMatrix(matrices, slot, x, z, uniformScale, yaw, moving, groundY = 0, pitch = 0, roll = 0) {
  const o = slot * 16;
  if (uniformScale <= 0) {
    for (let k = 0; k < 16; k++) matrices[o + k] = 0;
    return;
  }
  const stretch = moving ? 1.08 : 1;
  const narrow = moving ? 0.94 : 1;
  const sx = uniformScale * narrow;
  const sy = uniformScale;
  const sz = uniformScale * stretch;
  const cy = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  // After yaw+pitch: X0=(cy,0,-syw), Y0=(syw*sp,cp,cy*sp), Z0=(syw*cp,-sp,cy*cp)
  // Then roll about local Z: X=X0*cr+Y0*sr, Y=-X0*sr+Y0*cr, Z=Z0
  const x0x = cy;
  const x0z = -syw;
  const y0x = syw * sp;
  const y0y = cp;
  const y0z = cy * sp;
  const z0x = syw * cp;
  const z0y = -sp;
  const z0z = cy * cp;

  matrices[o] = (x0x * cr + y0x * sr) * sx;
  matrices[o + 1] = (y0y * sr) * sx;
  matrices[o + 2] = (x0z * cr + y0z * sr) * sx;
  matrices[o + 3] = 0;
  matrices[o + 4] = (-x0x * sr + y0x * cr) * sy;
  matrices[o + 5] = (y0y * cr) * sy;
  matrices[o + 6] = (-x0z * sr + y0z * cr) * sy;
  matrices[o + 7] = 0;
  matrices[o + 8] = z0x * sz;
  matrices[o + 9] = z0y * sz;
  matrices[o + 10] = z0z * sz;
  matrices[o + 11] = 0;
  matrices[o + 12] = x;
  matrices[o + 13] = groundY + FOOT_CLEARANCE;
  matrices[o + 14] = z;
  matrices[o + 15] = 1;
}

function writeFlatRing(matrices, i, x, z, diameter, ringDiam, ringH, groundY = 0) {
  const o = i * 16;
  if (diameter <= 0) {
    for (let k = 0; k < 16; k++) matrices[o + k] = 0;
    return;
  }
  const s = diameter / ringDiam;
  const y = groundY + ringH * 0.5;
  matrices[o] = s;
  matrices[o + 1] = 0;
  matrices[o + 2] = 0;
  matrices[o + 3] = 0;
  matrices[o + 4] = 0;
  matrices[o + 5] = 1;
  matrices[o + 6] = 0;
  matrices[o + 7] = 0;
  matrices[o + 8] = 0;
  matrices[o + 9] = 0;
  matrices[o + 10] = s;
  matrices[o + 11] = 0;
  matrices[o + 12] = x;
  matrices[o + 13] = y;
  matrices[o + 14] = z;
  matrices[o + 15] = 1;
}

/** Uniform scale + Y spin; `yOffset` is added above ground / foot clearance. */
function writeGroundSpinMarker(matrices, i, x, z, scale, spinYaw, yOffset, groundY = 0) {
  const o = i * 16;
  if (scale <= 0) {
    for (let k = 0; k < 16; k++) matrices[o + k] = 0;
    return;
  }
  const c = Math.cos(spinYaw);
  const s = Math.sin(spinYaw);
  matrices[o] = c * scale;
  matrices[o + 1] = 0;
  matrices[o + 2] = -s * scale;
  matrices[o + 3] = 0;
  matrices[o + 4] = 0;
  matrices[o + 5] = scale;
  matrices[o + 6] = 0;
  matrices[o + 7] = 0;
  matrices[o + 8] = s * scale;
  matrices[o + 9] = 0;
  matrices[o + 10] = c * scale;
  matrices[o + 11] = 0;
  matrices[o + 12] = x;
  matrices[o + 13] = groundY + FOOT_CLEARANCE + yOffset;
  matrices[o + 14] = z;
  matrices[o + 15] = 1;
}

/** v1 collar.glb - uniform scale + Y spin at feet. */
function writeSelectionCollar(matrices, i, x, z, scale, spinYaw, groundY = 0) {
  // Match game/units.js SELECTION_INDICATOR_Y_OFFSET * TILE (TILE≈4 → 0.14).
  writeGroundSpinMarker(matrices, i, x, z, scale, spinYaw, 0.14, groundY);
}

/**
 * Order / fallback washes. Collar idle bands are NOT this - each part keeps its
 * authored color in a per-part buffer (materials are whitened so instance color
 * can fully replace: multiply cannot bleach red/yellow albedo to gray).
 */
const RING_TINT = {
  white: [1, 1, 1, 1],
  cyan: [0.15, 1, 1, 1],
  red: [1, 0.12, 0.08, 1],
  /** Force-move wash - same gray as target.glb move arrow. */
  yellow: [0.68, 0.68, 0.68, 1],
};

/** Write RGBA into a color buffer at instance i. */
function writeRgbaAt(colors, i, c) {
  const o = i * 4;
  colors[o] = c[0];
  colors[o + 1] = c[1];
  colors[o + 2] = c[2];
  colors[o + 3] = c[3] ?? 1;
}

function applyUnlitHudMaterial(mat) {
  if (!mat) return;
  if ('disableLighting' in mat) mat.disableLighting = true;
  if ('ormTexture' in mat || 'baseColorTexture' in mat) setPbrUnlit(mat);
  else if ('unlit' in mat) mat.unlit = true;
  if (mat.specularColor) mat.specularColor = [0, 0, 0];
}

/**
 * collar.glb bakes solid band colors into 1×1 baseColor textures - setting
 * diffuseColor / baseColorFactor does not clear them. Read the authored RGB
 * (factor if present, else material name) before swapping to a white mat.
 */
function authoredCollarBandColor(mat) {
  const f = mat?.baseColorFactor ?? mat?._baseColorFactor;
  if (Array.isArray(f) && f.length >= 3) {
    return [f[0], f[1], f[2], 1];
  }
  const name = String(mat?.name || '').toLowerCase();
  if (name.includes('red')) return [1, 0.02, 0.02, 1];
  if (name.includes('yellow')) return [1, 0.77, 0, 1];
  if (name.includes('white') || name.includes('grey') || name.includes('gray')) {
    return [0.8, 0.8, 0.8, 1];
  }
  return [1, 1, 1, 1];
}

/** White unlit std mat so thin-instance color fully owns the collar look. */
function makeCollarTintMaterial() {
  const mat = createStandardMaterial();
  mat.diffuseColor = [1, 1, 1];
  // disableLighting path is emissive × diffuse × instanceColor
  mat.emissiveColor = [1, 1, 1];
  mat.alpha = 1;
  applyUnlitHudMaterial(mat);
  return mat;
}

const SELECTION_COLLAR_URL = '/assets/models/collar.glb';
/** v1: max(0.12, TILE * 0.22) with TILE=4. */
const SELECTION_COLLAR_SCALE = 0.88;
/** Casters - 50% larger than the base infantry collar. */
const SELECTION_COLLAR_CASTER_SCALE = SELECTION_COLLAR_SCALE * 1.5;
/** Vehicles / air - fixed large collar (10% under prior 3.4). */
const SELECTION_COLLAR_VEHICLE_SCALE = 3.4 * 0.9;

/** v1 click-command marker (`game/ui.js` createTargetMarker). */
const ORDER_MARKER_URL = '/assets/models/target.glb';
/** Slam arrow on issued orders. Off for now; particle rings still fire. */
const SHOW_ORDER_ARROWS = false;
/**
 * Park this far along eye→hit (clamped). Same screen XY as the click, in front
 * of world geo. Scale tracks placeDist so apparent size stays steady.
 */
const ORDER_MARKER_HUD_DIST = 55;
const ORDER_MARKER_BASE_SCALE = 2.2;
const ORDER_POP_MS = 125;
const ORDER_HOLD_MS = 250;
const ORDER_FADE_MS = 200;
const ORDER_TOTAL_MS = ORDER_POP_MS + ORDER_HOLD_MS + ORDER_FADE_MS;
/** Radians of Y spin during pop (settles to camera-facing). Was 1.35π; punched to 2.4π - midpoint. */
const ORDER_SPIN_RAD = Math.PI * 1.875;

/** Boot / grow floor for type×owner unit batches. */
const UNIT_BATCH_INITIAL = 32;

function tintableParts(batch) {
  return batch.vatParts ?? batch.staticParts ?? null;
}

function partWhiteColors(batch) {
  return batch.vatWhiteColors ?? batch.partWhiteColors ?? null;
}

function vatPartMeshes(batch) {
  const parts = tintableParts(batch);
  if (parts?.length) return parts.map((p) => p.mesh);
  return batch.mesh ? [batch.mesh] : [];
}

function applyPartColors(batch) {
  const parts = tintableParts(batch);
  if (parts?.length) {
    const white = partWhiteColors(batch);
    for (const part of parts) {
      setThinInstanceColors(part.mesh, part.isTeamColor ? batch.colors : white);
    }
    return;
  }
  if (batch.mesh) setThinInstanceColors(batch.mesh, batch.colors);
}

function fillRgbaWhite(buf, from, to) {
  for (let s = from; s < to; s++) {
    buf[s * 4] = 1;
    buf[s * 4 + 1] = 1;
    buf[s * 4 + 2] = 1;
    buf[s * 4 + 3] = 1;
  }
}

/** Map unit thin-instance meshes for GPU pick (pickable only when USE_GPU_PICK). */
function registerUnitPickBatch(unitPickMeshes, batch) {
  if (!batch) return;
  for (const mesh of vatPartMeshes(batch)) {
    if (!mesh) continue;
    mesh.pickable = USE_GPU_PICK;
    unitPickMeshes.set(mesh, batch);
  }
}

function resizeTypeBatch(batch, entityIds, opts = {}) {
  const prealloc = opts.preallocKoth ?? false;
  const newSize = entityIds.length;
  if (newSize > batch.gpuCapacity) {
    const cap = capacityFor(newSize, { initial: UNIT_BATCH_INITIAL });
    growTypeBatchCapacity(batch, cap);
  }
  // Keep GPU draw count at capacity for KOTH - Lite fails when ti.count grows after boot
  // without a setThinInstances realloc. Shadow casters key off mappedSize; empty
  // prealloc batches stay at full ti.count but do not cast.
  const drawCount = prealloc ? Math.max(batch.gpuCapacity, 1) : newSize;
  for (const mesh of vatPartMeshes(batch)) setThinInstanceCount(mesh, drawCount);
  batch.entityIds = entityIds;
  batch.mappedSize = newSize;
  if (prealloc && newSize < batch.gpuCapacity) {
    for (let s = newSize; s < batch.gpuCapacity; s++) {
      const o = s * 16;
      for (let k = 0; k < 16; k++) batch.matrices[o + k] = 0;
    }
  }
  applyPartColors(batch);
  for (const mesh of vatPartMeshes(batch)) flushThinInstances(mesh);
}

/**
 * Realloc thin-instance / VAT buffers to a larger capacity (pow2 grow).
 * @param {object} batch
 * @param {number} newCap
 */
function growTypeBatchCapacity(batch, newCap) {
  const oldCap = batch.gpuCapacity | 0;
  if (newCap <= oldCap) return;

  const matrices = new Float32Array(newCap * 16);
  matrices.set(batch.matrices.subarray(0, oldCap * 16));
  const colors = new Float32Array(newCap * 4);
  colors.set(batch.colors.subarray(0, oldCap * 4));
  for (let s = oldCap; s < newCap; s++) {
    colors[s * 4] = 1;
    colors[s * 4 + 1] = 1;
    colors[s * 4 + 2] = 1;
    colors[s * 4 + 3] = 1;
  }

  const parts = tintableParts(batch);
  if (parts?.length) {
    const prevWhite = partWhiteColors(batch);
    const white = new Float32Array(newCap * 4);
    if (prevWhite) white.set(prevWhite.subarray(0, oldCap * 4));
    fillRgbaWhite(white, oldCap, newCap);
    if (batch.vatParts?.length) {
      const vatParams = new Float32Array(newCap * 4);
      vatParams.set(batch.vatParams.subarray(0, oldCap * 4));
      const vatMoving = new Uint8Array(newCap);
      vatMoving.set(batch.vatMoving.subarray(0, oldCap));
      const vatPhase = new Float32Array(newCap);
      vatPhase.set(batch.vatPhase.subarray(0, oldCap));
      const frameCount = Math.max(1, batch.idleClip?.frameCount ?? 1);
      for (let s = oldCap; s < newCap; s++) {
        vatPhase[s] = (s * 17 + 3) % frameCount;
      }
      fillVatInstanceParams(vatParams, newCap, batch.idleClip, batch.walkClip, vatMoving, batch.carryClip, batch.carryWalkClip, batch.chopClip, batch.attackClip);
      for (const part of batch.vatParts) {
        setThinInstances(part.mesh, matrices, newCap);
        setThinInstanceColors(part.mesh, part.isTeamColor ? colors : white);
        part.handle.setInstances(vatParams);
      }
      batch.vatWhiteColors = white;
      batch.vatParams = vatParams;
      batch.vatMoving = vatMoving;
      batch.vatPhase = vatPhase;
    } else {
      for (const part of batch.staticParts) {
        setThinInstances(part.mesh, matrices, newCap);
        setThinInstanceColors(part.mesh, part.isTeamColor ? colors : white);
      }
      batch.partWhiteColors = white;
    }
  } else if (batch.mesh) {
    setThinInstances(batch.mesh, matrices, newCap);
    setThinInstanceColors(batch.mesh, colors);
  }

  batch.matrices = matrices;
  batch.colors = colors;
  batch.gpuCapacity = newCap;
}

async function loadStaticUnitParts(engine, url) {
  const meshes = await loadBakedUnitMeshParts(engine, url);
  /** @type {{ mesh: object, isTeamColor: boolean }[]} */
  const parts = [];
  for (const mesh of meshes) {
    const team = isTeamColorMaterial(mesh.material);
    if (team) prepareTeamColorMaterial(engine, mesh);
    parts.push({ mesh, isTeamColor: team });
  }
  return parts;
}

async function loadStaticUnitPartsForType(engine, typeId, packId) {
  const url = resolveUnitModelUrl(typeId, packId);
  if (!url) throw new Error(`no mesh parts for unit type ${typeId}`);
  try {
    return await loadStaticUnitParts(engine, url);
  } catch (err) {
    const base = UNIT_MODEL_URLS[typeId];
    if (base && base !== url) {
      console.warn(`[dlc] ${url} failed, using base mesh`, err);
      return loadStaticUnitParts(engine, base);
    }
    throw err;
  }
}

/**
 * @param {object} engine
 * @param {number} typeId
 * @param {number} activeCount
 * @param {number} gpuCap
 */
function vatBatchSockets(vat, def) {
  const authored = vat?.root ? collectFxSockets(vat.root) : [];
  if (authored.length) return authored;
  return [...(def?.extraSockets ?? [])];
}

/**
 * Registered VAT types keep their authored clip map. Every other unit model
 * is sniffed: a skinned GLB with clips plays those clips, a rigid GLB stays
 * on the static mesh bake.
 * @param {number} typeId
 * @param {string | null} [packId]
 */
async function resolveBatchVatDef(typeId, packId = null) {
  if (isVatUnitType(typeId)) {
    return resolveVatDef(typeId, packId) ?? VAT_UNIT_DEFS[typeId] ?? null;
  }
  const url = resolveUnitModelUrl(typeId, packId);
  if (!url) return null;
  return sniffVatDef(url);
}

async function createTypeBatch(engine, typeId, activeCount, gpuCap, packId = null) {
  const def = await resolveBatchVatDef(typeId, packId);
  if (def) {
    const vat = await loadVatUnitTemplate(engine, def);
    const cap = Math.max(activeCount, gpuCap, 1);
    const matrices = new Float32Array(cap * 16);
    const colors = new Float32Array(cap * 4);
    const vatWhiteColors = new Float32Array(cap * 4);
    for (let s = 0; s < cap; s++) {
      colors[s * 4] = 1;
      colors[s * 4 + 1] = 1;
      colors[s * 4 + 2] = 1;
      colors[s * 4 + 3] = 1;
      vatWhiteColors[s * 4] = 1;
      vatWhiteColors[s * 4 + 1] = 1;
      vatWhiteColors[s * 4 + 2] = 1;
      vatWhiteColors[s * 4 + 3] = 1;
    }

    const vatParams = new Float32Array(cap * 4);
    const vatMoving = new Uint8Array(cap);
    const vatPhase = new Float32Array(cap);
    for (let s = 0; s < cap; s++) {
      vatPhase[s] = (s * 17 + 3) % Math.max(1, vat.idleClip.frameCount);
    }
    fillVatInstanceParams(vatParams, cap, vat.idleClip, vat.walkClip, vatMoving, vat.carryClip, vat.carryWalkClip, vat.chopClip, vat.attackClip);

    // Shared matrices across primitives; TeamColor part alone takes owner tint.
    // setInstances must run before registerScene for the thin-instance VAT path.
    for (const part of vat.parts) {
      setThinInstances(part.mesh, matrices, cap);
      if (activeCount < cap) setThinInstanceCount(part.mesh, activeCount);
      setThinInstanceColors(part.mesh, part.isTeamColor ? colors : vatWhiteColors);
      part.handle.setInstances(vatParams);
    }

    return {
      mesh: vat.mesh,
      matrices,
      colors,
      vatWhiteColors,
      baseSize: 1,
      entityIds: [],
      gpuCapacity: cap,
      mappedSize: 0,
      vatHandle: vat.handle,
      vatParts: vat.parts,
      vatRoot: vat.root,
      vatContainer: vat.container,
      vatParams,
      vatMoving,
      vatPhase,
      idleClip: vat.idleClip,
      walkClip: vat.walkClip,
      carryClip: vat.carryClip ?? null,
      carryWalkClip: vat.carryWalkClip ?? null,
      chopClip: vat.chopClip ?? null,
      attackClip: vat.attackClip ?? null,
      vatScale: vat.instanceScale,
      vatFootLift: vat.footLift,
      vatDirty: false,
      // Authored empties win. extraSockets is only a stand-in until the GLB has them.
      fxSockets: vatBatchSockets(vat, def),
    };
  }

  const staticParts = await loadStaticUnitPartsForType(engine, typeId, packId);
  if (!staticParts.length) throw new Error(`no mesh parts for unit type ${typeId}`);
  const mesh = staticParts[0].mesh;
  const cap = Math.max(activeCount, gpuCap, 1);
  const matrices = new Float32Array(cap * 16);
  const colors = new Float32Array(cap * 4);
  const partWhite = new Float32Array(cap * 4);
  fillRgbaWhite(colors, 0, cap);
  fillRgbaWhite(partWhite, 0, cap);
  for (const part of staticParts) {
    setThinInstances(part.mesh, matrices, cap);
    if (activeCount < cap) setThinInstanceCount(part.mesh, activeCount);
    setThinInstanceColors(part.mesh, part.isTeamColor ? colors : partWhite);
  }
  return {
    mesh,
    matrices,
    colors,
    partWhiteColors: partWhite,
    staticParts,
    baseSize: 1,
    entityIds: [],
    gpuCapacity: cap,
    mappedSize: 0,
    meshLift: UNIT_MESH_LIFT[typeId] ?? 0,
    fxSockets: mesh.fxSockets ?? [],
  };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {number} capacity
 * @param {{ types?: Int8Array | Uint8Array | number[], owners?: Uint8Array | number[], gpuCapacity?: number, field?: object | null, onAnimLoadProgress?: (done: number, total: number) => void, msaaSamples?: 1 | 4 }} [opts]
 */
function normalizeOwnerSkins(raw) {
  /** @type {Record<string, Record<number, string>>} */
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [owner, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      const skins = selectedSkins([value], {});
      if (Object.keys(skins).length) out[owner] = skins;
      continue;
    }
    const skins = sanitizeSkins(value);
    if (Object.keys(skins).length) out[owner] = skins;
  }
  return out;
}

export async function createRenderer(canvas, capacity, opts = {}) {
  const bootT0 = performance.now();
  const bootDebug = new URLSearchParams(location.search).get('debug') === 'boot';
  const bootLog = (label) => {
    if (!bootDebug) return;
    console.info(`[boot] ${label} +${(performance.now() - bootT0).toFixed(0)}ms`);
  };
  /** Yield a painted frame so sequential GLB / pipeline work cannot pin the tab. */
  function afterPaint() {
    return new Promise((resolve) => {
      const raf = globalThis.requestAnimationFrame ?? ((cb) => setTimeout(cb, 16));
      raf(() => setTimeout(resolve, 0));
    });
  }
  const types = opts.types;
  const gpuCapacity = opts.gpuCapacity ?? capacity;
  const preallocKoth = gpuCapacity > capacity;
  /** @type {Record<number | string, Record<number, string>>} */
  let ownerSkins = normalizeOwnerSkins(opts.ownerSkins ?? opts.ownerPacks);
  let localPlayerId = opts.localPlayerId ?? -1;
  /** @type {Record<string, string>} */
  let localBuildingSkins = opts.buildingSkins ?? {};
  /** @type {{ type: string, x: number, z: number, yaw?: number, owner?: number, built?: number }[]} */
  let lastBuildingList = [];

  function packForOwnerType(owner, typeId) {
    const skins = ownerSkins[owner] ?? ownerSkins[String(owner)];
    return packForUnit(skins, typeId);
  }

  function packForOwnerBuilding(owner, buildingId) {
    if ((owner | 0) !== (localPlayerId | 0)) return null;
    return packForBuilding(localBuildingSkins, buildingId);
  }

  function resolveBuildingUrl(typeId, owner) {
    return resolveBuildingModelUrl(typeId, packForOwnerBuilding(owner, typeId));
  }
  // Lite only honors 1 (off) vs 4 (4× MSAA); sample count is fixed on the
  // swapchain at construction - the settings toggle persists and reloads.
  const msaaSamples = opts.msaaSamples === 4 ? 4 : 1;
  const engine = await createEngine(canvas, { msaaSamples });
  bootLog('engine');
  // Tree/rock bakes start before the terrain sheets. createTerrainFromField
  // holds the first reveal until those meshes are instanced.
  if (opts.field) primeFieldAssets(engine);
  const scene = createSceneContext(engine);
  const buildingMenuFontPromise = loadFont(assetUrl('/assets/fonts/Roboto-Regular.ttf')).catch((err) => {
    console.warn('Building menu labels disabled: Roboto font failed to load.', err);
    return null;
  });
  const tableHalfF = opts.field ? worldHalfFFromField(opts.field) : WORLD_HALF_F;
  const tableHalfZF = opts.field ? worldHalfZFFromField(opts.field) : tableHalfF;
  const cameraExt = resolveCameraExtents(tableHalfF, tableHalfZF, opts.field?.cameraHalfF);
  const cameraSpan = Math.max(cameraExt.x, cameraExt.z);

  const camera = createArcRotateCamera(-Math.PI / 2.1, Math.PI / 3.2, cameraSpan * 1.55, {
    x: 0,
    y: 0,
    z: 0,
  });
  // Lite calls Babylon's maxZ equivalent `farPlane`. The default 1000 clips
  // the environment ring and even parts of the board at wide zoom levels.
  camera.farPlane = 40000;
  scene.camera = camera;
  // Cascades are fitted to scene.camera, and the cascade index is taken from
  // that same view (see the fitView patch in build-lite). In the headset this
  // stand-in sits on the head with a frustum wide enough for both eyes. Its
  // fov, near plane and shadow distance must hold still while the head does:
  // any change resizes the cascades and every shadow on the board swims.
  const XR_FIT_NEAR = 0.25;
  const xrShadowWorld = new Float32Array(16);
  let xrShadowVer = 1;
  const xrFit = {
    fov: camera.fov,
    nearPlane: XR_FIT_NEAR,
    farPlane: camera.farPlane,
    _cover: 0,
    get worldMatrix() {
      return xrShadowWorld;
    },
    get worldMatrixVersion() {
      return xrShadowVer;
    },
    _viewCache: new Float32Array(16),
    _projCache: new Float32Array(16),
    _vpCache: new Float32Array(16),
    _viewVer: -1,
    _projVer: -1,
    _vpVer: -1,
    _projAspect: -1,
  };
  // Screen HUD is placed by unprojecting canvas pixels. In the headset that
  // projection has to be the head, or the panels stay where the desktop
  // camera was. Control pads use hudPoint. Corner chrome uses chromePoint
  // and sits on the view oval. Command menus use menuPoint: the same
  // rectangle as the monitor, scaled into the comfortable field of view.
  const xrHudWorld = new Float32Array(16);
  let xrHudVer = 1;
  let xrHudEyeVer = -1;
  const xrHudCam = {
    fov: camera.fov,
    nearPlane: camera.nearPlane,
    farPlane: camera.farPlane,
    get worldMatrix() {
      return xrHudWorld;
    },
    get worldMatrixVersion() {
      return xrHudVer;
    },
    _viewCache: new Float32Array(16),
    _projCache: new Float32Array(16),
    _vpCache: new Float32Array(16),
    _viewVer: -1,
    _projVer: -1,
    _vpVer: -1,
    _projAspect: -1,
  };
  const xrFloatingHudWorld = new Float32Array(16);
  let xrFloatingHudVer = 1;
  let xrFloatingHudEyeVer = -1;
  const xrFloatingHudCam = {
    fov: camera.fov,
    nearPlane: camera.nearPlane,
    farPlane: camera.farPlane,
    get worldMatrix() {
      return xrFloatingHudWorld;
    },
    get worldMatrixVersion() {
      return xrFloatingHudVer;
    },
    _viewCache: new Float32Array(16),
    _projCache: new Float32Array(16),
    _vpCache: new Float32Array(16),
    _viewVer: -1,
    _projVer: -1,
    _vpVer: -1,
    _projAspect: -1,
  };
  function poseXrShadowCamera() {
    const xr = xrEye();
    if (!xr) return;
    xrShadowWorld.set(xr.worldMatrix);
    const target = scene.surface?.scRT;
    const w = target?._width || canvas.width || 1;
    const h = target?._height || canvas.height || 1;
    const fov = xrFitFov(w / h);
    if (xrFit.fov !== fov) xrFit.fov = fov;
    xrFit.farPlane = camera.farPlane;
    const height = xrViewRadius(xr);
    const half = fieldSnap
      ? Math.max(worldHalfFFromField(fieldSnap), worldHalfZFFromField(fieldSnap))
      : Math.max(tableHalfF, tableHalfZF);
    xrFit._cover = xrShadowCover(
      height,
      Math.max(half * 2.75, 80),
      xrFit._cover,
    );
    xrShadowVer += 1;
    xrFit._viewVer = -1;
    xrFit._vpVer = -1;
    xrFit._projVer = -1;
  }
  // Camera input is owned by cameraController (v1 mouse/keyboard). Do not attachControl -
  // Lite would still register wheel/touch handlers that fight our hub.
  const cameraController = createCameraController(camera, canvas, {
    worldHalfF: cameraExt.x,
    worldHalfZF: cameraExt.z,
  });

  const celestial = createCelestialRig(scene, { worldHalfF: Math.max(tableHalfF, tableHalfZF) });
  const sun = celestial.shadowLight;
  const sky = celestial.fillLight;
  let skyBaseIntensity = celestial.fillBaseIntensity;

  // CSM: fits cascades from thin-instance world AABBs + camera (ESM only fits
  // mesh.world × local bounds, so board-scale TI units vanish or become ~2 texels).
  // Keep worldSpaceBias tiny - unit height is ~1–2; 0.15+ eats character contact shadows.
  // Note: Lite keeps darkness / worldSpaceBias on an internal csmCfg, not sg._config.
  // Map size is fixed at construction (the depth texture is allocated here,
  // with no dispose). Changing quality tiers needs a reload - see settings.
  // shadowMaxZ is not: syncShadowCoverage updates it when the board or zoom changes.
  const shadowQuality = opts.shadowQuality ?? {};
  const shadowOpts = {
    mapSize: shadowQuality.mapSize ?? 2048,
    numCascades: shadowQuality.numCascades ?? 4,
    // 0.5 keeps texels on the far ground. 0.85 parked sunny-side shadows
    // (they fall away from the camera) in one coarse last cascade.
    lambda: 0.5,
    cascadeBlendPercentage: 0.08,
    stabilizeCascades: true,
    shadowMaxZ: Math.max(tableHalfF, tableHalfZF) * 2.75,
    // Far plane stays on the camera frustum. Lite otherwise clamps it to the
    // caster bounds, which clips the cast shadow on the ground (build-lite).
    worldSpaceBias: 0.02,
    // 0 = black in shadow, 1 = no shadow (PCF mixes darkness→1 by lit factor).
    // Sun term only - fill and grass emissive stay up, so this has to be low
    // or a sunny-side shadow disappears into the lawn.
    darkness: 0.05,
    frustumEdgeFalloff: 0.04,
    // Redraw when the camera, the light, or a caster buffer actually changes.
    // Forcing it every frame refits the cascades on the opening scene too.
    // Unit poses still dirty the caster buffer every frame. Trees and buildings
    // are a second depth atlas and are not cleared by that.
    forceRefreshEveryFrame: false,
  };
  const shadowGen = createCsmDirectionalShadowGenerator(engine, sun, shadowOpts);
  sun.shadowGenerator = shadowGen;
  // Always boots enabled so receivers register with shadow sampling compiled in
  // (see markShadowReceivers before applyShadowState). Callers wanting shadows
  // off apply setShadowsEnabled(false) after start().
  let shadowsEnabled = true;
  /** Socket fire / ground fire / particles / aura sparkles - settings slider + F key. */
  const DEFAULT_FX_QUALITY = {
    hardMax: 65536,
    initial: 8192,
    unitFxIntervalMs: 80,
    groundFireIntervalMs: 55,
    sparkleIntervalMs: 70,
    emitChance: 1,
    distance: 360,
    cullRangeScale: 1,
    socketFire: true,
  };
  let fxMode = opts.fxMode ?? 3;
  let lastNonZeroFxMode = fxMode > 0 ? fxMode : 3;
  let fxQuality = { ...DEFAULT_FX_QUALITY, ...(opts.fxQuality || {}) };
  let lastNonZeroFxQuality = { ...fxQuality };
  let fxEnabled = fxMode !== 0;
  let unitFxIntervalMs = fxQuality.unitFxIntervalMs;
  let groundFireIntervalMs = fxQuality.groundFireIntervalMs;
  let fxEmitChance = fxQuality.emitChance;
  let fxDistanceSq =
    fxQuality.distance > 0 ? fxQuality.distance * fxQuality.distance : 0;
  let socketFireEnabled = fxMode !== 0 && !!fxQuality.socketFire;
  /**
   * Per-style cadences (not one global pulse). Classic recipe:
   * fire = steady rate-over-time, smoke = slow puffs, sparkle = one star
   * dripped on a golden-ratio phase so staffs don't burst in lockstep.
   * unitFxIntervalMs remains a quality scale factor (~1 at default 80).
   */
  const SOCKET_FX_CADENCE = {
    fire: 70,
    smoke: 240,
    sparkle: 52,
  };
  let socketFireElapsed = Math.random() * SOCKET_FX_CADENCE.fire;
  let socketSmokeElapsed = Math.random() * SOCKET_FX_CADENCE.smoke;
  let groundFireElapsed = 0;
  /** VAT clock advance - A/B with V key. */
  let vatEnabled = true;
  /** Unit meshes + pose loop - A/B with U key. */
  let unitsEnabled = true;
  /** When true, FX / trail / lightning clocks freeze (sim pause). */
  let fxPaused = false;
  /** Stable list so shadow task state is not rebuilt every flush. */
  let shadowCasterList = [];
  /** Cached topology; live batch counts/visibility are still filtered per flush. */
  let shadowCasterEntries = [];
  let shadowCasterBookkeepingDirty = true;
  let shadowBookkeepingPasses = 0;
  const SHADOW_BOOKKEEPING_SAFETY_PASSES = 300;
  // Tiny hidden caster used while shadows are "off". Keeps CSM passes non-empty
  // (empty [] still records depth-only passes that crash billboards) without
  // detaching the generator (that poisoned near cascades on re-enable).
  const shadowOffCasterMat = createStandardMaterial();
  shadowOffCasterMat.diffuseColor = [0, 0, 0];
  const shadowOffCaster = createSphere(engine, { diameter: 0.05, segments: 4 });
  shadowOffCaster.name = 'shadow-off-caster';
  shadowOffCaster.material = shadowOffCasterMat;
  shadowOffCaster.visible = false;
  // Stay a shadow receiver forever. Lite compiles standard-material shadow
  // sampling only if the build includes a receiver. Map swaps drop the old
  // grass before the new grass exists; this hidden sphere keeps that compile on.
  shadowOffCaster.receiveShadows = true;
  shadowOffCaster.position.y = -1000;
  addToScene(scene, shadowOffCaster);
  const SHADOW_CASTERS_OFF = [shadowOffCaster];

  /** @type {{ meshes: object[], update?: (camera: object, deltaMs: number) => void, applyTreeUpdates?: Function, dispose: () => void } | null} */
  let terrain = null;
  /** Serializes setField + drops stale rebuilds (match start / seed change). */
  let fieldGen = 0;
  /** @type {AbortController | null} */
  let fieldAbort = null;
  let setFieldChain = Promise.resolve();
  /** @type {{ setVisible: (on: boolean) => void, dispose: () => void } | null} */
  let tileGrid = null;
  let tileGridVisible = false;
  /** Occupancy fills lag behind field while grid is hidden; refresh on show. */
  let tileGridOccupancyDirty = false;
  /** O-key screenshot chrome - HUD / collars / grids off, world stays. */
  let screenshotHudHidden = false;
  /** @type {{ hide: () => void, showCanvasRect: Function, showCanvasPath?: Function }} */
  let selectionBoxOverlay = { hide() {}, showCanvasRect() {} };
  /** @type {{ x0: number, y0: number, x1: number, y1: number } | null} */
  let selectionBoxClient = null;
  /** @type {{ x: number, y: number }[] | null} */
  let selectionPathClient = null;
  /** @type {{ x: number, z: number, radius: number, owner?: number }[] | { x: number, z: number, radius: number, owner?: number } | null} */
  let lastWorkRadiusSpec = null;
  /** @type {{ x0: number, z0: number, x1: number, z1: number }[] | null} */
  let lastWorkRadiusLinks = null;
  /** @type {unknown} */
  let lastBuildingHighlight = null;
  /** @type {{ setFocus: Function, dispose: () => void } | null} */
  let placementGrid = null;
  /** @type {{ setFocus: Function, dispose: () => void } | null} */
  let placementPivot = null;
  /** @type {{ type: string, x: number, z: number, valid?: boolean } | null} */
  let placementFocus = null;
  /** @type {{ x: number, z: number, y?: number, valid?: boolean } | null} */
  let lastSceneConfirm = null;
  /** @type {any} */
  let sceneConfirm = {
    set() {},
    update() {},
    pick() { return false; },
    clear() {},
    registerLabels() {},
    disposeLabels() {},
    ensureText() {},
  };
  /** @type {{ set: Function, update: Function, clear: Function, get: Function }} */
  let gamepadCursor = {
    set() {},
    update() {},
    clear() {},
    get() { return null; },
  };
  let padCursorFollow = false;
  let padCursorOx = 0;
  let padCursorOy = 0;
  let padCursorBrushPx = 0;
  /** @type {{ x: number, y: number, z: number } | null} */
  let lastGamepadCursor = null;
  let selectionPathHideCursor = true;
  /** @type {{ x: number, y: number } | null} */
  let selectionPathTip = null;
  let ground = null;
  /** @type {object | null} */
  let fieldSnap = opts.field ?? null;
  function allowContinuousFx() {
    return fxEmitChance >= 1 || Math.random() < fxEmitChance;
  }

  /** Planks fly off a broken door, then nothing is left in the opening. */
  function emitDoorBreak(x, z) {
    const y0 = groundYAt(x, z);
    for (let n = 0; n < 12; n++) {
      const ang = Math.random() * Math.PI * 2;
      const speed = 2.4 + Math.random() * 5;
      const tall = 0.55 + Math.random() * 0.85;
      particles.emit({
        hard: true,
        blend: 'alpha',
        position: [
          x + Math.cos(ang) * 0.25,
          y0 + 0.35 + Math.random() * 2.4,
          z + Math.sin(ang) * 0.25,
        ],
        velocity: [
          Math.cos(ang) * speed,
          2.2 + Math.random() * 4.2,
          Math.sin(ang) * speed,
        ],
        gravity: [0, -18, 0],
        drag: 0.55,
        color: [
          0.42 + Math.random() * 0.22,
          0.22 + Math.random() * 0.1,
          0.1,
          1,
        ],
        lifetime: 0.65 + Math.random() * 0.4,
        startSize: [0.16 + Math.random() * 0.2, tall],
        endSize: [0.06, tall * 0.35],
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 9,
        killY: y0 - 0.15,
      });
    }
    particles.emit({
      ...puffSprite(0.5),
      position: [x, y0 + 1.1, z],
      velocity: [0, 1.4, 0],
      gravity: [0, -3, 0],
      color: [0.5, 0.38, 0.24, 0.4],
      lifetime: 0.35,
      startSize: 1.8,
      endSize: 3.2,
      drag: 1.4,
    });
  }

  /** v1 fire/smoke: explosion.png sprite + random spin. */
  function puffSprite(spin = 1.4) {
    return {
      sprite: 'puff',
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * spin,
    };
  }

  // Must exist before `await createTerrainFromField` - cached tree/rock GLBs can
  // fire onModelMesh as a microtask before the later shadow-setup consts run.
  /** Meshes already queued/deferred at least once (avoid re-defer on every place()). */
  const shadowCasterNoted = new WeakSet();
  /** @type {object[]} */
  const pendingShadowNotes = [];
  let shadowNotesReady = false;

  function sceneryOpts() {
    return {
      // 3D trees/rocks pop in after Phase A register - fold them into CSM.
      onModelMesh(mesh) {
        if (!mesh) return;
        mesh.receiveShadows = shadowsEnabled && !isBackdropMesh(mesh) && !mesh._skipShadowReceive;
        noteShadowMesh(mesh);
      },
    };
  }

  function terrainYAt(x, z) {
    return fieldSnap ? surfaceHeightAt(fieldSnap, x, z) : 0;
  }

  /** Agora pads currently drawn - walk Y follows this list, not fog-hidden ones. */
  let agoraWalkPads = [];

  function syncAgoraWalk(list) {
    agoraWalkPads = agoraWalkPadsFromList(list, terrainYAt);
  }

  function groundYAt(x, z) {
    return agoraWalkYAt(agoraWalkPads, x, z, terrainYAt(x, z));
  }

  function cameraEyePos() {
    const xr = xrEye();
    if (xr) return xr;
    const wm = camera.worldMatrix;
    if (wm && Number.isFinite(wm[12])) return { x: wm[12], y: wm[13], z: wm[14] };
    const p = camera.position;
    return { x: p?.x ?? 0, y: p?.y ?? 0, z: p?.z ?? 0 };
  }

  /** Head height over the ground below it. The headset stands in for the
   *  desktop zoom with this, the same distance the shadow range follows. */
  function xrViewRadius(xr) {
    return Math.max(1, xr.y - groundYAt(xr.x, xr.z));
  }

  /** Distance that drives unit size: orbit radius on the desktop, head height in XR. */
  function viewDistance() {
    const xr = xrEye();
    if (xr) return xrViewRadius(xr);
    return camera?.radius;
  }

  /** Orbit camera on the desktop. In XR, the same readers see the headset:
   *  position, worldMatrix, and radius (head height over the ground). */
  function viewCamera() {
    const xr = xrEye();
    if (!xr) return camera;
    const radius = xrViewRadius(xr);
    return {
      worldMatrix: xr.worldMatrix,
      position: xr,
      radius,
      lowerRadiusLimit: camera.lowerRadiusLimit,
      upperRadiusLimit: camera.upperRadiusLimit,
      nearPlane: camera.nearPlane,
      farPlane: camera.farPlane,
    };
  }

  /** Camera-locked HUD uses exact orientation with a tiny capped translation drift. */
  function hudViewCamera() {
    const hud = xrHudEye();
    if (!hud) return camera;
    const exact = xrEye() ?? hud;
    return {
      worldMatrix: hud.worldMatrix,
      position: hud,
      radius: xrViewRadius(exact),
      lowerRadiusLimit: camera.lowerRadiusLimit,
      upperRadiusLimit: camera.upperRadiusLimit,
      nearPlane: camera.nearPlane,
      farPlane: camera.farPlane,
    };
  }

  /** Authored size at min radius; grows with orbit zoom (visual only). */
  let zoomKeyR = NaN;
  let zoomKeyMin = NaN;
  let zoomKeyMax = NaN;
  let zoomInfantry = 1;
  let zoomVehicle = 1;
  function currentUnitZoomScale(def) {
    const r = viewDistance();
    if (!Number.isFinite(r)) return 1;
    const minR = camera.lowerRadiusLimit ?? 50;
    const maxR = camera.upperRadiusLimit ?? r;
    if (r !== zoomKeyR || minR !== zoomKeyMin || maxR !== zoomKeyMax) {
      zoomKeyR = r;
      zoomKeyMin = minR;
      zoomKeyMax = maxR;
      const n = cameraZoomNormalized(r, minR, maxR);
      zoomInfantry = MODEL_BASE_SCALE * unitZoomScale(n, UNIT_ZOOM_SCALE_MAX);
      zoomVehicle = MODEL_BASE_SCALE * unitZoomScale(n, VEHICLE_ZOOM_SCALE_MAX);
    }
    return unitZoomScaleMaxForDef(def) === VEHICLE_ZOOM_SCALE_MAX ? zoomVehicle : zoomInfantry;
  }

  function rebuildTileGrid(snap) {
    tileGrid?.dispose?.();
    placementGrid?.dispose?.();
    placementPivot?.dispose?.();
    tileGrid = null;
    placementGrid = null;
    placementPivot = null;
    tileGridOccupancyDirty = false;
    if (!snap) return;
    tileGrid = createTileGridOverlay(engine, scene, snap);
    // Apply current toggle after rebuild (mesh starts hidden / off-scene).
    tileGrid.setVisible(tileGridVisible);
    placementGrid = createPlacementGridOverlay(engine, scene);
    placementPivot = createPlacementPivotOverlay(engine, scene, groundYAt);
    syncPlacementGrid();
  }

  function syncPlacementPivot() {
    if (!placementPivot) return;
    if (screenshotHudHidden || tileGridVisible || !placementFocus || !fieldSnap) {
      placementPivot.setFocus(null);
      return;
    }
    placementPivot.setFocus(placementFocus);
  }

  /** Refresh blocked/slow fills from the live field (trees, buildings, etc.). */
  function refreshTileGridOccupancy() {
    if (!tileGrid || !fieldSnap) return;
    tileGrid.refreshOccupancy?.(fieldSnap);
    tileGridOccupancyDirty = false;
  }

  /** Local G-grid around the placement ghost. Hidden while the full G overlay is on. */
  function syncPlacementGrid() {
    if (!placementGrid) return;
    if (screenshotHudHidden || tileGridVisible || !placementFocus || !fieldSnap) {
      placementGrid.setFocus(null);
      return;
    }
    placementGrid.setFocus(fieldSnap, placementFocus);
    syncPlacementPivot();
  }

  function applyWorkRadiusSpec(spec, links) {
    if (!spec) {
      workRadiusRings.clear();
      return;
    }
    const list = Array.isArray(spec) ? spec : [spec];
    workRadiusRings.sync(list, links);
  }

  function hideScreenshotHudChrome() {
    buildingRadial.hide();
    actionRadial.hide();
    selectionHud.clear();
    controlGroupHud.clear();
    healthBars.begin();
    healthBars.end();
    workRadiusRings.clear();
    objectiveRings.clear();
    agoraCaptureRings.clear();
    tileGrid?.setVisible(false);
    placementGrid?.setFocus(null);
    placementPivot?.setFocus(null);
    sceneConfirm.clear?.();
    gamepadCursor.clear?.();
    for (const mesh of selRingParts) mesh.visible = false;
    if (orderMarker) orderMarker.visible = false;
    buildingProps.setSelectionHighlight?.(null);
    pickHitboxes.clear();
  }

  function restoreScreenshotHudChrome() {
    applyWorkRadiusSpec(lastWorkRadiusSpec, lastWorkRadiusLinks);
    if (lastObjectiveRingSpec) objectiveRings.sync(lastObjectiveRingSpec);
    buildingProps.setSelectionHighlight?.(lastBuildingHighlight);
    if (tileGridVisible && tileGridOccupancyDirty) refreshTileGridOccupancy();
    tileGrid?.setVisible(tileGridVisible);
    syncPlacementGrid();
    applySceneConfirm(lastSceneConfirm);
    applyUnitMeshVisibility();
  }

  /** Unit templates wait on this so 3D trees/rocks win the first pop-in. */
  let sceneryModelsReady = Promise.resolve();
  if (opts.field) {
    terrain = await createTerrainFromField(engine, scene, opts.field, camera, sceneryOpts());
    sceneryModelsReady = terrain.modelsReady ?? Promise.resolve();
    rebuildTileGrid(opts.field);
  } else {
    const groundMat = createStandardMaterial();
    groundMat.diffuseColor = [0.18, 0.28, 0.16];
    ground = createGround(engine, { width: tableHalfF * 2, height: tableHalfF * 2 });
    ground.material = groundMat;
    addToScene(scene, ground);
  }

  let entitySlot = new Int32Array(Math.max(capacity, gpuCapacity));
  entitySlot.fill(-1);
  /** Per-entity batch map key (VAT shards use `${typeId}#${shard}`). */
  /** @type {(string | number | null)[]} */
  const entityBatchKey = new Array(entitySlot.length).fill(null);
  /** Entities deliberately left out of the batches by mapEntitySlots (faded corpses). */
  let entityRetired = new Uint8Array(entitySlot.length);
  let retiredEntities = 0;

  function ensureEntityCapacity(needed) {
    const n = Math.max(0, needed | 0);
    if (n <= entitySlot.length) return;
    const nextLen = capacityFor(n, { initial: entitySlot.length });
    const next = new Int32Array(nextLen);
    next.fill(-1);
    next.set(entitySlot);
    entitySlot = next;
    const nextRetired = new Uint8Array(nextLen);
    nextRetired.set(entityRetired);
    entityRetired = nextRetired;
    while (entityBatchKey.length < nextLen) entityBatchKey.push(null);
  }
  const UNIT_PING_MS = 280;
  const UNIT_PING_PULSES = 0.5;
  const UNIT_PING_PEAK = 1.35;
  /** @type {Map<number, { started: number, r: number, g: number, b: number, a: number }>} */
  const unitPings = new Map();

  /** @type {Map<string | number, object>} */
  const typeBatches = new Map();
  /** Mesh → batch for GPU unit picking (static + VAT parts). */
  const unitPickMeshes = new Map();
  const vatInstanceCap = maxVatInstancesPerBatch(engine);

  function batchKey(typeId, owner = 0) {
    return `${typeId}:${owner | 0}`;
  }

  function vatShardKey(typeId, shard) {
    return `${typeId}#${shard}`;
  }

  function chunkIds(ids, maxPer) {
    const out = [];
    for (let i = 0; i < ids.length; i += maxPer) out.push(ids.slice(i, i + maxPer));
    return out.length ? out : [[]];
  }

  async function addVatShards(typeId, entityIds, owner = 0) {
    const base = batchKey(typeId, owner);
    const chunks = chunkIds(entityIds, vatInstanceCap);
    for (let shard = 0; shard < chunks.length; shard++) {
      const slice = chunks[shard];
      const key = chunks.length === 1 ? base : vatShardKey(base, shard);
      const gpuCap = capacityFor(slice.length, { initial: UNIT_BATCH_INITIAL });
      const batch = await createTypeBatch(engine, typeId, slice.length, gpuCap, packForOwnerType(owner, typeId));
      batch.entityIds = slice;
      batch.mappedSize = slice.length;
      batch.vatShard = shard;
      batch.vatShardBase = base;
      if (batch.vatContainer) addToScene(scene, batch.vatContainer);
      else if (batch.vatRoot) addToScene(scene, batch.vatRoot);
      else for (const mesh of vatPartMeshes(batch)) addToScene(scene, mesh);
      noteBatchMeshesForShadow(batch);
      refineVatFootLift(batch);
      typeBatches.set(key, batch);
      registerUnitPickBatch(unitPickMeshes, batch);
      for (let s = 0; s < slice.length; s++) {
        entitySlot[slice[s]] = s;
        entityBatchKey[slice[s]] = key;
      }
      opts.onAnimLoadProgress?.(shard + 1, chunks.length);
    }
    return chunks.length;
  }

  /** After addToScene - soles sit near instance Y (VAT×mesh.world cancels armature). */
  function refineVatFootLift(batch) {
    if (!batch?.vatParts?.length) return;
    // Do NOT subtract mesh.worldY*scale - that double-counts and buries units.
    batch.vatFootLift = 0.08;
  }

  // Progressive boot: unit templates load in Phase B / on demand - not before first paint.
  bootLog('terrain ready');

  /** @type {Map<string, Promise<void>>} */
  const batchEnsureInflight = new Map();
  let lastMapCount = 0;
  /** @type {Int8Array | Uint8Array | number[] | null} */
  let lastMapTypes = null;
  /** @type {Uint8Array | number[] | null} */
  let lastMapOwners = null;
  /** @type {Uint8Array | number[] | null} */
  let lastMapDrawable = null;
  let firstUnitLogged = false;
  let poseResyncGeneration = 0;
  let lastConsumedPoseResync = 0;

  async function createAndRegisterStaticBatch(typeId, entityIds, owner) {
    const batchSize = entityIds.length;
    const gpuCap = capacityFor(Math.max(batchSize, 1), { initial: UNIT_BATCH_INITIAL });
    const batch = await createTypeBatch(engine, typeId, Math.max(batchSize, 1), gpuCap, packForOwnerType(owner, typeId));
    const key = batchKey(typeId, owner);
    batch.entityIds = entityIds;
    batch.mappedSize = batchSize;
    if (preallocKoth) {
      for (const mesh of vatPartMeshes(batch)) setThinInstanceCount(mesh, gpuCap);
      for (let s = batchSize; s < gpuCap; s++) {
        const o = s * 16;
        for (let k = 0; k < 16; k++) batch.matrices[o + k] = 0;
      }
    }
    for (const partMesh of vatPartMeshes(batch)) addToScene(scene, partMesh);
    noteBatchMeshesForShadow(batch);
    typeBatches.set(key, batch);
    registerUnitPickBatch(unitPickMeshes, batch);
    for (let s = 0; s < entityIds.length; s++) {
      entitySlot[entityIds[s]] = s;
      entityBatchKey[entityIds[s]] = key;
    }
    return batch;
  }

  /**
   * Lazy unit batches. Skinned GLBs with clips take VAT; rigid meshes stay static.
   * @param {number} typeId
   * @param {number} owner
   * @param {number[]} entityIds
   */
  function ensureTypeOwnerBatch(typeId, owner, entityIds) {
    const base = batchKey(typeId, owner);
    if (typeBatches.has(base) || typeBatches.has(vatShardKey(base, 0))) {
      return batchEnsureInflight.get(base) ?? Promise.resolve();
    }
    let pending = batchEnsureInflight.get(base);
    if (pending) return pending;
    pending = (async () => {
      try {
        const vatDef = await resolveBatchVatDef(typeId, packForOwnerType(owner, typeId));
        if (vatDef) {
          try {
            await addVatShards(typeId, entityIds, owner);
          } catch (err) {
            if (isVatUnitType(typeId)) throw err;
            console.warn(`[vat] unit type ${typeId} clips failed, static mesh`, err);
            await createAndRegisterStaticBatch(typeId, entityIds, owner);
          }
        } else if (hasUnitModel(typeId)) {
          await createAndRegisterStaticBatch(typeId, entityIds, owner);
        }
        if (!firstUnitLogged && typeBatches.size > 0) {
          firstUnitLogged = true;
          bootLog('first unit template');
        }
        opts.onAnimLoadProgress?.(typeBatches.size, typeBatches.size);
        if (lastMapTypes) {
          mapEntitySlots(lastMapCount, lastMapTypes, lastMapOwners, lastMapDrawable);
          // New slots need a full pose rewrite - mark dirty + ask main to drop pose cache.
          for (const batch of typeBatches.values()) {
            for (const mesh of vatPartMeshes(batch)) {
              const n = mesh.thinInstances?.count ?? 0;
              if (n > 0) flushThinInstances(mesh);
            }
            flushVatParams(batch);
          }
          poseResyncGeneration++;
          flushAllBatches();
        }
      } catch (err) {
        console.warn(`[boot] unit type ${typeId} owner ${owner} failed`, err);
      } finally {
        batchEnsureInflight.delete(base);
      }
    })();
    batchEnsureInflight.set(base, pending);
    return pending;
  }

  /** @returns {Promise<void>} */
  function scheduleBatchesForTypes(count, typesArr, ownersArr) {
    if (!typesArr || count <= 0) return Promise.resolve();
    /** @type {Map<string, number[]>} */
    const groups = new Map();
    for (let i = 0; i < count; i++) {
      const typeId = Number(typesArr[i]);
      const owner = ownersArr ? Number(ownersArr[i]) : 0;
      if (!isVatUnitType(typeId) && !hasUnitModel(typeId)) continue;
      const key = batchKey(typeId, owner);
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(i);
    }
    // Brigand reuses villager VAT but needs its own batch for torch sockets.
    for (const key of [...groups.keys()]) {
      const colon = key.lastIndexOf(':');
      const typeId = Number(key.slice(0, colon));
      if (typeId !== UNIT.VILLAGER) continue;
      const owner = Number(key.slice(colon + 1));
      const brigKey = batchKey(UNIT.BRIGAND, owner);
      if (!groups.has(brigKey)) groups.set(brigKey, []);
    }
    // Champion is a separate mesh. Warm it with the warrior so the fifth kill
    // can swap batches without waiting on a GLB load.
    for (const key of [...groups.keys()]) {
      const colon = key.lastIndexOf(':');
      const typeId = Number(key.slice(0, colon));
      if (typeId !== UNIT.WARRIOR) continue;
      const owner = Number(key.slice(colon + 1));
      const champKey = batchKey(UNIT.CHAMPION, owner);
      if (!groups.has(champKey)) groups.set(champKey, []);
    }
    // Start ensures only after scenery - building the job list must not call
    // ensureTypeOwnerBatch early (that raced past the gate).
    return sceneryModelsReady.then(async () => {
      for (const [key, entityIds] of groups) {
        const colon = key.lastIndexOf(':');
        const typeId = Number(key.slice(0, colon));
        const owner = Number(key.slice(colon + 1));
        await ensureTypeOwnerBatch(typeId, owner, entityIds);
        await afterPaint();
      }
    });
  }

  const BASE_DIAMETER = 6;
  let fallback = null;
  const fallbackCap = Math.max(gpuCapacity, capacity, 1);
  {
    // Always keep a cheap sphere fallback for unknown / still-loading types.
    const mesh = createSphere(engine, { diameter: BASE_DIAMETER, segments: capacity > 500 ? 6 : 10 });
    const material = createStandardMaterial();
    material.diffuseColor = [1, 1, 1];
    mesh.material = material;
    const { matrices, colors, gpuCapacity: cap } = initThinInstances(mesh, 0, fallbackCap);
    addToScene(scene, mesh);
    fallback = {
      mesh,
      matrices,
      colors,
      baseSize: BASE_DIAMETER,
      entityIds: [],
      gpuCapacity: cap,
      mappedSize: 0,
    };
    registerUnitPickBatch(unitPickMeshes, fallback);
  }

  const RING_DIAM = 1;
  const RING_H = 0.12;
  let ringCap = Math.max(capacity, gpuCapacity, 1);
  // Draw count covers the highest visible collar only. Matching entity count
  // submitted a zero-scale collar per unit for the whole match.
  let selRingLiveCount = 0;
  let ringShown = new Uint8Array(ringCap);
  /** @type {object[]} */
  let selRingParts = [];
  let useCollar = false;
  /** Authored band RGBA per collar part (idle tint). Empty for fallback disc. */
  /** @type {number[][]} */
  let collarBandColors = [];
  // Phase A: cheap disc now; collar GLB upgrades in Phase B.
  {
    const selRing = createCylinder(engine, { diameter: RING_DIAM, height: RING_H, tessellation: 24 });
    const ringMat = createStandardMaterial();
    ringMat.diffuseColor = [0, 1, 1];
    ringMat.emissiveColor = [0, 0.5, 0.5];
    ringMat.alpha = 0.9;
    selRing.material = ringMat;
    selRingParts = [selRing];
    collarBandColors = [];
  }
  let ringMatrices = new Float32Array(ringCap * 16);
  /** One color buffer per part - idle needs different band colors per draw. */
  const ringColorBufs = selRingParts.map(() => new Float32Array(ringCap * 4));

  function ringTintForPart(partIndex, mode) {
    if (useCollar && mode === 'white') {
      return collarBandColors[partIndex] ?? RING_TINT.white;
    }
    if (!useCollar && mode === 'white') return RING_TINT.cyan;
    return RING_TINT[mode] ?? RING_TINT.white;
  }

  function writeSelRingColors(count, mode = 'white') {
    for (let p = 0; p < ringColorBufs.length; p++) {
      const c = ringTintForPart(p, mode);
      const colors = ringColorBufs[p];
      for (let i = 0; i < count; i++) writeRgbaAt(colors, i, c);
    }
  }

  function writeSelRingColorAt(i, mode = 'white') {
    for (let p = 0; p < ringColorBufs.length; p++) {
      writeRgbaAt(ringColorBufs[p], i, ringTintForPart(p, mode));
    }
    ringColorsDirty = true;
  }

  writeSelRingColors(ringCap, useCollar ? 'white' : 'cyan');
  let ringColorsDirty = true;
  for (let p = 0; p < selRingParts.length; p++) {
    const mesh = selRingParts[p];
    setThinInstances(mesh, ringMatrices, ringCap);
    setThinInstanceCount(mesh, 0);
    setThinInstanceColors(mesh, ringColorBufs[p]);
    addToScene(scene, mesh);
  }

  let orderMarker;
  let useOrderTarget = false;
  /** Local-space Y of the arrow tip (placed on the click ray). */
  let orderTipLocalY = 0;
  // Phase A: disc marker; target.glb upgrades in Phase B.
  {
    orderMarker = createCylinder(engine, { diameter: RING_DIAM, height: RING_H, tessellation: 32 });
    const orderMat = createStandardMaterial();
    orderMat.diffuseColor = [0.35, 0.75, 1];
    orderMat.emissiveColor = [0.2, 0.55, 1];
    orderMat.alpha = 1;
    orderMarker.material = orderMat;
    orderTipLocalY = 0;
  }
  const orderMatrices = new Float32Array(16);
  setThinInstances(orderMarker, orderMatrices, 1);
  setThinInstanceColors(orderMarker, new Float32Array([1, 1, 1, 0]));
  addToScene(scene, orderMarker);
  /** @type {{ x: number, y: number, z: number, started: number, tint: string, spinDir: number } | null} */
  let orderPing = null;
  let orderMarkerShown = false;
  /** Alternate pop spin direction each new ping. */
  let nextOrderSpinDir = 1;

  // Flat rim-fade rings for selected camp/mine/farm gather reach.
  const workRadiusRings = createWorkRadiusRings(engine, scene, groundYAt);
  const objectiveRings = createWorkRadiusRings(engine, scene, groundYAt);
  const agoraCaptureRings = createAgoraCaptureRings(engine, scene, groundYAt);
  let lastObjectiveRingSpec = null;
  /** @type {Map<string, ReturnType<typeof createXrLassoOverlay>>} one per hand */
  const xrLassos = new Map([
    ['left', createXrLassoOverlay(engine, scene, groundYAt, 'left')],
    ['right', createXrLassoOverlay(engine, scene, groundYAt, 'right')],
  ]);
  const carryLoads = createCarryLoads(engine, scene);

  // +64 headroom so agora/building debug spheres fit on top of unit caps.
  const pickHitboxes = createPickHitboxRenderer(
    engine,
    scene,
    Math.max(capacity, gpuCapacity, 1) + 64,
  );
  // Packed overlay - not entity-indexed. Matching entity count made stress
  // draw tens of thousands of hidden spheres (Lite keeps ti.count at cap).
  // The mark is a camera-facing ring; the sphere only ever read as that circle.
  const holyShields = createPickHitboxRenderer(
    engine,
    scene,
    OVERLAY_MAX_SHIELDS,
    {
      startVisible: true,
      name: 'holy-shield',
      renderOrder: 190,
      createMesh: createHolyShieldMesh,
      createMaterial: createHolyShieldMaterial,
      billboard: true,
      getEye: cameraEyePos,
    },
  );
  const particles = await createParticleSystem(engine, scene, {
    getEye: cameraEyePos,
    capacity: Math.max(1, fxQuality.initial | 0),
    hardMax: Math.max(1, fxQuality.hardMax | 0),
    cullRangeScale: fxQuality.cullRangeScale ?? 1,
    muted: !fxEnabled,
  });
  const unitAuras = createUnitAuras((init) => particles.emit(init), groundYAt, {
    // Continuous FX distance is quality-tiered - not tied to scenery LOD_ENABLED.
    maxSparkleDistSq: fxDistanceSq > 0 ? fxDistanceSq : 0,
    sparkleIntervalMs: fxQuality.sparkleIntervalMs,
    getEye: cameraEyePos,
    muted: !fxEnabled,
  });
  const locustFx = createLocustFx((init) => particles.emit(init), {
    getEye: cameraEyePos,
    cullRangeScale: fxQuality.cullRangeScale ?? 1,
  });
  const buildingFire = createBuildingFire();

  function applyFxQuality(mode, quality) {
    fxMode = Math.max(0, mode | 0);
    if (quality) fxQuality = { ...DEFAULT_FX_QUALITY, ...quality };
    if (fxMode > 0) {
      lastNonZeroFxMode = fxMode;
      lastNonZeroFxQuality = { ...fxQuality };
    }
    unitFxIntervalMs = fxQuality.unitFxIntervalMs;
    groundFireIntervalMs = fxQuality.groundFireIntervalMs;
    fxEmitChance = fxQuality.emitChance;
    fxDistanceSq =
      fxQuality.distance > 0 ? fxQuality.distance * fxQuality.distance : 0;
    socketFireEnabled = fxMode !== 0 && !!fxQuality.socketFire;
    fxEnabled = fxMode !== 0;
    particles.configure({
      hardMax: Math.max(1, fxQuality.hardMax | 0),
      cullRangeScale: fxQuality.cullRangeScale ?? 1,
      muted: !fxEnabled,
    });
    unitAuras.configure?.({
      maxSparkleDistSq: fxDistanceSq > 0 ? fxDistanceSq : 0,
      sparkleIntervalMs: fxQuality.sparkleIntervalMs,
      muted: !fxEnabled,
    });
    locustFx.configure?.({
      cullRangeScale: fxQuality.cullRangeScale ?? 1,
    });
    if (!fxEnabled) {
      socketFireElapsed = 0;
      socketSmokeElapsed = 0;
      groundFireElapsed = 0;
    }
  }
  const monkLobFx = createMonkLobFx((init) => particles.emit(init), groundYAt);
  /** Filled after mushroom.glb loads; spore FX calls through this bridge. */
  let mushrooms = null;
  const mushroomBridge = {
    spawnCluster(x, z, growAt) {
      if (!mushrooms?.spawnCluster) return false;
      const ok = mushrooms.spawnCluster(x, z, growAt);
      return ok !== false;
    },
    spawnAttackLine(fromX, fromZ, toX, toZ) {
      if (!mushrooms?.spawnAttackLine) return null;
      return mushrooms.spawnAttackLine(fromX, fromZ, toX, toZ, currentUnitZoomScale());
    },
    beginSporePaths() {
      mushrooms?.beginSporePaths?.();
    },
    noteSporePath(slot, generation, x, z) {
      mushrooms?.noteSporePath?.(slot, generation, x, z, currentUnitZoomScale());
    },
    endSporePaths() {
      mushrooms?.endSporePaths?.();
    },
    spawnHead(entity, x, z, killed) {
      const typeId = lastMapTypes?.[entity];
      const def = getUnitDef(Number.isFinite(typeId) ? typeId : 0);
      const slot = entitySlot[entity] ?? -1;
      const key = entityBatchKey[entity];
      const batch = key != null ? typeBatches.get(key) : null;
      const m = batch?.matrices;
      const o = slot * 16;
      let yaw = 0;
      let y = groundYAt(x, z);
      if (m && slot >= 0 && m[o + 15] > 0) {
        yaw = Math.atan2(m[o + 8], m[o + 10]);
        if (Number.isFinite(m[o + 13])) y = m[o + 13];
      }
      const zoomS = currentUnitZoomScale(def);
      return mushrooms?.spawnHead?.(entity, x, z, killed, {
        y,
        yaw,
        radius: Math.max(0.7, (def.size ?? 6) * 0.3) * zoomS,
        height: (def.pickHeight ?? 1.1) * 1.85 * zoomS,
      }) ?? false;
    },
    clearGrown(tick) {
      mushrooms?.clearGrown?.(tick);
    },
    clear() {
      mushrooms?.clear?.();
    },
    update(deltaMs, tick) {
      mushrooms?.update?.(deltaMs, tick);
    },
  };
  const sporeBloomFx = createSporeBloomFx(
    (init) => particles.emit(init),
    groundYAt,
    mushroomBridge,
  );
  const fireballFx = createFireballFx((init) => particles.emit(init));
  /** Scratch bitfield when syncing auras from shieldHp. */
  let auraScratch = null;
  /** Latest sim tick for time-based FX (spore seed expiry). */
  let fxSimTick = 0;
  // Overlay selected-then-nearest + building slack. Matching entity count
  // allocated capacity × 13 alpha-sorted billboards (50k stress → ~650k sprites).
  const healthBars = createHealthBars(engine, scene, {
    capacity: HEALTH_BAR_CAPACITY,
    getViewportHeight: () => canvasCoords(0, 0).height,
    getViewportWidth: () => canvasCoords(0, 0).width,
    getHeadsetView() {
      const xr = xrEye();
      if (!xr) return null;
      return {
        worldMatrix: xr.worldMatrix,
        fov: camera.fov,
        radius: xrViewRadius(xr),
        lowerRadiusLimit: camera.lowerRadiusLimit,
        upperRadiusLimit: camera.upperRadiusLimit,
      };
    },
    emit: (init) => particles.emit(init),
    groundYAt,
  });
  const trailGenerations = new Uint32Array(MAX_PROJECTILES);
  const trailLastEmitMs = new Float64Array(MAX_PROJECTILES);
  /** Generation last splashed - avoids double FX if a dead slot lingers. */
  const fireballSplashSeen = new Uint32Array(MAX_PROJECTILES);
  const holySlashSeen = new Uint32Array(MAX_PROJECTILES);
  let particleClockMs = 0;

  function emitFireballGroundSplashes(prev, cur) {
    if (!cur) return;
    const n = cur.highWater ?? 0;
    for (let i = 0; i < n; i++) {
      if (cur.alive[i]) continue;
      const shot = getProjectileDef(cur.type[i]);
      if (!shot.fireball) continue;
      const splash = shot.fxScale ?? 1;
      const reason = cur.despawnReason?.[i] ?? PROJECTILE_DESPAWN.NONE;
      if (
        reason !== PROJECTILE_DESPAWN.HIT &&
        reason !== PROJECTILE_DESPAWN.MISS &&
        reason !== PROJECTILE_DESPAWN.TERRAIN
      ) {
        continue;
      }
      const gen = cur.generation[i];
      if (!gen || fireballSplashSeen[i] === gen) continue;
      const wasAlive =
        prev && i < prev.highWater && prev.alive[i] && prev.generation[i] === gen;
      if (!wasAlive) continue;
      fireballSplashSeen[i] = gen;
      const x = cur.x[i];
      const z = cur.z[i];
      const y = groundYAt(x, z) + 0.25;
      // Ground splash: wide burst of wisps + sparks.
      const puffCount = Math.max(6, Math.round(36 * splash));
      for (let n = 0; n < puffCount; n++) {
        const ang = (n / puffCount) * Math.PI * 2 + Math.random() * 0.35;
        const speed = (6 + Math.random() * 8) * splash;
        const roll = Math.random();
        particles.emit({
          ...puffSprite(),
          cullMin: FIREBALL_TRAIL_CULL,
          position: [x, y + Math.random() * 0.55, z],
          velocity: [
            Math.cos(ang) * speed,
            (4 + Math.random() * 8) * splash,
            Math.sin(ang) * speed,
          ],
          gravity: [0, -16, 0],
          color:
            roll > 0.5
              ? [1, 0.8, 0.3, 0.5]
              : [1, 0.4, 0.06, 0.55],
          lifetime: 0.5 + Math.random() * 0.45,
          startSize: [
            (1.3 + Math.random() * 1.6) * splash,
            (2.2 + Math.random() * 2.4) * splash,
          ],
          endSize: [0.25 * splash, 0.55 * splash],
          drag: 1.15,
        });
      }
      const sparkCount = Math.max(4, Math.round(20 * splash));
      for (let n = 0; n < sparkCount; n++) {
        const ang = Math.random() * Math.PI * 2;
        const speed = (3.5 + Math.random() * 7) * splash;
        particles.emit({
          cullMin: FIREBALL_TRAIL_CULL,
          position: [x, y, z],
          velocity: [
            Math.cos(ang) * speed,
            (6 + Math.random() * 9) * splash,
            Math.sin(ang) * speed,
          ],
          gravity: [0, -10, 0],
          color: [1, 0.65, 0.15, 0.7],
          lifetime: 0.55 + Math.random() * 0.55,
          startSize: 0.55 * splash,
          endSize: 0.06 * splash,
          drag: 0.45,
        });
      }
      // Soft bloom at the impact point.
      particles.emit({
        ...puffSprite(0.4),
        cullMin: FIREBALL_TRAIL_CULL,
        position: [x, y + 0.4, z],
        velocity: [0, 3.5 * splash, 0],
        gravity: [0, 1.2, 0],
        color: [1, 0.55, 0.1, 0.4],
        lifetime: 0.45,
        startSize: 7.5 * splash,
        endSize: 2.2 * splash,
        drag: 1.0,
      });
    }
  }

  /** Holy column on the ally. The mesh is the infusion; motes are only sparks. */
  function emitPriestHeal(x, z) {
    priestFx.heal(x, groundYAt(x, z), z, currentUnitZoomScale());
  }

  /** Bright Smite-style slash across the foe on holy-slash hit. */
  function emitHolySlashImpacts(prev, cur) {
    if (!cur) return;
    const n = cur.highWater ?? 0;
    for (let i = 0; i < n; i++) {
      if (cur.alive[i]) continue;
      if (cur.type[i] !== PROJECTILE.HOLY_SLASH) continue;
      if ((cur.despawnReason?.[i] ?? PROJECTILE_DESPAWN.NONE) !== PROJECTILE_DESPAWN.HIT) {
        continue;
      }
      const gen = cur.generation[i];
      if (!gen || holySlashSeen[i] === gen) continue;
      const wasAlive =
        prev && i < prev.highWater && prev.alive[i] && prev.generation[i] === gen;
      if (!wasAlive) continue;
      holySlashSeen[i] = gen;
      const x = cur.x[i];
      const z = cur.z[i];
      const zoom = currentUnitZoomScale();
      priestFx.slash(
        x,
        groundYAt(x, z) + 1.15 * zoom,
        z,
        cur.vx?.[i] ?? 0,
        cur.vz?.[i] ?? 0,
        zoom,
      );
    }
  }

  /** Impact splash - white-hot punch from the rectangle-beam era. */
  function emitLightningImpact(worldX, gy, worldZ, kind = LIGHTNING_HIT.GROUND) {
    // Nuclear contact flash.
    particles.emit({
      position: [worldX, gy + 1.2, worldZ],
      velocity: [0, 22, 0],
      gravity: [0, -12, 0],
      color: [1, 1, 1, 1],
      lifetime: 0.18,
      startSize: 28,
      endSize: 4,
      drag: 0.3,
    });
    particles.emit({
      position: [worldX, gy + 2.5, worldZ],
      velocity: [0, 8, 0],
      gravity: [0, -4, 0],
      color: [0.85, 0.92, 1, 0.9],
      lifetime: 0.32,
      startSize: 18,
      endSize: 6,
      drag: 0.4,
    });
    // Dual expanding shock rings.
    particles.emit({
      position: [worldX, gy + 0.4, worldZ],
      velocity: [0, 1.2, 0],
      gravity: [0, 0, 0],
      color: [0.35, 0.55, 1, 0.75],
      lifetime: 0.45,
      startSize: 5,
      endSize: 32,
      drag: 0.04,
    });
    particles.emit({
      position: [worldX, gy + 0.6, worldZ],
      velocity: [0, 2, 0],
      gravity: [0, 0, 0],
      color: [0.95, 0.98, 1, 0.6],
      lifetime: 0.28,
      startSize: 8,
      endSize: 20,
      drag: 0.06,
    });
    // Short contact plasma only - a tall vertical ion column looked like
    // glow beads ignoring the bolt path.
    for (let i = 0; i < 6; i++) {
      particles.emit({
        position: [
          worldX + (Math.random() - 0.5) * 1.5,
          gy + 1.2 + i * 1.8,
          worldZ + (Math.random() - 0.5) * 1.5,
        ],
        velocity: [
          (Math.random() - 0.5) * 2,
          2 + Math.random() * 4,
          (Math.random() - 0.5) * 2,
        ],
        gravity: [0, 0, 0],
        color: [0.55 + Math.random() * 0.25, 0.75, 1, 0.5 - i * 0.05],
        lifetime: 0.28 + Math.random() * 0.2,
        startSize: [1.6, 3.2],
        endSize: [0.3, 0.6],
        drag: 0.35,
      });
    }
    // Violent radial sparks.
    for (let n = 0; n < 55; n++) {
      const ang = (n / 55) * Math.PI * 2 + Math.random() * 0.2;
      const speed = 16 + Math.random() * 28;
      particles.emit({
        position: [worldX, gy + 0.6 + Math.random() * 3, worldZ],
        velocity: [
          Math.cos(ang) * speed,
          14 + Math.random() * 28,
          Math.sin(ang) * speed,
        ],
        gravity: [0, -48, 0],
        color:
          Math.random() > 0.3
            ? [1, 1, 1, 0.95]
            : [0.35, 0.55, 1, 0.8],
        lifetime: 0.4 + Math.random() * 0.55,
        startSize: 0.7 + Math.random() * 1.2,
        endSize: 0.04,
        drag: 1.35,
      });
    }
    // Slow drifting plasma wisps.
    for (let n = 0; n < 12; n++) {
      const ang = Math.random() * Math.PI * 2;
      particles.emit({
        position: [worldX, gy + 1 + Math.random() * 8, worldZ],
        velocity: [
          Math.cos(ang) * (2 + Math.random() * 4),
          1 + Math.random() * 3,
          Math.sin(ang) * (2 + Math.random() * 4),
        ],
        gravity: [0, 1.5, 0],
        color: [0.25, 0.45, 1, 0.4],
        lifetime: 0.7 + Math.random() * 0.5,
        startSize: [3, 5],
        endSize: [6, 9],
        drag: 0.6,
      });
    }
    if (kind === LIGHTNING_HIT.BUILDING) {
      for (let n = 0; n < 16; n++) {
        const ang = Math.random() * Math.PI * 2;
        particles.emit({
          position: [worldX, gy + 1.4, worldZ],
          velocity: [
            Math.cos(ang) * (2 + Math.random() * 5),
            4 + Math.random() * 9,
            Math.sin(ang) * (2 + Math.random() * 5),
          ],
          gravity: [0, -8, 0],
          color: [1, 0.42, 0.06, 0.85],
          lifetime: 0.7 + Math.random() * 0.5,
          startSize: 1.4,
          endSize: 0.1,
          drag: 0.75,
        });
      }
    }
    if (kind === LIGHTNING_HIT.TREE) {
      for (let n = 0; n < 22; n++) {
        const ang = Math.random() * Math.PI * 2;
        particles.emit({
          position: [worldX, gy + 2, worldZ],
          velocity: [
            Math.cos(ang) * (3 + Math.random() * 6),
            6 + Math.random() * 12,
            Math.sin(ang) * (3 + Math.random() * 6),
          ],
          gravity: [0, -10, 0],
          color: [1, 0.45, 0.08, 0.8],
          lifetime: 0.8 + Math.random() * 0.6,
          startSize: 1.5,
          endSize: 0.12,
          drag: 0.8,
        });
      }
    }
    if (kind === LIGHTNING_HIT.UNIT) {
      particles.emit({
        position: [worldX, gy + 3.5, worldZ],
        velocity: [0, 10, 0],
        gravity: [0, -3, 0],
        color: [0.95, 0.98, 1, 0.95],
        lifetime: 0.35,
        startSize: 16,
        endSize: 4,
        drag: 0.45,
      });
      for (let n = 0; n < 18; n++) {
        const ang = Math.random() * Math.PI * 2;
        particles.emit({
          position: [worldX, gy + 2.5, worldZ],
          velocity: [
            Math.cos(ang) * (8 + Math.random() * 12),
            4 + Math.random() * 10,
            Math.sin(ang) * (8 + Math.random() * 12),
          ],
          gravity: [0, -20, 0],
          color: [1, 1, 1, 0.85],
          lifetime: 0.35 + Math.random() * 0.3,
          startSize: 0.8 + Math.random() * 0.6,
          endSize: 0.05,
          drag: 1.1,
        });
      }
    }
  }

  let lightningFlash = 0;

  const lightningBolts = createLightningBolts(engine, scene, groundYAt, {
    emitImpact: emitLightningImpact,
    emitGlow(init) {
      // Additive soft beads - blue halo without a covering tube shell.
      particles.emit(init);
    },
    onFlash(amount) {
      lightningFlash = Math.max(lightningFlash, amount);
    },
    getSkyOrigin(impactX, impactY, impactZ, seed) {
      const eye = cameraEyePos();
      const radius = Math.max(40, viewDistance() ?? 200);
      // Always start above the camera so the bolt enters from off-screen.
      const aboveCam = eye.y + radius * 0.45 + 60;
      const aboveImpact = impactY + Math.max(90, radius * 0.2);
      const skyY = Math.max(aboveCam, aboveImpact);
      const boltLen = Math.max(90, skyY - impactY);
      // Big lateral entry - scales with bolt height so zoomed-out strikes lean hard.
      const lateral = Math.max(55, boltLen * 0.38, radius * 0.12);
      const ang = ((seed & 0xffff) / 0xffff) * Math.PI * 2;
      return {
        x: impactX + Math.cos(ang) * lateral,
        y: skyY,
        z: impactZ + Math.sin(ang) * lateral,
      };
    },
  });

  const arrowTrails = createArrowTrails(engine, scene);
  const priestFx = createPriestFx(engine, scene, (init) => particles.emit(init));

  const frogLandBurst = (x, z) => {
    const gy = groundYAt(x, z);
    particles.emitBurst({
      position: [x, gy + 0.2, z],
      color: [0.45, 0.95, 0.4, 0.55],
      count: 4,
      speed: 4,
      verticalSpeed: 3.5,
      gravity: [0, -18, 0],
      drag: 1.6,
      lifetime: 0.28,
      startSize: 0.7,
      endSize: 0.06,
    });
  };

  /** @type {any[]} */
  let pendingFrogUpdates = [];
  /** @type {any} */
  let frogRenderer = {
    advance() {},
    sync() {},
    commit() {},
    applyUpdates(list) {
      if (list?.length) pendingFrogUpdates.push(...list);
    },
    clear() {
      pendingFrogUpdates.length = 0;
    },
    visionSources: () => [],
    stats: () => null,
  };
  /** Queued placements until Phase B props are ready. */
  let pendingAgoras = null;
  const emptyNameDecal = { place() {}, clear() {}, dispose() {} };
  /** @type {{ x: number, z: number, owner?: number }[]} */
  let lastAgoraDecalList = [];
  let decalSalt = (opts.decalSalt ?? 0) >>> 0;
  let ownerDecals = fillOwnerDecals({
    seed: decalSalt,
    ownerDecals: opts.ownerDecals,
    aiPlayers: opts.decalAiPlayers,
    localPlayerId: opts.localPlayerId,
  }, opts.logoDecal != null || opts.tribeDecal != null
    ? { logo: opts.logoDecal, tribe: opts.tribeDecal, ownedPacks: opts.decalOwnedPacks }
    : null);
  /** @type {Map<string, { place: Function, clear: Function, dispose?: Function }>} */
  const decalByKey = new Map();
  /** @type {Map<string, number>} */
  const decalLoadGen = new Map();

  /** Per-match graffiti. Fog may hide an agora; keep its stamp until setField. */
  const splashByPad = new Map();

  function splashPadKey(a, slot) {
    return `${slot}:${Math.round(a.x * 10)}:${Math.round(a.z * 10)}`;
  }

  function picksForOwner(owner) {
    return ownerDecals[owner]
      ?? ownerDecals[String(owner)]
      ?? { logo: LOGO_DEFAULT_ID, tribe: DECAL_NONE };
  }

  /** Stable hashed spot so every client paints the same, and fog does not walk it. */
  function splashStampFor(a, slot) {
    const key = splashPadKey(a, slot);
    let stamp = splashByPad.get(key);
    if (stamp) return stamp;
    const salt = decalSalt >>> 0;
    const ox = (a.x * 10) | 0;
    const oz = (a.z * 10) | 0;
    const owner = a.owner | 0;
    const tag = slot === 'logo' ? 1 : 2;
    const u = stampHashUnit(ox ^ Math.imul(salt, 0x9e3779b1) ^ Math.imul(tag, 0x85ebca6b));
    const v = stampHashUnit(oz ^ Math.imul(salt ^ owner, 0x68bc21eb) ^ tag);
    const w = stampHashUnit((ox * 13) ^ oz ^ salt ^ (owner << 8) ^ tag);
    const ang = u * Math.PI * 2;
    const dist = 22 + v * 8;
    stamp = {
      x: a.x + Math.cos(ang) * dist,
      z: a.z + Math.sin(ang) * dist,
      yaw: w * Math.PI * 2,
    };
    splashByPad.set(key, stamp);
    return stamp;
  }

  function decalEntry(slot, id) {
    if (!id || id === DECAL_NONE) return null;
    return slot === 'logo' ? findLogoDecal(id) : findTribeDecal(id);
  }

  function placeDecalSlots() {
    /** @type {Map<string, { x: number, z: number, yaw: number }[]>} */
    const groups = new Map();
    const src = lastAgoraDecalList ?? [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i];
      const picks = picksForOwner(a.owner | 0);
      if (picks.logo) {
        const key = `logo:${picks.logo}`;
        const list = groups.get(key) ?? [];
        list.push(splashStampFor(a, 'logo'));
        groups.set(key, list);
      }
      if (picks.tribe) {
        const key = `tribe:${picks.tribe}`;
        const list = groups.get(key) ?? [];
        list.push(splashStampFor(a, 'tribe'));
        groups.set(key, list);
      }
    }
    for (const [key, decal] of decalByKey) {
      if (groups.has(key)) decal.place(groups.get(key));
      else decal.clear();
    }
    for (const key of groups.keys()) {
      if (!decalByKey.has(key)) void loadDecalKey(key);
    }
  }

  async function loadDecalKey(key) {
    const split = key.indexOf(':');
    const slot = key.slice(0, split);
    const id = key.slice(split + 1);
    const entry = decalEntry(slot, id);
    const gen = (decalLoadGen.get(key) ?? 0) + 1;
    decalLoadGen.set(key, gen);
    if (!entry) return;
    const size = decalWorldSize(entry);
    let next = emptyNameDecal;
    try {
      next = await createNameDecal(engine, scene, terrainYAt, {
        url: entry.url,
        width: size.width,
        height: size.height,
        capacity: 8,
      });
    } catch (err) {
      console.warn(`[nameDecal] ${key} failed`, err);
    }
    if (decalLoadGen.get(key) !== gen) {
      next.dispose?.();
      return;
    }
    decalByKey.get(key)?.dispose?.();
    decalByKey.set(key, next);
    placeDecalSlots();
  }

  placeDecalSlots();

  let pendingBuildings = null;
  let pendingRallyFlags = null;
  /** @type {any} */
  let agoraProps = {
    place(list) { pendingAgoras = list ?? []; },
    placeRallyFlags(list) { pendingRallyFlags = list ?? []; },
    setRallyGhost() {},
    update() {},
    isPickMesh() { return false; },
    resolvePick() { return null; },
    clear() {},
  };
  /** @type {any} */
  let buildingProps = {
    place(list) { pendingBuildings = list ?? []; },
    setSelectionHighlight() {},
    setGhost() {},
    isPickMesh() { return false; },
    resolvePick() { return null; },
    forEachFxInstance() {},
    clear() {},
    updateSelectionHighlight() {},
    update() {},
  };
  const radialStub = {
    showAt() {},
    update() {},
    hide() {},
    isOpen() { return false; },
    setCompact() {},
    setPlacingValid() {},
    setCategory() {},
    unlockCategory() {},
    setHover() {},
    setHoverByType() {},
    setHoverFromPick() {},
    clearHover() {},
    stickTargets() { return null; },
    pickOptionAtRay() { return null; },
    hitAtRay() { return false; },
    hitHubHoleAtRay() { return false; },
    registerLabels() {},
    disposeLabels() {},
    setUtilityAvailability() {},
    setPaused() {},
    setResearchedUpgrades() {},
    setTrackDisplay() {},
    setArmed() {},
    clearTracks() {},
    getTracks() { return {}; },
    getArmed() { return null; },
    categoryLocked: false,
  };
  /** @type {any} */
  let buildingRadial = radialStub;
  /** @type {any} */
  let actionRadial = { ...radialStub };
  /** @type {any} Bottom-of-screen selection strip (camera-locked HUD). */
  let selectionHud = {
    setGroups() {},
    update() {},
    pickSlot() { return null; },
    clear() {},
    registerLabels() {},
    disposeLabels() {},
  };

  /** Canvas-local pointer for HUD hover (CSS px). */
  let hudPointer = null;
  const radialScreen = {
    worldToScreen(x, y, z) {
      const { width, height } = canvasCoords(0, 0);
      const c = matVec4(hudViewProjection(width, height), x, y, z, 1);
      if (Math.abs(c[3]) < 1e-8) return null;
      let cx = c[0];
      let cy = c[1];
      let cw = c[3];
      if (cw < 0) {
        cx = -cx;
        cy = -cy;
        cw = -cw;
      }
      const iw = 1 / cw;
      return {
        x: (cx * iw * 0.5 + 0.5) * width,
        y: (1 - cy * iw) * 0.5 * height,
      };
    },
    rayFromCanvas(canvasX, canvasY) {
      const { width, height } = canvasCoords(0, 0);
      return pickingRay(canvasX, canvasY, hudViewProjection(width, height), width, height);
    },
    getViewport() {
      const { width, height } = canvasCoords(0, 0);
      return {
        width,
        height,
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
      };
    },
    font: null,
    canvas,
    getPointerCanvas() {
      return hudPointer;
    },
    hudScale() {
      return xrEye() ? xrHudEdgeScale() : 1;
    },
    hudPoint(x, y) {
      const { width, height } = canvasCoords(0, 0);
      const scale = xrEye() ? xrHudEdgeScale() : 1;
      return xrHudLayoutPoint(x, y, width, height, scale);
    },
    chromePoint(x, y) {
      const { width, height } = canvasCoords(0, 0);
      if (xrEye()) return xrHudOvalLayoutPoint(x, y, width, height);
      return { x, y };
    },
    menuScale() {
      return xrEye() ? xrHudChromeScale() : 1;
    },
    menuPoint(x, y) {
      const { width, height } = canvasCoords(0, 0);
      return xrHudLayoutPoint(x, y, width, height, xrEye() ? xrHudChromeScale() : 1);
    },
  };
  const floatingHudScreen = {
    ...radialScreen,
    worldToScreen(x, y, z) {
      const { width, height } = canvasCoords(0, 0);
      const c = matVec4(floatingHudViewProjection(width, height), x, y, z, 1);
      if (Math.abs(c[3]) < 1e-8) return null;
      let cx = c[0];
      let cy = c[1];
      let cw = c[3];
      if (cw < 0) {
        cx = -cx;
        cy = -cy;
        cw = -cw;
      }
      const iw = 1 / cw;
      return {
        x: (cx * iw * 0.5 + 0.5) * width,
        y: (1 - cy * iw) * 0.5 * height,
      };
    },
    rayFromCanvas(canvasX, canvasY) {
      const { width, height } = canvasCoords(0, 0);
      return pickingRay(canvasX, canvasY, floatingHudViewProjection(width, height), width, height);
    },
  };
  canvas.addEventListener('pointermove', (e) => {
    const cc = canvasCoords(e.clientX, e.clientY);
    hudPointer = { x: cc.x, y: cc.y };
  }, { passive: true });
  canvas.addEventListener('pointerleave', () => {
    hudPointer = null;
  }, { passive: true });

  /** @type {any} Side control-group pads (camera-locked). */
  const controlGroupCounts = [0, 0, 0, 0, 0, 0];
  let controlGroupHud = {
    update() {},
    pick() { return null; },
    setFilled() {},
    setHold() {},
    clear() {},
  };
  try {
    controlGroupHud = createControlGroupHud(engine, scene, floatingHudScreen);
  } catch (err) {
    console.warn('[controlGroupHud] init failed', err);
  }

  /** @type {any} Resource piles, carried with the headset. */
  let resourcePileHud = { update() {}, clear() {} };
  try {
    resourcePileHud = createResourcePileHud(engine, scene, floatingHudScreen);
  } catch (err) {
    console.warn('[resourcePileHud] init failed', err);
  }

  /** @type {any} Unit lines and narrator card drawn in the world while XR is up. */
  let storySpeechWorld = { set() {}, update() {}, clear() {} };
  try {
    storySpeechWorld = createStorySpeechWorld(engine, scene, (x, z) => groundYAt(x, z));
  } catch (err) {
    console.warn('[storySpeech] init failed', err);
  }

  /** @type {any} Visor blackout for table swaps. HTML splash never reaches XR. */
  let xrFade = { set() {}, setLines() {}, opacity: () => 0, update() {}, clear() {} };
  try {
    xrFade = createXrFade(engine, scene);
  } catch (err) {
    console.warn('[xrFade] init failed', err);
  }

  /** @type {any} Clock, pop, and spectator sheet carried with the headset. */
  let screenDomHud = { update() {}, clear() {} };
  try {
    screenDomHud = createScreenDomHud(engine, scene, floatingHudScreen);
  } catch (err) {
    console.warn('[screenDomHud] init failed', err);
  }

  try {
    sceneConfirm = createSceneConfirm(engine, scene, radialScreen);
  } catch (err) {
    console.warn('[sceneConfirm] init failed', err);
  }

  try {
    gamepadCursor = createGamepadCursor(engine, scene);
  } catch (err) {
    console.warn('[gamepadCursor] init failed', err);
  }

  function applySceneConfirm(pos) {
    lastSceneConfirm = pos ?? null;
    if (screenshotHudHidden || !lastSceneConfirm) {
      sceneConfirm.set?.(null);
      return;
    }
    const y = Number.isFinite(lastSceneConfirm.y)
      ? lastSceneConfirm.y
      : groundYAt(lastSceneConfirm.x, lastSceneConfirm.z);
    sceneConfirm.set?.({
      x: lastSceneConfirm.x,
      y,
      z: lastSceneConfirm.z,
      valid: lastSceneConfirm.valid !== false,
    });
  }

  /** Buried mesh past this still counts as a ground click, not a building. */
  const MESH_GROUND_SLACK = 0.05;

  function visibleMeshClipT(ray) {
    if (!ray) return Infinity;
    const hit = fieldSnap
      ? rayCrossHeightfield(ray, (x, z) => groundYAt(x, z))
      : rayHitGround(ray);
    if (!hit || !(hit.t > 0)) return Infinity;
    return hit.t + MESH_GROUND_SLACK;
  }

  function resolveViewCenterHit(extraOx = 0, extraOy = 0) {
    const { width, height } = canvasCoords(0, 0);
    if (!(width > 8) || !(height > 8)) return null;
    const ray = pickingRay(
      width * 0.5 + padCursorOx + extraOx,
      height * 0.5 + padCursorOy + extraOy,
      viewProjection(),
      width,
      height,
    );
    if (!ray) return null;
    return fieldSnap ? rayHitTerrain(ray, (x, z) => groundYAt(x, z)) : rayHitGround(ray);
  }

  function syncGamepadCursor() {
    if (screenshotHudHidden || !padCursorFollow) {
      if (lastGamepadCursor) lastGamepadCursor = null;
      gamepadCursor.clear?.();
      return;
    }
    const hit = resolveViewCenterHit();
    lastGamepadCursor = hit;
    gamepadCursor.set(hit);
    let brushWorld = 0;
    if (padCursorBrushPx > 0 && hit) {
      const side = resolveViewCenterHit(padCursorBrushPx, 0);
      if (side) brushWorld = Math.hypot(side.x - hit.x, side.z - hit.z);
    }
    gamepadCursor.update?.(viewCamera(), { brushWorld });
  }

  try {
    selectionBoxOverlay = createSelectionBoxOverlay(engine, scene);
  } catch (err) {
    console.warn('[selectionBox] init failed', err);
  }

  let boxCursorOn = false;
  let boxCanvasLeft = 0;
  let boxCanvasTop = 0;
  let boxCanvasW = 0;
  let boxCanvasH = 0;
  let boxClientW = -1;
  let boxClientH = -1;

  function setSelectionBoxCursor(on) {
    if (on) {
      if (canvas.style.cursor !== 'none') canvas.style.cursor = 'none';
      boxCursorOn = true;
      return;
    }
    if (!boxCursorOn) return;
    boxCursorOn = false;
    if (canvas.style.cursor === 'none') canvas.style.cursor = '';
  }

  function refreshBoxCanvasRect() {
    const rect = canvas.getBoundingClientRect();
    boxCanvasLeft = rect.left;
    boxCanvasTop = rect.top;
    boxClientW = canvas.clientWidth;
    boxClientH = canvas.clientHeight;
    boxCanvasW = rect.width || boxClientW;
    boxCanvasH = rect.height || boxClientH;
  }

  function syncSelectionBoxOverlay() {
    if (screenshotHudHidden || (!selectionBoxClient && !selectionPathClient)) {
      selectionBoxOverlay.hide();
      setSelectionBoxCursor(false);
      return;
    }
    if (canvas.clientWidth !== boxClientW || canvas.clientHeight !== boxClientH) {
      refreshBoxCanvasRect();
    }
    if (selectionPathClient) {
      const pts = [];
      for (let i = 0; i < selectionPathClient.length; i++) {
        const p = selectionPathClient[i];
        pts.push({ x: p.x - boxCanvasLeft, y: p.y - boxCanvasTop });
      }
      const tip = selectionPathTip
        ? { x: selectionPathTip.x - boxCanvasLeft, y: selectionPathTip.y - boxCanvasTop }
        : pts[pts.length - 1];
      selectionBoxOverlay.showCanvasPath?.(
        pts,
        boxCanvasW,
        boxCanvasH,
        tip?.x,
        tip?.y,
        camera,
      );
      setSelectionBoxCursor(selectionPathHideCursor);
      return;
    }
    const { x0, y0, x1, y1 } = selectionBoxClient;
    selectionBoxOverlay.showCanvasRect(
      Math.min(x0, x1) - boxCanvasLeft,
      Math.min(y0, y1) - boxCanvasTop,
      Math.max(x0, x1) - boxCanvasLeft,
      Math.max(y0, y1) - boxCanvasTop,
      boxCanvasW,
      boxCanvasH,
      x1 - boxCanvasLeft,
      y1 - boxCanvasTop,
      camera,
    );
    setSelectionBoxCursor(true);
  }

  onSceneDispose(scene, () => {
    buildingRadial.disposeLabels?.();
    actionRadial.disposeLabels?.();
    selectionHud.disposeLabels?.();
    sceneConfirm.disposeLabels?.();
    controlGroupHud.clear?.();
  });

  function radialPickingRay(clientX, clientY) {
    const cc = canvasCoords(clientX, clientY);
    return pickingRay(
      cc.x,
      cc.y,
      hudViewProjection(cc.width, cc.height),
      cc.width,
      cc.height,
    );
  }
  const visionDraw = { fn: null };
  /** @type {{ attachOverlay?: Function, detachOverlay?: Function, syncOverlay?: Function } | null} */
  let fogApi = null;
  const projectileRenderer = createProjectileRenderer(
    engine,
    scene,
    groundYAt,
    (slot, generation, x, y, z, vx, vz, def, vy = 0, age = 0) => {
      const isFireball = !!def.fireball;
      const isArrow = def.mesh === PROJECTILE_MESH.ARROW;
      const isShadow = def.id === PROJECTILE.SHADOW_BOLT;
      const isLocust = def.id === PROJECTILE.LOCUST_SWARM;
      if (isLocust) {
        locustFx.track(slot, generation, x, y, z, vx, vz);
        return;
      }
      if (isFireball) {
        fireballFx.track(slot, generation, x, y, z, vx, vy, vz, age === 0, def.fxScale ?? 1);
        return;
      }
      if (def.id === PROJECTILE.SPORE_STREAM) {
        mushroomBridge.noteSporePath(slot, generation, x, z);
        return;
      }
      if (def.id === PROJECTILE.HOLY_SLASH) return;
      const emitGapMs = isShadow ? 30 : isArrow ? 22 : 32;
      if (
        trailGenerations[slot] === generation &&
        particleClockMs - trailLastEmitMs[slot] < emitGapMs
      ) {
        return;
      }
      trailGenerations[slot] = generation;
      trailLastEmitMs[slot] = particleClockMs;
      if (def.id === PROJECTILE.ICE_BOLT) {
        emitFallingFrost((init) => particles.emit(init), x, y, z, 'bolt', { vx, vz });
        return;
      }
      if (isArrow) {
        // World-oriented dashes (not camera billboards) so they follow travel.
        arrowTrails.emit(x, y, z, vx, vy, vz);
        return;
      }
      if (isShadow) {
        // Purple star beads hug the bolt, then drop - short trail, not a long ink wake.
        for (let n = 0; n < 2; n++) {
          const hang = 0.07 + Math.random() * 0.09;
          const drift = 0.42 + Math.random() * 0.22;
          particles.emit({
            blend: 'alpha',
            shape: 'star',
            fadeOut: false,
            hangTime: hang,
            position: [
              x + (Math.random() - 0.5) * 0.38,
              y + (Math.random() - 0.5) * 0.32,
              z + (Math.random() - 0.5) * 0.38,
            ],
            velocity: [vx * drift, -0.04 - Math.random() * 0.08, vz * drift],
            gravity: [0, -16 - Math.random() * 6, 0],
            color:
              Math.random() > 0.28
                ? [0.78, 0.38, 1, 1]
                : [0.42, 0.14, 0.72, 1],
            lifetime: hang + 0.28,
            startSize: 0.36 + Math.random() * 0.2,
            peakSize: 0.68 + Math.random() * 0.32,
            endSize: 0.14,
            drag: 0.22,
          });
        }
        return;
      }
    },
    {
      shouldDraw(x, z, owner) {
        return visionDraw.fn ? visionDraw.fn(x, z, owner) : true;
      },
      getEye: cameraEyePos,
    },
  );

  function isRenderableMesh(node) {
    return !!(node && '_gpu' in node && 'material' in node && node.material);
  }

  function forEachMesh(root, fn) {
    if (!root) return;
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (isRenderableMesh(node)) fn(node);
      const kids = node.children;
      if (kids?.length) for (let i = 0; i < kids.length; i++) stack.push(kids[i]);
    }
  }

  /**
   * Late-loaded PBR meshes must not enter CSM until Lite finishes their color-pass
   * materialize. Immediate setShadowTaskCasterMeshes → task.addMesh throws in
   * resolvePendingMeshes (ext topo / missing rebuild) on hard refresh.
   * @type {WeakSet<object>}
   */
  const shadowCasterDefer = new WeakSet();

  function invalidateShadowCasterBookkeeping() {
    shadowCasterBookkeepingDirty = true;
  }

  function isBackdropMesh(mesh) {
    const name = mesh?.name || '';
    return name === 'distant-mountains' || name === 'sky-dome' || name.startsWith('backdrop-');
  }

  function deferShadowCaster(mesh) {
    if (!mesh) return;
    shadowCasterDefer.add(mesh);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        shadowCasterDefer.delete(mesh);
        invalidateShadowCasterBookkeeping();
        try {
          applyShadowState();
        } catch (err) {
          console.warn('[boot] shadow update after defer failed', err);
        }
      });
    });
  }

  /** First-seen mesh → defer into CSM (safe during progressive boot). */
  function noteShadowMesh(mesh) {
    if (!mesh || shadowCasterNoted.has(mesh)) return;
    shadowCasterNoted.add(mesh);
    invalidateShadowCasterBookkeeping();
    if (!shadowNotesReady) {
      pendingShadowNotes.push(mesh);
      return;
    }
    deferShadowCaster(mesh);
  }

  function flushPendingShadowNotes() {
    shadowNotesReady = true;
    for (let i = 0; i < pendingShadowNotes.length; i++) {
      deferShadowCaster(pendingShadowNotes[i]);
    }
    pendingShadowNotes.length = 0;
  }

  function noteBatchMeshesForShadow(batch) {
    for (const mesh of vatPartMeshes(batch)) {
      // Pose updates must not count as a static-scene change. Units still
      // draw into every cascade, or a zoom drops them into the last map
      // and their shadows vanish.
      mesh._shadowDynamic = true;
      noteShadowMesh(mesh);
    }
  }

  function rebuildShadowCasterBookkeeping() {
    const entries = [];
    for (const batch of typeBatches.values()) {
      for (const mesh of vatPartMeshes(batch)) {
        entries.push({ mesh, batch, unit: true });
      }
    }
    if (fallback?.mesh) {
      entries.push({ mesh: fallback.mesh, batch: fallback, unit: true });
    }
    const pushStatic = (mesh) => entries.push({ mesh, batch: null, unit: false });
    if (terrain?.meshes) {
      for (const root of terrain.meshes) {
        // GLB/bake scenery only - billboard impostors are flat cards and cast junk.
        const name = root.name || '';
        if (typeof name === 'string' && (name.startsWith('scenery-model-') || name.startsWith('wall-'))) {
          forEachMesh(root, pushStatic);
        }
      }
    }
    buildingProps.forEachShadowMesh?.(pushStatic);
    agoraProps.forEachShadowMesh?.(pushStatic);
    shadowCasterEntries = entries;
    shadowCasterBookkeepingDirty = false;
  }

  function collectShadowCasters() {
    if (shadowCasterBookkeepingDirty) rebuildShadowCasterBookkeeping();
    /** @type {object[]} */
    const casters = [];
    for (let i = 0; i < shadowCasterEntries.length; i++) {
      const { mesh, batch, unit } = shadowCasterEntries[i];
      if (batch && !(batch.mappedSize > 0)) continue;
      if (!isRenderableMesh(mesh) || shadowCasterDefer.has(mesh)) continue;
      // Units-off A/B hides meshes for the color pass but should still cast -
      // otherwise U looks like a huge win that is really just shadows.
      if ((!unit || unitsEnabled) && mesh.visible === false) continue;
      const ti = mesh.thinInstances;
      if (ti && !(ti.count > 0)) continue;
      casters.push(mesh);
    }
    return casters;
  }

  function markShadowReceivers(on) {
    const recv = !!on;
    if (ground) ground.receiveShadows = recv;
    if (terrain?.meshes) {
      for (const root of terrain.meshes) {
        forEachMesh(root, (m) => {
          m.receiveShadows = recv && !isBackdropMesh(m) && !m._skipShadowReceive;
        });
      }
    }
    for (const batch of typeBatches.values()) {
      for (const mesh of vatPartMeshes(batch)) mesh.receiveShadows = recv;
    }
    if (fallback?.mesh) fallback.mesh.receiveShadows = recv;
    buildingProps.forEachShadowMesh?.((mesh) => {
      mesh.receiveShadows = recv;
    });
    agoraProps.forEachShadowMesh?.((mesh) => {
      mesh.receiveShadows = recv;
    });
  }

  /** New board meshes must run through the material swap after receiveShadows is set. */
  function requeueTerrainShadowReceivers() {
    const q = scene._materialSwapQueue;
    if (!Array.isArray(q) || !terrain?.meshes) return;
    for (const root of terrain.meshes) {
      forEachMesh(root, (mesh) => {
        if (!mesh.receiveShadows || isBackdropMesh(mesh)) return;
        if (!q.includes(mesh)) q.push(mesh);
      });
    }
  }

  function sameCasterList(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  /**
   * Cascades are fit once at boot from the loading-screen board. A later map
   * (1v1, unit tester, stress) pulls the camera farther than that, and every
   * sample past shadowMaxZ falls outside the last slice and comes back fully lit.
   */
  function syncShadowCoverage() {
    const cfg = shadowGen?._config;
    if (!cfg) return;
    const half = fieldSnap
      ? Math.max(worldHalfFFromField(fieldSnap), worldHalfZFFromField(fieldSnap))
      : Math.max(tableHalfF, tableHalfZF);
    const radius = camera?.radius;
    // Headset: the range follows head height in coarse steps (xrShadowCover),
    // so the near slice sharpens as you drop toward the board.
    let cover;
    const ring = terrainChunkLodSpec(fieldSnap);
    if (xrEye() && xrFit._cover > 0) {
      cover = xrFit._cover;
    } else if (ring) {
      // Far tiles are the flat table. Fit the cascades to the camera plus the
      // kept ring, in steps, so a zoom eases instead of refitting every frame.
      const reach = (Number.isFinite(radius) ? radius : 0) + Math.sqrt(ring.keepSq);
      cover = Math.ceil(Math.max(reach, 80) / 128) * 128;
    } else {
      // Normal boards stay on the board-sized fit. Tracking the live camera
      // distance here refit the opening scene's cascades every frame.
      cover = Math.max(half * 2.75, 80);
    }
    if (cfg._shadowMaxZ !== cover) cfg._shadowMaxZ = cover;
  }

  function shadowCasterReady(mesh) {
    return !!mesh?.material?._buildGroup?._materialFamily;
  }

  function installShadowCasters(list) {
    shadowCasterList = list;
    setShadowTaskCasterMeshes(shadowGen, shadowCasterList);
    // The setter sets _preloadPending and the shadow pass skips until that
    // promise resolves - after this frame's execute. Map loads change the
    // caster list in beforeRender, so the pass skips the frame that should
    // re-record and the new board keeps an empty map. Modules are already
    // loaded once a task exists.
    if (shadowGen._shadowTaskState) shadowGen._preloadPending = undefined;
    scene._renderableVersion = (scene._renderableVersion | 0) + 1;
  }

  function applyShadowState() {
    // Never detach the generator or pass an empty caster list - both broke Lite
    // CSM (billboard pipeline crash, or near-cascade dead / far still lit).
    // Off = dummy caster only (cheap map fill) + receivers cleared (fully lit).
    syncShadowCoverage();
    if (++shadowBookkeepingPasses >= SHADOW_BOOKKEEPING_SAFETY_PASSES) {
      shadowBookkeepingPasses = 0;
      invalidateShadowCasterBookkeeping();
    }
    if (!shadowsEnabled) {
      if (!sameCasterList(shadowCasterList, SHADOW_CASTERS_OFF)) {
        try {
          installShadowCasters(SHADOW_CASTERS_OFF);
        } catch {
          shadowCasterList = SHADOW_CASTERS_OFF;
        }
      }
      markShadowReceivers(false);
      return;
    }
    markShadowReceivers(true);
    const ready = [];
    const found = collectShadowCasters();
    for (let i = 0; i < found.length; i++) {
      if (shadowCasterReady(found[i])) ready.push(found[i]);
    }
    const next = ready.length ? ready : SHADOW_CASTERS_OFF;
    if (!sameCasterList(shadowCasterList, next)) {
      try {
        installShadowCasters(next);
      } catch (err) {
        // Progressive boot: caster list included a mesh Lite can't shadow yet.
        console.warn('[boot] setShadowTaskCasterMeshes failed; keeping prior casters', err);
        try {
          installShadowCasters(SHADOW_CASTERS_OFF);
        } catch {
          shadowCasterList = SHADOW_CASTERS_OFF;
        }
      }
    }
  }

  // Receivers must be flagged before register so Lite builds shadow sampling in.
  flushPendingShadowNotes();
  markShadowReceivers(true);
  applyShadowState();

  let frameCb = null;
  let frameCpuTimingEnabled = false;
  let frameCpuTimingLast = null;
  /** @type {Map<number, { x: number, z: number, radius: number, generation: number, endsAtMs: number }>} */
  const groundFires = new Map();
  // Continuous FX intervals come from fxQuality (settings slider); see applyFxQuality.
  /** Match sim FIRE_ZONE_TTL (100 ticks @ 20Hz). */
  const FIRE_ZONE_VISUAL_MS = 5000;

  function applyUnitMeshVisibility() {
    for (const batch of typeBatches.values()) {
      for (const mesh of vatPartMeshes(batch)) {
        const count = mesh.thinInstances?.count ?? 0;
        mesh.visible = unitsEnabled && count > 0;
      }
    }
    if (fallback?.mesh) {
      const count = fallback.mesh.thinInstances?.count ?? 0;
      fallback.mesh.visible = unitsEnabled && count > 0;
    }
    for (const mesh of selRingParts) {
      const count = mesh.thinInstances?.count ?? 0;
      mesh.visible = unitsEnabled && !screenshotHudHidden && count > 0;
    }
    carryLoads.setVisible(unitsEnabled);
  }

  onBeforeRender(scene, (deltaMs) => {
    const timeCpuFrame = frameCpuTimingEnabled;
    const hookT0 = timeCpuFrame ? performance.now() : 0;
    if (xrEye()) {
      poseXrShadowCamera();
      scene.camera = xrFit;
      syncShadowCoverage();
    } else if (scene.camera !== camera) scene.camera = camera;
    // Stepped on large boards, fixed on normal ones. A still camera does not write.
    syncShadowCoverage();
    const shadowT1 = timeCpuFrame ? performance.now() : 0;
    // Celestial spin demo (no-op unless toggled). Uses wall-clock delta so the
    // sun keeps sweeping even when the sim is paused.
    celestial.update(deltaMs);
    const celestialT1 = timeCpuFrame ? performance.now() : 0;
    const terrainTiming = terrain?.update?.(viewCamera(), deltaMs, timeCpuFrame);
    const terrainT1 = timeCpuFrame ? performance.now() : 0;
    fogApi?.updateLod?.(viewCamera(), deltaMs);
    const scenePrepT1 = timeCpuFrame ? performance.now() : 0;
    // Freeze FX aging while sim is paused so bolts/trails don't burn out.
    const fxDt = fxPaused ? 0 : deltaMs;
    buildingProps.update?.(fxDt);
    const fxStep = Math.min(100, Math.max(0, fxDt));
    particleClockMs += fxStep;
    if (fxStep > 0) buildingFire.tick(fxStep / 1000);
    const buildingFxT1 = timeCpuFrame ? performance.now() : 0;
    let emitFxT1 = buildingFxT1;
    let particlesT1 = buildingFxT1;
    if (fxEnabled) {
      // Quality slider scales all socket cadences (default unitFxIntervalMs=80 → 1×).
      const cadenceScale = Math.max(0.5, (unitFxIntervalMs || 80) / 80);
      socketFireElapsed += fxDt;
      socketSmokeElapsed += fxDt;
      if (socketFireElapsed >= SOCKET_FX_CADENCE.fire * cadenceScale) {
        socketFireElapsed = 0;
        emitUnitSocketFire('fire');
        emitBuildingSocketFx('fire');
        emitDoodadSocketFx('fire');
        emitBuildingDamageFire();
      }
      if (socketSmokeElapsed >= SOCKET_FX_CADENCE.smoke * cadenceScale) {
        socketSmokeElapsed = 0;
        emitUnitSocketFire('smoke');
        emitBuildingSocketFx('smoke');
      }
      // Sparkle / tree tongues / ground patches are sampled every frame so
      // they don't pop on the shared 70ms camp tick.
      if (fxStep > 0) {
        emitUnitSocketFire('sparkle', fxStep);
        emitBuildingSocketFx('sparkle', fxStep);
        emitBurningTreeFires(fxStep);
        emitGroundFirePatches(fxStep);
      }
      emitFxT1 = timeCpuFrame ? performance.now() : 0;
      particles.update(fxDt);
      particlesT1 = timeCpuFrame ? performance.now() : 0;
      unitAuras.update(fxDt);
    }
    const ambientFxT1 = timeCpuFrame ? performance.now() : 0;
    agoraProps.update?.(viewCamera());
    monkLobFx.update(fxDt);
    sporeBloomFx.update(fxDt, fxSimTick);
    locustFx.update(fxDt);
    mushrooms?.commit?.();
    frogRenderer.advance(fxDt);
    arrowTrails.update(fxDt);
    arrowTrails.commit();
    priestFx.update(fxDt, cameraEyePos());
    priestFx.commit();
    lightningBolts.update(fxDt);
    lightningBolts.commit();
    if (lightningFlash > 0.001) {
      sky.intensity = skyBaseIntensity + lightningFlash * 1.8;
      lightningFlash *= Math.exp(-fxDt * 0.012);
    } else if (lightningFlash !== 0) {
      lightningFlash = 0;
      sky.intensity = skyBaseIntensity;
    }
    const worldFxT1 = timeCpuFrame ? performance.now() : 0;
    if (vatEnabled && !fxPaused) {
      const dt = Math.min(0.1, Math.max(0, deltaMs / 1000));
      for (const batch of typeBatches.values()) {
        if (batch.vatParts?.length) {
          for (const part of batch.vatParts) part.handle.update(dt);
        } else {
          batch.vatHandle?.update?.(dt);
        }
      }
    }
    const appT0 = timeCpuFrame ? performance.now() : 0;
    if (frameCb) frameCb(deltaMs);
    const appT1 = timeCpuFrame ? performance.now() : 0;
    // After sync so helix puffs spawn on this frame's orb, not last frame's.
    fireballFx.update(fxDt);
    if (timeCpuFrame) {
      const hookT1 = performance.now();
      frameCpuTimingLast = {
        preAppMs: appT0 - hookT0,
        scenePrepMs: scenePrepT1 - hookT0,
        shadowMs: shadowT1 - hookT0,
        celestialMs: celestialT1 - shadowT1,
        terrainMs: terrainT1 - celestialT1,
        terrainGlintMs: terrainTiming?.glintMs ?? 0,
        terrainBackdropMs: terrainTiming?.backdropMs ?? 0,
        terrainSceneryMs: terrainTiming?.sceneryMs ?? 0,
        sceneryAnimationMs: terrainTiming?.sceneryAnimationMs ?? 0,
        sceneryLodMs: terrainTiming?.sceneryLodMs ?? 0,
        sceneryHarvestMs: terrainTiming?.sceneryHarvestMs ?? 0,
        sceneryShownMs: terrainTiming?.sceneryShownMs ?? 0,
        terrainLodMs: terrainTiming?.lodMs ?? 0,
        terrainDoodadsMs: terrainTiming?.doodadsMs ?? 0,
        fogLodMs: scenePrepT1 - terrainT1,
        ambientFxMs: ambientFxT1 - scenePrepT1,
        buildingFxMs: buildingFxT1 - scenePrepT1,
        emitFxMs: emitFxT1 - buildingFxT1,
        particlesMs: particlesT1 - emitFxT1,
        auraUpdateMs: ambientFxT1 - particlesT1,
        worldFxMs: worldFxT1 - ambientFxT1,
        vatMs: appT0 - worldFxT1,
        appMs: appT1 - appT0,
        postAppMs: hookT1 - appT1,
        hookTotalMs: hookT1 - hookT0,
      };
    }
  });

  /** First-sight bursts so new tree / ground fires don't trickle in. */
  const groundFirePrimed = new Set();
  const treeFirePrimed = new Set();
  /** First time this burning tree was drawn — smoke warm-up does not need sim burn. */
  const treeSmokeWarmMs = new Map();
  /** Reused so a burning grove does not allocate a list every frame. */
  const treeFireVisible = [];
  const groundFireVisible = [];

  function nearCamera(x, y, z) {
    const eye = cameraEyePos();
    if (!eye || !(fxDistanceSq > 0)) return true;
    return particleEyeDistSq(eye, x, y, z) <= fxDistanceSq;
  }

  /** Burning trees: a few tongues through the trunk and inner canopy. */
  function emitBurningTreeFires(dtMs) {
    if (!socketFireEnabled) return;
    const period = SOCKET_FX_CADENCE.fire * Math.max(0.5, (unitFxIntervalMs || 80) / 80);
    const eye = cameraEyePos();
    const visible = treeFireVisible;
    visible.length = 0;
    terrain?.forEachBurningTree?.((tree) => {
      const cy = treeCrownCenterY(tree.y, tree.stockScale);
      if (!nearCamera(tree.x, cy, tree.z)) return;
      let dist = 0;
      if (eye) {
        dist = Math.sqrt(particleEyeDistSq(eye, tree.x, cy, tree.z));
      }
      tree.dist = dist;
      visible.push(tree);
    });
    const burning = visible.length;
    if (!burning) {
      treeFirePrimed.clear();
      treeSmokeWarmMs.clear();
      return;
    }
    const seen = new Set();
    for (let t = 0; t < burning; t++) {
      const tree = visible[t];
      const key = `${(tree.x * 2) | 0}:${(tree.z * 2) | 0}`;
      seen.add(key);
      const prime = !treeFirePrimed.has(key);
      treeFirePrimed.add(key);
      if (!treeSmokeWarmMs.has(key)) treeSmokeWarmMs.set(key, particleClockMs);
      const smokeAgeMs = particleClockMs - treeSmokeWarmMs.get(key);
      const smokeBuild = treeCanopySmokeBuild(smokeAgeMs, tree.burn);
      const detail = treeFireDetail(tree.dist, burning);
      const slot = ((tree.x * 2) | 0) * 17 + ((tree.z * 2) | 0);
      const salt = tree.x * 0.013 + tree.z * 0.021;
      const tongue = {
        density: detail.density,
        wisps: detail.wisps,
        size: detail.size,
        embers: detail.embers,
        plumeMul: detail.plumeMul,
      };
      // A grove igniting on one frame used to dump 4–6 full campfires per tongue.
      const burst = burning > 8 ? 1 : 2;
      let flameTicks = 0;
      forEachTreeFireAnchor(tree, (site) => {
        const hits = prime
          ? burst
          : socketPhaseHits(slot, site.index, period, dtMs, salt);
        flameTicks += hits;
        const flameScale = site.scale * 1.15;
        const flameY = site.y + site.scale * 0.14;
        for (let h = 0; h < hits; h++) {
          emitSocketFlame(site.x, flameY, site.z, flameScale, 'torch', tongue);
        }
      }, treeFireAnchorIndices(detail.anchorCount));
      if (detail.smoke) {
        const build = flameTicks > 0
          ? Math.max(smokeBuild, 0.48)
          : smokeBuild;
        const smokeCadence = period * 2.4;
        const smokeTick = flameTicks > 0
          && (prime || socketPhaseHits(slot, 4, smokeCadence, dtMs, salt + 0.17) > 0);
        if (smokeTick && build > 0) {
          forEachTreeFireAnchor(tree, (site) => {
            if (!site.smoke) return;
            const flameScale = site.scale * 1.15;
            const smokeY = site.y + site.scale * 0.05;
            const smokeScale = flameScale * (0.88 + 0.32 * build);
            const wind = (slot % 97) * 0.041;
            emitSocketFlame(site.x, smokeY, site.z, smokeScale, 'smoke', {
              canopySmoke: true,
              smokeBuild: build,
              smokeWind: wind,
              smokeSlot: slot,
              density: Math.min(1, detail.density * (0.5 + 0.5 * build)),
              plumeMul: 1 + (detail.plumeMul - 1) * build * 0.85,
            });
          }, [4]);
        }
      }
    }
    for (const key of treeFirePrimed) {
      if (!seen.has(key)) treeFirePrimed.delete(key);
    }
    for (const key of treeSmokeWarmMs) {
      if (!seen.has(key)) treeSmokeWarmMs.delete(key);
    }
  }

  /**
   * Warlock ground fire: camp-sized hearths, each on its own phase so the
   * patch doesn't pop as one beat.
   */
  function emitGroundFirePatches(dtMs) {
    if (!socketFireEnabled) return;
    const period = Math.max(24, groundFireIntervalMs || SOCKET_FX_CADENCE.fire);
    const s = SOCKET_FX_INHERENT * MODEL_BASE_SCALE;
    const eye = cameraEyePos();
    const visible = groundFireVisible;
    visible.length = 0;
    for (const [slot, fire] of groundFires) {
      const remain = fire.endsAtMs - particleClockMs;
      if (remain <= 0) {
        groundFires.delete(slot);
        continue;
      }
      const gy = groundYAt(fire.x, fire.z) + 0.15;
      if (!nearCamera(fire.x, gy, fire.z)) continue;
      let dist = 0;
      if (eye) {
        dist = Math.sqrt(particleEyeDistSq(eye, fire.x, gy, fire.z));
      }
      visible.push({ slot, fire, gy, remain, dist });
    }
    const patches = visible.length;
    if (!patches) {
      groundFirePrimed.clear();
      return;
    }
    const seen = new Set();
    for (let p = 0; p < patches; p++) {
      const item = visible[p];
      const { slot, fire, gy, remain, dist } = item;
      const fade = Math.max(0, Math.min(1, remain / (FIRE_ZONE_VISUAL_MS * 0.85)));
      const detail = groundFireDetail(dist, patches);
      const sites = fade < 0.15 ? 1 : detail.sites;
      const rad = Math.min(2.4, Math.max(1.5, (fire.radius || 4) * 0.48));
      const burst = patches > 4 ? 2 : 4;
      for (let i = 0; i < sites; i++) {
        const key = `${slot}:${i}`;
        seen.add(key);
        const prime = !groundFirePrimed.has(key);
        groundFirePrimed.add(key);
        const ang = (i / 4) * Math.PI * 2 + (slot + 1) * 0.7;
        const x = i === 0 ? fire.x : fire.x + Math.cos(ang) * rad;
        const z = i === 0 ? fire.z : fire.z + Math.sin(ang) * rad;
        const hits = prime
          ? burst
          : socketPhaseHits(slot, i, period, dtMs, 0.31);
        if (!hits) continue;
        for (let h = 0; h < hits; h++) {
          emitSocketFlame(x, gy, z, s, 'torch', { density: detail.density });
        }
      }
    }
    if (!seen.size) {
      groundFirePrimed.clear();
      return;
    }
    for (const key of groundFirePrimed) {
      if (!seen.has(key)) groundFirePrimed.delete(key);
    }
  }

  /**
   * Inherent FX size before empty scale. Blender empties are often ~0.3–0.5;
   * this keeps the effect readable at those sizes while empty scale still
   * relative-tunes them.
   */
  const SOCKET_FX_INHERENT = 3.0;

  /**
   * Map authored empty names → FX style + default size. The name is the only
   * thing that picks a style; nothing downstream rewrites it based on what the
   * socket is attached to. Add a style here rather than branching at the
   * emitter, and keep new names clear of the words already matched below.
   * Supported: smoke_anchor*, fire_anchor*, torch_anchor*, hex_anchor*,
   * sparkle_anchor* (spawn_* ignored).
   * Final size = inherent × styleBase × emptyScale × instanceScale.
   * @returns {{ style: string, base: number } | null}
   */
  function socketFxKind(name) {
    if (!name || /spawn/i.test(name)) return null;
    if (/smoke/i.test(name)) return { style: 'smoke', base: 1.15 };
    if (/sparkle/i.test(name)) return { style: 'sparkle', base: 1.0 };
    if (/hex/i.test(name)) return { style: 'hex', base: 0.8 };
    if (/fire|torch/i.test(name)) return { style: 'torch', base: 1.0 };
    return null;
  }

  function instanceUniformScale(m, o) {
    const s =
      (Math.hypot(m[o], m[o + 1], m[o + 2]) +
        Math.hypot(m[o + 4], m[o + 5], m[o + 6]) +
        Math.hypot(m[o + 8], m[o + 9], m[o + 10])) /
      3;
    return Number.isFinite(s) && s > 1e-6 ? s : 1;
  }

  /**
   * Cadence groups, not styles: hex and torch both tick at the fire rate.
   * @param {'fire' | 'smoke' | 'sparkle'} group
   */
  function socketMatchesGroup(style, group) {
    if (group === 'smoke') return style === 'smoke';
    if (group === 'sparkle') return style === 'sparkle';
    return style === 'hex' || style === 'torch';
  }

  function socketsHaveGroup(sockets, group) {
    for (let s = 0; s < sockets.length; s++) {
      const kind = socketFxKind(sockets[s].name);
      if (kind && socketMatchesGroup(kind.style, group)) return true;
    }
    return false;
  }

  /**
   * How many times this socket's sparkle clock wrapped in `dtMs`.
   * Weyl (golden-ratio) offset so consecutive slots land evenly around the
   * period instead of bursting on the same frame.
   */
  function socketPhaseHits(slot, sockIndex, periodMs, dtMs, salt = 0) {
    if (!(dtMs > 0) || !(periodMs > 0)) return 0;
    const x = (slot + 1) * 0.6180339887498949 + (sockIndex + 1) * 0.41421356237 + salt;
    const u = x - Math.floor(x);
    const t1 = particleClockMs + u * periodMs;
    const hits = Math.floor(t1 / periodMs) - Math.floor((t1 - dtMs) / periodMs);
    return hits > 0 ? Math.min(hits, 3) : 0;
  }

  function sparklePeriodMs() {
    return SOCKET_FX_CADENCE.sparkle * Math.max(0.5, (unitFxIntervalMs || 80) / 80);
  }

  /** Constant FX at unit empties for one cadence group. */
  function emitUnitSocketFire(group, dtMs = 0) {
    if (!socketFireEnabled) return;
    // Always camera-gate continuous FX (scenery LOD_ENABLED is a separate switch).
    const eye = cameraEyePos();
    const distSq = fxDistanceSq;
    const staggerSparkle = group === 'sparkle';
    const period = staggerSparkle ? sparklePeriodMs() : 0;
    for (const batch of typeBatches.values()) {
      const sockets = batch.fxSockets;
      if (!sockets?.length || !socketsHaveGroup(sockets, group)) continue;
      const count = batch.mesh?.thinInstances?.count ?? 0;
      const m = batch.matrices;
      for (let slot = 0; slot < count; slot++) {
        const o = slot * 16;
        if (!(m[o + 15] > 0)) continue;
        if (eye && distSq > 0) {
          if (particleEyeDistSq(eye, m[o + 12], m[o + 13], m[o + 14]) > distSq) continue;
        }
        if (!allowContinuousFx()) continue;
        const instScale = instanceUniformScale(m, o);
        for (let s = 0; s < sockets.length; s++) {
          const sock = sockets[s];
          const kind = socketFxKind(sock.name);
          if (!kind || !socketMatchesGroup(kind.style, group)) continue;
          const hits = staggerSparkle
            ? socketPhaseHits(slot, s, period, dtMs)
            : 1;
          if (!hits) continue;
          // Socket x/y/z is the empty origin (world translation from bake).
          const lx = sock.x;
          const ly = sock.y;
          const lz = sock.z;
          const wx = m[o + 12] + m[o] * lx + m[o + 8] * lz;
          const wy = m[o + 13] + m[o + 5] * ly;
          const wz = m[o + 14] + m[o + 2] * lx + m[o + 10] * lz;
          const sockScale = Number.isFinite(sock.scale) && sock.scale > 1e-6 ? sock.scale : 1;
          const scale = SOCKET_FX_INHERENT * kind.base * sockScale * instScale;
          for (let h = 0; h < hits; h++) emitSocketFlame(wx, wy, wz, scale, kind.style);
        }
      }
    }
  }

  /** Planted-torch fire_anchor. Same socket recipe as a building empty. */
  function emitDoodadSocketFx(group) {
    if (!socketFireEnabled) return;
    const eye = cameraEyePos();
    const distSq = fxDistanceSq;
    terrain?.forEachDoodadFx?.((m, slot, sockets) => {
      const o = slot * 16;
      if (eye && distSq > 0) {
        if (particleEyeDistSq(eye, m[o + 12], m[o + 13], m[o + 14]) > distSq) return;
      }
      if (!allowContinuousFx()) return;
      const instScale = instanceUniformScale(m, o);
      for (let s = 0; s < sockets.length; s++) {
        const sock = sockets[s];
        const kind = socketFxKind(sock.name);
        if (!kind || !socketMatchesGroup(kind.style, group)) continue;
        const lx = sock.x;
        const ly = sock.y;
        const lz = sock.z;
        const wx = m[o + 12] + m[o] * lx + m[o + 8] * lz;
        const wy = m[o + 13] + m[o + 5] * ly;
        const wz = m[o + 14] + m[o + 2] * lx + m[o + 10] * lz;
        const sockScale = Number.isFinite(sock.scale) && sock.scale > 1e-6 ? sock.scale : 1;
        const scale = SOCKET_FX_INHERENT * kind.base * sockScale * instScale;
        emitSocketFlame(wx, wy, wz, scale, kind.style);
      }
    });
  }

  /** Building empties for one cadence group (spawn_* ignored). */
  function emitBuildingSocketFx(group, dtMs = 0) {
    if (!socketFireEnabled) return;
    const eye = cameraEyePos();
    const distSq = fxDistanceSq;
    const staggerSparkle = group === 'sparkle';
    const period = staggerSparkle ? sparklePeriodMs() : 0;
    buildingProps.forEachFxInstance?.((_typeId, m, slot, sockets) => {
      if (staggerSparkle && !socketsHaveGroup(sockets, group)) return;
      const o = slot * 16;
      if (eye && distSq > 0) {
        if (particleEyeDistSq(eye, m[o + 12], m[o + 13], m[o + 14]) > distSq) return;
      }
      if (!allowContinuousFx()) return;
      const instScale = instanceUniformScale(m, o);
      const typeSalt = typeof _typeId === 'string'
        ? _typeId.length * 0.173 + (_typeId.charCodeAt(0) || 0) * 0.011
        : (_typeId | 0) * 0.173;
      for (let s = 0; s < sockets.length; s++) {
        const sock = sockets[s];
        const kind = socketFxKind(sock.name);
        if (!kind) continue;
        if (!socketMatchesGroup(kind.style, group)) continue;
        const hits = staggerSparkle
          ? socketPhaseHits(slot, s, period, dtMs, typeSalt)
          : 1;
        if (!hits) continue;
        const lx = sock.x;
        const ly = sock.y;
        const lz = sock.z;
        const wx = m[o + 12] + m[o] * lx + m[o + 8] * lz;
        const wy = m[o + 13] + m[o + 5] * ly;
        const wz = m[o + 14] + m[o + 2] * lx + m[o + 10] * lz;
        const sockScale = Number.isFinite(sock.scale) && sock.scale > 1e-6 ? sock.scale : 1;
        const scale = SOCKET_FX_INHERENT * kind.base * sockScale * instScale;
        for (let h = 0; h < hits; h++) emitSocketFlame(wx, wy, wz, scale, kind.style);
      }
    });
  }

  function emitDamageFlame(p) {
    const y = groundYAt(p.x, p.z) + p.yOff;
    const eye = cameraEyePos();
    const distSq = fxDistanceSq;
    if (eye && distSq > 0) {
      if (particleEyeDistSq(eye, p.x, y, p.z) > distSq) return;
    }
    if (!allowContinuousFx()) return;
    if (p.blaze) {
      emitSocketFlame(p.x, y, p.z, p.scale, 'torch', { density: 1, wisps: 6, embers: true });
      return;
    }
    // Hit sparks stay little torches, not a second camp hearth.
    emitSocketFlame(p.x, y, p.z, p.scale, 'torch', { density: 0.8, wisps: 2, embers: false });
  }

  /** Perimeter campfires on wounded buildings (no baked fire_anchor). */
  function emitBuildingDamageFire() {
    if (!socketFireEnabled) return;
    buildingFire.forEachLivePatch((p) => {
      if (Math.random() > 0.38 + p.intensity * 0.62) return;
      emitDamageFlame(p);
    });
  }

  /**
   * Layered socket FX (classic game-fire recipe):
   * hot core + rising flame tongues + ember sparks; smoke is separate soft puffs.
   * Density scales with fxEmitChance so low FX settings stay cheap.
   */
  /**
   * @param {{ density?: number, wisps?: number, size?: number, embers?: boolean, plumeMul?: number }} [opts]
   *   density multiplies the quality-tier keep chance. Camp sockets omit it.
   *   plumeMul stretches rise height (burning trees).
   */
  function emitSocketFlame(x, y, z, scale, style, opts) {
    const s = Math.max(0.12, scale);
    if (style === 'smoke') {
      if (opts?.canopySmoke) {
        emitCanopySmoke(x, y, z, s, opts);
        return;
      }
      emitSocketSmoke(x, y, z, s, opts);
      return;
    }
    if (style === 'sparkle') {
      emitSocketSparkle(x, y, z, s);
      return;
    }
    emitSocketFire(x, y, z, s, style === 'hex', opts);
  }

  /** Wisps per fire tick - density is what separates a body of flame from a streamer. */
  const FIRE_WISPS_PER_TICK = 5;
  /**
   * Wide discs pooled at the socket. Wisps are born inside this pool rather
   * than in empty air, which is what stops each one reading as a circle
   * popping into existence at the base. Roughly two of every three ticks
   * against a multi-second life: churn rate is what reads as boiling, not
   * population.
   */
  const FIRE_BASE_CHANCE = 0.7;
  /** Ember rolls per fire tick - see the loop for the per-roll chance. */
  const FIRE_EMBERS_PER_TICK = 2;

  /**
   * Spawn angle for the next wisp: two out-of-step sweeps rather than a steady
   * precession, so the spoke licks back and forth across ~±90° and never
   * completes a turn (a full rotation reads as a spinning streamer, not fire).
   * Clock-derived rather than a counter so sockets appearing or dying cannot
   * desync it; position seeds the phase to keep neighbours out of lockstep.
   */
  function fireSpokeAngle(x, z) {
    const t = particleClockMs / 1000;
    const phase = x * 0.7139 + z * 1.3157;
    return (
      phase +
      1.15 * Math.sin(t * 2.1 + phase) +
      0.45 * Math.sin(t * 3.7 + phase * 2.3)
    );
  }

  /**
   * @param {boolean} hex Arcane white-blue with ink beads, vs orange hearth.
   * @param {{ density?: number, wisps?: number, size?: number, embers?: boolean, plumeMul?: number }} [opts]
   */
  function emitSocketFire(x, y, z, s, hex, opts) {
    const densityMul = opts && opts.density != null ? opts.density : 1;
    const dens = Math.min(1, fxEmitChance * densityMul);
    if (!(dens > 0)) return;
    const wispCount = opts?.wisps ?? FIRE_WISPS_PER_TICK;
    const sizeMul = opts?.size ?? 1;
    const plume = Math.max(1, opts?.plumeMul ?? 1);
    const lifeStretch = 1 + (plume - 1) * 0.55;
    if (Math.random() < FIRE_BASE_CHANCE * dens) {
      const bSize = (0.32 + Math.random() * 0.22) * s;
      particles.emit({
        ...puffSprite(0.6),
        cullMin: SOCKET_FX_CULL_MIN,
        // Sunk by a fraction of the disc's own width, so only the top of the
        // pool shows and discs surface into the flame instead of appearing in
        // mid-air. Tied to bSize so resizing cannot bury or float the pool.
        position: [
          x + (Math.random() - 0.5) * 0.22 * s,
          y - bSize * (0.2 + Math.random() * 0.3),
          z + (Math.random() - 0.5) * 0.22 * s,
        ],
        velocity: [
          (Math.random() - 0.5) * 0.08 * s,
          (0.5 + Math.random() * 0.6) * s * plume,
          (Math.random() - 0.5) * 0.08 * s,
        ],
        gravity: [0, 0.1, 0],
        color: hex ? [0.72, 0.9, 1, 0.33] : [1, 0.72, 0.24, 0.34],
        lifetime: (1.8 + Math.random() * 1.2) * lifeStretch,
        startSize: bSize,
        // Collapses to a tenth of its width, so the pool narrows to a point as
        // it climbs instead of carrying a slab of fire upward.
        endSize: bSize * (0.06 + Math.random() * 0.09),
        drag: 1.6,
      });
    }
    // Wisps land in a band around the sweeping spoke and curl as they climb,
    // so the column reads as arcs of fire built from plain round particles.
    const spoke = fireSpokeAngle(x, z);
    for (let i = 0; i < wispCount; i++) {
      if (Math.random() > dens) continue;
      const ang = spoke + (Math.random() - 0.5) * 0.85;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      const rad = (0.04 + Math.random() * 0.12) * s;
      const swirl = (0.2 + Math.random() * 0.26) * s;
      const outward = (0.04 + Math.random() * 0.12) * s;
      const roll = Math.random();
      // Tuned against the soft sprite's squared falloff so ~60 overlapping
      // wisps leave the plume reading as colour while the base clips to white.
      const color = hex
        ? roll > 0.55
          ? [0.7, 0.92, 1, 0.22]
          : roll > 0.2
            ? [0.4, 0.7, 1, 0.19]
            : [1, 1, 1, 0.26]
        : roll > 0.55
          ? [1, 0.88, 0.3, 0.23]
          : roll > 0.22
            ? [1, 0.42, 0.05, 0.22]
            : [0.9, 0.14, 0.02, 0.18];
      // Wisps are deliberately small against the column they build: structure
      // is only visible while the flame stands several diameters tall.
      const size = (0.11 + Math.random() * 0.12) * s * sizeMul;
      particles.emit({
        ...puffSprite(),
        cullMin: SOCKET_FX_CULL_MIN,
        position: [x + cs * rad, y + Math.random() * 0.06 * s, z + sn * rad],
        // Mostly tangential with a little outward drift - drag bleeds the
        // swirl off early, leaving a curved kick rather than an orbit.
        velocity: [
          cs * outward - sn * swirl,
          (0.63 + Math.random() * 0.81) * s * plume,
          sn * outward + cs * swirl,
        ],
        // Weak buoyancy against heavy drag: wisps coast up, then hang and fade
        // near the top instead of streaming off it.
        gravity: [0, (hex ? 0.12 : 0.18) / Math.sqrt(plume), 0],
        color,
        // Lifetime × wisps-per-tick sets the live count (~100 per socket).
        lifetime: (1.2 + Math.random() * 0.9) * lifeStretch,
        startSize: size,
        endSize: size * (0.35 + Math.random() * 0.25),
        drag: 1.5,
      });
    }
    if (hex) emitStaffInkDrip(x, y, z, s, dens);
    // Embers - small, drift sideways more than up. Rolled per tick rather than
    // per wisp, so wisp density changes do not multiply the sparks. Two rolls
    // rather than a single higher chance: pairs read as a spit of sparks.
    if (opts?.embers === false) return;
    for (let i = 0; i < FIRE_EMBERS_PER_TICK; i++) {
      if (Math.random() > 0.22 * dens) continue;
      const eAng = Math.random() * Math.PI * 2;
      const kick = (0.2 + Math.random() * 0.4) * s;
      particles.emit({
        cullMin: SOCKET_FX_CULL_MIN,
        position: [x, y + 0.04 * s, z],
        velocity: [
          Math.cos(eAng) * kick,
          (0.4 + Math.random() * 0.6) * s * Math.sqrt(plume),
          Math.sin(eAng) * kick,
        ],
        gravity: [0, 0.1, 0],
        color: hex
          ? [0.75, 0.92, 1, 0.55]
          : [1, 0.7, 0.2, 0.55],
        lifetime: (0.7 + Math.random() * 0.5) * lifeStretch,
        startSize: (0.035 + Math.random() * 0.04) * s,
        endSize: 0.01 * s,
        drag: 0.5,
      });
    }
  }

  /**
   * Hex fire only: a bead of ink gathers under the flame, swells, then falls.
   * Alpha blend is required - additive black draws nothing. Solid (no fadeOut)
   * so the drop stays inky against the white flame right up to the ground,
   * where killY culls it. A shrunken cousin of the spore-bloom tree drips.
   */
  function emitStaffInkDrip(x, y, z, s, dens) {
    if (Math.random() > 0.12 * dens) return;
    const hang = 0.18 + Math.random() * 0.22;
    const peak = (0.11 + Math.random() * 0.06) * s;
    particles.emit({
      blend: 'alpha',
      hard: true,
      fadeOut: false,
      killY: groundYAt(x, z) - 0.2,
      // Sits below the socket so beads bud off the underside of the flame
      // rather than out of its bright core, where they read as holes.
      position: [
        x + (Math.random() - 0.5) * 0.18 * s,
        y - (0.18 + Math.random() * 0.08) * s,
        z + (Math.random() - 0.5) * 0.18 * s,
      ],
      velocity: [0, (-0.05 - Math.random() * 0.1) * s, 0],
      // Far gentler than the tree drips: this one only falls a metre or two,
      // and at their gravity it would be a single blurred frame.
      gravity: [0, -9 - Math.random() * 5, 0],
      color: [0, 0, 0, 1],
      hangTime: hang,
      lifetime: hang + 1.6,
      startSize: (0.05 + Math.random() * 0.04) * s,
      peakSize: peak,
      endSize: peak,
      drag: 0.05,
    });
  }

  /** Puff rolls per chimney tick; later rolls are coin flips, see the loop. */
  const SMOKE_PUFFS_PER_TICK = 3;

  /** Crown billows — few loose puffs that shear and climb, not a tight chimney stack. */
  function emitCanopySmoke(x, y, z, s, opts) {
    const build = Math.max(0, Math.min(1, opts?.smokeBuild ?? 1));
    const dens = Math.min(1, fxEmitChance * (opts?.density ?? 1));
    if (!(dens > 0) || build <= 0 || Math.random() > dens) return;
    const plume = Math.max(1, opts?.plumeMul ?? 1);
    const capS = s * (0.95 + 0.52 * build);
    const windA = (opts?.smokeWind ?? 0) + Math.random() * 0.6;
    const slotBias = ((opts?.smokeSlot ?? 0) % 11) * 0.57;
    const spawnA = windA + Math.PI * 0.55 + slotBias + (Math.random() - 0.5) * 0.85;
    const spawnR = capS * (0.38 + Math.random() * 0.48);
    const end = (1.12 + Math.random() * 0.52) * capS * Math.min(plume, 1.55);
    const start = end * (0.06 + Math.random() * 0.05);
    const a = 0.44 + 0.16 * build;
    const shear = (0.22 + Math.random() * 0.38) * capS;
    const rise = (0.22 + Math.random() * 0.34) * capS * plume;
    const gx = Math.cos(windA) * shear;
    const gz = Math.sin(windA) * shear;
    const life = 3.0 + Math.random() * 2.4 * (0.55 + 0.45 * build);
    const fadeIn = 0.85 + Math.random() * 0.65;
    const spawnY = y - capS * (0.2 + Math.random() * 0.16);
    particles.emit({
      ...puffSprite(0.32),
      cullMin: SOCKET_FX_CULL_MIN,
      blend: 'alpha',
      fadeIn,
      fadeOut: true,
      position: [
        x + Math.cos(spawnA) * spawnR,
        spawnY,
        z + Math.sin(spawnA) * spawnR,
      ],
      velocity: [
        gx * 0.75 + Math.cos(spawnA) * (0.1 + Math.random() * 0.12) * capS,
        rise,
        gz * 0.75 + Math.sin(spawnA) * (0.1 + Math.random() * 0.12) * capS,
      ],
      gravity: [Math.cos(windA) * 0.04, 0.08, Math.sin(windA) * 0.04],
      color: [0.24, 0.24, 0.26, a],
      lifetime: life,
      startSize: start,
      endSize: end,
      drag: 0.14,
    });
    if (Math.random() < 0.22 * build * dens) {
      const ang = spawnA + (Math.random() - 0.5) * 1.6;
      const r2 = spawnR * (0.72 + Math.random() * 0.45);
      particles.emit({
        ...puffSprite(0.28),
        cullMin: SOCKET_FX_CULL_MIN,
        blend: 'alpha',
        fadeIn: fadeIn * 0.9,
        fadeOut: true,
        position: [
          x + Math.cos(ang) * r2,
          spawnY - capS * 0.06,
          z + Math.sin(ang) * r2,
        ],
        velocity: [
          gx * 0.6 + Math.cos(ang) * (0.08 + Math.random() * 0.14) * capS,
          rise * (0.8 + Math.random() * 0.3),
          gz * 0.6 + Math.sin(ang) * (0.08 + Math.random() * 0.14) * capS,
        ],
        gravity: [gx * 0.1, 0.06, gz * 0.1],
        color: [0.2, 0.2, 0.22, a * 0.85],
        lifetime: life * 0.92,
        startSize: start * 0.95,
        endSize: end * 1.05,
        drag: 0.12,
      });
    }
  }

  function emitSocketSmoke(x, y, z, s, opts) {
    const dens = Math.min(1, fxEmitChance * (opts?.density ?? 1));
    const plume = Math.max(1, opts?.plumeMul ?? 1);
    const lifeStretch = 1 + (plume - 1) * 0.65;
    // Slow chimney rhythm: a puff every ~240ms tick, often doubled or
    // tripled. Thickness comes from puffs overlapping each other, not from
    // raising their alpha, which would only darken the column rather than
    // fill it out.
    for (let i = 0; i < SMOKE_PUFFS_PER_TICK; i++) {
      if (Math.random() > (i === 0 ? 1 : i === 1 ? 0.75 : 0.5) * dens) continue;
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * 0.1 * s;
      const drift = 0.08 + Math.random() * 0.2;
      const start = (0.28 + Math.random() * 0.22) * s;
      const end = (1.0 + Math.random() * 0.8) * s * plume;
      particles.emit({
        ...puffSprite(0.9),
        cullMin: SOCKET_FX_CULL_MIN,
        blend: 'alpha',
        fadeOut: true,
        position: [
          x + Math.cos(ang) * rad,
          y + Math.random() * 0.05 * s,
          z + Math.sin(ang) * rad,
        ],
        velocity: [
          Math.cos(ang) * drift,
          (0.4 + Math.random() * 0.55) * s * plume,
          Math.sin(ang) * drift,
        ],
        gravity: [0, 0.18 / Math.sqrt(plume), 0],
        color:
          Math.random() > 0.5
            ? [0.42, 0.42, 0.45, 0.34]
            : [0.28, 0.28, 0.3, 0.28],
        lifetime: (2.2 + Math.random() * 1.4) * lifeStretch,
        startSize: start,
        endSize: end,
        drag: 0.35,
      });
    }
    if (Math.random() < 0.2 * dens) {
      particles.emit({
        ...puffSprite(0.9),
        cullMin: SOCKET_FX_CULL_MIN,
        blend: 'alpha',
        fadeOut: true,
        position: [x, y + 0.04 * s, z],
        velocity: [
          (Math.random() - 0.5) * 0.15,
          (0.25 + Math.random() * 0.3) * s * plume,
          (Math.random() - 0.5) * 0.15,
        ],
        gravity: [0, 0.12 / Math.sqrt(plume), 0],
        color: [0.18, 0.18, 0.2, 0.4],
        lifetime: (1.2 + Math.random() * 0.6) * lifeStretch,
        startSize: 0.2 * s,
        endSize: 0.6 * s * plume,
        drag: 0.5,
      });
    }
  }

  function emitSocketSparkle(x, y, z, s) {
    const dens = Math.min(1, fxEmitChance);
    // One star per due tick (phase-hashed upstream). A rest or extra spit
    // keeps the cloud from reading as a metronome.
    const extra = Math.random() < 0.18 * dens ? 1 : 0;
    const n = extra + (Math.random() < 0.9 * dens ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * 0.18 * s;
      const roll = Math.random();
      particles.emit({
        cullMin: SOCKET_FX_CULL_MIN,
        blend: 'alpha',
        shape: 'star',
        fadeOut: true,
        position: [
          x + Math.cos(ang) * rad,
          y + Math.random() * 0.1 * s,
          z + Math.sin(ang) * rad,
        ],
        velocity: [
          (Math.random() - 0.5) * 0.4 * s,
          (0.3 + Math.random() * 0.6) * s,
          (Math.random() - 0.5) * 0.4 * s,
        ],
        gravity: [0, 0.06, 0],
        color:
          roll > 0.66
            ? [1, 0.95, 0.55, 0.9]
            : roll > 0.33
              ? [0.75, 0.55, 1, 0.85]
              : [0.55, 0.9, 1, 0.85],
        lifetime: 0.35 + Math.random() * 0.7,
        startSize: (0.14 + Math.random() * 0.16) * s,
        endSize: 0.02 * s,
        drag: 0.7,
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 3.2,
      });
    }
  }

  // Lite only runs material-group builders during register. Phase B adds the first
  // PBR meshes (units/buildings) after `_built` - without a primed PBR group,
  // render-task pending resolve throws (no group.r / _rebuildSingle).
  {
    const white = createTexture2DFromPixels(
      engine,
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      { minFilter: 'linear', magFilter: 'linear' },
    );
    const orm = createTexture2DFromPixels(
      engine,
      new Uint8Array([255, 128, 0, 255]),
      1,
      1,
      { minFilter: 'linear', magFilter: 'linear' },
    );
    const prime = createSphere(engine, { diameter: 0.05, segments: 4 });
    prime.name = 'pbr-group-prime';
    prime.material = createPbrMaterial({
      name: 'pbr-group-prime',
      baseColorTexture: white,
      ormTexture: orm,
      baseColorFactor: [1, 1, 1, 1],
      metallicFactor: 0,
      roughnessFactor: 1,
      doubleSided: true,
      occlusionStrength: 0,
    });
    prime.visible = false;
    prime.pickable = false;
    prime.receiveShadows = false;
    prime.position.y = -1000;
    addToScene(scene, prime);
  }

  await registerSceneWithShadowSupport(scene);
  bootLog('scene registered (first paint ready)');
  // GPU picker retained for USE_GPU_PICK / dumpPickBench - not created on the live CPU path.
  const gpuPicker = USE_GPU_PICK ? createGpuPicker(scene) : null;

  /**
   * Lite's pick walks `scene.meshes` by captured length and reads `.pickable`
   * without null-checks. Under load (async mesh churn) a hole throws - treat
   * as miss instead of an uncaught rejection on click.
   */
  async function safePickAsync(x, y, opts) {
    if (!gpuPicker) return null;
    try {
      return await pickAsync(gpuPicker, x, y, opts);
    } catch {
      return null;
    }
  }

  function canvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const width = rect.width || canvas.clientWidth;
    const height = rect.height || canvas.clientHeight;
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
      width,
      height,
      aspect: width / height,
    };
  }

  function flushVatParams(batch) {
    if (!batch.vatDirty) return;
    if (!batch.vatHandle && !batch.vatParts?.length) return;
    const n = batch.mesh.thinInstances?.count ?? batch.gpuCapacity;
    const params = batch.vatParams.subarray(0, n * 4);
    if (batch.vatParts?.length) {
      for (const part of batch.vatParts) part.handle.setInstances(params);
    } else {
      batch.vatHandle.setInstances(params);
    }
    batch.vatDirty = false;
  }

  function easeOutCubic(t) {
    const u = 1 - t;
    return 1 - u * u * u;
  }

  function easeOutBack(t) {
    const c = 1.70158;
    const u = t - 1;
    return 1 + (c + 1) * u * u * u + c * u * u;
  }

  function clearOrderMatrix(matrices) {
    for (let k = 0; k < 16; k++) matrices[k] = 0;
  }

  function writeSpinAt(matrices, x, y, z, scale, spinYaw) {
    if (scale <= 1e-4) {
      clearOrderMatrix(matrices);
      return;
    }
    const c = Math.cos(spinYaw);
    const s = Math.sin(spinYaw);
    matrices[0] = c * scale;
    matrices[1] = 0;
    matrices[2] = -s * scale;
    matrices[3] = 0;
    matrices[4] = 0;
    matrices[5] = scale;
    matrices[6] = 0;
    matrices[7] = 0;
    matrices[8] = s * scale;
    matrices[9] = 0;
    matrices[10] = c * scale;
    matrices[11] = 0;
    matrices[12] = x;
    matrices[13] = y;
    matrices[14] = z;
    matrices[15] = 1;
  }

  function hideOrderMarker() {
    if (!orderMarkerShown) return;
    clearOrderMatrix(orderMatrices);
    setThinInstanceColor(orderMarker, 0, 1, 1, 1, 0);
    markThinInstanceSlotDirty(orderMarker, 0);
    orderMarkerShown = false;
  }

  /**
   * Slam / pop / shrink. Tip on the eye→hit ray (click screen XY) near the camera.
   * World scale ∝ placeDist → steady on-screen size at any zoom / click distance.
   */
  function updateOrderMarker() {
    if (!SHOW_ORDER_ARROWS || !orderPing) {
      hideOrderMarker();
      return;
    }
    const elapsed = performance.now() - orderPing.started;
    if (elapsed >= ORDER_TOTAL_MS) {
      orderPing = null;
      hideOrderMarker();
      return;
    }

    const x = orderPing.x;
    const z = orderPing.z;
    const gy = (Number.isFinite(orderPing.y) ? orderPing.y : groundYAt(x, z)) + FOOT_CLEARANCE;
    const eye = cameraEyePos();

    let animScale = 1;
    // Relative spin during pop; settles to 0 so the face stays camera-facing.
    const spinDir = orderPing.spinDir || 1;
    let spinOffset = 0;

    if (elapsed < ORDER_POP_MS) {
      const u = elapsed / ORDER_POP_MS;
      const pop = easeOutBack(Math.min(1, u));
      animScale = 2.4 - 1.4 * pop;
      // Ease-out spin into face - more turns + longer pop reads clearly.
      spinOffset = spinDir * (1 - easeOutCubic(u)) * ORDER_SPIN_RAD;
    } else if (elapsed < ORDER_POP_MS + ORDER_HOLD_MS) {
      animScale = 1;
      spinOffset = 0;
    } else {
      const u = (elapsed - ORDER_POP_MS - ORDER_HOLD_MS) / ORDER_FADE_MS;
      animScale = Math.max(0, 1 - u * u);
      spinOffset = spinDir * u * 0.45;
    }

    const dx = x - eye.x;
    const dy = gy - eye.y;
    const dz = z - eye.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const placeDist = Math.min(ORDER_MARKER_HUD_DIST, dist * 0.45);
    // scale / placeDist is constant → same pixels whether zoomed in or out.
    const scale = Math.max(
      0,
      animScale * ORDER_MARKER_BASE_SCALE * (placeDist / ORDER_MARKER_HUD_DIST),
    );
    if (scale <= 1e-4) {
      hideOrderMarker();
      return;
    }

    const inv = 1 / dist;
    const tipX = eye.x + dx * inv * placeDist;
    const tipY = eye.y + dy * inv * placeDist;
    const tipZ = eye.z + dz * inv * placeDist;
    // Origin so the tip vertex lands on the ray (Y spin only - tip is on local Y).
    const ox = tipX;
    const oy = tipY - orderTipLocalY * scale;
    const oz = tipZ;

    if (useOrderTarget) {
      // target.glb is flat on YZ (thin on X) - yaw so local +X faces the camera.
      const faceYaw = Math.atan2(-(eye.z - oz), eye.x - ox);
      writeSpinAt(orderMatrices, ox, oy, oz, scale, faceYaw + spinOffset);
    } else {
      writeFlatRing(orderMatrices, 0, tipX, tipZ, 10 * scale, RING_DIAM, RING_H, tipY);
    }
    const tint = RING_TINT[orderPing.tint] ?? RING_TINT.white;
    setThinInstanceColor(orderMarker, 0, tint[0], tint[1], tint[2], 1);
    markThinInstanceSlotDirty(orderMarker, 0);
    orderMarkerShown = true;
  }

  function unitPingBoost(started, now) {
    const t = now - started;
    if (t >= UNIT_PING_MS) return 1;
    const u = t / UNIT_PING_MS;
    const wave = Math.abs(Math.cos(u * Math.PI * UNIT_PING_PULSES));
    return 1 + wave * wave * UNIT_PING_PEAK;
  }

  function writeUnitPing(i, ping, boost) {
    const slot = entitySlot[i];
    if (slot < 0) return;
    const key = entityBatchKey[i];
    const batch = (key != null ? typeBatches.get(key) : null) ?? fallback;
    if (!batch) return;
    const r = ping.r * boost;
    const g = ping.g * boost;
    const b = ping.b * boost;
    const parts = tintableParts(batch);
    if (parts?.length) {
      for (const part of parts) {
        if (part.isTeamColor) {
          setThinInstanceColor(part.mesh, slot, r, g, b, ping.a);
        } else {
          setThinInstanceColor(part.mesh, slot, boost, boost, boost, ping.a);
        }
        markThinInstanceSlotDirty(part.mesh, slot);
      }
      return;
    }
    if (batch.mesh) {
      setThinInstanceColor(batch.mesh, slot, r, g, b, ping.a);
      markThinInstanceSlotDirty(batch.mesh, slot);
    }
  }

  function snapshotUnitPing(i) {
    const slot = entitySlot[i];
    if (slot < 0) return null;
    const key = entityBatchKey[i];
    const batch = (key != null ? typeBatches.get(key) : null) ?? fallback;
    const c = batch?.colors;
    const o = slot * 4;
    if (!c || o + 3 >= c.length) return { started: performance.now(), r: 1, g: 1, b: 1, a: 1 };
    return { started: performance.now(), r: c[o], g: c[o + 1], b: c[o + 2], a: c[o + 3] };
  }

  function updateUnitPings() {
    if (unitPings.size === 0) return;
    const now = performance.now();
    for (const [i, ping] of unitPings) {
      const boost = unitPingBoost(ping.started, now);
      writeUnitPing(i, ping, boost);
      if (now - ping.started >= UNIT_PING_MS) unitPings.delete(i);
    }
  }

  function flushAllBatches() {
    updateOrderMarker();
    if (screenshotHudHidden) {
      if (buildingRadial.isOpen()) buildingRadial.hide();
      if (actionRadial.isOpen()) actionRadial.hide();
      selectionHud.clear();
      controlGroupHud.clear();
      resourcePileHud.clear?.();
      screenDomHud.clear?.();
      storySpeechWorld.clear?.();
      xrFade.update?.();
      sceneConfirm.clear?.();
    } else {
      if (buildingRadial.isOpen()) {
        buildingRadial.update?.(viewCamera());
      }
      if (actionRadial.isOpen()) {
        actionRadial.update?.(viewCamera());
      }
      const hudCamera = hudViewCamera();
      const fadeCovering = (xrFade.opacity?.() ?? 0) > 0.2;
      selectionHud.update?.(hudCamera);
      if (xrEye()) controlGroupHud.clear();
      else controlGroupHud.update?.(hudCamera);
      if (fadeCovering) {
        resourcePileHud.clear?.();
        screenDomHud.clear?.();
      } else {
        resourcePileHud.update?.(hudCamera, !!xrEye());
        screenDomHud.update?.(hudCamera, !!xrEye());
      }
      storySpeechWorld.update?.();
      xrFade.update?.();
      sceneConfirm.update?.(viewCamera());
    }
    syncGamepadCursor();
    syncSelectionBoxOverlay();
    buildingProps.updateHarvestPing?.();
    updateUnitPings();
    for (const batch of typeBatches.values()) {
      flushVatParams(batch);
      // Unit matrices: markThinInstanceSlotDirty on write - do not flushThinInstances
      // (that API forces a full-buffer upload every call).
    }
    if (ringColorsDirty) {
      pushSelRingColors();
      ringColorsDirty = false;
    }
    if (screenshotHudHidden) {
      for (const mesh of selRingParts) mesh.visible = false;
      if (orderMarker) orderMarker.visible = false;
      workRadiusRings.clear();
      objectiveRings.clear();
      agoraCaptureRings.clear();
    }
    // Selection / order matrices marked dirty on write.
    pickHitboxes.commit();
    holyShields.commit();
    workRadiusRings.commit();
    objectiveRings.commit();
    agoraCaptureRings.commit();
    carryLoads.commit();
    projectileRenderer.commit();
    frogRenderer.sync();
    frogRenderer.commit();
    arrowTrails.commit();
    priestFx.commit();
    lightningBolts.commit();
    if (shadowsEnabled) applyShadowState();
  }

  function ensureSelRingCapacity(needed) {
    const n = Math.max(0, needed | 0);
    if (n <= ringCap) return;
    const oldCap = ringCap;
    const newCap = capacityFor(n, { initial: oldCap });
    const nextMatrices = new Float32Array(newCap * 16);
    nextMatrices.set(ringMatrices.subarray(0, oldCap * 16));
    ringMatrices = nextMatrices;
    for (let p = 0; p < ringColorBufs.length; p++) {
      const next = new Float32Array(newCap * 4);
      next.set(ringColorBufs[p].subarray(0, oldCap * 4));
      ringColorBufs[p] = next;
    }
    const nextShown = new Uint8Array(newCap);
    nextShown.set(ringShown.subarray(0, oldCap));
    ringShown = nextShown;
    ringCap = newCap;
    for (let p = 0; p < selRingParts.length; p++) {
      const mesh = selRingParts[p];
      setThinInstances(mesh, ringMatrices, newCap);
      setThinInstanceColors(mesh, ringColorBufs[p]);
      // setThinInstances adopts the buffer length as the draw count.
      setThinInstanceCount(mesh, selRingLiveCount);
    }
  }

  function setSelRingCount(n) {
    const count = Math.max(0, n | 0);
    ensureSelRingCapacity(count);
    selRingLiveCount = count;
    for (const mesh of selRingParts) setThinInstanceCount(mesh, count);
  }

  function noteSelectionRing(i, visible) {
    if (i < 0) return;
    if (i >= ringShown.length) ensureSelRingCapacity(i + 1);
    const next = nextSelectionRingDrawCount(ringShown, i, visible, selRingLiveCount);
    if (next !== selRingLiveCount) setSelRingCount(next);
  }

  /** Hide every unit collar - table reset zeros CPU selection without a deselect edge. */
  function clearSelectionRings() {
    ringMatrices.fill(0);
    ringShown.fill(0);
    for (const mesh of selRingParts) {
      setThinInstances(mesh, ringMatrices, ringCap);
    }
    setSelRingCount(0);
    selectionHud.setGroups?.([]);
  }

  function pushSelRingColors() {
    for (let p = 0; p < selRingParts.length; p++) {
      setThinInstanceColors(selRingParts[p], ringColorBufs[p]);
    }
  }

  function writeInstanceAt(i, typeId, owner, x, z, diameter, yaw = 0, moving = false, loft = 0, pitch = 0, roll = 0, groundYOverride = NaN, carrying = false, chopping = false, walkRate = 1, attacking = false, meshScale = 1) {
    // Retired entities have no slot on purpose. Report success so the caller's
    // unmapped tally does not read this as a broken mapping and force a rebuild.
    if (entityRetired[i]) return true;
    const slot = entitySlot[i];
    if (slot < 0) return false;
    const key = entityBatchKey[i] ?? batchKey(typeId, owner);
    const batch = typeBatches.get(key) ?? fallback;
    if (!batch) return false;
    const tiCount = batch.mesh.thinInstances?.count ?? 0;
    if (slot >= tiCount) return false;
    const def = getUnitDef(typeId);
    const zoomS = currentUnitZoomScale(def);
    writeBatchInstance(batch, slot, x, z, diameter, yaw, moving, batch === fallback, loft, pitch, roll, groundYOverride, carrying, chopping, walkRate, attacking, zoomS, meshScale);
    if (monkLobFx.isFlying(i)) monkLobFx.notePose(i, x, z);
    if (diameter > 0.05) {
      const gy = Number.isFinite(groundYOverride) ? groundYOverride : groundYAt(x, z);
      mushrooms?.noteHeadPose?.(
        i,
        x,
        gy + loft,
        z,
        yaw,
        Math.max(0.7, diameter * 0.3) * zoomS,
        (def.pickHeight ?? 1.1) * 1.85 * zoomS,
      );
    }
    return true;
  }

  /**
   * @param {Uint8Array | number[] | null} [drawable] 0 = entity is retired: it keeps its
   *   id for the rest of the match but must not hold a thin-instance slot. Sim entity ids
   *   are never recycled, so without this every corpse stays in the color pass and in
   *   every shadow cascade for the rest of the match.
   */
  function mapEntitySlots(count, typesArr, ownersArr, drawable) {
    lastMapCount = count;
    lastMapTypes = typesArr;
    lastMapOwners = ownersArr ?? null;
    lastMapDrawable = drawable ?? null;
    ensureEntityCapacity(count);
    scheduleBatchesForTypes(count, typesArr, ownersArr);

    entitySlot.fill(-1);
    entityBatchKey.fill(null);
    entityRetired.fill(0);
    retiredEntities = 0;
    const nextByBase = new Map();
    for (let i = 0; i < count; i++) {
      if (drawable && !drawable[i]) {
        entityRetired[i] = 1;
        retiredEntities++;
        continue;
      }
      const type = Number(typesArr[i]);
      const owner = ownersArr ? Number(ownersArr[i]) : 0;
      const key = batchKey(type, owner);
      if (!nextByBase.has(key)) nextByBase.set(key, []);
      nextByBase.get(key).push(i);
    }

    /** @type {Set<string | number>} */
    const usedKeys = new Set();

    for (const [baseKey, entityIds] of nextByBase) {
      // VAT shards: `${type:owner}#shard` created at boot when count > vatInstanceCap.
      const typeFromKey = Number(String(baseKey).split(':')[0]);
      const sharded = typeBatches.has(vatShardKey(baseKey, 0));
      if (sharded || (isVatUnitType(typeFromKey) && !typeBatches.has(baseKey))) {
        const chunks = chunkIds(entityIds, vatInstanceCap);
        for (let shard = 0; shard < chunks.length; shard++) {
          const key = chunks.length === 1 && typeBatches.has(baseKey)
            ? baseKey
            : vatShardKey(baseKey, shard);
          const batch = typeBatches.get(key);
          if (!batch) continue;
          usedKeys.add(key);
          const slice = chunks[shard];
          resizeTypeBatch(batch, slice, { preallocKoth });
          for (let s = 0; s < slice.length; s++) {
            entitySlot[slice[s]] = s;
            entityBatchKey[slice[s]] = key;
          }
          if (batch.vatHandle) {
            batch.vatDirty = true;
            flushVatParams(batch);
          }
        }
        continue;
      }

      const batch = typeBatches.get(baseKey);
      if (batch) {
        usedKeys.add(baseKey);
        resizeTypeBatch(batch, entityIds, { preallocKoth });
        for (let s = 0; s < entityIds.length; s++) {
          entitySlot[entityIds[s]] = s;
          entityBatchKey[entityIds[s]] = baseKey;
        }
        if (batch.vatHandle) {
          batch.vatDirty = true;
          flushVatParams(batch);
        }
      }
    }

    for (const [key, batch] of typeBatches) {
      if (!usedKeys.has(key)) {
        batch.entityIds = [];
        batch.mappedSize = 0;
        if (preallocKoth) {
          resizeTypeBatch(batch, [], { preallocKoth: true });
        } else {
          for (const mesh of vatPartMeshes(batch)) setThinInstanceCount(mesh, 0);
        }
      }
    }

    const unmapped = [];
    for (let i = 0; i < count; i++) {
      if (entityRetired[i]) continue;
      if (entitySlot[i] < 0) unmapped.push(i);
    }

    // Sphere fallback only for types with no model. Pending VAT/static loads stay
    // invisible until their template arrives (then remapped).
    if (unmapped.length > 0 && fallback) {
      const fbIds = unmapped.filter((i) => {
        const t = Number(typesArr[i]);
        return !isVatUnitType(t) && !hasUnitModel(t);
      });
      resizeTypeBatch(fallback, fbIds, { preallocKoth: false });
      for (let s = 0; s < fbIds.length; s++) {
        entitySlot[fbIds[s]] = s;
        entityBatchKey[fbIds[s]] = null;
      }
    }

    return unmapped.filter((i) => entitySlot[i] < 0);
  }

  /**
   * Desktop orbit projection, or the headset frustum once XR is presenting.
   * Canvas pixels stay the NDC axes, so a panel laid out on the monitor
   * sits on the same edges of the eye view and moves with the head.
   */
  function hudViewProjection(width, height) {
    const w = width > 0 ? width : 1;
    const h = height > 0 ? height : 1;
    const xr = xrEye();
    if (!xr) return getViewProjectionMatrix(camera, w / h);
    const proj = xrHudProjection();
    xrHudCam.fov = proj.fov;
    xrHudCam.nearPlane = camera.nearPlane;
    xrHudCam.farPlane = camera.farPlane;
    const ver = xrEyeVersion();
    if (ver !== xrHudEyeVer) {
      xrHudWorld.set(xr.worldMatrix);
      xrHudVer += 1;
      xrHudCam._viewVer = -1;
      xrHudCam._projVer = -1;
      xrHudCam._vpVer = -1;
      xrHudEyeVer = ver;
    }
    return getViewProjectionMatrix(xrHudCam, proj.aspect);
  }

  function floatingHudViewProjection(width, height) {
    const w = width > 0 ? width : 1;
    const h = height > 0 ? height : 1;
    const xr = xrHudEye();
    if (!xr) return getViewProjectionMatrix(camera, w / h);
    const proj = xrHudProjection();
    xrFloatingHudCam.fov = proj.fov;
    xrFloatingHudCam.nearPlane = camera.nearPlane;
    xrFloatingHudCam.farPlane = camera.farPlane;
    const ver = xrEyeVersion();
    if (ver !== xrFloatingHudEyeVer) {
      xrFloatingHudWorld.set(xr.worldMatrix);
      xrFloatingHudVer += 1;
      xrFloatingHudCam._viewVer = -1;
      xrFloatingHudCam._projVer = -1;
      xrFloatingHudCam._vpVer = -1;
      xrFloatingHudEyeVer = ver;
    }
    return getViewProjectionMatrix(xrFloatingHudCam, proj.aspect);
  }

  function viewProjection() {
    const { aspect } = canvasCoords(0, 0);
    return getViewProjectionMatrix(camera, aspect);
  }

  /** One rect + one VP - reuse across a box-select sweep. */
  function screenProjection(width, height) {
    let w = width;
    let h = height;
    if (!(w > 0) || !(h > 0)) {
      const cc = canvasCoords(0, 0);
      w = cc.width;
      h = cc.height;
    }
    return {
      vp: getViewProjectionMatrix(camera, w / h),
      width: w,
      height: h,
    };
  }

  const screenOut = { x: 0, y: 0 };

  function writeBatchInstance(batch, slot, x, z, diameter, yaw, moving, useSphereY, loft = 0, pitch = 0, roll = 0, groundYOverride = NaN, carrying = false, chopping = false, walkRate = 1, attacking = false, zoomOverride = NaN, meshScale = 1) {
    const baseGy = Number.isFinite(groundYOverride) ? groundYOverride : groundYAt(x, z);
    const gy = baseGy + (loft || 0);
    let animateVat = diameter > 0;
    if (LOD_ENABLED && animateVat) {
      const eye = cameraEyePos();
      const edx = eye.x - x;
      const edy = eye.y - gy;
      const edz = eye.z - z;
      animateVat = edx * edx + edy * edy + edz * edz <= VAT_DISTANCE_SQ;
    }

    const zoomS = Number.isFinite(zoomOverride) && zoomOverride > 0 ? zoomOverride : currentUnitZoomScale();
    if (useSphereY) {
      const scale = (diameter / batch.baseSize) * zoomS;
      const o = slot * 16;
      if (scale <= 0) {
        for (let k = 0; k < 16; k++) batch.matrices[o + k] = 0;
        syncVatSlot(batch, slot, false, false, false, false, 1, false);
        for (const mesh of vatPartMeshes(batch)) markThinInstanceSlotDirty(mesh, slot);
        return;
      }
      const stretch = moving ? 1.14 : 1;
      const narrow = moving ? 0.9 : 1;
      const sx = scale * narrow;
      const sy = scale;
      const sz = scale * stretch;
      const cy = Math.cos(yaw);
      const syw = Math.sin(yaw);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const cr = Math.cos(roll);
      const sr = Math.sin(roll);
      const y = gy + FOOT_CLEARANCE + diameter * 0.5 * zoomS;
      const x0x = cy;
      const x0z = -syw;
      const y0x = syw * sp;
      const y0y = cp;
      const y0z = cy * sp;
      const z0x = syw * cp;
      const z0y = -sp;
      const z0z = cy * cp;
      batch.matrices[o] = (x0x * cr + y0x * sr) * sx;
      batch.matrices[o + 1] = (y0y * sr) * sx;
      batch.matrices[o + 2] = (x0z * cr + y0z * sr) * sx;
      batch.matrices[o + 3] = 0;
      batch.matrices[o + 4] = (-x0x * sr + y0x * cr) * sy;
      batch.matrices[o + 5] = (y0y * cr) * sy;
      batch.matrices[o + 6] = (-x0z * sr + y0z * cr) * sy;
      batch.matrices[o + 7] = 0;
      batch.matrices[o + 8] = z0x * sz;
      batch.matrices[o + 9] = z0y * sz;
      batch.matrices[o + 10] = z0z * sz;
      batch.matrices[o + 11] = 0;
      batch.matrices[o + 12] = x;
      batch.matrices[o + 13] = y;
      batch.matrices[o + 14] = z;
      batch.matrices[o + 15] = 1;
    } else if (diameter <= 0) {
      writeUnitMatrix(batch.matrices, slot, x, z, 0, yaw, false, gy, pitch, roll);
    } else {
      const scale = (batch.vatScale ?? 1) * zoomS * (meshScale > 0 ? meshScale : 0);
      const lift = (batch.vatFootLift ?? 0) + (batch.meshLift ?? 0) * scale;
      writeUnitMatrix(batch.matrices, slot, x, z, scale, yaw, false, gy + lift, pitch, roll);
    }

    syncVatSlot(batch, slot, diameter > 0 && moving, animateVat, carrying, chopping, walkRate, attacking);
    for (const mesh of vatPartMeshes(batch)) markThinInstanceSlotDirty(mesh, slot);
  }

  /** VAT state: idle / walk / carry / chop / attack, high bit frozen (fps=0) beyond VAT distance. */
  function syncVatSlot(batch, slot, moving, animate, carrying = false, chopping = false, walkRate = 1, attacking = false) {
    if (!batch.vatHandle || slot >= batch.vatMoving.length) return;
    const want = vatWant(!!moving, !!carrying, !!animate, !!chopping, !!attacking);
    const clip = clipForVatState(batch, want);
    const clipId = want & ~VAT_FROZEN;
    const walkClip = clipId === VAT_CLIP.WALK || clipId === VAT_CLIP.CARRY_WALK;
    const fps = (want & VAT_FROZEN) !== 0
      ? 0
      : walkClip
        ? vatWalkFps(clip.fps, walkRate)
        : clip.fps;
    const prev = batch.vatMoving[slot];
    const prevFps = batch.vatParams[slot * 4 + 3];
    if (prev === want && Math.abs(prevFps - fps) < 0.08) return;
    if (clipId === VAT_CLIP.ATTACK && (prev & ~VAT_FROZEN) !== VAT_CLIP.ATTACK) {
      batch.vatPhase[slot] = 0;
    }
    batch.vatMoving[slot] = want;
    writeVatSlotParams(batch.vatParams, slot, clip, batch.vatPhase[slot], fps);
    batch.vatDirty = true;
  }

  async function upgradeHudMeshes() {
    try {
      const parts = await loadBakedUnitMeshParts(engine, SELECTION_COLLAR_URL);
      if (!parts.length) return;
      for (const mesh of selRingParts) {
        mesh.visible = false;
        setThinInstanceCount(mesh, 0);
      }
      selRingParts = parts;
      useCollar = true;
      collarBandColors = [];
      for (const mesh of selRingParts) {
        collarBandColors.push(authoredCollarBandColor(mesh.material));
        mesh.material = makeCollarTintMaterial();
        setThinInstances(mesh, ringMatrices, ringCap);
        setThinInstanceCount(mesh, selRingLiveCount);
        addToScene(scene, mesh);
      }
      while (ringColorBufs.length < selRingParts.length) {
        ringColorBufs.push(new Float32Array(ringCap * 4));
      }
      writeSelRingColors(selRingLiveCount, 'white');
      pushSelRingColors();
      ringColorsDirty = true;
    } catch (err) {
      console.warn('Selection collar model failed (keeping disc):', SELECTION_COLLAR_URL, err);
    }

    try {
      const markerParts = await loadBakedUnitMeshParts(engine, ORDER_MARKER_URL);
      const marker = markerParts[0];
      if (!marker) throw new Error('order marker mesh missing');
      const mat = marker.material;
      if (mat) {
        applyUnlitHudMaterial(mat);
        if ('alpha' in mat) mat.alpha = 1;
        if (mat.emissiveColor) mat.emissiveColor = [0, 0, 0];
      }
      orderTipLocalY = marker.boundMin?.[1] ?? 0;
      if (marker.position) {
        marker.position.x = 0;
        marker.position.y = 0;
        marker.position.z = 0;
        marker.markLocalDirty?.();
      }
      orderMarker.visible = false;
      setThinInstanceCount(orderMarker, 0);
      orderMarker = marker;
      useOrderTarget = true;
      setThinInstances(orderMarker, orderMatrices, 1);
      setThinInstanceColors(orderMarker, new Float32Array([1, 1, 1, 0]));
      addToScene(scene, orderMarker);
      orderMarkerShown = false;
    } catch (err) {
      console.warn('Order marker model failed (keeping disc):', ORDER_MARKER_URL, err);
    }
  }

  let engineStarted = false;

  /** Resolves when heavy boot assets are in - safe to unlock input. */
  let resolveInteractive = /** @type {(v?: void) => void} */ (() => {});
  const interactiveReady = new Promise((resolve) => {
    resolveInteractive = resolve;
  });

  /**
   * After the board is playable, decode remaining unit / building GLBs one
   * asset per frame - no scene meshes. Instantiating them here would pin the
   * loading-screen 1v1 (hidden thin-instances still hit writeBuffer). A later
   * match place() / batch create hits the CPU cache and writes owner colors.
   */
  async function warmRoster() {
    try {
      if (buildingProps?.prefetchProgressive) {
        await buildingProps.prefetchProgressive();
        bootLog('roster buildings');
      }
      for (const url of [...Object.values(UNIT_MODEL_URLS), ...allDlcMeshUrls()]) {
        await prefetchBakedMesh(engine, url);
        await afterPaint();
      }
      bootLog('roster units');
    } catch (err) {
      console.warn('[boot] roster warm failed', err);
    }
  }

  // Phase B - background loads; do not gate start()/first paint.
  // World scenery (3D trees/rocks) finishes before unit templates so the board
  // reads as place-first. Interactive unlocks once agora/building systems exist
  // and live units have started loading - remaining roster warms on the
  // loading-screen match, one asset per frame.
  void (async () => {
    try {
      await sceneryModelsReady;
      bootLog('scenery models');

      void scheduleBatchesForTypes(capacity, types, opts.owners);

      const propsP = Promise.all([
        createFrogRenderer(engine, scene, groundYAt, frogLandBurst),
        createMushroomPreviews(engine, scene, groundYAt),
        createAgoraProps(engine, scene, terrainYAt, {
          emit: (init) => particles.emit(init),
          emitBurst: (init) => particles.emitBurst(init),
        }),
        createBuildingProps(engine, scene, groundYAt, {
          emit: (init) => particles.emit(init),
          emitBurst: (init) => particles.emitBurst(init),
          localPlayerId,
          resolveModelUrl: resolveBuildingUrl,
        }),
        upgradeHudMeshes(),
      ]).then(async ([frogs, shrooms, agoras, buildings]) => {
        frogRenderer = frogs;
        if (pendingFrogUpdates.length) {
          frogRenderer.applyUpdates(pendingFrogUpdates);
          pendingFrogUpdates.length = 0;
        }
        mushrooms = shrooms;
        agoraProps = agoras;
        buildingProps = buildings;
        if (pendingAgoras) agoraProps.place(pendingAgoras);
        if (pendingRallyFlags) agoraProps.placeRallyFlags?.(pendingRallyFlags);
        // Progressive place - do not await every type before unlocking.
        if (pendingBuildings) {
          void buildingProps.place(pendingBuildings).then(() => {
            buildingProps.forEachShadowMesh?.(noteShadowMesh);
            invalidateShadowCasterBookkeeping();
            if (shadowsEnabled) applyShadowState();
          });
        }
        pendingAgoras = null;
        pendingRallyFlags = null;
        pendingBuildings = null;
        agoraProps.forEachShadowMesh?.(noteShadowMesh);
        buildingProps.forEachShadowMesh?.(noteShadowMesh);
        invalidateShadowCasterBookkeeping();
        if (shadowsEnabled) applyShadowState();
        bootLog('buildings + props');
      });

      void (async () => {
        try {
          const font = await buildingMenuFontPromise;
          radialScreen.font = font;
          floatingHudScreen.font = font;
          const [buildMenu, actionMenu, selHud] = await Promise.all([
            createSceneBuildMenu(engine, scene, groundYAt, radialScreen),
            createSceneActionMenu(engine, scene, groundYAt, radialScreen),
            createSelectionHud(engine, scene, floatingHudScreen),
          ]);
          buildingRadial = buildMenu;
          actionRadial = actionMenu;
          selectionHud = selHud;
          buildingRadial.registerLabels?.();
          actionRadial.registerLabels?.();
          selectionHud.registerLabels?.();
          sceneConfirm.ensureText?.();
          sceneConfirm.registerLabels?.();
          bootLog('command menus');
        } catch (err) {
          console.error('[boot] radials failed', err);
        }
      })();

      await propsP;
      bootLog('phase B core complete');
    } catch (err) {
      console.error('[boot] phase B failed', err);
    } finally {
      bootLog('interactive');
      resolveInteractive();
      void warmRoster();
    }
  })();

  return {
    engine,
    scene,
    camera,
    cameraController,

    groundHeight(x, z) {
      return groundYAt(x, z);
    },

    /** World ray (unit direction) onto the field, or null when it points at the sky.
     *  Hits past the board are cut off a bit beyond the rim. */
    rayToGround(ray) {
      if (!ray) return null;
      const hit = fieldSnap ? rayHitTerrain(ray, (x, z) => groundYAt(x, z)) : rayHitGround(ray);
      const halfX = fieldSnap ? worldHalfFFromField(fieldSnap) : tableHalfF;
      const halfZ = fieldSnap ? worldHalfZFFromField(fieldSnap) : tableHalfZF;
      const reach = laserReach(ray, halfX, halfZ, groundYAt(ray.ox, ray.oz));
      return clipLaserHit(ray, hit, reach);
    },

    /**
     * Headset select beam + field lasso for one hand. Null hides that hand's.
     * @param {string} hand
     * @param {Parameters<ReturnType<typeof createXrLassoOverlay>['show']>[0] | null} state
     */
    setXrSelect(hand, state) {
      let overlay = xrLassos.get(hand);
      if (!state) {
        overlay?.hide();
        return;
      }
      if (!overlay) {
        overlay = createXrLassoOverlay(engine, scene, groundYAt, hand);
        xrLassos.set(hand, overlay);
      }
      overlay.show({ ...state, counts: controlGroupCounts });
    },

    releaseHeadsetCamera() {
      for (const overlay of xrLassos.values()) overlay.hide();
      resourcePileHud.clear?.();
      screenDomHud.clear?.();
      xrFade.clear?.();
      xrFit._cover = 0;
      if (scene.camera !== camera) scene.camera = camera;
      syncShadowCoverage();
    },

    /** Resolves when boot asset work is done and input should feel smooth. */
    whenInteractive() {
      return interactiveReady;
    },

    setCount(n) {
      ensureEntityCapacity(n);
      ensureSelRingCapacity(n);
    },

    clearSelectionRings,

    /**
     * True when a late unit batch remapped slots - clear pose cache and rewrite instances.
     * @returns {boolean}
     */
    consumePoseResync() {
      if (poseResyncGeneration === lastConsumedPoseResync) return false;
      lastConsumedPoseResync = poseResyncGeneration;
      return true;
    },

    /** Visual-only unit size mul from camera radius (1 at closest zoom). */
    unitZoomScale(def) {
      return currentUnitZoomScale(def);
    },

    /**
     * Per-owner graffiti. Match seed salts stamp placement so every client agrees.
     * @param {Record<number, { logo?: string, tribe?: string }>} map
     * @param {{ seed?: number, aiPlayers?: unknown[], localPlayerId?: number, localPicks?: { logo?: string, tribe?: string, ownedPacks?: string[] } }} [opts]
     */
    setOwnerDecals(map, extra = {}) {
      if (extra.seed != null) {
        const next = extra.seed >>> 0;
        if (next !== decalSalt) splashByPad.clear();
        decalSalt = next;
      }
      ownerDecals = fillOwnerDecals({
        seed: decalSalt,
        ownerDecals: map,
        aiPlayers: extra.aiPlayers,
        localPlayerId: extra.localPlayerId,
      }, extra.localPicks ?? null);
      placeDecalSlots();
    },

    setOwnerDecal(owner, picks) {
      const id = owner | 0;
      if (id < 0) return;
      ownerDecals = fillOwnerDecals({
        seed: decalSalt,
        ownerDecals: { ...ownerDecals, [id]: picks },
      });
      placeDecalSlots();
    },

    /** Place static agora meshes (init / world rebuild). */
    placeAgoras(list) {
      syncAgoraWalk(list);
      agoraProps.place(list ?? []);
      lastAgoraDecalList = list ?? [];
      placeDecalSlots();
      agoraProps.forEachShadowMesh?.(noteShadowMesh);
      invalidateShadowCasterBookkeeping();
      if (shadowsEnabled) applyShadowState();
    },

    /** Planted train-rally flags for production buildings. */
    placeRallyFlags(list) {
      agoraProps.placeRallyFlags?.(list ?? []);
    },

    /** Flag cursor while setting a building rally point. */
    setRallyGhost(pos) {
      agoraProps.setRallyGhost?.(pos ?? null);
    },

    /** Rewash TeamColor after the local profile swatch changes. */
    refreshOwnerTints() {
      buildingProps?.refreshTeamColors?.();
      agoraProps?.refreshTeamColors?.();
    },

    /** Place constructed buildings. */
    async placeBuildings(list) {
      lastBuildingList = list ?? [];
      await buildingProps.place?.(lastBuildingList);
      buildingProps.forEachShadowMesh?.(noteShadowMesh);
      invalidateShadowCasterBookkeeping();
      if (shadowsEnabled) applyShadowState();
    },

    /** Building selection collar(s) - fixed S/M/L world size (not the build menu). */
    setBuildingSelectionHighlight(pos) {
      lastBuildingHighlight = pos ?? null;
      if (screenshotHudHidden) {
        buildingProps.setSelectionHighlight?.(null);
        return;
      }
      buildingProps.setSelectionHighlight?.(lastBuildingHighlight);
    },

    /** Placement ghost (translucent building mesh). */
    setBuildingGhost(pos) {
      buildingProps.setGhost?.(pos ?? null);
      placementFocus = pos?.type
        ? { type: pos.type, x: pos.x, z: pos.z, valid: pos.valid !== false }
        : null;
      syncPlacementGrid();
    },

    /**
     * Draw (or clear with null / []) flat ground rings for drop-off work radii.
     * Optional `links` are terrain-draped attach lines (silo ghost → source).
     * `rimKey` tints the inner film by resource (wood / stone / mineral / food).
     * The outer rim stays the owner's color.
     * @param {{ x: number, z: number, radius: number, rimKey?: string } | { x: number, z: number, radius: number, rimKey?: string }[] | null} spec
     * @param {{ x0: number, z0: number, x1: number, z1: number, rimKey?: string }[] | null} [links]
     */
    setWorkRadiusRing(spec, links) {
      lastWorkRadiusSpec = spec ?? null;
      lastWorkRadiusLinks = spec ? (links ?? null) : null;
      if (screenshotHudHidden) {
        workRadiusRings.clear();
        return;
      }
      applyWorkRadiusSpec(lastWorkRadiusSpec, lastWorkRadiusLinks);
    },

    /** Gold chapter-exit pads. Clear with null / []. */
    setObjectiveRings(spec) {
      const list = !spec ? [] : (Array.isArray(spec) ? spec : [spec]);
      lastObjectiveRingSpec = list;
      if (screenshotHudHidden) {
        objectiveRings.clear();
        return;
      }
      objectiveRings.sync(list);
    },

    /** Occupation ring while an agora is contested or capturing. */
    syncAgoraCaptureRings(agoras, deltaMs, nowMs) {
      if (screenshotHudHidden) {
        agoraCaptureRings.clear();
        return;
      }
      agoraCaptureRings.sync(agoras, deltaMs, nowMs);
    },

    /**
     * Flash the harvestable a gather click landed on (tree / rock / farm).
     * @param {number} tile
     */
    pingUnit(i) {
      const id = i | 0;
      if (id < 0) return false;
      const ping = snapshotUnitPing(id);
      if (!ping) return false;
      unitPings.set(id, ping);
      writeUnitPing(id, ping, 1 + UNIT_PING_PEAK);
      return true;
    },

    pingBuilding(x, z) {
      return buildingProps.pingAt?.(x, z) ?? false;
    },

    pingAgora(index) {
      return agoraProps.pingAt?.(index) ?? false;
    },

    pingHarvestTarget(tile) {
      const t = tile | 0;
      if (t < 0) return false;
      if (fieldSnap?.foodNode?.[t]) {
        const w = fieldSnap.width | 0;
        if (w <= 0) return false;
        const tz = Math.floor(t / w);
        const tx = t - tz * w;
        const half = worldHalfFFromField(fieldSnap);
        const halfZ = worldHalfZFFromField(fieldSnap);
        const x = (tx + 0.5) * TILE_SIZE_F - half;
        const z = (tz + 0.5) * TILE_SIZE_F - halfZ;
        buildingProps.pingHarvestAt?.(x, z);
        return true;
      }
      return terrain?.pingHarvest?.(t) ?? false;
    },

    /**
     * Tree / rock mesh under the ray. Null when those models are not loaded.
     * -1 is a miss. `maxT` cuts off anything past the ground.
     * @param {object | null} ray
     * @param {number} [maxT]
     * @returns {number | null}
     */
    pickGatherOnRay(ray, maxT) {
      if (!terrain?.pickGatherOnRay) return null;
      return terrain.pickGatherOnRay(ray, maxT);
    },

    /**
     * CPU ray vs the placed agora / building meshes. `allow` drops fogged,
     * dead, or collapsing instances before their triangles are tested.
     * A hit past the ground is the buried part of the mesh - that click is ground.
     * @param {object | null} ray
     * @param {(hit: { kind: string, index: number }) => boolean} [allow]
     * @returns {{ kind: 'agora' | 'building', index: number } | null}
     */
    pickStructureOnRay(ray, allow) {
      if (!ray) return null;
      const clip = visibleMeshClipT(ray);
      let best = null;
      const consider = (hit) => {
        if (!hit || !(hit.t < (best?.t ?? Infinity))) return;
        best = hit;
      };
      const limit = () => Math.min(best?.t ?? Infinity, clip);
      consider(agoraProps.pickOnRay?.(ray, allow, limit()));
      consider(buildingProps.pickOnRay?.(ray, allow, limit()));
      if (!best) return null;
      return { kind: best.kind, index: best.index };
    },

    /**
     * Placement ghost mesh. Null when the ghost is not drawn yet.
     * @param {object | null} ray
     * @returns {boolean | null}
     */
    ghostHitOnRay(ray) {
      const hit = buildingProps.ghostHitOnRay?.(ray, visibleMeshClipT(ray));
      return typeof hit === 'boolean' ? hit : null;
    },

    /**
     * GPU mesh pick → own agora / placeable under the cursor, or null.
     * Gated by USE_GPU_PICK - live path is pickStructureOnRay.
     * @param {number} clientX
     * @param {number} clientY
     * @returns {Promise<{ kind: 'agora' | 'building', index: number } | null>}
     */
    async pickBuilding(clientX, clientY) {
      if (!USE_GPU_PICK || !gpuPicker) return null;
      const cc = canvasCoords(clientX, clientY);
      const info = await safePickAsync(cc.x, cc.y, {
        filter: (mesh) =>
          Boolean(buildingProps.isPickMesh?.(mesh) || agoraProps.isPickMesh?.(mesh)),
      });
      if (!info?.hit || !info.pickedMesh) return null;
      const slot = info.thinInstanceIndex;
      return (
        buildingProps.resolvePick?.(info.pickedMesh, slot) ??
        agoraProps.resolvePick?.(info.pickedMesh, slot) ??
        null
      );
    },

    /** Build menu (tilted ring + pads + icons). Screen-stable size via eye distance. */
    showBuildingRadial(x, z, owner = 0) {
      if (screenshotHudHidden) return;
      actionRadial.hide();
      buildingRadial.showAt(x, z, camera, owner);
    },

    hideBuildingRadial() {
      buildingRadial.hide();
    },

    isBuildingRadialOpen() {
      return buildingRadial.isOpen();
    },

    /**
     * Placeable action menu (units / upgrades / building upgrades). Mutually exclusive with the agora build radial.
     * @param {number} x
     * @param {number} z
     * @param {string} buildingType
     * @param {{ units?: any[], upgrades?: any[], buildings?: any[] } | null} [menu]
     */
    showActionRadial(x, z, buildingType, menu) {
      if (screenshotHudHidden) return;
      buildingRadial.hide();
      actionRadial.showAt(x, z, buildingType, camera, menu);
    },

    hideActionRadial() {
      actionRadial.hide();
    },

    /**
     * Gamepad field cursor. When on, the mark follows the aim (view center + leash).
     */
    setGamepadCursorFollow(on) {
      padCursorFollow = !!on;
      if (!padCursorFollow) {
        padCursorOx = 0;
        padCursorOy = 0;
        padCursorBrushPx = 0;
        lastGamepadCursor = null;
        gamepadCursor.clear?.();
      }
      return padCursorFollow;
    },

    /** Canvas-pixel offset from view center (leash). */
    setGamepadCursorOffset(ox, oy) {
      padCursorOx = Number.isFinite(ox) ? ox : 0;
      padCursorOy = Number.isFinite(oy) ? oy : 0;
    },

    /** Screen-space paint-select radius; 0 restores the idle plus. */
    setGamepadCursorBrush(px) {
      padCursorBrushPx = Number.isFinite(px) && px > 0 ? px : 0;
    },

    getGamepadCursor() {
      return lastGamepadCursor;
    },

    setScreenshotHudHidden(on) {
      const next = !!on;
      if (screenshotHudHidden === next) return screenshotHudHidden;
      screenshotHudHidden = next;
      if (screenshotHudHidden) hideScreenshotHudChrome();
      else restoreScreenshotHudChrome();
      return screenshotHudHidden;
    },

    getScreenshotHudHidden() {
      return screenshotHudHidden;
    },

    isActionRadialOpen() {
      return actionRadial.isOpen();
    },

    /** Mark researched upgrade pads (dull + full progress ring). */
    setActionRadialResearched(ids) {
      actionRadial.setResearchedUpgrades?.(ids);
    },

    setRadialMenuGate(snapshot) {
      buildingRadial.setMenuGate?.(snapshot);
      actionRadial.setMenuGate?.(snapshot);
    },

    /** Dull / enable Cancel on the open action radial. */
    setActionRadialUtilityAvailability(avail) {
      actionRadial.setUtilityAvailability?.(avail);
    },

    /** Hold / resume look on the Pause pad. */
    setActionRadialPaused(on) {
      actionRadial.setPaused?.(Boolean(on));
    },

    /**
     * Queue/progress display for action pads.
     * Keys: `unit:id` / `upgrade:id` → `{ progress: 0..1, count }`.
     * @param {Record<string, { progress?: number, count?: number }> | Map<string, { progress?: number, count?: number }>} tracks
     */
    setActionRadialTracks(tracks) {
      actionRadial.setTrackDisplay?.(tracks);
    },

    /** Arm cancel for two-click confirm (`null` clears). */
    setActionRadialArmed(id) {
      actionRadial.setArmed?.(id ?? null);
    },

    clearActionRadialTracks() {
      actionRadial.clearTracks?.();
    },

    getActionRadialTracks() {
      return actionRadial.getTracks?.() ?? {};
    },

    getActionRadialArmed() {
      return actionRadial.getArmed?.() ?? null;
    },

    /** Hide build-menu chrome while ghost-placing; Cancel stays, and the agora hub still leaves placement. */
    setBuildingRadialCompact(typeId) {
      buildingRadial.setCompact?.(typeId || null);
    },

    /** Green/red hub placeholder - matches the world ghost while placing. */
    setBuildingRadialPlacingValid(valid) {
      buildingRadial.setPlacingValid?.(valid);
    },

    /** Switch Basic / Advanced / Elemental page on the open radial. */
    setBuildingRadialCategory(categoryId, lock = false) {
      buildingRadial.setCategory?.(categoryId, { lock: Boolean(lock) });
    },

    /** Let pie hover switch pages again (after canceling a building ghost). */
    unlockBuildingRadialCategory() {
      buildingRadial.unlockCategory?.();
    },

    /**
     * Pick a radial option (CPU disc hit - pie / pad; agora pie only). Sync-friendly.
     * @param {number} clientX
     * @param {number} clientY
     * @returns {{ kind: 'building' | 'category' | 'unit' | 'upgrade' | 'pause' | 'cancel', id?: string } | null}
     */
    pickBuildingRadial(clientX, clientY) {
      const ray = radialPickingRay(clientX, clientY);
      if (buildingRadial.isOpen()) {
        return buildingRadial.pickOptionAtRay?.(ray) ?? null;
      }
      if (actionRadial.isOpen()) {
        return actionRadial.pickOptionAtRay?.(ray) ?? null;
      }
      return null;
    },

    /**
     * Hover via CPU disc pick (full pad including hole). Sync - no GPU queue.
     * When switchCategory is true and the page is unlocked, pie hover flips pages.
     * After a pie click (locked), hover only highlights - page stays put.
     * @param {number} clientX
     * @param {number} clientY
     */
    /**
     * Radial option under a world ray (headset beam). Same picks as pickBuildingRadial.
     * @param {{ ox: number, oy: number, oz: number, dx: number, dy: number, dz: number } | null} ray
     */
    pickRadialAtRay(ray) {
      if (!ray) return null;
      if (buildingRadial.isOpen()) return buildingRadial.pickOptionAtRay?.(ray) ?? null;
      if (actionRadial.isOpen()) return actionRadial.pickOptionAtRay?.(ray) ?? null;
      return null;
    },

    /** Stick pie layout for the open radial, or null. */
    getRadialStickTargets() {
      if (buildingRadial.isOpen()) return buildingRadial.stickTargets?.() ?? null;
      if (actionRadial.isOpen()) return actionRadial.stickTargets?.() ?? null;
      return null;
    },

    /**
     * Hover from a stick pick. Same page-flip rules as pointer hover.
     * @param {{ kind?: string, id?: string } | null | undefined} pick
     * @param {boolean} [switchCategory]
     */
    hoverRadialPick(pick, switchCategory = false) {
      if (buildingRadial.isOpen()) {
        if (
          switchCategory &&
          pick?.kind === 'category' &&
          !buildingRadial.categoryLocked
        ) {
          buildingRadial.setCategory?.(pick.id);
        }
        if (pick) buildingRadial.setHoverFromPick?.(pick);
        else buildingRadial.clearHover?.();
        return;
      }
      if (actionRadial.isOpen()) {
        actionRadial.setHoverFromPick?.(pick ?? null);
      }
    },

    hoverBuildingRadial(clientX, clientY, switchCategory = false) {
      const ray = radialPickingRay(clientX, clientY);
      if (buildingRadial.isOpen()) {
        const pick = buildingRadial.pickOptionAtRay?.(ray) ?? null;
        if (
          switchCategory &&
          pick?.kind === 'category' &&
          !buildingRadial.categoryLocked
        ) {
          buildingRadial.setCategory?.(pick.id);
        }
        if (buildingRadial.setHoverFromPick) buildingRadial.setHoverFromPick(pick);
        else if (pick?.kind === 'building') buildingRadial.setHoverByType?.(pick.id);
        else buildingRadial.clearHover();
        return;
      }
      if (actionRadial.isOpen()) {
        const pick = actionRadial.pickOptionAtRay?.(ray) ?? null;
        actionRadial.setHoverFromPick?.(pick);
      }
    },

    /**
     * Sync gesture test: over a visible option (pad disc) or ring chrome.
     * Action radials do not claim the empty yard inside the ring.
     * Must not await GPU (pointerdown latch).
     * Always ray-test - a stale hover must not claim the whole screen.
     */
    hitBuildingRadial(clientX, clientY) {
      const ray = radialPickingRay(clientX, clientY);
      if (buildingRadial.isOpen()) {
        return buildingRadial.hitAtRay?.(ray) ?? false;
      }
      if (actionRadial.isOpen()) {
        return actionRadial.hitAtRay?.(ray) ?? false;
      }
      return false;
    },

    /**
     * Empty hub hole that frames the selected building (click-through on pointer-up).
     */
    hitBuildingRadialHub(clientX, clientY) {
      const ray = radialPickingRay(clientX, clientY);
      if (buildingRadial.isOpen()) {
        return buildingRadial.hitHubHoleAtRay?.(ray) ?? false;
      }
      if (actionRadial.isOpen()) {
        return actionRadial.hitHubHoleAtRay?.(ray) ?? false;
      }
      return false;
    },

    /**
     * Client fog overlay + projectile/unit hide queries. Overlay rebuilds with setField.
     * @param {{ attachOverlay?: Function, detachOverlay?: Function, syncOverlay?: Function } | null} api
     */
    attachFogOfWar(api) {
      fogApi?.detachOverlay?.();
      fogApi = api ?? null;
      if (fogApi && fieldSnap) {
        fogApi.attachOverlay?.(engine, scene, fieldSnap);
        fogApi.syncOverlay?.();
      }
    },

    /**
     * @param {((x: number, z: number, owner: number) => boolean) | null} fn
     */
    setVisionDraw(fn) {
      visionDraw.fn = fn ?? null;
    },

    /**
     * Swap flat ground for atlas terrain (or rebuild after world reset).
     * Serialized + generation-gated so overlapping match starts can't leave
     * two forests in the scene. The outgoing board stays up until the next
     * one is built (ground and 3D trees/rocks), then both cut on the same
     * turn - disposing first left an empty table with the old units still
     * drawn, worst on a cold asset load.
     * Fog CPU state resets with the board so a stress FFA veil cannot leak
     * onto 1v1 (and the overlay resizes with it).
     */
    setField(snap) {
      splashByPad.clear();
      const gen = ++fieldGen;
      const ac = new AbortController();
      fieldAbort?.abort();
      fieldAbort = ac;
      const run = async () => {
        if (!snap) {
          const prev = terrain;
          // Drop terrain from the update + CSM caster paths BEFORE destroying GPU
          // buffers - otherwise shadow/submit keeps WriteBuffer'ing dead TI mats.
          terrain = null;
          fieldSnap = null;
          cameraController.setWorldHalfF?.(WORLD_HALF_F, WORLD_HALF_F);
          celestial.setWorldHalfF?.(WORLD_HALF_F);
          fogApi?.reset?.(null);
          fogApi?.detachOverlay?.();
          invalidateShadowCasterBookkeeping();
          applyShadowState();
          prev?.dispose?.();
          if (ground) {
            softDetachMesh(scene, ground);
            ground = null;
          }
          if (gen !== fieldGen) return;
          rebuildTileGrid(null);
          applyShadowState();
          return;
        }
        const next = await createTerrainFromField(engine, scene, snap, camera, {
          ...sceneryOpts(),
          signal: ac.signal,
          deferScene: true,
        });
        if (gen !== fieldGen || ac.signal.aborted) {
          next?.dispose?.();
          applyShadowState();
          return;
        }
        const outgoing = terrain;
        // Drop terrain from the update + CSM caster paths BEFORE destroying GPU
        // buffers - otherwise shadow/submit keeps WriteBuffer'ing dead TI mats.
        terrain = null;
        fieldSnap = snap;
        const tableHalf = worldHalfFFromField(snap);
        const tableHalfZ = worldHalfZFFromField(snap);
        const ext = resolveCameraExtents(tableHalf, tableHalfZ, snap?.cameraHalfF);
        cameraController.setWorldHalfF?.(ext.x, ext.z);
        celestial.setWorldHalfF?.(Math.max(tableHalf, tableHalfZ));
        fogApi?.reset?.(snap);
        fogApi?.detachOverlay?.();
        invalidateShadowCasterBookkeeping();
        applyShadowState();
        if (outgoing && outgoing !== next) outgoing.dispose?.();
        if (ground) {
          softDetachMesh(scene, ground);
          ground = null;
        }
        next.present?.();
        terrain = next;
        sceneryModelsReady = next.modelsReady ?? Promise.resolve();
        invalidateShadowCasterBookkeeping();
        applyShadowState();
        // New grass is a fresh standard material. Requeue it now that
        // receiveShadows is set so the swap compiles shadow sampling in.
        requeueTerrainShadowReceivers();
        rebuildTileGrid(snap);
        fogApi?.attachOverlay?.(engine, scene, snap);
        fogApi?.syncOverlay?.();
        terrain?.applyFogDim?.(
          fogApi?.isEnabled?.() ? (x, z) => fogApi.fogFactorAt(x, z) : null,
        );
      };
      const p = setFieldChain.then(run, run);
      setFieldChain = p.catch(() => {});
      return p;
    },

    /**
     * Resolves when the latest setField terrain is ready, including 3D
     * trees and rocks. Pass `{ models: true }` to also wait for doodads
     * and distant backdrops.
     */
    whenFieldReady(opts) {
      if (opts?.models) return setFieldChain.then(() => sceneryModelsReady);
      return setFieldChain;
    },

    applySceneryFog(isVisible) {
      terrain?.applyFogDim?.(isVisible);
    },

    applySceneryFogTiles(forEachTile) {
      terrain?.applyFogTiles?.(forEachTile);
    },

    applyTreeUpdates(updatesList) {
      if (!updatesList?.length) return;
      for (let i = 0; i < updatesList.length; i++) {
        terrain?.applyTreeUpdates?.(updatesList[i]);
      }
      // Field slowMask is already synced on session.field (= fieldSnap).
      if (tileGridVisible) refreshTileGridOccupancy();
      else tileGridOccupancyDirty = true;
      syncPlacementGrid();
    },

    applyRockUpdates(updatesList) {
      if (!updatesList?.length) return;
      for (let i = 0; i < updatesList.length; i++) {
        terrain?.applyRockUpdates?.(updatesList[i]);
      }
      if (tileGridVisible) refreshTileGridOccupancy();
      else tileGridOccupancyDirty = true;
      syncPlacementGrid();
    },

    /**
     * A destroyed door's boards leave the wall and scatter. Remaining shut
     * doors stay on the rebuilt wood mesh.
     * @param {{ x: number, z: number }[]} doors
     */
    breakCurtainDoors(doors) {
      const mesh = terrain?.syncDoorLeaves?.(fieldSnap);
      if (mesh) {
        mesh.receiveShadows = shadowsEnabled && !mesh._skipShadowReceive;
        noteShadowMesh(mesh);
      }
      invalidateShadowCasterBookkeeping();
      applyShadowState();
      const list = doors || [];
      for (let i = 0; i < list.length; i++) {
        const door = list[i];
        if (!door || !Number.isFinite(door.x) || !Number.isFinite(door.z)) continue;
        emitDoorBreak(door.x, door.z);
      }
    },

    /** Rebuild blocked/slow overlay from the current field (grid-based buildings, etc.). */
    refreshTileGrid() {
      if (tileGridVisible) refreshTileGridOccupancy();
      else tileGridOccupancyDirty = true;
      syncPlacementGrid();
    },

    applyFireZoneUpdates(updatesList) {
      if (!updatesList?.length) return;
      for (let u = 0; u < updatesList.length; u++) {
        const patch = updatesList[u];
        const n = patch?.slots?.length ?? 0;
        for (let i = 0; i < n; i++) {
          const slot = patch.slots[i];
          if (!patch.alive[i]) {
            const cur = groundFires.get(slot);
            if (cur && cur.generation === patch.generation[i]) {
              groundFires.delete(slot);
            }
            continue;
          }
          const ttlMs = (patch.ttl[i] || 50) * 50;
          groundFires.set(slot, {
            x: patch.px[i],
            z: patch.py[i],
            radius: patch.radius[i],
            generation: patch.generation[i],
            endsAtMs: particleClockMs + ttlMs,
          });
        }
      }
    },

    applyFrogUpdates(updatesList) {
      frogRenderer.applyUpdates(updatesList);
    },

    /** Vision pings where frogs have surfaced; fed to the fog stamp. */
    frogVisionSources(now) {
      return frogRenderer.visionSources ? frogRenderer.visionSources(now) : [];
    },

    applyLightningUpdates(updatesList) {
      if (!updatesList?.length) return;
      for (let u = 0; u < updatesList.length; u++) {
        const patch = updatesList[u];
        const n = patch?.count ?? 0;
        for (let i = 0; i < n; i++) {
          lightningBolts.strike(patch.x[i], patch.y[i], patch.kind[i]);
        }
      }
    },

    applyHolyArmorUpdates(updatesList) {
      unitAuras.applyHolyArmorUpdates(updatesList);
    },

    applyPriestHealUpdates(updatesList) {
      if (!updatesList?.length) return;
      for (let u = 0; u < updatesList.length; u++) {
        const patch = updatesList[u];
        const n = patch?.count | 0;
        for (let i = 0; i < n; i++) emitPriestHeal(patch.x[i], patch.y[i]);
      }
    },

    applyMonkKickUpdates(updatesList) {
      monkLobFx.applyUpdates(updatesList);
    },

    setMonkLobDisplayAlpha(alpha) {
      monkLobFx.setDisplayAlpha(alpha);
    },

    monkLobHeight(entity) {
      return monkLobFx.loftFor(entity);
    },

    monkLobPitch(entity) {
      return monkLobFx.pitchFor(entity);
    },

    monkLobYawTwist(entity) {
      return monkLobFx.yawTwistFor(entity);
    },

    monkLobRoll(entity) {
      return monkLobFx.rollFor(entity);
    },

    /** @deprecated alias for monkLobPitch */
    monkLobSpin(entity) {
      return monkLobFx.pitchFor(entity);
    },

    applySporeBloomUpdates(updatesList, tick) {
      if (Number.isFinite(tick)) fxSimTick = tick;
      sporeBloomFx.applyUpdates(updatesList, fxSimTick);
    },

    setFxSimTick(tick) {
      if (Number.isFinite(tick)) fxSimTick = tick;
    },

    /**
     * Sync ongoing unit buff/debuff auras for sparkles.
     * @param {number} count
     * @param {Int16Array|Uint8Array|Int32Array|{ shieldHp?: Int16Array, frostTicks?: Int16Array, dotTicks?: Int16Array }} maskOrStatus
     * @param {Float32Array} x
     * @param {Float32Array} y
     * @param {Float32Array} z
     * @param {{ fromShieldHp?: boolean, fromStatus?: boolean }} [opts]
     */
    syncUnitAuras(count, maskOrStatus, x, y, z, opts = {}) {
      const n = count | 0;
      if (opts.fromStatus || opts.fromShieldHp) {
        if (!auraScratch || auraScratch.length < n) {
          auraScratch = new Uint8Array(Math.max(n, 256));
        }
        const shield = opts.fromStatus ? maskOrStatus?.shieldHp : maskOrStatus;
        const frost = opts.fromStatus ? maskOrStatus?.frostTicks : null;
        const dot = opts.fromStatus ? maskOrStatus?.dotTicks : null;
        for (let i = 0; i < n; i++) {
          if (opts.skip?.[i]) {
            auraScratch[i] = 0;
            continue;
          }
          let mask = 0;
          if (shield && shield[i] > 0) mask |= AURA.HOLY;
          if (frost && frost[i] > 0) mask |= AURA.FROST;
          if (dot && dot[i] > 0) mask |= AURA.SHADOW;
          auraScratch[i] = mask;
        }
        unitAuras.sync(n, auraScratch, x, y, z);
        return;
      }
      unitAuras.sync(count, maskOrStatus, x, y, z);
    },

    /**
     * Hit-driven building fire. Sparks immediately; lingering patches keep
     * emitting on the socket-fire cadence.
     * @param {object[]|null|undefined} buildings
     * @param {{ hidden?: (b: object, index: number) => boolean }} [opts]
     */
    syncBuildingFire(buildings, opts = {}) {
      const sparked = buildingFire.sync(buildings, opts);
      if (!fxEnabled || !socketFireEnabled || !sparked.length) return;
      for (let i = 0; i < sparked.length; i++) emitDamageFlame(sparked[i]);
    },

    /**
     * Keep circling locust packs on units/buildings while stacks are up.
     * New sites steal insects from the incoming shot / nearby packs so the
     * swarm jumps forward instead of cloning a full pack on every victim.
     * @param {number} count
     * @param {Int16Array|null|undefined} stacks
     * @param {Float32Array} x
     * @param {Float32Array} y
     * @param {Float32Array} z
     * @param {{ skip?: Uint8Array, buildings?: { x: number, z: number, locustStacks?: number }[], hideBuilding?: (b: object) => boolean }} [opts]
     */
    syncLocustDots(count, stacks, x, y, z, opts = {}) {
      locustFx.beginDots();
      const n = count | 0;
      if (stacks) {
        for (let i = 0; i < n; i++) {
          if (opts.skip?.[i]) continue;
          const s = stacks[i] | 0;
          if (s > 0) locustFx.sustain(`u:${i}`, x[i], y[i], z[i], s);
        }
      }
      const buildings = opts.buildings;
      if (buildings) {
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          const s = b?.locustStacks | 0;
          if (s <= 0) continue;
          if (opts.hideBuilding?.(b)) continue;
          locustFx.sustain(`b:${i}`, b.x, groundYAt(b.x, b.z) + 1.7, b.z, s);
        }
      }
      locustFx.endDots();
    },

    setTileGridVisible(on) {
      tileGridVisible = !!on;
      if (tileGridVisible && tileGridOccupancyDirty) refreshTileGridOccupancy();
      tileGrid?.setVisible(tileGridVisible && !screenshotHudHidden);
      syncPlacementGrid();
      return tileGridVisible;
    },

    getTileGridVisible() {
      return tileGridVisible;
    },

    toggleTileGrid() {
      return this.setTileGridVisible(!tileGridVisible);
    },

    setShadowsEnabled(on) {
      shadowsEnabled = !!on;
      applyShadowState();
      return shadowsEnabled;
    },

    getShadowsEnabled() {
      return shadowsEnabled;
    },

    toggleShadows() {
      return this.setShadowsEnabled(!shadowsEnabled);
    },

    setFxEnabled(on) {
      if (on) {
        applyFxQuality(lastNonZeroFxMode, lastNonZeroFxQuality);
      } else {
        fxEnabled = false;
        socketFireEnabled = false;
        particles.configure({ muted: true, hardMax: 1 });
        unitAuras.configure?.({ muted: true });
        socketFireElapsed = 0;
        socketSmokeElapsed = 0;
        groundFireElapsed = 0;
      }
      return fxEnabled;
    },

    getFxEnabled() {
      return fxEnabled;
    },

    /** @param {number} mode 0..3 */
    setFxMode(mode, quality) {
      applyFxQuality(mode, quality);
      return fxMode;
    },

    getFxMode() {
      return fxEnabled ? fxMode : 0;
    },

    toggleFx() {
      return this.setFxEnabled(!fxEnabled);
    },

    setVatEnabled(on) {
      vatEnabled = !!on;
      return vatEnabled;
    },

    getVatEnabled() {
      return vatEnabled;
    },

    toggleVat() {
      return this.setVatEnabled(!vatEnabled);
    },

    setUnitsEnabled(on) {
      unitsEnabled = !!on;
      applyUnitMeshVisibility();
      // Refresh casters so units-off still feeds CSM (see collectShadowCasters).
      if (shadowsEnabled) applyShadowState();
      return unitsEnabled;
    },

    getUnitsEnabled() {
      return unitsEnabled;
    },

    toggleUnits() {
      return this.setUnitsEnabled(!unitsEnabled);
    },

    /** Forge (and other clients) push a saved sun/fill rig. Spin stays local. */
    applyCelestial(state) {
      if (state) celestial.apply(state);
      skyBaseIntensity = celestial.fillBaseIntensity;
      return celestial.getState();
    },

    /** Spin the sun/fill through all angles to preview lighting. Client-only. */
    setCelestialSpin(on, opts) {
      return celestial.setSpin(on, opts);
    },

    toggleCelestialSpin() {
      return celestial.toggleSpin();
    },

    getCelestialSpin() {
      return celestial.getSpin();
    },

    /** Freeze particle / lightning / trail clocks (wire to sim pause). */
    setFxPaused(on) {
      fxPaused = !!on;
      return fxPaused;
    },

    /** Previous frame's GPU time. First calls arm the timestamp query. */
    armGpuTiming() {
      setGpuTimingEnabled(engine, true);
      return engine.gpuFrameTimeMs ?? 0;
    },

    gpuFrameMs() {
      return engine.gpuFrameTimeMs ?? 0;
    },

    /**
     * Console: renderer.debugRenderCost()
     * Counts live scene meshes and the shadow setup. GPU ms is the previous frame.
     */
    debugRenderCost() {
      setGpuTimingEnabled(engine, true);
      const counts = Object.create(null);
      const onCounts = Object.create(null);
      const list = scene.meshes ?? [];
      for (let i = 0; i < list.length; i++) {
        const mesh = list[i];
        const name = mesh?.name || '';
        const kind = name.startsWith('terrain-water-glint')
          ? 'waterGlint'
          : name.startsWith('terrain-')
            ? 'terrain'
            : name.startsWith('fog-')
              ? 'fog'
              : name.startsWith('scenery-')
                ? 'scenery'
                : name.startsWith('table-')
                  ? 'table'
                  : 'other';
        counts[kind] = (counts[kind] ?? 0) + 1;
        if (mesh?.visible !== false) onCounts[kind] = (onCounts[kind] ?? 0) + 1;
      }
      const cfg = shadowGen?._config;
      return {
        gpuFrameMs: +(engine.gpuFrameTimeMs ?? 0).toFixed(2),
        sceneMeshes: list.length,
        visible: onCounts,
        meshes: counts,
        cameraRadius: camera?.radius ?? null,
        shadow: {
          enabled: shadowsEnabled,
          mapSize: shadowOpts.mapSize,
          cascades: shadowOpts.numCascades,
          shadowMaxZ: cfg?._shadowMaxZ ?? shadowOpts.shadowMaxZ,
          refreshEveryFrame: !!shadowOpts.forceRefreshEveryFrame,
          casters: shadowCasterList.length,
        },
      };
    },

    /** Console helper: renderer.debugShadows() */
    debugShadows() {
      const parts = [];
      for (const batch of typeBatches.values()) {
        if (!(batch.mappedSize > 0)) continue;
        for (const mesh of vatPartMeshes(batch)) {
          const fam = mesh.material?._buildGroup?._materialFamily ?? '?';
          parts.push({
            name: mesh.name || '(unit)',
            mapped: batch.mappedSize,
            ti: mesh.thinInstances?.count ?? 0,
            visible: mesh.visible !== false,
            vat: !!mesh.vat,
            fam,
            recv: !!mesh.receiveShadows,
            bmin: mesh.boundMin,
            bmax: mesh.boundMax,
          });
        }
      }
      return {
        enabled: shadowsEnabled,
        type: shadowGen?._shadowType,
        darkness: shadowOpts.darkness,
        worldSpaceBias: shadowOpts.worldSpaceBias,
        depthBias: shadowGen?._config?._bias,
        casters: shadowCasterList.length,
        unitParts: parts,
        unitPartCount: parts.length,
      };
    },

    setPickHitboxesVisible(on) {
      return pickHitboxes.setVisible(on);
    },

    getPickHitboxesVisible() {
      return pickHitboxes.getVisible();
    },

    togglePickHitboxes() {
      return pickHitboxes.toggle();
    },

    /** Console: renderer.debugPickHitboxes() */
    debugPickHitboxes() {
      return pickHitboxes.debug();
    },

    /**
     * Sync debug spheres to match CPU pick volumes.
     * `{ x, y, z, r }[]` with center at pickHeight and radius pickRadius.
     */
    syncPickHitboxes(spheres) {
      if (screenshotHudHidden) {
        pickHitboxes.clear();
        return;
      }
      pickHitboxes.sync(spheres);
    },

    /**
     * Rim-lit absorb bubbles on living units with shieldHp.
     * Same `{ x, y, z, r }` shape as pick hitboxes.
     */
    syncHolyShields(spheres) {
      holyShields.sync(spheres);
    },

    debugHolyShields() {
      return holyShields.debug();
    },

    /**
     * Comically large haul props over villagers' heads.
     * @param {number} count
     * @param {{ x: Float32Array, y: Float32Array, z: Float32Array, yaw?: Float32Array, amt: Int32Array, kind?: Uint8Array, alive?: Uint8Array, skip?: Uint8Array }} opts
     */
    syncCarryLoads(count, opts) {
      carryLoads.sync(count, opts);
    },

    resetCamera() {
      cameraController.reset();
    },

    /** Per-owner per-unit cosmetic packs. Existing batches keep their mesh until remade. */
    setOwnerSkins(next) {
      ownerSkins = normalizeOwnerSkins(next);
    },

    setOwnerPacks(next) {
      ownerSkins = normalizeOwnerSkins(next);
    },

    /** Local player's per-building cosmetic picks (render-only). */
    setBuildingSkins(next) {
      localBuildingSkins = next ?? {};
    },

    setLocalPlayerId(id) {
      localPlayerId = id | 0;
    },

    /** Swap building meshes after a skins-menu change. */
    async refreshBuildingSkins() {
      if (!buildingProps.refreshSkins) return;
      await buildingProps.refreshSkins(lastBuildingList);
      buildingProps.forEachShadowMesh?.(noteShadowMesh);
      invalidateShadowCasterBookkeeping();
      if (shadowsEnabled) applyShadowState();
    },

    groundYAt(x, z) {
      return groundYAt(x, z);
    },

    /** Rebuild type-batch mapping when entity count/types change (e.g. staging → live). */
    rebuildFromTypes(count, typesArr, ownersArr, drawable) {
      ensureSelRingCapacity(count);
      const stillUnmapped = mapEntitySlots(count, typesArr, ownersArr, drawable);
      flushAllBatches();
      return stillUnmapped;
    },

    /** Entities dropped from the batches at the last rebuild (see mapEntitySlots). */
    retiredEntityCount() {
      return retiredEntities;
    },

    /** Faded corpse dropped from the batches. Safe to skip in the pose loop. */
    isEntityRetired(i) {
      return entityRetired[i] === 1;
    },

    /** Write instance transforms from sim/world positions (avoids origin flash after rebuild). */
    syncInstances(count, typesArr, positions, options = {}) {
      const alive = options.alive;
      const owners = options.owners;
      const carrying = options.carrying;
      const gatherAct = options.gatherAct;
      const hideUnit = options.hideUnit;
      let unmapped = 0;
      for (let i = 0; i < count; i++) {
        const owner = owners ? owners[i] : 0;
        const def = getUnitDef(typesArr[i]);
        if (alive && !alive[i]) {
          writeInstanceAt(i, typesArr[i], owner, 0, 0, 0);
          continue;
        }
        if (hideUnit?.(i, positions.x[i], positions.z[i], owner)) {
          writeInstanceAt(i, typesArr[i], owner, 0, 0, 0);
          continue;
        }
        const act = gatherAct ? (gatherAct[i] | 0) : 0;
        const load = act === GATHER_ACT.HAUL || (!gatherAct && carrying && (carrying[i] | 0) > 0);
        const chop = act === GATHER_ACT.CHOP;
        if (!writeInstanceAt(i, typesArr[i], owner, positions.x[i], positions.z[i], def.size, 0, false, 0, 0, 0, NaN, load, chop)) unmapped++;
      }
      flushAllBatches();
      return unmapped;
    },

    setColors(allColors) {
      for (const batch of typeBatches.values()) {
        for (let s = 0; s < batch.entityIds.length; s++) {
          const i = batch.entityIds[s];
          batch.colors[s * 4] = allColors[i * 4];
          batch.colors[s * 4 + 1] = allColors[i * 4 + 1];
          batch.colors[s * 4 + 2] = allColors[i * 4 + 2];
          batch.colors[s * 4 + 3] = allColors[i * 4 + 3];
        }
        applyPartColors(batch);
      }
      if (fallback) {
        for (let s = 0; s < fallback.entityIds.length; s++) {
          const i = fallback.entityIds[s];
          fallback.colors[s * 4] = allColors[i * 4];
          fallback.colors[s * 4 + 1] = allColors[i * 4 + 1];
          fallback.colors[s * 4 + 2] = allColors[i * 4 + 2];
          fallback.colors[s * 4 + 3] = allColors[i * 4 + 3];
        }
        setThinInstanceColors(fallback.mesh, fallback.colors);
      }
    },

    writeInstance(i, typeId, owner, x, z, diameter, yaw = 0, moving = false, loft = 0, pitch = 0, roll = 0, groundYOverride = NaN, carrying = false, chopping = false, walkRate = 1, attacking = false, meshScale = 1) {
      return writeInstanceAt(i, typeId, owner, x, z, diameter, yaw, moving, loft, pitch, roll, groundYOverride, carrying, chopping, walkRate, attacking, meshScale);
    },

    /**
     * Authored rider empties for a transport type, once its mesh package is in.
     * Empty until bake includes `spawn_anchor*` - callers fall back to generated seats.
     */
    transportSeats(typeId) {
      const want = typeId | 0;
      for (const [key, batch] of typeBatches) {
        const typeFromKey = Number(String(key).split(/[:#]/)[0]);
        if (typeFromKey !== want) continue;
        const seats = spawnSeatsFromSockets(batch.fxSockets);
        if (seats.length) return seats;
      }
      return [];
    },

    debugBatches(count, typesArr, ownersArr) {
      const unmapped = [];
      const byType = {};
      for (let i = 0; i < count; i++) {
        const type = typesArr[i];
        byType[type] = (byType[type] ?? 0) + 1;
        if (!entityRetired[i] && entitySlot[i] < 0) unmapped.push(i);
      }
      const batches = {};
      for (const [key, batch] of typeBatches) {
        batches[key] = {
          entities: batch.entityIds.length,
          capacity: batch.gpuCapacity,
          tiCount: batch.mesh.thinInstances?.count ?? 0,
        };
      }
      if (fallback) {
        batches.fallback = {
          entities: fallback.entityIds.length,
          capacity: fallback.gpuCapacity,
          tiCount: fallback.mesh.thinInstances?.count ?? 0,
        };
      }
      return { count, byType, batches, unmapped, retired: retiredEntities };
    },

    commit() {
      flushAllBatches();
    },

    syncProjectiles(prev, cur, alpha) {
      if (!cur) {
        locustFx.clear();
        fireballFx.clear();
        mushroomBridge.beginSporePaths();
        const cleared = projectileRenderer.sync(prev, cur, alpha);
        mushroomBridge.endSporePaths();
        return cleared;
      }
      locustFx.beginFrame();
      fireballFx.beginFrame();
      mushroomBridge.beginSporePaths();
      emitFireballGroundSplashes(prev, cur);
      emitHolySlashImpacts(prev, cur);
      const result = projectileRenderer.sync(prev, cur, alpha);
      locustFx.endFrame();
      fireballFx.endFrame();
      mushroomBridge.endSporePaths();
      return result;
    },

    clearProjectiles() {
      projectileRenderer.clear();
      frogRenderer.clear();
      arrowTrails.clear();
      priestFx.clear();
      lightningBolts.clear();
      particles.clear();
      unitAuras.clear();
      monkLobFx.clear();
      sporeBloomFx.clear();
      locustFx.clear();
      fireballFx.clear();
      buildingFire.clear();
      treeFirePrimed.clear();
      groundFirePrimed.clear();
      mushrooms?.clear?.();
      holyShields.clear();
      carryLoads.clear();
      groundFires.clear();
      unitPings.clear();
      orderPing = null;
      hideOrderMarker();
      trailGenerations.fill(0);
      trailLastEmitMs.fill(0);
      fireballSplashSeen.fill(0);
      holySlashSeen.fill(0);
      projectileRenderer.commit();
      frogRenderer.commit();
      arrowTrails.commit();
      priestFx.commit();
      lightningBolts.commit();
    },

    emitParticle(init) {
      return particles.emit(init);
    },

    emitParticleBurst(init) {
      return particles.emitBurst(init);
    },

    clearParticles() {
      particles.clear();
    },

    particleStats() {
      return particles.stats();
    },

    /**
     * Live vs allocated for stress / capacity checks.
     * `active` = currently used; `capacity` = reserved buffers.
     */
    poolStats() {
      let unitLive = 0;
      let unitCap = 0;
      const unitBatches = {};
      for (const [key, batch] of typeBatches) {
        const live = batch.entityIds?.length ?? 0;
        const cap = batch.gpuCapacity | 0;
        unitLive += live;
        unitCap += cap;
        unitBatches[key] = { active: live, capacity: cap };
      }
      if (fallback) {
        const live = fallback.entityIds?.length ?? 0;
        const cap = fallback.gpuCapacity | 0;
        unitLive += live;
        unitCap += cap;
        unitBatches.fallback = { active: live, capacity: cap };
      }
      return {
        units: { active: unitLive, capacity: unitCap, batches: unitBatches },
        particles: particles.stats(),
        trails: arrowTrails.stats?.() ?? null,
        frogs: frogRenderer.stats?.() ?? null,
        lightning: lightningBolts.stats?.() ?? null,
        groundFires: { active: groundFires.size },
      };
    },

    /**
     * Selection cursor. With collar.glb: `spinYaw` rotates in place.
     * Fallback disc: `unitSize` is treated as ground diameter (legacy).
     * @param {'white' | 'red' | 'yellow' | 'cyan'} [tint]
     *   white = authored collar bands; red = attack wash; yellow = force-move gray
     * @param {{ kind?: 'default' | 'caster' | 'vehicle' }} [opts]
     */
    writeSelectionRing(i, x, z, unitSize, spinYaw = 0, tint = 'white', opts = {}) {
      // Clear path: no terrain sample - callers only hit this on select→deselect edges.
      if (!(unitSize > 0)) {
        if (useCollar) writeSelectionCollar(ringMatrices, i, 0, 0, 0, 0, 0);
        else writeFlatRing(ringMatrices, i, 0, 0, 0, RING_DIAM, RING_H, 0);
        writeSelRingColorAt(i, tint);
        noteSelectionRing(i, false);
        for (const mesh of selRingParts) markThinInstanceSlotDirty(mesh, i);
        return;
      }
      const gy = groundYAt(x, z);
      const zoomS = currentUnitZoomScale(opts.kind === 'vehicle' ? { mechanical: true } : null);
      if (useCollar) {
        let base = SELECTION_COLLAR_SCALE;
        if (opts.kind === 'vehicle') base = SELECTION_COLLAR_VEHICLE_SCALE;
        else if (opts.kind === 'caster') base = SELECTION_COLLAR_CASTER_SCALE;
        writeSelectionCollar(ringMatrices, i, x, z, base * zoomS, spinYaw, gy);
      } else {
        let diam = unitSize;
        if (opts.kind === 'vehicle') diam = Math.max(unitSize, 10);
        else if (opts.kind === 'caster') diam = unitSize * 1.5;
        writeFlatRing(ringMatrices, i, x, z, diam * zoomS, RING_DIAM, RING_H, gy);
      }
      writeSelRingColorAt(i, tint);
      noteSelectionRing(i, true);
      for (const mesh of selRingParts) markThinInstanceSlotDirty(mesh, i);
    },

    /**
     * Drag-select marquee in client pixels. Null / omitted hides it.
     * Latched for the next GPU frame - not a DOM overlay.
     * @param {number | null} [x0]
     * @param {number} [y0]
     * @param {number} [x1]
     * @param {number} [y1]
     */
    setSelectionBox(x0, y0, x1, y1) {
      if (x0 == null) {
        selectionBoxClient = null;
        selectionPathClient = null;
        selectionPathTip = null;
        selectionBoxOverlay.hide();
        setSelectionBoxCursor(false);
        return;
      }
      if (!selectionBoxClient && !selectionPathClient) refreshBoxCanvasRect();
      selectionPathClient = null;
      selectionPathTip = null;
      selectionBoxClient = { x0, y0, x1, y1 };
      setSelectionBoxCursor(true);
    },

    /**
     * Closed lasso in client pixels. `opts.tip` is the live plus; otherwise last point.
     * @param {{ x: number, y: number }[] | null} [pts]
     * @param {{ hideCursor?: boolean, tip?: { x: number, y: number } }} [opts]
     */
    setSelectionPath(pts, opts) {
      if (!pts || pts.length < 3) {
        selectionPathClient = null;
        selectionPathTip = null;
        selectionPathHideCursor = true;
        if (!selectionBoxClient) {
          selectionBoxOverlay.hide();
          setSelectionBoxCursor(false);
        }
        return;
      }
      if (!selectionBoxClient && !selectionPathClient) refreshBoxCanvasRect();
      selectionBoxClient = null;
      selectionPathClient = pts;
      selectionPathTip = opts?.tip ?? pts[pts.length - 1];
      selectionPathHideCursor = opts?.hideCursor !== false;
      if (selectionPathHideCursor) setSelectionBoxCursor(true);
    },

    /**
     * Feed the bottom-of-screen selection strip. `entries` is one row per
     * distinct selected type: units `{ kind:'unit', typeId, name, count }` or
     * buildings `{ kind:'building', typeKey, name, count }`. Empty/undefined
     * clears the strip.
     */
    setSelectionGroups(entries) {
      selectionHud.setGroups?.(entries ?? []);
    },

    /**
     * Selection-strip chip under a client point →
     * `{ kind:'unit', typeId }` / `{ kind:'building', typeKey }`, or null.
     * Lets input treat the bottom strip as clickable buttons.
     */
    pickSelectionHud(clientX, clientY) {
      const cc = canvasCoords(clientX, clientY);
      return selectionHud.pickSlot?.(cc.x, cc.y) ?? null;
    },

    /**
     * In-scene 1^ confirm mark. Pass null to hide.
     * @param {{ x: number, z: number, y?: number, valid?: boolean } | null} pos
     */
    setSceneConfirm(pos) {
      applySceneConfirm(pos);
    },

    /** True when a client point is on the 1^ confirm mark. */
    hitSceneConfirm(clientX, clientY) {
      const cc = canvasCoords(clientX, clientY);
      return sceneConfirm.pick?.(cc.x, cc.y) === true;
    },

    /**
     * Control-group pad under a client point → group id 0..5, or null.
     * Id 0 is red - callers must use `!= null`, not truthiness.
     */
    pickControlGroupHud(clientX, clientY) {
      const cc = canvasCoords(clientX, clientY);
      const id = controlGroupHud.pick?.(cc.x, cc.y);
      return id == null ? null : id;
    },

    setControlGroupFilled(id, on) {
      controlGroupHud.setFilled?.(id, on);
    },

    setControlGroupCount(id, n) {
      const v = Math.max(0, n | 0);
      if (id >= 0 && id < controlGroupCounts.length) controlGroupCounts[id] = v;
      controlGroupHud.setCount?.(id, v);
    },

    setControlGroupHold(id) {
      controlGroupHud.setHold?.(id);
    },

    beginHealthBars() {
      healthBars.begin();
    },

    /** v1-style chips above the unit / building. `lift` is world-Y above ground. */
    writeHealthBar(x, z, lift, ratio, flags) {
      if (screenshotHudHidden) return;
      const gy = groundYAt(x, z);
      const above = Number.isFinite(lift) && lift > 0.05 ? lift : DEFAULT_UNIT_CHIP_LIFT;
      const y = gy + above;
      if (LOD_ENABLED) {
        const eye = cameraEyePos();
        const dx = eye.x - x;
        const dy = eye.y - y;
        const dz = eye.z - z;
        if (dx * dx + dz * dz > FX_DISTANCE_SQ) return;
        if (dx * dx + dy * dy + dz * dz > FX_DISTANCE_SQ) return;
      }
      healthBars.write(x, y, z, lift, ratio, flags);
    },

    /** Unit-chip path when pose sync already resolved terrain height. */
    writeHealthBarAtY(x, z, y, ratio, flags) {
      if (screenshotHudHidden) return;
      if (LOD_ENABLED) {
        const eye = cameraEyePos();
        const dx = eye.x - x;
        const dy = eye.y - y;
        const dz = eye.z - z;
        if (dx * dx + dz * dz > FX_DISTANCE_SQ) return;
        if (dx * dx + dy * dy + dz * dz > FX_DISTANCE_SQ) return;
      }
      healthBars.write(x, y, z, 0, ratio, flags);
    },

    buildingChipHeight(typeId) {
      return buildingProps.chipHeight?.(typeId) ?? roofChipLift(0, DEFAULT_BUILDING_ROOF) * MODEL_BASE_SCALE;
    },

    agoraChipHeight() {
      return agoraProps.chipHeight?.() ?? roofChipLift(0, DEFAULT_AGORA_ROOF) * MODEL_BASE_SCALE;
    },

    endHealthBars() {
      healthBars.end();
    },

    /**
     * Start a click-command ping at ground (x, z).
     * Attack-move = red arrow + hot red ring; force-move = gray arrow + cyan ring.
     * Both get a flat radial ring; force-move is wider. Double-tap upgrades
     * without restarting the arrow.
     * @param {'white' | 'red' | 'yellow'} [tint]
     * @param {{ forceMove?: boolean }} [opts]
     */
    pingOrderMarker(x, z, y, tint = 'white', opts = {}) {
      const now = performance.now();
      const gy = Number.isFinite(y) ? y : groundYAt(x, z);
      const mode = tint === 'red' || tint === 'yellow' ? tint : 'white';
      const forceMove = !!opts.forceMove;
      const eye = cameraEyePos();
      const dist = Math.hypot(x - eye.x, gy - eye.y, z - eye.z) || 1;
      const zoom = Math.min(3.5, Math.max(0.8, dist / 200));
      const moveBurst = [0.45, 0.95, 1, 0.95];
      const attackBurst = [1, 0.22, 0.1, 1];
      const attackPulse = [1, 0.18, 0.08, 0.85];

      // Double-tap force-move upgrades the pending attack-move arrow - don't restart.
      const upgrade =
        forceMove &&
        !!orderPing &&
        now - orderPing.started < ORDER_TOTAL_MS;

      if (upgrade) {
        orderPing.x = x;
        orderPing.y = gy;
        orderPing.z = z;
        orderPing.tint = mode;
      } else {
        const spinDir = nextOrderSpinDir;
        nextOrderSpinDir = -nextOrderSpinDir;
        orderPing = { x, y: gy, z, started: now, tint: mode, spinDir };
        const sparkColor = forceMove ? moveBurst : attackBurst;
        particles.emitBurst({
          position: [x, gy + 0.35 * zoom, z],
          color: sparkColor,
          count: 14,
          speed: 8 * zoom,
          verticalSpeed: 6 * zoom,
          gravity: [0, -35 * zoom, 0],
          drag: 2.5,
          lifetime: 0.28,
          startSize: 1.4 * zoom,
          endSize: 0.12 * zoom,
          // Past the shared 360-unit FX cull the splash vanished while still readable.
          cull: false,
        });
        // Attack-move ground ring - hot red flat wash (force-move gets cyan below).
        if (!forceMove) {
          particles.emitBurst({
            position: [x, gy + 0.18 * zoom, z],
            color: attackBurst,
            count: 20,
            speed: 14 * zoom,
            verticalSpeed: 3.0 * zoom,
            gravity: [0, -40 * zoom, 0],
            drag: 2.0,
            lifetime: 0.38,
            startSize: 1.9 * zoom,
            endSize: 0.06 * zoom,
            cull: false,
          });
          // Soft expanding pulse so the ring silhouette reads at a glance.
          particles.emit({
            position: [x, gy + 0.1 * zoom, z],
            velocity: [0, 0.5 * zoom, 0],
            gravity: [0, 0, 0],
            color: attackPulse,
            lifetime: 0.3,
            startSize: 2.2 * zoom,
            endSize: 12 * zoom,
            drag: 0.05,
            cull: false,
          });
        }
      }
      if (forceMove) {
        particles.emitBurst({
          position: [x, gy + 0.18 * zoom, z],
          color: moveBurst,
          count: 22,
          speed: 16 * zoom,
          verticalSpeed: 3.5 * zoom,
          gravity: [0, -42 * zoom, 0],
          drag: 2.0,
          lifetime: 0.4,
          startSize: 2.0 * zoom,
          endSize: 0.06 * zoom,
          cull: false,
        });
      }
      updateOrderMarker();
    },

    /** @deprecated use pingOrderMarker */
    showOrderMarker(x, z, y, tint) {
      if (x || z) this.pingOrderMarker(x, z, y, tint);
      else {
        orderPing = null;
        hideOrderMarker();
      }
    },

    onFrame(cb) {
      frameCb = cb;
    },

    setStorySpeech(payload) {
      storySpeechWorld.set?.(payload);
      xrFade.setLines?.(payload);
    },

    /** Headset veil. `ms` matches the desktop splash ease. */
    setXrFade(opacity, ms = 0) {
      xrFade.set?.(opacity, ms);
    },

    xrFadeOpacity() {
      return xrFade.opacity?.() ?? 0;
    },

    setFrameCpuTimingEnabled(on) {
      frameCpuTimingEnabled = !!on;
      frameCpuTimingLast = null;
    },

    /** Previous onBeforeRender hook; actual WebGPU execution is reported separately. */
    frameCpuTiming() {
      return frameCpuTimingLast ? { ...frameCpuTimingLast } : null;
    },

    captureScreenProjection(width, height) {
      return screenProjection(width, height);
    },

    worldToScreen(x, y, z) {
      const proj = screenProjection();
      if (!projectWorldToCanvas(proj.vp, x, y, z, proj.width, proj.height, screenOut)) {
        return null;
      }
      return { x: screenOut.x, y: screenOut.y };
    },

    /**
     * GPU mesh pick → sim entity id, or -1.
     * Uses rest-pose geometry for VAT units (instance matrix only).
     * Caller should filter alive / carried / owner.
     * Gated by USE_GPU_PICK - live path is rayPickSpheres*.
     */
    async pickUnit(clientX, clientY) {
      if (!USE_GPU_PICK || !gpuPicker) return -1;
      const cc = canvasCoords(clientX, clientY);
      const info = await safePickAsync(cc.x, cc.y, {
        filter: (mesh) => unitPickMeshes.has(mesh),
      });
      if (!info?.hit || !info.pickedMesh) return -1;
      const batch = unitPickMeshes.get(info.pickedMesh);
      if (!batch) return -1;
      const slot = info.thinInstanceIndex;
      if (slot < 0 || slot >= batch.entityIds.length) return -1;
      const id = batch.entityIds[slot];
      return Number.isInteger(id) && id >= 0 ? id : -1;
    },

    /** Screen → world ray (shared across unit + building picks on one click). */
    clientPickingRay(clientX, clientY) {
      const cc = canvasCoords(clientX, clientY);
      return pickingRay(cc.x, cc.y, viewProjection(), cc.width, cc.height);
    },

    /**
     * Nearest sphere hit. `count` defaults to spheres.length.
     * Pass a prebuilt ray to avoid a second unproject on the same click.
     */
    rayPickSpheres(clientX, clientY, spheres, count) {
      const ray = this.clientPickingRay(clientX, clientY);
      if (!ray) return -1;
      return this.rayHitSpheresNearest(ray, spheres, count);
    },

    rayHitSpheresNearest(ray, spheres, count = spheres.length) {
      if (!ray) return -1;
      const n = Math.min(count, spheres.length);
      let best = -1;
      let bestT = Infinity;
      for (let s = 0; s < n; s++) {
        const sp = spheres[s];
        const t = rayHitSphere(ray, sp.x, sp.y, sp.z, sp.r);
        if (t !== null && t < bestT) {
          bestT = t;
          best = sp.id != null ? sp.id : s;
        }
      }
      return best;
    },

    /**
     * Every sphere the ray hits, nearest first - packed-tight units all come back
     * instead of just the closest one, so callers can multi-select the whole clump.
     * Allocating form kept for dumpPickBench; prefer rayHitSpheresAllInto.
     */
    rayPickSpheresAll(clientX, clientY, spheres, count) {
      const ray = this.clientPickingRay(clientX, clientY);
      if (!ray) return [];
      const n = Math.min(count ?? spheres.length, spheres.length);
      const hits = [];
      for (let s = 0; s < n; s++) {
        const sp = spheres[s];
        const t = rayHitSphere(ray, sp.x, sp.y, sp.z, sp.r);
        if (t !== null) hits.push({ id: sp.id != null ? sp.id : s, t });
      }
      hits.sort((a, b) => a.t - b.t);
      return hits.map((h) => h.id);
    },

    /**
     * Zero-alloc multi-hit: writes sorted ids into outIds[0..return).
     * outTs is scratch for sort keys (same length as outIds).
     */
    rayHitSpheresAllInto(ray, spheres, count, outIds, outTs) {
      if (!ray) return 0;
      const sphereN = Math.min(count, spheres.length);
      const outCap = Math.min(outIds.length, outTs.length);
      let hitN = 0;
      for (let s = 0; s < sphereN && hitN < outCap; s++) {
        const sp = spheres[s];
        const t = rayHitSphere(ray, sp.x, sp.y, sp.z, sp.r);
        if (t === null) continue;
        outIds[hitN] = sp.id != null ? sp.id : s;
        outTs[hitN] = t;
        hitN++;
      }
      // Insertion sort - hitN is tiny (overlaps under cursor).
      for (let i = 1; i < hitN; i++) {
        const id = outIds[i];
        const t = outTs[i];
        let j = i - 1;
        while (j >= 0 && outTs[j] > t) {
          outIds[j + 1] = outIds[j];
          outTs[j + 1] = outTs[j];
          j--;
        }
        outIds[j + 1] = id;
        outTs[j + 1] = t;
      }
      return hitN;
    },

    screenToGround(clientX, clientY) {
      const cc = canvasCoords(clientX, clientY);
      const ray = pickingRay(cc.x, cc.y, viewProjection(), cc.width, cc.height);
      if (!ray) return null;
      return fieldSnap ? rayHitTerrain(ray, (x, z) => groundYAt(x, z)) : rayHitGround(ray);
    },

    canvasCoords,

    start() {
      if (engineStarted) return Promise.resolve();
      engineStarted = true;
      return startEngine(engine);
    },
  };
}
