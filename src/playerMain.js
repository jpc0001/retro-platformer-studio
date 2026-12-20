import { TILE_SIZE, TILES, TILE_BY_ID } from './constants.js';
import { SpriteRenderer } from './defaultSprites.js';
import { RetroAudio } from './audio.js';
import { createNewProject } from './project.js';
import { PlatformerEngine } from './engine.js';
import { TouchGamepad, triggerHaptic, installNoSelectGuard } from './touchControls.js';
installNoSelectGuard();
import { decodeSharedHash } from './shareCodec.js';
import { applyLevelKvOverrides, normalizeLevelCode } from './levelKv.js';
import { formatClearTime, recordVerifiedClear } from './clearCheck.js';
import { filterPlayableLevels, pickRandomLevel } from './playerCatalog.js';
import {
  fetchPlayableCloudLevel,
  listLevelKvPairs,
  listPublicLevels,
} from './cloudLevels.js';
import { createFullscreenController } from './fullscreen.js';

const OFFLINE_CACHE_KEY = 'retro_arcade_player_cache_v1';
const BUILTIN_TEMPLATES = [
  { id: 'marathon', label: 'Mario Marathon (SNES Cape)' },
  { id: 'crateria', label: 'Crateria Kingdom (2 Rooms)' },
  { id: 'brinstar', label: 'Brinstar Tower (Tall Shaft)' },
  { id: 'fortress', label: 'Volcano Fortress (Boss Keep)' },
  { id: 'skyrun', label: 'Sky Castle Run (SNES Cape)' },
  { id: 'cavern', label: 'Metroid Cavern (Blaster)' },
  { id: 'frostpeak', label: 'Frostbite Peak (Ice Ridge)' },
  { id: 'starfleet', label: 'Starfleet Hangar (Blaster Boss)' },
  { id: 'cloudvault', label: 'Cape Cloud Vault (SNES Cape)' },
  { id: 'clockwork', label: 'Clockwork Citadel (Contraptions)' },
];

function isAndroidApk() {
  return Boolean(window.AndroidBridge && typeof window.AndroidBridge.getPlatform === 'function');
}

function isMobileViewport() {
  if (isAndroidApk()) return true;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const portraitPhone = window.innerWidth <= 768;
  const landscapePhone = window.innerHeight <= 540 && window.innerWidth <= 960;
  return coarse || portraitPhone || landscapePhone || ('ontouchstart' in window && navigator.maxTouchPoints > 0);
}

const audio = new RetroAudio();
let isMuted = false;
let touchPadEnabled = isMobileViewport();
let activeLobbyTab = 'all';
let activeThemeFilter = 'all';
let activeSearchQuery = '';
let isPlaying = false;
let userExitedFullscreen = false;
let activePlayMeta = null;
let activeSpriteRenderer = new SpriteRenderer(createNewProject('marathon').sprites);
let toastTimer = null;
let pickupTimer = null;

// Unified level catalog state
let cloudCatalog = [];
let cloudFetchError = false;
let catalogLoaded = false;

const playerAppEl = document.getElementById('player-app');
const lobbyView = document.getElementById('lobby-view');
const playView = document.getElementById('play-view');
const lobbyGrid = document.getElementById('lobby-grid');
const lobbyStatus = document.getElementById('lobby-status');
const selectorDropdown = document.getElementById('level-selector-dropdown');
const hudLevelSelect = document.getElementById('hud-level-select');
const stageEl = document.getElementById('player-stage');
const canvas = document.getElementById('player-canvas');
const ctx = canvas.getContext('2d');
const pickupToast = document.getElementById('player-pickup-toast');
const winOverlay = document.getElementById('player-win-overlay');
const touchControlsEl = document.getElementById('player-touch-controls');

