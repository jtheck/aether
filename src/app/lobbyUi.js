// Side-menu type drawers + center match room + reduced sidebar copy.

import { sameUserId } from '../lobby/ids.js';
import { lobbyAiColor, lobbyAiLabel } from '../lobby/roster.js';
import { rosterStatusLabel } from './viewFollow.js';
import { observerSheetIndexFromCode } from './observerData.js';
import { cleanMapName, FIELD_SIZES, MODE_IDS, getMode, mapTypeFitsLobby, selectableAdventureChapters } from '../lobby/modes.js';
import { matchCardOpen, quietCountdownMs } from '../lobby/protocol.js';
import { aetherSteam } from './steam.js';
import { stashSessionGarden, writeCampaignPack } from './gardenSession.js';
import { formatWorkshopRef, isWorkshopRef, parseWorkshopRef } from './workshop.js';
import { flattenCampaignChapters, formatPackRef, isCampaignBundle, normalizeCampaignIndex } from '../story/campaignPack.js';
import { fetchOfficialHouseMaps, gardenPreviewDataUrl, lobbyMapPreviewUrl } from '../houseMapCatalog.js';
import { getLadderAssignment } from './ladderSession.js';
import { getActiveLocale, localize, onLocaleChange, t } from '../i18n/i18n.js';

/**
 * @param {object} lobby
 * @returns {{ title: string, meta: string, label: string }}
 */
export function formatTypeLobbyRow(lobby) {
  const title = (lobby.hostName ?? '').trim() || t('Open lobby');
  const seats = `${lobby.playerCount ?? 0}/${lobby.maxPlayers ?? 0}`;
  const chapter = String(lobby.settings?.chapter || '');
  const mapName = cleanMapName(lobby.settings?.mapName);
  const field = lobby.mode !== 'adventure' && chapter
    ? (mapName || t('custom map'))
    : t(lobby.settings?.fieldSize || '');
  const watching = lobby.spectatorCount
    ?? (Array.isArray(lobby.spectators) ? lobby.spectators.length : 0);
  const bits = [seats];
  if (field) bits.push(field);
  if (watching > 0) bits.push(t('{n} watching', { n: watching }));
  const meta = bits.join('  ·  ');
  return { title, meta, label: t('Join {title}, {seats}', { title, seats }) };
}

/**
 * Headline while lockstep is parked on one or more peers.
 * Empty when no one is identified yet.
 * @param {string[]} names
 */
export function formatLockstepStallTitle(names) {
  const list = [];
  const seen = new Set();
  for (const raw of names || []) {
    const name = String(raw ?? '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    list.push(name);
  }
  if (list.length === 0) return '';
  if (list.length === 1) return t('{name} is lagging', { name: list[0] });
  if (list.length === 2) return t('{a} and {b} are lagging', { a: list[0], b: list[1] });
  return t('{list} and {last} are lagging', {
    list: list.slice(0, -1).join(', '),
    last: list[list.length - 1],
  });
}

/** Seat names for the player ids lockstep is waiting on. */
export function namesForLockstepWaiters(seats, waiterIds) {
  const names = [];
  for (const id of waiterIds || []) {
    const playerId = id | 0;
    const seat = (seats || []).find((s) => (
      s?.kind === 'human' && Number.isInteger(s.index) && s.index === playerId
    ));
    names.push((seat?.name || '').trim() || t('Player {n}', { n: playerId + 1 }));
  }
  return names;
}

/**
 * @param {object} state
 * @returns {{ title: string, meta: string }}
 */
function ladderMatchTitle(mode) {
  if (mode === 'teams') return t('2v2 Ladder');
  if (mode === 'koth') return t('KOTH Ladder');
  return t('1v1 Ladder');
}

function ladderRating(userId) {
  const players = getLadderAssignment()?.players;
  if (!Array.isArray(players) || !userId) return '';
  const player = players.find((row) => sameUserId(row?.userId, userId));
  const rating = player?.rating;
  return Number.isFinite(rating) ? String(rating | 0) : '';
}

export function formatMatchStatus(state) {
  const mode = getMode(state.mode);
  const name = (state.hostName ?? '').trim();
  const seats = `${state.playerCount ?? 0}/${state.maxPlayers ?? mode?.maxPlayers ?? 0}`;
  const modeName = t(mode?.name ?? 'lobby');
  if (state.ranked) {
    const title = ladderMatchTitle(state.mode);
    if (state.mode === 'onevsone') {
      const names = (state.seats || [])
        .filter((seat) => seat?.kind === 'human')
        .map((seat) => (seat.name || '').trim())
        .filter(Boolean);
      if (names.length >= 2) return { title, meta: t('{a} vs {b}', { a: names[0], b: names[1] }) };
    }
    return { title, meta: seats };
  }
  if (state.watching) return { title: name ? t('Watching {name}', { name }) : t('Watching'), meta: seats };
  if (state.hosting) return { title: t('Your {mode}', { mode: modeName }), meta: seats };
  return {
    title: name ? t("In {name}'s {mode}", { name, mode: modeName }) : t('In lobby'),
    meta: seats,
  };
}

/** @param {{ name?: string, userId?: string | null }} seat @param {string | null} localId */
export function formatSeatName(seat, localId, kingOwner = -1) {
  const name = (seat.name || '').trim() || t('Player');
  const shown = sameUserId(seat.userId, localId) ? t('{name} (you)', { name }) : name;
  const crowned = !seat.watching && kingOwner >= 0 && (seat.index | 0) === kingOwner;
  return `${crowned ? '👑 ' : ''}${shown}`;
}

/** @param {string} modeId */
export function formatCreateLobbyLabel(modeId) {
  const mode = getMode(modeId);
  return mode ? t('Create {mode} lobby', { mode: t(mode.name) }) : t('Create lobby');
}

/** @param {number} ms */
export function formatCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s <= 0 ? t('Starting…') : t('Starting in {n}', { n: s });
}

/** @param {string} reason */
export function formatStartLabel(can, reason, countdownMs, phase) {
  if (phase === 'playing') return t('In match');
  if (phase === 'starting') return t('Starting…');
  if (phase === 'countdown') return formatCountdown(countdownMs);
  if (!can) return reason ? localize(reason) : t('Start');
  return t('Start');
}

