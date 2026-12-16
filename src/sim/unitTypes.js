// Unit type definitions - single source of truth for sim stats.
// Render reads size + color from here; gameplay systems read hp/speed/combat.

import * as fx from './fixed.js';
import { PROJECTILE } from './projectileTypes.js';

export const UNIT = {
  VILLAGER: 0,
  WARRIOR: 1,
  ARCHER: 2,
  WARLOCK: 3,
  PRIEST: 4,
  MYCO: 5,
  SHAMAN: 6,
  WIZARD: 7,
  MONK: 8,
  ENGINEER: 9,
  WAGON: 10,
  DIRIGIBLE: 11,
  APC: 12,
  /** Villager combat form - pointed CMD.ATTACK only. */
  BRIGAND: 13,
  /** Warrior who has wounded five enemies that then fell. */
  CHAMPION: 14,
  /** Workshop artillery - lobbed fireballs at long range. */
  SIEGE_WAGON: 15,
  /** Uncrewed flyer. Short dropping fireballs. */
  WAR_BALLOON: 16,
  /** Uncrewed ground gun. Short dropping fireballs. */
  TANK: 17,
  /** Adventure creatures. Not trained, and not part of an army roster. */
  ROCK_GOLEM: 18,
  RETCH: 19,
  WARG: 20,
};

export const ATTACK_DELIVERY = {
  MELEE: 0,
  PROJECTILE: 1,
};

