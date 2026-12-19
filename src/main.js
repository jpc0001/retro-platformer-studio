import {
  TILE_CATALOG,
  TILE_BY_ID,
  SPRITE_GROUPS,
  WORLD_THEMES,
  PHYSICS_PRESETS,
} from './constants.js';
import { SpriteRenderer } from './defaultSprites.js';
import { buildBlankLevel } from './defaultLevels.js';
import { RetroAudio, createDefaultSounds } from './audio.js';
import { ProjectStore } from './project.js';
import { PlatformerEngine } from './engine.js';
import { LevelEditor } from './levelEditor.js';
import { PixelEditor } from './pixelEditor.js';
import { GamesModal } from './gamesModal.js';
import { TouchGamepad, triggerHaptic } from './touchControls.js';
import {
  SHARE_HASH_PREFIX,
  encodeSharedGame,
  decodeSharedHash,
} from './shareCodec.js';

// Core singletons
const store = new ProjectStore();
const audio = new RetroAudio();
const spriteRenderer = new SpriteRenderer(store.project.sprites);

function isMobileViewport() {
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const portraitPhone = window.innerWidth <= 768;
  const landscapePhone = window.innerHeight <= 540 && window.innerWidth <= 960;
  return coarse || portraitPhone || landscapePhone;
}

let activeTab = 'level';
let isPlaying = false;
let waitingForTapStart = false;
let wakeLockSentinel = null;
let touchPadEnabled = isMobileViewport() || ('ontouchstart' in window && navigator.maxTouchPoints > 0);
let pickupToastTimer = null;
let statusToastTimer = null;

// Memory-only Read-Only Shared Sandbox state (never writes to localStorage automatically)
let sharedPreviewProject = null;
let sharedSpriteRenderer = null;
let shareModalSlotId = null;

// Track held physical key codes per logical action so releasing one alias doesn't cancel another
const heldActionKeys = {
  left: new Set(),
  right: new Set(),
  up: new Set(),
  down: new Set(),
  jump: new Set(),
  shoot: new Set(),
  dash: new Set(),
};

// DOM refs
const appShell = document.getElementById('app');
const mainCanvas = document.getElementById('main-canvas');
const mainCtx = mainCanvas.getContext('2d');
const stageContainer = document.getElementById('stage-container');
const levelSidebar = document.getElementById('level-sidebar');
const editorSubbar = document.getElementById('editor-subbar');
const playSubbar = document.getElementById('play-subbar');
const playBtn = document.getElementById('btn-play-toggle');
const playBtnIcon = document.getElementById('play-btn-icon');
const playBtnLabel = document.getElementById('play-btn-label');
const playOverlay = document.getElementById('play-overlay');
const tapStartOverlay = document.getElementById('tap-start-overlay');
const pickupToast = document.getElementById('pickup-toast');
const touchControls = document.getElementById('touch-controls');
const titleInput = document.getElementById('project-title-input');
const sharedBanner = document.getElementById('shared-banner');
const shareModal = document.getElementById('share-modal');

function showStatusToast(msg) {
  const el = document.getElementById('status-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(statusToastTimer);
  statusToastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function showPickupToast(title, desc) {
  document.getElementById('pickup-toast-title').textContent = title;
  document.getElementById('pickup-toast-desc').textContent = desc;
  pickupToast.classList.remove('hidden');
  clearTimeout(pickupToastTimer);
  pickupToastTimer = setTimeout(() => pickupToast.classList.add('hidden'), 3200);
}

function updateZoomReadout(z) {
  const el = document.getElementById('zoom-readout');
  if (el) el.textContent = `${z.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}×`;
}

// Engine
const engine = new PlatformerEngine({
  spriteRenderer,
  audio,
  onWin({ coins, totalCoins, time }) {
    const activeProj = sharedPreviewProject || store.project;
    document.getElementById('overlay-badge').textContent = 'COURSE CLEAR!';
    document.getElementById('overlay-title').textContent = activeProj.title.toUpperCase();
    document.getElementById('overlay-stats').textContent =
      `Coins: ${coins}/${totalCoins}  ·  Time: ${time.toFixed(1)}s`;
    document.getElementById('btn-overlay-edit').textContent = sharedPreviewProject
      ? 'Back to My Studio'
      : '✎ Back to Editor';
    playOverlay.classList.remove('hidden');
    triggerHaptic([18, 40, 28]);
  },
  onPickup(title, desc) {
    showPickupToast(title, desc);
  },
  onAbilityChange(abilities, pulseNew) {
    touchGamepad.syncAbilities(abilities, { pulseNew });
  },
  onHaptic(pattern) {
    triggerHaptic(pattern);
  },
});

// Handheld Sliding Multi-Touch Gamepad
const touchGamepad = new TouchGamepad({
  rootEl: touchControls,
  onAction(action, isDown) {
    if (waitingForTapStart) return;
    engine.setKey(action, isDown);
  },
  onFirstTouch() {
    audio.ensureContext();
  },
});

// Level Editor
const levelEditor = new LevelEditor({
  canvas: mainCanvas,
  store,
  spriteRenderer,
  onSelectTile(tileId) {
    updateSelectedTileUI(tileId);
  },
  onHoverCoord(c, r) {
    const el = document.getElementById('cursor-coords');
    if (el) el.textContent = c === null || r === null ? '—' : `${c}, ${r}`;
  },
  onToolChange(tool) {
    updateToolUI(tool);
  },
  onZoomChange(z) {
    updateZoomReadout(z);
  },
});

// Pixel Art Editor
const pixelEditor = new PixelEditor({
  canvas: document.getElementById('pixel-canvas'),
  previewCanvas: document.getElementById('art-preview-canvas'),
  store,
  spriteRenderer,
  onSpriteUpdated(changedKey) {
    refreshTilePaletteThumbnails(changedKey);
    refreshSpriteListThumbnails(changedKey);
  },
  onToolChange(tool) {
    updateArtToolUI(tool);
  },
});

// My Games Library Modal
const gamesModal = new GamesModal({
  store,
  onBeforeOpen() {
    if (sharedPreviewProject) exitSharedPreview({ silent: true });
    if (isPlaying) stopPlay();
    releaseAllInputs();
  },
  onPlayGame() {
    startPlay();
  },
  onShareGame(slotId) {
    openShareModal(slotId);
  },
  onToast(msg) {
    showStatusToast(msg);
  },
  onRequestImport() {
    document.getElementById('file-load-input').click();
  },
});

// ===================== Canvas Sizing via ResizeObserver =====================
function resizeMainCanvas() {
  const rect = stageContainer.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.max(320, Math.round(rect.width * dpr));
  const targetH = Math.max(200, Math.round(rect.height * dpr));
  if (mainCanvas.width !== targetW || mainCanvas.height !== targetH) {
    mainCanvas.width = targetW;
    mainCanvas.height = targetH;
  }
  mainCtx.setTransform(targetW / rect.width, 0, 0, targetH / rect.height, 0, 0);
}

if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => resizeMainCanvas());
  ro.observe(stageContainer);
}
window.addEventListener('resize', resizeMainCanvas);
resizeMainCanvas();

