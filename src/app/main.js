// app/ - SimSession (lockstep) + Lite renderer + input.

import { livingByOwner, ORDER, MAX_ENTITIES } from '../sim/world.js';
import { assetUrl } from '../render/assetRev.js';
import { shownKing } from '../sim/kothMeta.js';
import { mountMatchSnapshot, snapCaption, snapshotDocFromSession } from './matchSnapshotView.js';
import { getUnitDef, isFlyer, isTransport, FLY_HEIGHT } from '../sim/unitTypes.js';
import {
  DEATH_KIND,
  deathDurationMs,
  deathKindForType,
  sampleBalloon,
  sampleFlee,
} from '../render/deathBehavior.js';
import {
  DROP_OFF_TYPES,
  GATHER_ACT,
  campWorkRadiusWorld,
  siloWorkRadiusWorld,
  workRadiusRingWorld,
} from '../sim/gather.js';
import {
  siloAttachRangeF,
  liveSiloSources,
  silosAttachedTo,
  sourcesAttachableAt,
  sourcesAttachedToSilo,
} from '../sim/storage.js';
import * as fx from '../sim/fixed.js';
import {
  PLAYER_ARMY,
  stressPerSideFromSearch,
  animStressPerSideFromSearch,
  armyPerSideFromSearch,
  kothMaxEntities,
  setArmyPerSide,
  PLAYER,
  AI_OWNER,
  STRESS_AI_OWNERS,
  STRESS_MENU_PER_SIDE,
  spawnCameraHomeXZ,
} from '../sim/worldSetup.js';
import {
  parseAiDifficulty,
  pickMatchAiTemperament,
  resolveSessionAiPlayers,
  STRESS_AI_PROFILES,
  stressShareVisionOwners,
} from '../sim/ai.js';
import { freeplaySkirmAiPlayer, matchAiPlayer } from '../sim/aiScript.js';
import { CMD } from '../sim/commands.js';
import { villageVillagerProgress } from '../sim/buildingProduction.js';
import { constructionRingFill } from '../sim/construction.js';
import { decodeCelestial, decodeGarden } from '../sim/garden.js';
import { loadGardenRef, resolveNextGardenRef } from './workshop.js';
import { continuationGardenRef, loadPlayIndex } from './campaignPlay.js';
import { loadAdventureCampaign } from '../lobby/adventureCampaign.js';
import { packFilesOf } from '../story/campaignPack.js';
import { TESTER_GARDEN_URL } from '../sim/testerGarden.js';
import {
  applySerializedBuildingOccupancy,
  applySerializedAgoraOccupancy,
  BUILDING_FOOTPRINTS,
  buildingOffersMenuItem,
  canPreviewPlaceBuilding,
  actionMenuForSelection,
  mergeBuildingMenus,
  buildingCanRally,
  defaultRallyWorld,
  RALLY_EXTRA_HOP_MAX,
  RALLY_EXTRA_HOP_MAX_DRAYAGE,
  isRallyBeyondBuilding,
  listRallyFlags,
  buildingTrainsOnlyFlyers,
  rallyPathWorldPoints,
  rallySegmentWorldPoints,
  snapBuildingWorld,
  holdBuildingSnap,
  BUILDING_YAW_SNAP,
  lerpBuildingYaw,
  ownedFinishedBuildingTypes,
  getBuildingCost,
  getBuildingRequires,
  isBuildingAlive,
} from '../sim/buildings.js';
import { menuGateState } from '../sim/menuGate.js';
import { TILE_SIZE_F, worldToTile, worldToTileZ, worldHalfZFFromField, setActiveMapSize, SKIRMISH_MAP_W, SKIRMISH_MAP_H } from '../sim/field.js';
import { agoraOverlayActive } from '../sim/agora.js';
import { ownerResourcesFrom, canAffordBank, RESOURCE_KINDS } from '../sim/resources.js';
import { formatGameNumber } from '../sim/formatGameNumber.js';
import { createResourceBank } from './resourceBank.js';
import { inputLatency } from './inputLatency.js';
import { cameraLatency } from './cameraLatency.js';
import {
  addFrameProfileSample,
  createFrameProfile,
  summarizeFrameProfile,
} from './frameProfile.js';
import {
  createObserverData,
  kothNameRoster,
  namesFromLobbySeats,
  normalizeOwnerNames,
  sheetOwnerNames,
  observerSheetIndexFromCode,
  observerSheetOwners,
} from './observerData.js';
import { ownerTint, setLocalOwnerTint, setOwnerTints } from '../render/ownerTints.js';
import { sceneTeamRgb } from '../render/teamColor.js';
import { TECH, TECH_BY_ID } from '../sim/tech.js';
import { createRenderer } from '../render/renderer.js';
import {
  enableXrCompatibleAdapter,
  enterXr,
  exitXr,
  isXrSessionSupported,
} from '../vendor/lite/liteVendor.js';
import { createXrRig, cycleXrAltitude, jumpXrRig, stepXrRig, toggleXrFollow, xrFitHead } from './xrRig.js';
import { createXrControls } from './xrControls.js';
import { clearXrEye } from '../render/xrEye.js';
import { rimKeyForBuildingType, sharedRimKey } from '../render/workRadiusRings.js';
import { coalesceSharedRallyMarkers } from '../render/rallyDash.js';
import { createFogOfWar } from '../render/fogOfWar.js';
import { pulseWindGust as emitWindPulse, setWindIntensity } from '../render/windSway.js';
import { shareVisionOwnersFromCfg, spectatorFollowFog } from '../render/visionShare.js';
import { selectionGroupsFromBuildings, selectionGroupsFromUnits } from '../render/selectionHud.js';
import { isManaCaster, manaReadyCount } from '../sim/mana.js';
import { createLiteExplorerToggle } from '../render/liteExplorer.js';
import { setupMenu } from './menu.js';
import { noteHelpControlsDevice } from './helpControlsDevice.js';
import {
  ensureAaEnabledDefault,
  ensureFxModeDefault,
  ensureShadowModeDefault,
  fxTier,
  getPlayerColor,
  getBuildingSkins,
  getLogoDecal,
  getTribeDecal,
  getUnitSkins,
  msaaSamples,
  resolveAaEnabled,
  resolveFxMode,
  resolveShadowMode,
  shadowTier,
  toggleVolumeMute,
} from './settings.js';
import {
  OVERLAY_COLLAR_SPIN_DISTANCE_SQ,
  OVERLAY_MAX_BARS,
  OVERLAY_MAX_SHIELDS,
  keepNearest,
  markSelectedThenNearest,
  overlayCameraRef,
} from '../render/overlayLod.js';
import { posePassengerOnTransport, seatsForUnitType } from '../render/transportSeats.js';
import {
  DEFAULT_AGORA_ROOF,
  DEFAULT_BUILDING_ROOF,
  roofChipLift,
  unitChipLift,
} from '../render/healthBars.js';
import { setupInput } from './input.js';
import { canvasCenterClient } from './input/gamepadCursor.js';
import { isCameraFollowTypingTarget, selectionCentroidXZ, shouldHoldSelectionFollow } from './input/cameraFollow.js';
import { menuHotkeyPick, MENU_OPTION_KEYS } from './input/menuHotkeys.js';
import { createQueueHoldTimer, unitQueueKey } from './input/queueHold.js';
import { HELD_CAST_INITIAL_MS, HELD_CAST_REPEAT_MS } from './controlMods.js';
import { isControlGroupDoubleTap } from './input/controlGroups.js';
import {
  aggregateBuildingTracks,
  buildingHasWork,
  canAcceptIssuedCommands,
  canInspectBoard,
  groupHasUpgradeQueued,
  pickFirstBuiltIndex,
  pickLeastLoadedIndex,
  ownedActionBuildingGroup,
  radialBuildingPickAction,
} from './input/buildingSelect.js';
import { chasePoseXZ } from './poseInterp.js';
import {
  init as initAudio,
  playMatchStart,
  playThunder,
  setVolume,
  thunderPlaysForStrikes,
} from './audio.js';
import { SimSession, TICK_HZ, formatHudMatchClock, matchSecondsFromTick } from './simSession.js';
import { corpseCompactDue } from './corpseCompact.js';
import { createKothShard, kothModeFromSearch } from './kothShard.js';
import { setupKothLobby } from './kothLobby.js';
import {
  isLiveNetworkConfig,
  shouldBlockBackdropApply,
  shouldIgnoreLiveConfig,
} from './spectatorAttach.js';
import { createGameLobby } from './gameLobby.js';
import { createMatchLobby } from './matchLobby.js';
import { setupChatHud } from './chatHud.js';
import { watchCornerStack } from './cornerStack.js';
import { setupLobbyUi } from './lobbyUi.js';
import { setupLadderDialog } from './ladderDialog.js';
import { postHill } from './ladderApi.js';
import {
  beginLadderDisconnect,
  cancelLadderDisconnect,
  confirmLadderDisconnect,
  getLadderAssignment,
  noteHillBounties,
  noteLadderDisconnect,
  noteLadderForfeitBy,
  noteLadderResult,
  noteLadderSelfForfeit,
} from './ladderSession.js';
import { rememberLadderId } from './ladderId.js';
import {
  buildReplayFile,
  formatReplayBytes,
  jsonByteLength,
  replayConfigFromLive,
  replayOpponentName,
  saveReplayToDisk,
} from './replay.js';
import { createReplayController } from './replayWatch.js';
import { sameUserId } from '../lobby/ids.js';
import { noteReplayCam } from './replayCam.js';
import { createViewFollow, unpackBuildings, unwrapView } from './viewFollow.js';
import { chapterIdForGardenUrl, chapterLabelFor, gardenUrlForChapter, getMode, isLobbyPlayMode, lobbyAllowsSpectators } from '../lobby/modes.js';
import { attachKothAuthoredGarden } from '../koth/authoredMap.js';
import { defaultCelestialState } from '../render/celestial.js';
import { liveConfigFromLobby } from '../lobby/startConfig.js';
import { createMatchStory } from '../story/matchPlay.js';
import { castIndexFromUnits, normalizeSpeaker } from '../story/cast.js';
import { bodyScaleMul, namedScaleOf, unitMaxHp } from '../sim/namedUnit.js';
import { adventureDealSeed, prepareAdventureGarden, snapshotParty } from '../story/party.js';
import {
  createObjectiveHud,
  normalizeObjectives,
  stepObjectives,
  zoneContains,
} from '../story/objectives.js';
import {
  armCampaignTriggers,
  describeCampaignObjective,
  stepCampaignTriggers,
} from '../story/triggers.js';
import { createExitMarks } from '../story/exits.js';
import { liveConfigKeepsAdventure, resetAdventureRuntime } from '../story/adventureRuntime.js';
import { CHAPTER_FLUSH_MS, chapterVotesReady, gardenFromChapterVotes, pickCanonicalChapter } from '../story/chapterSync.js';
import { getTeamAssignments, getTeamNeutralPairs, isAlly, normalizeTeamByOwner, setTeamAssignments, setTeamNeutralPairs, teamsFromGarden } from '../sim/teams.js';
import { aetherSteam } from './steam.js';
import {
  localOwnedPacks,
  selectedBuildingSkins,
  selectedSkins,
  setLocalHudSkins,
} from './dlcCatalog.js';
import { resolveLogoDecalId, resolveTribeDecalId } from './decalCatalog.js';
import { SCREENSHOT_HUD_CLASS, createScreenshotHud } from './screenshotHud.js';
import { installNavGuard } from './navGuard.js';
import { bootI18n, localize, onLocaleChange, t as tr } from '../i18n/i18n.js';

bootI18n();

const SEED = 0x1234;

let viewFollow = null;

let replayCtl = {
  bind() {},
  hide() {},
  paint() {},
  armFromSession() {},
  openFromMenu() {},
  togglePlay() { return false; },
  nudgeSpeed() { return false; },
  isWatching() { return false; },
  ownerNames() { return null; },
};

/** `?fog=0` keeps the old no-overlay look; omit to use the scene default. */
function fogOverrideFromSearch(search = location.search) {
  const q = new URLSearchParams(search).get('fog');
  if (q === '0' || q === 'off' || q === 'false') return false;
  if (q === '1' || q === 'on' || q === 'true') return true;
  return null;
}

function loadGardenJson(url) {
  return loadGardenRef(url, {
    loadWorkshopGarden: (id, file) => aetherSteam.loadWorkshopGarden(id, file),
  });
}

function applyGardenLighting(renderer, garden) {
  const lit = decodeCelestial(garden?.lt);
  if (lit) renderer?.applyCelestial?.(lit);
}

function storyCastFromGarden(garden) {
  if (!garden) return [];
  try {
    const units = Array.isArray(garden.units) ? garden.units : decodeGarden(garden).units;
    return castIndexFromUnits(units);
  } catch {
    return [];
  }
}

function loadTesterGarden() {
  return loadGardenJson(TESTER_GARDEN_URL);
}

async function loadGardenFromSearch(search) {
  const params = new URLSearchParams(search);
  const raw = params.get('garden');
  if (!raw && params.get('tester') === '1') {
    try {
      return await loadTesterGarden();
    } catch (err) {
      console.error('Could not load tester garden', err);
      return null;
    }
  }
  if (!raw) return null;
  try {
    return await loadGardenRef(raw, {
      loadWorkshopGarden: (id, file) => aetherSteam.loadWorkshopGarden(id, file),
    });
  } catch (err) {
    console.error('Could not load garden', raw, err);
    return null;
  }
}

/** Select flourish → idle spin (distance-gated in overlay LOD). */
const SEL_SPIN_STEADY = 0.006 * 60;
const SEL_SPIN_START = 2.8;
const SEL_SPIN_SETTLE = 6;
const SEL_SPIN_EPS = 1e-3;
/** Tint codes for ring write skip. */
const RING_TINT_WHITE = 0;
const RING_TINT_RED = 1;
const RING_TINT_YELLOW = 2;
/**
 * Skip a matrix rewrite when the display pose barely moved.
 * 0.03 was about two frames of a walk at 144Hz, so the mesh held then hopped.
 */
const POSE_XZ_EPS = 0.001;
const POSE_XZ_EPS_SQ = POSE_XZ_EPS * POSE_XZ_EPS;
/** Terrain height can stay cached across a few centimeters of XZ. */
const GROUND_XZ_EPS = 0.03;
const POSE_YAW_EPS = 0.03;
const POSE_SIZE_EPS = 0.002;
const POSE_LOFT_EPS = 0.02;
/**
 * Camera-radius unit scale is visual-only. Quantize it so a smooth wheel coast
 * does not invalidate every idle unit matrix on every rendered frame.
 */
const UNIT_ZOOM_STEP = 0.025;
function quantizedUnitZoomScale(scale) {
  return Math.round((Number.isFinite(scale) ? scale : 1) / UNIT_ZOOM_STEP) * UNIT_ZOOM_STEP;
}
const DEBUG_KOTH = new URLSearchParams(location.search).get('debug') === 'koth';

/** Drops stale applyLiveConfig completions (solo reset finishing after join reset). */
let liveConfigGeneration = 0;

function invalidateLiveConfigApplies() {
  liveConfigGeneration++;
}

function leaveLoadingScreenSolo(target) {
  if (target) target.localSoloHold = false;
  invalidateLiveConfigApplies();
  if (target?.session) target.session.pauseLockstep = true;
  target?.setShareVisionWith?.([]);
  target?.setFogEnabled?.(true);
}
/** Skip fog stamps that would run on the outgoing world during a live config swap. */
let liveConfigQuietFog = false;

function worldPositionsForSync(state, count) {
  const x = new Float32Array(count);
  const z = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    x[i] = fx.toFloat(state.px[i]);
    z[i] = fx.toFloat(state.py[i]);
  }
  return { x, z };
}

/**
 * @param {(i: number, x: number, z: number, owner: number) => boolean} [hideUnit]
 * @param {Uint8Array} [drawable] 0 = entity should not hold a GPU slot (faded corpse).
 */
function rebuildRendererEntities(renderer, session, hideUnit, drawable) {
  const count = session.count;
  const world = session.state;
  const unmapped = renderer.rebuildFromTypes(count, world.type, world.owner, drawable);
  const stillUnmapped = renderer.syncInstances(count, world.type, worldPositionsForSync(world, count), {
    alive: world.alive,
    owners: world.owner,
    carrying: world.carriedAmt,
    gatherAct: world.gatherAct,
    hideUnit,
  });
  // Progressive boot leaves units unmapped until templates arrive - don't warn.
  if (!(unmapped.length || stillUnmapped) && livingByOwner(world, 1) > 0) {
    const dbg = renderer.debugBatches?.(count, world.type, world.owner);
    const tiMismatch = dbg?.batches && Object.values(dbg.batches).some(
      (b) => b.entities > 0 && b.tiCount < b.entities,
    );
    if (tiMismatch) {
      console.warn('[render] thin-instance count below entity mapping', dbg);
    }
  }
  return count;
}

function forceRendererSync(ctx) {
  if (!ctx?.renderer || !ctx.session) return 0;
  const count = ctx.session.count;
  ctx.renderer.setCount(count);
  if (ctx.syncRenderer) return ctx.syncRenderer();
  return rebuildRendererEntities(ctx.renderer, ctx.session);
}

function localSelectedSkins() {
  return selectedSkins(localOwnedPacks(aetherSteam.ownedPacks()), getUnitSkins());
}

function localSelectedBuildingSkins() {
  return selectedBuildingSkins(localOwnedPacks(aetherSteam.ownedPacks()), getBuildingSkins());
}

function applyBuildingSkinsToRenderer(renderer) {
  renderer?.setBuildingSkins?.(localSelectedBuildingSkins());
  void renderer?.refreshBuildingSkins?.();
}

function localDecalPicks() {
  const owned = localOwnedPacks(aetherSteam.ownedPacks());
  return {
    logo: resolveLogoDecalId(getLogoDecal(), owned),
    tribe: resolveTribeDecalId(getTribeDecal()),
    ownedPacks: owned,
  };
}

function applyOwnerDecalsToRenderer(renderer, cfg, localPlayerId) {
  renderer?.setOwnerDecals?.(cfg?.ownerDecals, {
    seed: cfg?.seed,
    aiPlayers: cfg?.aiPlayers,
    localPlayerId: localPlayerId ?? cfg?.localPlayerId,
    localPicks: localDecalPicks(),
  });
}

function applyOwnerPacksToRenderer(renderer, cfg, localPlayerId) {
  const fromCfg = {};
  const src = cfg?.ownerSkins ?? cfg?.ownerPacks;
  if (src && typeof src === 'object') {
    for (const [owner, value] of Object.entries(src)) fromCfg[owner] = value;
  }
  const local = localSelectedSkins();
  if (localPlayerId >= 0 && fromCfg[localPlayerId] == null && fromCfg[String(localPlayerId)] == null) {
    fromCfg[localPlayerId] = local;
  }
  renderer?.setOwnerSkins?.(fromCfg);
  setLocalHudSkins(fromCfg[localPlayerId] ?? fromCfg[String(localPlayerId)] ?? local);
}

function applyOwnerTintsFromCfg(renderer, cfg, localPlayerId) {
  setOwnerTints(cfg?.ownerColors);
  setLocalOwnerTint(localPlayerId | 0, getPlayerColor());
  renderer?.refreshOwnerTints?.();
}

function initGetfireChat() {
  if (typeof GETFIRE === 'undefined') return;
  GETFIRE({
    topicNames: ['AEG', 'gaming'],
    defaultName: 'Strategist',
    startOpen: false,
    startPreview: false,
    clickAwayHide: false,
    mouseOutFade: true,
    titleAlerts: true,
    devMode: window.location.protocol !== 'https:',
  });
}

async function main() {
  console.log("©'26 Aether.Garden");
  initGetfireChat();
  installNavGuard();
  const canvas = document.getElementById('canvas');
  initAudio();

  if (!(await probeWebGPU())) {
    goAxiom();
    return;
  }

  if (typeof SharedArrayBuffer === 'undefined') {
    showFallback(tr(
      'SharedArrayBuffer unavailable - need Cross-Origin-Opener-Policy: same-origin and Cross-Origin-Embedder-Policy: require-corp (local: npm run serve; prod: set on CloudFront). crossOriginIsolated must be true.',
    ));
    return;
  }

  const stress = stressPerSideFromSearch(location.search);
  const animStress = animStressPerSideFromSearch(location.search);
  const armyPerSide = armyPerSideFromSearch(location.search);
  const solo = new URLSearchParams(location.search).has('solo');
  const useKoth = kothModeFromSearch(location.search) && !solo;

  let kothShard = null;
  let ctx = null;
  /** @type {object | null} Live config received before bootGame finished. */
  let pendingLiveCfg = null;
  /** @type {object | null} Spectator/role sync received before bootGame finished. */
  let pendingPresentationCfg = null;

  function adoptLiveNetworkConfig(cfg, target = ctx) {
    if (!isLiveNetworkConfig(cfg)) return;
    if (target) target.localSoloHold = false;
  }

  async function handleLiveStart(cfg) {
    if (shouldIgnoreLiveConfig({ cfg, localSoloHold: !!ctx?.localSoloHold })) return;
    try {
      cfg = await attachKothAuthoredGarden(cfg, loadGardenJson);
    } catch (err) {
      console.error('[KOTH] map failed', err);
      setStatusText('KOTH map failed to load');
      throw err;
    }
    if (!ctx) {
      pendingLiveCfg = cfg;
      return;
    }
    adoptLiveNetworkConfig(cfg, ctx);
    await applyLiveConfig(ctx, cfg, kothShard);
  }

  function handlePresentationSync(cfg) {
    if (!ctx) {
      pendingPresentationCfg = cfg;
      return;
    }
    if (shouldIgnoreLiveConfig({ cfg, localSoloHold: !!ctx.localSoloHold })) return;
    adoptLiveNetworkConfig(cfg, ctx);
    syncPresentation(ctx, cfg);
    if (cfg.sweepToSpawn && !ctx.matchStory?.driving?.()) {
      placeCameraAtArmy(ctx, cfg);
    }
  }

  let bootCfg = {
    mode: 'legacy',
    seed: SEED,
    localPlayerId: PLAYER,
    humanPlayers: [PLAYER],
    role: 'player',
    activeSlots: [PLAYER],
    armyPerSide,
  };

  if (useKoth && stress === 0 && animStress === 0) {
    if (!(await waitForGetFireP2p())) {
      showFallback('GetFire P2P failed to load. Hard-refresh or use ?solo=1 for offline.');
      return;
    }
    kothShard = createKothShard({
      onStatus: setStatusText,
      onLiveStart: handleLiveStart,
      onPresentationSync: handlePresentationSync,
      onLeaveSolo: () => leaveLoadingScreenSolo(ctx),
      armyPerSide,
      loadGarden: loadGardenJson,
      onAuthoredMap: (garden) => {
        if (garden) applyGardenLighting(ctx?.renderer, garden);
        else ctx?.renderer?.applyCelestial?.(defaultCelestialState());
      },
    });
    bootCfg = await kothShard.waitForBoot();
    if (bootCfg.armyPerSide == null) bootCfg.armyPerSide = armyPerSide;
    if (shouldBootLoadingScreenMatch(bootCfg)) {
      // The loading screen IS the match: small 1v1 vs passive AI, shared vision.
      // `?fog=0` restores the old no-overlay look.
      bootCfg = {
        ...bootCfg,
        mode: 'skirmish',
        localSolo: true,
        role: 'player',
        localPlayerId: PLAYER,
        humanPlayers: [PLAYER],
        activeSlots: [PLAYER, AI_OWNER],
        aiPlayers: [freeplaySkirmAiPlayer(AI_OWNER)],
        fog: fogOverrideFromSearch() ?? true,
        sharedVision: true,
      };
    }
  }

  if (new URLSearchParams(location.search).get('tester') === '1') {
    bootCfg = {
      ...bootCfg,
      mode: 'sandbox',
      localSolo: true,
      role: 'player',
      localPlayerId: PLAYER,
      humanPlayers: [PLAYER],
      activeSlots: [PLAYER, AI_OWNER],
      aiPlayers: [freeplaySkirmAiPlayer(AI_OWNER)],
      fog: fogOverrideFromSearch() ?? true,
      sharedVision: true,
    };
  }

  // ?stress= - FFA combat, but stamp the three attacking AIs onto our fog.
  // The cautious/passive seat stays veiled so we can still see fog work.
  if (stress > 0) {
    bootCfg = {
      ...bootCfg,
      shareVisionWith: stressShareVisionOwners(),
      fog: fogOverrideFromSearch() ?? true,
    };
  }

  try {
    await loadAdventureCampaign();
  } catch (err) {
    console.warn('[adventure] campaign file failed', err);
  }

  ctx = await bootGame(canvas, bootCfg, { stress, animStress, armyPerSide: bootCfg.armyPerSide ?? armyPerSide, kothShard, solo });
  if (pendingLiveCfg) {
    const cfg = pendingLiveCfg;
    pendingLiveCfg = null;
    if (!shouldIgnoreLiveConfig({ cfg, localSoloHold: !!ctx.localSoloHold })) {
      adoptLiveNetworkConfig(cfg, ctx);
      await applyLiveConfig(ctx, cfg, kothShard);
    }
  }
  if (pendingPresentationCfg) {
    const cfg = pendingPresentationCfg;
    pendingPresentationCfg = null;
    handlePresentationSync(cfg);
  }
}

/**
 * True for the plain default cold boot (KOTH staging lobby, local player, no
 * authored map) - the case we replace with the small 1v1 loading-screen match.
 * Live joins, spectators, ?garden= maps, and ?tester=1 (unit-tester) opt out.
 */
function shouldBootLoadingScreenMatch(bootCfg) {
  if (bootCfg.mode !== 'staging' && bootCfg.mode !== 'sandbox') return false;
  if ((bootCfg.role ?? 'player') !== 'player') return false;
  const params = new URLSearchParams(location.search);
  if (params.get('garden')) return false;
  if (params.get('tester') === '1') return false;
  return true;
}

let matchXr = null;
let adventureOverRaw = null;
let matchOverSession = null;
/** One in-flight enter or exit. Overlapping menu trips used to double-request a session. */
let xrFlight = null;
/** Drive the visor veil from the HTML splash. No-op until the renderer boots. */
let pushXrFade = () => {};
const XR_AUTO_KEY = 'aether.xrAuto';
let xrAutoOn = false;
try {
  xrAutoOn = localStorage.getItem(XR_AUTO_KEY) === '1';
} catch {
  xrAutoOn = false;
}
/** Enter headset if Auto is on. Assigned once the renderer exists. */
let requestMatchXr = async () => {};

function paintXrButton(on) {
  const button = document.getElementById('xr_button');
  if (!button) return;
  button.classList.toggle('is-on', on);
  button.title = on ? tr('Exit XR') : tr('Enter XR');
  button.setAttribute('aria-pressed', on ? 'true' : 'false');
  button.setAttribute('aria-label', on ? tr('Exit XR') : tr('Enter XR'));
  paintXrMode();
}

function paintXrMode() {
  const el = document.getElementById('sim-xr-mode');
  if (!el) return;
  const show = !!matchXr;
  if (show) el.textContent = tr('Scene projecting in XR');
  if (el.hidden !== !show) el.hidden = !show;
}

function paintXrAutoButton() {
  const button = document.getElementById('xr_auto');
  if (!button) return;
  button.classList.toggle('is-on', xrAutoOn);
  button.setAttribute('aria-pressed', xrAutoOn ? 'true' : 'false');
  button.title = xrAutoOn ? tr('Auto XR on - enter on match load') : tr('Auto XR off');
}

function writeXrAuto(on) {
  xrAutoOn = !!on;
  try {
    localStorage.setItem(XR_AUTO_KEY, xrAutoOn ? '1' : '0');
  } catch {
    /* ignore */
  }
  paintXrAutoButton();
}

function toggleXrAuto() {
  writeXrAuto(!xrAutoOn);
}

function armXrAutoAfterEnter() {
  let stored = null;
  try {
    stored = localStorage.getItem(XR_AUTO_KEY);
  } catch {
    stored = null;
  }
  if (stored == null) writeXrAuto(true);
}

function runXrFlight(fn) {
  const prev = xrFlight || Promise.resolve();
  const tracked = prev.then(fn, fn).finally(() => {
    if (xrFlight === tracked) xrFlight = null;
  });
  xrFlight = tracked;
  return tracked;
}

/** Start a session during the load splash while the click still counts as a gesture. */
function primeXrAutoEnter() {
  if (!xrAutoOn || matchXr) return;
  void (async () => {
    let supported = false;
    try {
      supported = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr');
    } catch {
      supported = false;
    }
    if (!supported || !xrAutoOn || matchXr) return;
    showMatchSplash();
    void fadeSplashVeil(1);
    try {
      await requestMatchXr();
    } catch (err) {
      console.warn('[xr] auto enter failed', err);
    }
  })();
}

/**
 * @param {object} renderer
 * @param {() => object | null | undefined} getInput
 * @param {{ selection?: () => { x: number, z: number } | null }} [holds]
 */
async function stopMatchXr(renderer, ctx) {
  if (!ctx) return;
  if (matchXr === ctx) matchXr = null;
  ctx.teardown?.();
  try {
    await exitXr(ctx);
  } catch (err) {
    console.warn('[xr] exit failed', err);
  }
}

/**
 * @param {object} renderer
 * @param {() => object | null | undefined} getInput input api from setupInput (ray orders, radial, place)
 * @param {{ selection?: () => { x: number, z: number } | null }} [holds]
 */
async function startMatchXr(renderer, getInput, holds) {
  if (matchXr) return;
  const xrApi = !!globalThis.navigator?.xr;
  const xrGpuBinding = typeof globalThis.XRGPUBinding === 'function';
  const webGpu = !!globalThis.navigator?.gpu;
  let immersiveVr = false;
  try {
    immersiveVr = xrApi && await navigator.xr.isSessionSupported('immersive-vr');
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`OpenXR support check failed: ${detail} (XR=${xrApi}, XRGPUBinding=${xrGpuBinding}, WebGPU=${webGpu})`);
  }
  if (!immersiveVr) {
    throw new Error(`OpenXR reports immersive-vr unsupported (XR=${xrApi}, XRGPUBinding=${xrGpuBinding}, WebGPU=${webGpu})`);
  }
  const shot = renderer.cameraController?.cameraEye?.();
  const cam = renderer.camera.worldMatrix;
  const rawEye = shot?.eye ?? [cam[12], cam[13], cam[14]];
  const rawTarget = shot?.target ?? renderer.camera.target;
  const fitted = xrFitHead(rawEye, rawTarget || { x: rawEye[0], y: 0, z: rawEye[2] }, (x, z) => renderer.groundHeight(x, z));
  const eye = fitted.eye;
  const facing = fitted.facing ?? (rawTarget
    ? [rawTarget.x - rawEye[0], rawTarget.z - rawEye[2]]
    : [-cam[8], -cam[10]]);
  let fitMark = fitted;
  let xrCamLive = true;
  let closed = false;
  const controls = createXrControls({
    renderer,
    getInput,
    onFollowToggle: () => toggleXrFollow(rig),
    onAltitude: () => cycleXrAltitude(rig, rig.lastHead ?? rig.eye, rig.bounds),
    onPauseToggle: () => getInput()?.togglePlayPause?.(),
  });
  const rig = createXrRig(eye, {
    floor: (x, z) => renderer.groundHeight(x, z),
    clearance: 6,
    maxY: Math.max(rawEye[1], eye[1], renderer.camera.upperRadiusLimit ?? eye[1]),
    maxRange: renderer.camera.upperRadiusLimit ?? Math.hypot(rawEye[0], rawEye[2]),
  }, { facing });
  function applyXrFit(next) {
    fitMark = next;
    const a = renderer.xrFadeOpacity?.() ?? 0;
    // Mid-fade stays queued. Clear or fully black can take the landing.
    if (a > 0.02 && a < 0.95) {
      rig.pendingFit = next;
      return;
    }
    rig.pendingFit = null;
    jumpXrRig(rig, next.eye[0], next.eye[2], { y: next.eye[1], facing: next.facing });
  }
  function teardown() {
    if (closed) return;
    closed = true;
    xrCamLive = false;
    renderer.cameraController?.setPoseListener?.(null);
    controls.dispose();
    clearXrEye();
    renderer.releaseHeadsetCamera?.();
    paintXrButton(false);
    noteHelpControlsDevice('mouse');
    if (matchXr) matchXr = null;
  }
  renderer.cameraController?.setPoseListener?.(() => {
    if (!xrCamLive) return;
    const nextShot = renderer.cameraController?.cameraEye?.();
    if (!nextShot) return;
    const next = xrFitHead(nextShot.eye, nextShot.target, (x, z) => renderer.groundHeight(x, z));
    const prev = fitMark;
    const dx = next.eye[0] - prev.eye[0];
    const dy = next.eye[1] - prev.eye[1];
    const dz = next.eye[2] - prev.eye[2];
    let face = 0;
    if (prev.facing && next.facing) {
      face = prev.facing[0] * next.facing[0] + prev.facing[1] * next.facing[1];
    } else if (!prev.facing && !next.facing) face = 1;
    if (dx * dx + dy * dy + dz * dz < 1 && face > 0.999) return;
    applyXrFit(next);
  });
  let session;
  try {
    session = await enterXr(renderer.scene, {
      depthNear: 0.08,
      // Sky dome radius is 24000. A short far plane clips it to flat clear color.
      depthFar: renderer.camera.farPlane || 40000,
      onFrame: (ctx, frame, time) => {
        if (closed) return;
        if (rig.follow) {
          const at = holds?.selection?.();
          rig.followAt = at && Number.isFinite(at.x) && Number.isFinite(at.z) ? at : null;
        }
        stepXrRig(rig, ctx, frame, time);
        const pending = rig.pendingFit;
        const fade = renderer.xrFadeOpacity?.() ?? 0;
        if (pending && (fade >= 0.95 || fade <= 0.02)) {
          rig.pendingFit = null;
          jumpXrRig(rig, pending.eye[0], pending.eye[2], { y: pending.eye[1], facing: pending.facing });
        }
        controls.step(ctx);
      },
      onEnd: () => {
        teardown();
      },
    });
  } catch (err) {
    teardown();
    const detail = err instanceof Error ? err.message : String(err);
    if (/session configuration is not supported/i.test(detail)) {
      throw new Error(
        `OpenXR supports immersive-vr, but rejected the required WebGPU session feature `
        + `(XR=${xrApi}, XRGPUBinding=${xrGpuBinding}, WebGPU=${webGpu}): ${detail}`,
        { cause: err },
      );
    }
    throw err;
  }
  if (closed || !session) {
    teardown();
    return;
  }
  session.xrControls = controls;
  session.rig = rig;
  session.teardown = teardown;
  session.releaseCameraFit = () => {
    xrCamLive = false;
    renderer.cameraController?.setPoseListener?.(null);
  };
  matchXr = session;
  const veil = document.getElementById('boot-veil');
  if (veil) pushXrFade(veilOpacity(veil), 0);
  paintXrButton(true);
  armXrAutoAfterEnter();
  noteHelpControlsDevice('xr');
}

