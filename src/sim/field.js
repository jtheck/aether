// Grid navigation field - tiles, shallow height, marching-squares atlases, A*.
//
// Sim owns tile authority. Render reads a snapshot; never mutates this.
// World positions are Q16.16 fixed-point; tile size matches v1 (4 world units).

import * as fx from './fixed.js';

export const TILE = fx.fromFloat(4);
export const HALF_TILE = fx.div(TILE, fx.fromInt(2));
export const TILE_SIZE_F = 4;

/** Table silhouette chunks - keep in sync with tableShape.DEFAULT_CELL_SIZE. */
export const TABLE_CHUNK_TILES = 16;

/**
 * Tile count for an odd number of table chunks.
 * Odd sides put the world origin in the middle of a center chunk, not on a seam.
 * Even `chunks` rounds up.
 */
export function tilesForOddChunks(chunks, cellSize = TABLE_CHUNK_TILES) {
  const size = Math.max(1, cellSize | 0);
  let n = Math.max(1, chunks | 0);
  if ((n & 1) === 0) n += 1;
  return n * size;
}

/** Snap a tile count onto the nearest odd chunk board (tie goes larger). */
export function snapTilesToOddChunks(tiles, cellSize = TABLE_CHUNK_TILES) {
  const size = Math.max(1, cellSize | 0);
  const raw = Math.max(1, tiles | 0);
  let n = Math.max(1, Math.round(raw / size) || 1);
  if ((n & 1) === 0) {
    const down = n - 1;
    const up = n + 1;
    n = down < 1 || Math.abs(raw - up * size) <= Math.abs(raw - down * size) ? up : down;
  }
  return n * size;
}

/** Smallest lobby / Forge board - 5×5 chunks (odd). */
export const TINY_MAP_CHUNKS = 5;
export const TINY_MAP_W = tilesForOddChunks(TINY_MAP_CHUNKS);
export const TINY_MAP_H = TINY_MAP_W;
/** Normal play board - 13×13 chunks (odd). */
export const DEFAULT_MAP_CHUNKS = 13;
export const DEFAULT_MAP_W = tilesForOddChunks(DEFAULT_MAP_CHUNKS);
export const DEFAULT_MAP_H = DEFAULT_MAP_W;
/** Small skirmish board - one step down from default (matches Forge's 9-chunk size). */
export const SKIRMISH_MAP_CHUNKS = 9;
export const SKIRMISH_MAP_W = tilesForOddChunks(SKIRMISH_MAP_CHUNKS);
export const SKIRMISH_MAP_H = SKIRMISH_MAP_W;
/** Stress / animStress only - 31×31 chunks (odd). */
export const STRESS_MAP_CHUNKS = 31;
export const STRESS_MAP_W = tilesForOddChunks(STRESS_MAP_CHUNKS);
export const STRESS_MAP_H = STRESS_MAP_W;
/**
 * Largest board that stays one full draw. One odd size past stress.
 * Anything longer uses terrain LOD.
 */
export const LOD_MAP_CHUNKS = STRESS_MAP_CHUNKS + 2;
/** Forge presets - 5 / 9 / 13 chunks. The editor also accepts any odd count in range. */
export const FORGE_MAP_SIZES = [TINY_MAP_CHUNKS, SKIRMISH_MAP_CHUNKS, DEFAULT_MAP_CHUNKS]
  .map((chunks) => tilesForOddChunks(chunks));
/** Smallest Forge board. Largest is past stress; A* scratch grows to fit. */
export const FORGE_MIN_CHUNKS = TINY_MAP_CHUNKS;
/** 63×16 = 1008 tiles on a side. Odd, and about twice the stress board. */
export const FORGE_MAX_CHUNKS = 63;

/** Odd chunk count inside the Forge range. Even input steps up to the next odd count. */
export function clampForgeChunks(chunks) {
  let n = Math.round(Number(chunks));
  if (!Number.isFinite(n)) n = SKIRMISH_MAP_CHUNKS;
  if ((n & 1) === 0) n += 1;
  if (n < FORGE_MIN_CHUNKS) n = FORGE_MIN_CHUNKS;
  if (n > FORGE_MAX_CHUNKS) n = FORGE_MAX_CHUNKS;
  return n;
}

/** Tile count for a Forge chunk count after clamping. */
export function forgeTilesForChunks(chunks) {
  return tilesForOddChunks(clampForgeChunks(chunks));
}

/** Default playable board in tiles (aliases for callers that want the normal size). */
export const MAP_W = DEFAULT_MAP_W;
export const MAP_H = DEFAULT_MAP_H;
/** Ground is 832×832 centered on the origin (−416…416 world units) for default play. */
export const WORLD_HALF_F = (MAP_W * TILE_SIZE_F) / 2;
export const WORLD_HALF = fx.fromInt(WORLD_HALF_F);

/** Active session dims - set by createField/buildField / setActiveMapSize. */
let _mapW = MAP_W;
let _mapH = MAP_H;
let _worldHalfF = WORLD_HALF_F;
let _worldHalf = WORLD_HALF;
let _worldHalfZF = WORLD_HALF_F;
let _worldHalfZ = WORLD_HALF;

export function worldHalfFFromMap(mapW) {
  return (mapW * TILE_SIZE_F) / 2;
}

export function worldHalfZFFromMap(mapH) {
  return (mapH * TILE_SIZE_F) / 2;
}

/**
 * Stress play-camera box - 19 chunks covers the pie ring
 * (inner ~0.30·table … support ~0.90·table − 32) and still leaves a vista rim.
 */
export const STRESS_CAMERA_CHUNKS = 19;
export const STRESS_CAMERA_HALF_F = worldHalfFFromMap(tilesForOddChunks(STRESS_CAMERA_CHUNKS));

export function worldHalfFFromField(field) {
  return worldHalfFFromMap(field.width);
}

export function worldHalfZFFromField(field) {
  return worldHalfZFFromMap(field?.height ?? _mapH);
}

export function activeMapW() {
  return _mapW;
}

export function activeMapH() {
  return _mapH;
}

export function activeWorldHalfF() {
  return _worldHalfF;
}

export function activeWorldHalf() {
  return _worldHalf;
}

export function activeWorldHalfZF() {
  return _worldHalfZF;
}

export function activeWorldHalfZ() {
  return _worldHalfZ;
}

/** Switch session map size (A*, world↔tile, spatial). Call before createWorld for that session. */
export function setActiveMapSize(mapW = DEFAULT_MAP_W, mapH = DEFAULT_MAP_H) {
  const w = Math.max(1, mapW | 0);
  const h = Math.max(1, mapH | 0);
  _mapW = w;
  _mapH = h;
  _worldHalfF = worldHalfFFromMap(w);
  _worldHalf = fx.fromInt(_worldHalfF);
  _worldHalfZF = worldHalfZFFromMap(h);
  _worldHalfZ = fx.fromInt(_worldHalfZF);
  ensureAstarCapacity(w * h);
}

/** Map tile counts for boot config - large board under stress / oversized armies. */
export function mapSizeForConfig({ stressPerSide = 0, animStressPerSide = 0, armyPerSide = 0, mapW, mapH } = {}) {
  if (mapW != null && mapH != null) {
    return { mapW: mapW | 0, mapH: mapH | 0 };
  }
  // Default KOTH army is 76; anything larger gets the stress board for packing room.
  if ((stressPerSide | 0) > 0 || (animStressPerSide | 0) > 0 || (armyPerSide | 0) > 76) {
    return { mapW: STRESS_MAP_W, mapH: STRESS_MAP_H };
  }
  return { mapW: DEFAULT_MAP_W, mapH: DEFAULT_MAP_H };
}

/** Semantic terrain per cell. */
export const TERRAIN = {
  WATER: 1,
  DIRT: 2,
  GRASS: 3,
  /** Loose stone. Base of the pave set; tile draws over it. */
  GRAVEL: 4,
  /** Cobble pavers. Overlay of the pave set. */
  TILE: 5,
  /** Pattern on the cobble. Top of the pave set. */
  DECORATIVE: 6,
  /** Cracked earth. Base of the burn set; charred draws over it. */
  SCORCHED: 7,
  /** Black stone. Overlay of the burn set; lava draws over it. */
  CHARRED: 8,
  /** Molten rock. Top of the burn set. */
  LAVA: 9,
  /** Packed snow. Base of the snow set; frozen draws over it. */
  SNOW: 10,
  /** Ice crust. Top of the snow set. */
  FROZEN: 11,
  /** Snowy grass. Ground of the ice biome; snow draws over it. */
  SNOWGRASS: 12,
};

/**
 * Generator trios. Cover fills the grass role, ground the dirt role, liquid the water role.
 * @type {Record<string, { name: string, cover: number, ground: number, liquid: number }>}
 */
export const BIOMES = {
  temperate: { name: 'Temperate', cover: TERRAIN.GRASS, ground: TERRAIN.DIRT, liquid: TERRAIN.WATER },
  ice: { name: 'Ice', cover: TERRAIN.SNOW, ground: TERRAIN.SNOWGRASS, liquid: TERRAIN.WATER },
  fire: { name: 'Fire', cover: TERRAIN.SCORCHED, ground: TERRAIN.DIRT, liquid: TERRAIN.WATER },
  building: { name: 'Building', cover: TERRAIN.GRAVEL, ground: TERRAIN.DIRT, liquid: TERRAIN.WATER },
};

export const DEFAULT_BIOME = 'temperate';

export function biomeById(id) {
  return BIOMES[id] || BIOMES[DEFAULT_BIOME];
}

/** Which 4×4 atlas PNG a tile's shore comes from. 3, 6, 11, 14, 18, and 22 are junction sheets. */
export const ATLAS = {
  GRASS_DIRT: 0,
  GRASS_WATER: 1,
  DIRT_WATER: 2,
  TILE_GRAVEL: 4,
  /** Gravel blob on dirt. Tile and decorative count as gravel on this shore. */
  GRAVEL_DIRT: 5,
  /** Decorative blob on tile. */
  DECORATIVE_TILE: 7,
  /** Scorched blob on dirt. Charred and lava count as scorched on this shore. */
  SCORCHED_DIRT: 8,
  /** Charred blob on scorched. */
  CHARRED_SCORCHED: 9,
  /** Lava blob on charred. */
  LAVA_CHARRED: 10,
  /** Lava blob on scorched, when no charred sits between them. */
  LAVA_SCORCHED: 23,
  /** Snow blob on dirt. Frozen counts as snow on this shore. */
  SNOW_DIRT: 12,
  /** Frozen blob on snow. */
  FROZEN_SNOW: 13,
  /** Snow blob on water. Frozen counts as snow on this shore. */
  SNOW_WATER: 15,
  /** Scorched blob on water. Lava still counts as scorched here. Charred uses its own sheet. */
  SCORCHED_WATER: 16,
  /** Gravel blob on water. Tile and decorative count as gravel on this shore. */
  GRAVEL_WATER: 17,
  /** Snow blob on snowy grass. Frozen counts as snow on this shore. */
  SNOW_SNOWGRASS: 19,
  /** Snowy grass blob on dirt. */
  SNOWGRASS_DIRT: 20,
  /** Snowy grass blob on water. */
  SNOWGRASS_WATER: 21,
  /** Charred blob on grass. */
  CHARRED_GRASS: 24,
  /** Charred blob on water. Scorched still uses atlas-scorched-water. */
  CHARRED_WATER: 25,
  /** Charred blob on snowy grass. */
  CHARRED_SNOWGRASS: 26,
};

/** Sheet id sits above this. Twenty bits hold a shore junction key. */
export const LAYER_SHIFT = 20;
const LAYER_CELL_MASK = (1 << LAYER_SHIFT) - 1;

export function packLayer(sheet, cell) {
  return (sheet << LAYER_SHIFT) | (cell & LAYER_CELL_MASK);
}

export function layerSheet(layer) {
  return layer >>> LAYER_SHIFT;
}

export function layerCell(layer) {
  return layer & LAYER_CELL_MASK;
}

const ATLAS_CELL_FULL = 6;
const ATLAS_CELL_EMPTY = 12;