// ===================== Wake Lock & Audio Unlock Helpers =====================
async function acquireWakeLock() {
  if (!isMobileViewport()) return;
  try {
    if (navigator.wakeLock && !wakeLockSentinel) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    }
  } catch {
    // Ignore unsupported or denied wake locks
  }
}

function releaseWakeLock() {
  if (wakeLockSentinel) {
    wakeLockSentinel.release().catch(() => {});
    wakeLockSentinel = null;
  }
}

// One-time passive iOS/mobile audio unlock on first user interaction
document.addEventListener(
  'pointerdown',
  () => {
    audio.ensureContext();
  },
  { once: true, passive: true }
);

window.addEventListener('resize', () => {
  resizeMainCanvas();
  if (isPlaying) syncTouchPadVisibility();
});
window.addEventListener('orientationchange', () => {
  setTimeout(() => {
    resizeMainCanvas();
    if (isPlaying) syncTouchPadVisibility();
  }, 120);
});

// ===================== Input & Focus Safety Helpers =====================
function releaseAllInputs() {
  for (const set of Object.values(heldActionKeys)) set.clear();
  engine.clearInputs();
  levelEditor.setSpacePanning(false);
  levelEditor.cancelStroke();
  pixelEditor.cancelStroke();
  touchGamepad.releaseAll();
}

window.addEventListener('blur', releaseAllInputs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    releaseAllInputs();
    releaseWakeLock();
  } else if (isPlaying && !waitingForTapStart) {
    acquireWakeLock();
  }
});

function isTextInputFocused() {
  const el = document.activeElement;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const t = (el.type || 'text').toLowerCase();
    return ['text', 'search', 'email', 'url', 'password', 'number'].includes(t);
  }
  return false;
}

// ===================== Tab & Play/Edit Switching =====================
function syncTopbarPlayDisabledState() {
  const undoBtn = document.getElementById('btn-undo');
  const redoBtn = document.getElementById('btn-redo');
  const loadBtn = document.getElementById('btn-load-json');
  if (undoBtn) undoBtn.disabled = isPlaying || !store.canUndo();
  if (redoBtn) redoBtn.disabled = isPlaying || !store.canRedo();
  if (loadBtn) loadBtn.disabled = isPlaying;
}

function syncHandheldBar() {
  const activeProj = sharedPreviewProject || store.project;
  const titleEl = document.getElementById('handheld-title');
  const sharedTag = document.getElementById('handheld-shared-tag');
  const saveBtn = document.getElementById('btn-handheld-save');
  if (titleEl) titleEl.textContent = activeProj.title;
  if (sharedTag) sharedTag.classList.toggle('hidden', !sharedPreviewProject);
  if (saveBtn) saveBtn.classList.toggle('hidden', !sharedPreviewProject);
}

function switchTab(tab) {
  if (sharedPreviewProject && tab !== 'level') {
    exitSharedPreview({ silent: true });
  }
  if (isPlaying && tab !== 'level') {
    stopPlay();
  }
  activeTab = tab;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.studio-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `panel-${tab}`);
  });
  if (tab === 'level') {
    requestAnimationFrame(resizeMainCanvas);
  } else if (tab === 'art') {
    pixelEditor.render();
  } else if (tab === 'feel') {
    syncFeelLabUI();
  } else if (tab === 'sound') {
    renderSoundCards();
  }
}

function startPlay({ pauseForTapStart = false } = {}) {
  if (activeTab !== 'level') {
    switchTab('level');
  }
  releaseAllInputs();
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  if (!pauseForTapStart) {
    audio.ensureContext();
    acquireWakeLock();
  }
  isPlaying = true;
  waitingForTapStart = Boolean(pauseForTapStart);
  appShell.classList.add('handheld-playing');

  playOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  levelSidebar.classList.add('collapsed');
  editorSubbar.classList.add('hidden');
  playSubbar.classList.remove('hidden');
  mainCanvas.classList.add('playing-cursor');
  mainCanvas.classList.remove('pan-cursor');

  playBtn.classList.add('playing');
  playBtnIcon.textContent = sharedPreviewProject ? '✕' : '✎';
  playBtnLabel.textContent = sharedPreviewProject ? 'EXIT' : 'EDIT';

  if (waitingForTapStart) {
    const activeProj = sharedPreviewProject || store.project;
    document.getElementById('tap-start-title').textContent = activeProj.title.toUpperCase();
    tapStartOverlay.classList.remove('hidden');
  } else {
    tapStartOverlay.classList.add('hidden');
  }

  syncHandheldBar();
  syncTopbarPlayDisabledState();
  syncTouchPadVisibility();
  engine.spriteRenderer = sharedPreviewProject ? sharedSpriteRenderer : spriteRenderer;
  engine.start(sharedPreviewProject || store.project);
  resizeMainCanvas();
}