/**
 * @param {object} renderer
 * @param {() => object | null | undefined} getInput
 * @param {{ selection?: () => { x: number, z: number } | null }} [holds]
 */
function toggleMatchXr(renderer, getInput, holds) {
  if (!matchXr && xrFlight) return xrFlight;
  return runXrFlight(async () => {
    if (matchXr) {
      const ctx = matchXr;
      await stopMatchXr(renderer, ctx);
      return;
    }
    await startMatchXr(renderer, getInput, holds);
  });
}

/**
 * @param {object} renderer
 * @param {() => object | null | undefined} getInput
 * @param {{ selection?: () => { x: number, z: number } | null }} [holds]
 */
function ensureMatchXr(renderer, getInput, holds) {
  return runXrFlight(async () => {
    if (matchXr) return;
    await startMatchXr(renderer, getInput, holds);
  });
}

async function waitForXrSessionSupport(mode) {
  if (!globalThis.navigator?.xr) return false;

  const platform = `${navigator.userAgentData?.platform || navigator.platform || ''} ${navigator.userAgent || ''}`;
  const retryUntil = globalThis.aetherDesktop && /linux/i.test(platform)
    ? Date.now() + 12_000
    : Date.now();

  do {
    if (await isXrSessionSupported(mode)) return true;
    const remaining = retryUntil - Date.now();
    if (remaining <= 0) return false;
    await new Promise((resolve) => setTimeout(resolve, Math.min(500, remaining)));
  } while (true);
}

function isLinuxDesktopXrCandidate() {
  const platform = `${navigator.userAgentData?.platform || navigator.platform || ''} ${navigator.userAgent || ''}`;
  return !!globalThis.aetherDesktop && /linux/i.test(platform);
}