function syncFullscreenUI(active) {
  const buttons = [
    {
      btn: document.getElementById('btn-lobby-fullscreen'),
      icon: document.getElementById('btn-lobby-fullscreen-icon'),
      text: document.getElementById('btn-lobby-fullscreen-text'),
    },
    {
      btn: document.getElementById('btn-player-fullscreen'),
      icon: document.getElementById('btn-player-fullscreen-icon'),
      text: document.getElementById('btn-player-fullscreen-text'),
    },
  ];
  for (const item of buttons) {
    if (!item.btn) continue;
    item.btn.classList.toggle('active', active);
    item.btn.setAttribute('aria-pressed', String(active));
    item.btn.title = active ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)';
    if (item.icon) item.icon.textContent = active ? '✕' : '⛶';
    if (item.text) item.text.textContent = active ? 'Exit Full' : 'Full';
  }
  requestAnimationFrame(resizeCanvas);
}

const fullscreen = createFullscreenController(playerAppEl, {
  onChange: syncFullscreenUI,
});

function requestAutoFullscreen() {
  if (isAndroidApk() || userExitedFullscreen || fullscreen.isActive()) return;
  fullscreen.enter();
}

// Keep standalone Android APK focused strictly on playback (hide web studio & browser fullscreen toggles inside APK)
if (isAndroidApk()) {
  for (const id of ['link-open-studio', 'btn-lobby-fullscreen', 'btn-player-fullscreen']) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  }
}

function nativeHaptic(pattern) {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.vibrate === 'function') {
      const ms = Array.isArray(pattern) ? Number(pattern[0]) || 12 : Number(pattern) || 12;
      window.AndroidBridge.vibrate(Math.max(5, Math.min(80, ms)));
      return;
    }
  } catch {
    // Fallback to web vibrate
  }
  triggerHaptic(pattern);
}

