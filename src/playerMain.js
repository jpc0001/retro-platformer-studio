import { TILE_SIZE, TILES, TILE_BY_ID } from './constants.js';
import { SpriteRenderer } from './defaultSprites.js';
import { RetroAudio } from './audio.js';
import { createNewProject } from './project.js';
import { PlatformerEngine } from './engine.js';
import { TouchGamepad, triggerHaptic } from './touchControls.js';
import { decodeSharedHash } from './shareCodec.js';
import { applyLevelKvOverrides, normalizeLevelCode } from './levelKv.js';
import { formatClearTime, recordVerifiedClear } from './clearCheck.js';
import {
  fetchPlayableCloudLevel,
  listLevelKvPairs,
  listPublicLevels,
} from './cloudLevels.js';

const OFFLINE_CACHE_KEY = 'retro_arcade_player_cache_v1';
const BUILTIN_TEMPLATES = [
  { id: 'marathon', label: 'Mario Marathon (SNES Cape)' },
  { id: 'crateria', label: 'Crateria Kingdom (2 Rooms)' },
  { id: 'brinstar', label: 'Brinstar Tower (Tall Shaft)' },
  { id: 'fortress', label: 'Volcano Fortress (Boss Keep)' },
  { id: 'skyrun', label: 'Sky Castle Run (SNES Cape)' },
  { id: 'cavern', label: 'Metroid Cavern (Blaster)' },
];

const audio = new RetroAudio();
let isMuted = false;
let activeLobbyTab = 'cloud';
let isPlaying = false;
let activePlayMeta = null;
let activeSpriteRenderer = new SpriteRenderer(createNewProject('marathon').sprites);
let toastTimer = null;
let pickupTimer = null;

const lobbyView = document.getElementById('lobby-view');
const playView = document.getElementById('play-view');
const lobbyGrid = document.getElementById('lobby-grid');
const lobbyStatus = document.getElementById('lobby-status');
const stageEl = document.getElementById('player-stage');
const canvas = document.getElementById('player-canvas');
const ctx = canvas.getContext('2d');
const pickupToast = document.getElementById('player-pickup-toast');
const winOverlay = document.getElementById('player-win-overlay');
const touchControlsEl = document.getElementById('player-touch-controls');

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
      kvEntries: (entry.kvEntries || []).slice(0, 16),
      savedAt: Date.now(),
    });
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}

function renderThumbnail(thumbCanvas, project) {
  const w = 224;
  const h = 96;
  thumbCanvas.width = w;
  thumbCanvas.height = h;
  const tctx = thumbCanvas.getContext('2d');
  tctx.imageSmoothingEnabled = false;

  // Sky tint based on theme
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
window.addEventListener('resize', resizeCanvas);

function launchProject(project, { code = '', appliedOverrides = [] } = {}) {
  audio.ensureContext();
  activePlayMeta = { project, code, appliedOverrides, title: project.title };
  activeSpriteRenderer = new SpriteRenderer(project.sprites);
  engine.spriteRenderer = activeSpriteRenderer;

  document.getElementById('playing-level-title').textContent = project.title;
  const codePill = document.getElementById('playing-level-code');
  codePill.textContent = code;
  codePill.classList.toggle('hidden', !code);

  const kvPill = document.getElementById('playing-kv-badge');
  kvPill.textContent = appliedOverrides.length ? `KV: ${appliedOverrides.join(' · ')}` : '';
  kvPill.classList.toggle('hidden', appliedOverrides.length === 0);

  winOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  lobbyView.classList.add('hidden');
  playView.classList.remove('hidden');

  isPlaying = true;
  touchGamepad.releaseAll();
  engine.clearInputs();
  engine.start(project, 0);
  requestAnimationFrame(resizeCanvas);
}

function returnToLobby() {
  if (!isPlaying) return;
  isPlaying = false;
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

async function playCloudCode(rawCode) {
  const code = normalizeLevelCode(rawCode);
  if (!code) {
    showToast('Enter a valid level code (e.g. MARIO-7K3P)');
    return;
  }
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
      kvEntries: loaded.kvEntries,
    });
    launchProject(loaded.project, {
      code: loaded.record.code,
      appliedOverrides: loaded.appliedOverrides,
    });
  } catch (err) {
    // Fallback to offline cache if user has played this code before
    const cached = readOfflineCache().find((c) => c.code === code);
    if (cached) {
      const decoded = await decodeSharedHash(cached.payload);
      const patched = applyLevelKvOverrides(decoded, cached.kvEntries || []);
      showToast(`Offline mode: loaded cached ${code}`);
      launchProject(patched.project, {
        code: cached.code,
        appliedOverrides: patched.appliedOverrides,
      });
      return;
    }
    showToast(err?.message || `Could not load ${code}`);
  }
}