async function bootGame(canvas, bootCfg, { stress, animStress = 0, armyPerSide = 0, kothShard, solo = false }) {
  const bootGardenRef = new URLSearchParams(location.search).get('garden') || '';
  const linuxDesktopXr = isLinuxDesktopXrCandidate();
  if (linuxDesktopXr) enableXrCompatibleAdapter();
  const xrSupportPromise = linuxDesktopXr
    ? Promise.resolve(true)
    : waitForXrSessionSupport('immersive-vr');
  const skirmish = bootCfg.mode === 'skirmish';
  let kothLobbyUi = { refresh() {} };
  let lobbyUi = { refresh() {} };
  /** Replay roster click: play this owner's saved camera. Null when idle. */
  let replayCamOwner = null;
  let ladderUi = { refresh() {}, close() {}, requeue() {} };
  const queuedStory = [];
  let chatHud = {
    refresh() {},
    noteStory(lines) { if (Array.isArray(lines)) queuedStory.push(...lines); },
    clearStory() { queuedStory.length = 0; },
  };
  // GPU capacity is sized like a full KOTH match so the shard can still stomp us
  // into a live match. The skirmish backdrop otherwise boots like staging.
  const useNet = bootCfg.mode === 'koth' || bootCfg.mode === 'staging' || bootCfg.mode === 'sandbox' || skirmish;
  const army = bootCfg.armyPerSide ?? armyPerSide ?? 0;

  const session = new SimSession({
    localPlayerId: bootCfg.localPlayerId,
    humanPlayers: bootCfg.humanPlayers,
    aiPlayers: useKothAi(bootCfg, stress, animStress, solo),
    inputDelayTicks: useNet ? 1 : 0,
    role: bootCfg.role ?? 'player',
  });

  let garden = await loadGardenFromSearch(location.search);
  if (garden?.story || garden?.obj) {
    garden = prepareAdventureGarden(garden, {
      humanPlayers: bootCfg.humanPlayers ?? [bootCfg.localPlayerId ?? 0],
      seed: adventureDealSeed(bootCfg.seed ?? 0, garden.s ?? 0),
    });
  }
  if (garden) {
    const bootTeams = teamsFromGarden(garden);
    if (bootTeams) setTeamAssignments(bootTeams);
    setTeamNeutralPairs(garden.nr ?? garden.neutralTeams ?? null);
  }
  const simConfig = {
    seed: garden?.s ?? bootCfg.seed ?? SEED,
    stressPerSide: stress,
    animStressPerSide: animStress,
    armyPerSide: army,
    profileSim: new URLSearchParams(location.search).has('profileSim'),
    garden,
    mode: skirmish
      ? 'skirmish'
      : bootCfg.mode === 'staging' || bootCfg.mode === 'sandbox'
        ? 'staging'
        : bootCfg.mode === 'koth'
          ? 'koth'
          : 'legacy',
    activeSlots: bootCfg.activeSlots ?? [bootCfg.localPlayerId],
    // Skirmish backdrop: smaller Forge-style board with no KOTH center plinth.
    ...(skirmish ? { mapW: SKIRMISH_MAP_W, mapH: SKIRMISH_MAP_H, noCenterBlock: true } : {}),
  };

  const { count, agoras, buildings } = await session.start(simConfig);
  // The sim worker sizes its own field module; the main thread has a separate
  // copy, so mirror the active map dims here or worldToTile / building snap /
  // tile pathability all offset when the board isn't the default size.
  if (session.field) setActiveMapSize(session.field.width, session.field.height);
  if (kothShard) kothShard.attachSession(session);

  // Main-thread army size for KOTH GPU prealloc (worker has its own copy).
  setArmyPerSide(army);

  // rAF stops when the tab is hidden; lockstep still needs tick confirms.
  const onVisibility = () => session.setBackgroundPump(document.hidden);
  document.addEventListener('visibilitychange', onVisibility);
  if (document.hidden) session.setBackgroundPump(true);

  setStatusText('Waking the world…');

  // Seeds the saved tier from the GPU on first run only; no-op afterwards.
  await ensureShadowModeDefault();
  await ensureFxModeDefault();
  await ensureAaEnabledDefault();
  const bootShadowMode = resolveShadowMode();
  const bootFxMode = resolveFxMode();
  const bootAaEnabled = resolveAaEnabled();
  const bootLocalSkins = localSelectedSkins();
  const bootBuildingSkins = localSelectedBuildingSkins();
  setLocalHudSkins(bootLocalSkins);
  const xrSupported = await xrSupportPromise;
  if (xrSupported) enableXrCompatibleAdapter();
  const renderer = await createRenderer(canvas, count, {
    shadowQuality: shadowTier(bootShadowMode),
    fxMode: bootFxMode,
    fxQuality: fxTier(bootFxMode),
    msaaSamples: msaaSamples(bootAaEnabled),
    types: session.state.type,
    owners: session.state.owner,
    ownerSkins: bootCfg.localPlayerId >= 0
      ? { [bootCfg.localPlayerId]: bootLocalSkins }
      : {},
    localPlayerId: bootCfg.localPlayerId,
    buildingSkins: bootBuildingSkins,
    logoDecal: getLogoDecal(),
    tribeDecal: getTribeDecal(),
    decalOwnedPacks: localOwnedPacks(aetherSteam.ownedPacks()),
    ownerDecals: bootCfg.ownerDecals,
    decalSalt: simConfig.seed,
    decalAiPlayers: session.aiPlayers,
    gpuCapacity: useNet ? kothMaxEntities(army) : count,
    field: session.field,
    onAnimLoadProgress: animStress > 0
      ? (done, total) => setStatusText(
        done >= total
          ? `VAT ready - ${count} villagers`
          : `VAT shards ${done}/${total} for ${count} villagers…`,
      )
      : undefined,
  });
  renderer.setCount(count);
  applyGardenLighting(renderer, garden);
  const fog = createFogOfWar();
  /**
   * Set by dumpFrameProfile. Fog used to run on worker onCommit (outside rAF),
   * so the app callback ignored the hitch. Stamp is now once-per-frame after pump.
   */
  let frameProf = null;
  let fogStampDue = false;
  fog.reset(session.field);
  fog.stamp({
    world: session.state,
    buildings: livingBuildingList(session.buildings ?? buildings),
    agoras: session.agoras ?? agoras,
    frogVision: renderer.frogVisionSources?.(Date.now()),
    field: session.field,
    exposedOwners: session.koth?.exposed,
    localPlayerId: bootCfg.localPlayerId,
    shareVisionWith: shareVisionOwnersFromCfg(bootCfg),
    enabled:
      bootCfg.fog !== false &&
      (((bootCfg.role ?? 'player') === 'player' && bootCfg.localPlayerId >= 0) ||
        (bootCfg.role ?? 'player') === 'spectator'),
  });
  renderer.attachFogOfWar?.(fog);
  renderer.setVisionDraw?.((x, z, owner) => !fog.hidesHostile(owner, x, z));
  const hideUnitForSync = (_i, x, z, owner) => fog.hidesHostile(owner, x, z);
  {
    const shownA = fog.filterAgoras(agoras ?? session.agoras);
    const shownB = fog.filterBuildings(livingBuildingList(buildings ?? session.buildings));
    fog.commitDisplayLists(shownB, shownA);
    renderer.placeAgoras?.(shownA);
    renderer.placeBuildings?.(shownB);
  }
  // First paint ASAP - props/units/radials continue loading in the background.
  await renderer.start();
  rebuildRendererEntities(renderer, session, hideUnitForSync);
  setStatusText('');
  // Console: renderer.toggleShadows() / renderer.setShadowsEnabled(false)
  // pulseWindGust() at camera target, or pulseWindGust(x, z); setWindIntensity(k)
  window.renderer = renderer;
  window.session = session;
  window.fog = fog;
  window.pulseWindGust = (x, z) => {
    if (x == null || z == null) {
      const t = renderer.camera?.target;
      x = t?.[0] ?? 0;
      z = t?.[2] ?? 0;
    }
    emitWindPulse(x, z);
    return { x, z };
  };
  window.setWindIntensity = setWindIntensity;
  window.dumpPools = () => {
    const world = session.state;
    const pools = renderer.poolStats?.() ?? {};
    const proj = world.projectiles;
    const out = {
      unitsWorld: world.count,
      projectiles: {
        active: proj?.activeCount ?? 0,
        highWater: proj?.highWater ?? 0,
        capacity: 32768,
      },
      ...pools,
    };
    console.table(
      Object.fromEntries(
        Object.entries({
          units_mapped: out.units,
          particles: out.particles,
          trails: out.trails,
          frogs: out.frogs,
          lightning: out.lightning,
          groundFires: out.groundFires,
          projectiles: out.projectiles,
        }).filter(([, v]) => v),
      ),
    );
    if (out.units?.batches) {
      const hot = Object.entries(out.units.batches)
        .map(([k, v]) => ({ batch: k, ...v, fill: v.capacity ? +(v.active / v.capacity).toFixed(2) : 0 }))
        .filter((r) => r.active > 0 || r.capacity > 32)
        .sort((a, b) => b.active - a.active)
        .slice(0, 20);
      console.table(hot);
    }
    console.log('[dumpPools]', out);
    return out;
  };
  window.dumpSimProfile = () => {
    const ema = session.simTimingEma;
    const last = session.simTimingLast ?? session.simMetrics?.timing;
    if (!ema && !last) {
      console.warn('[dumpSimProfile] no timing yet - use ?profileSim=1 or setProfileSim(true)');
      return null;
    }
    const keys = new Set([
      ...Object.keys(ema ?? {}),
      ...Object.keys(last ?? {}),
    ]);
    const workerPhases = new Set(['tick', 'merge', 'ai', 'publish', 'response']);
    const rows = [...keys]
      .map((phase) => ({
        phase,
        scope:
          phase === 'tick'
            ? 'worker total'
            : phase === 'step'
              ? 'sim total'
              : workerPhases.has(phase)
                ? 'worker phase'
                : 'sim phase',
        emaMs: ema?.[phase] != null ? +ema[phase].toFixed(2) : null,
        lastMs: last?.[phase] != null ? +Number(last[phase]).toFixed(2) : null,
        pct: ema?.tick > 0 && ema?.[phase] != null
          ? +((ema[phase] / ema.tick) * 100).toFixed(1)
          : null,
      }))
      .sort((a, b) => (b.emaMs ?? b.lastMs ?? 0) - (a.emaMs ?? a.lastMs ?? 0));
    console.table(rows);
    const m = session.simMetrics;
    console.log('[dumpSimProfile]', {
      units: session.state?.count,
      tick: session.confirmedTick,
      emaTickMs: ema?.tick != null ? +ema.tick.toFixed(2) : null,
      budgetMs: 50,
      overBudget: ema?.tick != null ? ema.tick > 50 : null,
      note:
        'tick includes merge + AI + step + shared publish + response construction. step and sim-phase rows are nested inside tick; postMessage clone/delivery is outside worker timing.',
      counters: m
        ? {
            combatCandidates: m.combatCandidates,
            separationPairs: m.separationPairs,
            movingAvoidancePairs: m.movingAvoidancePairs,
            losAttempts: m.losAttempts,
            astarSearches: m.astarSearches,
            projectileActive: m.projectileActive,
          }
        : null,
    });
    return { rows, ema, last, metrics: m };
  };
  window.dumpFrameProfile = (frames = 40) => {
    frameProf = createFrameProfile(frames);
    renderer.setFrameCpuTimingEnabled?.(true);
    renderer.armGpuTiming?.();
    console.log(
      '[dumpFrameProfile] sampling',
      frameProf.left,
      'frames… then reporting p50/p95/p99',
    );
    return frameProf;
  };
  window.dumpRenderCost = () => {
    const cost = renderer.debugRenderCost?.();
    console.log('[dumpRenderCost]', cost);
    return cost;
  };
  window.setProfileSim = (enabled = true) => {
    session.client?.setProfileSim?.(enabled);
    console.log('[setProfileSim]', enabled ? 'on' : 'off', '- dumpSimProfile() after a few ticks');
  };
  function profAdd(phase, ms) {
    if (!frameProf || !Number.isFinite(ms)) return;
    addFrameProfileSample(frameProf, phase, ms);
    if (!frameProf.inFrame) frameProf.pendingOutside = (frameProf.pendingOutside ?? 0) + ms;
  }
  function finishFrameProf(t0) {
    if (!frameProf) return;
    const now = performance.now();
    const outside = frameProf.pendingOutside ?? 0;
    frameProf.pendingOutside = 0;
    addFrameProfileSample(frameProf, 'appTotal', now - t0);
    addFrameProfileSample(frameProf, 'appWithOutside', now - t0 + outside);
    const rendererCpu = renderer.frameCpuTiming?.();
    if (rendererCpu) {
      addFrameProfileSample(frameProf, 'rendererPreApp', rendererCpu.preAppMs);
      addFrameProfileSample(frameProf, 'rendererScenePrep', rendererCpu.scenePrepMs);
      addFrameProfileSample(frameProf, 'rendererShadow', rendererCpu.shadowMs);
      addFrameProfileSample(frameProf, 'rendererCelestial', rendererCpu.celestialMs);
      addFrameProfileSample(frameProf, 'rendererTerrain', rendererCpu.terrainMs);
      addFrameProfileSample(frameProf, 'terrainGlint', rendererCpu.terrainGlintMs);
      addFrameProfileSample(frameProf, 'terrainBackdrop', rendererCpu.terrainBackdropMs);
      addFrameProfileSample(frameProf, 'terrainScenery', rendererCpu.terrainSceneryMs);
      addFrameProfileSample(frameProf, 'sceneryAnimation', rendererCpu.sceneryAnimationMs);
      addFrameProfileSample(frameProf, 'sceneryLod', rendererCpu.sceneryLodMs);
      addFrameProfileSample(frameProf, 'sceneryHarvest', rendererCpu.sceneryHarvestMs);
      addFrameProfileSample(frameProf, 'sceneryShown', rendererCpu.sceneryShownMs);
      addFrameProfileSample(frameProf, 'terrainLod', rendererCpu.terrainLodMs);
      addFrameProfileSample(frameProf, 'terrainDoodads', rendererCpu.terrainDoodadsMs);
      addFrameProfileSample(frameProf, 'rendererFogLod', rendererCpu.fogLodMs);
      addFrameProfileSample(frameProf, 'rendererAmbientFx', rendererCpu.ambientFxMs);
      addFrameProfileSample(frameProf, 'rendererBuildingFx', rendererCpu.buildingFxMs);
      addFrameProfileSample(frameProf, 'rendererEmitFx', rendererCpu.emitFxMs);
      addFrameProfileSample(frameProf, 'rendererParticles', rendererCpu.particlesMs);
      addFrameProfileSample(frameProf, 'rendererAuraUpdate', rendererCpu.auraUpdateMs);
      addFrameProfileSample(frameProf, 'rendererWorldFx', rendererCpu.worldFxMs);
      addFrameProfileSample(frameProf, 'rendererVat', rendererCpu.vatMs);
      addFrameProfileSample(frameProf, 'rendererPostApp', rendererCpu.postAppMs);
      addFrameProfileSample(frameProf, 'beforeRenderHook', rendererCpu.hookTotalMs);
    }
    const gpu = renderer.gpuFrameMs?.();
    if (gpu > 0) addFrameProfileSample(frameProf, 'gpuFrame', gpu);
    frameProf.inFrame = false;
    frameProf.n++;
    frameProf.left--;
    if (frameProf.left > 0) return;
    const n = Math.max(1, frameProf.n);
    const rows = summarizeFrameProfile(frameProf);
    console.table(rows);
    console.log('[dumpFrameProfile]', {
      frames: n,
      fogStamps: frameProf.nFog,
      fps: fpsDisplay,
      note:
        'perFrameMs includes sparse work averaged across all sampled frames; mean/p50/p95/p99 are per occurrence. renderer*, terrain*, and scenery* detail rows are nested; renderer*/beforeRenderHook and gpuFrame describe the previous frame.',
    });
    renderer.setFrameCpuTimingEnabled?.(false);
    frameProf = null;
  }
  /**
   * GPU pixel-perfect pick (renderer.pickUnit) vs CPU ray-vs-sphere (renderer.rayPickSpheres)
   * latency + accuracy, sampled against currently on-screen units. Aim the camera at your
   * army first - needs live units in view to build sample points.
   * Flip USE_GPU_PICK in render/pickMode.js and hard-refresh before GPU samples.
   */
  window.dumpPickBench = async (trials = 60) => {
    const world = session.state;
    const rect = canvas.getBoundingClientRect();
    const { renderX, renderY, renderZ } = bufs;

    const candidates = [];
    const spheres = [];
    for (let i = 0; i < session.count; i++) {
      if (!world.alive[i]) continue;
      if (world.carriedBy && world.carriedBy[i] >= 0) continue;
      const def = getUnitDef(world.type[i]);
      spheres.push({
        id: i,
        x: renderX[i],
        y: renderY[i],
        z: renderZ[i],
        r: (def.pickRadius ?? 1.8) * namedScaleOf(world, i) * (renderer.unitZoomScale?.(def) ?? 1),
      });
      const p = renderer.worldToScreen(renderX[i], renderY[i], renderZ[i]);
      if (!p || p.x < 0 || p.y < 0 || p.x > rect.width || p.y > rect.height) continue;
      candidates.push({ id: i, clientX: rect.left + p.x, clientY: rect.top + p.y });
    }
    if (candidates.length === 0) {
      console.warn('[dumpPickBench] no on-screen units - aim the camera at your army first');
      return null;
    }

    const samples = [];
    for (let k = 0; k < trials; k++) samples.push(candidates[k % candidates.length]);

    function stats(ms) {
      const sorted = ms.slice().sort((a, b) => a - b);
      const sum = sorted.reduce((a, b) => a + b, 0);
      const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
      return {
        n: sorted.length,
        meanMs: +(sum / sorted.length).toFixed(3),
        medianMs: +pct(0.5).toFixed(3),
        p95Ms: +pct(0.95).toFixed(3),
        maxMs: +sorted[sorted.length - 1].toFixed(3),
        minMs: +sorted[0].toFixed(3),
      };
    }

    // Sequential (not pipelined) - isolates each round trip's true latency.
    const gpuTimes = [];
    let gpuHits = 0;
    for (const s of samples) {
      const t0 = performance.now();
      // eslint-disable-next-line no-await-in-loop
      const id = await renderer.pickUnit(s.clientX, s.clientY);
      gpuTimes.push(performance.now() - t0);
      if (id === s.id) gpuHits++;
    }

    const cpuTimes = [];
    let cpuHits = 0;
    for (const s of samples) {
      const t0 = performance.now();
      const id = renderer.rayPickSpheres(s.clientX, s.clientY, spheres);
      cpuTimes.push(performance.now() - t0);
      if (id === s.id) cpuHits++;
    }

    const gpuStats = stats(gpuTimes);
    const cpuStats = stats(cpuTimes);
    console.table({
      'GPU pixel-perfect (pickUnit)': { ...gpuStats, hitRate: `${gpuHits}/${samples.length}` },
      'CPU ray-vs-sphere (rayPickSpheres)': { ...cpuStats, hitRate: `${cpuHits}/${samples.length}` },
    });
    console.log(
      '[dumpPickBench] GPU/CPU mean speedup:',
      `${(gpuStats.meanMs / Math.max(cpuStats.meanMs, 1e-6)).toFixed(1)}x`,
      '· units in view:', candidates.length,
    );
    return {
      gpu: { ...gpuStats, hitRate: gpuHits / samples.length },
      cpu: { ...cpuStats, hitRate: cpuHits / samples.length },
      samples: samples.length,
      unitsInView: candidates.length,
    };
  };
  if (new URLSearchParams(location.search).get('tiles') === '1') {
    renderer.setTileGridVisible(true);
  }
  if (new URLSearchParams(location.search).get('hitboxes') === '1') {
    renderer.setPickHitboxesVisible?.(true);
  }
  // Applied after start() rather than at construction so receivers still
  // register with shadow sampling compiled in and B can re-enable them.
  if (bootShadowMode === 0) {
    renderer.setShadowsEnabled?.(false);
  }
  pushXrFade = (opacity, ms) => renderer.setXrFade?.(opacity, ms);
  requestMatchXr = () => ensureMatchXr(renderer, () => inputApi, xrHolds);
  paintXrAutoButton();
  /** Filled just before return so the menu callback can reach the live ctx. */
  const ctxRef = { current: null };
  let observerLobby = null;
  const sideMenu = setupMenu({
    renderer,
    onStartSoloAi: () => startSoloAiMatch(ctxRef.current),
    onStartUnitTester: () => startUnitTesterMatch(ctxRef.current),
    onStartStressful: () => startStressfulSituation(ctxRef.current),
    onOpenReplay: () => replayCtl.openFromMenu(),
    onPlayerColorChange: (hex) => {
      setLocalOwnerTint(localPlayerId, hex);
      updateColors();
      renderer.refreshOwnerTints?.();
      syncWorkRadiusRing();
    },
    onUnitSkinsChange: () => {
      applyOwnerPacksToRenderer(renderer, {}, localPlayerId);
      applyBuildingSkinsToRenderer(renderer);
    },
    onDecalsChange: () => {
      renderer.setOwnerDecal?.(localPlayerId, localDecalPicks());
    },
    xrSupported,
    getXrActive: () => !!matchXr,
    onToggleXr: () => toggleMatchXr(renderer, () => inputApi, xrHolds),
    getXrAuto: () => xrAutoOn,
    onToggleXrAuto: () => toggleXrAuto(),
    onTogglePause: () => togglePlayPause(),
    isPlayPaused,
    canTogglePause,
  });
  const liteExplorer = createLiteExplorerToggle({
    engine: renderer.engine,
    scene: renderer.scene,
    canvas,
  });
  let renderEntityCount = rebuildRendererEntities(renderer, session, hideUnitForSync);

  // Match sim SoA: fixed MAX_ENTITIES. Never realloc on spawn - selection/pose
  // state stays stable for the whole match; only live `count` moves.
  const CAP = MAX_ENTITIES;
  /** Mutable render buffers - frame loop reads this object, not closed-over copies. */
  const bufs = {
    selected: new Uint8Array(CAP),
    wasSelected: new Uint8Array(CAP),
    wasAlive: new Uint8Array(CAP),
    deathFade: new Float32Array(CAP),
    /** Shrink, balloon, or flee. See render/deathBehavior.js. */
    deathKind: new Uint8Array(CAP),
    deathDirX: new Float32Array(CAP),
    deathDirZ: new Float32Array(CAP),
    deathSeed: new Uint32Array(CAP),
    facingYaw: new Float32Array(CAP),
    selSpinYaw: new Float32Array(CAP),
    selSpinVel: new Float32Array(CAP),
    /** Last collar write - skip GPU dirty once spin settles and pose/tint hold. */
    ringX: new Float32Array(CAP),
    ringZ: new Float32Array(CAP),
    ringSize: new Float32Array(CAP),
    ringTint: new Uint8Array(CAP),
    colors: new Float32Array(CAP * 4),
    renderX: new Float32Array(CAP),
    renderY: new Float32Array(CAP),
    renderZ: new Float32Array(CAP),
    /** Last matrix write - skip rewrite when pose is unchanged. */
    poseX: new Float32Array(CAP),
    poseZ: new Float32Array(CAP),
    poseYaw: new Float32Array(CAP),
    poseSize: new Float32Array(CAP),
    poseLoft: new Float32Array(CAP),
    poseMoving: new Uint8Array(CAP),
    poseCarrying: new Uint8Array(CAP),
    poseChopping: new Uint8Array(CAP),
    poseAttacking: new Uint8Array(CAP),
    /** Quantized walk-cycle rate (0.05 steps) so slow strolls refresh VAT fps. */
    poseWalkQ: new Uint8Array(CAP),
    poseValid: new Uint8Array(CAP),
    /** Cached terrain height for unchanged xz. */
    cacheGx: new Float32Array(CAP),
    cacheGz: new Float32Array(CAP),
    cacheGy: new Float32Array(CAP),
    /** Deferred health chips: [x, z, lift, ratio] × N (selected first at flush). */
    hbSelected: new Float32Array(CAP * 4),
    hbHurt: new Float32Array(CAP * 4),
    hbSelectedOwner: new Int32Array(CAP),
    hbHurtOwner: new Int32Array(CAP),
    hbSelectedHp: new Int32Array(CAP),
    hbHurtHp: new Int32Array(CAP),
    hbSelectedMana: new Int8Array(CAP),
    hbHurtMana: new Int8Array(CAP),
    hbSelectedSeats: new Int8Array(CAP),
    hbHurtSeats: new Int8Array(CAP),
    /** Passenger deck packing for carried units. */
    passengerSlot: new Int32Array(CAP),
    passengerTotalOf: new Int32Array(CAP),
    passengerNextSlot: new Int32Array(CAP),
    /** Overlay LOD: spin allow mask + selected-then-nearest health-bar pick. */
    overlaySpinAllow: new Uint8Array(CAP),
    overlayBarIds: new Int32Array(CAP),
    overlayBarD2: new Float32Array(CAP),
    overlayBarAllow: new Uint8Array(CAP),
    fogHidden: new Uint8Array(CAP),
    drawable: new Uint8Array(CAP),
    /** Type last assigned to a GPU batch. A promotion must remap, not just rescale. */
    drawnType: new Uint8Array(CAP),
  };
  /** Reused holy-shield slots - one object per pool entry, not per frame. */
  const shieldSlots = Array.from({ length: OVERLAY_MAX_SHIELDS }, () => ({
    x: 0, y: 0, z: 0, r: 0,
  }));
  bufs.wasAlive.fill(1);
  if (session.state?.type && session.count > 0) {
    bufs.drawnType.set(session.state.type.subarray(0, session.count));
  }
  bufs.cacheGx.fill(NaN);
  bufs.cacheGz.fill(NaN);
  bufs.cacheGy.fill(NaN);
  bufs.ringX.fill(NaN);
  bufs.ringZ.fill(NaN);

  let fpsDisplay = 0;
  let fpsAcc = 0;
  let fpsFrames = 0;
  let localPlayerId = bootCfg.localPlayerId;
  applyOwnerTintsFromCfg(renderer, bootCfg, localPlayerId);
  let matchMeta = { mode: bootCfg.mode, matchId: bootCfg.matchId };
  let matchOverShown = false;
  let lastRenderDebugAt = 0;

  // Scenario override - loading-screen / unit-tester share vision with the AI.
  // `fog: false` / ?fog=0 still disables the overlay entirely.
  let fogUserEnabled = bootCfg.fog !== false;
  /** Every forge faction. Enemy drops the local seat. */
  const REVEAL_ALL_OWNERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  /** Owners shared by config (teammates / spectate). Cinematics layer on top. */
  let baseShareVisionWith = shareVisionOwnersFromCfg(bootCfg);
  /** Temporary cinematic reveal: null, 'all', or a list of owner ids. */
  let cinematicReveal = null;
  let fogShareVisionWith = baseShareVisionWith;
  /** Player id whose fog is currently stamped, or null for the spectator union. */
  let appliedFogFollow = null;
  /** After a combat wipe, stamp no sources so the visited veil can finish decaying. */
  let fogDecayOnly = false;
  function fogActive() {
    if (!fogUserEnabled) return false;
    if (session.role === 'spectator') return true;
    return session.role === 'player' && localPlayerId >= 0;
  }
  function setFogEnabled(v) {
    fogUserEnabled = !!v;
    if (session.resetting || liveConfigQuietFog) return;
    stampFog();
    refreshFoggedProps();
  }
  function applyEffectiveShareVision(opts) {
    let eff = baseShareVisionWith;
    if (cinematicReveal === 'all') {
      eff = REVEAL_ALL_OWNERS;
    } else if (Array.isArray(cinematicReveal) && cinematicReveal.length) {
      eff = [...new Set([...baseShareVisionWith, ...cinematicReveal])];
    }
    fogShareVisionWith = eff;
    if (session.resetting || liveConfigQuietFog) return;
    stampFog({ settleSeen: opts?.settleSeen === true });
    refreshFoggedProps();
  }
  function setShareVisionWith(owners) {
    baseShareVisionWith = Array.isArray(owners) ? owners.map((id) => id | 0) : [];
    applyEffectiveShareVision();
  }
  function setFogDecayOnly(on) {
    const next = !!on;
    if (fogDecayOnly === next) return;
    fogDecayOnly = next;
    if (session.resetting || liveConfigQuietFog) return;
    stampFog();
    refreshFoggedProps();
  }
  function ownersForReveal(spec) {
    if (spec === 'all') return REVEAL_ALL_OWNERS;
    if (spec === 'enemy' || (Array.isArray(spec) && spec.length === 1 && (spec[0] | 0) === 4)) {
      const me = localPlayerId | 0;
      return REVEAL_ALL_OWNERS.filter((id) => id !== me);
    }
    if (Array.isArray(spec)) return spec.map((id) => id | 0);
    return null;
  }
  /** Story reveal: null, 'all', 'enemy', or a list of owner ids. */
  function setCinematicReveal(spec) {
    const owners = ownersForReveal(spec);
    const next = owners && owners.length ? owners : null;
    const dropping = !!(cinematicReveal && cinematicReveal.length) && !next;
    if (dropping) refreshFoggedProps();
    cinematicReveal = next;
    applyEffectiveShareVision(dropping ? { settleSeen: true } : undefined);
  }

  const sceneryFogAt = (x, z) => fog.fogFactorAt(x, z);
  let sceneryFogOn = null;
  /** >0 while a field swap is building the next board off-screen. */
  let fieldSwapDepth = 0;
  function cameraFollowOwner() {
    if (session.watchingReplay && replayCamOwner != null) return replayCamOwner | 0;
    const live = viewFollow?.ownerTarget?.();
    if (live == null) return null;
    if (session.role === 'spectator' || (localPlayerId | 0) < 0) return live | 0;
    return null;
  }

  function stampFog(opts) {
    // Don't upload the incoming veil into the outgoing overlay mid-swap.
    if ((liveConfigQuietFog || fieldSwapDepth) && !opts?.force) return;
    const follow = cameraFollowOwner();
    const entering = appliedFogFollow == null && follow != null;
    const leaving = appliedFogFollow != null && follow == null;
    if (entering) fog.rememberExplored?.();
    appliedFogFollow = follow;
    const view = spectatorFollowFog({
      localPlayerId,
      shareVisionWith: fogShareVisionWith,
      followOwner: follow,
      observing: session.role === 'spectator' || (localPlayerId | 0) < 0,
    });
    const t0 = frameProf ? performance.now() : 0;
    try {
      fog.stamp({
        world: fogDecayOnly ? null : session.state,
        buildings: fogDecayOnly ? [] : livingBuildingList(session.buildings),
        agoras: fogDecayOnly ? [] : session.agoras,
        frogVision: fogDecayOnly ? [] : renderer.frogVisionSources?.(Date.now()),
        exposedOwners: fogDecayOnly ? null : session.koth?.exposed,
        field: session.field,
        localPlayerId: view.localPlayerId,
        shareVisionWith: view.shareVisionWith,
        enabled: fogActive(),
        restoreExplored: Boolean(opts?.restoreExplored || leaving),
        settleSeen: opts?.settleSeen === true,
      });
    } catch (err) {
      console.warn('[fog] stamp failed', err);
      return;
    }
    if (entering || leaving) refreshFoggedProps();
    const t1 = frameProf ? performance.now() : 0;
    // Recolor trees/rocks before syncOverlay - that upload clears the dirty list
    // and marks the overlay painted.
    const on = fog.isEnabled();
    if (on !== sceneryFogOn || (on && fog.overlayNeedsFullPaint?.())) {
      sceneryFogOn = on;
      renderer.applySceneryFog?.(on ? sceneryFogAt : null);
    } else if (on) {
      renderer.applySceneryFogTiles?.(fog.forEachDirtyTile);
    }
    const t2 = frameProf ? performance.now() : 0;
    try {
      fog.syncOverlay();
    } catch (err) {
      console.warn('[fog] overlay upload failed', err);
    }
    const t3 = frameProf ? performance.now() : 0;
    if (frameProf) {
      profAdd('fogStamp', t1 - t0);
      profAdd('fogScenery', t2 - t1);
      profAdd('fogUpload', t3 - t2);
      frameProf.nFog = (frameProf.nFog ?? 0) + 1;
    }
  }

  function stampFogIfDue() {
    if (!fogStampDue) return;
    fogStampDue = false;
    stampFog();
  }

  /**
   * Sim entity ids are never recycled, so a corpse holds its slot for the rest of the
   * match. Once its fade is done it is drawn as a zero-scale instance - invisible, but
   * still vertex work in the color pass and again in every shadow cascade.
   *
   * Must stay a function of `alive` alone (which never flips back on within a match):
   * the renderer silently skips writes for retired entities, so folding in something
   * reversible like fog would leave a unit unrendered until the next rebuild.
   */
  function drawableEntities() {
    const { drawable, deathFade } = bufs;
    const world = session.state;
    const n = session.count;
    for (let i = 0; i < n; i++) drawable[i] = world.alive[i] || deathFade[i] > 0 ? 1 : 0;
    return drawable;
  }

  function unitTypesChanged() {
    const types = session.state?.type;
    const n = session.count | 0;
    if (!types) return false;
    const drawn = bufs.drawnType;
    for (let i = 0; i < n; i++) {
      if (drawn[i] !== types[i]) return true;
    }
    return false;
  }

  function noteDrawnTypes() {
    const types = session.state?.type;
    const n = session.count | 0;
    if (!types || n <= 0) return;
    bufs.drawnType.set(types.subarray(0, n));
  }

  function syncDrawnEntities() {
    const n = rebuildRendererEntities(renderer, session, hideUnitForSync, drawableEntities());
    bufs.poseValid.fill(0);
    noteDrawnTypes();
    return n;
  }

  function livingBuildingList(list) {
    if (!list) return list;
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || (b.hp != null && (b.hp | 0) <= 0)) continue;
      b.simIndex = i;
      out.push(b);
    }
    return out;
  }

  function placeFoggedProps(buildingList = session.buildings, agoraList = session.agoras) {
    const shownB = fog.filterBuildings(livingBuildingList(buildingList));
    const shownA = fog.filterAgoras(agoraList);
    fog.commitDisplayLists(shownB, shownA);
    renderer.placeAgoras?.(shownA);
    void renderer.placeBuildings?.(shownB);
  }

  function refreshFoggedProps() {
    const shownB = fog.filterBuildings(livingBuildingList(session.buildings));
    const shownA = fog.filterAgoras(session.agoras);
    if (!fog.commitDisplayLists(shownB, shownA)) return;
    renderer.placeAgoras?.(shownA);
    void renderer.placeBuildings?.(shownB);
  }

  let agoraOwnerPaintSig = '';
  function syncAgoraOwnerPaint() {
    const list = session.agoras;
    let sig = '';
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        sig += `${a.owner}:${a.founder ?? a.owner}:${a.capturer}:${a.phase}:${a.progress}:${a.tug}:${a.rite ?? 0}|`;
      }
    }
    if (sig === agoraOwnerPaintSig) return;
    agoraOwnerPaintSig = sig;
    renderer.placeAgoras?.(fog.filterAgoras(list));
  }

  /** Opacity for a unit that is already dead. Full size until a behavior's fade. */
  function visualDeathAlpha(i) {
    const fade = bufs.deathFade[i];
    if (!(fade > 0)) return 0;
    const u = 1 - fade;
    const kind = bufs.deathKind[i];
    if (kind === DEATH_KIND.BALLOON || kind === DEATH_KIND.BALLOON_POP) {
      return sampleBalloon(u, bufs.deathSeed[i], kind === DEATH_KIND.BALLOON_POP).alpha;
    }
    if (kind === DEATH_KIND.FLEE) return sampleFlee(u, bufs.deathDirX[i], bufs.deathDirZ[i], bufs.deathSeed[i]).alpha;
    return fade;
  }

  const updateColors = () => {
    const world = session.state;
    const { deathFade, colors } = bufs;
    for (let i = 0; i < session.count; i++) {
      const fade = deathFade[i];
      if (!world.alive[i] && fade <= 0) {
        colors[i * 4 + 3] = 0;
        continue;
      }
      // TeamColor parts read this as a solid owner swatch; other parts stay white.
      // Encode so the mesh grade displays the same hex as the name and health bar.
      const c = sceneTeamRgb(ownerTint(world.owner[i]));
      const alpha = world.alive[i] ? 1 : visualDeathAlpha(i);
      colors[i * 4] = c[0];
      colors[i * 4 + 1] = c[1];
      colors[i * 4 + 2] = c[2];
      colors[i * 4 + 3] = alpha;
    }
    renderer.setColors(colors);
    paintStatus();
  };

  function resetTableClient() {
    matchOverShown = false;
    clearMatchScore({ keepReplay: session.watchingReplay });
    releaseSpaceFollow();
    applyPlacingType(null);
    endRallyPlacement();
    closeRadial();
    selectedBuildings = [];
    lastAgoraIndex = -1;
    lastAgoraHotkeyTap = null;
    ghostPathTileKey = -1;
    ghostPathPoints = null;
    agoraOwnerPaintSig = '';
    sceneryFogOn = null;
    inputApi?.clearSelection?.();
    inputApi?.clearControlGroups?.();
    renderer.clearSelectionRings?.();
    renderer.setSelectionGroups?.([]);
    syncBuildingHighlight(null);
    renderer.setWorkRadiusRing?.(null);
    renderer.setBuildingGhost?.(null);
    renderer.setRallyGhost?.(null);
    renderer.placeRallyFlags?.([]);
    renderer.setObjectiveRings?.(null);
    bufs.selected.fill(0);
    bufs.wasSelected.fill(0);
    bufs.wasAlive.fill(1);
    bufs.deathFade.fill(0);
    bufs.deathKind.fill(0);
    bufs.deathDirX.fill(0);
    bufs.deathDirZ.fill(0);
    bufs.deathSeed.fill(0);
    // A rebuild is not a fresh death. Corpses already on the table stay gone
    // instead of replaying a balloon or a sprint.
    const aliveNow = session.state?.alive;
    const nNow = (session.state?.count ?? session.count) | 0;
    if (aliveNow) {
      for (let i = 0; i < nNow; i++) bufs.wasAlive[i] = aliveNow[i] ? 1 : 0;
    }
    session.takePendingDeathNotes?.();
    bufs.facingYaw.fill(0);
    bufs.selSpinYaw.fill(0);
    bufs.selSpinVel.fill(0);
    bufs.poseValid.fill(0);
    bufs.cacheGx.fill(NaN);
    bufs.cacheGz.fill(NaN);
    bufs.cacheGy.fill(NaN);
    bufs.ringX.fill(NaN);
    bufs.ringZ.fill(NaN);
    bufs.ringSize.fill(0);
    bufs.ringTint.fill(0);
    bufs.fogHidden.fill(0);
  }

  session.onWorldRebuilt = async (entityCount) => {
    if (session._pendingWorldGen != null && session._pendingWorldGen !== liveConfigGeneration) return;
    // Hold the outgoing picture until the next board is ready to draw.
    fieldSwapDepth++;
    try {
      if (session.field) await renderer.setField?.(session.field);
      // Map dims may change across a rebuild (skirmish ↔ koth) - mirror them before
      // any main-thread tile math (fog, snap, pathability) runs.
      if (session.field) setActiveMapSize(session.field.width, session.field.height);
      renderer.setCount(entityCount);
      renderer.clearProjectiles?.();
      renderer.clearParticles?.();
      resetTableClient();
      // Stamp only after setField rebuilds the overlay - uploading a 208-tile
      // 1v1 veil into the outgoing stress texture is what made the swap look insane.
      stampFog({ force: true });
      renderEntityCount = syncDrawnEntities();
      placeFoggedProps();
      syncRallyFlagMarkers();
      sceneryFogOn = null;
      if (fog.isEnabled()) {
        sceneryFogOn = true;
        renderer.applySceneryFog?.(sceneryFogAt);
      }
      updateColors();
    } finally {
      fieldSwapDepth--;
    }
  };

  session.onDoorsChanged = (broken) => {
    renderer.breakCurtainDoors?.(broken);
    renderer.refreshTileGrid?.();
  };

  session.onBuildingsChanged = (list) => {
    markHudDirty(HUD_RESOURCES);
    if (session.field) {
      applySerializedBuildingOccupancy(session.field, list);
      applySerializedAgoraOccupancy(session.field, session.agoras);
      renderer.refreshTileGrid?.();
    }
    const shownB = fog.filterBuildings(livingBuildingList(list));
    const shownA = fog.filterAgoras(session.agoras);
    fog.commitDisplayLists(shownB, shownA);
    renderer.placeAgoras?.(shownA);
    agoraOwnerPaintSig = '';
    renderer.placeBuildings?.(shownB);
    syncBuildingHighlight(selectedBuildings.length ? selectedBuildings : null);
    syncRallyFlagMarkers(list);
    syncRadialMenuGate();
    if (actionBuildingIndex >= 0) {
      const live = liveActionIndices(list);
      if (!live.length) closeRadial();
      else if (
        !live.includes(actionBuildingIndex) ||
        actionMenuKeyFrom(live, list) !== actionMenuKey
      ) {
        const primary = live.includes(actionBuildingIndex)
          ? actionBuildingIndex
          : live[0];
        openActionRadialForBuilding(primary, live);
      }
    }
  };

  function ownerTechBits(owner = localPlayerId) {
    return session.tech?.[owner | 0] | 0;
  }

  function ownerHasDrayage(owner) {
    return (ownerTechBits(owner) & TECH.DRAYAGE) !== 0;
  }

  /** @returns {string[]} */
  function researchedUpgradeIdsFor(owner = localPlayerId) {
    const bits = ownerTechBits(owner);
    /** @type {string[]} */
    const ids = [];
    for (const [id, bit] of Object.entries(TECH_BY_ID)) {
      if (bits & bit) ids.push(id);
    }
    return ids;
  }

  function syncActionRadialResearch() {
    if (!renderer.isActionRadialOpen?.()) return;
    renderer.setActionRadialResearched?.(researchedUpgradeIdsFor(localPlayerId));
  }

  const HUD_CLOCK = 1;
  const HUD_POP = 2;
  const HUD_SIDE = 4;
  const HUD_RESOURCES = 8;
  const HUD_ALL = HUD_CLOCK | HUD_POP | HUD_SIDE | HUD_RESOURCES;
  let hudDirty = HUD_ALL;
  let lastHudClockBucket = -1;

  function markHudDirty(bits = HUD_ALL) {
    hudDirty |= bits;
  }

  function paintStatusClock() {
    const timeEl = document.getElementById('status-time');
    if (!timeEl) return;
    const clockTick = session.replayClockTick != null ? session.replayClockTick : session.confirmedTick;
    const clock = formatHudMatchClock(matchSecondsFromTick(clockTick));
    if (timeEl.textContent !== clock) timeEl.textContent = clock;
  }

  function paintStatusPop() {
    const el = document.getElementById('status-pop');
    if (!el) return;
    const observing = session.role === 'spectator' || localPlayerId < 0;
    const next = observing ? '' : formatGameNumber(livingByOwner(session.state, localPlayerId));
    if (el.textContent !== next) el.textContent = next;
  }

  function paintStatusSide() {
    const sideEl = document.getElementById('status-side');
    if (!sideEl) return;
    const bits = [];
    if (fpsDisplay > 0) bits.push(`${fpsDisplay}ƒ`);
    const rtt = kothShard?.getRttMs?.();
    if (rtt != null) bits.push(`${rtt}∾`);
    const next = bits.join(' ');
    if (sideEl.textContent !== next) sideEl.textContent = next;
  }

  let menuPauseShown = null;
  function paintPlayPaused() {
    const el = document.getElementById('sim-paused');
    if (!el) return;
    if (session.playPaused && !session.pauseLockstep) session.playPaused = false;
    const over = matchOverShown || session.kothMatchOver;
    const show = Boolean(session.playPaused)
      && !session.watchingReplay
      && !session.replayingCatchUp
      && !over;
    if (el.hidden !== !show) el.hidden = !show;
    const paused = isPlayPaused();
    if (paused !== menuPauseShown) {
      menuPauseShown = paused;
      sideMenu.paintPause?.();
    }
  }

  function paintStatus() {
    paintStatusClock();
    paintStatusPop();
    paintStatusSide();
    kothLobbyUi.refresh();
    lobbyUi.refresh();
    chatHud.refresh();
    paintResources();
    paintPlayPaused();
    paintXrMode();
    hudDirty = 0;
  }

  function paintDirtyHud() {
    const dirty = hudDirty;
    if (!dirty) return;
    hudDirty = 0;
    if (dirty & HUD_CLOCK) paintStatusClock();
    if (dirty & HUD_POP) paintStatusPop();
    if (dirty & HUD_SIDE) paintStatusSide();
    if (dirty & HUD_RESOURCES) paintResources();
  }

  const resourceBank = createResourceBank();
  resourceBank.mount().catch((err) => {
    console.warn('resource bank icons failed', err);
  });
  const observerData = createObserverData();
  observerData.mount().then(() => paintResources()).catch((err) => {
    console.warn('observer data failed', err);
  });

  /**
   * Lobby seats name the match they are playing. A waiting room shares owner
   * indexes with the menu AI, so those seats must not relabel that sheet.
   */
  function rosterNamesNow() {
    const state = observerLobby?.getState?.();
    return sheetOwnerNames({
      started: matchRosterNames,
      seats: state?.phase === 'playing' ? state.seats : null,
      replay: session.watchingReplay ? replayCtl.ownerNames?.() : null,
    });
  }

  function formatResourceBank(r) {
    return `Wood ${formatGameNumber(r.wood)}  ·  Stone ${formatGameNumber(r.stone)}  ·  Mineral ${formatGameNumber(r.mineral)}  ·  Food ${formatGameNumber(r.food)}`;
  }

  function paintResources() {
    const rEl = document.getElementById('resources');
    if (!rEl) return;
    const localBank = ownerResourcesFrom(session.resources, localPlayerId);
    const observing = session.role === 'spectator' || localPlayerId < 0;
    const sheetOwners = observerSheetOwners({
      observing,
      localId: localPlayerId,
      session,
      // Cinematic team-vision is fog only. Feeding it here listed every
      // empty army on the spectator sheet (all 16 seats in VR).
      shareWith: baseShareVisionWith,
    });
    const showSheet = sheetOwners.length > 0;
    const hillPresence = matchMeta.mode === 'koth' ? kothShard?.getLobbyPresence?.() : null;
    const namesOnly = Boolean(
      hillPresence && !observing && !hillPresence.browsing && hillPresence.role === 'player',
    );
    const roster = namesOnly ? kothNameRoster(hillPresence, session.koth) : null;
    const showIcons = resourceBank.ready && !observing;
    if (showIcons) {
      resourceBank.paint({
        bank: localBank,
        buildings: session.buildings,
        owner: localPlayerId,
        koth: session.koth,
      });
    } else {
      resourceBank.paint({
        hidden: true,
        bank: localBank,
        buildings: session.buildings,
        owner: localPlayerId,
        koth: session.koth,
      });
    }
    const lobbyNames = rosterNamesNow();
    observerData.paint({
      hidden: namesOnly ? roster.owners.length === 0 : !showSheet,
      namesOnly,
      resources: session.resources,
      buildings: session.buildings,
      agoras: session.agoras,
      world: session.state,
      owners: namesOnly ? roster.owners : sheetOwners,
      names: namesOnly ? { ...lobbyNames, ...roster.names } : lobbyNames,
      computers: session.aiPlayers,
      kingOwner: shownKing(session.koth),
    });
    if (!session.watchingReplay && replayCamOwner != null) {
      replayCamOwner = null;
      stampFog();
    }
    observerData.setFollowTarget?.({
      owner: session.watchingReplay ? replayCamOwner : (viewFollow?.ownerTarget?.() ?? null),
      enabled: observing && showSheet,
    });
    // Observer sheet owns other-army banks. The old bottom dump is gone
    // whenever the sheet is up (shared-vision AI / spectator).
    let next = '';
    if (!showSheet && !observing && !showIcons) {
      next = formatResourceBank(localBank);
    }
    if (rEl.textContent !== next) rEl.textContent = next;
  }

  function ownedBuildingTypesFor(owner = localPlayerId) {
    return ownedFinishedBuildingTypes(session.buildings, owner);
  }

  function syncRadialMenuGate() {
    renderer.setRadialMenuGate?.({
      bank: ownerResourcesFrom(session.resources, localPlayerId),
      ownedTypes: ownedBuildingTypesFor(localPlayerId),
    });
  }

  function buildingCollarPos(b) {
    if (!b) return null;
    const fp = BUILDING_FOOTPRINTS[b.type];
    const size = fp && fp.w <= 2 ? 's' : 'm';
    return { x: b.x, z: b.z, size, mul: bodyScaleMul(b.scale) };
  }

  function ringSlotKey(x, z) {
    return `${Math.round(x * 2)}:${Math.round(z * 2)}`;
  }

  /**
   * @param {{ x: number, z: number, size?: string, progress?: number }[]} positions
   * @param {Set<string>} seen
   * @param {{ x: number, z: number, size?: string, progress?: number } | null} pos
   */
  function pushStructureRing(positions, seen, pos) {
    if (!pos) return;
    const key = ringSlotKey(pos.x, pos.z);
    if (seen.has(key)) return;
    seen.add(key);
    positions.push(pos);
  }

  /** Unfinished sites keep a collar and light another chip as work lands. */
  function appendConstructionRings(positions, seen) {
    const list = fog.filterBuildings(livingBuildingList(session.buildings));
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || b.built !== 0) continue;
      const fill = constructionRingFill(b.buildProgress, b.buildTime);
      if (!(fill > 0)) continue;
      const pos = buildingCollarPos(b);
      if (!pos) continue;
      pos.progress = fill;
      pushStructureRing(positions, seen, pos);
    }
  }

  /**
   * While ghost-placing a silo: attach-range rings on every live source
   * (camp / mine / farm / well), plus a matching ring on the ghost. Buildings the
   * ghost can attach to get a collar and a draped link.
   */
  function syncSiloPlacePreview() {
    const buildings = session.buildings;
    const owner = localPlayerId;
    const reach = siloAttachRangeF(session, owner);
    const sources = liveSiloSources(buildings, owner);
    const rings = [];
    for (let i = 0; i < sources.length; i++) {
      const b = sources[i];
      rings.push({
        x: b.x,
        z: b.z,
        radius: reach,
        owner,
        rimKey: rimKeyForBuildingType(b.type),
      });
    }
    const gx = placingGhostX;
    const gz = placingGhostZ;
    if (gx != null && gz != null) {
      const attached = sourcesAttachableAt(buildings, owner, gx, gz, 'world', session);
      const ghostRim = sharedRimKey(attached.map((src) => rimKeyForBuildingType(src.type)));
      rings.push({ x: gx, z: gz, radius: reach, owner, rimKey: ghostRim });
      const collars = [];
      const seen = new Set();
      appendConstructionRings(collars, seen);
      const links = [];
      for (let i = 0; i < attached.length; i++) {
        const src = attached[i];
        const pos = buildingCollarPos(src);
        if (pos) pushStructureRing(collars, seen, pos);
        links.push({
          x0: gx,
          z0: gz,
          x1: src.x,
          z1: src.z,
          rimKey: rimKeyForBuildingType(src.type),
        });
      }
      renderer.setBuildingSelectionHighlight?.(collars.length ? collars : null);
      renderer.setWorkRadiusRing?.(rings.length ? rings : null, links);
    } else {
      const collars = [];
      appendConstructionRings(collars, new Set());
      renderer.setBuildingSelectionHighlight?.(collars.length ? collars : null);
      renderer.setWorkRadiusRing?.(rings.length ? rings : null);
    }
  }

  /**
   * Ground rings showing gather reach for every drop-off of the selected type
   * (same owner), plus a matching extra circle on each attached silo.
   * Selecting an attached silo shows its source type's rings.
   */
  function syncWorkRadiusRing() {
    if (placingType === 'silo') {
      syncSiloPlacePreview();
      return;
    }
    const buildings = session.buildings;
    const keys = new Set();
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      if (sel.kind !== 'building') continue;
      const b = buildings?.[sel.index];
      if (!b || (b.owner | 0) !== localPlayerId) continue;
      if (b.built === 0) continue;
      if (DROP_OFF_TYPES.has(b.type)) {
        keys.add(`${b.owner}:${b.type}`);
        continue;
      }
      if (b.type === 'silo') {
        const sources = sourcesAttachedToSilo(buildings, b, 'world', session);
        for (let s = 0; s < sources.length; s++) {
          if (!DROP_OFF_TYPES.has(sources[s].type)) continue;
          keys.add(`${b.owner}:${sources[s].type}`);
        }
      }
    }
    if (keys.size === 0) {
      renderer.setWorkRadiusRing?.(null);
      return;
    }
    const st = session.state;
    const rings = [];
    for (let i = 0; i < (buildings?.length ?? 0); i++) {
      const b = buildings[i];
      if (!b || b.built === 0 || !keys.has(`${b.owner}:${b.type}`)) continue;
      const radius = campWorkRadiusWorld(st, b, buildings, session.field);
      const rimKey = rimKeyForBuildingType(b.type);
      rings.push({ x: b.x, z: b.z, radius: workRadiusRingWorld(radius), owner: b.owner, rimKey });
      const silos = silosAttachedTo(buildings, b, 'world', session);
      for (let s = 0; s < silos.length; s++) {
        rings.push({
          x: silos[s].x,
          z: silos[s].z,
          radius: workRadiusRingWorld(siloWorkRadiusWorld(radius)),
          owner: b.owner,
          rimKey,
        });
      }
    }
    renderer.setWorkRadiusRing?.(rings);
  }

  updateColors();

  /** @type {string | null} */
  let placingType = null;
  /** Snapshot of the agora-found crew, sent on PLACE_BUILDING. */
  /** @type {number[] | null} */
  let comboPlaceEntities = null;
  /** Last snapped ghost world pos so bank changes can retint without a mouse move. */
  /** @type {number | null} */
  let placingGhostX = null;
  /** @type {number | null} */
  let placingGhostZ = null;
  /** Fixed-point snap kept while a 2×2 ghost is held on its footprint. */
  /** @type {number | null} */
  let placingSnapX = null;
  /** @type {number | null} */
  let placingSnapZ = null;
  let placingGhostValid = true;
  /** A refused stamp. Nothing draws a confirm mark from this. */
  let placementParked = false;
  /** True while setting a production building's train rally with the flag cursor. */
  let placingRally = false;
  /**
   * Second select of a production building. Ground clicks plant the rally.
   * A ghost flag stands in when no point is planted yet.
   */
  let buildingWaypointPreview = false;
  /** @type {{ kind: 'agora' | 'building', index: number }[]} */
  let selectedBuildings = [];
  /** Space toggled: camera chases the current selection until pan or Space again. */
  let spaceFollowHeld = false;
  /** Cleared when a pan drops follow. Selection changes and Space re-arm it. */
  let selectionFollowArmed = true;

  function selectionFollowPoint() {
    return selectionCentroidXZ({
      count: session.count,
      selected: bufs.selected,
      alive: session.state?.alive,
      renderX: bufs.renderX,
      renderZ: bufs.renderZ,
      selectedBuildings,
      buildings: session.buildings,
      agoras: session.agoras,
    });
  }

  function isObservingBoard() {
    return shouldHoldSelectionFollow({
      role: session.role,
      localPlayerId,
      watchingReplay: session.watchingReplay,
    });
  }

  function engageSelectionFollow() {
    selectionFollowArmed = true;
    renderer.cameraController?.consumePanBrokeFollow?.();
    pushSelectionFollow();
  }

  function replayViewTick() {
    const base = session._displayTick?.();
    const alpha = Number(session.displayAlpha);
    const tick = Number.isFinite(base) ? base : (session.confirmedTick | 0);
    return tick + (Number.isFinite(alpha) ? alpha : 0);
  }

  function applyReplayCam() {
    if (replayCamOwner == null || !session.watchingReplay) return;
    const pose = replayCtl?.camPose?.(replayCamOwner, replayViewTick());
    if (!pose) return;
    renderer.cameraController?.setPose?.(pose);
  }

  /** Play one player's saved camera. A repeat on the same owner stays there. */
  function engageReplayCamOwner(owner) {
    const id = owner | 0;
    if (!Number.isFinite(Number(owner))) return;
    if (replayCamOwner === id) return;
    replayCamOwner = id;
    viewFollow?.clear?.();
    paintResources();
    applyReplayCam();
    stampFog();
  }

  /** Toggle playback of one player's saved camera. A second click releases it. */
  function setReplayCamOwner(owner) {
    const id = owner | 0;
    if (!Number.isFinite(Number(owner))) return;
    if (replayCamOwner === id) replayCamOwner = null;
    else {
      replayCamOwner = id;
      viewFollow?.clear?.();
    }
    paintResources();
    applyReplayCam();
    stampFog();
  }

  function noteRemoteReplayCam(raw) {
    if (session.role !== 'player' || session.watchingReplay || !session.replayConfig) return;
    const msg = unwrapView(raw);
    if (!msg || msg.pid == null) return;
    if ((msg.pid | 0) === (localPlayerId | 0)) return;
    if (sameUserId(msg.from, kothShard?.getUserId?.())) return;
    if (!session.replayCams) session.replayCams = [];
    noteReplayCam(session.replayCams, {
      tick: Number.isFinite(Number(msg.t)) ? (msg.t | 0) : (session.confirmedTick | 0),
      pid: msg.pid | 0,
      x: msg.x,
      z: msg.z,
      r: msg.r,
      a: msg.a,
    });
  }

  function pushSelectionFollow() {
    const cam = renderer.cameraController;
    if (replayCamOwner != null && session.watchingReplay) {
      cam?.stopFollow?.();
      return;
    }
    if (viewFollow?.isFollowing?.()) {
      cam?.stopFollow?.();
      return;
    }
    if (!selectionFollowArmed) {
      cam?.consumePanBrokeFollow?.();
      return;
    }
    if (cam?.consumePanBrokeFollow?.()) {
      selectionFollowArmed = false;
      if (!isObservingBoard()) spaceFollowHeld = false;
      return;
    }
    if (!spaceFollowHeld && !isObservingBoard()) return;
    const c = selectionFollowPoint();
    if (!c) {
      cam?.stopFollow?.();
      return;
    }
    cam?.followXZ?.(c.x, c.z);
  }

  function releaseSpaceFollow() {
    spaceFollowHeld = false;
    if (selectionFollowArmed && isObservingBoard() && selectionFollowPoint()) {
      pushSelectionFollow();
      return;
    }
    renderer.cameraController?.stopFollow?.();
  }
  /** Ghost A* cache - repath only when the cursor enters a new tile. */
  let ghostPathTileKey = -1;
  /** @type {{ x: number, z: number }[] | null} */
  let ghostPathPoints = null;

  session.onResourcesChanged = () => {
    markHudDirty(HUD_RESOURCES);
    syncRadialMenuGate();
    refreshPlacementGhostFromBank();
  };

  session.onStorageOverflow = (events) => {
    if (session.role === 'spectator' || localPlayerId < 0) return;
    resourceBank.flashOverflow(events, localPlayerId);
  };

  session.onTechChanged = () => {
    ghostPathTileKey = -1;
    ghostPathPoints = null;
    syncRallyFlagMarkers();
    syncActionRadialResearch();
    syncRadialMenuGate();
    syncWorkRadiusRing();
  };

  function rallyPathOptsForOwner(owner) {
    return ownerHasDrayage(owner) ? { slowAware: true } : null;
  }

  function rallyMarkerFor(b, rx, rz, fromX, fromZ, points, attackMove, hop, buildingIndex) {
    return {
      x: rx,
      z: rz,
      fromX: fromX ?? b.x,
      fromZ: fromZ ?? b.z,
      points,
      owner: b.owner | 0,
      attackMove: !!attackMove,
      hop: hop | 0,
      buildingIndex: buildingIndex | 0,
    };
  }

  function rallyChainMarkers(b, buildingIndex) {
    const flags = listRallyFlags(b);
    if (!flags.length) return [];
    const pathOpts = rallyPathOptsForOwner(b.owner);
    const air = buildingTrainsOnlyFlyers(b.type);
    /** @type {ReturnType<typeof rallyMarkerFor>[]} */
    const markers = [];
    for (let i = 0; i < flags.length; i++) {
      const f = flags[i];
      const fromX = i === 0 ? b.x : flags[i - 1].x;
      const fromZ = i === 0 ? b.z : flags[i - 1].z;
      const points =
        i === 0
          ? rallyPathWorldPoints(session.field, b, f.x, f.z, pathOpts)
          : rallySegmentWorldPoints(session.field, fromX, fromZ, f.x, f.z, {
              ...pathOpts,
              air,
            });
      markers.push(
        rallyMarkerFor(
          b,
          f.x,
          f.z,
          fromX,
          fromZ,
          points,
          (f.order | 0) === ORDER.ATTACK_MOVE,
          f.hop,
          buildingIndex,
        ),
      );
    }
    return markers;
  }

  function setRallyGhostAt(b, x, z, hopFrom = -1, from = null) {
    const over = !isRallyBeyondBuilding(b.type, b.x, b.z, x, z);
    const lift = over ? (renderer.buildingChipHeight?.(b.type) ?? 0) : 0;
    const pathOpts = rallyPathOptsForOwner(b.owner);
    let fromX = b.x;
    let fromZ = b.z;
    /** @type {{ x: number, z: number }[] | null} */
    let points;
    if ((hopFrom | 0) >= 0 && from) {
      fromX = from.x;
      fromZ = from.z;
      ghostPathTileKey = -1;
      points = rallySegmentWorldPoints(session.field, fromX, fromZ, x, z, {
        ...pathOpts,
        air: buildingTrainsOnlyFlyers(b.type),
      });
    } else if (over) {
      ghostPathTileKey = -1;
      ghostPathPoints = null;
      points = [
        { x: b.x, z: b.z },
        { x, z },
      ];
    } else {
      const tx = worldToTile(fx.fromFloat(x));
      const tz = worldToTileZ(fx.fromFloat(z));
      const key = ((tz & 0xffff) << 16) | (tx & 0xffff);
      if (key !== ghostPathTileKey || !ghostPathPoints) {
        ghostPathTileKey = key;
        ghostPathPoints = rallyPathWorldPoints(session.field, b, x, z, pathOpts);
      } else {
        // Same tile - keep the A* spine, pin the tip to the live cursor.
        const pts = ghostPathPoints.slice();
        if (pts.length) pts[pts.length - 1] = { x, z };
        else pts.push({ x, z });
        ghostPathPoints = pts;
      }
      points = ghostPathPoints;
    }
    renderer.setRallyGhost?.({
      x,
      z,
      lift,
      fromX,
      fromZ,
      points,
      owner: localPlayerId,
      hopFrom: hopFrom | 0,
      buildingIndex: (session.buildings ?? []).indexOf(b),
    });
  }

  function syncRallyFlagMarkers(list = session.buildings) {
    const markers = [];
    const buildings = list ?? [];
    const seen = new Set();
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      if (sel?.kind !== 'building' && sel?.kind !== 'rally') continue;
      const bi = sel.index | 0;
      if (seen.has(bi)) continue;
      seen.add(bi);
      const b = buildings[bi];
      if (!b?.hasRally || (b.owner | 0) !== localPlayerId) continue;
      const chain = rallyChainMarkers(b, bi);
      for (let k = 0; k < chain.length; k++) markers.push(chain[k]);
    }
    renderer.placeRallyFlags?.(coalesceSharedRallyMarkers(markers));
  }

  function beginRallyPlacement() {
    if (actionBuildingIndex < 0 || localPlayerId < 0) return;
    const b = session.buildings?.[actionBuildingIndex];
    if (!b || b.owner !== localPlayerId) return;
    placingRally = true;
    ghostPathTileKey = -1;
    ghostPathPoints = null;
    applyPlacingType(null);
    renderer.setActionRadialArmed?.(null);
    renderer.hideActionRadial?.();
    const yaw = b.yaw ?? 0;
    let rx;
    let rz;
    if (
      b.hasRally &&
      isRallyBeyondBuilding(b.type, b.x, b.z, b.rallyX, b.rallyZ)
    ) {
      rx = b.rallyX;
      rz = b.rallyZ;
    } else {
      const def = defaultRallyWorld(b.type, b.x, b.z, yaw);
      rx = def.x;
      rz = def.z;
    }
    setRallyGhostAt(b, rx, rz);
  }

  function waypointPreviewBuilding() {
    const buildings = session.buildings ?? [];
    if (actionBuildingIndex >= 0) {
      const primary = buildings[actionBuildingIndex];
      if (primary && buildingCanRally(primary.type)) return primary;
    }
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      if (sel?.kind !== 'building') continue;
      const b = buildings[sel.index];
      if (!b || (b.owner | 0) !== localPlayerId) continue;
      if (!buildingCanRally(b.type)) continue;
      return b;
    }
    return null;
  }

  /** Flag on the roof so the mode is visible while the aim is still on the building. */
  function showUnsetWaypointPreview(b) {
    if (!b) return;
    setRallyGhostAt(b, b.x, b.z);
  }

  function endRallyPlacement() {
    placingRally = false;
    ghostPathTileKey = -1;
    ghostPathPoints = null;
    if (!buildingWaypointPreview) renderer.setRallyGhost?.(null);
    syncRallyFlagMarkers();
  }
  /** Snapped target facing (confirm + aim). */
  let placingYaw = 0;
  /** Ghost mesh yaw — position snaps instantly; yaw eases (faster right after a hop). */
  let placingYawVisual = 0;
  let placementYawHopBlend = false;
  const PLACEMENT_YAW_BLEND_MS = 95;
  const PLACEMENT_YAW_HOP_BLEND_MS = 72;
  const PLACEMENT_YAW_SETTLE_SNAP = BUILDING_YAW_SNAP * 0.12;
  /** Keep agora selected after placing so radial can reopen. */
  let lastAgoraIndex = -1;

  function buildingWorldPos(sel) {
    if (!sel) return null;
    if (sel.kind === 'agora') {
      const a = session.agoras?.[sel.index];
      return a ? { x: a.x, z: a.z, size: /** @type {const} */ ('m') } : null;
    }
    if (sel.kind === 'rally') {
      const b = session.buildings?.[sel.index];
      if (!b) return null;
      const flags = listRallyFlags(b);
      const f = flags.find((x) => x.hop === (sel.hop | 0));
      return f ? { x: f.x, z: f.z, size: /** @type {const} */ ('s') } : null;
    }
    const b = session.buildings?.[sel.index];
    // Placeables: S for 2×2 footprints, M otherwise.
    return buildingCollarPos(b);
  }

  /**
   * @param {{ kind: 'agora' | 'building', index: number } | { kind: 'agora' | 'building', index: number }[] | null | undefined} selOrList
   */
  function syncBuildingHighlight(selOrList) {
    if (placingType === 'silo') {
      syncSiloPlacePreview();
      return;
    }
    const positions = [];
    const seen = new Set();
    // Sites in progress own the collar, so a selected site shows chips, not a full ring.
    appendConstructionRings(positions, seen);
    if (selOrList) {
      const list = Array.isArray(selOrList) ? selOrList : [selOrList];
      for (let i = 0; i < list.length; i++) {
        pushStructureRing(positions, seen, buildingWorldPos(list[i]));
      }
    }
    renderer.setBuildingSelectionHighlight?.(positions.length ? positions : null);
  }

  function openRadialForAgora(index) {
    lastAgoraIndex = index;
    const a = session.agoras?.[index];
    if (!a) return;
    renderer.hideActionRadial?.();
    syncRadialMenuGate();
    renderer.showBuildingRadial?.(a.x, a.z, a.owner);
  }

  function pickOwnedAgoraIndex(preferred = lastAgoraIndex) {
    const list = session.agoras ?? [];
    let fallback = -1;
    for (let i = 0; i < list.length; i++) {
      if ((list[i]?.owner | 0) !== localPlayerId) continue;
      if (i === preferred) return i;
      if (fallback < 0) fallback = i;
    }
    return fallback;
  }

  /** Last B / ~ tap - second press in the control-group window jumps the camera. */
  let lastAgoraHotkeyTap = null;

  /** Headset follow lock: selection centroid, or null while nothing is selected. */
  const xrHolds = {
    selection() {
      if (matchStory?.driving?.()) return null;
      return selectionFollowPoint();
    },
  };

  function jumpCameraToOwnedAgora(index) {
    if (matchStory?.driving?.()) return;
    const a = session.agoras?.[index];
    if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.z)) return;
    renderer.cameraController?.lookAtXZ?.(a.x, a.z);
  }

  function openOwnAgoraMenu() {
    if (!bootInteractive) return;
    if ((session.role ?? 'player') !== 'player' || localPlayerId < 0) return;
    const index = pickOwnedAgoraIndex();
    if (index < 0) return;
    if (placingType) applyPlacingType(null);

    const now = performance.now();
    const jump = isControlGroupDoubleTap(lastAgoraHotkeyTap, 'agora', now);
    lastAgoraHotkeyTap = { id: 'agora', t: now };

    if (jump) {
      inputApi.setSelectedBuilding?.({ kind: 'agora', index });
      jumpCameraToOwnedAgora(index);
      return;
    }

    if (renderer.isBuildingRadialOpen?.() && lastAgoraIndex === index) {
      closeRadial();
      return;
    }
    inputApi.setSelectedBuilding?.({ kind: 'agora', index });
  }

  /** Selected placeable driving the action radial (for train / cancel cmds). */
  let actionBuildingIndex = -1;
  /** Placeable group the open action radial represents (may be mixed types). */
  /** @type {number[]} */
  let actionBuildingIndices = [];
  /** Sorted type set for the open action radial - used to rebuild when it changes. */
  let actionMenuKey = '';

  function typesForActionGroup(indices, list = session.buildings) {
    /** @type {string[]} */
    const types = [];
    const seen = new Set();
    for (let k = 0; k < (indices?.length ?? 0); k++) {
      const t = list?.[indices[k]]?.type;
      if (!t || seen.has(t)) continue;
      seen.add(t);
      types.push(t);
    }
    return types;
  }

  /** Primary-preferred index of a living village in the group, sites included (or -1). */
  function firstVillageIndex(indices, list = session.buildings) {
    const isVillage = (i) => {
      const b = list?.[i];
      return b && b.type === 'village' && (b.hp == null || (b.hp | 0) > 0);
    };
    if (isVillage(actionBuildingIndex)) return actionBuildingIndex;
    for (let k = 0; k < (indices?.length ?? 0); k++) {
      if (isVillage(indices[k] | 0)) return indices[k] | 0;
    }
    return -1;
  }

  function menuForActionGroup(indices, list = session.buildings) {
    let menu = mergeBuildingMenus(typesForActionGroup(indices, list));
    // Villages auto-trickle villagers (no train button) - surface a display-only
    // villager pad so the player can watch that production's progress. Shown
    // while the site is still rising; the ring stays empty until it completes.
    if (firstVillageIndex(indices, list) >= 0) {
      menu = {
        units: [
          { id: 'villager', name: 'Villager', cost: {}, auto: true },
          ...(menu?.units ?? []),
        ],
        upgrades: menu?.upgrades ?? [],
        buildings: menu?.buildings ?? [],
      };
    }
    return actionMenuForSelection(menu, indices?.length ?? 0);
  }

  function actionMenuKeyFrom(indices, list = session.buildings) {
    const multi = (indices?.length ?? 0) > 1 ? 'm:' : '';
    return multi + typesForActionGroup(indices, list).slice().sort().join('+');
  }

  function groupHasConstructionSite(indices, list = session.buildings) {
    for (let k = 0; k < (indices?.length ?? 0); k++) {
      const site = list?.[indices[k]];
      if (site?.built === 0 && (site.hp == null || (site.hp | 0) > 0)) return true;
    }
    return false;
  }

  function liveActionIndices(list = session.buildings) {
    const src = actionBuildingIndices.length
      ? actionBuildingIndices
      : actionBuildingIndex >= 0
        ? [actionBuildingIndex]
        : [];
    /** @type {number[]} */
    const out = [];
    const seen = new Set();
    for (let k = 0; k < src.length; k++) {
      const i = src[k] | 0;
      if (seen.has(i)) continue;
      const b = list?.[i];
      if (!b || (b.hp != null && (b.hp | 0) <= 0)) continue;
      seen.add(i);
      out.push(i);
    }
    return out;
  }

  /** Push sim building tracks onto the open action radial. */
  function syncActionRadialTracksFromSim() {
    if (!renderer.isActionRadialOpen?.() || actionBuildingIndex < 0) return;
    const indices = liveActionIndices();
    if (!indices.length) {
      closeRadial();
      return;
    }
    const needReframe = !indices.includes(actionBuildingIndex);
    if (needReframe) actionBuildingIndex = indices[0];
    const nextKey = actionMenuKeyFrom(indices);
    if (needReframe || nextKey !== actionMenuKey) {
      actionMenuKey = nextKey;
      const next = session.buildings?.[actionBuildingIndex];
      const menu = menuForActionGroup(indices);
      if (!next || (!menu && !groupHasConstructionSite(indices))) {
        closeRadial();
        return;
      }
      renderer.showActionRadial?.(next.x, next.z, next.type, menu);
    }
    const b = session.buildings?.[actionBuildingIndex];
    if (!b) {
      closeRadial();
      return;
    }
    const tracks = aggregateBuildingTracks(
      indices,
      session.buildings,
      actionBuildingIndex,
    );
    // Feed the village auto-villager trickle into the display-only villager pad.
    let bestVillage = -1;
    for (let k = 0; k < indices.length; k++) {
      const site = session.buildings?.[indices[k]];
      if (!site || site.type !== 'village') continue;
      if (site.hp != null && (site.hp | 0) <= 0) continue;
      const p = villageVillagerProgress(
        session.state,
        site,
        session.buildings,
        session.agoras,
      );
      if (p > bestVillage) bestVillage = p;
    }
    if (bestVillage >= 0) {
      tracks['unit:villager'] = { progress: bestVillage, count: 0, extra: 0 };
    }
    renderer.setActionRadialTracks?.(tracks);
    let anyWork = false;
    let anyUnpaused = false;
    let anySite = false;
    for (let k = 0; k < indices.length; k++) {
      const site = session.buildings?.[indices[k]];
      if (!site) continue;
      if (site.built === 0) anySite = true;
      if (buildingHasWork(site)) {
        anyWork = true;
        if (!site.prodPaused) anyUnpaused = true;
      }
    }
    renderer.setActionRadialPaused?.(anyWork && !anyUnpaused);
    renderer.setActionRadialUtilityAvailability?.({
      cancel: anyWork || anySite,
      pause: anyWork,
    });
    syncActionRadialResearch();
  }

  function openActionRadialForBuilding(index, indices) {
    const requested = (indices?.length ? indices : [index]).slice();
    /** @type {number[]} */
    const group = [];
    const seen = new Set();
    for (let k = 0; k < requested.length; k++) {
      const i = requested[k] | 0;
      if (seen.has(i)) continue;
      const site = session.buildings?.[i];
      if (!site || (site.hp != null && (site.hp | 0) <= 0)) continue;
      seen.add(i);
      group.push(i);
    }
    const primary = group.includes(index | 0) ? index | 0 : group[0];
    const b = session.buildings?.[primary];
    const menu = menuForActionGroup(group);
    if (!b || (!menu && !groupHasConstructionSite(group))) {
      closeRadial();
      return;
    }
    actionBuildingIndex = primary;
    actionBuildingIndices = group;
    actionMenuKey = actionMenuKeyFrom(group);
    renderer.hideBuildingRadial?.();
    syncRadialMenuGate();
    renderer.showActionRadial?.(b.x, b.z, b.type, menu);
    syncActionRadialTracksFromSim();
  }

  function closeRadial() {
    actionBuildingIndex = -1;
    actionBuildingIndices = [];
    actionMenuKey = '';
    renderer.setActionRadialArmed?.(null);
    renderer.hideBuildingRadial?.();
    renderer.hideActionRadial?.();
  }

  function isAnyRadialOpen() {
    return (
      (renderer.isBuildingRadialOpen?.() ?? false) ||
      (renderer.isActionRadialOpen?.() ?? false)
    );
  }

  /** @param {string | null} t */
  function applyPlacementParked(on) {
    placementParked = !!on;
    syncSceneConfirm();
  }

  function syncSceneConfirm() {
    // Facing comes from the aim inside the plot. The confirm mark stays hidden.
    renderer.setSceneConfirm?.(null);
  }

  function applyPlacingType(t) {
    if (t) endRallyPlacement();
    if ((t ?? null) !== 'agora') comboPlaceEntities = null;
    placingType = t ?? null;
    placingGhostX = null;
    placingGhostZ = null;
    placingSnapX = null;
    placingSnapZ = null;
    placementParked = false;
    renderer.setSceneConfirm?.(null);
    if (!placingType) {
      placingYaw = 0;
      placingYawVisual = 0;
      placementYawHopBlend = false;
      renderer.setBuildingGhost?.(null);
    }
    if (placingType === 'silo') syncSiloPlacePreview();
    else {
      syncWorkRadiusRing();
      syncBuildingHighlight(selectedBuildings.length ? selectedBuildings : null);
    }
    renderer.setBuildingRadialCompact?.(placingType);
  }

  /**
   * Ghost / claim grid are green only when the footprint is clear *and* the
   * local bank can pay. Broke uses the same red as a blocked tile.
   * @param {string} type
   * @param {number} xFixed
   * @param {number} zFixed
   */
  function placementGhostValid(type, xFixed, zFixed) {
    return canPreviewPlaceBuilding(
      session.field,
      type,
      xFixed,
      zFixed,
      ownerResourcesFrom(session.resources, localPlayerId),
    );
  }

  /**
   * @param {number} worldX
   * @param {number} worldZ
   * @param {number} yawRad
   * @returns {{ snapped: { x: number, z: number }, valid: boolean } | null}
   */
  function pushPlacementGhostPose() {
    if (!placingType || placingGhostX == null || placingGhostZ == null) return;
    renderer.setBuildingGhost?.({
      type: placingType,
      x: placingGhostX,
      z: placingGhostZ,
      yaw: placingYawVisual,
      valid: placingGhostValid,
    });
  }

  function tickPlacementYawVisual(deltaMs) {
    if (!placingType) return;
    const target = placingYaw;
    const yawErr = Math.abs(
      Math.atan2(
        Math.sin(target - placingYawVisual),
        Math.cos(target - placingYawVisual),
      ),
    );
    if (yawErr < 1e-7) {
      if (placingYawVisual !== target) {
        placingYawVisual = target;
        placementYawHopBlend = false;
        pushPlacementGhostPose();
      }
      return;
    }

    let tau = PLACEMENT_YAW_BLEND_MS;
    if (placementYawHopBlend) {
      tau = PLACEMENT_YAW_HOP_BLEND_MS;
    } else {
      const halfSnap = BUILDING_YAW_SNAP * 0.5;
      tau =
        yawErr < halfSnap ? PLACEMENT_YAW_BLEND_MS * 1.55 : PLACEMENT_YAW_BLEND_MS * 0.62;
    }
    const k = 1 - Math.exp(-Math.max(0, deltaMs) / tau);
    const next = lerpBuildingYaw(placingYawVisual, target, k);
    const left = Math.abs(Math.atan2(Math.sin(target - next), Math.cos(target - next)));
    placingYawVisual = left <= PLACEMENT_YAW_SETTLE_SNAP ? target : next;
    if (placingYawVisual === target) placementYawHopBlend = false;
    pushPlacementGhostPose();
  }

  function syncPlacementGhost(worldX, worldZ, yawRad) {
    if (!placingType) return null;
    const raw = snapBuildingWorld(placingType, fx.fromFloat(worldX), fx.fromFloat(worldZ));
    const nextX = fx.toFloat(raw.x);
    const nextZ = fx.toFloat(raw.z);
    const held = holdBuildingSnap(
      placingType,
      worldX,
      worldZ,
      nextX,
      nextZ,
      placingGhostX,
      placingGhostZ,
    );
    const keep = placingSnapX != null && held.x === placingGhostX && held.z === placingGhostZ;
    const snapped = keep ? { x: placingSnapX, z: placingSnapZ } : raw;
    const sx = fx.toFloat(snapped.x);
    const sz = fx.toFloat(snapped.z);
    const valid = placementGhostValid(placingType, snapped.x, snapped.z);
    const snapMoved =
      placingGhostX != null &&
      placingGhostZ != null &&
      (Math.abs(sx - placingGhostX) > 1e-4 || Math.abs(sz - placingGhostZ) > 1e-4);
    placingGhostX = sx;
    placingGhostZ = sz;
    placingSnapX = snapped.x;
    placingSnapZ = snapped.z;
    placingGhostValid = valid;
    if (Number.isFinite(yawRad)) placingYaw = yawRad;
    if (snapMoved) placementYawHopBlend = true;
    pushPlacementGhostPose();
    renderer.setBuildingRadialPlacingValid?.(valid);
    if (placingType === 'silo') syncSiloPlacePreview();
    return { snapped, valid };
  }

  function refreshPlacementGhostFromBank() {
    if (!placingType || placingGhostX == null || placingGhostZ == null) return;
    const snapped = snapBuildingWorld(
      placingType,
      fx.fromFloat(placingGhostX),
      fx.fromFloat(placingGhostZ),
    );
    const valid = placementGhostValid(placingType, snapped.x, snapped.z);
    if (valid === placingGhostValid) return;
    placingGhostValid = valid;
    pushPlacementGhostPose();
    renderer.setBuildingRadialPlacingValid?.(valid);
  }

  // Locked until boot/match ready - camera + commands stay quiet together.
  let bootInteractive = false;
  let menuUnlocked = false;
  const setInteractive = (on) => {
    bootInteractive = !!on;
    // Menu button: hide only for cold boot, not match-load splash.
    if (bootInteractive && !menuUnlocked) {
      menuUnlocked = true;
      sideMenu.setAvailable?.(true);
      document.getElementById('header')?.classList.add('map-ready');
      syncLobbyChrome(bootCfg.mode);
    }
  };
  let storyCast = storyCastFromGarden(garden);
  const SPEECH_LIFT = 2.4;
  function getStorySpeakerPos(name) {
    const key = normalizeSpeaker(name);
    if (!key) return null;
    const entry = storyCast.find((c) => normalizeSpeaker(c.name) === key);
    if (!entry) return null;
    const i = entry.index | 0;
    const world = session.state;
    const n = world?.count | 0;
    if (world && i >= 0 && i < n) {
      const live = bufs.poseValid?.[i];
      const x = live ? bufs.renderX[i] : fx.toFloat(world.px[i]);
      const z = live ? bufs.renderZ[i] : fx.toFloat(world.py[i]);
      const y = live ? bufs.renderY[i] + SPEECH_LIFT : SPEECH_LIFT;
      if (Number.isFinite(x) && Number.isFinite(z)) return { x, y, z };
    }
    const field = session.field;
    if (field && Number.isFinite(entry.tx)) {
      const half = field.worldHalfF ?? (field.width * TILE_SIZE_F) / 2;
      const halfZ = worldHalfZFFromField(field);
      return {
        x: (entry.tx + 0.5) * TILE_SIZE_F - half,
        y: SPEECH_LIFT,
        z: (entry.tz + 0.5) * TILE_SIZE_F - halfZ,
      };
    }
    return null;
  }
  const matchStory = createMatchStory({
    getCamera: () => renderer.cameraController,
    getField: () => session.field,
    getSpeakerPos: getStorySpeakerPos,
    worldToScreen: (x, y, z) => renderer.worldToScreen?.(x, y, z) ?? null,
    onSpeak: (lines) => chatHud.noteStory?.(lines),
    xrActive: () => !!matchXr,
    onXrSpeech: (payload) => renderer.setStorySpeech?.(payload),
    onReveal: (spec) => setCinematicReveal(spec),
    onCinematic: (on) => {
      if (session.role !== 'player') return;
      session.submitCommand({ type: CMD.STORY_PROTECT, on: on ? 1 : 0 });
    },
  });
  resumeStoryAfterSplash = () => matchStory.resume?.();
  if (garden?.story) matchStory.playIntro(garden.story);
  const objectiveHud = createObjectiveHud(document.body);
  const exitMarks = createExitMarks({
    host: document.body,
    worldToScreen: (x, y, z) => renderer.worldToScreen?.(x, y, z) ?? null,
  });

  function syncExitMarks(hidden) {
    const rings = exitMarks.set(adventureObjectives, session.field, { hidden });
    renderer.setObjectiveRings?.(hidden ? null : rings);
  }
  let adventureObjectives = [];
  let adventureStory = garden?.story || null;
  let carriedParty = null;
  let carriedBank = null;
  let chapterWon = false;
  let chapterLost = false;
  /** Latched once the party is seen alive, so we never "lose" before heroes spawn. */
  let partySeen = false;
  let chapterAdvanceBusy = false;
  let chapterHandoffPending = false;
  let adventureGarden = null;
  let pendingChapterUrl = null;
  let objectivesArmedAt = 0;
  const chapterVotes = new Map();
  let chapterVoteUrl = '';
  let chapterProposeSent = false;
  let chapterFlushTimer = null;

  function gardenObjectivesOf(g) {
    if (!g) return [];
    if (Array.isArray(g.objectives)) return normalizeObjectives(g.objectives);
    try {
      return normalizeObjectives(decodeGarden(g).objectives);
    } catch {
      return [];
    }
  }

  function captureAdventureParty() {
    const humans = session.humanPlayers?.length ? session.humanPlayers : [localPlayerId];
    carriedParty = snapshotParty(session.state, storyCast, humans);
    const flat = session.resources;
    const id = Math.min(...humans.map((h) => h | 0));
    carriedBank = (flat && flat.length >= (id + 1) * 4)
      ? ownerResourcesFrom(flat, id)
      : null;
  }

  function takeCarriedParty() {
    const out = { party: carriedParty || [], bank: carriedBank };
    carriedParty = null;
    carriedBank = null;
    return out;
  }

  function noteChapterVote(payload) {
    if (!payload?.url) return;
    if (chapterVoteUrl && payload.url !== chapterVoteUrl) chapterVotes.clear();
    chapterVoteUrl = payload.url;
    chapterVotes.set(payload.playerId | 0, payload);
  }

  function adventureLobby() {
    return ctxRef.current?.matchLobby || observerLobby;
  }

  function adventureSessionLive() {
    return Boolean(ctxRef.current?.adventureLive);
  }

  function tryFlushChapter() {
    if (!adventureSessionLive()) return;
    const humans = session.humanPlayers?.length ? session.humanPlayers : [localPlayerId];
    if (!chapterVotesReady(chapterVotes, humans) || chapterAdvanceBusy || chapterFlushTimer) return;
    const picked = pickCanonicalChapter(chapterVotes);
    if (!picked?.url) return;
    const garden = gardenFromChapterVotes(chapterVotes);
    const lobby = adventureLobby();
    lobby?.detachSession?.();
    session.pauseLockstep = true;
    session.simAcc = 0;
    setStatusText('Next chapter…');
    chapterFlushTimer = setTimeout(() => {
      chapterFlushTimer = null;
      chapterVotes.clear();
      chapterVoteUrl = '';
      if (picked.epoch != null) lobby?.setLockstepEpoch?.(picked.epoch | 0);
      void ctxAdvanceChapter?.(picked.url, { ...picked, garden });
    }, CHAPTER_FLUSH_MS);
  }

  function proposeChapterAdvance(url, embeddedGarden = null) {
    if (!adventureSessionLive()) return;
    const current = ctxRef.current?.adventureLive?.gardenUrl || '';
    const resolved = resolveNextGardenRef(url, current);
    if (!resolved) {
      pendingChapterUrl = null;
      setStatusText('Adventure complete');
      return;
    }
    if (chapterProposeSent && chapterVoteUrl === resolved) {
      tryFlushChapter();
      return;
    }
    chapterProposeSent = true;
    pendingChapterUrl = null;
    chapterVoteUrl = resolved;
    void (async () => {
      let garden = embeddedGarden && typeof embeddedGarden === 'object' ? embeddedGarden : null;
      if (!garden) {
        try { garden = await loadGardenJson(resolved); } catch { garden = null; }
      }
      const humans = session.humanPlayers?.length ? session.humanPlayers : [localPlayerId];
      const lobby = adventureLobby();
      if (humans.length < 2 || !lobby) {
        if (!garden) {
          chapterProposeSent = false;
          setStatusText('Next chapter failed to load');
          chapterWon = false;
          session.pauseLockstep = false;
          return;
        }
        void ctxAdvanceChapter?.(resolved, { garden });
        return;
      }
      const payload = {
        url: resolved,
        garden,
        playerId: localPlayerId | 0,
        party: carriedParty || [],
        bank: carriedBank,
        epoch: (lobby.getLockstepEpoch?.() | 0) + 1,
      };
      noteChapterVote(payload);
      lobby.sendChapter?.(payload);
      setStatusText('Waiting for party…');
      tryFlushChapter();
    })();
  }

  function currentAdventureRef() {
    return ctxRef.current?.adventureLive?.gardenUrl || bootGardenRef || '';
  }

  function beginAdventure(g) {
    adventureGarden = g || null;
    chapterHandoffPending = false;
    adventureStory = g?.story || null;
    adventureObjectives = gardenObjectivesOf(g);
    chapterWon = false;
    chapterLost = false;
    partySeen = false;
    chapterAdvanceBusy = false;
    pendingChapterUrl = null;
    clearMatchScore();
    chapterVotes.clear();
    chapterVoteUrl = '';
    chapterProposeSent = false;
    if (chapterFlushTimer) {
      clearTimeout(chapterFlushTimer);
      chapterFlushTimer = null;
    }
    objectivesArmedAt = (typeof performance !== 'undefined' ? performance.now() : 0) + 800;
    objectiveHud.set(adventureObjectives, { hidden: true });
    syncExitMarks(true);
    const live = ctxRef.current?.adventureLive;
    paintCornerMark(chapterLabelFor({
      chapter: live?.chapter,
      gardenUrl: live?.gardenUrl,
      name: g?.n || g?.name,
    }) || 'Ch');
  }

  function endAdventure() {
    const next = resetAdventureRuntime({
      story: adventureStory,
      objectives: adventureObjectives,
      carriedParty,
      carriedBank,
      chapterWon,
      chapterAdvanceBusy,
      pendingChapterUrl,
      objectivesArmedAt,
      chapterVotes,
      chapterVoteUrl,
      chapterProposeSent,
      chapterFlushTimer,
    });
    adventureStory = next.story;
    adventureObjectives = next.objectives;
    carriedParty = next.carriedParty;
    carriedBank = next.carriedBank;
    chapterWon = next.chapterWon;
    chapterAdvanceBusy = next.chapterAdvanceBusy;
    pendingChapterUrl = next.pendingChapterUrl;
    objectivesArmedAt = next.objectivesArmedAt;
    chapterVoteUrl = next.chapterVoteUrl;
    chapterProposeSent = next.chapterProposeSent;
    chapterFlushTimer = next.chapterFlushTimer;
    chapterLost = false;
    partySeen = false;
    matchStory.stop();
    chatHud.clearStory?.();
    storyCast = [];
    objectiveHud.hide();
    exitMarks.hide();
    renderer.setObjectiveRings?.(null);
    if (ctxRef.current) ctxRef.current.adventureLive = null;
    paintCornerMark('');
  }

  function collectObjectiveUnits() {
    const world = session.state;
    const n = world?.count | 0;
    const humans = session.humanPlayers?.length ? session.humanPlayers : [localPlayerId];
    const allow = new Set(humans);
    const out = [];
    for (let i = 0; i < n; i++) {
      if (!world.alive?.[i]) continue;
      if (allow.size && !allow.has(world.owner[i])) continue;
      const def = getUnitDef(world.type[i]);
      out.push({
        x: fx.toFloat(world.px[i]),
        z: fx.toFloat(world.py[i]),
        named: storyCast.some((c) => (c.index | 0) === i),
        civilian: def.category === 'civilian',
      });
    }
    return out;
  }

  /** Adventure enemy owner - hostile camps / destroy targets sit outside the ally table. */
  const CAMPAIGN_ENEMY_OWNER = 4;

  /** Deterministic context for campaign triggers (target death, hold-out timers). */
  function campaignTriggerCtx() {
    const world = session.state;
    const field = session.field;
    const humans = session.humanPlayers?.length ? session.humanPlayers : [localPlayerId];
    const allow = new Set(humans);
    const buildingKey = (b) => `${b.type}@${Math.round(b.x)}_${Math.round(b.z)}`;
    return {
      tick: session.confirmedTick | 0,
      tickHz: TICK_HZ,
      targetsInZone(obj) {
        const out = [];
        const n = world?.count | 0;
        for (let i = 0; i < n; i++) {
          if (!world.alive?.[i] || (world.owner[i] | 0) !== CAMPAIGN_ENEMY_OWNER) continue;
          const x = fx.toFloat(world.px[i]);
          const z = fx.toFloat(world.py[i]);
          if (zoneContains(obj, x, z, field)) out.push({ kind: 'unit', i });
        }
        const list = session.buildings || [];
        for (let j = 0; j < list.length; j++) {
          const b = list[j];
          if (!b || (b.owner | 0) !== CAMPAIGN_ENEMY_OWNER) continue;
          if (zoneContains(obj, b.x, b.z, field)) out.push({ kind: 'building', j, key: buildingKey(b) });
        }
        return out;
      },
      isTargetAlive(t) {
        if (t.kind === 'unit') return !!world.alive?.[t.i];
        const list = session.buildings || [];
        let b = list[t.j];
        // Guard against the buildings array being rebuilt: fall back to the key.
        if (t.key && (!b || buildingKey(b) !== t.key)) {
          b = list.find((bb) => bb && (bb.owner | 0) === CAMPAIGN_ENEMY_OWNER && buildingKey(bb) === t.key) || null;
        }
        return !!(b && isBuildingAlive(b));
      },
      partyAlive() {
        const n = world?.count | 0;
        for (let i = 0; i < n; i++) {
          if (world.alive?.[i] && allow.has(world.owner[i] | 0)) return true;
        }
        return false;
      },
      field,
      partyPoints() {
        const out = [];
        const n = world?.count | 0;
        for (let i = 0; i < n; i++) {
          if (!world.alive?.[i] || !allow.has(world.owner[i] | 0)) continue;
          out.push({ x: fx.toFloat(world.px[i]), z: fx.toFloat(world.py[i]) });
        }
        return out;
      },
      enemyPoints() {
        const out = [];
        const n = world?.count | 0;
        for (let i = 0; i < n; i++) {
          if (!world.alive?.[i] || (world.owner[i] | 0) !== CAMPAIGN_ENEMY_OWNER) continue;
          out.push({ x: fx.toFloat(world.px[i]), z: fx.toFloat(world.py[i]) });
        }
        return out;
      },
      escortPoint(name) {
        const entry = storyCast.find((c) => normalizeSpeaker(c.name) === normalizeSpeaker(name));
        const i = entry?.index | 0;
        if (entry == null || !world.alive?.[i]) return null;
        return { x: fx.toFloat(world.px[i]), z: fx.toFloat(world.py[i]) };
      },
    };
  }

  function tickAdventureObjectives() {
    if (!adventureObjectives.length || chapterWon || chapterLost || chapterAdvanceBusy || chapterHandoffPending) {
      objectiveHud.set(adventureObjectives, { hidden: true });
      syncExitMarks(true);
      return;
    }
    if (session.resetting || matchStory.driving()) {
      objectiveHud.set(adventureObjectives, { hidden: true });
      syncExitMarks(true);
      return;
    }
    if (objectivesArmedAt && performance.now() < objectivesArmedAt) {
      objectiveHud.set(adventureObjectives, { hidden: true });
      syncExitMarks(true);
      return;
    }
    const triggerCtx = campaignTriggerCtx();
    armCampaignTriggers(adventureObjectives, triggerCtx);
    const justTriggers = stepCampaignTriggers(adventureObjectives, triggerCtx);
    const result = stepObjectives(adventureObjectives, collectObjectiveUnits(), session.field);
    objectiveHud.set(adventureObjectives, { describe: (o) => describeCampaignObjective(o, triggerCtx) });
    syncExitMarks(false);
    const just = justTriggers.length ? [...justTriggers, ...result.just] : result.just;
    for (const obj of just) {
      if (obj.kind === 'cue' && !matchStory.playCue(obj, adventureStory) && matchStory.busy()) {
        obj.completed = false;
      }
    }
    const note = just.find((obj) => obj.kind !== 'cue' && obj.message);
    if (note) setStatusText(note.message);
    if (!result.chapterWin) {
      // Lose conditions: a chapter's critical objective fails, or - the default -
      // the whole party is dead. Latch partySeen so we never lose pre-spawn.
      if (triggerCtx.partyAlive()) partySeen = true;
      const failReason = chapterFailReason(adventureObjectives);
      if (failReason || (partySeen && !triggerCtx.partyAlive())) {
        enterAdventureDefeat(failReason || 'The party has fallen');
      }
      return;
    }
    chapterWon = true;
    captureAdventureParty();
    const explicit = result.next || '';
    const current = currentAdventureRef();
    const packFiles = packFilesOf(adventureGarden);
    const resolvedNow = continuationGardenRef({
      explicit,
      currentRef: current,
      packFiles,
    });
    const canAskIndex = !explicit && !resolvedNow && (
      current.startsWith('/maps/')
      || current.toLowerCase().startsWith('pack:')
      || current.toLowerCase().startsWith('workshop:')
    );
    if (canAskIndex) {
      chapterHandoffPending = true;
      const reelStarted = matchStory.playWin(adventureStory);
      void loadPlayIndex(current, {
        listWorkshopMaps: () => aetherSteam.listWorkshopMaps(),
      }).then((index) => {
        chapterHandoffPending = false;
        if (!chapterWon || chapterLost) return;
        const resolved = continuationGardenRef({
          currentRef: current,
          packFiles,
          index,
        });
        pendingChapterUrl = resolved || '';
        if (!reelStarted && !resolved) {
          endAdventureMatch('Victory', 'Adventure complete');
          setStatusText('Adventure complete');
        }
      });
      return;
    }
    if (matchStory.playWin(adventureStory)) {
      pendingChapterUrl = resolvedNow;
      return;
    }
    if (resolvedNow) pendingChapterUrl = resolvedNow;
    else {
      endAdventureMatch('Victory', 'Adventure complete');
      setStatusText('Adventure complete');
    }
  }

  /**
   * Reason this chapter is lost independent of party death - a critical objective
   * that failed (e.g. a protect/escort target died). Trigger logic sets `_failed`
   * with an optional `failMessage`. Returns '' when no critical objective failed.
   */
  function chapterFailReason(objectives) {
    const failed = (objectives || []).find((o) => o._failed);
    return failed ? (failed.failMessage || failed.message || 'Mission failed') : '';
  }

  /** End the chapter with a banner and hand the lobby back so the player can retry. */
  function endAdventureMatch(title, sub) {
    objectiveHud.set(adventureObjectives, { hidden: true });
    syncExitMarks(true);
    matchStory.stop();
    enterPostGameObserve(session);
    renderer.setFxPaused?.(true);
    inputApi?.setRole?.('spectator');
    showAdventureResult(title, sub);
    // Return the room to ready-up (phase 'playing' → 'waiting') or the lobby stays
    // stuck on "Match running." and the player can't start again.
    adventureLobby()?.returnToWaiting?.();
    lobbyUi.refresh?.();
  }

  function enterAdventureDefeat(reason) {
    if (chapterLost) return;
    chapterLost = true;
    endAdventureMatch('Defeat', reason);
    setStatusText(`Defeat - ${reason}`);
  }

  /** Give the chapter back and open the lobby card for another chapter or map. */
  function surrenderAdventure() {
    if (!adventureSessionLive() || chapterLost) return;
    chapterWon = false;
    chapterLost = true;
    pendingChapterUrl = null;
    chapterHandoffPending = false;
    chapterProposeSent = false;
    chapterVotes.clear();
    chapterVoteUrl = '';
    if (chapterFlushTimer) {
      clearTimeout(chapterFlushTimer);
      chapterFlushTimer = null;
    }
    endAdventureMatch('Surrender', 'Choose the next chapter');
  }

  if (garden?.story || gardenObjectivesOf(garden).length) beginAdventure(garden);
  let ctxAdvanceChapter = null;

  function playerInspectState() {
    return {
      role: session.role,
      localPlayerId,
      resetting: session.resetting,
      replayingCatchUp: session.replayingCatchUp,
      watchingReplay: session.watchingReplay,
      pauseLockstep: session.pauseLockstep,
      storyDriving: matchStory.driving(),
    };
  }

  function playerCanInspect() {
    return canInspectBoard(playerInspectState());
  }

  function playerCanIssueCommands() {
    return canAcceptIssuedCommands(playerInspectState());
  }

  function submitIssuedCommand(cmd) {
    if (cmd?.type !== CMD.SELECT && !playerCanIssueCommands()) return;
    session.submitCommand(cmd);
  }

  /** Last field pointer for keyboard ability aim (gamepad B uses center + stick offset). */
  const orderAim = { clientX: 0, clientY: 0, fromPointer: false };
  function noteOrderAim(e) {
    if (e.clientX == null || e.clientY == null) return;
    orderAim.clientX = e.clientX;
    orderAim.clientY = e.clientY;
    orderAim.fromPointer = true;
  }
  function orderAimClient() {
    if (orderAim.fromPointer) {
      return { clientX: orderAim.clientX, clientY: orderAim.clientY };
    }
    return canvasCenterClient(canvas.getBoundingClientRect?.());
  }
  canvas.addEventListener('pointermove', noteOrderAim, { passive: true });
  canvas.addEventListener('pointerdown', noteOrderAim, { passive: true });

  let inputApi = setupInput({
    canvas,
    renderer,
    inputActive: () => bootInteractive,
    world: () => session.state,
    selected: bufs.selected,
    localPlayerId,
    isUnitVisible: (i) => !bufs.fogHidden[i],
    isStructureVisible: (owner, x, z) => !fog.hidesHostile(owner, x, z),
    getUnitWorldPos: (i, out) => {
      out.x = bufs.renderX[i];
      out.y = bufs.renderY[i];
      out.z = bufs.renderZ[i];
      return out;
    },
    enqueueCommand: (cmd) => submitIssuedCommand(cmd),
    onSelectionChanged: () => {
      if (viewFollow?.isApplying?.()) return;
      engageSelectionFollow();
    },
    onFollowSelection: (list) => {
      selectedBuildings = list ? list.map((b) => ({ kind: b.kind, index: b.index | 0 })) : [];
      syncBuildingHighlight(selectedBuildings.length ? selectedBuildings : null);
      syncRallyFlagMarkers();
      syncWorkRadiusRing();
    },
    onControlGroupJump: () => {
      if (matchStory.driving()) return;
      const c = selectionFollowPoint();
      if (!c) return;
      renderer.cameraController?.lookAtXZ?.(c.x, c.z);
    },
    onOrder: (x, z, y, cmdType, tile, extra) => {
      if (cmdType === CMD.GATHER) {
        renderer.pingHarvestTarget?.(tile);
        const arrowCmd = extra?.arrow;
        if (arrowCmd !== CMD.ATTACK_MOVE && arrowCmd !== CMD.MOVE) return;
        cmdType = arrowCmd;
      }
      const tint = cmdType === CMD.ATTACK_MOVE ? 'red' : 'white';
      renderer.pingOrderMarker?.(x, z, y, tint, { forceMove: cmdType === CMD.MOVE });
    },
    onAbilityHold: null,
    canInteract: () => playerCanInspect(),
    // Gestures + arrows + menus stay up while paused / story; submit still drops.
    // Spectators / replay inspect only - no order arrows.
    canIssueCommands: () => !isObservingBoard() && playerCanInspect(),
    getAgoras: () => session.agoras ?? [],
    getBuildings: () => session.buildings ?? [],
    getDoors: () => session.doors ?? [],
    getField: () => session.field ?? null,
    onBuildingSelected: (sel, _ptr, all) => {
      const list = all ?? (sel ? [sel] : null);
      selectedBuildings = list ? list.slice() : [];
      syncBuildingHighlight(list);
      syncRallyFlagMarkers();
      syncWorkRadiusRing();
      if (viewFollow?.isApplying?.()) return;
      engageSelectionFollow();
      if (isObservingBoard()) {
        closeRadial();
        return;
      }
      if (sel && list && list.length === 1 && sel.kind === 'agora') {
        const a = session.agoras?.[sel.index];
        if (a && (a.owner | 0) === localPlayerId) {
          openRadialForAgora(sel.index);
          return;
        }
      }
      if (sel && list) {
        const group = ownedActionBuildingGroup(list, session.buildings, localPlayerId);
        if (group) {
          const primary =
            sel.kind === 'building' && group.indices.includes(sel.index | 0)
              ? sel.index | 0
              : group.indices[0];
          openActionRadialForBuilding(primary, group.indices);
          return;
        }
      }
      closeRadial();
    },
    getPlacingType: () => placingType,
    setPlacingType: (t) => {
      applyPlacingType(t);
    },
    getOwnerBank: () => ownerResourcesFrom(session.resources, localPlayerId),
    onComboPlacement: (type, entities) => {
      comboPlaceEntities = type === 'agora' && entities?.length ? entities.slice() : null;
    },
    isPlacingRally: () => placingRally,
    rallyHopCap: () =>
      ownerHasDrayage(localPlayerId) ? RALLY_EXTRA_HOP_MAX_DRAYAGE : RALLY_EXTRA_HOP_MAX,
    onBuildingWaypoint: (armed) => {
      buildingWaypointPreview = !!armed;
      if (!buildingWaypointPreview) {
        if (!placingRally) {
          ghostPathTileKey = -1;
          ghostPathPoints = null;
          renderer.setRallyGhost?.(null);
          syncRallyFlagMarkers();
        }
        return;
      }
      syncRallyFlagMarkers();
      showUnsetWaypointPreview(waypointPreviewBuilding());
    },
    onRallyMove: (x, z, hopFrom = -1, from = null) => {
      if (!placingRally && !buildingWaypointPreview) return;
      const b = placingRally
        ? session.buildings?.[actionBuildingIndex]
        : waypointPreviewBuilding();
      if (!b) return;
      setRallyGhostAt(b, x, z, placingRally ? -1 : hopFrom, placingRally ? null : from);
    },
    onRallyConfirm: (x, z) => {
      if (!playerCanIssueCommands()) return;
      if (!placingRally || actionBuildingIndex < 0 || localPlayerId < 0) return;
      const b = session.buildings?.[actionBuildingIndex];
      if (!b || !isRallyBeyondBuilding(b.type, b.x, b.z, x, z)) {
        // Keep placement open until the point clears the footprint.
        return;
      }
      session.submitCommand({
        type: CMD.SET_RALLY,
        playerId: localPlayerId,
        buildingIndex: actionBuildingIndex,
        buildingIndices: liveActionIndices(),
        tx: fx.fromFloat(x),
        ty: fx.fromFloat(z),
        order: ORDER.ATTACK_MOVE,
      });
      endRallyPlacement();
      openActionRadialForBuilding(actionBuildingIndex, actionBuildingIndices);
      renderer.pingOrderMarker?.(x, z, undefined, 'red', { forceMove: false });
    },
    clearRallyPlacement: () => {
      endRallyPlacement();
    },
    onRallyCancel: () => {
      const bi = actionBuildingIndex;
      const group = actionBuildingIndices.slice();
      endRallyPlacement();
      if (bi >= 0) openActionRadialForBuilding(bi, group);
    },
    getPlacementYaw: () => placingYaw,
    setPlacementYaw: (yaw) => {
      if (Number.isFinite(yaw)) placingYaw = yaw;
    },
    onPlacementMove: (x, z, yaw = placingYaw) => {
      if (!placingType) return null;
      const yawRad = Number.isFinite(yaw) ? yaw : placingYaw;
      placingYaw = yawRad;
      const preview = syncPlacementGhost(x, z, yawRad);
      if (!preview) return null;
      return {
        x: fx.toFloat(preview.snapped.x),
        z: fx.toFloat(preview.snapped.z),
        valid: preview.valid,
      };
    },
    onPlacementParked: (on) => {
      applyPlacementParked(on);
    },
    onPlacementConfirm: (x, z, yaw = placingYaw) => {
      if (!playerCanIssueCommands()) return false;
      if (!placingType) return false;
      const type = placingType;
      const yawRad = Number.isFinite(yaw) ? yaw : placingYaw;
      placingYaw = yawRad;
      const preview = syncPlacementGhost(x, z, yawRad);
      if (!preview?.valid) {
        // Ghost stays, tinted for a blocked tile or a cost the bank can't cover.
        applyPlacementParked(true);
        return false;
      }
      const comboIds = type === 'agora' ? (comboPlaceEntities ?? []) : null;
      session.submitCommand({
        type: CMD.PLACE_BUILDING,
        playerId: localPlayerId,
        buildingType: type,
        tx: preview.snapped.x,
        ty: preview.snapped.z,
        yaw: fx.fromFloat(yawRad),
        ...(comboIds ? { entities: comboIds } : {}),
      });
      // Multi-place: keep type + yaw; ghost follows on next move.
      // Agora found is a one-shot combo - close placement after the stamp.
      renderer.setBuildingGhost?.(null);
      placingGhostX = null;
      placingGhostZ = null;
      placingSnapX = null;
      placingSnapZ = null;
      applyPlacementParked(false);
      renderer.setBuildingRadialPlacingValid?.(null);
      if (type === 'agora') {
        applyPlacingType(null);
        return true;
      }
      const bank = ownerResourcesFrom(session.resources, localPlayerId);
      const spent = getBuildingCost(type);
      const afterSpend = { ...bank };
      for (let k = 0; k < RESOURCE_KINDS.length; k++) {
        const kind = RESOURCE_KINDS[k];
        const n = spent[kind] | 0;
        if (n) afterSpend[kind] = (afterSpend[kind] | 0) - n;
      }
      if (!canAffordBank(afterSpend, spent)) {
        applyPlacingType(null);
      }
      if (lastAgoraIndex >= 0) {
        inputApi.setSelectedBuilding?.({ kind: 'agora', index: lastAgoraIndex });
      }
      return true;
    },
    onPlacementCancel: () => {
      applyPlacingType(null);
      renderer.unlockBuildingRadialCategory?.();
      if (lastAgoraIndex >= 0) {
        inputApi.setSelectedBuilding?.({ kind: 'agora', index: lastAgoraIndex });
      }
    },
    isRadialOpen: () => isAnyRadialOpen(),
    getRadialStickTargets: () => renderer.getRadialStickTargets?.() ?? null,
    onRadialStickHover: (pick) => renderer.hoverRadialPick?.(pick, !placingType),
    onRadialCancel: () => closeRadial(),
    pickRadialOption: (cx, cy) => renderer.pickBuildingRadial?.(cx, cy) ?? null,
    onRadialPick: (picked) => {
      if (!picked) return;
      const accept = playerCanIssueCommands();
      if (typeof picked === 'string') {
        applyPlacingType(picked);
        placingYaw = 0;
        placingYawVisual = 0;
        renderer.setBuildingGhost?.(null);
        return;
      }
      if (picked.kind === 'unit') {
        if (!accept) return;
        renderer.setActionRadialArmed?.(null);
        if (actionBuildingIndex < 0 || localPlayerId < 0) return;
        const capable = [];
        const group = liveActionIndices();
        for (let k = 0; k < group.length; k++) {
          const i = group[k];
          const site = session.buildings?.[i];
          if (site && buildingOffersMenuItem(site.type, 'unit', picked.id)) capable.push(i);
        }
        const target = pickLeastLoadedIndex(capable, session.buildings);
        if (target < 0) return;
        session.submitCommand({
          type: CMD.QUEUE_TRAIN,
          playerId: localPlayerId,
          buildingIndex: target,
          unitKey: picked.id,
        });
        return;
      }
      if (picked.kind === 'upgrade') {
        if (!accept) return;
        renderer.setActionRadialArmed?.(null);
        if (actionBuildingIndex < 0 || localPlayerId < 0) return;
        const techId = picked.id;
        if (!techId) return;
        // Already owned - pad is dull; ignore re-queue.
        if (researchedUpgradeIdsFor(localPlayerId).includes(techId)) return;
        const group = liveActionIndices();
        if (groupHasUpgradeQueued(group, session.buildings, techId)) return;
        const capable = [];
        for (let k = 0; k < group.length; k++) {
          const i = group[k];
          const site = session.buildings?.[i];
          if (site && buildingOffersMenuItem(site.type, 'upgrade', techId)) capable.push(i);
        }
        const target = pickFirstBuiltIndex(capable, session.buildings);
        if (target < 0) return;
        session.submitCommand({
          type: CMD.RESEARCH,
          playerId: localPlayerId,
          buildingIndex: target,
          techId,
        });
        return;
      }
      if (picked.kind === 'building') {
        const buildingAction = radialBuildingPickAction(picked, {
          buildRadialOpen: renderer.isBuildingRadialOpen?.() ?? false,
        });
        if (buildingAction === 'place') {
          if (
            menuGateState({
              cost: getBuildingCost(picked.id),
              requires: getBuildingRequires(picked.id),
              bank: ownerResourcesFrom(session.resources, localPlayerId),
              ownedTypes: ownedBuildingTypesFor(localPlayerId),
            }) === 'locked'
          ) {
            return;
          }
          applyPlacingType(picked.id);
          placingYaw = 0;
          placingYawVisual = 0;
          renderer.setBuildingGhost?.(null);
          return;
        }
        if (!accept) return;
        renderer.setActionRadialArmed?.(null);
        if (actionBuildingIndex < 0 || localPlayerId < 0) return;
        const upgradeId = picked.id;
        if (!upgradeId) return;
        const group = liveActionIndices();
        const capable = [];
        for (let k = 0; k < group.length; k++) {
          const i = group[k];
          const site = session.buildings?.[i];
          if (site && buildingOffersMenuItem(site.type, 'building', upgradeId)) capable.push(i);
        }
        const target = pickFirstBuiltIndex(capable, session.buildings);
        if (target < 0) return;
        session.submitCommand({
          type: CMD.UPGRADE_BUILDING,
          playerId: localPlayerId,
          buildingIndex: target,
          upgradeId,
        });
        return;
      }
      if (picked.kind === 'pause') {
        if (!accept) return;
        const group = liveActionIndices();
        let anyWork = false;
        let anyUnpaused = false;
        for (let k = 0; k < group.length; k++) {
          const site = session.buildings?.[group[k]];
          if (!buildingHasWork(site)) continue;
          anyWork = true;
          if (!site.prodPaused) anyUnpaused = true;
        }
        if (!anyWork || localPlayerId < 0) return;
        renderer.setActionRadialArmed?.(null);
        const paused = anyUnpaused ? 1 : 0;
        for (let k = 0; k < group.length; k++) {
          const i = group[k];
          if (!buildingHasWork(session.buildings?.[i])) continue;
          session.submitCommand({
            type: CMD.PAUSE_TRAIN,
            playerId: localPlayerId,
            buildingIndex: i,
            paused,
          });
        }
        return;
      }
      if (picked.kind === 'rally') {
        if (!accept) return;
        beginRallyPlacement();
        return;
      }
      if (picked.kind === 'cancel') {
        const group = liveActionIndices();
        const tracks = renderer.getActionRadialTracks?.() ?? {};
        const hasWork = Object.values(tracks).some(
          (t) =>
            (t?.count | 0) > 0 ||
            (t?.extra | 0) > 0 ||
            (t?.progress ?? 0) > 0,
        );
        let anySite = false;
        for (let k = 0; k < group.length; k++) {
          const site = session.buildings?.[group[k]];
          if (site?.built === 0 && (site.hp == null || (site.hp | 0) > 0)) {
            anySite = true;
            break;
          }
        }
        if (!hasWork && !anySite) return;
        if (renderer.getActionRadialArmed?.() === 'cancel') {
          if (!accept) return;
          if (localPlayerId >= 0) {
            for (let k = 0; k < group.length; k++) {
              const i = group[k];
              const site = session.buildings?.[i];
              if (!site) continue;
              const isSite =
                site.built === 0 && (site.hp == null || (site.hp | 0) > 0);
              if (isSite) {
                session.submitCommand({
                  type: CMD.CANCEL_CONSTRUCTION,
                  playerId: localPlayerId,
                  buildingIndex: i,
                });
              } else if (buildingHasWork(site)) {
                session.submitCommand({
                  type: CMD.CANCEL_TRAIN,
                  playerId: localPlayerId,
                  buildingIndex: i,
                });
              }
            }
          }
          renderer.setActionRadialArmed?.(null);
        } else {
          renderer.setActionRadialArmed?.('cancel');
        }
        return;
      }
      if (picked.kind === 'close') {
        // While a ghost is up this control is Cancel: leave placement and
        // return to the build menu. Otherwise it closes the menu.
        if (placingType) {
          inputApi.cancelPlacement?.();
          return;
        }
        closeRadial();
        return;
      }
      if (picked.kind === 'category') {
        // Lock the page and drop any in-progress ghost so hover can browse again.
        applyPlacingType(null);
        renderer.setBuildingRadialCategory?.(picked.id, true);
        return;
      }
    },
    onRadialHover: (cx, cy) =>
      renderer.hoverBuildingRadial?.(cx, cy, !placingType),
    hitRadial: (cx, cy) => renderer.hitBuildingRadial?.(cx, cy) ?? false,
    hitRadialHub: (cx, cy) => renderer.hitBuildingRadialHub?.(cx, cy) ?? false,
  });

  const screenshotHud = createScreenshotHud({
    onPress: () => {
      sideMenu.close();
      closeRadial();
      inputApi.cancelPlacement?.();
      applyPlacingType(null);
    },
    onChange: (hidden) => {
      document.body.classList.toggle(SCREENSHOT_HUD_CLASS, hidden);
      renderer.setScreenshotHudHidden?.(hidden);
      if (!hidden) {
        syncWorkRadiusRing();
        syncBuildingHighlight(selectedBuildings.length ? selectedBuildings : null);
      }
    },
  });
  const unitKeyHold = createQueueHoldTimer();
  const castKeyHold = createQueueHoldTimer({
    delay: HELD_CAST_INITIAL_MS,
    interval: HELD_CAST_REPEAT_MS,
  });
  let castKeyCount = 0;
  const castKeySet = new Set(MENU_OPTION_KEYS);
  function fireKeyboardCast() {
    const c = orderAimClient();
    if (c) inputApi.castAbilityAt?.(c.clientX, c.clientY, 'keyboard');
  }
  function noteCastKeyDown() {
    castKeyCount += 1;
    if (castKeyCount !== 1) return;
    fireKeyboardCast();
    castKeyHold.start('cast', fireKeyboardCast);
  }
  function noteCastKeyUp() {
    castKeyCount = Math.max(0, castKeyCount - 1);
    if (castKeyCount === 0) castKeyHold.stop();
  }
  function isPlayPaused() {
    if (replayCtl.isWatching?.()) {
      const speed = replayCtl.getHead?.()?.speed;
      return speed == null || speed === 0;
    }
    return Boolean(session.playPaused);
  }

  /** Spectators and a second human without a lobby pause must not freeze lockstep. */
  function canTogglePause() {
    if (replayCtl.isWatching?.()) return true;
    const lobby = observerLobby?.getState?.();
    if (lobby && (lobby.phase === 'playing' || lobby.phase === 'starting')) {
      return !(lobby.watching || session.role === 'spectator');
    }
    const others = (session.humanPlayers || []).some((id) => (id | 0) !== (session.localPlayerId | 0));
    if (others && session.role === 'player' && !session.watchingReplay) return false;
    return true;
  }

  function togglePlayPause() {
    if (replayCtl.togglePlay()) {
      menuPauseShown = isPlayPaused();
      sideMenu.paintPause?.();
      return;
    }
    if (observerLobby?.toggleMatchPause?.()) {
      paintPlayPaused();
      return;
    }
    // One client freezing lockstep stops its tick confirms. The other side
    // waits, then forfeits, and the eliminate tick never arrives.
    if (!canTogglePause()) return;
    session.pauseLockstep = !session.pauseLockstep;
    session.playPaused = session.pauseLockstep;
    if (session.pauseLockstep) session.simAcc = 0;
    renderer.setFxPaused?.(session.pauseLockstep);
    paintPlayPaused();
    paintStatus();
  }
  inputApi.togglePlayPause = togglePlayPause;

  window.addEventListener('keydown', (e) => {
    if ((sideMenu.isHelpOpen?.() || sideMenu.isSkinsOpen?.()) && e.code !== 'Escape') {
      const inSkinControl = sideMenu.isSkinsOpen?.()
        && e.target instanceof Element
        && e.target.closest('#skins_pop select, #skins_pop a, #skins_pop button');
      if (!inSkinControl) e.preventDefault();
      return;
    }
    if (followSpectatorFromNumber(e)) return;
    if (inputApi.handleControlGroupKeyDown?.(e)) return;
    if (e.code === 'Space') {
      if (isCameraFollowTypingTarget(document.activeElement)) return;
      e.preventDefault();
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!bootInteractive) return;
      if (spaceFollowHeld) {
        releaseSpaceFollow();
        return;
      }
      spaceFollowHeld = true;
      engageSelectionFollow();
      renderer.cameraController?.tick?.(16);
      return;
    }
    if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.code === 'Equal' || e.code === 'NumpadAdd') {
      if (isCameraFollowTypingTarget(document.activeElement)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const slower = e.code === 'Minus' || e.code === 'NumpadSubtract';
      if (replayCtl.nudgeSpeed(slower ? -1 : 1)) {
        e.preventDefault();
        return;
      }
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.repeat) {
      if (unitKeyHold.key || castKeySet.has(e.code)) e.preventDefault();
      return;
    }
    if (e.code === 'KeyO') {
      if (isCameraFollowTypingTarget(document.activeElement)) return;
      e.preventDefault();
      if (screenshotHud.isLocked()) {
        screenshotHud.setLocked(false);
        return;
      }
      screenshotHud.press();
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (sideMenu.closeSkins?.()) return;
      if (sideMenu.closeHelp?.()) return;
      if (screenshotHud.isHidden()) return;
      if (placingType) {
        inputApi.cancelPlacement?.();
        return;
      }
      if (isAnyRadialOpen()) {
        closeRadial();
        return;
      }
      void sideMenu.handleEscape?.();
      return;
    }
    if (e.code === 'KeyB' || e.code === 'Backquote') {
      if (isCameraFollowTypingTarget(document.activeElement)) return;
      e.preventDefault();
      openOwnAgoraMenu();
      return;
    }
    const menuPick = menuHotkeyPick(renderer.getRadialStickTargets?.() ?? null, e.code);
    if (menuPick !== undefined) {
      if (isCameraFollowTypingTarget(document.activeElement)) return;
      e.preventDefault();
      if (!bootInteractive || !menuPick) return;
      inputApi.confirmRadialPick?.(menuPick);
      const unitId = unitQueueKey(menuPick);
      if (unitId) {
        const code = e.code;
        unitKeyHold.start(code, () => {
          const again = menuHotkeyPick(renderer.getRadialStickTargets?.() ?? null, code);
          if (unitQueueKey(again) !== unitId) {
            unitKeyHold.stop();
            return;
          }
          inputApi.confirmRadialPick?.(again);
        });
      } else {
        unitKeyHold.stop();
      }
      return;
    }
    if (castKeySet.has(e.code)) {
      if (isCameraFollowTypingTarget(document.activeElement)) return;
      e.preventDefault();
      if (!bootInteractive) return;
      noteCastKeyDown();
      return;
    }
    if (e.code === 'KeyU') {
      e.preventDefault();
      renderer.toggleTileGrid();
      return;
    }
    if (e.code === 'KeyI') {
      e.preventDefault();
      const on = renderer.togglePickHitboxes?.();
      if (typeof on === 'boolean') {
        console.info('[pick hitboxes]', on ? 'on' : 'off');
        setStatusText(on ? 'Pick hitboxes on' : 'Pick hitboxes off');
      }
      return;
    }
    if (e.code === 'KeyM') {
      if (isCameraFollowTypingTarget(document.activeElement)) return;
      e.preventDefault();
      const { muted, level } = toggleVolumeMute();
      setVolume(level);
      sideMenu.refresh();
      setStatusText(muted ? 'Muted' : `Volume ${level}%`);
      return;
    }
    if (e.code === 'KeyP') {
      e.preventDefault();
      togglePlayPause();
      return;
    }
    if (e.code === 'F9') {
      e.preventDefault();
      liteExplorer.toggle();
    }
  });
  /**
   * While spectating, 1–9 then 0 follow the sheet rows in paint order.
   * Players keep those keys for control groups.
   */
  function followSpectatorFromNumber(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
    const active = document.activeElement;
    const tag = active instanceof Element ? active.tagName : '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      || (active instanceof HTMLElement && active.isContentEditable);
    if (typing) return false;
    const index = observerSheetIndexFromCode(e.code);
    if (index == null) return false;
    const observing = session.role === 'spectator' || (localPlayerId | 0) < 0;
    const owners = observerData.sheetOwners?.() ?? [];
    if (!observing || !owners.length) return false;
    e.preventDefault();
    if (active instanceof HTMLElement && tag === 'BUTTON') active.blur();
    if (e.repeat || !bootInteractive || index >= owners.length) return true;
    const owner = owners[index] | 0;
    if (session.watchingReplay) engageReplayCamOwner(owner);
    else viewFollow?.followOwner?.(owner);
    return true;
  }

  window.addEventListener('keyup', (e) => {
    if (castKeySet.has(e.code)) noteCastKeyUp();
    unitKeyHold.stop(e.code);
    inputApi.handleControlGroupKeyUp?.(e);
    if (e.code === 'KeyO') screenshotHud.release();
  }, true);
  document.addEventListener('focusin', (e) => {
    if (isCameraFollowTypingTarget(e.target)) {
      releaseSpaceFollow();
      unitKeyHold.stop();
      castKeyHold.stop();
      castKeyCount = 0;
    }
  });
  window.addEventListener('blur', () => {
    unitKeyHold.stop();
    castKeyHold.stop();
    castKeyCount = 0;
    releaseSpaceFollow();
    screenshotHud.release();
    renderer.cameraController?.takeUserAim?.();
  });
  window.addEventListener('focus', () => {
    renderer.cameraController?.takeUserAim?.();
  });
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    viewFollow?.setPageHidden?.(hidden);
    renderer.cameraController?.takeUserAim?.();
    if (hidden) {
      unitKeyHold.stop();
      castKeyHold.stop();
      castKeyCount = 0;
      releaseSpaceFollow();
      screenshotHud.release();
    }
  });
  function placeLadderHill(match) {
    const presence = kothShard?.getLobbyPresence?.();
    if (presence?.inLobby && presence.matchId && presence.matchId !== match.matchId) {
      kothShard.leaveLiveLobby?.();
    }
    if (match.role === 'host') {
      kothShard?.startLadderHill?.(match.matchId);
      return;
    }
    kothShard?.joinLiveLobby?.(match.matchId, match.hostUserId);
    if (match.role !== 'spectator') kothShard?.claimSeatWhenReady?.();
  }

  const kothLobbyOpts = {
    kothShard,
    onLeaveSolo: () => leaveLoadingScreenSolo(ctxRef?.current),
    onRestoreBackdrop: () => restoreMenuSkirmishBackdrop(ctxRef?.current),
    onCloseMenu: () => sideMenu.close(),
    onLobbyVisible: () => ladderUi.close(),
  };

  if (kothShard) {
    const gameLobby = createGameLobby({
      getP2p: () => kothShard.getP2p(),
      subscribeBroadcast: (fn) => kothShard.subscribeBroadcast(fn),
      onChange: () => {
        lobbyUi.refresh();
        kothLobbyUi.refresh();
      },
    });
    const matchLobby = createMatchLobby({
      getP2p: () => kothShard.getP2p(),
      getUserId: () => kothShard.getUserId(),
      gameLobby,
      subscribeBroadcast: (fn) => kothShard.subscribeBroadcast(fn),
      subscribeLobbyMessage: (fn) => kothShard.subscribeLobbyMessage(fn),
      subscribeDataMessage: (fn) => kothShard.subscribeDataMessage(fn),
      subscribePeerConnected: (fn) => kothShard.subscribePeerConnected(fn),
      subscribePeerDisconnected: (fn) => kothShard.subscribePeerDisconnected(fn),
      subscribeMatchLobbyConnected: (fn) => kothShard.subscribeMatchLobbyConnected(fn),
      onChange: () => {
        // A room that has not played yet must not inherit the menu or 1v1 AI score.
        if (matchLobby.isActive() && !matchLobby.hasPlayed()) clearMatchScore();
        lobbyUi.refresh();
        kothLobbyUi.refresh();
        ladderUi.refresh();
        sideMenu.paintPause?.();
      },
      onRankedLeave: (userId) => noteLadderDisconnect(userId, rememberLadderId()),
      onRankedDisconnect: (userId) => beginLadderDisconnect(userId, rememberLadderId(), session),
      onRankedDisconnectClear: () => cancelLadderDisconnect(),
      onRankedDisconnectLoss: (userId) => confirmLadderDisconnect(userId, rememberLadderId(), session),
      onRankedForfeit: () => noteLadderSelfForfeit(rememberLadderId(), session),
      onRankedForfeitBy: (userId) => noteLadderForfeitBy(userId, rememberLadderId(), session),
      onRankedPregameEnd: () => ladderUi.requeue?.(),
      onChat: () => chatHud.refresh(),
      onActiveChange: (active) => kothShard.setLobbyMatchHold?.(active),
      onStartMatch: (snap) => startLobbyMatch(ctxRef.current, snap, kothShard, matchLobby, sideMenu),
      onChapter: (msg) => ctxRef.current?.onChapterVote?.(msg),
      onSurrender: () => ctxRef.current?.surrenderAdventure?.(),
      onLeaveMatch: () => {
        matchLobby.detachSession();
        kothShard.setLobbyMatchHold?.(false);
        return restoreMenuSkirmishBackdrop(ctxRef.current);
      },
      onStartAborted: () => {
        matchLobby.detachSession();
        if (!matchLobby.isActive()) kothShard.setLobbyMatchHold?.(false);
        return restoreMenuSkirmishBackdrop(ctxRef.current, { force: true });
      },
      onAbortMatch: async (reason) => {
        matchLobby.detachSession();
        kothShard.setLobbyMatchHold?.(false);
        await restoreMenuSkirmishBackdrop(ctxRef.current);
        setStatusText(reason);
      },
    });
    observerLobby = matchLobby;
    kothLobbyUi = setupKothLobby({
      ...kothLobbyOpts,
      gameLobby,
      matchLobby,
    });
    let ladderQueued = false;
    refreshLobbyUnderSplash = () => lobbyUi.refresh?.();
    closeMenuForSplash = () => sideMenu.close();
    lobbyUi = setupLobbyUi({
      gameLobby,
      matchLobby,
      isKothLive: () => kothShard.getLobbyPresence?.()?.browsing === false,
      isLadderQueued: () => ladderQueued,
      getUserId: () => kothShard.getUserId(),
      onDismissSoloScore: () => restoreMenuSkirmishBackdrop(ctxRef.current),
      onCloseMenu: () => sideMenu.close(),
      onLobbyVisible: () => ladderUi.close(),
      onFollowReplay: (userId) => viewFollow?.toggleUser?.(userId),
      getFollowUser: () => viewFollow?.userTarget?.() ?? null,
      getKing: () => shownKing(session.koth),
    });
    ladderUi = setupLadderDialog({
      matchLobby,
      getUserId: () => kothShard.getUserId(),
      onCloseMenu: () => sideMenu.close(),
      onKothPlace: placeLadderHill,
      inKothLobby: () => kothShard.getLobbyPresence?.()?.browsing === false,
      onQueueChange(on) {
        ladderQueued = Boolean(on);
        lobbyUi.refresh();
      },
    });
    setInterval(() => {
      const assignment = getLadderAssignment();
      if (!assignment || assignment.board !== 'koth' || !assignment.matchId) return;
      const presence = kothShard.getLobbyPresence?.();
      if (!presence || presence.browsing || presence.matchId !== assignment.matchId) return;
      const seated = (presence.players || []).filter((player) => player.userId && !player.spectator);
      if (!seated.length) return;
      const mine = kothShard.getUserId?.();
      const listed = seated.find((player) => player.userId === assignment.hostUserId);
      const keeper = listed || seated.reduce((best, player) => (
        (player.playerId | 0) < (best.playerId | 0) ? player : best
      ), seated[0]);
      if (!mine || keeper.userId !== mine) return;
      const rated = assignment.players || [];
      let rating;
      if (rated.length) {
        let sum = 0;
        for (const player of rated) sum += player.rating | 0;
        rating = Math.round(sum / rated.length);
      }
      void postHill({
        matchId: assignment.matchId,
        hostUserId: keeper.userId,
        hostPlayerId: assignment.hostPlayerId || assignment.you,
        seated: presence.activeCount ?? seated.length,
        spectators: presence.spectatorCount | 0,
        ...(rating != null ? { rating } : {}),
      });
    }, 5000);
  } else {
    kothLobbyUi = setupKothLobby(kothLobbyOpts);
  }

  chatHud = setupChatHud({
    getUserId: () => kothShard?.getUserId?.() ?? null,
    // Prefer a custom 1v1/teams/adventure room; otherwise the KOTH shard.
    // Story lines are local and do not require either.
    resolveChat: () => {
      if (observerLobby?.isActive?.()) {
        return {
          active: true,
          send: (text) => observerLobby.sendChat(text),
          log: () => observerLobby.getChatLog(),
        };
      }
      if (kothShard?.isChatActive?.()) {
        return {
          active: true,
          send: (text) => kothShard.sendChat(text),
          log: () => kothShard.getChatLog(),
        };
      }
      return null;
    },
  });
  if (queuedStory.length) chatHud.noteStory(queuedStory.splice(0));
  kothShard?.subscribeChat(() => chatHud.refresh());

  watchCornerStack();
  replayCtl = createReplayController({
    getCtx: () => ctxRef.current,
    applyLiveConfig,
    loadGarden: loadGardenJson,
    setStatus: setStatusText,
    parkLobby: () => lobbyUi.setOverlayParked?.(true),
    unparkLobby: () => {
      const over = document.getElementById('match-over');
      if (over) over.hidden = false;
      lobbyUi.setOverlayParked?.(false);
    },
    getKothShard: () => kothShard,
    onReplayWatch: (on) => observerLobby?.setReplayWatch?.(on),
  });
  replayCtl.bind();
  observerData.setFollowHandler?.((owner) => {
    if (session.watchingReplay) {
      setReplayCamOwner(owner);
      return;
    }
    viewFollow?.toggleOwner?.(owner);
  });
  viewFollow = createViewFollow({
    sample: () => {
      const head = replayCtl.getHead?.();
      const sel = inputApi.getFollowSelection?.() ?? { units: [], buildings: [] };
      return {
        from: kothShard?.getUserId?.() ?? null,
        playerId: localPlayerId,
        tick: replayViewTick(),
        pose: renderer.cameraController?.getPose?.() ?? {},
        units: sel.units,
        buildings: sel.buildings,
        replay: head?.open ? { tick: head.tick, speed: head.speed } : null,
      };
    },
    send: (msg) => {
      if (observerLobby?.isActive?.()) observerLobby.sendView?.(msg);
      else kothShard?.sendView?.(msg);
    },
    shouldPublish: () => {
      const lobbyOn = Boolean(observerLobby?.isActive?.());
      if (replayCtl.getHead?.().open && lobbyOn) return true;
      if (session.role !== 'player') return false;
      return lobbyOn || Boolean(kothShard?.inLiveMatch?.());
    },
    shouldRecord: () => session.role === 'player' && !session.watchingReplay && Boolean(session.replayConfig),
    record: (msg) => {
      if (!session.replayCams) session.replayCams = [];
      noteReplayCam(session.replayCams, {
        tick: Number.isFinite(Number(msg.t)) ? (msg.t | 0) : (session.confirmedTick | 0),
        pid: msg.pid | 0,
        x: msg.x,
        z: msg.z,
        r: msg.r,
        a: msg.a,
      });
    },
    localUserId: () => kothShard?.getUserId?.() ?? null,
    localOwner: () => localPlayerId,
    lobbyActive: () => Boolean(observerLobby?.isActive?.()),
    roomId: () => observerLobby?.getState?.()?.roomId ?? null,
    kothMatchId: () => kothShard?.getMatchId?.() ?? null,
    applySelection: (msg) => {
      inputApi.applyFollowSelection?.(msg.u, unpackBuildings(msg.b));
    },
    applyReplay: (msg) => {
      if (msg.rt == null) return;
      replayCtl.followRemote?.(msg.rt, msg.rs || 0);
    },
    onTarget: () => {
      if (viewFollow?.isFollowing?.()) replayCamOwner = null;
      lobbyUi.refresh?.();
      paintResources();
      stampFog();
    },
  });
  kothShard?.subscribeDataMessage?.((msg) => {
    noteRemoteReplayCam(msg);
    viewFollow?.receive?.(msg);
  });
  kothShard?.subscribeLobbyMessage?.((msg) => {
    noteRemoteReplayCam(msg);
    viewFollow?.receive?.(msg);
  });

  // Walk everyone so idle→walk skinning is under load (not just idle poses).
  if (animStress > 0) {
    const world = session.state;
    const entities = [];
    const tx = [];
    const ty = [];
    for (let i = 0; i < world.count; i++) {
      if (!world.alive[i]) continue;
      entities.push(i);
      // Swap sides - two blocks march through each other.
      const destX = world.owner[i] === PLAYER ? 240 : -240;
      tx.push(fx.fromFloat(destX));
      ty.push(world.py[i]);
    }
    if (entities.length) {
      session.submitCommand({ type: CMD.MOVE, entities, tx, ty });
    }
  }

  const deathNoteMap = new Map();
  function armUnitDeath(i, world) {
    const kind = deathKindForType(world.type[i]);
    bufs.deathKind[i] = kind;
    bufs.deathFade[i] = 1;
    bufs.deathSeed[i] = (
      Math.imul(i + 1, 374761393) ^ Math.imul(world.px[i] | 0, 668265263) ^ (world.py[i] | 0)
    ) >>> 0;
    if (kind === DEATH_KIND.FLEE) {
      const note = deathNoteMap.get(i);
      if (note && Math.hypot(note.x, note.z) > 1e-4) {
        bufs.deathDirX[i] = note.x;
        bufs.deathDirZ[i] = note.z;
      } else {
        const fxv = fx.toFloat(world.faceX?.[i] || 0);
        const fzv = fx.toFloat(world.faceY?.[i] || 0);
        const len = Math.hypot(fxv, fzv);
        if (len > 1e-4) {
          bufs.deathDirX[i] = -fxv / len;
          bufs.deathDirZ[i] = -fzv / len;
        } else {
          const ang = ((i * 47) % 360) * Math.PI / 180;
          bufs.deathDirX[i] = Math.sin(ang);
          bufs.deathDirZ[i] = Math.cos(ang);
        }
      }
    }
  }

  const prevCommit = session.onCommit;
  session.onCommit = (tick, checksum) => {
    prevCommit?.(tick, checksum);
    markHudDirty(HUD_POP);
    // Presentation-only safety refresh. Five 20 Hz sim ticks = 4 Hz.
    if ((tick | 0) % 5 === 0) markHudDirty(HUD_ALL);
    const live = ctxRef.current;
    if (live?.pendingMatchStartCue && !session.replayingCatchUp && !session.watchingReplay) {
      live.pendingMatchStartCue = false;
      // Fresh table only - late-join catch-up lands on a high tick.
      if ((tick | 0) <= 2) playMatchStart();
    }
    // Reverse playback rewinds alive flags. Arming a death fade from that
    // would shrink units that are alive again in the pose being shown.
    if (!session.replayPoseHold) {
      const world = session.state;
      const { wasAlive, deathFade, deathKind } = bufs;
      const notes = session.takePendingDeathNotes?.();
      deathNoteMap.clear();
      if (notes) {
        for (let b = 0; b < notes.length; b++) {
          const batch = notes[b];
          if (!batch) continue;
          for (let k = 0; k < batch.length; k++) {
            const note = batch[k];
            deathNoteMap.set(note.id | 0, note);
          }
        }
      }
      for (let i = 0; i < session.count; i++) {
        if (world.alive[i]) {
          if (deathFade[i] > 0) {
            deathFade[i] = 0;
            deathKind[i] = DEATH_KIND.SHRINK;
          }
          wasAlive[i] = 1;
          continue;
        }
        if (wasAlive[i]) armUnitDeath(i, world);
        wasAlive[i] = 0;
      }
    }
    if (!session.resetting && !fieldSwapDepth && (session.count !== renderEntityCount || unitTypesChanged())) {
      renderEntityCount = session.count;
      renderer.setCount(renderEntityCount);
      syncDrawnEntities();
    }
    const hillPresence = kothShard?.getLobbyPresence?.();
    if (!(hillPresence?.inLobby && !hillPresence.parked)) noteHillBounties(session);
    if (
      session.kothMatchOver
      && !matchOverShown
      && !session.watchingReplay
      && !session.replayingCatchUp
    ) {
      matchOverShown = true;
      // A room that has not played yet must not pick up this table's score.
      // With no room open, the menu skirmish and 1v1 AI still show their card.
      const freshRoom = observerLobby?.isActive?.() && !observerLobby.hasPlayed?.();
      if (freshRoom) clearMatchScore();
      else {
        showMatchOver(session);
        if (!observerLobby?.getState?.()?.ranked) observerLobby?.returnToWaiting?.();
        armReplaySave(session, rosterNamesNow());
      }
      const shareWith = enterPostGameObserve(session);
      renderer.setFxPaused?.(true);
      inputApi?.setRole?.('spectator');
      setShareVisionWith(shareWith);
      lobbyUi.refresh();
      paintResources();
    }
    fogStampDue = true;
    refreshFoggedProps();
    syncAgoraOwnerPaint();
    updateColors();
  };

  let lastUnmappedRebuild = 0;
  // Compacting corpses out of the batches costs a full remap + pose rewrite, so let a
  // few accumulate first. A remap already happens on every spawn (count change).
  // The fraction is of units still alive or fading. Gating on the original army
  // left the last few thousand stress corpses in every shadow cascade.
  const CORPSE_COMPACT_MIN = 64;
  const CORPSE_COMPACT_FRACTION = 0.08;
  const CORPSE_COMPACT_MS = 1000;
  let lastCorpseCompact = 0;
  // Compact / unmapped rebuild reassigns thin-instance slots and does not move
  // matrices with them. Doing that after the pose write draws one frame from the
  // old slot - flyers drop to a zeroed corpse matrix, everyone else hitches.
  // Arm it here and run it at the start of the next frame, before poses.
  let remapBeforePose = false;
  let lastUnitZoomS = 1;
  /** Reused per-frame: selected living unit ids (health-bar / HUD order). */
  const selUnitIds = [];

  renderer.onFrame((deltaMs) => {
    const frameT0 = frameProf ? performance.now() : 0;
    if (frameProf) frameProf.inFrame = true;
    if (frameProf) profAdd('frameInterval', deltaMs);
    let profT = frameT0;
    const profSplit = frameProf
      ? (name) => {
          const now = performance.now();
          profAdd(name, now - profT);
          profT = now;
        }
      : null;
    inputApi.pollGamepad?.();
    tickPlacementYawVisual(deltaMs);
    // Keep FX clocks in sync with pause (catch-up / KOTH also toggle pauseLockstep).
    renderer.setFxPaused?.(session.pauseLockstep);
    paintPlayPaused();
    matchStory.tick(deltaMs);
    exitMarks.tick();
    renderer.cameraController?.tick?.(deltaMs);
    if (cameraLatency.enabled) cameraLatency.integrated();
    if (!document.hidden && renderer.cameraController?.takeUserAim?.()) {
      viewFollow?.userSteered?.();
      if (replayCamOwner != null) {
        replayCamOwner = null;
        paintResources();
        stampFog();
      }
    }
    const followedPose = viewFollow?.cameraPose?.(performance.now());
    if (followedPose) renderer.cameraController?.setPose?.(followedPose);
    else applyReplayCam();
    viewFollow?.publish?.(performance.now());
    session.pump(deltaMs);
    tickAdventureObjectives();
    if (pendingChapterUrl != null && !chapterHandoffPending && !matchStory.driving() && !chapterAdvanceBusy && !chapterProposeSent) {
      const url = pendingChapterUrl;
      if (url) proposeChapterAdvance(url);
      else {
        pendingChapterUrl = null;
        endAdventureMatch('Victory', 'Adventure complete');
        setStatusText('Adventure complete');
      }
    }
    profSplit?.('inputCameraSim');
    stampFogIfDue();
    if (frameProf) profT = performance.now();
    syncWorkRadiusRing();

    updateCatchupProgress(session);
    if (replayCtl.isWatching()) replayCtl.paint();
    if (session.replayingCatchUp) {
      paintStatus();
      updateColors();
    }

    fpsAcc += deltaMs;
    fpsFrames++;
    if (fpsAcc >= 500) {
      fpsDisplay = Math.round((fpsFrames * 1000) / fpsAcc);
      fpsAcc = 0;
      fpsFrames = 0;
      markHudDirty(HUD_SIDE);
    }
    const clockTick =
      session.replayClockTick != null ? session.replayClockTick : session.confirmedTick;
    const clockBucket = Math.floor((clockTick | 0) / 20);
    if (clockBucket !== lastHudClockBucket) {
      lastHudClockBucket = clockBucket;
      markHudDirty(HUD_CLOCK);
    }
    paintDirtyHud();

    const alpha = session.displayAlpha;
    const { prev, cur, displayTick } = session.displaySnapshots();
    if (inputLatency.enabled) inputLatency.eligible(displayTick);
    if (!prev || !cur) {
      if (cameraLatency.enabled) cameraLatency.rendered();
      finishFrameProf(frameT0);
      return;
    }

    // A/B: skip pose loop + health/auras when units are hidden.
    if (renderer.getUnitsEnabled && !renderer.getUnitsEnabled()) {
      pushSelectionFollow();
      renderer.commit();
      if (inputLatency.enabled) inputLatency.rendered(displayTick);
      if (cameraLatency.enabled) cameraLatency.rendered();
      finishFrameProf(frameT0);
      return;
    }

    // Keep the outgoing units on the outgoing board until setField cuts over.
    // Posing the new sim during the load is what left models hanging in the void.
    if (session.resetting || fieldSwapDepth) {
      renderer.commit();
      if (inputLatency.enabled) inputLatency.rendered(displayTick);
      if (cameraLatency.enabled) cameraLatency.rendered();
      finishFrameProf(frameT0);
      return;
    }

    const dt = Math.min(0.05, deltaMs / 1000);
    const followCam = spaceFollowHeld || isObservingBoard();

    let colorsDirty = false;
    let corpses = 0;
    const drawStats = { p0: 0, p1: 0, unmapped: 0 };
    const n = session.count;
    const world = session.state;
    const {
      selected, wasSelected, deathFade, deathKind, deathDirX, deathDirZ, deathSeed, facingYaw, selSpinYaw, selSpinVel,
      ringX, ringZ, ringSize, ringTint,
      colors, renderX, renderY, renderZ,
      poseX, poseZ, poseYaw, poseSize, poseLoft, poseMoving, poseCarrying, poseChopping, poseAttacking, poseWalkQ, poseValid,
      cacheGx, cacheGz, cacheGy,
      fogHidden,
    } = bufs;

    fogHidden.fill(0);
    selUnitIds.length = 0;
    for (let i = 0; i < n; i++) {
      if (!world.alive[i]) continue;
      let owner = world.owner[i];
      let hx = prev.x[i] + (cur.x[i] - prev.x[i]) * alpha;
      let hz = prev.z[i] + (cur.z[i] - prev.z[i]) * alpha;
      const carrier = world.carriedBy?.[i] ?? -1;
      if (carrier >= 0 && carrier < n && world.alive[carrier]) {
        owner = world.owner[carrier];
        hx = prev.x[carrier] + (cur.x[carrier] - prev.x[carrier]) * alpha;
        hz = prev.z[carrier] + (cur.z[carrier] - prev.z[carrier]) * alpha;
      }
      if (fog.hidesHostile(owner, hx, hz)) fogHidden[i] = 1;
    }

    const zoomS = quantizedUnitZoomScale(renderer.unitZoomScale?.() ?? 1);
    if (zoomS !== lastUnitZoomS) {
      lastUnitZoomS = zoomS;
      poseValid.fill(0);
      ringX.fill(NaN);
    }
    const zoomFor = (d) => quantizedUnitZoomScale(renderer.unitZoomScale?.(d) ?? zoomS);

    const groundYCached = (i, x, z) => {
      if (
        Math.abs(cacheGx[i] - x) <= GROUND_XZ_EPS &&
        Math.abs(cacheGz[i] - z) <= GROUND_XZ_EPS &&
        Number.isFinite(cacheGy[i])
      ) {
        return cacheGy[i];
      }
      const gy = renderer.groundYAt?.(x, z) ?? 0;
      cacheGx[i] = x;
      cacheGz[i] = z;
      cacheGy[i] = gy;
      return gy;
    };

    const poseDirty = (i, x, z, yaw, size, loft, movingBit, carryingBit = 0, choppingBit = 0, walkQ = 20, attackingBit = 0) => {
      if (!poseValid[i]) return true;
      if (movingBit !== poseMoving[i]) return true;
      if (carryingBit !== poseCarrying[i]) return true;
      if (choppingBit !== poseChopping[i]) return true;
      if (attackingBit !== poseAttacking[i]) return true;
      if (walkQ !== poseWalkQ[i]) return true;
      const pdx = x - poseX[i];
      const pdz = z - poseZ[i];
      if (pdx * pdx + pdz * pdz > POSE_XZ_EPS_SQ) return true;
      if (Math.abs(yaw - poseYaw[i]) > POSE_YAW_EPS) return true;
      if (Math.abs(size - poseSize[i]) > POSE_SIZE_EPS) return true;
      if (Math.abs(loft - poseLoft[i]) > POSE_LOFT_EPS) return true;
      return false;
    };

    const commitPose = (i, x, z, yaw, size, loft, movingBit, carryingBit = 0, choppingBit = 0, walkQ = 20, attackingBit = 0) => {
      poseX[i] = x;
      poseZ[i] = z;
      poseYaw[i] = yaw;
      poseSize[i] = size;
      poseLoft[i] = loft;
      poseMoving[i] = movingBit;
      poseCarrying[i] = carryingBit;
      poseChopping[i] = choppingBit;
      poseAttacking[i] = attackingBit;
      poseWalkQ[i] = walkQ;
      poseValid[i] = 1;
    };

    if (renderer.consumePoseResync?.()) {
      renderEntityCount = syncDrawnEntities();
      remapBeforePose = false;
    }
    if (n !== renderEntityCount) {
      renderEntityCount = n;
      renderer.setCount(n);
      syncDrawnEntities();
      remapBeforePose = false;
    } else if (remapBeforePose) {
      remapBeforePose = false;
      renderEntityCount = syncDrawnEntities();
      colorsDirty = true;
    }
    // Apply lob flight snapshot before drawing so loft/trail match this frame.
    if (!session.resetting) {
      const monkKickUpdates = session.takePendingMonkKickUpdates?.();
      if (monkKickUpdates?.length) renderer.applyMonkKickUpdates?.(monkKickUpdates);
    }
    renderer.setMonkLobDisplayAlpha?.(alpha);
    renderer.beginHealthBars?.();
    // Defer chip writes so selected units win if the bar pool is ever capped again.
    let hbSelCount = 0;
    let hbHurtCount = 0;
    const hbSel = bufs.hbSelected;
    const hbHurt = bufs.hbHurt;
    const hbSelOwner = bufs.hbSelectedOwner;
    const hbHurtOwner = bufs.hbHurtOwner;
    const hbSelHp = bufs.hbSelectedHp;
    const hbHurtHp = bufs.hbHurtHp;
    const hbSelMana = bufs.hbSelectedMana;
    const hbHurtMana = bufs.hbHurtMana;
    const hbSelSeats = bufs.hbSelectedSeats;
    const hbHurtSeats = bufs.hbHurtSeats;

    // Overlay LOD: collar spin by eye distance; bars selected-first, then nearest hurt.
    const overlay = overlayCameraRef(renderer);
    const overlaySpinAllow = bufs.overlaySpinAllow;
    const overlayBarAllow = bufs.overlayBarAllow;
    overlaySpinAllow.fill(0);
    overlayBarAllow.fill(0);
    const barIds = bufs.overlayBarIds;
    const barD2 = bufs.overlayBarD2;
    let barCand = 0;
    const refX = overlay.x;
    const refZ = overlay.z;
    const eyeX = overlay.eyeX;
    const eyeZ = overlay.eyeZ;
    for (let i = 0; i < n; i++) {
      if (!world.alive[i]) continue;
      if (world.carriedBy && world.carriedBy[i] >= 0) continue;
      if (fogHidden[i]) continue;
      const isSel = !!selected[i];
      const def = getUnitDef(world.type[i]);
      const maxHp = unitMaxHp(world, i, def.hp);
      const hurt = maxHp > 0 && world.hp[i] < maxHp;
      if (!isSel && !hurt) continue;
      const x = prev.x[i] + (cur.x[i] - prev.x[i]) * alpha;
      const z = prev.z[i] + (cur.z[i] - prev.z[i]) * alpha;
      if (isSel) {
        const sx = x - eyeX;
        const sz = z - eyeZ;
        if (sx * sx + sz * sz <= OVERLAY_COLLAR_SPIN_DISTANCE_SQ) overlaySpinAllow[i] = 1;
      }
      barIds[barCand] = i;
      const dx = x - refX;
      const dz = z - refZ;
      barD2[barCand] = dx * dx + dz * dz;
      barCand++;
    }
    markSelectedThenNearest(barIds, barD2, barCand, OVERLAY_MAX_BARS, selected, overlayBarAllow);

    // Pack passengers into transport seats (`spawn_anchor*`) or the v1 deck grid.
    const passengerSlot = bufs.passengerSlot;
    const passengerTotalOf = bufs.passengerTotalOf;
    if (passengerSlot && passengerSlot.length >= n) {
      passengerSlot.fill(-1);
      passengerTotalOf.fill(0);
      for (let i = 0; i < n; i++) {
        if (!world.alive[i] || !world.carriedBy || world.carriedBy[i] < 0) continue;
        passengerTotalOf[world.carriedBy[i]]++;
      }
      const nextSlot = bufs.passengerNextSlot;
      if (nextSlot && nextSlot.length >= n) {
        nextSlot.fill(0);
        for (let i = 0; i < n; i++) {
          if (!world.alive[i] || !world.carriedBy || world.carriedBy[i] < 0) continue;
          const t = world.carriedBy[i];
          passengerSlot[i] = nextSlot[t]++;
        }
      }
    }

    profSplit?.('posePrep');
    const hideDrawnUnit = (i) => {
      // Always rewrite - rebuild/sync can stomp GPU slots while pose still says hidden.
      if (!renderer.writeInstance(i, world.type[i], world.owner[i], 0, 0, 0)) drawStats.unmapped++;
      commitPose(i, 0, 0, 0, 0, 0, 0);
      if (wasSelected[i]) {
        renderer.writeSelectionRing(i, 0, 0, 0);
        wasSelected[i] = 0;
      }
    };

    for (let i = 0; i < n; i++) {
      if (renderer.isEntityRetired?.(i)) {
        corpses++;
        continue;
      }
      if (fogHidden[i]) {
        // Keep the fade running while hidden. Skipping it leaves a unit that died in
        // fog at deathFade 1 forever, so it never becomes eligible for compaction.
        if (deathFade[i] > 0) deathFade[i] = Math.max(0, deathFade[i] - deltaMs / deathDurationMs(deathKind[i]));
        if (!world.alive[i] && deathFade[i] <= 0) corpses++;
        hideDrawnUnit(i);
        continue;
      }
      if (deathFade[i] > 0) {
        deathFade[i] = Math.max(0, deathFade[i] - deltaMs / deathDurationMs(deathKind[i]));
        if (deathFade[i] <= 0 && !world.alive[i]) {
          corpses++;
          if (poseDirty(i, 0, 0, 0, 0, 0, 0)) {
            if (!renderer.writeInstance(i, world.type[i], world.owner[i], 0, 0, 0)) drawStats.unmapped++;
            commitPose(i, 0, 0, 0, 0, 0, 0);
          }
          if (wasSelected[i]) {
            renderer.writeSelectionRing(i, 0, 0, 0);
            wasSelected[i] = 0;
          }
          colors[i * 4 + 3] = 0;
          colorsDirty = true;
          continue;
        }
      } else if (!world.alive[i]) {
        corpses++;
        if (poseDirty(i, 0, 0, 0, 0, 0, 0)) {
          if (!renderer.writeInstance(i, world.type[i], world.owner[i], 0, 0, 0)) drawStats.unmapped++;
          commitPose(i, 0, 0, 0, 0, 0, 0);
        }
        if (wasSelected[i]) {
          renderer.writeSelectionRing(i, 0, 0, 0);
          wasSelected[i] = 0;
        }
        continue;
      }

      // Passengers ride authored spawn empties (position + suggested rotation).
      if (world.carriedBy && world.carriedBy[i] >= 0) {
        const t = world.carriedBy[i];
        if (t < 0 || t >= n || !world.alive[t]) {
          if (poseDirty(i, 0, 0, 0, 0, 0, 0)) {
            if (!renderer.writeInstance(i, world.type[i], world.owner[i], 0, 0, 0)) drawStats.unmapped++;
            commitPose(i, 0, 0, 0, 0, 0, 0);
          }
          if (wasSelected[i]) {
            renderer.writeSelectionRing(i, 0, 0, 0);
            wasSelected[i] = 0;
          }
          inputApi?.deselectEntity?.(i);
          continue;
        }
        const def = getUnitDef(world.type[i]);
        const tx = prev.x[t] + (cur.x[t] - prev.x[t]) * alpha;
        const tz = prev.z[t] + (cur.z[t] - prev.z[t]) * alpha;
        const vehicleYaw = facingYaw[t] || 0;
        const slot = passengerSlot?.[i] ?? 0;
        const total = Math.max(1, passengerTotalOf?.[t] ?? 1);
        const liveSeats = renderer.transportSeats?.(world.type[t]);
        const seats = liveSeats?.length ? liveSeats : seatsForUnitType(world.type[t]);
        const vehicleLoft = isFlyer(world.type[t]) ? FLY_HEIGHT : 0;
        const posed = posePassengerOnTransport({
          tx,
          tz,
          vehicleYaw,
          vehicleLoft,
          seats,
          slot,
          total,
          zoom: zoomFor(getUnitDef(world.type[t])),
        });
        let x = posed.x;
        let z = posed.z;
        const followSmooth = followCam && (!!selected[i] || !!selected[t]) && !!poseValid[i];
        if (followSmooth) {
          const s = chasePoseXZ(poseX[i], poseZ[i], x, z, dt);
          x = s.x;
          z = s.z;
        }
        const loft = posed.loft;
        const yaw = posed.yaw;
        const hero = namedScaleOf(world, i);
        let size = def.size * 0.85 * hero;
        let meshScale = hero;
        const fade = deathFade[i];
        if (fade > 0) {
          size *= fade;
          meshScale *= fade;
        }
        const gy = groundYCached(t, tx, tz);
        renderX[i] = x;
        renderY[i] = gy + loft + (def.pickHeight ?? 1.1) * hero * zoomFor(def);
        renderZ[i] = z;
        if (fade > 0) {
          colors[i * 4 + 3] = fade;
          colorsDirty = true;
        }
        const forcePose = followSmooth || fade > 0 || posed.pitch !== 0 || posed.roll !== 0;
        if (forcePose || poseDirty(i, x, z, yaw, size, loft, 0)) {
          if (renderer.writeInstance(i, world.type[i], world.owner[i], x, z, size, yaw, false, loft, posed.pitch, posed.roll, gy, false, false, 1, false, meshScale)) {
            if (world.owner[i] === 0) drawStats.p0++;
            else if (world.owner[i] === 1) drawStats.p1++;
          } else drawStats.unmapped++;
          commitPose(i, x, z, yaw, size, loft, 0);
        } else if (world.owner[i] === 0) drawStats.p0++;
        else if (world.owner[i] === 1) drawStats.p1++;
        if (wasSelected[i] || selected[i]) {
          renderer.writeSelectionRing(i, 0, 0, 0);
        }
        // Don't clear selected[] - unload stamps riders before the sim spills them,
        // and wiping here dropped that handoff every frame they were still carried.
        wasSelected[i] = 0;
        continue;
      }

      const def = getUnitDef(world.type[i]);
      let x = prev.x[i] + (cur.x[i] - prev.x[i]) * alpha;
      let z = prev.z[i] + (cur.z[i] - prev.z[i]) * alpha;
      const followSmooth = followCam && !!selected[i] && !!poseValid[i];
      if (followSmooth) {
        const s = chasePoseXZ(poseX[i], poseZ[i], x, z, dt);
        x = s.x;
        z = s.z;
      }
      const dx = cur.x[i] - prev.x[i];
      const dz = cur.z[i] - prev.z[i];
      // Soft-separation nudges positions without an order - don't spin facing / walk.
      // MOVE/ATTACK_MOVE keep walk/rings even while path is pending (zero dx).
      const ord = world.order?.[i] ?? ORDER.IDLE;
      const orderedMove = ord !== ORDER.IDLE;
      const orderedMarch = ord === ORDER.MOVE || ord === ORDER.WANDER || ord === ORDER.ATTACK_MOVE;
      const displacing = dx * dx + dz * dz > 0.0004;
      // Interpolated sim face - shows turn-in-place (XZ snapshots alone looked frozen).
      let faceDx = dx;
      let faceDz = dz;
      if (cur.faceX && prev.faceX) {
        faceDx = prev.faceX[i] + (cur.faceX[i] - prev.faceX[i]) * alpha;
        faceDz = prev.faceZ[i] + (cur.faceZ[i] - prev.faceZ[i]) * alpha;
      }
      const turning = orderedMove && faceDx * faceDx + faceDz * faceDz > 1e-6;
      const moving = orderedMarch || (orderedMove && (displacing || turning));
      if (turning) facingYaw[i] = Math.atan2(faceDx, faceDz);
      else if (displacing && orderedMove) facingYaw[i] = Math.atan2(dx, dz);
      const flyLoft = isFlyer(world.type[i]) ? FLY_HEIGHT : 0;
      let loft = (renderer.monkLobHeight?.(i) ?? 0) + flyLoft;
      let pitch = renderer.monkLobPitch?.(i) ?? 0;
      let roll = renderer.monkLobRoll?.(i) ?? 0;
      const yawTwist = renderer.monkLobYawTwist?.(i) ?? 0;
      // Face along flight path while tumbling; twist spins on top.
      let yaw = facingYaw[i];
      if (loft > 0.01 && dx * dx + dz * dz > 0.0004) yaw = Math.atan2(dx, dz);
      yaw += yawTwist;
      const hero = namedScaleOf(world, i);
      let size = def.size * hero;
      let meshScale = hero;
      const fade = deathFade[i];
      let deathAlpha = fade;
      let deathExit = false;
      if (fade > 0 && !world.alive[i]) {
        const kind = deathKind[i];
        const u = 1 - fade;
        if (kind === DEATH_KIND.BALLOON || kind === DEATH_KIND.BALLOON_POP) {
          const b = sampleBalloon(u, deathSeed[i], kind === DEATH_KIND.BALLOON_POP);
          x += b.x;
          z += b.z;
          loft = FLY_HEIGHT + b.y;
          yaw = b.yaw;
          pitch = b.pitch;
          roll = b.roll;
          size *= b.scale;
          meshScale = hero * b.scale;
          deathAlpha = b.alpha;
          deathExit = true;
        } else if (kind === DEATH_KIND.FLEE) {
          const f = sampleFlee(u, deathDirX[i], deathDirZ[i], deathSeed[i]);
          x += f.x;
          z += f.z;
          yaw = f.yaw;
          facingYaw[i] = f.yaw;
          size *= f.scale;
          meshScale = hero * f.scale;
          deathAlpha = f.alpha;
          deathExit = true;
        } else {
          size *= fade;
          meshScale = hero * fade;
        }
      } else if (fade > 0) {
        size *= fade;
        meshScale = hero * fade;
      }
      // Pick sphere center at chest height over terrain (not sim `size`, which is spacing).
      const gy = groundYCached(i, x, z);
      renderX[i] = x;
      renderY[i] = gy + loft + (def.pickHeight ?? 1.1) * hero * zoomFor(def);
      renderZ[i] = z;
      if (fade > 0) {
        colors[i * 4 + 3] = deathAlpha;
        colorsDirty = true;
      }
      let movingBit = moving && world.alive[i] ? 1 : 0;
      const gatherAct = world.gatherAct?.[i] | 0;
      let carryingBit = gatherAct === GATHER_ACT.HAUL ? 1 : 0;
      let choppingBit = gatherAct === GATHER_ACT.CHOP ? 1 : 0;
      let attackingBit = ord === ORDER.ATTACK && !displacing ? 1 : 0;
      if (deathExit) {
        movingBit = deathKind[i] === DEATH_KIND.FLEE && deathAlpha > 0.05 ? 1 : 0;
        carryingBit = 0;
        choppingBit = 0;
        attackingBit = 0;
      }
      const stepLen = Math.hypot(dx, dz);
      const nominal = fx.toFloat(def.speed) || 2;
      const walkRate = deathExit && movingBit ? 1 : (movingBit ? Math.min(1, stepLen / nominal) : 1);
      const walkQ = Math.round(Math.max(0, Math.min(1, walkRate)) * 20);
      const forcePose = followSmooth || fade > 0 || loft > 0.01 || pitch !== 0 || roll !== 0;
      if (forcePose || poseDirty(i, x, z, yaw, size, loft, movingBit, carryingBit, choppingBit, walkQ, attackingBit)) {
        if (renderer.writeInstance(i, world.type[i], world.owner[i], x, z, size, yaw, !!movingBit, loft, pitch, roll, gy, !!carryingBit, !!choppingBit, walkRate, !!attackingBit, meshScale)) {
          if (world.owner[i] === 0) drawStats.p0++;
          else if (world.owner[i] === 1) drawStats.p1++;
        } else drawStats.unmapped++;
        commitPose(i, x, z, yaw, size, loft, movingBit, carryingBit, choppingBit, walkQ, attackingBit);
      } else if (world.owner[i] === 0) drawStats.p0++;
      else if (world.owner[i] === 1) drawStats.p1++;
      const isSel = !!selected[i] && !!world.alive[i];
      if (isSel) {
        selUnitIds.push(i);
        // Burst + idle spin within spin distance; static collar beyond (always drawn).
        const spinOk = !!overlaySpinAllow[i];
        if (spinOk) {
          if (!wasSelected[i]) {
            selSpinVel[i] = SEL_SPIN_START;
            ringX[i] = NaN;
          } else if (selSpinVel[i] < SEL_SPIN_EPS) {
            // Re-entered range - ease back to idle spin without another burst.
            selSpinVel[i] = SEL_SPIN_STEADY;
          }
          const blend = Math.min(1, SEL_SPIN_SETTLE * dt);
          selSpinVel[i] += (SEL_SPIN_STEADY - selSpinVel[i]) * blend;
          if (selSpinVel[i] > SEL_SPIN_EPS) selSpinYaw[i] += selSpinVel[i] * dt;
          else selSpinVel[i] = 0;
        } else {
          selSpinVel[i] = 0;
          if (!wasSelected[i]) {
            selSpinYaw[i] = 0;
            ringX[i] = NaN;
          }
        }
        const spinning = spinOk && selSpinVel[i] > SEL_SPIN_EPS;
        // Authored colors when standing. Red/yellow only while en route (ATTACK_MOVE
        // stays set after arrival for acquire - don't leave the collar stuck red).
        // Hard ATTACK while engaged stays red even if not translating.
        let tintName = 'white';
        let tintCode = RING_TINT_WHITE;
        if (ord === ORDER.ATTACK) {
          tintName = 'red';
          tintCode = RING_TINT_RED;
        } else if (moving) {
          if (ord === ORDER.ATTACK_MOVE) {
            tintName = 'red';
            tintCode = RING_TINT_RED;
          } else if (ord === ORDER.MOVE || ord === ORDER.WANDER) {
            tintName = 'yellow';
            tintCode = RING_TINT_YELLOW;
          }
        }
        let ringKind = 'default';
        if (
          isTransport(world.type[i]) ||
          def.mechanical ||
          def.category === 'vehicle' ||
          def.category === 'air'
        ) {
          ringKind = 'vehicle';
        } else if (isManaCaster(world.type[i])) {
          ringKind = 'caster';
        }
        // After the flourish, only rewrite when the unit moved or tint changed.
        const needRing =
          spinning ||
          tintCode !== ringTint[i] ||
          !Number.isFinite(ringX[i]) ||
          Math.abs(x - ringX[i]) > POSE_XZ_EPS ||
          Math.abs(z - ringZ[i]) > POSE_XZ_EPS ||
          Math.abs(size - ringSize[i]) > POSE_SIZE_EPS;
        if (needRing) {
          renderer.writeSelectionRing(i, x, z, size, selSpinYaw[i], tintName, { kind: ringKind });
          ringX[i] = x;
          ringZ[i] = z;
          ringSize[i] = size;
          ringTint[i] = tintCode;
        }
      } else {
        selSpinVel[i] = 0;
        if (wasSelected[i]) {
          renderer.writeSelectionRing(i, 0, 0, 0);
          ringX[i] = NaN;
        }
      }
      wasSelected[i] = isSel ? 1 : 0;

      const maxHp = unitMaxHp(world, i, def.hp);
      const hp = world.hp[i];
      if (maxHp > 0 && (isSel || hp < maxHp) && overlayBarAllow[i]) {
        const slot = isSel ? hbSelCount++ : hbHurtCount++;
        const buf = isSel ? hbSel : hbHurt;
        const owners = isSel ? hbSelOwner : hbHurtOwner;
        const hps = isSel ? hbSelHp : hbHurtHp;
        const manas = isSel ? hbSelMana : hbHurtMana;
        const seats = isSel ? hbSelSeats : hbHurtSeats;
        const o = slot * 4;
        buf[o] = x;
        buf[o + 1] = z;
        buf[o + 2] =
          gy + unitChipLift(loft, (def.pickHeight ?? 1.1) * hero * zoomFor(def));
        buf[o + 3] = hp / maxHp;
        owners[slot] = world.owner[i];
        hps[slot] = hp | 0;
        if (isTransport(world.type[i])) {
          manas[slot] = 0;
          seats[slot] = passengerTotalOf[i] | 0;
        } else if (isManaCaster(world.type[i])) {
          manas[slot] = manaReadyCount(world.mana?.[i] | 0);
          seats[slot] = 0;
        } else {
          manas[slot] = 0;
          seats[slot] = 0;
        }
      }
    }
    profSplit?.('unitPose');
    for (let s = 0; s < hbSelCount; s++) {
      const o = s * 4;
      renderer.writeHealthBarAtY?.(hbSel[o], hbSel[o + 1], hbSel[o + 2], hbSel[o + 3], {
        armor: false,
        holy: false,
        owner: hbSelOwner[s],
        hp: hbSelHp[s],
        manaReady: hbSelMana[s],
        seatsFilled: hbSelSeats[s],
      });
    }
    for (let s = 0; s < hbHurtCount; s++) {
      const o = s * 4;
      renderer.writeHealthBarAtY?.(hbHurt[o], hbHurt[o + 1], hbHurt[o + 2], hbHurt[o + 3], {
        armor: false,
        holy: false,
        owner: hbHurtOwner[s],
        hp: hbHurtHp[s],
        manaReady: hbHurtMana[s],
        seatsFilled: hbHurtSeats[s],
      });
    }
    const markedB = new Set();
    const markedA = new Set();
    const agoraLift = renderer.agoraChipHeight?.() ?? roofChipLift(0, DEFAULT_AGORA_ROOF);
    const writeAgoraChips = (a, index) => {
      if (!a || fog.hidesHostile(a.owner, a.x, a.z)) return;
      markedA.add(index);
      renderer.writeHealthBar?.(a.x, a.z, agoraLift, 1, {
        armor: false,
        holy: false,
        agora: true,
        owner: a.owner,
        founder: a.founder ?? a.owner,
        capturer: a.capturer,
        progress: a.progress,
        tug: a.tug,
        phase: a.phase,
        contested: a.contested,
        direction: a.direction,
        hold: a.hold,
        rite: a.rite,
      });
    };
    for (let i = 0; i < selectedBuildings.length; i++) {
      const sel = selectedBuildings[i];
      let x;
      let z;
      let owner;
      let lift;
      let ratio = 1;
      let hpLeft;
      if (sel.kind === 'rally') continue;
      if (sel.kind === 'agora') {
        const a = session.agoras?.[sel.index];
        if (agoraOverlayActive(a)) writeAgoraChips(a, sel.index);
        continue;
      }
      const b = session.buildings?.[sel.index];
      if (!b || (b.hp != null && (b.hp | 0) <= 0)) continue;
      x = b.x;
      z = b.z;
      owner = b.owner;
      lift = (renderer.buildingChipHeight?.(b.type) ?? roofChipLift(0, DEFAULT_BUILDING_ROOF)) * bodyScaleMul(b.scale);
      const maxHp = b.maxHp != null ? b.maxHp | 0 : 0;
      const hp = b.hp != null ? b.hp | 0 : maxHp;
      hpLeft = hp;
      if (maxHp > 0) ratio = hp / maxHp;
      markedB.add(sel.index);
      if (fog.hidesHostile(owner, x, z)) continue;
      renderer.writeHealthBar?.(x, z, lift, ratio, {
        armor: false,
        holy: false,
        building: true,
        owner,
        hp: hpLeft,
      });
    }
    const allA = session.agoras;
    if (allA) {
      for (let i = 0; i < allA.length; i++) {
        if (markedA.has(i)) continue;
        const a = allA[i];
        if (!agoraOverlayActive(a)) continue;
        writeAgoraChips(a, i);
      }
    }
    const allB = session.buildings;
    const observing = session.role === 'spectator' || localPlayerId < 0;
    if (allB) {
      for (let i = 0; i < allB.length; i++) {
        if (markedB.has(i)) continue;
        const b = allB[i];
        // Foreign buildings: chip only while selected. Own / spectate still
        // auto-show when damaged.
        if (!observing && (b.owner | 0) !== localPlayerId) continue;
        const maxHp = b.maxHp != null ? b.maxHp | 0 : 0;
        const hp = b.hp != null ? b.hp | 0 : maxHp;
        if (maxHp <= 0 || hp <= 0 || hp >= maxHp) continue;
        if (fog.hidesHostile(b.owner, b.x, b.z)) continue;
        const lift = (renderer.buildingChipHeight?.(b.type) ?? roofChipLift(0, DEFAULT_BUILDING_ROOF)) * bodyScaleMul(b.scale);
        renderer.writeHealthBar?.(b.x, b.z, lift, hp / maxHp, {
          armor: false,
          holy: false,
          building: true,
          owner: b.owner,
          hp,
        });
      }
    }
    renderer.endHealthBars?.();
    profSplit?.('healthBars');
    if (session.agoras?.length) {
      const ringAgoras = [];
      for (let ai = 0; ai < session.agoras.length; ai++) {
        const a = session.agoras[ai];
        if (fog.hidesHostile(a.owner, a.x, a.z)) continue;
        ringAgoras.push(a);
      }
      renderer.syncAgoraCaptureRings?.(ringAgoras, deltaMs);
    } else {
      renderer.syncAgoraCaptureRings?.(null, deltaMs);
    }
    if (renderer.setSelectionGroups) {
      if (selectedBuildings.length > 0) {
        renderer.setSelectionGroups(
          selectionGroupsFromBuildings(
            selectedBuildings,
            session.buildings,
            session.agoras,
          ),
        );
      } else {
        renderer.setSelectionGroups(
          selectionGroupsFromUnits(selUnitIds, world, (i) => {
            for (let c = 0; c < storyCast.length; c++) {
              const entry = storyCast[c];
              if ((entry.index | 0) === i && entry.name) return String(entry.name);
            }
            return '';
          }, (i) => passengerTotalOf[i] | 0),
        );
      }
    }
    inputApi.syncControlGroupMarks?.();
    profSplit?.('selectionOverlay');
    if (renderer.syncUnitAuras) {
      renderer.syncUnitAuras(
        n,
        {
          shieldHp: world.shieldHp,
          frostTicks: world.frostTicks,
          dotTicks: world.dotTicks,
        },
        renderX,
        renderY,
        renderZ,
        { fromStatus: true, skip: fogHidden },
      );
    }
    if (renderer.syncLocustDots) {
      renderer.syncLocustDots(n, world.locustStacks, renderX, renderY, renderZ, {
        skip: fogHidden,
        buildings: session.buildings,
        hideBuilding: (b) => fog.hidesHostile(b.owner, b.x, b.z),
      });
    }
    if (!session.resetting && renderer.syncBuildingFire) {
      renderer.syncBuildingFire(session.buildings, {
        hidden: (b) => fog.hidesHostile(b.owner, b.x, b.z),
      });
    }
    if (renderer.syncCarryLoads) {
      renderer.syncCarryLoads(n, {
        x: renderX,
        y: renderY,
        z: renderZ,
        yaw: facingYaw,
        amt: world.carriedAmt,
        kind: world.carriedKind,
        act: world.gatherAct,
        alive: world.alive,
        skip: fogHidden,
        scale: zoomS,
      });
    }
    if (renderer.syncHolyShields) {
      // Health-bar pick already finished; reuse its candidate buffers.
      const ids = bufs.overlayBarIds;
      const d2 = bufs.overlayBarD2;
      let cand = 0;
      for (let i = 0; i < n; i++) {
        if (!world.alive[i] || fogHidden[i]) continue;
        if (!(world.shieldHp[i] > 0)) continue;
        const dx = renderX[i] - eyeX;
        const dz = renderZ[i] - eyeZ;
        ids[cand] = i;
        d2[cand] = dx * dx + dz * dz;
        cand++;
      }
      const take = keepNearest(ids, d2, cand, OVERLAY_MAX_SHIELDS);
      for (let s = 0; s < take; s++) {
        const i = ids[s];
        const def = getUnitDef(world.type[i]);
        const hero = namedScaleOf(world, i);
        const pick = (def.pickRadius ?? 1.8) * hero;
        // Pick spheres sit inside the VAT mesh; the shield has to wrap the body.
        const zs = zoomFor(def);
        const slot = shieldSlots[s];
        slot.x = renderX[i];
        slot.y = renderY[i] + pick * 0.35 * zs;
        slot.z = renderZ[i];
        slot.r = Math.max(pick * 1.65, (def.size ?? 5) * hero * 0.37) * zs;
      }
      for (let s = take; s < OVERLAY_MAX_SHIELDS; s++) shieldSlots[s].r = 0;
      renderer.syncHolyShields(take > 0 ? shieldSlots : null);
    }
    profSplit?.('statusFx');
    if (DEBUG_KOTH && matchMeta.mode === 'koth' && performance.now() - lastRenderDebugAt > 3000) {
      lastRenderDebugAt = performance.now();
      console.info('[KOTH] render frame', {
        count: n,
        drawStats,
        batches: renderer.debugBatches?.(n, world.type, world.owner),
      });
    }
    if (drawStats.unmapped > 0 && performance.now() - lastUnmappedRebuild > 400) {
      lastUnmappedRebuild = performance.now();
      remapBeforePose = true;
    } else if (corpseCompactDue({
      count: n,
      fadedCorpses: corpses,
      retired: renderer.retiredEntityCount?.() ?? 0,
      now: performance.now(),
      lastCompact: lastCorpseCompact,
      minHold: CORPSE_COMPACT_MIN,
      fraction: CORPSE_COMPACT_FRACTION,
      minIntervalMs: CORPSE_COMPACT_MS,
    })) {
      lastCorpseCompact = performance.now();
      remapBeforePose = true;
    }
    if (colorsDirty) renderer.setColors(colors);
    if (renderer.getPickHitboxesVisible?.()) {
      const spheres = [];
      for (let i = 0; i < n; i++) {
        if (!world.alive[i] || fogHidden[i]) continue;
        const def = getUnitDef(world.type[i]);
        spheres.push({
          x: renderX[i],
          y: renderY[i],
          z: renderZ[i],
          r: (def.pickRadius ?? 1.8) * namedScaleOf(world, i) * zoomFor(def),
        });
      }
      // Buildings pick against their mesh, so H only draws unit spheres.
      renderer.syncPickHitboxes?.(spheres);
    }
    const projectileSnapshots = session.displayProjectileSnapshots();
    renderer.syncProjectiles?.(
      projectileSnapshots.prev,
      projectileSnapshots.cur,
      alpha,
    );
    if (!session.resetting) {
      const treeUpdates = session.takePendingTreeUpdates?.();
      if (treeUpdates?.length) renderer.applyTreeUpdates?.(treeUpdates);
      const rockUpdates = session.takePendingRockUpdates?.();
      if (rockUpdates?.length) renderer.applyRockUpdates?.(rockUpdates);
      const fireZoneUpdates = session.takePendingFireZoneUpdates?.();
      if (fireZoneUpdates?.length) renderer.applyFireZoneUpdates?.(fireZoneUpdates);
      const frogUpdates = session.takePendingFrogUpdates?.();
      if (frogUpdates?.length) renderer.applyFrogUpdates?.(frogUpdates);
      const lightningUpdates = session.takePendingLightningUpdates?.();
      if (lightningUpdates?.length) {
        renderer.applyLightningUpdates?.(lightningUpdates);
        let bolts = 0;
        for (let u = 0; u < lightningUpdates.length; u++) {
          bolts += lightningUpdates[u]?.count ?? 0;
        }
        if (thunderPlaysForStrikes(bolts)) playThunder();
      }
      const holyArmorUpdates = session.takePendingHolyArmorUpdates?.();
      if (holyArmorUpdates?.length) renderer.applyHolyArmorUpdates?.(holyArmorUpdates);
      const priestHealUpdates = session.takePendingPriestHealUpdates?.();
      if (priestHealUpdates?.length) renderer.applyPriestHealUpdates?.(priestHealUpdates);
      const sporeBloomUpdates = session.takePendingSporeBloomUpdates?.();
      if (sporeBloomUpdates?.length) {
        renderer.applySporeBloomUpdates?.(sporeBloomUpdates, world.tick);
      } else {
        renderer.setFxSimTick?.(world.tick);
      }
    }
    syncActionRadialTracksFromSim();
    pushSelectionFollow();
    profSplit?.('worldFxSync');
    renderer.commit();
    if (inputLatency.enabled) inputLatency.rendered(displayTick);
    if (cameraLatency.enabled) cameraLatency.rendered();
    profSplit?.('batchFlush');
    finishFrameProf(frameT0);
  });

  // Engine already started after createRenderer for progressive first paint.
  await renderer.start();

  // Page opens on black under the logo. Fade the board in, then the logo.
  const bootSplashGen = splashGen;
  const unlock = () => {
    if (bootInteractive || splashGen !== bootSplashGen) return;
    void fadeSplashVeil(0, bootSplashGen).then(() => {
      if (bootInteractive || splashGen !== bootSplashGen) return;
      setInteractive(true);
      dismissBootSplash();
      aetherSteam.notifyPlayReady();
    });
  };
  void Promise.race([
    renderer.whenInteractive?.() ?? Promise.resolve(),
    new Promise((r) => setTimeout(r, 12000)),
  ]).then(unlock);

  const ctx = {
    session,
    renderer,
    bufs,
    syncRenderer: () => {
      renderEntityCount = syncDrawnEntities();
      return renderEntityCount;
    },
    inputApi,
    matchStory,
    setStoryCast(cast) {
      storyCast = Array.isArray(cast) ? cast : [];
    },
    beginAdventure,
    endAdventure,
    surrenderAdventure,
    captureAdventureParty,
    takeCarriedParty,
    onChapterVote(msg) {
      if (!adventureSessionLive() || !msg?.url) return;
      const from = msg.playerId | 0;
      if (from === (localPlayerId | 0)) {
        tryFlushChapter();
        return;
      }
      const firstFromPeer = !chapterVotes.has(from);
      noteChapterVote(msg);
      if (!chapterProposeSent) {
        if (!chapterWon && !matchStory.driving()) {
          chapterWon = true;
          captureAdventureParty();
        }
        if (chapterWon && !matchStory.driving()) {
          proposeChapterAdvance(msg.url, msg.garden);
          return;
        }
      } else if (firstFromPeer) {
        const mine = chapterVotes.get(localPlayerId | 0);
        const lobby = adventureLobby();
        if (mine) lobby?.sendChapter?.(mine);
      }
      tryFlushChapter();
    },
    matchLobby: observerLobby,
    adventureLive: garden?.story || garden?.obj
      ? {
        mode: 'adventure',
        localSolo: true,
        localPlayerId,
        humanPlayers: [localPlayerId],
        activeSlots: [localPlayerId],
        role: 'player',
        seed: garden?.s ?? bootCfg.seed ?? 0,
        fog: true,
        sharedVision: true,
        teamByOwner: [0, 0, 0, 0],
        gardenUrl: bootGardenRef,
      }
      : null,
    setInteractive,
    kothShard,
    /** When true, ignore KOTH presentation/live stomps (local 1v1 AI). */
    localSoloHold: !!bootCfg.localSolo,
    get matchOverShown() {
      return matchOverShown;
    },
    set matchOverShown(v) {
      matchOverShown = v;
    },
    get localPlayerId() {
      return localPlayerId;
    },
    set localPlayerId(v) {
      localPlayerId = v;
      setLocalOwnerTint(localPlayerId, getPlayerColor());
      inputApi.setLocalPlayerId?.(v);
      stampFog();
      refreshFoggedProps();
      updateColors();
      renderer.refreshOwnerTints?.();
      syncWorkRadiusRing();
    },
    matchMeta,
    setMatchMeta(m) {
      matchMeta = { ...matchMeta, ...m };
    },
    paintStatus,
    updateColors,
    stampFog,
    refreshFoggedProps,
    setFogEnabled,
    setShareVisionWith,
    setFogDecayOnly,
  };
  ctxAdvanceChapter = async (url, handoff = null) => {
    if (!adventureSessionLive() || chapterAdvanceBusy) return;
    chapterAdvanceBusy = true;
    try {
      await loadAdventureGardenUrl(ctx, url, kothShard, {
        party: handoff?.party,
        bank: handoff?.bank,
        epoch: handoff?.epoch,
        garden: handoff?.garden,
        matchLobby: ctx.matchLobby || observerLobby,
      });
    } catch (err) {
      console.error('[adventure] next chapter failed', err);
      setStatusText('Next chapter failed to load');
      chapterWon = false;
      session.pauseLockstep = false;
    } finally {
      chapterAdvanceBusy = false;
    }
  };
  ctxRef.current = ctx;
  paintHudStatus = paintStatus;
  return ctx;
}