/**
 * Sets that blend only among themselves. Grass / dirt / water stay on their
 * own sheets. `order` is low to high - later members draw over earlier ones.
 * `pairs` is [high, low, atlas]. Two members need one sheet. A higher member
 * with no sheet onto a lower tile counts as the member beneath it.
 * Gravel meets dirt on atlas-gravel-dirt, scorched on atlas-scorched-dirt,
 * and snow on atlas-snow-dirt. Those shores are sampled from the dirt tile.
 * The same covers meet water on atlas-snow-water, atlas-scorched-water, and
 * atlas-gravel-water. Dirt still meets water on atlas-dirt-water.
 * Snowy grass meets snow on atlas-snow-snowgrass, dirt on atlas-snowgrass-dirt,
 * and water on atlas-snowgrass-water. It is the ice biome's dirt.
 */
export const TERRAIN_BLEND_SETS = [
  {
    order: [TERRAIN.GRAVEL, TERRAIN.TILE, TERRAIN.DECORATIVE],
    pairs: [
      [TERRAIN.TILE, TERRAIN.GRAVEL, ATLAS.TILE_GRAVEL],
      [TERRAIN.DECORATIVE, TERRAIN.TILE, ATLAS.DECORATIVE_TILE],
    ],
  },
  {
    order: [TERRAIN.SCORCHED, TERRAIN.CHARRED, TERRAIN.LAVA],
    pairs: [
      [TERRAIN.CHARRED, TERRAIN.SCORCHED, ATLAS.CHARRED_SCORCHED],
      [TERRAIN.LAVA, TERRAIN.CHARRED, ATLAS.LAVA_CHARRED],
      [TERRAIN.LAVA, TERRAIN.SCORCHED, ATLAS.LAVA_SCORCHED],
    ],
  },
  {
    order: [TERRAIN.SNOW, TERRAIN.FROZEN],
    pairs: [
      [TERRAIN.FROZEN, TERRAIN.SNOW, ATLAS.FROZEN_SNOW],
    ],
  },
];

/** @type {Map<number, { set: { order: number[], pairs: number[][] }, rank: number }>} */
const blendMembership = new Map();
for (const set of TERRAIN_BLEND_SETS) {
  for (let rank = 0; rank < set.order.length; rank++) {
    blendMembership.set(set.order[rank], { set, rank });
  }
}

function pairAtlas(set, high, low) {
  const pairs = set.pairs;
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === high && pairs[i][1] === low) return pairs[i][2];
  }
  return -1;
}

export function isBlendAtlas(id) {
  for (const set of TERRAIN_BLEND_SETS) {
    for (let i = 0; i < set.pairs.length; i++) {
      if (set.pairs[i][2] === id) return true;
    }
  }
  return false;
}

/**
 * Packed `sheet << LAYER_SHIFT | cell` for a side blend set, or null for grass / dirt / water.
 * The top member is the solid cell. A lower member shows the highest overlay
 * touching its corners, or the empty cell when nothing does.
 */
export function blendSetLayer(types, width, height, x, z) {
  const self = types[z * width + x];
  const member = blendMembership.get(self);
  if (!member) return null;
  const { set, rank } = member;
  const top = set.order[set.order.length - 1];
  if (self === top) {
    const under = set.order[rank - 1];
    const sheet = pairAtlas(set, top, under);
    return packLayer(sheet >= 0 ? sheet : set.pairs[0][2], ATLAS_CELL_FULL);
  }
  for (let i = set.order.length - 1; i > rank; i--) {
    const above = set.order[i];
    const sheet = pairAtlas(set, above, self);
    if (sheet < 0) continue;
    const also = [];
    for (let j = i + 1; j < set.order.length; j++) {
      if (pairAtlas(set, set.order[j], self) < 0) also.push(set.order[j]);
    }
    const cell = terrainCornerCell(types, width, height, x, z, above, ...also);
    if (cell === ATLAS_CELL_EMPTY) continue;
    return packLayer(sheet, cell);
  }
  const sheet = pairAtlas(set, set.order[rank + 1], self);
  return packLayer(sheet >= 0 ? sheet : set.pairs[0][2], ATLAS_CELL_EMPTY);
}

/** World-Y scale for heightMap (0–1) - tile ripples plus edge-locked region lift. */
export const HEIGHT_AMPLITUDE = 14;
/**
 * Shallow dish under the water surface.
 * A constant offset, so a lake stays at its own elevation instead of scaling toward y = 0.
 */
export const WATER_RECESS = 0.45;

/** Water and lava. Each levels as its own pool and does not mix with the other. */
export function isLiquidTerrain(terrain) {
  return terrain === TERRAIN.WATER || terrain === TERRAIN.LAVA;
}

/**
 * Impassable liquid. Open water is atlas cell 12. Every lava tile is the pool;
 * the charred bank stays walkable.
 */
export function isBlockedLiquid(field, i) {
  const t = field?.terrainTypes?.[i];
  if (t === TERRAIN.LAVA) return true;
  return t === TERRAIN.WATER && field.tileType?.[i] === 12;
}
/**
 * Bank tiles may slide toward their pond's waterline, but only this far (world Y).
 * Enough to take the roll out of a normal shore. A steep bank stays a bank.
 */
const WATER_SHORE_SLIDE = 1.5;
/** Open water keeps a little of the felt so it is not a hard plane. */
const WATER_FLAT = 0.94;
/** Tiles from the table rim before seeded chunk lift is allowed to reach full height. */
export const EDGE_LOCK_TILES = 8;
/**
 * Raise / lower / level brush, added after the rim lock. Negative lowers.
 * Wide enough for the extra height allowed inland of the table edge.
 */
export const PAINTED_LIFT_MIN = -3.6;
export const PAINTED_LIFT_MAX = 2.5;
/** Table-edge felt stays under the wooden rim, and this far down. */
const SCULPT_HI_Y = 9.5;
const SCULPT_LO_Y = -6.5;
/** Inland of the edge the felt may rise and sink further. */
const SCULPT_INNER_HI_Y = 20;
const SCULPT_INNER_LO_Y = -15;
/** Steepest felt step, world Y per tile. Keeps shores and brush edges from going vertical. */
const MAX_SLOPE_Y = 2.8;
const DETAIL_WEIGHT = 0.4;
const LIFT_WEIGHT = 0.6;
export const REGION_LIFT_STEP = 0.07;
export const REGION_LIFT_MIN = 0;
export const REGION_LIFT_MAX = 1;

// Diagonal step cost in fixed-point (sqrt(2) ≈ 1.414 * ONE).
const DIAG_COST = fx.fromFloat(1.414);
const CARD_COST = fx.ONE;
/**
 * Extra A* edge cost when entering a slow tile (Drayage / rally planner).
 * Matches move slow ≈ 0.45 → path pays ~1/0.45 so detours can win.
 */
export const SLOW_PATH_COST_MUL = fx.fromFloat(1 / 0.45);
/**
 * Extra A* edge cost when entering a non-tree tile (myco wander).
 * Trees stay at CARD/DIAG so the octile heuristic stays admissible;
 * open ground is expensive enough that a nearby grove wins a detour.
 */
export const TREE_SEEK_OPEN_MUL = fx.fromFloat(4);
/** Matches scenery.SCENERY.TREE - field.js cannot import scenery (cycle). */
const SCENERY_TREE = 1;

/** Marching-squares case (0–15) → atlas cell index (matches v1 atlas art). */
const CASE_TO_ATLAS = new Uint8Array([
  12, 0, 15, 11, 13, 3, 4, 2, 8, 14, 9, 7, 1, 5, 10, 6,
]);

/**
 * @param {number} [seed]
 * @param {{ width?: number, height?: number }} [dims]
 */
export function createField(seed = 0, dims = {}) {
  const width = dims.width ?? DEFAULT_MAP_W;
  const height = dims.height ?? DEFAULT_MAP_H;
  setActiveMapSize(width, height);
  const n = width * height;
  const field = {
    width,
    height,
    worldHalfF: _worldHalfF,
    seed: seed >>> 0,
    activeMask: new Uint8Array(n),
    pass: new Uint8Array(n),
    slowMask: new Uint8Array(n),
    /** Slow tiles owned by farms/agoras - survives tree fell clears. */
    structureSlowMask: new Uint8Array(n),
    /** 1-tile yellow ring around rocks - survives tree fell clears. */
    rockSlowMask: new Uint8Array(n),
    /** Yellow ring inside the table silhouette - survives tree fell clears. */
    tableSlowMask: new Uint8Array(n),
    sceneryType: new Uint8Array(n),
    /** Forge stamps (mushrooms, wagons, torches, derricks, windvanes, standards). */
    doodadType: new Uint8Array(n),
    /** Banner swatch index for standards. 0 is the first army color. */
    doodadColor: new Uint8Array(n),
    // Per-tile wood remaining / burn timer (0 when no living tree).
    treeStock: new Uint8Array(n),
    treeBurn: new Uint16Array(n),
    /** Canopy look: 0 green, 1 snow, 2 char. Forge paint; shaders read this. */
    treeLook: new Uint8Array(n),
    burningTrees: [],
    treeDirty: [],
    treeStockHash: 0,
    // Per-tile stone/mineral remaining on rock CENTER tiles (0 otherwise).
    rockStock: new Uint16Array(n),
    rockDirty: [],
    rockStockHash: 0,
    // 1 on a farm's CENTER tile - an infinite food node villagers work in place.
    foodNode: new Uint8Array(n),
    heightMap: new Float32Array(n),
    /** Natural per-tile ripples (0–1). Region lift is composed on top. */
    detailHeight: new Float32Array(n),
    /** Seeded chunk lift (0–1). Fades out at the rails. */
    regionLift: new Float32Array(n),
    /** Raise / lower / level brush. Not faded at the rails. */
    paintedLift: new Float32Array(n),
    terrainTypes: new Uint8Array(n),
    tileType: new Uint8Array(n),
    atlasId: new Uint8Array(n),
  };
  field.activeMask.fill(1);
  return field;
}

/**
 * Seeded procedural field: shallow height → terrain → marching squares → pass.
 * `spawnPads` (world x/z) keeps those starts on grass. Omit it to dry the
 * usual 1v1 and team pads. Pass `[]` to leave every lake where the seed put it.
 * @param {number} [seed]
 * @param {{ width?: number, height?: number, spawnPads?: Array<[number, number]>, spawnPadClearTiles?: number, biome?: string }} [dims]
 */
export function buildField(seed = 0, dims = {}) {
  const field = createField(seed, dims);
  generateHeightMap(field);
  assignTerrainByElevation(field, dims.spawnPads, dims.spawnPadClearTiles, dims.biome);
  seedRegionLift(field);
  composeHeightMap(field);
  applyTerrainTransitions(field);
  updatePassFromWater(field);
  return field;
}

/**
 * Land mask and pass bits only. Same terrain as buildField - height is not
 * an input to the water cut - so a pre-match check can skip the mesh.
 * @param {number} [seed]
 * @param {{ width?: number, height?: number, spawnPads?: Array<[number, number]>, spawnPadClearTiles?: number, biome?: string }} [dims]
 */
export function buildTerrainField(seed = 0, dims = {}) {
  const field = createField(seed, dims);
  assignTerrainByElevation(field, dims.spawnPads, dims.spawnPadClearTiles, dims.biome);
  applyTerrainTransitions(field);
  updatePassFromWater(field);
  return field;
}

/** @deprecated Prefer buildField - kept for call sites / tests. */
export function buildDemoField(seed = 0) {
  return buildField(seed);
}