function showToast(msg) {
  const el = document.getElementById('player-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function showPickup(title, desc) {
  document.getElementById('player-pickup-title').textContent = title;
  document.getElementById('player-pickup-desc').textContent = desc;
  pickupToast.classList.remove('hidden');
  clearTimeout(pickupTimer);
  pickupTimer = setTimeout(() => pickupToast.classList.add('hidden'), 3000);
}

function syncTouchControlsVisibility() {
  const show = touchPadEnabled || isMobileViewport();
  touchControlsEl.classList.toggle('hidden', !show);
  const btn = document.getElementById('btn-player-touch');
  if (btn) {
    btn.classList.toggle('active', touchPadEnabled);
    btn.setAttribute('aria-pressed', String(touchPadEnabled));
  }
}

// Offline Cache helpers
function readOfflineCache() {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveToOfflineCache(entry) {
  try {
    const list = readOfflineCache().filter((item) => item.code !== entry.code);
    list.unshift({
      code: entry.code,
      title: entry.title,
      theme: entry.theme,
      roomCount: entry.roomCount,
      ownerName: entry.ownerName,
      payload: entry.payload,
      clearTimeMs: Number(entry.clearTimeMs) || 0,
      kvEntries: (entry.kvEntries || []).slice(0, 16),
      savedAt: Date.now(),
    });
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}

function buildBuiltinCatalog() {
  return BUILTIN_TEMPLATES.map((tpl) => {
    const proj = createNewProject(tpl.id);
    return {
      key: `builtin:${tpl.id}`,
      source: 'builtin',
      templateId: tpl.id,
      code: 'BUILT-IN',
      title: proj.title,
      ownerName: 'Retro Studio',
      theme: proj.theme,
      roomCount: proj.rooms.length,
      clearTimeMs: 0,
      project: proj,
      kvSummary: [],
    };
  });
}

function buildSavedCatalog() {
  return readOfflineCache().map((item) => ({
    key: `saved:${item.code}`,
    source: 'saved',
    code: item.code,
    title: item.title,
    ownerName: item.ownerName || 'Creator',
    theme: item.theme || 'overworld',
    roomCount: Number(item.roomCount) || 1,
    clearTimeMs: Number(item.clearTimeMs) || 0,
    payload: item.payload,
    kvEntries: item.kvEntries || [],
    kvSummary: (item.kvEntries || []).map((p) => `${p.key}: ${p.value}`),
  }));
}

function getAllCatalogItems() {
  const builtins = buildBuiltinCatalog();
  const saved = buildSavedCatalog();
  const cloudCodes = new Set(cloudCatalog.map((c) => c.code));
  const uniqueSaved = saved.filter((s) => !cloudCodes.has(s.code));
  return [...cloudCatalog, ...builtins, ...uniqueSaved];
}

function getFilteredCatalogItems() {
  if (activeLobbyTab === 'saved') {
    return filterPlayableLevels(buildSavedCatalog(), {
      tab: 'saved',
      theme: activeThemeFilter,
      query: activeSearchQuery,
    });
  }
  return filterPlayableLevels(getAllCatalogItems(), {
    tab: activeLobbyTab,
    theme: activeThemeFilter,
    query: activeSearchQuery,
  });
}

function renderThumbnail(thumbCanvas, project) {
  const w = 224;
  const h = 96;
  thumbCanvas.width = w;
  thumbCanvas.height = h;
  const tctx = thumbCanvas.getContext('2d');
  tctx.imageSmoothingEnabled = false;

  const skyMap = {
    overworld: '#4b9ae6',
    crateria: '#1c3b52',
    cavern: '#221d30',
    castle: '#4b1a19',
  };
  tctx.fillStyle = skyMap[project.theme] || '#1c2436';
  tctx.fillRect(0, 0, w, h);

  const renderer = new SpriteRenderer(project.sprites);
  const scale = 0.5;
  const tilePx = TILE_SIZE * scale;
  const visCols = Math.ceil(w / tilePx);
  const visRows = Math.ceil(h / tilePx);

  let spawnC = 2;
  let spawnR = Math.max(0, project.rows - 4);
  for (let r = 0; r < project.rows; r++) {
    for (let c = 0; c < project.cols; c++) {
      if (project.grid[r][c] === TILES.SPAWN) {
        spawnC = c;
        spawnR = r;
        break;
      }
    }
  }

  const startC = Math.max(0, Math.min(Math.max(0, project.cols - visCols), spawnC - 4));
  const startR = Math.max(0, Math.min(Math.max(0, project.rows - visRows), spawnR - Math.floor(visRows * 0.65)));

  for (let r = startR; r < Math.min(project.rows, startR + visRows); r++) {
    for (let c = startC; c < Math.min(project.cols, startC + visCols); c++) {
      const t = project.grid[r][c];
      if (t === TILES.EMPTY) continue;
      const x = (c - startC) * tilePx;
      const y = (r - startR) * tilePx;
      if (t === TILES.SPAWN) {
        const heroSpr = renderer.getCanvas('hero_idle');
        if (heroSpr) tctx.drawImage(heroSpr, x, y, tilePx, tilePx);
        continue;
      }
      const info = TILE_BY_ID[t];
      const spr = info && renderer.getCanvas(info.sprite);
      if (spr) tctx.drawImage(spr, x, y, tilePx, tilePx);
    }
  }
}

// Engine + Touch Gamepad
const engine = new PlatformerEngine({
  spriteRenderer: activeSpriteRenderer,
  audio,
  onWin({ coins, totalCoins, time }) {
    document.getElementById('player-win-title').textContent = (activePlayMeta?.title || 'VICTORY').toUpperCase();
    document.getElementById('player-win-stats').textContent = `Coins: ${coins}/${totalCoins}  ·  Time: ${time.toFixed(1)}s`;
    if (activePlayMeta?.project) {
      recordVerifiedClear(activePlayMeta.project, {
        timeSec: time,
        coins,
        totalCoins,
        source: 'player',
      }).catch(() => {});
    }
    winOverlay.classList.remove('hidden');
    nativeHaptic([20, 40, 28]);
  },
  onPickup(title, desc) {
    showPickup(title, desc);
  },
  onAbilityChange(abilities, pulseNew) {
    touchGamepad.syncAbilities(abilities, { pulseNew });
  },
  onHaptic(pattern) {
    nativeHaptic(pattern);
  },
});

const touchGamepad = new TouchGamepad({
  rootEl: touchControlsEl,
  onAction(action, isDown) {
    engine.setKey(action, isDown);
  },
  onFirstTouch() {
    audio.ensureContext();
  },
});

function resizeCanvas() {
  const rect = stageEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.max(320, Math.round(rect.width * dpr));
  const targetH = Math.max(200, Math.round(rect.height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(targetW / rect.width, 0, 0, targetH / rect.height, 0, 0);
}

if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => resizeCanvas());
  ro.observe(stageEl);
}
window.addEventListener('resize', () => {
  resizeCanvas();
  if (isPlaying) syncTouchControlsVisibility();
});
window.addEventListener('orientationchange', () => {
  setTimeout(() => {
    resizeCanvas();
    if (isPlaying) syncTouchControlsVisibility();
  }, 120);
});

function launchProject(project, { key = '', code = '', appliedOverrides = [] } = {}) {
  audio.ensureContext();
  activePlayMeta = { project, key, code, appliedOverrides, title: project.title };
  activeSpriteRenderer = new SpriteRenderer(project.sprites);
  engine.spriteRenderer = activeSpriteRenderer;

  document.getElementById('playing-level-title').textContent = project.title;
  const codePill = document.getElementById('playing-level-code');
  codePill.textContent = code;
  codePill.classList.toggle('hidden', !code);

  const kvPill = document.getElementById('playing-kv-badge');
  kvPill.textContent = appliedOverrides.length ? `KV: ${appliedOverrides.join(' · ')}` : '';
  kvPill.classList.toggle('hidden', appliedOverrides.length === 0);

  if (hudLevelSelect && key) {
    hudLevelSelect.value = key;
  }

  winOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  lobbyView.classList.add('hidden');
  playView.classList.remove('hidden');

  syncTouchControlsVisibility();
  isPlaying = true;
  touchGamepad.releaseAll();
  engine.clearInputs();
  engine.start(project, 0);
  requestAnimationFrame(resizeCanvas);
}

function returnToLobby() {
  if (!isPlaying) return;
  isPlaying = false;
  userExitedFullscreen = false;
  engine.stop();
  engine.clearInputs();
  touchGamepad.releaseAll();
  winOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  playView.classList.add('hidden');
  lobbyView.classList.remove('hidden');
}

// Native Android hardware Back button hook called by MainActivity.kt
window.handleAndroidBackPress = () => {
  if (isPlaying) {
    returnToLobby();
    return true;
  }
  return false;
};

async function playCatalogItem(item, { autoFullscreen = false } = {}) {
  if (!item) return;
  if (autoFullscreen) requestAutoFullscreen();
  if (item.source === 'builtin') {
    const fresh = createNewProject(item.templateId);
    launchProject(fresh, { key: item.key, code: 'BUILT-IN' });
    return;
  }
  if (item.source === 'cloud') {
    await playCloudCode(item.code, item.key, { autoFullscreen });
    return;
  }
  if (item.source === 'saved') {
    try {
      const { project: decodedProject } = await decodeSharedHash(item.payload);
      const patched = applyLevelKvOverrides(decodedProject, item.kvEntries || []);
      launchProject(patched.project, {
        key: item.key,
        code: item.code,
        appliedOverrides: patched.appliedOverrides,
      });
    } catch (err) {
      showToast(err?.message || `Could not open cached level ${item.code}`);
    }
  }
}

async function playRandomFromCatalog({ autoFullscreen = false } = {}) {
  const filtered = getFilteredCatalogItems();
  const pool = filtered.length > 0 ? filtered : getAllCatalogItems();
  const picked = pickRandomLevel(pool, { excludeKey: activePlayMeta?.key || null });
  if (!picked) {
    showToast('No playable levels available yet.');
    return;
  }
  if (autoFullscreen) requestAutoFullscreen();
  showToast(`🎲 Random Level: "${picked.title}" (${picked.code})`);
  await playCatalogItem(picked, { autoFullscreen: false });
}

async function playCloudCode(rawCode, knownKey = '', { autoFullscreen = false } = {}) {
  const code = normalizeLevelCode(rawCode);
  if (!code) {
    showToast('Enter a valid level code (e.g. MARIO-7K3P)');
    return;
  }
  if (autoFullscreen) requestAutoFullscreen();
  showToast(`Loading ${code}...`);
  try {
    const loaded = await fetchPlayableCloudLevel(code);
    saveToOfflineCache({
      code: loaded.record.code,
      title: loaded.record.title,
      theme: loaded.record.theme,
      roomCount: loaded.record.roomCount,
      ownerName: loaded.record.ownerName,
      payload: loaded.record.payload,
      clearTimeMs: loaded.record.clearTimeMs,
      kvEntries: loaded.kvEntries,
    });
    launchProject(loaded.project, {
      key: knownKey || `cloud:${loaded.record.code}`,
      code: loaded.record.code,
      appliedOverrides: loaded.appliedOverrides,
    });
  } catch (err) {
    const cached = readOfflineCache().find((c) => c.code === code);
    if (cached) {
      const { project: decodedProject } = await decodeSharedHash(cached.payload);
      const patched = applyLevelKvOverrides(decodedProject, cached.kvEntries || []);
      showToast(`Offline mode: loaded cached ${code}`);
      launchProject(patched.project, {
        key: `saved:${cached.code}`,
        code: cached.code,
        appliedOverrides: patched.appliedOverrides,
      });
      return;
    }
    showToast(err?.message || `Could not load ${code}`);
  }
}

function populateLevelSelectors(filteredItems) {
  const allItems = getAllCatalogItems();

  // Lobby quick-jump selector reflects current filtered view (falls back to all if filter empty)
  const lobbyList = filteredItems.length > 0 ? filteredItems : allItems;
  selectorDropdown.textContent = '';
  if (lobbyList.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No levels available';
    selectorDropdown.appendChild(opt);
  } else {
    for (const item of lobbyList) {
      const opt = document.createElement('option');
      opt.value = item.key;
      opt.textContent = `[${item.code}] ${item.title}`;
      selectorDropdown.appendChild(opt);
    }
  }

  // In-game HUD switcher always offers every playable level
  hudLevelSelect.textContent = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Switch Level...';
  hudLevelSelect.appendChild(placeholder);
  for (const item of allItems) {
    const opt = document.createElement('option');
    opt.value = item.key;
    opt.textContent = `[${item.code}] ${item.title}`;
    if (activePlayMeta?.key === item.key) opt.selected = true;
    hudLevelSelect.appendChild(opt);
  }
}

function buildLobbyCard(item) {
  const card = document.createElement('article');
  card.className = 'game-card arcade-card';
  card.dataset.levelKey = item.key;

  const onPlay = () => playCatalogItem(item, { autoFullscreen: true });

  const thumbWrap = document.createElement('div');
  thumbWrap.className = 'game-card-thumb-wrap';
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.className = 'game-card-thumb';
  thumbWrap.appendChild(thumbCanvas);

  const badge = document.createElement('span');
  badge.className = 'game-card-badge arcade-code-badge';
  badge.textContent = item.code;
  thumbWrap.appendChild(badge);
  thumbWrap.addEventListener('click', onPlay);
  card.appendChild(thumbWrap);

  if (item.project) {
    renderThumbnail(thumbCanvas, item.project);
  } else if (item.payload) {
    decodeSharedHash(item.payload)
      .then((res) => renderThumbnail(thumbCanvas, res.project))
      .catch(() => {});
  }

  const body = document.createElement('div');
  body.className = 'game-card-body';

  const h3 = document.createElement('h3');
  h3.className = 'game-card-title';
  h3.textContent = item.title;
  body.appendChild(h3);

  const clearLabel = item.clearTimeMs ? ` · ✓ ${formatClearTime(item.clearTimeMs)}` : '';
  const sourceLabel = item.source === 'saved' ? 'Saved offline · ' : '';
  const meta = document.createElement('div');
  meta.className = 'game-card-meta';
  meta.textContent = `${sourceLabel}By ${item.ownerName} · ${item.roomCount} room${item.roomCount === 1 ? '' : 's'} · ${item.theme}${clearLabel}`;
  body.appendChild(meta);

  const kvBar = document.createElement('div');
  kvBar.className = 'arcade-kv-tags';
  body.appendChild(kvBar);

  if (item.source === 'cloud') {
    listLevelKvPairs(item.code, { ownerOnly: false })
      .then((pairs) => {
        item.kvSummary = pairs.map((p) => `${p.key}: ${p.value}`);
        for (const p of pairs.slice(0, 4)) {
          const tag = document.createElement('span');
          tag.className = 'arcade-kv-tag';
          tag.textContent = `${p.key}: ${p.value}`;
          kvBar.appendChild(tag);
        }
      })
      .catch(() => {});
  } else if (Array.isArray(item.kvEntries)) {
    for (const p of item.kvEntries.slice(0, 4)) {
      const tag = document.createElement('span');
      tag.className = 'arcade-kv-tag';
      tag.textContent = `${p.key}: ${p.value}`;
      kvBar.appendChild(tag);
    }
  }

  const actions = document.createElement('div');
  actions.className = 'game-card-actions';
  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'card-btn primary-play';
  playBtn.textContent = '▶ Play';
  playBtn.addEventListener('click', onPlay);
  actions.appendChild(playBtn);
  body.appendChild(actions);

  card.appendChild(body);
  return card;
}

function renderCatalogView() {
  const filtered = getFilteredCatalogItems();
  populateLevelSelectors(filtered);
  lobbyGrid.textContent = '';

  if (filtered.length === 0) {
    if (activeLobbyTab === 'cloud' && !cloudFetchError && cloudCatalog.length === 0) {
      lobbyStatus.textContent = 'No Cloud Arcade levels published yet — publish one from the Level Studio, or switch to All Levels / Built-in Worlds!';
    } else if (activeLobbyTab === 'saved') {
      lobbyStatus.textContent = 'Play any Cloud Arcade level once and it will be cached here for offline play!';
    } else {
      lobbyStatus.textContent = 'No levels match your search or theme filter.';
    }
    return;
  }

  const cloudNote = cloudFetchError ? ' (offline — showing built-in & cached levels)' : '';
  lobbyStatus.textContent = `${filtered.length} playable level${filtered.length === 1 ? '' : 's'} ready${cloudNote}`;
  for (const item of filtered) {
    lobbyGrid.appendChild(buildLobbyCard(item));
  }
}

async function refreshCloudCatalog() {
  lobbyStatus.textContent = 'Loading Cloud Arcade & Built-in Worlds...';
  cloudFetchError = false;
  try {
    const levels = await listPublicLevels(40);
    cloudCatalog = levels.map((lvl) => ({
      key: `cloud:${lvl.code}`,
      source: 'cloud',
      code: lvl.code,
      title: lvl.title,
      ownerName: lvl.ownerName,
      theme: lvl.theme,
      roomCount: lvl.roomCount,
      clearTimeMs: lvl.clearTimeMs,
      payload: lvl.payload,
      kvSummary: [],
    }));
  } catch {
    cloudFetchError = true;
    cloudCatalog = [];
  } finally {
    catalogLoaded = true;
    renderCatalogView();
  }
}

// Keyboard + Hardware Bluetooth/USB Gamepad polling
const heldKeys = { left: new Set(), right: new Set(), up: new Set(), down: new Set(), jump: new Set(), shoot: new Set(), dash: new Set(), spin: new Set() };
const prevPadState = { left: false, right: false, up: false, down: false, jump: false, shoot: false, dash: false, spin: false };

function pollHardwareGamepad() {
  if (!isPlaying || typeof navigator.getGamepads !== 'function') return;
  const pads = navigator.getGamepads();
  const pad = pads && Array.from(pads).find((p) => p && p.connected);
  if (!pad) return;

  const axX = pad.axes[0] || 0;
  const axY = pad.axes[1] || 0;
  const b = (i) => Boolean(pad.buttons[i] && pad.buttons[i].pressed);
  const next = {
    left: axX < -0.35 || b(14),
    right: axX > 0.35 || b(15),
    up: axY < -0.45 || b(12),
    down: axY > 0.45 || b(13),
    jump: b(0) || b(1),
    shoot: b(2),
    dash: b(5) || b(7),
    spin: b(3) || b(4),
  };

  for (const k of Object.keys(next)) {
    if (next[k] !== prevPadState[k]) {
      prevPadState[k] = next[k];
      engine.setKey(k, next[k]);
    }
  }
}

function mapKey(code) {
  switch (code) {
    case 'ArrowLeft': case 'KeyA': return 'left';
    case 'ArrowRight': case 'KeyD': return 'right';
    case 'ArrowUp': case 'KeyW': return 'up';
    case 'ArrowDown': case 'KeyS': return 'down';
    case 'Space': case 'KeyZ': return 'jump';
    case 'KeyX': case 'KeyJ': return 'shoot';
    case 'ShiftLeft': case 'ShiftRight': case 'KeyK': return 'dash';
    case 'KeyC': return 'spin';
    default: return null;
  }
}

function isInputFocused() {
  const el = document.activeElement;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA';
}

window.addEventListener('keydown', (e) => {
  if (isInputFocused()) return;
  if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey && !isAndroidApk()) {
    if (e.repeat) return;
    e.preventDefault();
    const entered = fullscreen.toggle();
    userExitedFullscreen = !entered;
    return;
  }
  if (!isPlaying) return;
  if (e.code === 'Escape') {
    returnToLobby();
    return;
  }
  if (e.code === 'KeyR' && activePlayMeta) {
    launchProject(activePlayMeta.project, activePlayMeta);
    return;
  }
  const act = mapKey(e.code);
  if (act) {
    e.preventDefault();
    heldKeys[act].add(e.code);
    engine.setKey(act, true);
  }
});

window.addEventListener('keyup', (e) => {
  const act = mapKey(e.code);
  if (act && heldKeys[act].has(e.code)) {
    heldKeys[act].delete(e.code);
    if (heldKeys[act].size === 0) engine.setKey(act, false);
  }
});

window.addEventListener('blur', () => {
  for (const s of Object.values(heldKeys)) s.clear();
  engine.clearInputs();
  touchGamepad.releaseAll();
});

// UI Wiring
document.querySelectorAll('.lobby-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    activeLobbyTab = btn.dataset.lobbyTab;
    document.querySelectorAll('.lobby-tab-btn').forEach((b) => {
      const act = b.dataset.lobbyTab === activeLobbyTab;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', String(act));
    });
    renderCatalogView();
  });
});