async function applyLiveConfig(ctx, cfg, kothShard) {
  if (shouldBlockBackdropApply({
    cfg,
    liveSpectating: kothShard?.isLiveSpectating?.(),
  })) {
    return;
  }
  const gen = ++liveConfigGeneration;
  const activeSlots = cfg.activeSlots ?? cfg.humanPlayers ?? [];
  const localSolo = !!cfg.localSolo;
  if ((cfg.mode === 'staging' || cfg.mode === 'sandbox') && activeSlots.length === 0) {
    if (gen !== liveConfigGeneration) return;
    ctx.pendingMatchStartCue = false;
    ctx.setMatchMeta({ mode: 'staging', matchId: cfg.matchId });
    ctx.session.setRole(cfg.role ?? 'spectator');
    setGraffitiHeaderVisible(true);
    setCommunityChatAway(false);
    setStatusText('Looking for live shard…');
    return;
  }
  // A live KOTH match can legitimately have a single active army: the opening
  // creator before anyone joins, and the king left standing after every
  // opponent is slain. Only a zero-slot koth config is meaningless here.
  if (cfg.mode === 'koth' && activeSlots.length < 1) {
    console.warn('[KOTH] ignoring live config with no active slots', cfg);
    ctx.pendingMatchStartCue = false;
    setStatusText('Waiting for roster sync…');
    return;
  }
  if (cfg.mode === 'koth' && DEBUG_KOTH) console.info('[KOTH] applying live config', { gen, activeSlots, localSolo });

  if (!cfg.watchingReplay) {
    ctx.session.watchingReplay = false;
    replayCtl.hide();
  } else {
    ctx.session.watchingReplay = true;
  }

  if (!cfg.skipSplash) {
    showMatchSplash();
    ctx.setInteractive?.(false);
    setStatusText(cfg.loadingLabel ?? (localSolo ? 'Starting 1v1…' : 'Loading match…'));
    // Cover the board before the table and camera move. The logo stays up.
    await fadeSplashVeil(1);
  }
  ctx.matchStory?.stop();
  ctx.setStoryCast?.([]);
  if (!liveConfigKeepsAdventure(cfg)) ctx.endAdventure?.();
  applyOwnerPacksToRenderer(ctx.renderer, cfg, cfg.localPlayerId ?? ctx.localPlayerId);
  applyOwnerDecalsToRenderer(ctx.renderer, cfg, cfg.localPlayerId ?? ctx.localPlayerId);
  syncLobbyChrome(cfg.mode);

  const simMode = workerSimMode(cfg.mode);
  const humanPlayers = cfg.humanPlayers ?? activeSlots;
  const aiPlayers = resolveSessionAiPlayers(
    { ...cfg, humanPlayers, localSolo },
    ctx.session.aiPlayers,
  );
  const prevHumans = [...(ctx.session.humanPlayers ?? [])];
  const prevAi = ctx.session.aiPlayers;
  const prevRole = ctx.session.role;
  const prevLocal = ctx.localPlayerId;
  const prevTeams = getTeamAssignments();
  const prevNeutral = getTeamNeutralPairs();
  let worldReset = false;
  // Don't stamp/upload fog on the outgoing world (stress 496 → 1v1 208).
  // Stay quiet through session.reset; onWorldRebuilt force-stamps after setField.
  liveConfigQuietFog = true;
  try {
    const authoredTeams = normalizeTeamByOwner(cfg.garden?.tm ?? cfg.garden?.teamByOwner);
    setTeamAssignments(authoredTeams ?? cfg.teamByOwner ?? null);
    setTeamNeutralPairs(cfg.garden?.nr ?? cfg.garden?.neutralTeams ?? cfg.neutralTeams ?? null);
    ctx.session.setRole(cfg.role ?? 'player');
    if (cfg.localPlayerId != null) {
      ctx.localPlayerId = cfg.localPlayerId;
      ctx.session.setLocalPlayerId?.(cfg.localPlayerId);
    }
    ctx.setFogEnabled?.(cfg.fog !== false);
    ctx.setShareVisionWith?.(shareVisionOwnersFromCfg(cfg));
    ctx.session._pendingWorldGen = gen;
    worldReset = true;
    await ctx.session.reset({
      seed: cfg.seed,
      // Terrain keeps the garden file seed. Pad deal uses the per-match roll.
      ...(cfg.spawnSeed != null ? { spawnSeed: cfg.spawnSeed >>> 0 } : {}),
      mode: simMode,
      activeSlots,
      armyPerSide: cfg.armyPerSide ?? 0,
      stressPerSide: cfg.stressPerSide ?? 0,
      animStressPerSide: cfg.animStressPerSide ?? 0,
      profileSim: cfg.profileSim === true
        || new URLSearchParams(location.search).has('profileSim'),
      garden: cfg.garden,
      skipDefaultSpawns: cfg.skipDefaultSpawns
        ?? Boolean(cfg.garden?.story || cfg.garden?.obj || (cfg.garden?.u && cfg.garden.u.length)),
      agoraOccupyEndsMatch: cfg.agoraOccupyEndsMatch
        ?? (cfg.mode === 'adventure' || !!(cfg.garden?.story || cfg.garden?.obj) ? 0 : undefined),
      homeAgoras: cfg.homeAgoras === true,
      aiPlayers,
      humanPlayers,
      mapW: cfg.mapW ?? (cfg.mode === 'skirmish' ? SKIRMISH_MAP_W : undefined),
      mapH: cfg.mapH ?? (cfg.mode === 'skirmish' ? SKIRMISH_MAP_H : undefined),
      noCenterBlock: cfg.noCenterBlock ?? (simMode === 'skirmish'),
      teamByOwner: cfg.teamByOwner ?? null,
      laneBases: !!cfg.laneBases,
    });
    // Same turn as reset return - solo (delay 0) can commit during whenFieldReady.
    ctx.pendingMatchStartCue = wantsMatchStartCue(cfg);
    // Ground and 3D trees/rocks are part of setField. Doodads, backdrops, and
    // building GLBs finish in the background. Waiting on full modelsReady
    // here was a ~12s tab stall.
    await Promise.race([
      ctx.renderer.whenFieldReady?.() ?? Promise.resolve(),
      new Promise((r) => setTimeout(r, 12000)),
    ]);
  } catch (err) {
    if (!worldReset) {
      setTeamAssignments(prevTeams);
      setTeamNeutralPairs(prevNeutral);
      ctx.session.setHumanPlayers(prevHumans);
      ctx.session.aiPlayers = prevAi;
      ctx.session.setRole(prevRole);
      ctx.localPlayerId = prevLocal;
      ctx.session.setLocalPlayerId?.(prevLocal);
    }
    console.error('[live] match rebuild failed', err);
    ctx.pendingMatchStartCue = false;
    setStatusText('Match load failed');
    ctx.setInteractive?.(true);
    dismissBootSplash({ immediate: true });
    if (err && typeof err === 'object') err.worldReset = worldReset;
    throw err;
  } finally {
    liveConfigQuietFog = false;
  }
  setArmyPerSide(cfg.armyPerSide ?? 0);
  if (gen !== liveConfigGeneration) {
    if (ctx.session._pendingWorldGen === gen) ctx.session._pendingWorldGen = null;
    if (DEBUG_KOTH) console.info('[KOTH] stale live config ignored after reset', { gen, current: liveConfigGeneration });
    // A newer applyLiveConfig owns the splash / input gate / stinger.
    // A leftover 3-villager backdrop that finished after spectator attach
    // already reset the worker - pull the host world again.
    if (shouldBlockBackdropApply({
      cfg,
      liveSpectating: kothShard?.isLiveSpectating?.(),
    })) {
      kothShard.retrySpectatorAttach?.();
    }
    return false;
  }
  ctx.session._pendingWorldGen = null;
  applyGardenLighting(ctx.renderer, cfg.garden);
  if (cfg.mode === 'koth' && !cfg.garden) {
    ctx.renderer?.applyCelestial?.(defaultCelestialState());
  }
  ctx.session.setHumanPlayers(humanPlayers);
  ctx.session.replayConfig = replayConfigFromLive(cfg);
  if (!cfg.watchingReplay) matchRosterNames = {};
  else {
    const taped = normalizeOwnerNames(cfg.rosterNames);
    if (Object.keys(taped).length) matchRosterNames = taped;
  }
  ctx.session.replayGarden = cfg.garden ?? null;
  if (cfg.watchingReplay) {
    ctx.session.watchingReplay = true;
    ctx.session.pauseLockstep = true;
    ctx.session.simAcc = 0;
  }
  if (cfg.mode === 'koth' && DEBUG_KOTH) console.info('[KOTH] sim after reset', ownerStats(ctx.session.state));

  ctx.setStoryCast?.(storyCastFromGarden(cfg.garden));
  forceRendererSync(ctx);
  syncPresentation(ctx, cfg, { skipRenderSync: true });
  const storyMark = cfg.mode === 'adventure' || !!(cfg.garden?.story || cfg.garden?.obj);
  paintCornerMark(storyMark
    ? chapterLabelFor({
      chapter: cfg.chapter,
      gardenUrl: cfg.gardenUrl,
      name: cfg.garden?.n || cfg.garden?.name,
    })
    : '');

  // The live world is rebuilt and confirmedTick is back at 0 for this match;
  // seed the lockstep confirm handshake so the sim can leave tick 0.
  // Local 1v1 AI runs offline (delay 0) - no shard handshake.
  if (cfg.mode === 'koth' && !localSolo) kothShard?.notifyLiveSessionReady?.();

  ctx.setInteractive?.(true);
  // Snap behind the army before the splash lifts, so the first frame is already
  // the match view. Story cinematics keep their own camera.
  if (wantsMatchIntroSweep(cfg) && !ctx.matchStory?.driving?.()) {
    placeCameraAtArmy(ctx, cfg);
  }
  // Chapter loads place the story camera after this returns, still under black.
  if (!cfg.skipSplash && !cfg.deferSplashReveal) await revealBootSplash();
  aetherSteam.notifyPlayReady();
  return true;
}