function stopPlay() {
  if (sharedPreviewProject) {
    exitSharedPreview();
    return;
  }
  isPlaying = false;
  waitingForTapStart = false;
  releaseWakeLock();
  appShell.classList.remove('handheld-playing');

  engine.stop();
  engine.spriteRenderer = spriteRenderer;
  releaseAllInputs();
  tapStartOverlay.classList.add('hidden');
  playOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  levelSidebar.classList.remove('collapsed');
  editorSubbar.classList.remove('hidden');
  playSubbar.classList.add('hidden');
  mainCanvas.classList.remove('playing-cursor');
  levelEditor.updateCursor();

  playBtn.classList.remove('playing');
  playBtnIcon.textContent = '▶';
  playBtnLabel.textContent = 'PLAY';

  syncTopbarPlayDisabledState();
  touchControls.classList.add('hidden');
  resizeMainCanvas();
}

// ===================== Share Modal & Memory-Only Shared Sandbox =====================
function isShareModalOpen() {
  return !shareModal.classList.contains('hidden');
}

function closeShareModal() {
  shareModal.classList.add('hidden');
  shareModalSlotId = null;
}

async function openShareModal(slotId = null) {
  if (isPlaying && !sharedPreviewProject) stopPlay();
  releaseAllInputs();

  let targetProject = sharedPreviewProject || store.project;
  shareModalSlotId = null;
  if (slotId) {
    const found = store.listGames().find((g) => g.id === slotId);
    if (found) {
      targetProject = found.project;
      shareModalSlotId = slotId;
    }
  }

  const nameEl = document.getElementById('share-game-name');
  const statsEl = document.getElementById('share-link-stats');
  const urlInput = document.getElementById('share-url-input');
  const warnEl = document.getElementById('share-warning-note');
  const copyBtn = document.getElementById('btn-copy-share-url');

  nameEl.textContent = targetProject.title;
  statsEl.textContent = 'Encoding link...';
  urlInput.value = '';
  warnEl.classList.add('hidden');
  copyBtn.disabled = true;
  copyBtn.textContent = 'Copy Link';

  shareModal.classList.remove('hidden');

  try {
    const { hash, stats } = await encodeSharedGame(targetProject);
    const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    urlInput.value = fullUrl;
    copyBtn.disabled = false;

    const parts = [`${fullUrl.length.toLocaleString()} chars`];
    if (stats.customSpriteCount > 0) {
      parts.push(`${stats.customSpriteCount} custom sprite${stats.customSpriteCount === 1 ? '' : 's'}`);
    } else {
      parts.push('compact link');
    }
    statsEl.textContent = parts.join(' · ');

    if (stats.isLongUrl) {
      warnEl.textContent = 'This game has lots of custom pixel art, so the link is a bit long. It works in Chrome, or you can use Download .json for sharing.';
      warnEl.classList.remove('hidden');
    }
  } catch (err) {
    statsEl.textContent = 'Too large for URL';
    warnEl.textContent = err?.message || 'Could not create share link — use Download .json instead.';
    warnEl.classList.remove('hidden');
  }
}

function clearShareHashFromUrl() {
  if (window.location.hash && window.location.hash.startsWith('#play=')) {
    try {
      history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    } catch {
      window.location.hash = '';
    }
  }
}

function saveSharedCopyToLibrary() {
  if (!sharedPreviewProject) return;
  const res = store.addSharedProject(sharedPreviewProject);
  if (!res.ok) {
    showStatusToast(res.error);
    return;
  }
  const savedTitle = res.slot.project.title;
  exitSharedPreview({ silent: true });
  showStatusToast(`Saved "${savedTitle}" to My Games!`);
}

function enterSharedPreview(project) {
  if (gamesModal.isOpen()) gamesModal.close();
  if (isShareModalOpen()) closeShareModal();

  sharedPreviewProject = project;
  sharedSpriteRenderer = new SpriteRenderer(project.sprites);
  document.getElementById('shared-banner-title').textContent = project.title;
  sharedBanner.classList.remove('hidden');

  // On mobile phones, show retro "TAP TO PLAY" card so iOS Safari unlocks 8-bit Web Audio on first tap
  const needsTapUnlock = isMobileViewport() && (!audio.ctx || audio.ctx.state !== 'running');
  startPlay({ pauseForTapStart: needsTapUnlock });
}

function exitSharedPreview({ silent = false } = {}) {
  sharedPreviewProject = null;
  sharedSpriteRenderer = null;
  sharedBanner.classList.add('hidden');
  clearShareHashFromUrl();

  isPlaying = false;
  waitingForTapStart = false;
  releaseWakeLock();
  appShell.classList.remove('handheld-playing');

  engine.stop();
  engine.spriteRenderer = spriteRenderer;
  engine.clearGhostTrail();
  releaseAllInputs();

  tapStartOverlay.classList.add('hidden');
  playOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  levelSidebar.classList.remove('collapsed');
  editorSubbar.classList.remove('hidden');
  playSubbar.classList.add('hidden');
  mainCanvas.classList.remove('playing-cursor');
  levelEditor.updateCursor();

  playBtn.classList.remove('playing');
  playBtnIcon.textContent = '▶';
  playBtnLabel.textContent = 'PLAY';

  syncTopbarPlayDisabledState();
  touchControls.classList.add('hidden');
  resizeMainCanvas();
  if (!silent) {
    showStatusToast('Returned to your studio');
  }
}