/**
 * @param {HTMLElement} listEl
 * @param {HTMLElement | null} emptyEl
 * @param {object[]} lobbies
 */
export function syncTypeLobbyList(listEl, emptyEl, lobbies) {
  if (emptyEl) emptyEl.hidden = lobbies.length > 0;
  const keep = new Set(lobbies.map((lobby) => lobby.roomId));
  for (const btn of [...listEl.querySelectorAll('[data-room-id]')]) {
    if (!keep.has(btn.dataset.roomId) || btn.dataset.spectate === '1') btn.remove();
  }
  for (const lobby of lobbies) {
    const row = formatTypeLobbyRow(lobby);
    let btn = listEl.querySelector(`[data-room-id="${CSS.escape(lobby.roomId)}"]`);
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn koth-lobby-row';
      btn.dataset.roomId = lobby.roomId;
      const name = document.createElement('span');
      name.className = 'koth-lobby-name';
      const meta = document.createElement('span');
      meta.className = 'koth-lobby-meta';
      btn.append(name, meta);
      listEl.append(btn);
    }
    if (lobby.from) btn.dataset.from = lobby.from;
    if (btn.getAttribute('aria-label') !== row.label) btn.setAttribute('aria-label', row.label);
    const nameEl = btn.querySelector('.koth-lobby-name');
    const metaEl = btn.querySelector('.koth-lobby-meta');
    if (nameEl && nameEl.textContent !== row.title) nameEl.textContent = row.title;
    if (metaEl && metaEl.textContent !== row.meta) metaEl.textContent = row.meta;
  }
}

function setText(el, text) {
  if (!el || el.textContent === text) return;
  el.textContent = text;
}

function setHidden(el, hidden) {
  if (!el || el.hidden === hidden) return;
  el.hidden = hidden;
}

function paintMoves(row, userId, hostMoves, seatIndex = null) {
  let moves = row.querySelector('.lobby-seat-moves');
  if (!hostMoves) {
    moves?.remove();
    return;
  }
  if (!moves) {
    moves = document.createElement('span');
    moves.className = 'lobby-seat-moves';
    const up = document.createElement('button');
    up.type = 'button';
    up.className = 'lobby-seat-move';
    up.dataset.dir = '-1';
    up.textContent = '↑';
    const down = document.createElement('button');
    down.type = 'button';
    down.className = 'lobby-seat-move';
    down.dataset.dir = '1';
    down.textContent = '↓';
    moves.append(up, down);
    row.append(moves);
  }
  const keyed = Boolean(userId) || Number.isInteger(seatIndex);
  for (const btn of moves.querySelectorAll('button')) {
    btn.dataset.userId = userId || '';
    if (Number.isInteger(seatIndex)) btn.dataset.seat = String(seatIndex);
    else delete btn.dataset.seat;
    btn.hidden = !keyed;
  }
}

function paintAuto(row, seat, hostAuto) {
  let btn = row.querySelector('.lobby-seat-auto');
  const open = hostAuto && Number.isInteger(seat.index) && (seat.kind === 'empty' || seat.kind === 'ai');
  if (!open) {
    btn?.remove();
    return;
  }
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lobby-seat-auto lobby-seat-move';
    const moves = row.querySelector('.lobby-seat-moves');
    if (moves) row.insertBefore(btn, moves);
    else row.append(btn);
  }
  const filled = seat.kind === 'ai';
  btn.dataset.autoSeat = String(seat.index);
  btn.textContent = t('Auto');
  btn.title = filled
    ? t('{ai}. Click for the next one', { ai: t(lobbyAiLabel(seat.ai)) })
    : t('Fill this seat with Auto');
}

function paintSeats(container, seats, {
  teams, localId, compact, spectators, hostMoves, hostAuto = false, followUserId, kingOwner = -1, laggingIds = null, ratings = false,
  hostId = null,
}) {
  if (!container) return;
  const groups = teams
    ? [
      { label: t('Team A'), items: seats.filter((s) => s.team === 0) },
      { label: t('Team B'), items: seats.filter((s) => s.team === 1) },
    ]
    : [{ label: compact ? '' : t('Players'), items: seats }];
  if (spectators?.length) {
    groups.push({
      label: t('Watching'),
      items: spectators.map((s) => ({
        kind: 'human',
        name: s.name,
        userId: s.userId,
        color: s.color,
        ready: false,
        replay: Boolean(s.replay),
        watching: true,
      })),
    });
  }

  const wanted = groups.length;
  while (container.children.length > wanted) container.lastElementChild?.remove();
  while (container.children.length < wanted) {
    const wrap = document.createElement('div');
    wrap.className = 'lobby-seat-group';
    const title = document.createElement('div');
    title.className = 'lobby-seat-group-title';
    const list = document.createElement('div');
    list.className = 'lobby-seat-list';
    wrap.append(title, list);
    container.append(wrap);
  }

  groups.forEach((group, gi) => {
    const wrap = container.children[gi];
    const title = wrap.querySelector('.lobby-seat-group-title');
    const list = wrap.querySelector('.lobby-seat-list');
    setText(title, group.label);
    setHidden(title, !group.label);
    while (list.children.length > group.items.length) list.lastElementChild?.remove();
    while (list.children.length < group.items.length) {
      const row = document.createElement('div');
      row.className = 'lobby-seat';
      const name = document.createElement('span');
      name.className = 'lobby-seat-name';
      const status = document.createElement('span');
      status.className = 'lobby-seat-status';
      row.append(name, status);
      list.append(row);
    }
    group.items.forEach((seat, i) => {
      const row = list.children[i];
      const nameEl = row.querySelector('.lobby-seat-name');
      const statusEl = row.querySelector('.lobby-seat-status');
      if (seat.kind === 'human') {
        setText(nameEl, formatSeatName(seat, localId, seat.watching ? -1 : kingOwner));
        if (nameEl) nameEl.style.color = seat.color || '';
        const lagging = Boolean(
          laggingIds
          && Number.isInteger(seat.index)
          && laggingIds.has(seat.index),
        );
        const rating = ratings && !lagging && !seat.watching ? ladderRating(seat.userId) : '';
        const host = Boolean(hostId) && !seat.watching && sameUserId(seat.userId, hostId);
        setText(statusEl, rating || rosterStatusLabel({ ...seat, lagging, host }));
        const canFollow = Boolean(seat.replay) && !sameUserId(seat.userId, localId);
        const following = canFollow && followUserId && sameUserId(seat.userId, followUserId);
        if (canFollow) row.dataset.replayUser = seat.userId;
        else delete row.dataset.replayUser;
        if (statusEl) {
          statusEl.style.cursor = canFollow ? 'pointer' : '';
          statusEl.style.textDecoration = following ? 'underline' : '';
          statusEl.title = canFollow ? (following ? t('Following') : t('Follow replay')) : '';
        }
        paintMoves(row, seat.userId, hostMoves);
        paintAuto(row, seat, false);
      } else if (seat.kind === 'ai') {
        setText(nameEl, t('Auto · {ai}', { ai: t(lobbyAiLabel(seat.ai)) }));
        if (nameEl) nameEl.style.color = lobbyAiColor(seat.ai);
        setText(statusEl, '');
        delete row.dataset.replayUser;
        if (statusEl) {
          statusEl.style.cursor = '';
          statusEl.style.textDecoration = '';
          statusEl.title = '';
        }
        paintMoves(row, '', hostMoves && teams, seat.index);
        paintAuto(row, seat, hostAuto);
      } else {
        setText(nameEl, t('Waiting…'));
        if (nameEl) nameEl.style.color = '';
        setText(statusEl, '');
        delete row.dataset.replayUser;
        if (statusEl) {
          statusEl.style.cursor = '';
          statusEl.style.textDecoration = '';
          statusEl.title = '';
        }
        paintMoves(row, '', hostMoves);
        paintAuto(row, seat, hostAuto);
      }
    });
  });
}