/** Slide the look-at this fraction from the home agora toward map center. */
const MATCH_INTRO_LOOK_BIAS = 0.16;
/** Slightly inside the reset overview radius. */
const MATCH_INTRO_ZOOM = 0.92;

/** A fresh competitive table (koth / 1v1 / teams) - not skirmish backdrop, replay, or a story map. */
function wantsMatchIntroSweep(cfg) {
  if (!cfg || !cfg.reset || cfg.skipSplash || cfg.watchingReplay) return false;
  if (!wantsMatchStartCue(cfg)) return false;
  // Adventure / authored gardens drive their own camera timeline via matchStory.
  if (cfg.mode === 'adventure') return false;
  if (cfg.garden?.story || cfg.garden?.obj) return false;
  return true;
}

/**
 * Match start: sit behind the local spawn (home agora, or the KOTH pad under
 * the army), looking across midfield. Instant - the view must already be here
 * when the splash lifts. No-op for spectators / empty seats.
 */
function placeCameraAtArmy(ctx, cfg) {
  const controller = ctx?.renderer?.cameraController;
  if (!controller?.setPose) return;
  const localId = cfg?.localPlayerId ?? ctx?.localPlayerId;
  if (!(localId >= 0)) return;
  const home = spawnCameraHomeXZ(
    ctx?.session?.state,
    localId,
    ctx?.session?.agoras,
    ctx?.session?.field?.worldHalfF ?? ctx?.session?.state?.worldHalfF,
  );
  if (!home) return;
  // Map center is the world origin. Sit on the far side of the spawn from center
  // (alpha aimed outward) so the camera looks back inward across the midfield.
  const dist = Math.hypot(home.x, home.z);
  if (dist < 1e-3) return;
  const alpha = Math.atan2(home.z, home.x);
  const tx = home.x * (1 - MATCH_INTRO_LOOK_BIAS);
  const tz = home.z * (1 - MATCH_INTRO_LOOK_BIAS);
  const pose = controller.getPose?.();
  const radius = Number.isFinite(pose?.radius) ? pose.radius * MATCH_INTRO_ZOOM : undefined;
  controller.setPose({ x: tx, z: tz, alpha, radius });
}