async function checkSharedHashOnUrl() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#play=')) return;
  try {
    const { project } = await decodeSharedHash(hash);
    enterSharedPreview(project);
  } catch (err) {
    clearShareHashFromUrl();
    showStatusToast(err?.message || 'That shared game link was invalid — opened your studio instead.');
  }
}

function syncTouchPadVisibility() {
  const showPad = isPlaying && (touchPadEnabled || isMobileViewport());
  touchControls.classList.toggle('hidden', !showPad);
  const edBtn = document.getElementById('btn-toggle-touch');
  const plBtn = document.getElementById('btn-play-touch-toggle');
  if (edBtn) {
    edBtn.classList.toggle('active', touchPadEnabled);
    edBtn.setAttribute('aria-pressed', String(touchPadEnabled));
  }
  if (plBtn) {
    plBtn.classList.toggle('active', touchPadEnabled);
    plBtn.setAttribute('aria-pressed', String(touchPadEnabled));
  }
}

// ===================== Build Tile Palette & Theme UI =====================
const paletteCanvases = new Map(); // tileId -> { canvas, spriteKey }

function buildTilePalette() {
  const container = document.getElementById('tile-palette');
  container.textContent = '';
  paletteCanvases.clear();

  for (const cat of TILE_CATALOG) {
    const wrap = document.createElement('div');
    wrap.className = 'palette-category';

    const title = document.createElement('div');
    title.className = 'palette-cat-title';
    title.textContent = cat.category;
    wrap.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'palette-grid';

    for (const item of cat.items) {
      const btn = document.createElement('button');
      btn.className = 'tile-swatch' + (item.id === levelEditor.selectedTile ? ' active' : '');
      btn.dataset.tileId = String(item.id);
      btn.title = item.name;
      btn.setAttribute('aria-label', item.name);
      btn.setAttribute('aria-pressed', String(item.id === levelEditor.selectedTile));

      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      paletteCanvases.set(item.id, { canvas: c, spriteKey: item.sprite });
      btn.appendChild(c);

      btn.addEventListener('click', () => {
        levelEditor.setSelectedTile(item.id);
        updateSelectedTileUI(item.id);
        if (levelEditor.tool === 'erase' || levelEditor.tool === 'pan' || levelEditor.tool === 'pick') {
          levelEditor.setTool('paint');
          updateToolUI('paint');
        }
      });
      grid.appendChild(btn);
    }

    wrap.appendChild(grid);
    container.appendChild(wrap);
  }
  refreshTilePaletteThumbnails();
  updateSelectedTileUI(levelEditor.selectedTile);
}

function refreshTilePaletteThumbnails(onlySpriteKey = null) {
  for (const { canvas, spriteKey } of paletteCanvases.values()) {
    if (onlySpriteKey && spriteKey !== onlySpriteKey) continue;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 16, 16);
    const spr = spriteRenderer.getCanvas(spriteKey);
    if (spr) ctx.drawImage(spr, 0, 0);
  }
}