/** Clone typed arrays for postMessage (worker keeps its own). */
export function fieldSnapshot(field) {
  const snapshot = {
    width: field.width,
    height: field.height,
    worldHalfF: field.worldHalfF ?? worldHalfFFromField(field),
    cameraHalfF: field.cameraHalfF > 0 ? field.cameraHalfF : 0,
    seed: field.seed,
    heightMap: field.heightMap.slice(),
    terrainTypes: field.terrainTypes.slice(),
    tileType: field.tileType.slice(),
    atlasId: field.atlasId.slice(),
    pass: field.pass.slice(),
    slowMask: field.slowMask.slice(),
    structureSlowMask: field.structureSlowMask?.slice?.()
      ?? new Uint8Array(field.width * field.height),
    rockSlowMask: field.rockSlowMask?.slice?.()
      ?? new Uint8Array(field.width * field.height),
    tableSlowMask: field.tableSlowMask?.slice?.()
      ?? new Uint8Array(field.width * field.height),
    tableEdge: field.tableEdge?.slice?.()
      ?? new Uint8Array(field.width * field.height),
    tableCenter: field.tableCenter ? { ...field.tableCenter } : null,
    suppressCenterBlock: !!field.suppressCenterBlock,
    tableEdgeBlocks: Array.isArray(field.tableEdgeBlocks)
      ? field.tableEdgeBlocks.map((p) => ({ x: p.x, z: p.z, ox: p.ox ?? 0, oz: p.oz ?? 0 }))
      : [],
    tableCornerBlocks: Array.isArray(field.tableCornerBlocks)
      ? field.tableCornerBlocks.map((p) => ({ x: p.x, z: p.z }))
      : [],
    sceneryType: field.sceneryType.slice(),
    doodadType: field.doodadType?.slice?.() ?? new Uint8Array(field.width * field.height),
    doodadColor: field.doodadColor?.slice?.() ?? new Uint8Array(field.width * field.height),
    treeStock: field.treeStock?.slice?.() ?? new Uint8Array(field.width * field.height),
    treeLook: field.treeLook?.slice?.() ?? new Uint8Array(field.width * field.height),
    treeBurn: field.treeBurn instanceof Uint16Array
      ? field.treeBurn.slice()
      : new Uint16Array(field.treeBurn ?? field.width * field.height),
    rockStock: field.rockStock?.slice?.() ?? new Uint16Array(field.width * field.height),
    rockStockHash: field.rockStockHash | 0,
    foodNode: field.foodNode?.slice?.() ?? new Uint8Array(field.width * field.height),
    backdrops: Array.isArray(field.backdrops)
      ? field.backdrops.map((b) => ({ ...b }))
      : [],
  };
  if (field.walls?.runs?.length) {
    snapshot.walls = {
      style: { ...field.walls.style },
      runs: field.walls.runs.map((run) => {
        const row = {
          closed: !!run.closed,
          kind: run.kind === 'dungeon' ? 'dungeon' : 'castle',
          points: (run.points || []).map((p) => ({ x: p.x, z: p.z })),
          openings: (run.openings || []).map((o) => ({
            d: o.d,
            span: o.span,
            gate: o.gate ? 1 : 0,
            open: o.open ? 1 : 0,
          })),
        };
        if (run.size === 'small' || run.size === 'medium' || run.size === 'large') row.size = run.size;
        if (run.style) row.style = { ...run.style };
        return row;
      }),
    };
  }
  if (field.wallBlock?.length) snapshot.wallBlock = field.wallBlock.slice();
  if (field.standardBlock?.length) snapshot.standardBlock = field.standardBlock.slice();
  const tileMask = field.activeMask ?? field.tileMask ?? field.enabledMask;
  if (tileMask?.slice) snapshot.activeMask = tileMask.slice();
  if (field.chunkMask && typeof field.chunkMask[Symbol.iterator] === 'function') {
    snapshot.chunkMask = new Map(field.chunkMask);
    snapshot.chunkSize = Number(field.chunkSize) || 16;
  }
  if (field.tableShape?.cellMask) {
    snapshot.tableShape = {
      cellSize: field.tableShape.cellSize,
      chunksX: field.tableShape.chunksX,
      chunksZ: field.tableShape.chunksZ,
      cellMask: field.tableShape.cellMask.slice(),
      cellRadius: field.tableShape.cellRadius?.slice?.()
        ?? new Uint8Array(field.tableShape.cellMask.length),
    };
  }
  return snapshot;
}

function waterTouchesBank(liquid, width, height, x, z) {
  const self = liquid[z * width + x];
  for (let dz = -1; dz <= 1; dz++) {
    const nz = z + dz;
    if (nz < 0 || nz >= height) return true;
    const row = nz * width;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= width || liquid[row + nx] !== self) return true;
    }
  }
  return false;
}

/**
 * Flatten each connected body of water or lava toward its own shoreline.
 * The bank stays on the felt. Open liquid levels off at that pond's elevation,
 * not at the lowest point on the map. A lava pool beside a lake stays its own body.
 */
export function rebuildWaterSurface(field) {
  const { width, height, heightMap, terrainTypes } = field;
  const n = width * height;
  let level = field.waterLevel;
  const prev = level && level.length === n ? level.slice() : null;
  if (!level || level.length !== n) {
    level = new Float32Array(n);
    field.waterLevel = level;
  }
  const liquid = new Uint8Array(n);
  let liquidCount = 0;
  for (let i = 0; i < n; i++) {
    level[i] = heightMap[i];
    const id = terrainTypes[i] === TERRAIN.WATER ? 1 : terrainTypes[i] === TERRAIN.LAVA ? 2 : 0;
    if (!id) continue;
    liquid[i] = id;
    liquidCount++;
  }
  field.waterSurfaceReady = true;
  if (liquidCount === 0) return level;

  const comp = new Int32Array(n);
  comp.fill(-1);
  const dist = new Uint16Array(n);
  dist.fill(0xffff);
  const queue = new Int32Array(liquidCount);
  let compId = 0;
  let qt = 0;
  for (let i = 0; i < n; i++) {
    if (liquid[i] === 0 || comp[i] !== -1) continue;
    let qh = qt;
    queue[qt++] = i;
    comp[i] = compId;
    while (qh < qt) {
      const cur = queue[qh++];
      const x = cur % width;
      const z = (cur / width) | 0;
      const kind = liquid[cur];
      for (let dz = -1; dz <= 1; dz++) {
        const nz = z + dz;
        if (nz < 0 || nz >= height) continue;
        const row = nz * width;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const j = row + nx;
          if (liquid[j] !== kind || comp[j] !== -1) continue;
          comp[j] = compId;
          queue[qt++] = j;
        }
      }
    }
    compId++;
  }

  qt = 0;
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      if (liquid[i] === 0 || !waterTouchesBank(liquid, width, height, x, z)) continue;
      dist[i] = 0;
      queue[qt++] = i;
    }
  }
  let qh = 0;
  while (qh < qt) {
    const cur = queue[qh++];
    const x = cur % width;
    const z = (cur / width) | 0;
    const kind = liquid[cur];
    const nd = dist[cur] + 1;
    if (x > 0 && liquid[cur - 1] === kind && dist[cur - 1] > nd) {
      dist[cur - 1] = nd;
      queue[qt++] = cur - 1;
    }
    if (x + 1 < width && liquid[cur + 1] === kind && dist[cur + 1] > nd) {
      dist[cur + 1] = nd;
      queue[qt++] = cur + 1;
    }
    if (z > 0 && liquid[cur - width] === kind && dist[cur - width] > nd) {
      dist[cur - width] = nd;
      queue[qt++] = cur - width;
    }
    if (z + 1 < height && liquid[cur + width] === kind && dist[cur + width] > nd) {
      dist[cur + width] = nd;
      queue[qt++] = cur + width;
    }
  }

  const shoreSum = new Float64Array(compId);
  const shoreCnt = new Uint32Array(compId);
  const allSum = new Float64Array(compId);
  const allCnt = new Uint32Array(compId);
  for (let i = 0; i < n; i++) {
    if (liquid[i] === 0) continue;
    const id = comp[i];
    allSum[id] += heightMap[i];
    allCnt[id]++;
    if (dist[i] === 0) {
      shoreSum[id] += heightMap[i];
      shoreCnt[id]++;
    }
  }
  const plane = new Float64Array(compId);
  for (let id = 0; id < compId; id++) {
    plane[id] = shoreCnt[id] ? shoreSum[id] / shoreCnt[id] : allSum[id] / allCnt[id];
  }

  const shoreCap = WATER_SHORE_SLIDE / HEIGHT_AMPLITUDE;
  for (let i = 0; i < n; i++) {
    if (liquid[i] === 0) continue;
    const orig = heightMap[i];
    const delta = (plane[comp[i]] - orig) * WATER_FLAT;
    const d = dist[i];
    if (d === 0) {
      const slide = delta > shoreCap ? shoreCap : delta < -shoreCap ? -shoreCap : delta;
      level[i] = orig + slide;
    } else if (d === 1) {
      const slide = delta > shoreCap ? shoreCap : delta < -shoreCap ? -shoreCap : delta;
      level[i] = orig + slide + (delta - slide) * 0.65;
    } else {
      level[i] = orig + delta;
    }
    // Rails and plinths are locked to the felt. Fade the pond flatness out
    // so the water meets that wood instead of pulling a gap open.
    const e = edgeLockAt(field, i);
    if (e < 1) level[i] = orig + (level[i] - orig) * e;
  }
  relaxWaterSlope(field, level);
  if (prev) {
    // Accumulates until consumed. Several brush stamps can land between two
    // repaints, and each one can move a whole pond.
    let mask = field.waterDirty;
    if (!mask || mask.length !== n) {
      mask = new Uint8Array(n);
      field.waterDirty = mask;
    }
    for (let i = 0; i < n; i++) {
      if (!isLiquidTerrain(terrainTypes[i])) continue;
      if (Math.abs(prev[i] - level[i]) > 1e-4) mask[i] = 1;
    }
  }
  return level;
}

/** Tiles whose flat water level moved since the last call. Clears them. */
export function consumeWaterDirty(field) {
  const mask = field?.waterDirty;
  const dirty = [];
  if (!mask) return dirty;
  const { width } = field;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 0) continue;
    dirty.push({ x: i % width, z: (i / width) | 0 });
    mask[i] = 0;
  }
  return dirty;
}

/** Pull a flat pond into a ramp where it meets higher or lower ground. */
function relaxWaterSlope(field, level) {
  const maxDh = MAX_SLOPE_Y / HEIGHT_AMPLITUDE;
  const { width, height, terrainTypes, heightMap } = field;
  const n = width * height;
  if (!heightMap || heightMap.length !== n) return;
  const visAt = (i) => {
    if (!isLiquidTerrain(terrainTypes[i])) return heightMap[i];
    const e = edgeLockAt(field, i);
    return level[i] - (WATER_RECESS * e) / HEIGHT_AMPLITUDE;
  };
  const ortho = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let iter = 0; iter < 24; iter++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      if (!isLiquidTerrain(terrainTypes[i])) continue;
      const x = i % width;
      const z = (i / width) | 0;
      let lo = -Infinity;
      let hi = Infinity;
      for (let s = 0; s < 4; s++) {
        const nx = x + ortho[s][0];
        const nz = z + ortho[s][1];
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const nv = visAt(nz * width + nx);
        if (nv - maxDh > lo) lo = nv - maxDh;
        if (nv + maxDh < hi) hi = nv + maxDh;
      }
      const e = edgeLockAt(field, i);
      let vis = level[i] - (WATER_RECESS * e) / HEIGHT_AMPLITUDE;
      let next = vis;
      if (lo > hi) next = (lo + hi) * 0.5;
      else if (vis < lo) next = lo;
      else if (vis > hi) next = hi;
      if (next === vis) continue;
      level[i] = next + (WATER_RECESS * e) / HEIGHT_AMPLITUDE;
      moved = true;
    }
    if (!moved) break;
  }
}

function edgeLockAt(field, i) {
  const lock = field.edgeLock;
  if (!lock || lock.length !== field.width * field.height) return 1;
  const e = lock[i];
  return e < 0 ? 0 : e > 1 ? 1 : e;
}

export function ensureWaterSurface(field) {
  const n = field.width * field.height;
  if (field.waterSurfaceReady && field.waterLevel?.length === n) return field.waterLevel;
  return rebuildWaterSurface(field);
}

/** World Y at a grid corner (cx, cz in 0…MAP inclusive). */
export function cornerHeightWorld(field, cx, cz) {
  return tileHeightWorld(field, cx, cz);
}

/** World Y for a tile. Water and lava sit in a shallow dish on a smoothed local surface. */
export function tileHeightWorld(field, tx, tz) {
  const x = tx < 0 ? 0 : tx >= field.width ? field.width - 1 : tx;
  const z = tz < 0 ? 0 : tz >= field.height ? field.height - 1 : tz;
  const i = z * field.width + x;
  ensureWaterSurface(field);
  const liquid = isLiquidTerrain(field.terrainTypes[i]);
  const h = liquid ? field.waterLevel[i] : field.heightMap[i];
  const y = h * HEIGHT_AMPLITUDE;
  if (liquid) return y - WATER_RECESS * edgeLockAt(field, i);
  return y;
}

export function tileKey(tx, tz) {
  return tz * _mapW + tx;
}

export function inBounds(tx, tz) {
  return tx >= 0 && tz >= 0 && tx < _mapW && tz < _mapH;
}