/** @type {ReadonlyArray<{ id: number, name: string, category: string, hp: number, speed: number, size: number, footprint?: number, steer?: number, accel?: number, decel?: number, slowMul?: number, avoidSlow?: boolean, pickRadius: number, pickHeight: number, color: [number, number, number], attackDamage: number, attackRange: number, attackCooldown: number, aggroRange: number, attackDelivery: number, projectileType: number, minRange: number, preferredRange: number, primaryAbility: string | null, meleeRange?: number, meleeDamage?: number, transportCapacity?: number, mechanical?: boolean, fly?: boolean, canHaul?: boolean, attacksBuildings?: boolean, idleHunt?: boolean }>} */
export const UNIT_DEFS = [
  {
    id: UNIT.VILLAGER,
    name: 'Villager',
    category: 'civilian',
    hp: 50,
    speed: fx.fromFloat(2.4),
    size: 4.5,
    pickRadius: 1.4,
    pickHeight: 0.95,
    color: [0.82, 0.74, 0.42],
    attackDamage: 3,
    attackRange: fx.fromFloat(2.0),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(0),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(2),
    primaryAbility: 'villager_brigand',
  },
  {
    id: UNIT.WARRIOR,
    name: 'Warrior',
    category: 'military',
    hp: 120,
    speed: fx.fromFloat(2.4),
    size: 7.5,
    /** Heavier footwork than light infantry. */
    steer: 0.30,
    accel: 0.55,
    decel: 0.85,
    pickRadius: 1.8,
    pickHeight: 1.1,
    color: [0.82, 0.22, 0.18],
    attackDamage: 10,
    attackRange: fx.fromFloat(1.8),
    attackCooldown: 28,
    // Must reach archer stand-off (~57) so melee can auto-acquire / chase.
    aggroRange: fx.fromFloat(55),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(1.8),
    primaryAbility: null,
  },
  {
    id: UNIT.ARCHER,
    name: 'Archer',
    category: 'military',
    hp: 65,
    speed: fx.fromFloat(2.8),
    size: 5.5,
    pickRadius: 1.6,
    pickHeight: 1.05,
    color: [0.28, 0.62, 0.32],
    attackDamage: 8,
    attackRange: fx.fromFloat(70),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(60),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.ARROW,
    minRange: fx.fromFloat(5),
    preferredRange: fx.fromFloat(57.5),
    primaryAbility: null,
    /** Woods are a snag, not a slog. */
    slowMul: 0.75,
  },
  {
    id: UNIT.WARLOCK,
    name: 'Warlock',
    category: 'military',
    hp: 55,
    speed: fx.fromFloat(2.2),
    size: 5.5,
    pickRadius: 1.6,
    pickHeight: 1.05,
    color: [0.55, 0.22, 0.72],
    attackDamage: 9,
    attackRange: fx.fromFloat(55),
    attackCooldown: 36,
    aggroRange: fx.fromFloat(50),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.SHADOW_BOLT,
    minRange: fx.fromFloat(4),
    preferredRange: fx.fromFloat(42),
    primaryAbility: 'warlock_fireball',
  },
  {
    id: UNIT.PRIEST,
    name: 'Priest',
    category: 'military',
    hp: 50,
    speed: fx.fromFloat(2.3),
    size: 5.2,
    pickRadius: 1.55,
    pickHeight: 1.05,
    color: [0.92, 0.88, 0.72],
    attackDamage: 6,
    attackRange: fx.fromFloat(45),
    attackCooldown: 44,
    aggroRange: fx.fromFloat(42),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.HOLY_SLASH,
    minRange: fx.fromFloat(4),
    preferredRange: fx.fromFloat(35),
    meleeRange: fx.fromFloat(2.2),
    meleeDamage: 5,
    primaryAbility: 'holy_armor',
    attacksBuildings: true,
  },
  {
    id: UNIT.MYCO,
    name: 'Myco',
    category: 'military',
    hp: 60,
    speed: fx.fromFloat(2.1),
    size: 5.4,
    pickRadius: 1.6,
    pickHeight: 1.0,
    color: [0.45, 0.72, 0.55],
    attackDamage: 5,
    attackRange: fx.fromFloat(40),
    attackCooldown: 42,
    aggroRange: fx.fromFloat(38),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.SPORE_STREAM,
    minRange: fx.fromFloat(3),
    preferredRange: fx.fromFloat(30),
    primaryAbility: 'spore_bloom',
  },
  {
    id: UNIT.SHAMAN,
    name: 'Shaman',
    category: 'military',
    hp: 65,
    speed: fx.fromFloat(2.3),
    size: 5.5,
    pickRadius: 1.6,
    pickHeight: 1.05,
    color: [0.35, 0.55, 0.38],
    attackDamage: 5,
    attackRange: fx.fromFloat(42),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(40),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.LOCUST_SWARM,
    minRange: fx.fromFloat(3),
    preferredRange: fx.fromFloat(32),
    primaryAbility: 'plague_of_frogs',
  },
  {
    id: UNIT.WIZARD,
    name: 'Wizard',
    category: 'military',
    hp: 50,
    speed: fx.fromFloat(2.2),
    size: 5.5,
    pickRadius: 1.6,
    pickHeight: 1.05,
    color: [0.42, 0.62, 0.95],
    attackDamage: 10,
    attackRange: fx.fromFloat(58),
    attackCooldown: 42,
    aggroRange: fx.fromFloat(52),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.ICE_BOLT,
    minRange: fx.fromFloat(4),
    preferredRange: fx.fromFloat(45),
    primaryAbility: 'wizard_lightning',
  },
  {
    id: UNIT.MONK,
    name: 'Monk',
    category: 'military',
    hp: 70,
    speed: fx.fromFloat(2.6),
    size: 5.2,
    pickRadius: 1.55,
    pickHeight: 1.05,
    color: [0.78, 0.55, 0.28],
    attackDamage: 10,
    attackRange: fx.fromFloat(2.2),
    attackCooldown: 32,
    aggroRange: fx.fromFloat(40),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(2.2),
    primaryAbility: null,
    attacksBuildings: false,
    idleHunt: false,
    avoidSlow: true,
  },
  {
    id: UNIT.ENGINEER,
    name: 'Engineer',
    category: 'civilian',
    hp: 50,
    speed: fx.fromFloat(2.1),
    size: 5.0,
    pickRadius: 1.5,
    pickHeight: 1.0,
    color: [0.55, 0.58, 0.62],
    attackDamage: 0,
    attackRange: fx.fromFloat(3.5),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(0),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(3.5),
    primaryAbility: null,
    avoidSlow: true,
  },
  {
    id: UNIT.WAGON,
    name: 'Wagon',
    category: 'vehicle',
    hp: 60,
    speed: fx.fromFloat(2.5),
    size: 9.0,
    /** Soft-sep radius (not mesh half-extent) - keep modest so they don't bully infantry. */
    footprint: 2.6,
    /** Slow wagon swing - turn in place, then pull away gently. */
    steer: 0.20,
    accel: 0.28,
    decel: 0.34,
    pickRadius: 4.5,
    pickHeight: 1.2,
    color: [0.62, 0.42, 0.22],
    attackDamage: 0,
    attackRange: fx.fromFloat(0),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(0),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(0),
    primaryAbility: null,
    transportCapacity: 4,
    mechanical: true,
    canHaul: true,
  },
  {
    id: UNIT.DIRIGIBLE,
    name: 'Dirigible',
    category: 'air',
    hp: 70,
    speed: fx.fromFloat(3.2),
    size: 12.0,
    /** Soft-sep among flyers only (air/ground layers are split). */
    footprint: 3.2,
    /** Airship - slow yaw while still drifting (wide floaty arcs, no pivot-lock). */
    steer: 0.18,
    accel: 0.10,
    decel: 0.07,
    pickRadius: 4.0,
    pickHeight: 1.4,
    color: [0.72, 0.78, 0.88],
    attackDamage: 0,
    attackRange: fx.fromFloat(0),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(0),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(0),
    primaryAbility: null,
    transportCapacity: 6,
    mechanical: true,
    fly: true,
  },
  {
    id: UNIT.APC,
    name: 'APC',
    category: 'military',
    hp: 90,
    speed: fx.fromFloat(2.8),
    size: 10.0,
    /** Soft-sep radius - old 7.0 cleared a huge bubble around the APC. */
    footprint: 3.0,
    /** Armored haul - pivot then roll; brakes harder than spool, not a slam. */
    steer: 0.18,
    accel: 0.26,
    decel: 0.36,
    pickRadius: 5.0,
    pickHeight: 1.25,
    color: [0.48, 0.42, 0.28],
    attackDamage: 8,
    /** Short bumper - hull size already adds melee clearance. */
    attackRange: fx.fromFloat(1.0),
    attackCooldown: 30,
    // Combat transport: fights on order / retaliation, does not idle-hunt.
    aggroRange: fx.fromFloat(0),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(1.0),
    primaryAbility: null,
    transportCapacity: 6,
    mechanical: true,
    /** Armored hull pushes through brush. */
    slowMul: 0.80,
  },
  {
    id: UNIT.BRIGAND,
    name: 'Brigand',
    category: 'military',
    hp: 65,
    speed: fx.fromFloat(2.6),
    size: 5.0,
    pickRadius: 1.5,
    pickHeight: 1.0,
    color: [0.78, 0.32, 0.20],
    attackDamage: 6,
    attackRange: fx.fromFloat(2.5),
    attackCooldown: 30,
    /** ~6 tiles - skirmish radius (v1 brigand). */
    aggroRange: fx.fromFloat(24),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(2.5),
    primaryAbility: null,
  },
  {
    id: UNIT.CHAMPION,
    name: 'Champion',
    category: 'military',
    hp: 180,
    speed: fx.fromFloat(2.5),
    size: 7.5,
    steer: 0.30,
    accel: 0.55,
    decel: 0.85,
    pickRadius: 1.8,
    pickHeight: 1.1,
    color: [0.92, 0.72, 0.28],
    attackDamage: 15,
    attackRange: fx.fromFloat(2.0),
    attackCooldown: 24,
    aggroRange: fx.fromFloat(55),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(2.0),
    primaryAbility: null,
  },
  {
    id: UNIT.SIEGE_WAGON,
    name: 'Siege Wagon',
    category: 'military',
    hp: 100,
    speed: fx.fromFloat(2.0),
    size: 9.5,
    /** Soft-sep radius sized to the hull (~8 long at base scale). */
    footprint: 4.5,
    steer: 0.18,
    accel: 0.24,
    decel: 0.32,
    pickRadius: 4.8,
    pickHeight: 1.3,
    color: [0.58, 0.38, 0.22],
    attackDamage: 12,
    attackRange: fx.fromFloat(78),
    attackCooldown: 52,
    aggroRange: fx.fromFloat(70),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.FIREBALL,
    minRange: fx.fromFloat(8),
    preferredRange: fx.fromFloat(65),
    primaryAbility: null,
    mechanical: true,
    slowMul: 0.78,
  },
  {
    id: UNIT.WAR_BALLOON,
    name: 'War Balloon',
    category: 'air',
    hp: 65,
    /** Slower than the dirigible (3.2) so the haul stays the fast ship. */
    speed: fx.fromFloat(2.1),
    size: 11.0,
    footprint: 2.8,
    /** Snappier yaw and spool than the dirigible's wide float. */
    steer: 0.42,
    accel: 0.24,
    decel: 0.32,
    pickRadius: 3.6,
    pickHeight: 1.35,
    color: [0.82, 0.38, 0.18],
    attackDamage: 2,
    attackRange: fx.fromFloat(58),
    attackCooldown: 8,
    /** Extra ticks, rolled per burst, so the rhythm is not a metronome. */
    attackCooldownJitter: 12,
    aggroRange: fx.fromFloat(76),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.CINDER,
    /** Uneven fan. Edges land wide, and the gaps between balls are not even. */
    volley: 7,
    volleySpread: fx.fromFloat(32),
    minRange: fx.fromFloat(8),
    preferredRange: fx.fromFloat(46),
    primaryAbility: null,
    mechanical: true,
    fly: true,
    /** Idle fights hold still. Attack-move can fire without leaving its course. */
    firesOnMove: true,
  },
  {
    id: UNIT.TANK,
    name: 'Tank',
    category: 'military',
    hp: 85,
    /** Much slower than the APC (2.8). */
    speed: fx.fromFloat(1.15),
    size: 10.5,
    footprint: 3.2,
    /** Snappier pivot than the APC's armored haul. */
    steer: 0.40,
    accel: 0.16,
    decel: 0.22,
    pickRadius: 4.6,
    pickHeight: 1.2,
    color: [0.42, 0.36, 0.24],
    attackDamage: 16,
    attackRange: fx.fromFloat(52),
    attackCooldown: 80,
    aggroRange: fx.fromFloat(54),
    attackDelivery: ATTACK_DELIVERY.PROJECTILE,
    projectileType: PROJECTILE.CANNON,
    minRange: fx.fromFloat(12),
    preferredRange: fx.fromFloat(38),
    primaryAbility: null,
    mechanical: true,
    slowMul: 0.85,
    /** Keeps 1/10 of fire damage (90% resist) from ground fire and fireballs. */
    fireTaken: 1,
  },
  {
    id: UNIT.ROCK_GOLEM,
    name: 'Rock Golem',
    category: 'mob',
    hp: 360,
    speed: fx.fromFloat(1.15),
    size: 14,
    footprint: 4.2,
    steer: 0.16,
    accel: 0.12,
    decel: 0.18,
    pickRadius: 4.8,
    pickHeight: 1.5,
    color: [0.55, 0.52, 0.46],
    attackDamage: 0,
    attackRange: fx.fromFloat(0),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(0),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(0),
    primaryAbility: null,
    attacksBuildings: false,
    idleHunt: false,
  },
  {
    id: UNIT.RETCH,
    name: 'Retch',
    category: 'mob',
    hp: 90,
    speed: fx.fromFloat(1.8),
    size: 11,
    footprint: 3.6,
    /** Near-instant pivot. Snappiest authored body is the war balloon at 0.42. */
    steer: 0.9,
    accel: 0.18,
    decel: 0.24,
    pickRadius: 4.6,
    pickHeight: 3.2,
    color: [0.62, 0.7, 0.32],
    attackDamage: 0,
    attackRange: fx.fromFloat(0),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(0),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(0),
    primaryAbility: null,
    attacksBuildings: false,
    idleHunt: false,
  },
  {
    id: UNIT.WARG,
    name: 'Warg',
    category: 'mob',
    hp: 140,
    speed: fx.fromFloat(2.8),
    size: 16,
    footprint: 4.6,
    steer: 0.34,
    accel: 0.28,
    decel: 0.36,
    pickRadius: 6.0,
    pickHeight: 6.4,
    color: [0.32, 0.24, 0.2],
    attackDamage: 0,
    attackRange: fx.fromFloat(0),
    attackCooldown: 40,
    aggroRange: fx.fromFloat(0),
    attackDelivery: ATTACK_DELIVERY.MELEE,
    projectileType: -1,
    minRange: 0,
    preferredRange: fx.fromFloat(0),
    primaryAbility: null,
    attacksBuildings: false,
    idleHunt: false,
  },
];