function updateSelectedTileUI(tileId) {
  document.querySelectorAll('.tile-swatch').forEach((btn) => {
    const active = Number(btn.dataset.tileId) === tileId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const info = TILE_BY_ID[tileId];
  const tag = document.getElementById('selected-tile-name');
  if (tag && info) tag.textContent = info.name;
}

function updateToolUI(tool) {
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    const active = btn.dataset.tool === tool;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function updateArtToolUI(tool) {
  document.querySelectorAll('[data-art-tool]').forEach((btn) => {
    const active = btn.dataset.artTool === tool;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function buildThemePicker() {
  const container = document.getElementById('theme-picker');
  container.textContent = '';
  for (const theme of Object.values(WORLD_THEMES)) {
    const btn = document.createElement('button');
    const isActive = store.project.theme === theme.id;
    btn.className = 'theme-btn' + (isActive ? ' active' : '');
    btn.dataset.themeId = theme.id;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(isActive));

    const dot = document.createElement('span');
    dot.className = 'theme-dot';
    dot.style.background = theme.swatch;

    const label = document.createElement('span');
    label.textContent = theme.name;

    btn.appendChild(dot);
    btn.appendChild(label);

    btn.addEventListener('click', () => {
      if (store.project.theme === theme.id) return;
      store.pushHistory();
      store.project.theme = theme.id;
      store.notify('theme');
      syncThemeUI();
    });
    container.appendChild(btn);
  }
}

function syncThemeUI() {
  document.querySelectorAll('.theme-btn').forEach((btn) => {
    const active = btn.dataset.themeId === store.project.theme;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });
}

// ===================== Build Pixel Art Sprite List =====================
const spriteListCanvases = new Map();

function buildSpriteList() {
  const container = document.getElementById('sprite-list');
  container.textContent = '';
  spriteListCanvases.clear();

  for (const group of SPRITE_GROUPS) {
    const wrap = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'sprite-group-title';
    title.textContent = group.title;
    wrap.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'sprite-group-grid';

    for (const item of group.items) {
      const btn = document.createElement('button');
      btn.className = 'sprite-item' + (item.key === pixelEditor.currentKey ? ' active' : '');
      btn.dataset.spriteKey = item.key;

      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      spriteListCanvases.set(item.key, c);

      const span = document.createElement('span');
      span.textContent = item.name;
      btn.appendChild(c);
      btn.appendChild(span);

      btn.addEventListener('click', () => {
        pixelEditor.selectSprite(item.key);
        document.querySelectorAll('.sprite-item').forEach((el) => {
          el.classList.toggle('active', el.dataset.spriteKey === item.key);
        });
      });

      grid.appendChild(btn);
    }

    wrap.appendChild(grid);
    container.appendChild(wrap);
  }

  refreshSpriteListThumbnails();
  pixelEditor.setColor(pixelEditor.color);
  pixelEditor.renderPaletteSwatches();
  pixelEditor.selectSprite('hero_idle');
}

function refreshSpriteListThumbnails(onlyKey = null) {
  for (const [key, canvas] of spriteListCanvases.entries()) {
    if (onlyKey && key !== onlyKey) continue;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 16, 16);
    const spr = spriteRenderer.getCanvas(key);
    if (spr) ctx.drawImage(spr, 0, 0);
  }
}

// ===================== Hero & Feel Lab =====================
function detectMatchingPresetId(phys) {
  for (const preset of PHYSICS_PRESETS) {
    const matches = Object.entries(preset.physics).every(([k, v]) => phys[k] === v);
    if (matches) return preset.id;
  }
  return null;
}

function buildFeelLab() {
  const presetBox = document.getElementById('physics-presets');
  presetBox.textContent = '';

  for (const preset of PHYSICS_PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'preset-btn';
    btn.dataset.presetId = preset.id;

    const nameEl = document.createElement('span');
    nameEl.className = 'preset-name';
    nameEl.textContent = preset.name;

    const descEl = document.createElement('span');
    descEl.className = 'preset-desc';
    descEl.textContent = preset.desc;

    btn.appendChild(nameEl);
    btn.appendChild(descEl);

    btn.addEventListener('click', () => {
      if (detectMatchingPresetId(store.project.physics) === preset.id) return;
      store.pushHistory();
      store.project.physics = { ...preset.physics };
      store.notify('physics');
      syncFeelLabUI();
      showStatusToast(`Loaded "${preset.name}" feel!`);
    });
    presetBox.appendChild(btn);
  }

  const sliders = ['runSpeed', 'jumpPower', 'gravity', 'airControl', 'maxHp'];
  for (const key of sliders) {
    const input = document.getElementById(`slider-${key}`);
    let pushedForDrag = false;
    input.addEventListener('input', () => {
      const nextVal = Number(input.value);
      if (store.project.physics[key] === nextVal) return;
      if (!pushedForDrag) {
        store.pushHistory();
        pushedForDrag = true;
      }
      store.project.physics[key] = nextVal;
      syncFeelLabUI();
      store.saveAutosave();
      syncTopbarPlayDisabledState();
    });
    input.addEventListener('change', () => {
      if (pushedForDrag) {
        pushedForDrag = false;
        store.notify('physics');
      }
    });
  }

  const toggles = ['stomp', 'blaster', 'doubleJump', 'wallJump', 'airDash'];
  for (const key of toggles) {
    const input = document.getElementById(`toggle-${key}`);
    input.addEventListener('change', () => {
      store.pushHistory();
      store.project.physics[key] = input.checked;
      store.notify('physics');
      syncFeelLabUI();
    });
  }

  syncFeelLabUI();
}

function syncFeelLabUI() {
  const phys = store.project.physics;
  const setSlider = (k, suffix = '') => {
    const el = document.getElementById(`slider-${k}`);
    const val = document.getElementById(`val-${k}`);
    if (el) el.value = String(phys[k]);
    if (val) val.textContent = `${phys[k]}${suffix}`;
  };
  setSlider('runSpeed');
  setSlider('jumpPower');
  setSlider('gravity');
  setSlider('airControl', '%');
  setSlider('maxHp');

  for (const k of ['stomp', 'blaster', 'doubleJump', 'wallJump', 'airDash']) {
    const el = document.getElementById(`toggle-${k}`);
    if (el) el.checked = !!phys[k];
  }

  const matchedId = detectMatchingPresetId(phys);
  document.querySelectorAll('.preset-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.presetId === matchedId);
  });
}

// ===================== 8-Bit Sound Lab =====================
function renderSoundCards() {
  const container = document.getElementById('sound-cards');
  container.textContent = '';

  for (const [key, cfg] of Object.entries(store.project.sounds)) {
    const card = document.createElement('div');
    card.className = 'sound-card';

    const head = document.createElement('div');
    head.className = 'sound-card-head';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'sound-card-title';
    titleSpan.textContent = cfg.label;
    head.appendChild(titleSpan);

    const testBtn = document.createElement('button');
    testBtn.className = 'small-btn';
    testBtn.textContent = '▶ Test';
    testBtn.addEventListener('click', () => {
      audio.play(key, store.project.sounds, { allowResumePlay: true });
    });
    head.appendChild(testBtn);
    card.appendChild(head);

    // Waveform selector
    const waveRow = document.createElement('div');
    waveRow.className = 'sound-wave-row';
    for (const w of ['square', 'triangle', 'sawtooth', 'noise']) {
      const wb = document.createElement('button');
      wb.className = 'wave-btn' + (cfg.wave === w ? ' active' : '');
      wb.textContent = w === 'sawtooth' ? 'Saw' : w[0].toUpperCase() + w.slice(1);
      wb.addEventListener('click', () => {
        const cur = store.project.sounds[key];
        if (!cur) return;
        if (cur.wave !== w) {
          store.pushHistory();
          cur.wave = w;
          store.notify('sounds');
        }
        waveRow.querySelectorAll('.wave-btn').forEach((x) => x.classList.remove('active'));
        wb.classList.add('active');
        audio.play(key, store.project.sounds, { allowResumePlay: true });
      });
      waveRow.appendChild(wb);
    }
    card.appendChild(waveRow);

    // Pitch & Duration sliders (safe DOM construction + single-drag undo snapshot)
    const addSlider = (label, prop, min, max, step, fmt) => {
      const row = document.createElement('label');
      row.className = 'slider-row';

      const meta = document.createElement('div');
      meta.className = 'slider-meta';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = label;
      const valSpan = document.createElement('span');
      valSpan.className = 'mono-readout';
      valSpan.textContent = fmt(cfg[prop]);

      meta.appendChild(nameSpan);
      meta.appendChild(valSpan);

      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(cfg[prop]);

      let pushedForDrag = false;
      inp.addEventListener('input', () => {
        const cur = store.project.sounds[key];
        if (!cur) return;
        const nextVal = Number(inp.value);
        if (cur[prop] === nextVal) return;
        if (!pushedForDrag) {
          store.pushHistory();
          pushedForDrag = true;
        }
        cur[prop] = nextVal;
        valSpan.textContent = fmt(cur[prop]);
        store.saveAutosave();
        syncTopbarPlayDisabledState();
      });
      inp.addEventListener('change', () => {
        if (pushedForDrag) {
          pushedForDrag = false;
          store.notify('sounds');
        }
        audio.play(key, store.project.sounds, { allowResumePlay: true });
      });

      row.appendChild(meta);
      row.appendChild(inp);
      card.appendChild(row);
    };

    addSlider('Start Pitch', 'pitch', 80, 1400, 20, (v) => `${v} Hz`);
    addSlider('End Pitch', 'endPitch', 60, 1600, 20, (v) => `${v} Hz`);
    addSlider('Length', 'duration', 0.05, 0.55, 0.02, (v) => `${Math.round(v * 1000)}ms`);

    container.appendChild(card);
  }
}

// ===================== Global UI Event Wiring =====================
function bindControls() {
  // Mode tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Title input (push undo history once per edit session)
  titleInput.value = store.project.title;
  let titlePushed = false;
  titleInput.addEventListener('focus', () => {
    titlePushed = false;
  });
  titleInput.addEventListener('input', () => {
    const next = (titleInput.value || 'Untitled Game').slice(0, 32);
    if (store.project.title === next) return;
    if (!titlePushed) {
      store.pushHistory();
      titlePushed = true;
    }
    store.project.title = next;
    store.saveAutosave();
    syncTopbarPlayDisabledState();
  });
  titleInput.addEventListener('change', () => {
    if (titlePushed) {
      titlePushed = false;
      store.notify('title');
    }
  });

  // Play / Edit toggle
  playBtn.addEventListener('click', () => (isPlaying ? stopPlay() : startPlay()));
  document.getElementById('btn-feel-play').addEventListener('click', startPlay);
  document.getElementById('btn-art-play-preview').addEventListener('click', startPlay);
  document.getElementById('btn-overlay-replay').addEventListener('click', startPlay);
  document.getElementById('btn-overlay-edit').addEventListener('click', stopPlay);
  document.getElementById('btn-play-restart').addEventListener('click', startPlay);

  // History
  const undoBtn = document.getElementById('btn-undo');
  const redoBtn = document.getElementById('btn-redo');
  undoBtn.addEventListener('click', () => {
    if (isPlaying) return;
    if (store.undo()) showStatusToast('Undid last change');
  });
  redoBtn.addEventListener('click', () => {
    if (isPlaying) return;
    if (store.redo()) showStatusToast('Redid change');
  });

  store.onChange((_, reason) => {
    syncTopbarPlayDisabledState();
    gamesModal.syncCountBadge();
    if (reason === 'history' || reason === 'import' || reason === 'template' || reason === 'switch') {
      titleInput.value = store.project.title;
      spriteRenderer.rebuildAll(store.project.sprites);
      refreshTilePaletteThumbnails();
      refreshSpriteListThumbnails();
      syncThemeUI();
      syncFeelLabUI();
      pixelEditor.render();
      if (activeTab === 'sound') renderSoundCards();
    } else if (reason === 'title') {
      titleInput.value = store.project.title;
    }
    if (reason === 'import' || reason === 'template' || reason === 'switch') {
      engine.clearGhostTrail();
      levelEditor.camX = 0;
      levelEditor.camY = 0;
    }
    if (store.lastStorageError) {
      showStatusToast('Browser storage full — export & delete old games to keep saving.');
    }
  });
  syncTopbarPlayDisabledState();

  // Save / Load JSON
  document.getElementById('btn-save-json').addEventListener('click', () => {
    store.exportJson();
    showStatusToast('Saved project (.json) to Downloads!');
  });
  const fileInput = document.getElementById('file-load-input');
  document.getElementById('btn-load-json').addEventListener('click', () => {
    if (isPlaying) return;
    fileInput.click();
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      await store.importJsonFile(file);
      if (gamesModal.isOpen()) gamesModal.close();
      showStatusToast(`Imported "${store.project.title}" into My Games!`);
    } catch (err) {
      showStatusToast(err?.message || 'Could not read that JSON file.');
    }
    fileInput.value = '';
  });

  // Level Editor tools
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      levelEditor.setTool(btn.dataset.tool);
      updateToolUI(btn.dataset.tool);
    });
  });

  // Zoom & Subbar toggles
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    levelEditor.setZoom(levelEditor.zoom + 0.5);
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    levelEditor.setZoom(levelEditor.zoom - 0.5);
  });
  updateZoomReadout(levelEditor.zoom);

  document.getElementById('btn-toggle-grid').addEventListener('click', (e) => {
    levelEditor.showGrid = !levelEditor.showGrid;
    e.currentTarget.classList.toggle('active', levelEditor.showGrid);
    e.currentTarget.setAttribute('aria-pressed', String(levelEditor.showGrid));
  });
  document.getElementById('btn-toggle-ghost').addEventListener('click', (e) => {
    levelEditor.showGhost = !levelEditor.showGhost;
    e.currentTarget.classList.toggle('active', levelEditor.showGhost);
    e.currentTarget.setAttribute('aria-pressed', String(levelEditor.showGhost));
  });

  const toggleTouch = () => {
    touchPadEnabled = !touchPadEnabled;
    syncTouchPadVisibility();
    showStatusToast(touchPadEnabled ? 'Touch Gamepad ON' : 'Touch Gamepad OFF');
  };
  document.getElementById('btn-toggle-touch').addEventListener('click', toggleTouch);
  document.getElementById('btn-play-touch-toggle').addEventListener('click', toggleTouch);
  syncTouchPadVisibility();

  // Starter templates & reset floor
  document.getElementById('btn-load-template').addEventListener('click', () => {
    const tplId = document.getElementById('template-select').value;
    store.loadTemplate(tplId);
    showStatusToast(`Loaded "${store.project.title}"!`);
  });
  document.getElementById('btn-clear-level').addEventListener('click', () => {
    store.pushHistory();
    const blank = buildBlankLevel();
    store.project.grid = blank.grid;
    store.project.cols = blank.cols;
    store.project.rows = blank.rows;
    store.notify('template');
    showStatusToast('Reset level to clean floor (Ctrl+Z to undo)');
  });

  // Pixel Art tools
  document.querySelectorAll('[data-art-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pixelEditor.setTool(btn.dataset.artTool);
      updateArtToolUI(btn.dataset.artTool);
    });
  });
  document.getElementById('art-toggle-mirror').addEventListener('click', (e) => {
    pixelEditor.mirrorX = !pixelEditor.mirrorX;
    e.currentTarget.classList.toggle('active', pixelEditor.mirrorX);
    e.currentTarget.setAttribute('aria-pressed', String(pixelEditor.mirrorX));
    pixelEditor.render();
  });
  document.getElementById('art-toggle-onion').addEventListener('click', (e) => {
    if (e.currentTarget.disabled) return;
    pixelEditor.onionSkin = !pixelEditor.onionSkin;
    e.currentTarget.classList.toggle('active', pixelEditor.onionSkin);
    e.currentTarget.setAttribute('aria-pressed', String(pixelEditor.onionSkin));
    pixelEditor.render();
  });
  document.getElementById('art-flip-h').addEventListener('click', () => pixelEditor.flipHorizontal());
  document.getElementById('art-clear').addEventListener('click', () => pixelEditor.clearCurrent());
  document.getElementById('art-reset').addEventListener('click', () => {
    pixelEditor.resetCurrent();
    showStatusToast('Restored default pixel art');
  });

  document.querySelectorAll('[data-pal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-pal]').forEach((b) => b.classList.toggle('active', b === btn));
      pixelEditor.setPalette(btn.dataset.pal);
    });
  });
  document.getElementById('custom-color-input').addEventListener('input', (e) => {
    pixelEditor.setColor(e.target.value);
    pixelEditor.renderPaletteSwatches();
  });

  // Sound master controls
  document.getElementById('slider-master-vol').addEventListener('input', (e) => {
    audio.setVolume(Number(e.target.value) / 100);
  });
  document.getElementById('btn-reset-sounds').addEventListener('click', () => {
    store.pushHistory();
    store.project.sounds = createDefaultSounds();
    store.notify('sounds');
    renderSoundCards();
    showStatusToast('Reset all 8-bit sounds to defaults');
  });

  // Share button & Share Modal controls
  document.getElementById('btn-share-game').addEventListener('click', () => openShareModal(null));
  document.getElementById('btn-close-share-modal').addEventListener('click', closeShareModal);
  shareModal.addEventListener('click', (e) => {
    if (e.target === shareModal) closeShareModal();
  });

  document.getElementById('btn-copy-share-url').addEventListener('click', async () => {
    const urlInput = document.getElementById('share-url-input');
    const url = urlInput.value;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      urlInput.focus();
      urlInput.select();
      document.execCommand('copy');
    }
    const btn = document.getElementById('btn-copy-share-url');
    btn.textContent = 'Copied!';
    showStatusToast('Share link copied to clipboard!');
    setTimeout(() => {
      btn.textContent = 'Copy Link';
    }, 1800);
  });

  document.getElementById('btn-share-download-json').addEventListener('click', () => {
    if (sharedPreviewProject && !shareModalSlotId) {
      const safeName = (sharedPreviewProject.title || 'shared-game')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shared-game';
      const blob = new Blob([JSON.stringify(sharedPreviewProject, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else {
      store.exportJson(shareModalSlotId);
    }
    showStatusToast('Downloaded .json backup!');
  });

  // Shared Sandbox Banner & Mobile Handheld Bar actions
  document.getElementById('btn-shared-save-copy').addEventListener('click', saveSharedCopyToLibrary);
  document.getElementById('btn-shared-exit').addEventListener('click', () => exitSharedPreview());

  document.getElementById('btn-handheld-save').addEventListener('click', saveSharedCopyToLibrary);
  document.getElementById('btn-handheld-restart').addEventListener('click', () => startPlay());
  document.getElementById('btn-handheld-exit').addEventListener('click', () => stopPlay());

  document.getElementById('btn-tap-start').addEventListener('click', () => {
    audio.ensureContext();
    waitingForTapStart = false;
    tapStartOverlay.classList.add('hidden');
    acquireWakeLock();
    triggerHaptic(12);
    resizeMainCanvas();
  });
}

// ===================== Keyboard Bindings =====================
function mapKeyToAction(code) {
  switch (code) {
    case 'ArrowLeft':
    case 'KeyA':
      return 'left';
    case 'ArrowRight':
    case 'KeyD':
      return 'right';
    case 'ArrowUp':
    case 'KeyW':
      return 'up';
    case 'ArrowDown':
    case 'KeyS':
      return 'down';
    case 'Space':
    case 'KeyZ':
      return 'jump';
    case 'KeyX':
    case 'KeyJ':
      return 'shoot';
    case 'ShiftLeft':
    case 'ShiftRight':
    case 'KeyK':
      return 'dash';
    default:
      return null;
  }
}

window.addEventListener('keydown', (e) => {
  if (isShareModalOpen()) {
    if (e.code === 'Escape') {
      e.preventDefault();
      closeShareModal();
    }
    return;
  }

  if (gamesModal.isOpen()) {
    if (e.code === 'Escape' && !isTextInputFocused()) {
      e.preventDefault();
      gamesModal.close();
    }
    return;
  }

  if (isTextInputFocused()) return;

  // Ctrl+Enter or P toggles Play/Edit cleanly without hijacking keyboard Tab accessibility
  if ((e.ctrlKey || e.metaKey) && e.code === 'Enter') {
    if (e.repeat) return;
    e.preventDefault();
    isPlaying ? stopPlay() : startPlay();
    return;
  }

  // Undo / Redo (works everywhere except text inputs & active Playtest)
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !isPlaying) {
    e.preventDefault();
    const did = e.shiftKey ? store.redo() : store.undo();
    if (did) showStatusToast(e.shiftKey ? 'Redid change' : 'Undid last change');
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY' && !isPlaying) {
    e.preventDefault();
    if (store.redo()) showStatusToast('Redid change');
    return;
  }

  // Ignore browser modifier combos (Ctrl+R, Ctrl+Shift+I, etc.) for single-key shortcuts
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (e.code === 'KeyP') {
    if (e.repeat) return;
    e.preventDefault();
    isPlaying ? stopPlay() : startPlay();
    return;
  }

  if (isPlaying) {
    if (e.code === 'Escape') {
      if (e.repeat) return;
      stopPlay();
      return;
    }
    if (e.code === 'KeyR') {
      if (e.repeat) return;
      startPlay();
      return;
    }
    const action = mapKeyToAction(e.code);
    if (action) {
      e.preventDefault();
      heldActionKeys[action].add(e.code);
      engine.setKey(action, true);
    }
    return;
  }

  // Editor shortcuts
  if (activeTab === 'level') {
    if (e.code === 'Space') {
      e.preventDefault();
      levelEditor.setSpacePanning(true);
    } else if (e.code === 'KeyB') {
      levelEditor.setTool('paint');
      updateToolUI('paint');
    } else if (e.code === 'KeyR') {
      levelEditor.setTool('box');
      updateToolUI('box');
    } else if (e.code === 'KeyE') {
      levelEditor.setTool('erase');
      updateToolUI('erase');
    } else if (e.code === 'KeyI') {
      levelEditor.setTool('pick');
      updateToolUI('pick');
    }
  } else if (activeTab === 'art') {
    if (e.code === 'KeyB') {
      pixelEditor.setTool('pencil');
      updateArtToolUI('pencil');
    } else if (e.code === 'KeyE') {
      pixelEditor.setTool('eraser');
      updateArtToolUI('eraser');
    } else if (e.code === 'KeyG') {
      pixelEditor.setTool('bucket');
      updateArtToolUI('bucket');
    } else if (e.code === 'KeyI') {
      pixelEditor.setTool('pick');
      updateArtToolUI('pick');
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    levelEditor.setSpacePanning(false);
  }
  const action = mapKeyToAction(e.code);
  if (action && heldActionKeys[action].has(e.code)) {
    heldActionKeys[action].delete(e.code);
    if (heldActionKeys[action].size === 0) {
      engine.setKey(action, false);
    }
  }
});

// ===================== Main 60 FPS Loop =====================
let lastTime = performance.now();
let accumulator = 0;
const FIXED_DT = 1 / 60;

function tick(now) {
  const frameDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const elapsedSec = now / 1000;

  if (activeTab === 'level') {
    const viewW = stageContainer.clientWidth || 800;
    const viewH = stageContainer.clientHeight || 450;

    if (isPlaying) {
      if (!waitingForTapStart) {
        accumulator += frameDt;
        while (accumulator >= FIXED_DT) {
          engine.update(FIXED_DT);
          accumulator -= FIXED_DT;
        }
        engine.render(mainCtx, viewW, viewH, frameDt);
      } else {
        accumulator = 0;
        engine.render(mainCtx, viewW, viewH, 0);
      }
    } else {
      accumulator = 0;
      levelEditor.render(mainCtx, viewW, viewH, engine.getGhostTrail(), elapsedSec);
    }
  } else if (activeTab === 'art') {
    pixelEditor.renderPreview(elapsedSec);
  }

  requestAnimationFrame(tick);
}

// Initialize Studio
buildTilePalette();
buildThemePicker();
buildSpriteList();
buildFeelLab();
bindControls();
window.addEventListener('hashchange', checkSharedHashOnUrl);
checkSharedHashOnUrl();
requestAnimationFrame(tick);