export function isPassable(field, tx, tz) {
  if (tx < 0 || tz < 0 || tx >= _mapW || tz >= _mapH) return false;
  const key = tz * _mapW + tx;
  const mask = field.activeMask;
  if (mask && mask[key] === 0) return false;
  return field.pass[key] !== 0;
}

export function setBlocked(field, tx, tz) {
  if (inBounds(tx, tz)) field.pass[tileKey(tx, tz)] = 0;
}

export function isSlowTile(field, tx, tz) {
  if (!inBounds(tx, tz)) return false;
  return field.slowMask?.[tileKey(tx, tz)] !== 0;
}

/** Living tree (stock) or scenery tree mark - not farm/rock/table yellow. */
export function isTreeTile(field, tx, tz) {
  if (!inBounds(tx, tz)) return false;
  const i = tileKey(tx, tz);
  return (field.treeStock?.[i] | 0) > 0 || field.sceneryType?.[i] === SCENERY_TREE;
}

/** Count living-tree tiles on a Bresenham walk (same grid walk as lineClear). */
export function countTreesAlongLine(field, x0, z0, x1, z1) {
  let tx0 = worldToTile(x0);
  let tz0 = worldToTileZ(z0);
  const tx1 = worldToTile(x1);
  const tz1 = worldToTileZ(z1);
  let dx = Math.abs(tx1 - tx0);
  let dz = Math.abs(tz1 - tz0);
  const sx = tx0 < tx1 ? 1 : -1;
  const sz = tz0 < tz1 ? 1 : -1;
  let err = dx - dz;
  let n = 0;
  while (true) {
    if (isTreeTile(field, tx0, tz0)) n++;
    if (tx0 === tx1 && tz0 === tz1) return n;
    const e2 = err << 1;
    if (e2 > -dz) {
      err -= dz;
      tx0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      tz0 += sz;
    }
  }
}

/** Apply a v1-compatible enabled/disabled chunk map to sim and render authority. */
export function applyChunkMask(field, chunkMask, chunkSize = 16) {
  if (!field?.activeMask || !chunkMask || typeof chunkMask.get !== 'function') return;
  const size = Math.max(1, Math.floor(chunkSize));
  for (let tz = 0; tz < field.height; tz++) {
    const cz = Math.floor(tz / size);
    for (let tx = 0; tx < field.width; tx++) {
      const cx = Math.floor(tx / size);
      field.activeMask[tz * field.width + tx] =
        chunkMask.get(`${cx},${cz}`) === false ? 0 : 1;
    }
  }
  field.chunkMask = new Map(chunkMask);
  field.chunkSize = size;
  updatePassFromWater(field);
}

/** World X → tile column. Square boards share this half with Z. */
export function worldToTile(x) {
  const n = x + _worldHalf;
  if (n >= 0) return Math.floor(n / TILE);
  return fx.toInt(fx.div(n, TILE));
}

/** World Z → tile row. Matches `worldToTile` when the board is square. */
export function worldToTileZ(z) {
  const n = z + _worldHalfZ;
  if (n >= 0) return Math.floor(n / TILE);
  return fx.toInt(fx.div(n, TILE));
}

export function tileCenterX(tx) {
  return fx.mul(fx.fromInt(tx), TILE) + HALF_TILE - _worldHalf;
}

export function tileCenterY(tz) {
  return fx.mul(fx.fromInt(tz), TILE) + HALF_TILE - _worldHalfZ;
}

/**
 * Bresenham tile walk - true if every tile on the line is passable.
 * @param {object} [opts]
 * @param {boolean} [opts.avoidSlow] - also reject slowMask tiles (Drayage string-pull).
 */
export function lineClear(field, x0, z0, x1, z1, opts = null) {
  const avoidSlow = !!opts?.avoidSlow;
  let tx0 = worldToTile(x0);
  let tz0 = worldToTileZ(z0);
  const tx1 = worldToTile(x1);
  const tz1 = worldToTileZ(z1);

  let dx = Math.abs(tx1 - tx0);
  let dz = Math.abs(tz1 - tz0);
  const sx = tx0 < tx1 ? 1 : -1;
  const sz = tz0 < tz1 ? 1 : -1;
  let err = dx - dz;
  const pass = field.pass;
  const mask = field.activeMask;
  const slow = field.slowMask;
  const bw = _mapW;
  const bh = _mapH;

  while (true) {
    if (tx0 < 0 || tz0 < 0 || tx0 >= bw || tz0 >= bh) return false;
    const key = tz0 * bw + tx0;
    if ((mask && mask[key] === 0) || pass[key] === 0) return false;
    if (avoidSlow && (!slow || slow[key] !== 0)) return false;
    if (tx0 === tx1 && tz0 === tz1) return true;
    const e2 = err << 1;
    if (e2 > -dz) {
      err -= dz;
      tx0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      tz0 += sz;
    }
  }
}

/**
 * A* on the tile grid. Returns waypoint count and fills wx/wy (fixed world coords).
 * wx/wy must have room for at least maxWp entries.
 * Returns 0 if no path.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.slowAware] - charge extra to enter slowMask tiles (rally / Drayage / monk).
 * @param {boolean} [opts.treeSeek] - charge extra to enter non-tree tiles (myco wander).
 */
// Reused A* scratch. Starts at the stress board and grows when a larger map is activated.
const ASTAR_STRESS_CELLS = STRESS_MAP_W * STRESS_MAP_H;
/** Search budget on stress-sized boards. A larger board may scan every tile. */
const ASTAR_STRESS_EXPANSIONS = 200000;
let _astarCells = ASTAR_STRESS_CELLS;
let _gScore = new Int32Array(_astarCells);
let _cameFrom = new Int32Array(_astarCells);
let _closed = new Uint8Array(_astarCells);
let _visitGen = new Uint32Array(_astarCells);
let _tilePath = new Int32Array(_astarCells);
let _tileScratch = new Int32Array(_astarCells);
let _astarGen = 1;

function ensureAstarCapacity(cells) {
  const n = Math.max(1, cells | 0);
  if (n <= _astarCells) return;
  _astarCells = n;
  _gScore = new Int32Array(n);
  _cameFrom = new Int32Array(n);
  _closed = new Uint8Array(n);
  _visitGen = new Uint32Array(n);
  _tilePath = new Int32Array(n);
  _tileScratch = new Int32Array(n);
  _astarGen = 1;
}

function beginAstar() {
  _astarGen++;
  if (_astarGen === 0) {
    _visitGen.fill(0);
    _astarGen = 1;
  }
}

function astarTouch(key) {
  if (_visitGen[key] !== _astarGen) {
    _visitGen[key] = _astarGen;
    _gScore[key] = -1;
    _cameFrom[key] = -1;
    _closed[key] = 0;
  }
}

export function findPath(field, sx, sy, ex, ey, wx, wy, maxWp = 32, opts = null) {
  const slowAware = !!opts?.slowAware;
  const treeSeek = !!opts?.treeSeek && !slowAware;
  let stx = worldToTile(sx);
  let stz = worldToTileZ(sy);
  let etx = worldToTile(ex);
  let etz = worldToTileZ(ey);

  if (!isPassable(field, stx, stz)) {
    const snapped = nearestPassable(field, stx, stz, 8);
    if (!snapped) return 0;
    stx = snapped.tx;
    stz = snapped.tz;
  }

  if (!isPassable(field, etx, etz)) {
    const snapped = nearestPassable(field, etx, etz, 8);
    if (!snapped) return 0;
    etx = snapped.tx;
    etz = snapped.tz;
    ex = tileCenterX(etx);
    ey = tileCenterY(etz);
  }

  const startX = tileCenterX(stx);
  const startY = tileCenterY(stz);
  if (worldToTile(ex) !== etx || worldToTileZ(ey) !== etz || !isPassable(field, etx, etz)) {
    ex = tileCenterX(etx);
    ey = tileCenterY(etz);
  }

  if (stx === etx && stz === etz) {
    wx[0] = ex;
    wy[0] = ey;
    return 1;
  }

  // Geometric LOS shortcut - skip when costing slow / preferring trees.
  if (!slowAware && !treeSeek && lineClear(field, startX, startY, ex, ey)) {
    wx[0] = ex;
    wy[0] = ey;
    return 1;
  }

  const W = field.width;
  const boardCells = W * (field.height | 0);
  ensureAstarCapacity(boardCells);
  const toKey = (x, z) => z * W + x;
  const startKey = toKey(stx, stz);
  const endKey = toKey(etx, etz);
  const startH = octileH(stx, stz, etx, etz);

  beginAstar();
  _astarOpen.clear();
  const open = _astarOpen;
  astarTouch(startKey);
  _gScore[startKey] = 0;
  _cameFrom[startKey] = -1;
  open.push(startKey, startH);

  let expansions = 0;
  const maxExpansions = boardCells > ASTAR_STRESS_CELLS ? boardCells : ASTAR_STRESS_EXPANSIONS;
  let bestKey = startKey;
  let bestH = startH;
  let reachedGoal = false;

  while (open.size > 0) {
    const currentKey = open.pop();
    astarTouch(currentKey);
    if (_closed[currentKey]) continue;
    _closed[currentKey] = 1;
    expansions++;
    if (expansions > maxExpansions) break;

    if (currentKey === endKey) {
      reachedGoal = true;
      bestKey = currentKey;
      break;
    }

    const cx = currentKey % W;
    const cz = (currentKey / W) | 0;
    const h = octileH(cx, cz, etx, etz);
    if (h < bestH) {
      bestH = h;
      bestKey = currentKey;
    }

    const gHere = _gScore[currentKey];
    const pass = field.pass;
    const mask = field.activeMask;
    const bw = _mapW;
    const bh = _mapH;
    for (let n = 0; n < ASTAR_NEIGHBORS.length; n++) {
      const ox = ASTAR_NEIGHBORS[n][0];
      const oz = ASTAR_NEIGHBORS[n][1];
      const nx = cx + ox;
      const nz = cz + oz;
      if (nx < 0 || nz < 0 || nx >= bw || nz >= bh) continue;
      const pKey = nz * bw + nx;
      if ((mask && mask[pKey] === 0) || pass[pKey] === 0) continue;
      if (ox !== 0 && oz !== 0) {
        const xKey = cz * bw + nx;
        if ((mask && mask[xKey] === 0) || pass[xKey] === 0) continue;
        const zKey = nz * bw + cx;
        if ((mask && mask[zKey] === 0) || pass[zKey] === 0) continue;
      }

      const nKey = nz * W + nx;
      astarTouch(nKey);
      if (_closed[nKey]) continue;

      let step = ASTAR_NEIGHBORS[n][2];
      if (slowAware && isSlowTile(field, nx, nz)) {
        step = fx.mul(step, SLOW_PATH_COST_MUL);
      } else if (treeSeek && !isTreeTile(field, nx, nz)) {
        step = fx.mul(step, TREE_SEEK_OPEN_MUL);
      }
      const tentative = (gHere + step) | 0;
      if (_gScore[nKey] !== -1 && tentative >= _gScore[nKey]) continue;

      _cameFrom[nKey] = currentKey;
      _gScore[nKey] = tentative;
      open.push(nKey, tentative + octileH(nx, nz, etx, etz));
    }
  }

  if (!reachedGoal) {
    // Do NOT return shore-hugging partials (best H is often "into the lake").
    // Only accept a partial if we're already within ~4 tiles of the goal.
    if (bestH > CARD_COST * 4) return 0;
    if (bestKey === startKey) return 0;
    const bx = bestKey % W;
    const bz = (bestKey / W) | 0;
    ex = tileCenterX(bx);
    ey = tileCenterY(bz);
  }

  return buildWaypoints(
    _cameFrom,
    bestKey,
    startX,
    startY,
    ex,
    ey,
    wx,
    wy,
    maxWp,
    reachedGoal,
    field,
    opts,
  );
}

function octileH(x, z, etx, etz) {
  const dx = x - etx;
  const dz = z - etz;
  const adx = dx < 0 ? -dx : dx;
  const adz = dz < 0 ? -dz : dz;
  const mn = adx < adz ? adx : adz;
  const mx = adx > adz ? adx : adz;
  return CARD_COST * (mx - mn) + DIAG_COST * mn;
}

/**
 * Full tile path → string-pulled waypoints.
 * Pull against the COMPLETE route so long detours around lakes collapse
 * to a handful of LOS corners (fits in MAX_WAYPOINTS).
 */