/** Stinger on the first lockstep commit of a real match - not lobby / replay / sandbox. */
function wantsMatchStartCue(cfg) {
  if (!cfg || cfg.watchingReplay) return false;
  if (cfg.mode === 'staging' || cfg.mode === 'sandbox' || cfg.mode === 'legacy') return false;
  // Adventure chapters and the post-leave skirmish backdrop are not a match start.
  if (cfg.mode === 'adventure' || cfg.mode === 'skirmish') return false;
  return cfg.mode === 'koth' || cfg.mode === '1vai' || isLobbyPlayMode(cfg.mode);
}

const SOLO_AI_DIFFICULTY_LABEL = ['Easy', 'Casual', 'Normal', 'Hard', 'Expert'];

function soloAiStatusLabel(temperament, difficulty) {
  const t = temperament.charAt(0).toUpperCase() + temperament.slice(1);
  if (difficulty == null) return `1v1 vs AI · ${t}`;
  const d = SOLO_AI_DIFFICULTY_LABEL[difficulty | 0] ?? String(difficulty);
  return `1v1 vs AI · ${t} · ${d}`;
}

/**
 * Offline 1v1 vs AI - two home agoras, the usual army camped around them.
 * Exercises the hardened match teardown/rebuild path from the menu.
 * @param {object | null} ctx
 * @param {{ temperament?: string, difficulty?: number | string, fog?: boolean, sharedVision?: boolean, shareVisionWith?: number[], statusLabel?: string, garden?: object, mode?: string, armyPerSide?: number }} [opts]
 */