export function getUnitDef(typeId) {
  return UNIT_DEFS[typeId] ?? UNIT_DEFS[UNIT.VILLAGER];
}

/**
 * Training cost per unit (wood/stone/mineral/food). Charged on queue, refunded
 * on cancel (see buildings.js). Village trickle spends the villager cost the
 * same way (unaffordable intervals are skipped). Values follow the v1 template
 * - food-heavy for living units, wood/stone for mechanical, with a mineral
 * touch on the flyer.
 * @type {Readonly<Record<number, Record<string, number>>>}
 */
export const UNIT_COST = Object.freeze({
  [UNIT.VILLAGER]: { food: 15 },
  [UNIT.BRIGAND]: { food: 20, wood: 10 },
  [UNIT.WARRIOR]: { food: 25, wood: 15 },
  [UNIT.ARCHER]: { food: 20, wood: 25 },
  [UNIT.WARLOCK]: { food: 35, wood: 30 },
  [UNIT.PRIEST]: { food: 25, wood: 40 },
  [UNIT.MYCO]: { food: 30, wood: 30 },
  [UNIT.SHAMAN]: { food: 25, wood: 30 },
  [UNIT.WIZARD]: { food: 30, wood: 20 },
  [UNIT.MONK]: { food: 20, wood: 10 },
  [UNIT.ENGINEER]: { food: 35, stone: 20 },
  [UNIT.WAGON]: { wood: 40, stone: 10 },
  [UNIT.SIEGE_WAGON]: { wood: 70, stone: 25 },
  [UNIT.DIRIGIBLE]: { wood: 70, mineral: 5 },
  [UNIT.WAR_BALLOON]: { wood: 80, mineral: 10 },
  [UNIT.APC]: { wood: 30, stone: 40 },
  [UNIT.TANK]: { wood: 50, stone: 45 },
});