function buildWaypoints(
  cameFrom,
  endKey,
  startX,
  startY,
  ex,
  ey,
  wx,
  wy,
  maxWp,
  reachedGoal,
  field,
  pathOpts = null,
) {
  const W = field.width;
  const slowAware = !!pathOpts?.slowAware;
  const treeSeek = !!pathOpts?.treeSeek && !slowAware;
  const pullOpts = slowAware ? { avoidSlow: true } : null;
  // Collect end→start keys.
  let raw = 0;
  let k = endKey;
  while (k !== -1) {
    _tileScratch[raw++] = k;
    k = cameFrom[k];
    if (raw >= _tileScratch.length) break;
  }
  // Reverse into _tilePath as start→end, dropping the start cell.
  let nPts = 0;
  for (let i = raw - 2; i >= 0; i--) {
    _tilePath[nPts++] = _tileScratch[i];
  }
  if (nPts === 0) {
    if (!reachedGoal) return 0;
    wx[0] = ex;
    wy[0] = ey;
    return 1;
  }

  const ptX = (idx) => {
    if (reachedGoal && idx === nPts - 1) return ex;
    const key = _tilePath[idx];
    return tileCenterX(key % W);
  };
  const ptY = (idx) => {
    if (reachedGoal && idx === nPts - 1) return ey;
    const key = _tilePath[idx];
    return tileCenterY((key / W) | 0);
  };

  const treesOnPath = (from, to) => {
    let n = 0;
    for (let k = from; k <= to; k++) {
      const key = _tilePath[k];
      if (isTreeTile(field, key % W, (key / W) | 0)) n++;
    }
    return n;
  };

  let out = 0;
  let ax = startX;
  let ay = startY;
  let i = 0;
  while (i < nPts && out < maxWp) {
    let best = i;
    for (let j = nPts - 1; j > i; j--) {
      if (!lineClear(field, ax, ay, ptX(j), ptY(j), pullOpts)) continue;
      if (treeSeek && countTreesAlongLine(field, ax, ay, ptX(j), ptY(j)) < treesOnPath(i, j)) {
        continue;
      }
      best = j;
      break;
    }
    wx[out] = ptX(best);
    wy[out] = ptY(best);
    ax = wx[out];
    ay = wy[out];
    out++;
    i = best + 1;
  }
  const lastX = ptX(nPts - 1);
  const lastY = ptY(nPts - 1);
  if (out > 0 && (wx[out - 1] !== lastX || wy[out - 1] !== lastY)) {
    if (out < maxWp) {
      wx[out] = lastX;
      wy[out] = lastY;
      out++;
    } else {
      wx[maxWp - 1] = lastX;
      wy[maxWp - 1] = lastY;
    }
  }
  return out;
}

/** Snap a world point onto the nearest passable tile center (or null). */
export function snapToPassable(field, x, y, radius = 8) {
  const tx = worldToTile(x);
  const tz = worldToTileZ(y);
  if (isPassable(field, tx, tz)) return { x, y };
  const snapped = nearestPassable(field, tx, tz, radius);
  if (!snapped) return null;
  return { x: tileCenterX(snapped.tx), y: tileCenterY(snapped.tz) };
}

// --- generation -----------------------------------------------------------

function u32Hash(n) {
  n = Math.imul(n ^ (n >>> 16), 2246822519);
  n = Math.imul(n ^ (n >>> 13), 3266489917);
  return (n ^ (n >>> 16)) >>> 0;
}

function fade01(t) {
  return t * t * (3 - 2 * t);
}

/** Discrete terrace for one table chunk. Rim chunks stay off the basin floor. */
function chunkReliefValue(cx, cz, seed, chunksX, chunksZ) {
  const h = u32Hash(((cx + 17) * 73856093) ^ ((cz + 31) * 19349663) ^ ((seed + 1) * 83492791));
  const t = h / 4294967296;
  let v;
  if (t < 0.16) v = -1;
  else if (t < 0.38) v = -0.35;
  else if (t < 0.62) v = 0.1;
  else if (t < 0.82) v = 0.5;
  else v = 1;
  const rim = cx <= 0 || cz <= 0 || cx >= chunksX - 1 || cz >= chunksZ - 1;
  if (rim) v = Math.max(v, 0.1);
  return v;
}

function sampleChunkRelief(x, z, seed, width, height, cellSize) {
  const chunksX = Math.max(1, Math.ceil(width / cellSize));
  const chunksZ = Math.max(1, Math.ceil(height / cellSize));
  const px = (x + 0.5) / cellSize - 0.5;
  const pz = (z + 0.5) / cellSize - 0.5;
  const cx0 = Math.floor(px);
  const cz0 = Math.floor(pz);
  const tx = fade01(px - cx0);
  const tz = fade01(pz - cz0);
  const clampC = (c, max) => (c < 0 ? 0 : c >= max ? max - 1 : c);
  const v00 = chunkReliefValue(clampC(cx0, chunksX), clampC(cz0, chunksZ), seed, chunksX, chunksZ);
  const v10 = chunkReliefValue(clampC(cx0 + 1, chunksX), clampC(cz0, chunksZ), seed, chunksX, chunksZ);
  const v01 = chunkReliefValue(clampC(cx0, chunksX), clampC(cz0 + 1, chunksZ), seed, chunksX, chunksZ);
  const v11 = chunkReliefValue(clampC(cx0 + 1, chunksX), clampC(cz0 + 1, chunksZ), seed, chunksX, chunksZ);
  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * tz;
}

function ensureHeightLayers(field) {
  const n = field.width * field.height;
  if (!field.detailHeight || field.detailHeight.length !== n) field.detailHeight = new Float32Array(n);
  if (!field.regionLift || field.regionLift.length !== n) field.regionLift = new Float32Array(n);
  if (!field.paintedLift || field.paintedLift.length !== n) field.paintedLift = new Float32Array(n);
}

function roll01(seed, salt) {
  return u32Hash((seed ^ salt) >>> 0) / 4294967296;
}

function noise01(ix, iz, seed) {
  return u32Hash(Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ seed) / 4294967296;
}

/** Smooth value noise. Lattice coords may be negative after a rotation or warp. */
function valueNoise01(x, z, seed) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = fade01(x - x0);
  const tz = fade01(z - z0);
  const v00 = noise01(x0, z0, seed);
  const v10 = noise01(x0 + 1, z0, seed);
  const v01 = noise01(x0, z0 + 1, seed);
  const v11 = noise01(x0 + 1, z0 + 1, seed);
  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * tz;
}

function rotatedNoise(x, z, seed, scale, c, s) {
  const inv = 1 / scale;
  return valueNoise01((x * c - z * s) * inv, (x * s + z * c) * inv, seed);
}

function angleCS(seed, salt) {
  const t = roll01(seed, salt) * Math.PI * 2;
  return { c: Math.cos(t), s: Math.sin(t) };
}

/**
 * Per-seed landform, with the old sin(x)·cos(z) weave laid through the grass.
 * The landform is the coast, lake, or highland. `latticeMix` is how much of
 * the felt height follows the weave.
 */
function mapLayout(seed, width, height) {
  const s = seed >>> 0;
  const span = Math.max(width, height);
  const r = (salt) => roll01(s, salt);
  const warp = angleCS(s, 0x11);
  const hill = angleCS(s, 0x21);
  const hill2 = angleCS(s, 0x22);
  const coast = angleCS(s, 0x31);
  const dirtAng = angleCS(s, 0x41);
  const styleA = u32Hash(s ^ 0x51) % 5;
  let styleB = u32Hash(s ^ 0x52) % 5;
  if (styleB === styleA) styleB = (styleA + 1 + (u32Hash(s ^ 0x53) % 4)) % 5;
  return {
    seed: s,
    width,
    height,
    span,
    styleA,
    styleB,
    // Secondary shape only roughens the primary one.
    mix: 0.08 + r(0x54) * 0.14,
    // How much of the felt height is the old weave. Terrain bands are separate.
    latticeMix: 0.34 + r(0x94) * 0.14,
    waterFrac: 0.05 + r(0x61) * 0.13,
    dirtFrac: 0.12 + r(0x62) * 0.26,
    dirtStyle: u32Hash(s ^ 0x63) % 4,
    warpC: warp.c,
    warpS: warp.s,
    warpScale: Math.max(24, span * (0.28 + r(0x12) * 0.22)),
    warpAmp: Math.max(5, span * (0.035 + r(0x13) * 0.05)),
    hillC: hill.c,
    hillS: hill.s,
    hill2C: hill2.c,
    hill2S: hill2.s,
    hillScale: Math.max(36, span * (0.34 + r(0x23) * 0.24)),
    coastC: coast.c,
    coastS: coast.s,
    shelfCx: width * (0.3 + r(0x33) * 0.4),
    shelfCz: height * (0.3 + r(0x34) * 0.4),
    shelfRad: Math.max(28, span * (0.22 + r(0x35) * 0.24)),
    basin: r(0x36) < 0.55,
    dirtC: dirtAng.c,
    dirtS: dirtAng.s,
    dirtScale: Math.max(20, span * (0.14 + r(0x42) * 0.3)),
    breakScale: Math.max(26, span * (0.18 + r(0x24) * 0.14)),
  };
}

function warpPos(p, x, z) {
  const wx = (rotatedNoise(x, z, p.seed ^ 0x101, p.warpScale, p.warpC, p.warpS) - 0.5) * 2 * p.warpAmp;
  const wz = (rotatedNoise(z, x, p.seed ^ 0x102, p.warpScale, p.warpS, p.warpC) - 0.5) * 2 * p.warpAmp;
  return [x + wx, z + wz];
}

/** One landform in warped tile space. 0 hills, 1 patchwork, 2 valley, 3 shelf, 4 coast. */
function styleHeight(p, id, x, z) {
  const s = p.seed;
  if (id === 0) {
    const a = rotatedNoise(x, z, s ^ 0x201, p.hillScale, p.hillC, p.hillS);
    const b = rotatedNoise(x, z, s ^ 0x202, p.hillScale * 0.62, p.hill2C, p.hill2S);
    return a * 0.74 + b * 0.26;
  }
  if (id === 1) {
    const a = rotatedNoise(x, z, s ^ 0x301, p.breakScale, p.hillC, p.hillS);
    const b = rotatedNoise(x, z, s ^ 0x302, p.breakScale * 1.85, p.hill2C, p.hill2S);
    return a * 0.56 + b * 0.44;
  }
  if (id === 2) {
    const base = rotatedNoise(x, z, s ^ 0x401, p.hillScale, p.hillC, p.hillS);
    const n = rotatedNoise(x, z, s ^ 0x402, p.hillScale * 0.8, p.hill2C, p.hill2S);
    const channel = 1 - Math.abs(n * 2 - 1);
    // Beads along the channel so the lowland is a chain of lakes, not a moat.
    const bead = rotatedNoise(x, z, s ^ 0x403, p.hillScale * 0.48, p.hillC, p.hillS);
    const cut = channel * channel * (0.22 + 0.78 * bead);
    return base * 0.55 + (1 - cut) * 0.45;
  }
  if (id === 3) {
    const dx = (x - p.shelfCx) / p.shelfRad;
    const dz = (z - p.shelfCz) / p.shelfRad;
    const t = Math.min(1, Math.hypot(dx, dz) / 1.35);
    const e = t * t * (3 - 2 * t);
    const oval = p.basin ? e : 1 - e;
    const n = rotatedNoise(x, z, s ^ 0x501, p.hillScale * 0.72, p.hillC, p.hillS);
    return oval * 0.8 + n * 0.2;
  }
  const along = (x * p.coastC + z * p.coastS) / p.span;
  const n = rotatedNoise(x, z, s ^ 0x601, p.hillScale * 0.7, p.hill2C, p.hill2S);
  return 0.5 + along * 0.9 + (n - 0.5) * 0.34;
}

function macroHeight(p, x, z) {
  const [px, pz] = warpPos(p, x, z);
  const a = styleHeight(p, p.styleA, px, pz);
  const b = styleHeight(p, p.styleB, px, pz);
  return a * (1 - p.mix) + b * p.mix;
}

/**
 * Previous height field. Same frequencies and weights as the old generator.
 * The phase comes from the seed, so the crossings are not glued to the origin.
 */