function optionEl(id, name) {
  const opt = document.createElement('option');
  opt.value = id;
  opt.textContent = name;
  return opt;
}

/** Flat options, with a `group` field gathered under that episode header. */
export function groupSelectOptions(values, labelOf = (v) => v) {
  const rows = [];
  let current = null;
  for (const v of values || []) {
    const id = typeof v === 'string' ? v : v.id;
    const name = typeof v === 'string' ? labelOf(v) : (v.label || v.name || id);
    const group = typeof v === 'string' ? '' : String(v.group || '');
    if (group && current?.group === group) {
      current.options.push({ id, name });
      continue;
    }
    if (group) {
      current = { group, options: [{ id, name }] };
      rows.push(current);
      continue;
    }
    current = null;
    rows.push({ id, name });
  }
  return rows;
}

function fillSelect(select, values, current, labelOf = (v) => v) {
  if (!select) return;
  const sig = (values || []).map((v) => (typeof v === 'string' ? v : `${v.group || ''}\0${v.id}\0${v.label || v.name || ''}`)).join('\n');
  if (select.dataset.optSig !== sig) {
    select.dataset.optSig = sig;
    select.replaceChildren();
    for (const row of groupSelectOptions(values, labelOf)) {
      if (row.group) {
        const heading = document.createElement('optgroup');
        heading.label = row.group;
        for (const opt of row.options) heading.appendChild(optionEl(opt.id, opt.name));
        select.appendChild(heading);
      } else {
        select.appendChild(optionEl(row.id, row.name));
      }
    }
  }
  if (current != null && select.value !== String(current)) select.value = String(current);
}

function workshopChapterLabel(item, garden) {
  const title = item.title || garden.name || item.id;
  if ((item.gardens?.length || 0) > 1) return `${title} - ${garden.name || garden.file}`;
  return title;
}

function chapterChoice(id, name, group = '') {
  return { id, name: name || id, group: group || '' };
}

function unknownChapterLabel(chapterId) {
  const cur = String(chapterId || '');
  if (cur.toLowerCase().startsWith('pack:')) return t('Custom campaign');
  if (cur === 'session') return t('Custom map');
  if (isWorkshopRef(cur)) return t('Workshop map');
  return '';
}

/**
 * One entry per campaign. Chapters stay inside that campaign, grouped by episode.
 * A loaded pack does not join the official list.
 */
export function adventureLobbySources(workshopItems, localChapters, current, search, hostname) {
  const sources = [];
  const official = selectableAdventureChapters(search, hostname)
    .filter((c) => c.garden)
    .map((c) => chapterChoice(c.id, c.name, c.episode || ''));
  if (official.length) sources.push({ id: 'official', name: t('Adventure'), chapters: official });

  const local = (Array.isArray(localChapters) ? localChapters : []).filter((row) => row?.id);
  if (local.length) {
    const named = local.find((row) => row.campaign);
    const name = named?.campaign
      || (local.length === 1 ? (local[0].name || t('Campaign')) : t('Campaign'));
    sources.push({
      id: 'local',
      name,
      chapters: local.map((row) => chapterChoice(row.id, row.name, row.group || '')),
    });
  }

  const loose = [];
  for (const item of workshopItems || []) {
    const index = normalizeCampaignIndex(item.campaign);
    if (index) {
      const packed = flattenCampaignChapters(index);
      const title = item.title || item.campaign?.name || item.id;
      sources.push({
        id: `workshop:${item.id}`,
        name: title,
        chapters: packed.map((ch) => chapterChoice(
          formatWorkshopRef(item.id, ch.file),
          packed.length > 1 ? (ch.name || ch.file) : title,
          packed.length > 1 ? (ch.episode || '') : '',
        )),
      });
      continue;
    }
    for (const garden of item.gardens || []) {
      loose.push(chapterChoice(
        formatWorkshopRef(item.id, garden.file),
        workshopChapterLabel(item, garden),
      ));
    }
  }
  if (loose.length) sources.push({ id: 'workshop', name: t('Workshop'), chapters: loose });

  const cur = String(current || '');
  if (cur && !sources.some((src) => src.chapters.some((ch) => ch.id === cur))) {
    const name = unknownChapterLabel(cur);
    if (name) {
      const parsed = parseWorkshopRef(cur);
      const home = parsed && sources.find((src) => src.id === `workshop:${parsed.id}`);
      const choice = chapterChoice(cur, name);
      if (home) home.chapters.unshift(choice);
      else sources.push({ id: 'current', name, chapters: [choice] });
    }
  }
  return sources;
}