/** Resource cost to train a unit type ({} when free/undefined). */
export function getUnitCost(typeId) {
  return UNIT_COST[typeId] ?? {};
}

/**
 * Heading blend per tick (0–1). Higher = snappier turn.
 * Override with `def.steer`; else scales with size (big = slower).
 */
export function unitSteer(typeId) {
  const def = getUnitDef(typeId);
  if (def.steer != null) return def.steer;
  const ref = 5.5;
  const raw = 0.48 * (ref / Math.max(1, def.size));
  return Math.min(0.62, Math.max(0.16, raw));
}

/**
 * Speed change per tick while speeding up (world units).
 * Override with `def.accel`; else a fraction of top speed, heavier for bigger bodies.
 */
export function unitAccel(typeId) {
  const def = getUnitDef(typeId);
  if (def.accel != null) return def.accel;
  const speedF = fx.toFloat(def.speed);
  const ref = 5.5;
  const frac = Math.min(0.55, Math.max(0.14, 0.40 * (ref / Math.max(1, def.size))));
  return speedF * frac;
}

/**
 * Speed change per tick while braking (world units). Defaults stronger than accel
 * so big units can shed speed before a click instead of orbiting it.
 */
export function unitDecel(typeId) {
  const def = getUnitDef(typeId);
  if (def.decel != null) return def.decel;
  const a = unitAccel(typeId);
  return Math.max(a * 1.35, fx.toFloat(def.speed) * 0.28);
}