function latticeHeight(x, z, seed) {
  const p1 = roll01(seed, 0x91) * Math.PI * 2;
  const p2 = roll01(seed, 0x92) * Math.PI * 2;
  const p3 = roll01(seed, 0x93) * Math.PI * 2;
  const wave1 = Math.sin(x * 0.1 + p1) * Math.cos(z * 0.1 + p1);
  const wave2 = Math.sin(x * 0.25 + p2) * Math.cos(z * 0.25 + p2);
  const wave3 = Math.sin(x * 0.5 + p3) * Math.cos(z * 0.5 + p3);
  const wave4 = Math.sin((x + z) * 0.3 + p1) * 0.5;
  return (wave1 * 0.35 + wave2 * 0.3 + wave3 * 0.25 + wave4 * 0.1 + 1) * 0.5;
}

function mixedHeight(p, x, z) {
  return macroHeight(p, x, z) * (1 - p.latticeMix) + latticeHeight(x, z, p.seed) * p.latticeMix;
}

/**
 * Landform dirt, separate from the weave. The weave's own high band is
 * painted on later so the two patterns do not erase each other.
 * 0 ragged highlands, 1 clearings, 2 smaller scars, 3 broken tracks.
 */
function dirtScoreAt(p, x, z, h) {
  const s = p.seed;
  const n = rotatedNoise(x, z, s ^ 0x701, p.dirtScale, p.dirtC, p.dirtS);
  if (p.dirtStyle === 0) return h * 0.62 + n * 0.38;
  if (p.dirtStyle === 1) return n;
  if (p.dirtStyle === 2) {
    const m = rotatedNoise(x, z, s ^ 0x702, Math.max(16, p.dirtScale * 0.55), p.hillC, p.hillS);
    return n * 0.4 + m * 0.6;
  }
  const band = 1 - Math.abs(n * 2 - 1);
  const brk = rotatedNoise(x, z, s ^ 0x703, Math.max(16, p.dirtScale * 0.65), p.hill2C, p.hill2S);
  return band * (0.3 + 0.7 * brk);
}

function percentileThreshold(values, frac) {
  const buckets = 1024;
  const counts = new Uint32Array(buckets);
  const n = values.length;
  for (let i = 0; i < n; i++) {
    const h = values[i];
    const b = h <= 0 ? 0 : h >= 1 ? buckets - 1 : (h * buckets) | 0;
    counts[b]++;
  }
  let target = Math.round(frac * n);
  if (target < 1) target = 1;
  else if (target > n - 1) target = n - 1;
  let acc = 0;
  for (let b = 0; b < buckets; b++) {
    acc += counts[b];
    if (acc >= target) return (b + 0.5) / buckets;
  }
  return 1;
}

/** Cut above which about `frac` of all tiles (the highest land scores) qualify. */
function topFractionCut(values, land, frac) {
  const buckets = 1024;
  const counts = new Uint32Array(buckets);
  const n = values.length;
  let landCount = 0;
  for (let i = 0; i < n; i++) {
    if (!land[i]) continue;
    landCount++;
    const h = values[i];
    const b = h <= 0 ? 0 : h >= 1 ? buckets - 1 : (h * buckets) | 0;
    counts[b]++;
  }
  let want = Math.round(frac * n);
  if (want < 1) want = 1;
  if (want > landCount) want = landCount;
  let left = want;
  for (let b = buckets - 1; b >= 0; b--) {
    left -= counts[b];
    if (left <= 0) return b / buckets;
  }
  return 0;
}

/** Tile height (0–1). Lakes sit in the lows. Region lift is composed after. */
export function generateHeightMap(field) {
  ensureHeightLayers(field);
  const { width, height, heightMap, detailHeight, seed } = field;
  const layout = mapLayout(seed, width, height);
  const rippleAng = angleCS(layout.seed, 0x7e0);
  const rippleScale = 8 + roll01(layout.seed, 0x7e1) * 5;
  let minH = Infinity;
  let maxH = -Infinity;

  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const h = mixedHeight(layout, x, z);
      heightMap[z * width + x] = h;
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }

  const range = maxH - minH || 1;
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      let h = (heightMap[i] - minH) / range;
      const ripple = (rotatedNoise(x, z, layout.seed ^ 0x7e2, rippleScale, rippleAng.c, rippleAng.s) - 0.5) * 0.04;
      h += ripple;
      if (h < 0) h = 0;
      else if (h > 1) h = 1;
      heightMap[i] = h;
      detailHeight[i] = h;
    }
  }
}

/** Seeded chunk lift (0–1) as a standalone array - pure in (seed, width, height). */
export function computeSeedRegionLift(seed, width, height) {
  const out = new Float32Array(width * height);
  const cellSize = TABLE_CHUNK_TILES;
  const s = seed >>> 0;
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const relief = sampleChunkRelief(x, z, s, width, height, cellSize);
      out[z * width + x] = relief * 0.5 + 0.5;
    }
  }
  return out;
}

function seedRegionLift(field) {
  ensureHeightLayers(field);
  field.regionLift.set(computeSeedRegionLift(field.seed, field.width, field.height));
}

export function isTableEdgeLockedTile(field, tx, tz) {
  const { width, height, activeMask, tableEdge } = field;
  if (tx < 0 || tz < 0 || tx >= width || tz >= height) return true;
  const i = tz * width + tx;
  if (activeMask && activeMask[i] === 0) return true;
  if (tableEdge && tableEdge[i]) return true;
  if (!tableEdge && (tx === 0 || tz === 0 || tx === width - 1 || tz === height - 1)) return true;
  return false;
}

function isEdgeLockedTile(field, tx, tz) {
  return isTableEdgeLockedTile(field, tx, tz);
}

/**
 * True when (tx, tz) is at least `minTiles` Manhattan steps inland of the rim.
 * Half a chunk is EDGE_LOCK_TILES (8).
 */
export function tileInlandOfTableEdge(field, tx, tz, minTiles = EDGE_LOCK_TILES) {
  if (!field) return false;
  const span = Math.max(1, minTiles | 0);
  for (let dz = 1 - span; dz < span; dz++) {
    for (let dx = 1 - span; dx < span; dx++) {
      if (Math.abs(dx) + Math.abs(dz) >= span) continue;
      if (isTableEdgeLockedTile(field, tx + dx, tz + dz)) return false;
    }
  }
  return true;
}

/** 0 on the table rim, 1 inward - keeps extra lift from spilling off the rails. */
export function computeEdgeLock(field) {
  const { width, height } = field;
  const n = width * height;
  const dist = new Float32Array(n);
  const q = new Int32Array(n);
  let qh = 0;
  let qt = 0;
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      if (isEdgeLockedTile(field, x, z)) {
        dist[i] = 0;
        q[qt++] = i;
      } else {
        dist[i] = 1e9;
      }
    }
  }
  while (qh < qt) {
    const i = q[qh++];
    const x = i % width;
    const z = (i / width) | 0;
    const nd = dist[i] + 1;
    if (x > 0 && nd < dist[i - 1]) { dist[i - 1] = nd; q[qt++] = i - 1; }
    if (x + 1 < width && nd < dist[i + 1]) { dist[i + 1] = nd; q[qt++] = i + 1; }
    if (z > 0 && nd < dist[i - width]) { dist[i - width] = nd; q[qt++] = i - width; }
    if (z + 1 < height && nd < dist[i + width]) { dist[i + width] = nd; q[qt++] = i + width; }
  }
  const lock = new Float32Array(n);
  const span = Math.max(1, EDGE_LOCK_TILES);
  for (let i = 0; i < n; i++) {
    const t = dist[i] >= span ? 1 : dist[i] / span;
    lock[i] = t * t * (3 - 2 * t);
  }
  field.edgeLock = lock;
  return lock;
}

function isOffTableTile(field, tx, tz) {
  const { width, height, activeMask } = field;
  if (tx < 0 || tz < 0 || tx >= width || tz >= height) return true;
  return !!(activeMask && activeMask[tz * width + tx] === 0);
}

/** Silhouette outline - off-table + tiles that touch it. Ignores plinth stamps. */
function isTableRimTile(field, tx, tz) {
  if (isOffTableTile(field, tx, tz)) return true;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      if (isOffTableTile(field, tx + dx, tz + dz)) return true;
    }
  }
  return false;
}

/**
 * Integer tiles inward from the playable table outline (not center / rail plinths).
 * 0 on the rim; grows toward the interior.
 */
export function computeTableRimDist(field) {
  const { width, height } = field;
  const n = width * height;
  const dist = new Uint16Array(n);
  const q = new Int32Array(n);
  let qh = 0;
  let qt = 0;
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      if (isTableRimTile(field, x, z)) {
        dist[i] = 0;
        q[qt++] = i;
      } else {
        dist[i] = 0xffff;
      }
    }
  }
  while (qh < qt) {
    const i = q[qh++];
    const x = i % width;
    const z = (i / width) | 0;
    const nd = dist[i] + 1;
    if (x > 0 && nd < dist[i - 1]) { dist[i - 1] = nd; q[qt++] = i - 1; }
    if (x + 1 < width && nd < dist[i + 1]) { dist[i + 1] = nd; q[qt++] = i + 1; }
    if (z > 0 && nd < dist[i - width]) { dist[i - width] = nd; q[qt++] = i - width; }
    if (z + 1 < height && nd < dist[i + width]) { dist[i + width] = nd; q[qt++] = i + width; }
  }
  field.tableRimDist = dist;
  return dist;
}

/** Cached rim distance for a tile. Rebuilds after the silhouette changes. */
export function tableRimDistAt(field, tx, tz) {
  if (!field) return 0xffff;
  const { width, height } = field;
  if (tx < 0 || tz < 0 || tx >= width || tz >= height) return 0;
  let dist = field.tableRimDist;
  if (!dist || dist.length !== width * height) {
    dist = computeTableRimDist(field);
  }
  return dist[tz * width + tx];
}

/** How far each water tile sits from the felt. Lift adds this back so the dish travels with the ground. */
function waterDishOffsets(field) {
  ensureWaterSurface(field);
  const n = field.width * field.height;
  const offset = new Float32Array(n);
  const { terrainTypes, waterLevel, heightMap } = field;
  for (let i = 0; i < n; i++) {
    if (isLiquidTerrain(terrainTypes[i])) offset[i] = waterLevel[i] - heightMap[i];
  }
  return offset;
}

function applyWaterDish(field, offset) {
  const n = field.width * field.height;
  if (!field.waterLevel || field.waterLevel.length !== n) field.waterLevel = new Float32Array(n);
  const { terrainTypes, waterLevel, heightMap } = field;
  for (let i = 0; i < n; i++) {
    waterLevel[i] = isLiquidTerrain(terrainTypes[i]) ? heightMap[i] + offset[i] : heightMap[i];
  }
  field.waterSurfaceReady = true;
}

/**
 * Bake display height: tile ripples everywhere, seeded lift only away from the rails.
 * The raise/lower brush is added on top, including at the rim.
 * Does not re-normalize, so water/land keep their relative dish.
 * @param {{ preserveWaterDish?: boolean }} [opts] Keep the current water-to-felt offset (raise / lower).
 */
function unpaintedFelt(detail, region, edge) {
  return detail * DETAIL_WEIGHT
    + region * edge * LIFT_WEIGHT
    + detail * (1 - DETAIL_WEIGHT) * (1 - edge);
}

/** Height band for a tile. `edge` is 0 on the table rim and 1 inland. */
function sculptBand(edge) {
  const e = edge < 0 ? 0 : edge > 1 ? 1 : edge;
  return {
    hi: (SCULPT_HI_Y + (SCULPT_INNER_HI_Y - SCULPT_HI_Y) * e) / HEIGHT_AMPLITUDE,
    lo: (SCULPT_LO_Y + (SCULPT_INNER_LO_Y - SCULPT_LO_Y) * e) / HEIGHT_AMPLITUDE,
  };
}

export function composeHeightMap(field, opts = {}) {
  ensureHeightLayers(field);
  const dish = opts.preserveWaterDish ? waterDishOffsets(field) : null;
  const lock = computeEdgeLock(field);
  const { heightMap, detailHeight, regionLift, paintedLift } = field;
  for (let i = 0; i < heightMap.length; i++) {
    let h = unpaintedFelt(detailHeight[i], regionLift[i], lock[i])
      + paintedLift[i] * LIFT_WEIGHT;
    const band = sculptBand(lock[i]);
    if (h > band.hi) h = band.hi;
    else if (h < band.lo) h = band.lo;
    heightMap[i] = h;
  }
  if (dish) applyWaterDish(field, dish);
  else rebuildWaterSurface(field);
}