/** Id of the campaign that owns this chapter, or the first campaign. A loaded pack wins a shared id. */
export function sourceForChapter(sources, chapterId) {
  const cur = String(chapterId || '');
  const hits = sources.filter((src) => src.chapters.some((ch) => ch.id === cur));
  return hits.find((src) => src.id === 'local')?.id || hits[0]?.id || sources[0]?.id || '';
}

/** Chapters for the campaign that owns `current`, grouped by episode. */
export function chapterSelectOptions(workshopItems, current, search, hostname, localChapters) {
  const sources = adventureLobbySources(workshopItems, localChapters, current, search, hostname);
  const id = sourceForChapter(sources, current);
  return sources.find((src) => src.id === id)?.chapters || [];
}

/**
 * Start count on a lobby map row, such as (2p) or (4p).
 * @param {unknown} spawns
 */
export function mapPlayerCountLabel(spawns) {
  const n = Number(spawns) | 0;
  if (n < 2) return '';
  return `(${n}p)`;
}

function decorateMapOption(row) {
  const mark = mapPlayerCountLabel(row?.spawns);
  if (!mark) return row;
  const name = row.name || row.id;
  return { ...row, name, label: `${name} ${mark}` };
}

/** Workshop, official house maps, and loaded gardens for 1v1 / teams. Empty chapter = auto field. */
export function customMapSelectOptions(workshopItems, current, localMaps, modeId, officialMaps, currentName = '') {
  const official = (Array.isArray(officialMaps) ? officialMaps : [])
    .filter((row) => row?.id && mapTypeFitsLobby(row.mapType, modeId));
  const local = (Array.isArray(localMaps) ? localMaps : [])
    .filter((row) => row?.id)
    .map((row) => ({
      id: row.id,
      name: row.name || row.id,
      group: row.group || '',
      spawns: row.spawns,
      preview: row.preview || '',
    }));
  const extra = [];
  for (const item of workshopItems || []) {
    if (normalizeCampaignIndex(item.campaign)) continue;
    for (const garden of item.gardens || []) {
      if (!mapTypeFitsLobby(garden.mapType, modeId)) continue;
      extra.push({
        id: formatWorkshopRef(item.id, garden.file),
        name: workshopChapterLabel(item, garden),
        spawns: garden.spawns,
      });
    }
  }
  const cur = String(current || '');
  const known = [...official, ...local, ...extra];
  if (cur && !known.some((row) => row.id === cur)) {
    const named = cleanMapName(currentName);
    extra.unshift({
      id: cur,
      name: named || t(cur === 'session' ? 'Custom map' : isWorkshopRef(cur) ? 'Workshop map' : 'Custom map'),
      placeholder: !named,
    });
  }
  return [...official, ...local, ...extra].map(decorateMapOption);
}

/**
 * @param {object} opts
 * @param {object} opts.gameLobby
 * @param {object} opts.matchLobby
 * @param {() => boolean} [opts.isKothLive]
 * @param {() => boolean} [opts.isLadderQueued]
 * @param {() => string | null} [opts.getUserId]
 * @param {() => void} [opts.onCloseMenu]
 * @param {() => void} [opts.onLobbyVisible]
 * @param {() => void | Promise<void>} [opts.onDismissSoloScore]
 * @param {(userId: string) => void} [opts.onFollowReplay]
 * @param {() => string | null} [opts.getFollowUser]
 */