/** Fresh menu-table skirmish after a local win/loss (no lobby room open). */
async function restoreMenuSkirmishBackdrop(ctx, opts = {}) {
  if (!ctx?.session || !ctx.renderer) return;
  ctx.endAdventure?.();
  ctx.localSoloHold = false;
  return startSoloAiMatch(ctx, {
    temperament: 'passive',
    fog: fogOverrideFromSearch() ?? true,
    sharedVision: true,
    statusLabel: '1v1 AI',
    mode: 'skirmish',
    armyPerSide: 0,
    force: opts.force === true,
  });
}

/** A lobby or hill match owns the world. A local map reset hands the other player the win. */
function liveMatchOpen(ctx) {
  if (ctx?.matchLobby?.isActive?.()) return true;
  const presence = ctx?.kothShard?.getLobbyPresence?.();
  return Boolean(presence && presence.browsing === false);
}

async function startSoloAiMatch(ctx, opts = {}) {
  if (!ctx?.session || !ctx.renderer) return;
  if (ctx._soloStarting) return;
  if (!opts.force && liveMatchOpen(ctx)) return;
  primeXrAutoEnter();
  const {
    fog = true,
    sharedVision = false,
    shareVisionWith,
    garden = null,
    mode = '1vai',
  } = opts;
  const seed = garden?.s ?? (Math.random() * 0xffffffff) >>> 0;
  const temperament = opts.temperament ?? pickMatchAiTemperament(seed);
  const difficulty = opts.difficulty != null ? parseAiDifficulty(opts.difficulty) : undefined;
  const statusLabel = opts.statusLabel
    ?? soloAiStatusLabel(temperament, difficulty);
  ctx._soloStarting = true;
  ctx.localSoloHold = true;
  try {
    const armyPerSide = garden ? 0 : (opts.armyPerSide ?? ctx.session.state?.armyPerSide ?? 0);
    const aiEntry = matchAiPlayer(AI_OWNER, {
      temperament,
      difficulty,
      script: opts.script,
    });
    await applyLiveConfig(ctx, {
      mode,
      localSolo: true,
      seed,
      localPlayerId: PLAYER,
      humanPlayers: [PLAYER],
      activeSlots: [PLAYER, AI_OWNER],
      aiPlayers: [aiEntry],
      role: 'player',
      reset: true,
      inputEnabled: true,
      armyPerSide,
      garden,
      homeAgoras: !garden && mode === '1vai',
      agoraOccupyEndsMatch: mode === '1vai' ? 1 : undefined,
      matchId: `solo-${Date.now().toString(36)}`,
      fog,
      sharedVision,
      shareVisionWith,
    }, ctx.kothShard);
    ctx.setMatchMeta?.({ mode: 'solo' });
    ctx.setFogEnabled?.(fog);
    setStatusText(statusLabel);
  } catch (err) {
    ctx.localSoloHold = false;
    console.error('[solo] start failed', err);
  } finally {
    ctx._soloStarting = false;
  }
}