/**
 * Land painted over water or lava keeps the height you were looking at.
 * Open liquid is flattened up off the basin; without this, dirt falls back into that hole
 * and a raise/lower of the pool is lost.
 * `indices` must still have the pre-change water plane in `waterLevel`.
 * @param {number[]} indices
 */
export function adoptDisplayedWaterHeight(field, indices) {
  if (!indices?.length) return false;
  ensureHeightLayers(field);
  const n = field.width * field.height;
  if (!field.waterLevel || field.waterLevel.length !== n) return false;
  computeEdgeLock(field);
  const { paintedLift, detailHeight, regionLift, waterLevel, edgeLock } = field;
  for (let k = 0; k < indices.length; k++) {
    const i = indices[k];
    const e = edgeLock[i];
    const target = waterLevel[i] - (WATER_RECESS * e) / HEIGHT_AMPLITUDE;
    let next = (target - unpaintedFelt(detailHeight[i], regionLift[i], e)) / LIFT_WEIGHT;
    if (next < PAINTED_LIFT_MIN) next = PAINTED_LIFT_MIN;
    if (next > PAINTED_LIFT_MAX) next = PAINTED_LIFT_MAX;
    paintedLift[i] = next;
  }
  composeHeightMap(field);
  return true;
}

function visibleHeight01(field, i) {
  if (isLiquidTerrain(field.terrainTypes[i])) {
    return field.waterLevel[i] - (WATER_RECESS * edgeLockAt(field, i)) / HEIGHT_AMPLITUDE;
  }
  return field.heightMap[i];
}

/** 1 at the brush center, easing toward the rim so the bank is not a wall. */
function liftFalloff(dist, radius) {
  if (!(radius > 0)) return 1;
  const t = dist / radius;
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  const s = u * u * (3 - 2 * u);
  return 1 - s * 0.65;
}

/**
 * Raise / lower levels toward the high or low side of the brush.
 * The center arrives first; the rim eases in so the edge is a slope.
 */
export function paintRegionLift(field, tx, tz, delta, radius = 0) {
  ensureHeightLayers(field);
  ensureWaterSurface(field);
  computeEdgeLock(field);
  const r = Math.max(0, radius | 0);
  const dirty = [];
  const ids = [];
  const dist = [];
  const { width, height, paintedLift, activeMask } = field;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dz * dz;
      if (d2 > r * r) continue;
      const x = tx + dx;
      const z = tz + dz;
      if (x < 0 || z < 0 || x >= width || z >= height) continue;
      const i = z * width + x;
      if (activeMask && activeMask[i] === 0) continue;
      ids.push(i);
      dist.push(Math.sqrt(d2));
    }
  }
  if (!ids.length) return dirty;
  const inner = sculptBand(1);
  let extreme = delta >= 0 ? -Infinity : Infinity;
  const vis = new Float32Array(ids.length);
  const { detailHeight, regionLift, edgeLock, heightMap, waterLevel, terrainTypes } = field;
  for (let k = 0; k < ids.length; k++) {
    const h = visibleHeight01(field, ids[k]);
    vis[k] = h;
    if (delta >= 0) {
      if (h > extreme) extreme = h;
    } else if (h < extreme) extreme = h;
  }
  const desiredHold = new Float32Array(ids.length);
  let plane = extreme + delta * LIFT_WEIGHT;
  if (delta >= 0) {
    if (plane > inner.hi) plane = inner.hi;
  } else if (plane < inner.lo) plane = inner.lo;
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k];
    const e = edgeLock[i];
    const band = sculptBand(e);
    let desired = vis[k] + (plane - vis[k]) * liftFalloff(dist[k], r);
    if (desired > band.hi) desired = band.hi;
    else if (desired < band.lo) desired = band.lo;
    desiredHold[k] = desired;
  }
  const maxDh = MAX_SLOPE_Y / HEIGHT_AMPLITUDE;
  const ortho = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const slot = new Int32Array(width * height);
  slot.fill(-1);
  for (let k = 0; k < ids.length; k++) slot[ids[k]] = k;
  for (let iter = 0; iter < 8; iter++) {
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      const x = i % width;
      const z = (i / width) | 0;
      let lo = -Infinity;
      let hi = Infinity;
      for (let n = 0; n < 4; n++) {
        const nx = x + ortho[n][0];
        const nz = z + ortho[n][1];
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const j = nz * width + nx;
        const nk = slot[j];
        const nv = nk >= 0 ? desiredHold[nk] : visibleHeight01(field, j);
        if (nv - maxDh > lo) lo = nv - maxDh;
        if (nv + maxDh < hi) hi = nv + maxDh;
      }
      let d = desiredHold[k];
      const start = vis[k];
      if (lo > hi) d = (lo + hi) * 0.5;
      else if (delta >= 0) {
        const cap = Math.max(start, hi);
        if (d > cap) d = cap;
        if (d < start) d = start;
      } else {
        const floor = Math.min(start, lo);
        if (d < floor) d = floor;
        if (d > start) d = start;
      }
      const band = sculptBand(edgeLock[i]);
      if (d > band.hi) d = band.hi;
      else if (d < band.lo) d = band.lo;
      desiredHold[k] = d;
    }
  }
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k];
    const e = edgeLock[i];
    const desired = desiredHold[k];
    let targetH = desired;
    if (isLiquidTerrain(terrainTypes[i])) {
      const offset = waterLevel[i] - heightMap[i];
      targetH = desired - offset + (WATER_RECESS * e) / HEIGHT_AMPLITUDE;
    }
    let next = (targetH - unpaintedFelt(detailHeight[i], regionLift[i], e)) / LIFT_WEIGHT;
    if (next < PAINTED_LIFT_MIN) next = PAINTED_LIFT_MIN;
    if (next > PAINTED_LIFT_MAX) next = PAINTED_LIFT_MAX;
    if (next === paintedLift[i]) continue;
    paintedLift[i] = next;
    dirty.push({ x: i % width, z: (i / width) | 0 });
  }
  if (dirty.length) composeHeightMap(field, { preserveWaterDish: true });
  return dirty;
}

/**
 * Pull the brush toward a visible height (same units as heightMap).
 * `strength` is 0–1 of the remaining gap closed at the center this stamp.
 * The rim eases in. Tiles may rise or fall. Slope and sculpt bands still apply.
 */
export function paintRegionLevel(field, tx, tz, target, strength = 1, radius = 0) {
  if (!Number.isFinite(target)) return [];
  const pull = strength < 0 ? 0 : strength > 1 ? 1 : strength;
  if (!(pull > 0)) return [];
  ensureHeightLayers(field);
  ensureWaterSurface(field);
  computeEdgeLock(field);
  const r = Math.max(0, radius | 0);
  const dirty = [];
  const ids = [];
  const dist = [];
  const { width, height, paintedLift, activeMask } = field;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dz * dz;
      if (d2 > r * r) continue;
      const x = tx + dx;
      const z = tz + dz;
      if (x < 0 || z < 0 || x >= width || z >= height) continue;
      const i = z * width + x;
      if (activeMask && activeMask[i] === 0) continue;
      ids.push(i);
      dist.push(Math.sqrt(d2));
    }
  }
  if (!ids.length) return dirty;
  const vis = new Float32Array(ids.length);
  const desiredHold = new Float32Array(ids.length);
  const { detailHeight, regionLift, edgeLock, heightMap, waterLevel, terrainTypes } = field;
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k];
    const h = visibleHeight01(field, i);
    vis[k] = h;
    const band = sculptBand(edgeLock[i]);
    let plane = target;
    if (plane > band.hi) plane = band.hi;
    else if (plane < band.lo) plane = band.lo;
    let desired = h + (plane - h) * liftFalloff(dist[k], r) * pull;
    if (desired > band.hi) desired = band.hi;
    else if (desired < band.lo) desired = band.lo;
    desiredHold[k] = desired;
  }
  const maxDh = MAX_SLOPE_Y / HEIGHT_AMPLITUDE;
  const ortho = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const slot = new Int32Array(width * height);
  slot.fill(-1);
  for (let k = 0; k < ids.length; k++) slot[ids[k]] = k;
  for (let iter = 0; iter < 16; iter++) {
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      const x = i % width;
      const z = (i / width) | 0;
      let lo = -Infinity;
      let hi = Infinity;
      for (let n = 0; n < 4; n++) {
        const nx = x + ortho[n][0];
        const nz = z + ortho[n][1];
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const j = nz * width + nx;
        const nk = slot[j];
        const nv = nk >= 0 ? desiredHold[nk] : visibleHeight01(field, j);
        if (nv - maxDh > lo) lo = nv - maxDh;
        if (nv + maxDh < hi) hi = nv + maxDh;
      }
      let d = desiredHold[k];
      if (lo > hi) d = (lo + hi) * 0.5;
      else {
        if (d < lo) d = lo;
        if (d > hi) d = hi;
      }
      const band = sculptBand(edgeLock[i]);
      if (d > band.hi) d = band.hi;
      else if (d < band.lo) d = band.lo;
      desiredHold[k] = d;
    }
  }
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k];
    const e = edgeLock[i];
    const desired = desiredHold[k];
    let targetH = desired;
    if (isLiquidTerrain(terrainTypes[i])) {
      const offset = waterLevel[i] - heightMap[i];
      targetH = desired - offset + (WATER_RECESS * e) / HEIGHT_AMPLITUDE;
    }
    let next = (targetH - unpaintedFelt(detailHeight[i], regionLift[i], e)) / LIFT_WEIGHT;
    if (next < PAINTED_LIFT_MIN) next = PAINTED_LIFT_MIN;
    if (next > PAINTED_LIFT_MAX) next = PAINTED_LIFT_MAX;
    if (next === paintedLift[i]) continue;
    paintedLift[i] = next;
    dirty.push({ x: i % width, z: (i / width) | 0 });
  }
  if (dirty.length) composeHeightMap(field, { preserveWaterDish: true });
  return dirty;
}

/** Garden files omit baked height - rebuild ripples + seeded lift from the seed. */
export function applySeededHeight(field) {
  generateHeightMap(field);
  seedRegionLift(field);
  composeHeightMap(field);
}

/** Extra lake clearance for the stress pie ring (larger than 1v1 pads). */
export const STRESS_SPAWN_CLEAR_TILES = 8;

function assignTerrainByElevation(field, spawnPads, spawnPadClearTiles, biomeId) {
  const { cover, ground, liquid } = biomeById(biomeId);
  const { width, height, terrainTypes, seed } = field;
  const n = width * height;
  const layout = mapLayout(seed, width, height);
  const landScore = new Float32Array(n);
  const weaveScore = new Float32Array(n);
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      landScore[i] = macroHeight(layout, x, z);
      weaveScore[i] = latticeHeight(x, z, layout.seed);
    }
  }

  const landWaterCut = percentileThreshold(landScore, layout.waterFrac);
  const dirtScore = new Float32Array(n);
  const open = new Uint8Array(n);

  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      if (landScore[i] < landWaterCut) {
        terrainTypes[i] = liquid;
        continue;
      }
      open[i] = 1;
      dirtScore[i] = dirtScoreAt(layout, x, z, landScore[i]);
      terrainTypes[i] = cover;
    }
  }

  const landDirtCut = topFractionCut(dirtScore, open, layout.dirtFrac);
  for (let i = 0; i < n; i++) {
    if (open[i] && dirtScore[i] >= landDirtCut) {
      terrainTypes[i] = ground;
      open[i] = 0;
    }
  }

  // Old bands on the grass the landform left open. A lake or highland stays put;
  // the meadow gets the crossing dirt and water.
  let weaveMin = Infinity;
  let weaveMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const w = weaveScore[i];
    if (w < weaveMin) weaveMin = w;
    if (w > weaveMax) weaveMax = w;
  }
  const weaveRange = weaveMax - weaveMin || 1;
  for (let i = 0; i < n; i++) {
    if (!open[i]) continue;
    const w = (weaveScore[i] - weaveMin) / weaveRange;
    if (w < 0.32) terrainTypes[i] = liquid;
    else if (w > 0.62) terrainTypes[i] = ground;
  }

  // Steep height steps can skip the cover. Keep a generated bank so those
  // shores stay in the mid band. Painted liquid–ground is not rewritten.
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      if (terrainTypes[i] !== liquid) continue;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const nx = x + dx;
          const nz = z + dz;
          if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
          const ni = nz * width + nx;
          if (terrainTypes[ni] === ground) terrainTypes[ni] = cover;
        }
      }
    }
  }
  keepMatchSpawnsDry(field, spawnPads, spawnPadClearTiles, cover, liquid);
}