function buildLobbyCard({ title, code, subtitle, project, payload, kvEntriesPromise, onPlay }) {
  const card = document.createElement('article');
  card.className = 'game-card arcade-card';

  const thumbWrap = document.createElement('div');
  thumbWrap.className = 'game-card-thumb-wrap';
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.className = 'game-card-thumb';
  thumbWrap.appendChild(thumbCanvas);

  if (code) {
    const badge = document.createElement('span');
    badge.className = 'game-card-badge arcade-code-badge';
    badge.textContent = code;
    thumbWrap.appendChild(badge);
  }
  thumbWrap.addEventListener('click', onPlay);
  card.appendChild(thumbWrap);

  if (project) {
    renderThumbnail(thumbCanvas, project);
  } else if (payload) {
    decodeSharedHash(payload)
      .then((res) => renderThumbnail(thumbCanvas, res.project))
      .catch(() => {});
  }

  const body = document.createElement('div');
  body.className = 'game-card-body';

  const h3 = document.createElement('h3');
  h3.className = 'game-card-title';
  h3.textContent = title;
  body.appendChild(h3);

  const meta = document.createElement('div');
  meta.className = 'game-card-meta';
  meta.textContent = subtitle;
  body.appendChild(meta);

  const kvBar = document.createElement('div');
  kvBar.className = 'arcade-kv-tags';
  body.appendChild(kvBar);

  if (kvEntriesPromise) {
    Promise.resolve(kvEntriesPromise)
      .then((pairs) => {
        for (const p of (pairs || []).slice(0, 4)) {
          const tag = document.createElement('span');
          tag.className = 'arcade-kv-tag';
          tag.textContent = `${p.key}: ${p.value}`;
          kvBar.appendChild(tag);
        }
      })
      .catch(() => {});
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

async function renderLobby() {
  lobbyGrid.textContent = '';

  if (activeLobbyTab === 'cloud') {
    lobbyStatus.textContent = 'Fetching published levels...';
    try {
      const levels = await listPublicLevels(40);
      if (levels.length === 0) {
        lobbyStatus.textContent = 'No public levels yet — publish one from the Web Studio, or try Built-in Worlds!';
        return;
      }
      lobbyStatus.textContent = `${levels.length} Cloud Arcade level${levels.length === 1 ? '' : 's'} ready`;
      for (const lvl of levels) {
        const clearLabel = lvl.clearTimeMs ? ` · ✓ ${formatClearTime(lvl.clearTimeMs)}` : '';
        lobbyGrid.appendChild(
          buildLobbyCard({
            title: lvl.title,
            code: lvl.code,
            subtitle: `By ${lvl.ownerName} · ${lvl.roomCount} room${lvl.roomCount === 1 ? '' : 's'} · ${lvl.theme}${clearLabel}`,
            payload: lvl.payload,
            kvEntriesPromise: listLevelKvPairs(lvl.code, { ownerOnly: false }),
            onPlay: () => playCloudCode(lvl.code),
          })
        );
      }
    } catch {
      lobbyStatus.textContent = 'Offline or unreachable — showing your Saved Offline levels or Built-in Worlds.';
    }
    return;
  }

  if (activeLobbyTab === 'saved') {
    const cached = readOfflineCache();
    if (cached.length === 0) {
      lobbyStatus.textContent = 'Play any Cloud Arcade level once and it will automatically be saved here for offline play!';
      return;
    }
    lobbyStatus.textContent = `${cached.length} level${cached.length === 1 ? '' : 's'} cached for offline play`;
    for (const item of cached) {
      lobbyGrid.appendChild(
        buildLobbyCard({
          title: item.title,
          code: item.code,
          subtitle: `Saved offline · By ${item.ownerName} · ${item.roomCount} room${item.roomCount === 1 ? '' : 's'}`,
          payload: item.payload,
          kvEntriesPromise: item.kvEntries || [],
          onPlay: async () => {
            const decoded = await decodeSharedHash(item.payload);
            const patched = applyLevelKvOverrides(decoded, item.kvEntries || []);
            launchProject(patched.project, {
              code: item.code,
              appliedOverrides: patched.appliedOverrides,
            });
          },
        })
      );
    }
    return;
  }

  // Built-in Worlds (always works 100% offline!)
  lobbyStatus.textContent = `${BUILTIN_TEMPLATES.length} built-in retro worlds (works 100% offline)`;
  for (const tpl of BUILTIN_TEMPLATES) {
    const proj = createDefaultProject(tpl.id);
    lobbyGrid.appendChild(
      buildLobbyCard({
        title: proj.title,
        code: 'BUILT-IN',
        subtitle: `${proj.rooms.length} room${proj.rooms.length === 1 ? '' : 's'} · ${proj.theme}`,
        project: proj,
        onPlay: () => launchProject(createDefaultProject(tpl.id), { code: 'BUILT-IN' }),
      })
    );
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

window.addEventListener('keydown', (e) => {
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

// UI Wiring
document.querySelectorAll('.lobby-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    activeLobbyTab = btn.dataset.lobbyTab;
    document.querySelectorAll('.lobby-tab-btn').forEach((b) => {
      const act = b.dataset.lobbyTab === activeLobbyTab;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', String(act));
    });
    renderLobby();
  });
});

document.getElementById('btn-lobby-refresh').addEventListener('click', () => renderLobby());

const codeInput = document.getElementById('player-code-input');
document.getElementById('btn-player-load-code').addEventListener('click', () => playCloudCode(codeInput.value));
codeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') playCloudCode(codeInput.value);
});

document.getElementById('btn-player-restart').addEventListener('click', () => {
  if (activePlayMeta) launchProject(activePlayMeta.project, activePlayMeta);
});
document.getElementById('btn-player-back').addEventListener('click', returnToLobby);
document.getElementById('btn-win-replay').addEventListener('click', () => {
  if (activePlayMeta) launchProject(activePlayMeta.project, activePlayMeta);
});
document.getElementById('btn-win-lobby').addEventListener('click', returnToLobby);

document.getElementById('btn-player-mute').addEventListener('click', () => {
  isMuted = !isMuted;
  audio.setVolume(isMuted ? 0 : 0.65);
  document.getElementById('btn-player-mute').textContent = isMuted ? '🔇 Muted' : '♪ Sound';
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

// Startup: auto-play ?code= if provided, otherwise load lobby
renderLobby();
const urlCode = normalizeLevelCode(new URLSearchParams(window.location.search).get('code') || '');
if (urlCode) {
  playCloudCode(urlCode);
}
requestAnimationFrame(tick);