/**
 * Offline 2-player sandbox on the authored unit-tester garden.
 * Shared vision with the AI so both sides show through fog. `?fog=0` disables it.
 */
async function startUnitTesterMatch(ctx) {
  if (!ctx?.session || !ctx.renderer) return;
  primeXrAutoEnter();
  let garden;
  try {
    garden = await loadTesterGarden();
  } catch (err) {
    console.error('[tester] garden load failed', err);
    setStatusText('Unit tester map failed to load');
    return;
  }
  await startSoloAiMatch(ctx, {
    temperament: 'passive',
    fog: fogOverrideFromSearch() ?? true,
    sharedVision: true,
    statusLabel: 'Unit tester',
    garden,
    mode: 'sandbox',
  });
}

/**
 * Offline 5-way FFA stress test - pie-ring armies, same AI mix as `?stress=N`.
 */
async function startStressfulSituation(ctx) {
  if (!ctx?.session || !ctx.renderer) return;
  if (ctx._soloStarting) return;
  if (liveMatchOpen(ctx)) return;
  primeXrAutoEnter();
  ctx._soloStarting = true;
  ctx.localSoloHold = true;
  try {
    await applyLiveConfig(ctx, {
      mode: 'legacy',
      localSolo: true,
      seed: (Math.random() * 0xffffffff) >>> 0,
      localPlayerId: PLAYER,
      humanPlayers: [PLAYER],
      activeSlots: [PLAYER, ...STRESS_AI_OWNERS],
      aiPlayers: STRESS_AI_PROFILES.map((p) => ({ ...p })),
      role: 'player',
      reset: true,
      inputEnabled: true,
      armyPerSide: 0,
      stressPerSide: STRESS_MENU_PER_SIDE,
      shareVisionWith: stressShareVisionOwners(),
      fog: fogOverrideFromSearch() ?? true,
      loadingLabel: 'Starting stressful situation…',
      matchId: `stress-${Date.now().toString(36)}`,
    }, ctx.kothShard);
    ctx.setMatchMeta?.({ mode: 'stress' });
    ctx.setFogEnabled?.(fogOverrideFromSearch() ?? true);
    setStatusText('Stressful Situation');
  } catch (err) {
    ctx.localSoloHold = false;
    console.error('[stress] start failed', err);
  } finally {
    ctx._soloStarting = false;
  }
}

function syncPresentation(ctx, cfg, options = {}) {
  applyOwnerPacksToRenderer(ctx.renderer, cfg, cfg.localPlayerId ?? ctx.localPlayerId);
  applyOwnerDecalsToRenderer(ctx.renderer, cfg, cfg.localPlayerId ?? ctx.localPlayerId);
  if (!options.skipRenderSync && !ctx.session.resetting) forceRendererSync(ctx);
  ctx.setMatchMeta({ mode: cfg.mode ?? 'koth', matchId: cfg.matchId });
  if (cfg.localPlayerId != null) ctx.localPlayerId = cfg.localPlayerId;
  if (cfg.localPlayerId != null) ctx.session.setLocalPlayerId?.(cfg.localPlayerId);
  applyOwnerTintsFromCfg(ctx.renderer, cfg, cfg.localPlayerId ?? ctx.localPlayerId);
  if (cfg.humanPlayers && (cfg.reset || cfg.updateHumanPlayers || options.updateHumanPlayers)) {
    ctx.session.setHumanPlayers(cfg.humanPlayers);
  }
  ctx.session.setRole(cfg.role ?? 'player');
  ctx.inputApi?.setRole?.(cfg.role ?? 'player');
  ctx.setFogEnabled?.(cfg.fog !== false);
  ctx.setFogDecayOnly?.(Boolean(cfg.fogDecayOnly));
  ctx.setShareVisionWith?.(shareVisionOwnersFromCfg(cfg));
  ctx.stampFog?.();
  ctx.refreshFoggedProps?.();
  if (cfg.inputEnabled != null) ctx.inputApi?.setInputEnabled?.(Boolean(cfg.inputEnabled));
  ctx.session.inputDelayTicks = cfg.localSolo
    ? 0
    : (cfg.inputDelayTicks ?? (cfg.mode === 'koth' || isLobbyPlayMode(cfg.mode) ? 1 : 0));
  // New table: drop selection / groups so stress entity ids cannot pick 1v1 units.
  // Camera snap only on a real match reset - join/role used to yank the view.
  if (cfg.reset || (cfg.role ?? 'player') !== 'player') ctx.inputApi?.clearSelection?.();
  if (cfg.reset) ctx.inputApi?.clearControlGroups?.();
  if (cfg.reset && (cfg.mode === 'koth' || cfg.localSolo || isLobbyPlayMode(cfg.mode)) && !cfg.skipSplash && !cfg.watchingReplay) {
    ctx.renderer.resetCamera?.();
  }

  clearMatchScore({ keepReplay: Boolean(cfg.watchingReplay) });
  if (!cfg.watchingReplay) ctx.matchOverShown = false;

  ctx.updateColors();
  ctx.paintStatus?.();
}

function ownerStats(world) {
  const owners = new Map();
  for (let i = 0; i < world.count; i++) {
    if (!world.alive[i]) continue;
    const owner = world.owner[i];
    let s = owners.get(owner);
    if (!s) {
      s = { count: 0, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
      owners.set(owner, s);
    }
    const x = world.px[i] / 65536;
    const z = world.py[i] / 65536;
    s.count++;
    s.minX = Math.min(s.minX, x);
    s.maxX = Math.max(s.maxX, x);
    s.minZ = Math.min(s.minZ, z);
    s.maxZ = Math.max(s.maxZ, z);
  }
  return {
    count: world.count,
    owners: Object.fromEntries([...owners.entries()].map(([owner, s]) => [owner, s])),
  };
}

let lobbyResultSeats = null;
/** Owner names from the seats that started the current match. Survives a leave. */
let matchRosterNames = {};

function winnerName(winner) {
  const seats = lobbyResultSeats;
  if (Array.isArray(seats)) {
    const seat = seats.find((s) => s.index === winner && s.kind === 'human');
    const name = (seat?.name ?? '').trim();
    if (name) return name;
  }
  return tr('Player {n}', { n: formatGameNumber(winner) });
}

function matchEndedByAgora(session) {
  const list = session.agoras;
  if (!list?.length) return false;
  for (let i = 0; i < list.length; i++) {
    if (list[i].captured) return true;
  }
  return false;
}

/** Drop the score card so a menu or 1v1 AI result cannot ride into another room. */
function clearMatchScore(opts = {}) {
  adventureOverRaw = null;
  matchOverSession = null;
  const el = document.getElementById('match-over');
  if (!opts.keepReplay) {
    const titleEl = document.getElementById('match-over-title');
    const subEl = document.getElementById('match-over-sub');
    const metaEl = document.getElementById('match-over-meta');
    const table = document.getElementById('match-stats');
    const snap = document.getElementById('match-snap');
    if (titleEl) titleEl.textContent = '';
    if (subEl) subEl.textContent = '';
    if (metaEl) metaEl.textContent = '';
    if (table) {
      table.replaceChildren();
      table.hidden = true;
    }
    if (snap) snap.replaceChildren();
    hideReplaySave();
  }
  if (el) el.hidden = true;
}

function writeMatchOverText(title, sub) {
  const el = document.getElementById('match-over');
  const titleEl = document.getElementById('match-over-title');
  const subEl = document.getElementById('match-over-sub');
  if (titleEl) titleEl.textContent = title;
  else if (el) el.textContent = sub ? `${title} - ${sub}` : title;
  if (subEl) subEl.textContent = sub || '';
}

/** Set the shared match-over banner (title + subtitle) and reveal it. */
function showAdventureResult(title, sub) {
  const el = document.getElementById('match-over');
  if (!el) return;
  adventureOverRaw = { title, sub: sub || '' };
  matchOverSession = null;
  writeMatchOverText(localize(title), sub ? localize(sub) : '');
  paintMatchStats(globalThis.session);
  el.hidden = false;
}

function paintMatchStats(board = globalThis.session) {
  const host = document.getElementById('match-snap');
  const table = document.getElementById('match-stats');
  if (table) {
    table.replaceChildren();
    table.hidden = true;
  }
  const doc = snapshotDocFromSession(board, ownerName);
  const meta = document.getElementById('match-over-meta');
  if (meta) meta.textContent = doc ? snapCaption(doc) : '';
  if (!host) return;
  host.replaceChildren();
  if (!doc) return;
  mountMatchSnapshot(host, doc, { caption: false });
}

function ownerName(owner) {
  const seats = lobbyResultSeats;
  if (Array.isArray(seats)) {
    const seat = seats.find((s) => s.index === owner);
    const name = (seat?.name ?? '').trim();
    if (name) return name;
  }
  return tr('Player {n}', { n: formatGameNumber(owner) });
}

function matchOverCopy(board) {
  const k = board.koth;
  let title = tr('Match over');
  let sub = '';
  if (board.matchWinner != null && board.matchWinner >= 0) {
    const winner = board.matchWinner;
    const agora = matchEndedByAgora(board);
    const localId = board.localPlayerId ?? 0;
    const watching = board.role === 'spectator' || localId < 0;
    const localWin = localId >= 0 && isAlly(winner, localId);
    if (watching) {
      title = tr('{name} won', { name: winnerName(winner) });
      sub = agora ? tr('Agora captured') : '';
    } else {
      title = localWin ? tr('Victory') : tr('Defeat');
      if (agora) {
        sub = localWin
          ? tr('Agora captured')
          : tr('Player {n} captured the agora', { n: formatGameNumber(winner) });
      } else {
        sub = localWin ? tr('Last standing') : tr('No pop remaining');
      }
    }
  } else if (k) {
    let best = 0;
    let bestScore = -1;
    for (let i = 0; i < 5; i++) {
      if ((k.scores[i] ?? 0) > bestScore) {
        bestScore = k.scores[i];
        best = i;
      }
    }
    sub = tr('Player {n} wins ({score} pts)', {
      n: formatGameNumber(best),
      score: formatGameNumber(bestScore),
    });
  }
  return { title, sub };
}

function showMatchOver(session) {
  const el = document.getElementById('match-over');
  if (!el) return;
  noteLadderResult(session, rememberLadderId());
  if (session.matchWinner != null && session.matchWinner >= 0 && matchEndedByAgora(session)) {
    aetherSteam.notifyKothDefeat(session);
  }
  adventureOverRaw = null;
  matchOverSession = session;
  const copy = matchOverCopy(session);
  writeMatchOverText(copy.title, copy.sub);
  paintMatchStats(session);
  el.hidden = false;
}

function enterPostGameObserve(session) {
  session.playPaused = false;
  session.pauseLockstep = true;
  session.simAcc = 0;
  session.setRole('spectator');
  const owners = shareVisionOwnersFromCfg({
    role: 'spectator',
    localPlayerId: session.localPlayerId,
    humanPlayers: session.humanPlayers,
    activeSlots: session.humanPlayers,
    aiPlayers: session.aiPlayers,
  });
  return owners;
}

let pendingReplayFile = null;

function hideReplaySave() {
  pendingReplayFile = null;
  const btn = document.getElementById('match-replay-save');
  if (btn) btn.hidden = true;
  replayCtl.hide();
}

function armReplaySave(session, names) {
  const btn = document.getElementById('match-replay-save');
  if (!btn) return;
  if (!session?.replayConfig) {
    hideReplaySave();
    return;
  }
  pendingReplayFile = buildReplayFile(session, {
    names,
    opponent: replayOpponentName(names, session.localPlayerId),
  });
  btn.hidden = false;
  btn.textContent = tr('Save replay · {size}', {
    size: formatReplayBytes(jsonByteLength(pendingReplayFile)),
  });
  if (btn.dataset.bound !== '1') {
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      if (pendingReplayFile) saveReplayToDisk(pendingReplayFile);
    });
  }
  replayCtl.armFromSession(session, names);
}

function useKothAi(bootCfg, stress, animStress, solo) {
  if (animStress > 0) return [];
  if (stress > 0) return STRESS_AI_PROFILES.map((p) => ({ ...p }));
  if (bootCfg.aiPlayers) return bootCfg.aiPlayers;
  if (solo) return [AI_OWNER];
  if (bootCfg.mode === 'staging' || bootCfg.mode === 'sandbox') {
    return [{ owner: AI_OWNER, temperament: 'cautious' }];
  }
  if (bootCfg.mode === 'koth') return [];
  return [AI_OWNER];
}

/** Last shard/boot message. HUD-owned offer/role labels are ignored so they don't flash. */
let statusHint = '';
let lastStatusRaw = '';
/** Assigned once bootGame creates paintStatus. */
let paintHudStatus = null;

function statusHintIsHudOwned(text) {
  if (!text) return false;
  if (/J to claim/.test(text)) return true;
  if (/^Live - /.test(text)) return true;
  return false;
}

const CORNER_VERSION = 'v 0.4';

function paintCornerMark(label) {
  const el = typeof document !== 'undefined' ? document.getElementById('version') : null;
  if (el) el.textContent = label || CORNER_VERSION;
}

function setStatusText(text) {
  const raw = text ?? '';
  lastStatusRaw = raw;
  const next = localize(raw);
  if (statusHintIsHudOwned(raw)) {
    statusHint = '';
    if (paintHudStatus) {
      paintHudStatus();
      return;
    }
  } else {
    statusHint = raw;
    if (paintHudStatus) {
      paintHudStatus();
      return;
    }
  }
  const el = document.getElementById('status-time') || document.getElementById('status');
  if (el) el.textContent = next;
}

async function waitForGetFireP2p(timeoutMs = 5000) {
  const start = performance.now();
  while (typeof globalThis.GETFIREP2P !== 'function' && performance.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 50));
  }
  return typeof globalThis.GETFIREP2P === 'function';
}

/** Soft landing for Lite (WebGPU-only). /axiom/ is src/axiom/, shipped by deploy-axiom.ps1. */
function goAxiom() {
  showFallback('WebGPU support not detected, going elsewhere...');
  // Slow / no-WebGPU boxes often miss a 1-frame notice. Wait for a real paint,
  // then hold so the card can settle before the URL swap.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      setTimeout(() => {
        location.replace(`${location.origin}/axiom/`);
      }, 3600);
    });
  });
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

/**
 * True only when a real WebGPU adapter+device can be created.
 * `navigator.gpu` alone is not enough (blocklisted GPUs, some mobiles).
 */
async function probeWebGPU(timeoutMs = 2500) {
  const gpu = navigator.gpu;
  if (!gpu) return false;
  try {
    const adapter = await withTimeout(gpu.requestAdapter(), timeoutMs, 'WebGPU adapter timeout');
    if (!adapter || adapter.isFallbackAdapter) return false;
    const device = await withTimeout(adapter.requestDevice(), timeoutMs, 'WebGPU device timeout');
    if (!device) return false;
    try {
      device.destroy?.();
    } catch {
      /* ignore */
    }
    return true;
  } catch {
    return false;
  }
}

function isWebGpuFailure(err) {
  const m = String(err?.message ?? err).toLowerCase();
  return /webgpu|requestadapter|requestdevice|gpuadapter|gpu device|no compatible/i.test(m);
}

// Splash: hold the logo through the ready hitch, then fade it. The black veil
// inside it covers the table swap. Starting the logo dissolve on the same tick
// as scene-ready starves it of frames.
const SPLASH_FADE_MS = 550;
const SPLASH_SETTLE_FRAMES = 14;
const SPLASH_SETTLE_MAX_MS = 900;
const SPLASH_VEIL_MS = 160;
/** Bumped when a match splash replaces the boot one, so a late boot fade bails. */
let splashGen = 0;
/** Lobby card refresh. Assigned once the menu exists; the splash hides that card. */
let refreshLobbyUnderSplash = () => {};
/** Close the side menu when a match splash covers the board. */
let closeMenuForSplash = () => {};
/** Start the intro clock once the splash is gone, so 00:00 is the visible map. */
let resumeStoryAfterSplash = () => {};

function workerSimMode(mode) {
  if (mode === 'koth') return 'koth';
  if (mode === 'staging' || mode === 'sandbox') return 'staging';
  if (mode === 'skirmish' || isLobbyPlayMode(mode)) return 'skirmish';
  if (mode === '1vai') return '1vai';
  return 'koth';
}

async function loadAdventureGardenUrl(ctx, url, kothShard, extras = {}) {
  let party = extras.party;
  let bank = extras.bank ?? null;
  if (!Array.isArray(party)) {
    let handoff = ctx.takeCarriedParty?.();
    if (!handoff?.party?.length) {
      ctx.captureAdventureParty?.();
      handoff = ctx.takeCarriedParty?.();
    }
    party = handoff?.party || [];
    if (bank == null) bank = handoff?.bank ?? null;
  }
  setStatusText('Loading next chapter…');
  const gardenJson = extras.garden && typeof extras.garden === 'object'
    ? extras.garden
    : await loadGardenJson(url);
  const id = ctx.localPlayerId ?? 0;
  const live = ctx.adventureLive || {
    mode: 'adventure',
    localSolo: true,
    localPlayerId: id,
    humanPlayers: [id],
    activeSlots: [id],
    role: 'player',
    seed: gardenJson.s ?? 0,
    fog: true,
    sharedVision: true,
    teamByOwner: [0, 0, 0, 0],
  };
  const humans = live.humanPlayers?.length ? live.humanPlayers : [id];
  const garden = prepareAdventureGarden(gardenJson, {
    humanPlayers: humans,
    seed: adventureDealSeed(live.seed ?? 0, gardenJson.s ?? 0),
    party: party.length ? party : null,
    bank,
  });
  const localSolo = humans.length < 2;
  const matchLobby = extras.matchLobby ?? ctx.matchLobby;
  matchLobby?.detachSession?.();
  const owned = await applyLiveConfig(ctx, {
    ...live,
    garden,
    gardenUrl: url,
    chapter: chapterIdForGardenUrl(url) || live.chapter,
    seed: garden.s,
    mapW: garden.w,
    mapH: garden.h,
    reset: true,
    inputEnabled: true,
    armyPerSide: 0,
    agoraOccupyEndsMatch: 0,
    mode: 'adventure',
    localSolo,
    humanPlayers: humans,
    activeSlots: live.activeSlots?.length ? live.activeSlots : humans,
    inputDelayTicks: localSolo ? 0 : (live.inputDelayTicks ?? 1),
    loadingLabel: 'Loading next chapter…',
    deferSplashReveal: true,
  }, kothShard);
  if (owned === false) return;
  ctx.session.pauseLockstep = false;
  ctx.session.simAcc = 0;
  ctx.adventureLive = {
    ...live,
    localSolo,
    humanPlayers: humans,
    activeSlots: live.activeSlots?.length ? live.activeSlots : humans,
    gardenUrl: url,
    chapter: chapterIdForGardenUrl(url) || live.chapter || '',
  };
  ctx.beginAdventure?.(garden);
  ctx.matchStory?.playIntro(garden?.story);
  await revealBootSplash();
  if (!localSolo) {
    if (extras.epoch != null) matchLobby?.setLockstepEpoch?.(extras.epoch | 0);
    matchLobby?.attachSession?.(ctx.session);
  }
  setStatusText('Adventure - match on');
}

async function dropAbortedLobbyStart(ctx, kothShard, matchLobby, heldSolo, owned) {
  matchLobby?.detachSession?.();
  if (owned === false || ctx._soloStarting) return;
  ctx.localSoloHold = heldSolo;
  if (!matchLobby?.isActive?.()) kothShard?.setLobbyMatchHold?.(false);
  await restoreMenuSkirmishBackdrop(ctx, { force: true });
}

async function startLobbyMatch(ctx, snapshot, kothShard, matchLobby, sideMenu) {
  if (!ctx?.session) return;
  const startRoom = snapshot?.roomId ?? null;
  const startToken = matchLobby?.pendingStartToken?.() ?? 0;
  const startStillLive = () => (
    typeof matchLobby?.isPendingStart !== 'function'
    || matchLobby.isPendingStart(startRoom, startToken)
  );
  if (!startStillLive()) return;
  primeXrAutoEnter();
  const cfg = liveConfigFromLobby(snapshot, kothShard?.getUserId?.() ?? null);
  const spectating = cfg.localPlayerId < 0;
  if (spectating && !lobbyAllowsSpectators(snapshot.mode, snapshot.settings)) {
    setStatusText('Not seated - cannot start');
    return;
  }
  let garden = null;
  const embedded = snapshot.garden && typeof snapshot.garden === 'object' ? snapshot.garden : null;
  const url = cfg.gardenUrl || gardenUrlForChapter(cfg.chapter);
  if (snapshot.mode === 'adventure' || url || embedded) {
    if (!url && !embedded) {
      setStatusText(snapshot.mode === 'adventure' ? 'That chapter is not ready yet' : 'That map is not ready yet');
      throw new Error('lobby garden missing');
    }
    try {
      const rawGarden = embedded || await loadGardenJson(url);
      garden = snapshot.mode === 'adventure'
        ? prepareAdventureGarden(rawGarden, {
          humanPlayers: cfg.humanPlayers,
          seed: adventureDealSeed(cfg.seed, rawGarden.s),
        })
        : rawGarden;
    } catch (err) {
      console.error('[lobby] map failed', err);
      setStatusText(snapshot.mode === 'adventure' ? 'Chapter map failed to load' : 'Custom map failed to load');
      throw err;
    }
  }
  if (!startStillLive()) return;
  const heldSolo = ctx.localSoloHold;
  ctx.localSoloHold = true;
  kothShard?.setLobbyMatchHold?.(true);
  try {
    const owned = await applyLiveConfig(ctx, {
      ...cfg,
      garden,
      spawnSeed: (cfg.seed ?? 0) >>> 0,
      ...(garden ? {
        seed: (garden.s ?? garden.seed ?? cfg.seed) >>> 0,
        mapW: garden.w ?? garden.width,
        mapH: garden.h ?? garden.height,
      } : {}),
      reset: true,
      inputEnabled: true,
      armyPerSide: 0,
      deferSplashReveal: true,
    }, kothShard);
    if (!startStillLive()) {
      await dropAbortedLobbyStart(ctx, kothShard, matchLobby, heldSolo, owned);
      return;
    }
    if (owned === false) {
      ctx.localSoloHold = heldSolo;
      kothShard?.setLobbyMatchHold?.(false);
      return;
    }
    ctx.setMatchMeta?.({ mode: snapshot.mode, matchId: snapshot.roomId });
    if (snapshot.mode === 'adventure') {
      ctx.adventureLive = { ...cfg };
      ctx.matchLobby = matchLobby;
      ctx.beginAdventure?.(garden);
    } else {
      ctx.endAdventure?.();
    }
    if (!cfg.localSolo) matchLobby?.attachSession?.(ctx.session);
    lobbyResultSeats = Array.isArray(snapshot.seats) ? snapshot.seats : [];
    matchRosterNames = namesFromLobbySeats(lobbyResultSeats);
    sideMenu?.close?.();
    ctx.matchStory?.playIntro(garden?.story);
    await revealBootSplash();
    if (!startStillLive()) {
      await dropAbortedLobbyStart(ctx, kothShard, matchLobby, heldSolo, true);
      return;
    }
    const label = snapshot.mode === 'teams'
      ? 'Teams'
      : snapshot.mode === 'adventure'
        ? 'Adventure'
        : snapshot.mode === 'koth'
          ? 'King of the Hill'
          : '1v1';
    setStatusText(`${label} - match on`);
  } catch (err) {
    ctx.localSoloHold = heldSolo;
    kothShard?.setLobbyMatchHold?.(false);
    matchLobby?.detachSession?.();
    console.error('[lobby] match start failed', err);
  }
}

/** Graffiti logo is lobby/loading chrome - hide it once a real match is up. */
function isLobbyGraffitiScene(mode) {
  return mode === 'skirmish' || mode === 'staging';
}

/** Porch chat stays up on the loading skirmish, the lobby, and the unit tester. */
function communityChatStaysUp(mode) {
  return mode === 'skirmish' || mode === 'staging' || mode === 'sandbox';
}

function setGraffitiHeaderVisible(on) {
  document.getElementById('header')?.classList.toggle('in-match', !on);
}

function setCommunityChatAway(away) {
  document.body?.classList.toggle('match-chat-away', !!away);
}

function syncLobbyChrome(mode) {
  setGraffitiHeaderVisible(isLobbyGraffitiScene(mode));
  setCommunityChatAway(!communityChatStaysUp(mode));
}

/**
 * Drive the catch-up progress bar inside the KOTH lobby menu while a late joiner
 * replays to the live tick, so the load is visible in the lobby the player is
 * already looking at rather than as a separate screen.
 */
function updateCatchupProgress(session) {
  const el = document.getElementById('koth-catchup');
  if (!el) return;
  const active = !!session?.replayingCatchUp && !session?.watchingReplay;
  if (!active) {
    if (!el.hidden) el.hidden = true;
    return;
  }
  if (el.hidden) el.hidden = false;
  const fill = document.getElementById('koth-catchup-fill');
  if (!fill) return;
  const progress = session.catchupProgress;
  const pct = progress && progress.targetTick > 0
    ? Math.max(0, Math.min(100, Math.round((progress.tick / progress.targetTick) * 100)))
    : 0;
  const width = `${pct}%`;
  if (fill.style.width !== width) fill.style.width = width;
}

function showMatchSplash() {
  const live = document.getElementById('boot-splash');
  if (live && live.dataset.leaving !== '1' && live.dataset.settle !== '1') {
    closeMenuForSplash();
    refreshLobbyUnderSplash();
    return;
  }
  splashGen += 1;
  let el = document.getElementById('boot-splash');
  let created = false;
  if (!el) {
    created = true;
    el = document.createElement('div');
    el.id = 'boot-splash';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML =
      `<div id="boot-veil"></div>`
      + `<img src="${assetUrl('/assets/images/skinnyheader.png')}" alt="Æther.Garden" width="506" height="56" decoding="async" />`;
    document.body.appendChild(el);
  }
  delete el.dataset.leaving;
  delete el.dataset.settle;
  el.style.pointerEvents = '';
  const img = el.querySelector('img');
  if (img) {
    img.getAnimations?.().forEach((a) => a.cancel());
    img.style.opacity = '1';
  }
  const veil = splashVeil(el);
  veil?.getAnimations?.().forEach((a) => a.cancel());
  // A fresh splash starts clear so the logo can fade the board to black.
  // The page-load splash is already black in CSS.
  if (created && veil) {
    veil.style.opacity = '0';
    pushXrFade(0, 0);
  }
  closeMenuForSplash();
  refreshLobbyUnderSplash();
}

function splashVeil(el = document.getElementById('boot-splash')) {
  if (!el) return null;
  let veil = el.querySelector('#boot-veil');
  if (!veil) {
    veil = document.createElement('div');
    veil.id = 'boot-veil';
    el.prepend(veil);
  }
  return veil;
}

function veilOpacity(veil) {
  const inline = veil.style.opacity;
  if (inline !== '') {
    const n = Number(inline);
    if (Number.isFinite(n)) return n;
  }
  const computed = Number(getComputedStyle(veil).opacity);
  return Number.isFinite(computed) ? computed : 1;
}

/**
 * Fade the black cover under the logo. `gen` bails if a newer splash took over.
 * @param {number} opacity
 * @param {number} [gen]
 */
function fadeSplashVeil(opacity, gen = splashGen) {
  const el = document.getElementById('boot-splash');
  const veil = splashVeil(el);
  if (!el || !veil || gen !== splashGen) return Promise.resolve();
  const from = veilOpacity(veil);
  veil.getAnimations?.().forEach((a) => a.cancel());
  const ms = Math.abs(from - opacity) < 0.02 ? 0 : SPLASH_VEIL_MS;
  // Headset stays black through splash dismiss so the jump lands before fade-up.
  if (!(opacity < 0.02 && matchXr)) pushXrFade(opacity, ms);
  if (ms === 0) {
    veil.style.opacity = String(opacity);
    return Promise.resolve();
  }
  veil.style.opacity = String(from);
  if (typeof veil.animate !== 'function') {
    veil.style.opacity = String(opacity);
    return Promise.resolve();
  }
  const anim = veil.animate(
    [{ opacity: from }, { opacity }],
    { duration: SPLASH_VEIL_MS, easing: 'ease-out', fill: 'forwards' },
  );
  const done = anim.finished.then(() => {
    if (gen !== splashGen) return;
    veil.style.opacity = String(opacity);
  }, () => {});
  return done;
}

/** Headset jump is applied on the next XR frame. Hold black until then. */
function waitXrCaughtUp() {
  if (!matchXr?.rig) return Promise.resolve();
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => {
      const rig = matchXr?.rig;
      if (!rig || (!rig.jump && !rig.pendingFit) || performance.now() - t0 > 500) {
        resolve();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/** Board is in place. Fade the black off, then let the logo leave as usual. */
async function revealBootSplash() {
  const gen = splashGen;
  if (xrFlight) {
    try {
      await xrFlight;
    } catch {
      /* auto-enter failed; still lift the splash */
    }
  }
  if (gen !== splashGen) return;
  await waitXrCaughtUp();
  if (gen !== splashGen) return;
  return fadeSplashVeil(0, gen).then(() => {
    if (gen !== splashGen) return;
    dismissBootSplash();
  });
}

/** @param {{ immediate?: boolean }} [opts] */
function dismissBootSplash(opts = {}) {
  document.getElementById('header')?.classList.add('map-ready');
  const el = document.getElementById('boot-splash');
  if (!el) return;
  if (opts.immediate) {
    pushXrFade(0, 0);
    el.dataset.leaving = '1';
    el.remove();
    refreshLobbyUnderSplash();
    resumeStoryAfterSplash();
    return;
  }
  if (el.dataset.leaving === '1' || el.dataset.settle === '1') return;
  el.dataset.settle = '1';
  el.style.pointerEvents = 'none';

  let frames = 0;
  const t0 = performance.now();
  const tick = () => {
    if (!el.isConnected || el.dataset.leaving === '1' || el.dataset.settle !== '1') return;
    frames += 1;
    if (frames < SPLASH_SETTLE_FRAMES && performance.now() - t0 < SPLASH_SETTLE_MAX_MS) {
      requestAnimationFrame(tick);
      return;
    }
    el.dataset.leaving = '1';
    delete el.dataset.settle;
    const img = el.querySelector('img') || el;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      pushXrFade(0, SPLASH_FADE_MS);
      el.remove();
      refreshLobbyUnderSplash();
      resumeStoryAfterSplash();
    };
    if (typeof img.animate === 'function') {
      img.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: SPLASH_FADE_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
      ).finished.then(finish, finish);
    } else {
      img.style.transition = `opacity ${SPLASH_FADE_MS}ms cubic-bezier(0.4, 0, 1, 1)`;
      void img.offsetWidth;
      img.style.opacity = '0';
      img.addEventListener('transitionend', finish, { once: true });
    }
    setTimeout(finish, SPLASH_FADE_MS + 200);
  };
  requestAnimationFrame(tick);
}

function showFallback(msg) {
  dismissBootSplash({ immediate: true });
  const canvas = document.getElementById('canvas');
  if (canvas) canvas.style.display = 'none';
  const el = document.getElementById('fallback');
  if (!el) return;
  el.style.display = 'grid';
  const heading = el.querySelector('strong');
  const p = el.querySelector('[data-msg]');
  if (navigator.onLine === false) {
    if (heading) heading.textContent = tr("You're offline");
    if (p) p.textContent = tr('Reconnect to play Æther.Garden.');
    return;
  }
  if (p && msg) p.textContent = localize(msg);
}

onLocaleChange(() => {
  paintXrButton(!!matchXr);
  paintXrAutoButton();
  if (lastStatusRaw) setStatusText(lastStatusRaw);
  if (adventureOverRaw) {
    writeMatchOverText(
      localize(adventureOverRaw.title),
      adventureOverRaw.sub ? localize(adventureOverRaw.sub) : '',
    );
    paintMatchStats(globalThis.session);
  } else if (matchOverSession) {
    const copy = matchOverCopy(matchOverSession);
    writeMatchOverText(copy.title, copy.sub);
    paintMatchStats(matchOverSession);
  }
  if (pendingReplayFile) {
    const btn = document.getElementById('match-replay-save');
    if (btn && !btn.hidden) {
      btn.textContent = tr('Save replay · {size}', {
        size: formatReplayBytes(jsonByteLength(pendingReplayFile)),
      });
    }
  }
});

main().catch((err) => {
  console.error(err);
  if (isWebGpuFailure(err)) {
    goAxiom();
    return;
  }
  showFallback(String(err?.message ?? err));
});