document.getElementById('level-search-input').addEventListener('input', (e) => {
  activeSearchQuery = e.target.value;
  renderCatalogView();
});

document.getElementById('theme-filter-select').addEventListener('change', (e) => {
  activeThemeFilter = e.target.value;
  renderCatalogView();
});

document.getElementById('btn-play-selected').addEventListener('click', () => {
  const selectedKey = selectorDropdown.value;
  const item = getAllCatalogItems().find((i) => i.key === selectedKey);
  if (item) {
    playCatalogItem(item, { autoFullscreen: true });
  } else {
    showToast('Select a level first!');
  }
});

hudLevelSelect.addEventListener('change', (e) => {
  const key = e.target.value;
  e.target.blur();
  if (!key) return;
  const item = getAllCatalogItems().find((i) => i.key === key);
  if (item) playCatalogItem(item, { autoFullscreen: false });
});

document.getElementById('btn-random-level').addEventListener('click', () => playRandomFromCatalog({ autoFullscreen: true }));
document.getElementById('btn-hud-random').addEventListener('click', () => playRandomFromCatalog({ autoFullscreen: false }));
document.getElementById('btn-win-random').addEventListener('click', () => playRandomFromCatalog({ autoFullscreen: false }));

const handleFullscreenButton = () => {
  const entered = fullscreen.toggle();
  userExitedFullscreen = !entered;
};
document.getElementById('btn-lobby-fullscreen')?.addEventListener('click', handleFullscreenButton);
document.getElementById('btn-player-fullscreen')?.addEventListener('click', handleFullscreenButton);