export function setupLobbyUi({
  gameLobby, matchLobby, isKothLive, isLadderQueued, getUserId, onCloseMenu, onLobbyVisible, onDismissSoloScore, onFollowReplay, getFollowUser, getKing,
}) {
  const drawersRoot = document.getElementById('menu-lobbies');
  const sidebar = document.getElementById('menu-match');
  const overlay = document.getElementById('match-lobby-overlay');
  const overlayPanel = overlay?.querySelector?.('.match-lobby-panel');
  const overlayMin = document.getElementById('match-lobby-min');
  const matchOverEl = document.getElementById('match-over');
  if (!drawersRoot || !gameLobby || !matchLobby) return { refresh() {} };
  drawersRoot.hidden = false;

  const drawers = new Map();
  for (const mode of MODE_IDS) {
    const el = drawersRoot.querySelector(`[data-mode="${mode}"]`);
    if (!el) continue;
    drawers.set(mode, {
      el,
      toggle: el.querySelector('.lobby-drawer-toggle'),
      body: el.querySelector('.lobby-drawer-body'),
      list: el.querySelector('.lobby-type-list'),
      empty: el.querySelector('.lobby-type-empty'),
      create: el.querySelector('.lobby-create'),
    });
    const create = drawers.get(mode)?.create;
    if (create) create.textContent = formatCreateLobbyLabel(mode);
  }

  const sideStatus = document.getElementById('menu-match-status');
  const sideMeta = document.getElementById('menu-match-meta');
  const sideSeats = document.getElementById('menu-match-seats');
  const sideReady = document.getElementById('menu-match-ready');
  const sideStart = document.getElementById('menu-match-start');
  const sideConcede = document.getElementById('menu-match-concede');
  const sideLeave = document.getElementById('menu-match-leave');

  const panelTitle = document.getElementById('match-lobby-title');
  const panelSeats = document.getElementById('match-lobby-seats');
  const panelReady = document.getElementById('match-lobby-ready');
  const panelStart = document.getElementById('match-lobby-start');
  const panelConcede = document.getElementById('match-lobby-concede');
  const panelLeave = document.getElementById('match-lobby-leave');
  const panelNote = document.getElementById('match-lobby-note');
  const fieldSelect = document.getElementById('match-lobby-field');
  const seedInput = document.getElementById('match-lobby-seed');
  const chapterSelect = document.getElementById('match-lobby-chapter');
  const campaignSelect = document.getElementById('match-lobby-campaign');
  const mapSelect = document.getElementById('match-lobby-map');
  const mapPreviewOpen = document.getElementById('match-lobby-map-preview-open');
  const mapPreview = document.getElementById('match-lobby-map-preview');
  const mapZoom = document.getElementById('map-preview-zoom');
  const mapZoomImg = document.getElementById('map-preview-zoom-img');
  const spectatorInput = document.getElementById('match-lobby-spectators');
  const fieldRow = document.getElementById('match-lobby-field-row');
  const seedRow = document.getElementById('match-lobby-seed-row');
  const chapterRow = document.getElementById('match-lobby-chapter-row');
  const chapterLabel = chapterRow?.querySelector('label');
  const campaignRow = document.getElementById('match-lobby-campaign-row');
  const mapRow = document.getElementById('match-lobby-map-row');
  const spectatorRow = document.getElementById('match-lobby-spectators-row');

  function kothLive() {
    return Boolean(isKothLive?.());
  }

  let lastSig = '';
  let overlayParked = false;
  /** Drawers the quiet-KOTH search opened. Closed again when that mode goes quiet. */
  const openedBySearch = new Set();
  /** User shut this drawer while it still had matches. */
  const closedByUser = new Set();
  let workshopItems = [];
  /** @type {Record<string, string>} */
  const workshopPreviews = {};
  const workshopPreviewTried = new Set();
  let localChapters = [];
  let adventureSources = [];
  let localMaps = [];
  let mapChoices = [];
  /** @type {Record<string, { id: string, name: string, group?: string, mapType?: string }[]>} */
  let officialHouseMaps = { onevsone: [], teams: [] };
  let lastWorkshopPull = 0;
  let lastOfficialPull = 0;
  let shownMapPreview = '';
  let failedMapPreview = '';

  function closeMapZoom() {
    if (!mapZoom) return;
    mapZoom.hidden = true;
  }

  function paintMapPreview(url) {
    if (!mapPreviewOpen || !mapPreview) return;
    if (!url || url === failedMapPreview) {
      mapPreviewOpen.hidden = true;
      closeMapZoom();
      return;
    }
    if (shownMapPreview !== url) {
      shownMapPreview = url;
      mapPreview.src = url;
      if (mapZoom && !mapZoom.hidden && mapZoomImg) mapZoomImg.src = url;
    }
    mapPreviewOpen.hidden = false;
  }

  mapPreview?.addEventListener('error', () => {
    failedMapPreview = shownMapPreview;
    if (mapPreviewOpen) mapPreviewOpen.hidden = true;
    closeMapZoom();
  });
  mapPreviewOpen?.addEventListener('click', () => {
    if (!mapZoom || !mapZoomImg || !mapPreview?.src) return;
    mapZoomImg.src = mapPreview.src;
    mapZoom.hidden = false;
  });
  mapZoom?.addEventListener('click', closeMapZoom);

  function pullOfficialHouseMaps() {
    const now = Date.now();
    if (now - lastOfficialPull < 3000) return;
    lastOfficialPull = now;
    void Promise.all([
      fetchOfficialHouseMaps('onevsone'),
      fetchOfficialHouseMaps('teams'),
    ]).then(([onevsone, teams]) => {
      const stamp = (rows) => rows.map((r) => `${r.id}\0${r.name}`).join();
      const sig = `${stamp(onevsone)}|${stamp(teams)}`;
      const prev = `${stamp(officialHouseMaps.onevsone)}|${stamp(officialHouseMaps.teams)}`;
      if (sig === prev) return;
      officialHouseMaps = { onevsone, teams };
      lastSig = '';
      refresh();
    });
  }

  function pullWorkshopChapters() {
    const now = Date.now();
    if (now - lastWorkshopPull < 3000) return;
    lastWorkshopPull = now;
    void aetherSteam.listWorkshopMaps().then((items) => {
      const next = Array.isArray(items) ? items : [];
      const sig = next.flatMap((item) => (item.gardens || []).map((g) => `${item.id}:${g.file}`)).join();
      const prev = workshopItems.flatMap((item) => (item.gardens || []).map((g) => `${item.id}:${g.file}`)).join();
      if (sig !== prev) {
        workshopItems = next;
        lastSig = '';
        refresh();
      }
      rememberWorkshopPreviews(next);
    });
  }

  function rememberWorkshopPreviews(items) {
    for (const item of items || []) {
      for (const garden of item.gardens || []) {
        const ref = formatWorkshopRef(item.id, garden.file);
        if (!ref || workshopPreviewTried.has(ref)) continue;
        workshopPreviewTried.add(ref);
        void aetherSteam.loadWorkshopGarden(item.id, garden.file).then((data) => {
          const url = gardenPreviewDataUrl(data?.pv);
          if (!url) return;
          workshopPreviews[ref] = url;
          lastSig = '';
          refresh();
        });
      }
    }
  }

  function refresh() {
    const live = kothLive();
    const active = matchLobby.isActive();
    const state = active ? matchLobby.getState() : null;
    const fullMs = matchLobby.countdownMs?.() ?? 0;
    const cardOpen = matchCardOpen(state, fullMs);
    const queued = Boolean(isLadderQueued?.());
    const busy = live || active || queued;
    revealFoundModes(busy);
    const open = [...drawers].map(([m, ui]) => `${m}:${ui.toggle?.getAttribute('aria-expanded')}`).join();
    const lists = MODE_IDS.map((m) => gameLobby.listLobbies(m).map((l) => `${l.roomId}:${l.playerCount}`).join(',')).join('|');
    const matchOverOn = Boolean(matchOverEl) && !matchOverEl.hidden;
    const splashUp = Boolean(document.getElementById('boot-splash'));
    const sig = [
      getActiveLocale(),
      live, active, open, lists,
      state?.phase, state?.playerCount, state?.countdownEndsAt,
      Boolean(matchLobby.lockstepStalled?.()),
      (matchLobby.lockstepWaiters?.() ?? []).join(','),
      Math.ceil(fullMs / 200),
      cardOpen,
      state?.settings?.fieldSize, state?.settings?.seed, state?.settings?.chapter,
      state?.settings?.mapName, state?.settings?.allowSpectators,
      state?.loadingMap,
      workshopItems.flatMap((item) => (item.gardens || []).map((g) => `${item.id}:${g.file}:${g.mapType || ''}`)).join(),
      localChapters.map((row) => row.id).join(),
      localMaps.map((row) => `${row.id}:${row.name || ''}`).join(),
      officialHouseMaps.onevsone.map((row) => row.id).join(),
      officialHouseMaps.teams.map((row) => row.id).join(),
      JSON.stringify(state?.seats ?? []),
      JSON.stringify(state?.spectators ?? []),
      state?.watching,
      state?.ranked,
      Boolean(matchLobby.hasForfeited?.()),
      overlayParked, matchOverOn, splashUp,
      Boolean(isLadderQueued?.()),
    ].join('/');
    if (sig === lastSig) return;
    lastSig = sig;
    const practice = document.getElementById('menu-solo');
    practice?.classList.toggle('is-dimmed', busy);
    for (const id of ['practice-toggle', 'solo_ai_b', 'open_replay_b', 'unit_tester_b', 'stressful_b']) {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = busy;
    }
    for (const id of ['menu-koth-start']) {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = active || queued;
    }

    for (const [mode, ui] of drawers) {
      ui.el.classList.toggle('is-dimmed', busy);
      const open = ui.toggle?.getAttribute('aria-expanded') === 'true';
      setHidden(ui.body, !open);
      if (ui.create) {
        ui.create.disabled = busy;
        ui.create.textContent = formatCreateLobbyLabel(mode);
      }
      if (open && !busy) syncTypeLobbyList(ui.list, ui.empty, gameLobby.listLobbies(mode));
      else if (ui.list && !open) ui.list.replaceChildren();
      ui.el.classList.toggle('is-match-type', Boolean(state && state.mode === mode));
    }

    const inPlay = state?.phase === 'playing';
    const stalled = Boolean(matchLobby.lockstepStalled?.());
    const waiterIds = stalled ? (matchLobby.lockstepWaiters?.() ?? []) : [];
    const laggingIds = new Set(waiterIds.map((id) => id | 0));
    const stallTitle = formatLockstepStallTitle(namesForLockstepWaiters(state?.seats, waiterIds))
      || t('Waiting for players…');
    const ranked = Boolean(state?.ranked);
    const showOverlay = splashUp
      ? false
      : cardOpen
        ? false
        : ranked
          ? matchOverOn
          : (active && (!inPlay || stalled)) || matchOverOn;
    // No room: the score card stands alone. A fresh lobby must not wear it.
    const scoreOnly = Boolean(matchOverOn && !active);
    overlay?.classList.toggle('is-ranked-result', Boolean((ranked && matchOverOn) || scoreOnly));
    const overlayOpening = Boolean(overlay?.hidden && showOverlay);
    if (overlayOpening) overlayParked = false;
    overlay?.classList.toggle('is-lag', Boolean(showOverlay && inPlay && stalled));
    overlay?.classList.toggle('is-parked', Boolean(showOverlay && overlayParked && !(inPlay && stalled)));
    setHidden(sidebar, !active || cardOpen);
    setHidden(overlay, !showOverlay);
    setHidden(overlayPanel, !active && !scoreOnly);
    if (scoreOnly) setText(panelLeave, t('Play again'));
    setHidden(panelLeave, false);
    if (overlayMin) {
      const compact = Boolean(overlay?.classList.contains('is-parked'));
      overlayMin.textContent = compact ? '+' : '−';
      overlayMin.setAttribute('aria-label', compact ? t('Expand lobby') : t('Minimize lobby'));
    }
    if (overlayOpening) {
      onCloseMenu?.();
      if (active) onLobbyVisible?.();
    }
    if (!active || !state) return;

    const mode = getMode(state.mode);
    const status = formatMatchStatus(state);
    const localId = getUserId?.() ?? null;
    const mySeat = state.seats.find((s) => sameUserId(s.userId, localId));
    const quietMs = quietCountdownMs(state, fullMs);
    const startLabel = formatStartLabel(
      matchLobby.canStart(),
      matchLobby.startBlockReason(),
      quietMs,
      state.phase,
    );
    const canClickStart = state.hosting && matchLobby.canStart() && state.phase === 'waiting';

    setText(sideStatus, inPlay && stalled ? stallTitle : status.title);
    setText(sideMeta, status.meta);
    setText(panelTitle, inPlay && stalled
      ? stallTitle
      : t('{mode} - {status}', {
        mode: t(mode?.name ?? 'Lobby'),
        status: state.hosting ? t('host') : status.title,
      }));
    const hostMoves = state.hosting && (state.phase === 'waiting' || state.phase === 'countdown');
    const hostAuto = hostMoves && !ranked && Boolean(mode?.allowAi);
    const followUserId = getFollowUser?.() ?? null;
    const kingOwner = state.mode === 'koth' ? (getKing?.() ?? -1) : -1;
    const hostId = state.hostId || (state.hosting ? localId : null);
    paintSeats(sideSeats, state.seats, {
      teams: Boolean(mode?.teams), localId, compact: true, spectators: state.spectators, hostMoves, hostAuto, followUserId, kingOwner, laggingIds, ratings: ranked, hostId,
    });
    paintSeats(panelSeats, state.seats, {
      teams: Boolean(mode?.teams), localId, compact: false, spectators: state.spectators, hostMoves, hostAuto, followUserId, kingOwner, laggingIds, ratings: ranked, hostId,
    });

    setHidden(sideReady, ranked || state.hosting || state.watching);
    setHidden(panelReady, state.hosting || state.watching);
    if (sideReady) {
      sideReady.disabled = state.phase === 'starting' || inPlay;
      setText(sideReady, mySeat?.ready ? t('Unready') : t('Ready'));
    }
    if (panelReady) {
      panelReady.disabled = state.phase === 'starting' || inPlay;
      setText(panelReady, mySeat?.ready ? t('Unready') : t('Ready'));
    }

    setHidden(sideStart, ranked || !state.hosting || inPlay);
    setHidden(panelStart, !state.hosting || inPlay);
    if (sideStart) {
      sideStart.disabled = !canClickStart;
      setText(sideStart, startLabel);
    }
    if (panelStart) {
      panelStart.disabled = !canClickStart;
      setText(panelStart, startLabel);
    }
    if (sideLeave) setText(sideLeave, ranked && !state.watching ? t('Forfeit') : t('Leave lobby'));
    const canConcede = inPlay && !ranked && !state.watching && !matchLobby.hasForfeited?.();
    setHidden(sideConcede, !canConcede);
    setHidden(panelConcede, !canConcede);
    if (canConcede) {
      const label = state.mode === 'adventure' ? t('Surrender') : t('Forfeit');
      setText(sideConcede, label);
      setText(panelConcede, label);
    }

    const note = inPlay && stalled
      ? stallTitle
      : inPlay
      ? t('Match running.')
      : state.phase === 'countdown' || state.phase === 'starting'
        ? formatCountdown(quietMs)
        : matchOverOn
          ? (state.hosting ? t('Ready up to play again.') : t('Ready up for another round.'))
          : (state.hosting ? t('Ready up, then start.') : t('Waiting for host.'));
    setText(panelNote, ranked && matchOverOn ? '' : note);
    if (panelLeave) setText(panelLeave, ranked && matchOverOn ? t('Done') : t('Leave'));

    const hostControls = state.hosting && state.phase === 'waiting';
    if (mode?.hasChapter || mode?.customMap) pullWorkshopChapters();
    if (mode?.customMap) pullOfficialHouseMaps();
    fillSelect(fieldSelect, FIELD_SIZES, state.settings.fieldSize, (size) => t(size));
    adventureSources = mode?.hasChapter
      ? adventureLobbySources(workshopItems, localChapters, state.settings.chapter)
      : [];
    const sourceId = sourceForChapter(adventureSources, state.settings.chapter);
    const source = adventureSources.find((src) => src.id === sourceId);
    fillSelect(
      campaignSelect,
      adventureSources.map((src) => ({ id: src.id, name: src.name })),
      sourceId,
    );
    fillSelect(chapterSelect, source?.chapters || [], state.settings.chapter);
    const mapOptions = customMapSelectOptions(
      workshopItems,
      state.settings.chapter,
      localMaps,
      state.mode,
      officialHouseMaps[state.mode] || [],
      state.settings.mapName,
    );
    mapChoices = mapOptions;
    if (hostControls && mode?.customMap && state.settings.chapter && matchLobby.setMap) {
      const known = mapOptions.find((row) => row.id === state.settings.chapter && !row.placeholder);
      const name = cleanMapName(known?.name);
      if (name && name !== cleanMapName(state.settings.mapName)) {
        matchLobby.setMap(state.settings.chapter, name);
      }
    }
    fillSelect(
      mapSelect,
      [{ id: '', name: t('Auto') }, ...mapOptions],
      state.settings.chapter || '',
    );
    const chapterId = state.settings.chapter || '';
    const chosen = mapChoices.find((row) => row.id === chapterId);
    paintMapPreview(mode?.customMap
      ? lobbyMapPreviewUrl(chapterId, chosen?.preview || workshopPreviews[chapterId] || '')
      : '');
    if (seedInput && document.activeElement !== seedInput && String(seedInput.value) !== String(state.settings.seed)) {
      seedInput.value = String(state.settings.seed);
    }
    if (spectatorInput && document.activeElement !== spectatorInput) {
      spectatorInput.checked = state.settings.allowSpectators !== false;
    }
    if (fieldSelect) fieldSelect.disabled = !hostControls;
    if (seedInput) seedInput.disabled = !hostControls;
    if (chapterSelect) chapterSelect.disabled = !hostControls;
    if (campaignSelect) campaignSelect.disabled = !hostControls;
    if (mapSelect) mapSelect.disabled = !hostControls;
    if (spectatorInput) spectatorInput.disabled = !hostControls;
    for (const id of ['match-lobby-load-map', 'match-lobby-load-garden']) {
      const loadMap = document.getElementById(id);
      if (loadMap) loadMap.disabled = !hostControls;
    }
    const usingCustomMap = Boolean(mode?.customMap && state.settings.chapter);
    const showCampaign = Boolean(mode?.hasChapter) && adventureSources.length > 1;
    const showChapterPicker = Boolean(mode?.hasChapter) && (!showCampaign || (source?.chapters.length || 0) > 1);
    setHidden(fieldRow, Boolean(mode?.hasChapter) || usingCustomMap);
    setHidden(seedRow, Boolean(mode?.hasChapter) || usingCustomMap);
    setHidden(campaignRow, !showCampaign);
    setHidden(chapterRow, !mode?.hasChapter);
    setHidden(chapterLabel, !showChapterPicker);
    setHidden(chapterSelect, !showChapterPicker);
    setHidden(mapRow, !mode?.customMap);
    setHidden(document.getElementById('match-lobby-load-row'), !mode?.customMap);
    setHidden(spectatorRow, !mode?.spectators);
  }

  function revealFoundModes(busy) {
    if (busy) return;
    for (const [mode, ui] of drawers) {
      if (!ui.toggle) continue;
      const found = !busy && gameLobby.listLobbies(mode).length > 0;
      const open = ui.toggle.getAttribute('aria-expanded') === 'true';
      if (!found) {
        closedByUser.delete(mode);
        if (openedBySearch.has(mode)) {
          openedBySearch.delete(mode);
          ui.toggle.setAttribute('aria-expanded', 'false');
        }
        continue;
      }
      if (!open && !closedByUser.has(mode)) {
        ui.toggle.setAttribute('aria-expanded', 'true');
        openedBySearch.add(mode);
      }
    }
  }

  function setDrawerOpen(mode, open) {
    const ui = drawers.get(mode);
    if (!ui?.toggle) return;
    ui.toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) gameLobby.listen(mode);
    else gameLobby.unlisten(mode);
    refresh();
  }

  for (const [mode, ui] of drawers) {
    ui.toggle?.addEventListener('click', () => {
      const open = ui.toggle.getAttribute('aria-expanded') !== 'true';
      if (open) closedByUser.delete(mode);
      else {
        closedByUser.add(mode);
        openedBySearch.delete(mode);
      }
      setDrawerOpen(mode, open);
    });
    ui.create?.addEventListener('click', () => {
      if (kothLive() || matchLobby.isActive()) return;
      matchLobby.createRoom(mode);
      refresh();
    });
    ui.list?.addEventListener('click', (e) => {
      if (kothLive() || matchLobby.isActive()) return;
      const btn = e.target instanceof Element ? e.target.closest('[data-room-id]') : null;
      if (!btn?.dataset.roomId) return;
      matchLobby.joinRoom(mode, btn.dataset.roomId, btn.dataset.from);
      refresh();
    });
  }

  function toggleReady() {
    const state = matchLobby.getState();
    const localId = getUserId?.() ?? null;
    const mine = state.seats.find((s) => s.userId === localId);
    matchLobby.setReady(!mine?.ready);
    refresh();
  }

  function onReplayClick(e) {
    if (!(e.target instanceof Element) || e.target.closest('[data-dir]')) return;
    const row = e.target.closest('[data-replay-user]');
    const id = row?.dataset.replayUser;
    if (!id) return;
    onFollowReplay?.(id);
  }
  function onMoveClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-dir]') : null;
    if (!btn || btn.hidden) return;
    const dir = Number(btn.dataset.dir);
    if (btn.dataset.seat) matchLobby.moveSeat?.(Number(btn.dataset.seat), dir);
    else if (btn.dataset.userId) matchLobby.movePerson(btn.dataset.userId, dir);
    else return;
    refresh();
  }
  function onAutoClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-auto-seat]') : null;
    if (!btn) return;
    matchLobby.cycleAuto?.(Number(btn.dataset.autoSeat));
    refresh();
  }
  sideSeats?.addEventListener('click', onReplayClick);
  panelSeats?.addEventListener('click', onReplayClick);
  sideSeats?.addEventListener('click', onMoveClick);
  panelSeats?.addEventListener('click', onMoveClick);
  sideSeats?.addEventListener('click', onAutoClick);
  panelSeats?.addEventListener('click', onAutoClick);
  sideReady?.addEventListener('click', toggleReady);
  panelReady?.addEventListener('click', toggleReady);
  sideStart?.addEventListener('click', () => { matchLobby.requestStart(); refresh(); });
  panelStart?.addEventListener('click', () => { matchLobby.requestStart(); refresh(); });
  function leaveOrDismissSoloScore(e) {
    // Click focuses the button. Drop it before the menu can be marked aria-hidden.
    e?.currentTarget?.blur?.();
    const scoreOnly = Boolean(matchOverEl && !matchOverEl.hidden && !matchLobby.isActive());
    if (scoreOnly) {
      void Promise.resolve(onDismissSoloScore?.()).then(() => refresh());
      return;
    }
    matchLobby.leaveRoom();
    refresh();
  }
  sideLeave?.addEventListener('click', leaveOrDismissSoloScore);
  panelLeave?.addEventListener('click', leaveOrDismissSoloScore);
  function concedeMatch() {
    const state = matchLobby.getState?.();
    if (state?.mode === 'adventure') matchLobby.surrender?.();
    else matchLobby.concede?.();
    refresh();
  }
  sideConcede?.addEventListener('click', concedeMatch);
  panelConcede?.addEventListener('click', concedeMatch);
  overlayMin?.addEventListener('click', () => {
    overlayParked = !overlayParked;
    refresh();
  });

  fieldSelect?.addEventListener('change', () => matchLobby.setSetting('fieldSize', fieldSelect.value));
  chapterSelect?.addEventListener('change', () => matchLobby.setSetting('chapter', chapterSelect.value));
  campaignSelect?.addEventListener('change', () => {
    const src = adventureSources.find((row) => row.id === campaignSelect.value);
    const first = src?.chapters[0];
    if (first) matchLobby.setSetting('chapter', first.id);
  });
  mapSelect?.addEventListener('change', () => {
    const chapter = mapSelect.value;
    const known = mapChoices.find((row) => row.id === chapter && !row.placeholder);
    matchLobby.setMap(chapter, known?.name || '');
  });
  spectatorInput?.addEventListener('change', () => {
    matchLobby.setSetting('allowSpectators', spectatorInput.checked);
  });
  const openMapFile = () => document.getElementById('match-lobby-map-file')?.click();
  document.getElementById('match-lobby-load-map')?.addEventListener('click', openMapFile);
  document.getElementById('match-lobby-load-garden')?.addEventListener('click', openMapFile);
  document.getElementById('match-lobby-map-file')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const state = matchLobby.getState();
    if (!state?.hosting) return;
    const mode = getMode(state.mode);
    file.text().then(async (text) => {
      const data = JSON.parse(text);
      const rowsFromCampaign = () => {
        const campaign = data.name || 'Campaign';
        return flattenCampaignChapters(data).map((ch) => {
          const garden = data.gardens?.[ch.file];
          return {
            id: formatPackRef(ch.file),
            name: ch.name || ch.file,
            group: ch.episode || '',
            campaign,
            spawns: Array.isArray(garden?.g) ? garden.g.length : 0,
            preview: gardenPreviewDataUrl(garden?.pv),
          };
        });
      };
      if (isCampaignBundle(data)) {
        await writeCampaignPack(text);
        const rows = rowsFromCampaign();
        if (mode?.customMap) {
          localMaps = rows;
          if (rows[0]) matchLobby.setMap(rows[0].id, rows[0].name);
        } else {
          localChapters = rows;
          if (rows[0]) matchLobby.setSetting('chapter', rows[0].id);
        }
      } else if (data && typeof data === 'object' && (data.v | 0) >= 3 && (data.w | 0) > 0) {
        await stashSessionGarden(text);
        const name = String(data.n || data.name || file.name || 'Custom map');
        const row = {
          id: 'session',
          name,
          campaign: name,
          spawns: Array.isArray(data.g) ? data.g.length : 0,
          preview: gardenPreviewDataUrl(data.pv),
        };
        if (mode?.customMap) {
          localMaps = [row];
          matchLobby.setMap('session', name);
        } else {
          localChapters = [row];
          matchLobby.setSetting('chapter', 'session');
        }
      } else {
        throw new Error('unrecognized map');
      }
      lastSig = '';
      refresh();
    }).catch((err) => {
      console.error(err);
    });
  });
  seedInput?.addEventListener('change', () => matchLobby.setSetting('seed', seedInput.value));

  for (const el of drawersRoot.querySelectorAll('button, input, select')) {
    el.addEventListener('keydown', (e) => e.stopPropagation());
  }
  overlay?.addEventListener('keydown', (e) => {
    const tag = e.target instanceof Element ? e.target.tagName : '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      || (e.target instanceof HTMLElement && e.target.isContentEditable);
    // Number keys follow the spectator sheet. A focused lobby button
    // (Watch, after a click) must not eat the first one.
    if (!typing && observerSheetIndexFromCode(e.code) != null) return;
    e.stopPropagation();
  });

  setDrawerOpen('adventure', true);
  const unsubLocale = onLocaleChange(() => {
    if (!drawersRoot.isConnected) return;
    lastSig = '';
    refresh();
  });
  refresh();
  return {
    refresh,
    setOverlayParked(on) {
      overlayParked = Boolean(on);
      refresh();
    },
    dispose() { unsubLocale(); },
  };
}