/**
 * Agora pads sit on this inset (worldSetup.SPAWN_BASE_INSET).
 * A generated lake used to cover them; the pad stays on the biome cover so a match can start.
 */
const MATCH_SPAWN_INSET = 0.6;
const MATCH_SPAWN_CLEAR_TILES = 5;

function legacyMatchSpawnSpots(halfX, halfZ) {
  const ix = MATCH_SPAWN_INSET * halfX;
  const iz = MATCH_SPAWN_INSET * halfZ;
  return [
    [-ix, 0], [ix, 0], [0, -iz], [0, iz],
    [-ix, -iz], [ix, iz], [-ix, iz], [ix, -iz],
  ];
}

/** Replace the liquid with the cover in a disc around each world-space pad. */
export function drySpawnPads(field, spots, radiusTiles = MATCH_SPAWN_CLEAR_TILES, land = TERRAIN.GRASS, liquid = TERRAIN.WATER) {
  if (!field || !spots?.length) return;
  const { width, height, terrainTypes } = field;
  const halfX = width * TILE_SIZE_F * 0.5;
  const halfZ = height * TILE_SIZE_F * 0.5;
  const r = radiusTiles | 0;
  const r2 = r * r;
  for (let s = 0; s < spots.length; s++) {
    const cx = Math.floor((spots[s][0] + halfX) / TILE_SIZE_F);
    const cz = Math.floor((spots[s][1] + halfZ) / TILE_SIZE_F);
    for (let dz = -r; dz <= r; dz++) {
      const z = cz + dz;
      if (z < 0 || z >= height) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r2) continue;
        const x = cx + dx;
        if (x < 0 || x >= width) continue;
        const i = z * width + x;
        if (terrainTypes[i] === liquid) terrainTypes[i] = land;
      }
    }
  }
}

function keepMatchSpawnsDry(field, spawnPads, clearTiles, land, liquid) {
  const halfX = field.width * TILE_SIZE_F * 0.5;
  const halfZ = field.height * TILE_SIZE_F * 0.5;
  const spots = spawnPads === undefined ? legacyMatchSpawnSpots(halfX, halfZ) : spawnPads;
  drySpawnPads(field, spots, clearTiles ?? MATCH_SPAWN_CLEAR_TILES, land, liquid);
}

/**
 * Layering is grass over dirt over water: each tile shows the blobs of
 * higher terrain touching its corners. Water stores the land case so deep
 * water (12) is exactly where no land touches a corner.
 */
function applyTerrainTransitions(field) {
  const { width, height, terrainTypes, tileType, atlasId } = field;
  const n = width * height;
  const grass = new Uint8Array(n);
  const land = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const t = terrainTypes[i];
    grass[i] = t === TERRAIN.GRASS ? 1 : 0;
    // Every ground opens a walkable water shore, including the covers that
    // borrow a shore sheet (frozen as snow, lava as scorched, tile as gravel).
    land[i] = t !== TERRAIN.WATER ? 1 : 0;
  }

  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      const side = blendSetLayer(terrainTypes, width, height, x, z);
      if (side != null) {
        atlasId[i] = layerSheet(side);
        tileType[i] = layerCell(side);
        continue;
      }
      const terrain = terrainTypes[i];
      if (terrain === TERRAIN.WATER) {
        tileType[i] = marchingCase(x, z, land, width, height);
        atlasId[i] = waterAtlasId(terrainTypes, width, height, x, z);
      } else if (terrain === TERRAIN.DIRT) {
        atlasId[i] = ATLAS.GRASS_DIRT;
        tileType[i] = marchingCase(x, z, grass, width, height);
      } else if (terrain === TERRAIN.SNOWGRASS) {
        atlasId[i] = ATLAS.SNOW_SNOWGRASS;
        tileType[i] = blendCoverCornerCell(terrainTypes, width, height, x, z, TERRAIN.SNOW);
      } else {
        atlasId[i] = ATLAS.GRASS_DIRT;
        tileType[i] = 6;
      }
    }
  }
}

/** Stored sheet for a water tile. Composites still render through `tileLayer`. */
function waterAtlasId(types, width, height, x, z) {
  if (terrainCornerCell(types, width, height, x, z, TERRAIN.GRASS) !== ATLAS_CELL_EMPTY) return ATLAS.GRASS_WATER;
  if (blendCoverCornerCell(types, width, height, x, z, TERRAIN.SNOW) !== ATLAS_CELL_EMPTY) return ATLAS.SNOW_WATER;
  if (terrainCornerCell(types, width, height, x, z, TERRAIN.CHARRED) !== ATLAS_CELL_EMPTY
    && terrainCornerCell(types, width, height, x, z, TERRAIN.LAVA) === ATLAS_CELL_EMPTY
    && terrainCornerCell(types, width, height, x, z, TERRAIN.SCORCHED) === ATLAS_CELL_EMPTY) {
    return ATLAS.CHARRED_WATER;
  }
  if (blendCoverCornerCell(types, width, height, x, z, TERRAIN.SCORCHED) !== ATLAS_CELL_EMPTY) return ATLAS.SCORCHED_WATER;
  if (blendCoverCornerCell(types, width, height, x, z, TERRAIN.GRAVEL) !== ATLAS_CELL_EMPTY) return ATLAS.GRAVEL_WATER;
  if (terrainCornerCell(types, width, height, x, z, TERRAIN.SNOWGRASS) !== ATLAS_CELL_EMPTY) return ATLAS.SNOWGRASS_WATER;
  if (terrainCornerCell(types, width, height, x, z, TERRAIN.DIRT) !== ATLAS_CELL_EMPTY) return ATLAS.DIRT_WATER;
  return ATLAS.GRASS_WATER;
}

/**
 * Atlas cell covering every corner of tile (x, z) that `terrain` touches. 12 = none.
 * Extra ids count as the same blob.
 */
export function terrainCornerCell(types, width, height, x, z, terrain, ...also) {
  let caseNum = 0;
  if (cornerTouches(types, width, height, x, z, terrain, also)) caseNum += 1;
  if (cornerTouches(types, width, height, x, z + 1, terrain, also)) caseNum += 2;
  if (cornerTouches(types, width, height, x + 1, z, terrain, also)) caseNum += 4;
  if (cornerTouches(types, width, height, x + 1, z + 1, terrain, also)) caseNum += 8;
  return CASE_TO_ATLAS[caseNum];
}

/** Corners of `terrain` plus every higher member of its blend set. */
export function blendCoverCornerCell(types, width, height, x, z, terrain) {
  const member = blendMembership.get(terrain);
  if (!member) return terrainCornerCell(types, width, height, x, z, terrain);
  const { set, rank } = member;
  const also = [];
  for (let i = rank + 1; i < set.order.length; i++) also.push(set.order[i]);
  return terrainCornerCell(types, width, height, x, z, terrain, ...also);
}

function cornerTouches(types, width, height, cx, cz, terrain, also) {
  for (let dz = -1; dz <= 0; dz++) {
    const tz = cz + dz;
    if (tz < 0 || tz >= height) continue;
    for (let dx = -1; dx <= 0; dx++) {
      const tx = cx + dx;
      if (tx < 0 || tx >= width) continue;
      const t = types[tz * width + tx];
      if (t === terrain) return true;
      for (let i = 0; i < also.length; i++) if (t === also[i]) return true;
    }
  }
  return false;
}

function marchingCase(x, z, density, width, height) {
  let caseNum = 0;
  if (cornerFilled(x, z, density, width, height) > 0) caseNum += 1;
  if (cornerFilled(x, z + 1, density, width, height) > 0) caseNum += 2;
  if (cornerFilled(x + 1, z, density, width, height) > 0) caseNum += 4;
  if (cornerFilled(x + 1, z + 1, density, width, height) > 0) caseNum += 8;
  return CASE_TO_ATLAS[caseNum];
}

function cornerFilled(cx, cz, density, width, height) {
  // Corner shared by up to 4 tiles - filled if any neighbor is filled.
  let max = 0;
  const samples = [
    [cx, cz],
    [cx - 1, cz],
    [cx, cz - 1],
    [cx - 1, cz - 1],
  ];
  for (let s = 0; s < 4; s++) {
    const tx = samples[s][0];
    const tz = samples[s][1];
    if (tx < 0 || tz < 0 || tx >= width || tz >= height) continue;
    const v = density[tz * width + tx];
    if (v > max) max = v;
  }
  return max;
}

/** Marching-squares atlas + water pass + water slow. Does not clear tree slow. */
export function refreshTerrainDerived(field) {
  applyTerrainTransitions(field);
  updatePassFromWater(field);
  applyTerrainSlow(field);
  rebuildWaterSurface(field);
  return field;
}

function updatePassFromWater(field) {
  const { width, height, activeMask, pass } = field;
  const n = width * height;
  pass.fill(1);
  for (let i = 0; i < n; i++) {
    if (activeMask && activeMask[i] === 0) {
      pass[i] = 0;
      continue;
    }
    // Open water and every lava tile are impassable. A water shore stays walkable.
    if (isBlockedLiquid(field, i)) pass[i] = 0;
  }
}

/**
 * Walkable partial-water cells only (water terrain, not solid tileType 12).
 * Does not mark grass–water atlas grass - those are dry shore.
 */
export function isTerrainSlowTile(field, tileIndex) {
  if (!field?.pass || field.pass[tileIndex] === 0) return false;
  return (
    field.terrainTypes[tileIndex] === TERRAIN.WATER &&
    field.tileType[tileIndex] !== 12
  );
}

/** OR partial-water slow into slowMask (does not clear trees). */
export function applyTerrainSlow(field) {
  const n = field.width * field.height;
  if (!field.slowMask || field.slowMask.length !== n) {
    field.slowMask = new Uint8Array(n);
  }
  for (let i = 0; i < n; i++) {
    if (isTerrainSlowTile(field, i)) field.slowMask[i] = 1;
  }
  return field;
}

function nearestPassable(field, tx, tz, radius) {
  // First Chebyshev ring with a free tile, then the Euclidean-nearest on that
  // ring. Corners of a ring are ~√2 farther than cardinals - old first-hit
  // order parked miners on a diagonal outside harvest reach of moss/snow rocks.
  for (let r = 1; r <= radius; r++) {
    let best = null;
    let bestD = Infinity;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const nx = tx + dx;
        const nz = tz + dz;
        if (!isPassable(field, nx, nz)) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = { tx: nx, tz: nz };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

const ASTAR_NEIGHBORS = [
  [0, -1, CARD_COST],
  [1, 0, CARD_COST],
  [0, 1, CARD_COST],
  [-1, 0, CARD_COST],
  [1, -1, DIAG_COST],
  [1, 1, DIAG_COST],
  [-1, 1, DIAG_COST],
  [-1, -1, DIAG_COST],
];

/** Deterministic binary min-heap on [key, fScore]. Tie-break: lower key. */
class MinHeap {
  constructor() {
    this.keys = [];
    this.fs = [];
  }

  clear() {
    this.keys.length = 0;
    this.fs.length = 0;
  }

  get size() {
    return this.keys.length;
  }

  push(key, f) {
    const keys = this.keys;
    const fs = this.fs;
    let i = keys.length;
    keys.push(key);
    fs.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (f > fs[p] || (f === fs[p] && key >= keys[p])) break;
      keys[i] = keys[p];
      fs[i] = fs[p];
      i = p;
    }
    keys[i] = key;
    fs[i] = f;
  }

  pop() {
    const keys = this.keys;
    const fs = this.fs;
    const top = keys[0];
    const lk = keys.pop();
    const lf = fs.pop();
    if (keys.length > 0) {
      keys[0] = lk;
      fs[0] = lf;
      let i = 0;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < keys.length && (fs[l] < fs[smallest] || (fs[l] === fs[smallest] && keys[l] < keys[smallest]))) {
          smallest = l;
        }
        if (r < keys.length && (fs[r] < fs[smallest] || (fs[r] === fs[smallest] && keys[r] < keys[smallest]))) {
          smallest = r;
        }
        if (smallest === i) break;
        const tk = keys[i];
        const tf = fs[i];
        keys[i] = keys[smallest];
        fs[i] = fs[smallest];
        keys[smallest] = tk;
        fs[smallest] = tf;
        i = smallest;
      }
    }
    return top;
  }
}

const _astarOpen = new MinHeap();