document.getElementById('btn-lobby-refresh').addEventListener('click', () => refreshCloudCatalog());

const codeInput = document.getElementById('player-code-input');
document.getElementById('btn-player-load-code').addEventListener('click', () => playCloudCode(codeInput.value, '', { autoFullscreen: true }));
codeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') playCloudCode(codeInput.value, '', { autoFullscreen: true });
});

document.getElementById('btn-player-restart').addEventListener('click', () => {
  if (activePlayMeta) launchProject(activePlayMeta.project, activePlayMeta);
});
document.getElementById('btn-player-touch').addEventListener('click', () => {
  touchPadEnabled = !touchPadEnabled;
  syncTouchControlsVisibility();
});
document.getElementById('btn-player-back').addEventListener('click', returnToLobby);
document.getElementById('btn-win-replay').addEventListener('click', () => {
  if (activePlayMeta) launchProject(activePlayMeta.project, activePlayMeta);
});
document.getElementById('btn-win-lobby').addEventListener('click', returnToLobby);

document.getElementById('btn-player-mute').addEventListener('click', () => {
  isMuted = !isMuted;
  audio.setVolume(isMuted ? 0 : 0.65);
  const iconEl = document.getElementById('btn-player-mute-icon');
  const textEl = document.getElementById('btn-player-mute-text');
  if (iconEl) iconEl.textContent = isMuted ? '🔇' : '♪';
  if (textEl) textEl.textContent = isMuted ? 'Muted' : 'Sound';
});