/** Soft personal-space radius (world units). Defaults to infantry size/6 packing. */
export function unitFootprint(typeId) {
  const def = getUnitDef(typeId);
  if (def.footprint != null) return def.footprint;
  return Math.max(1.0, def.size / 6);
}

/** Floor for soft separation when both footprints are small. */
export const PAIR_SEP_FLOOR = 2.9;

/** Center distance at which soft separation starts pushing this pair. */
export function pairSeparationDist(typeA, typeB) {
  return Math.max(PAIR_SEP_FLOOR, unitFootprint(typeA) + unitFootprint(typeB));
}

/** Default speed scale on slow tiles (trees / mud / rock rims). */
export const DEFAULT_SLOW_MUL = 0.45;

/** Speed fraction on slow terrain. Override with `def.slowMul`. */
export function unitSlowMul(typeId) {
  const def = getUnitDef(typeId);
  const f = def.slowMul != null ? def.slowMul : DEFAULT_SLOW_MUL;
  return fx.fromFloat(f);
}

export function isMilitary(typeId) {
  return getUnitDef(typeId).category === 'military';
}

/** Villager only - brigands are temporary military, not gather/work line. */
export function isVillagerLine(typeId) {
  return (typeId | 0) === UNIT.VILLAGER;
}

export function isTransport(typeId) {
  return (getUnitDef(typeId).transportCapacity ?? 0) > 0;
}

export function isMechanical(typeId) {
  return !!getUnitDef(typeId).mechanical;
}

export function isFlyer(typeId) {
  return !!getUnitDef(typeId).fly;
}

/** Fire damage kept is this many parts out of FIRE_TAKEN_DEN. Omit on a unit = all of it. */
export const FIRE_TAKEN_DEN = 10;

/** Portion of fire damage this unit keeps. 1 is 90% resist; 0 would ignore fire. */
export function fireTakenNum(typeId) {
  const v = getUnitDef(typeId).fireTaken;
  if (v == null) return FIRE_TAKEN_DEN;
  if (v <= 0) return 0;
  if (v >= FIRE_TAKEN_DEN) return FIRE_TAKEN_DEN;
  return v | 0;
}

/** A* prices slow tiles so the unit walks around woods / mud (monk, engineer). */
export function unitAvoidsSlow(typeId) {
  return !!getUnitDef(typeId).avoidSlow;
}

/** Basic attack can lock onto placeables. Default yes; priests and monks do not. */
export function unitAttacksBuildings(typeId) {
  return getUnitDef(typeId).attacksBuildings !== false;
}

/** Idle / solo attack-move aggro. Default yes; monks only pick fights on a pointed target or a grouped attack-move. */
export function unitIdleHunts(typeId) {
  return getUnitDef(typeId).idleHunt !== false;
}

/** World-Y loft for flying units (v1 air altitude). */
export const FLY_HEIGHT = 16;