// Main 60 FPS Loop
let lastTime = performance.now();
let acc = 0;
const FIXED_DT = 1 / 60;

function tick(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (isPlaying) {
    pollHardwareGamepad();
    acc += dt;
    while (acc >= FIXED_DT) {
      engine.update(FIXED_DT);
      acc -= FIXED_DT;
    }
    const w = stageEl.clientWidth || 800;
    const h = stageEl.clientHeight || 450;
    engine.render(ctx, w, h, dt);
  }
  requestAnimationFrame(tick);
}

// Startup: paint instant built-in catalog, fetch cloud catalog, and honor ?code= / ?random=1 / #play=
async function boot() {
  syncTouchControlsVisibility();
  renderCatalogView();
  await refreshCloudCatalog();

  const hash = window.location.hash || '';
  if (hash.startsWith('#play=')) {
    try {
      const { project } = await decodeSharedHash(hash);
      launchProject(project, { key: 'shared', code: 'SHARED' });
      return;
    } catch (err) {
      showToast(err?.message || 'That shared game link was invalid.');
    }
  }

  const params = new URLSearchParams(window.location.search);
  const urlCode = normalizeLevelCode(params.get('code') || '');
  if (urlCode) {
    await playCloudCode(urlCode);
    return;
  }
  if (params.get('random') === '1' && catalogLoaded) {
    await playRandomFromCatalog();
  }
}

boot();
requestAnimationFrame(tick);
