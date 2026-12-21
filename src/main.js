import {
  DEFAULT_ENEMY_CONFIG,
  MAX_ROOMS,
  TILE_SIZE,
  TILE_CATALOG,
  TILE_BY_ID,
  SPRITE_GROUPS,
  WORLD_THEMES,
  PHYSICS_PRESETS,
} from './constants.js';
import { SpriteRenderer } from './defaultSprites.js';
import { createBlankRoom } from './defaultLevels.js';
import { RetroAudio, createDefaultSounds } from './audio.js';
import {
  ProjectStore,
  createDefaultEnemyConfig,
  sanitizePlainText,
} from './project.js';
import { PlatformerEngine } from './engine.js';
import { LevelEditor } from './levelEditor.js';
import { PixelEditor } from './pixelEditor.js';
import { GamesModal } from './gamesModal.js';
import { CloudModal } from './cloudModal.js';
import { TouchGamepad, triggerHaptic, installNoSelectGuard } from './touchControls.js';
installNoSelectGuard();
import {
  encodeSharedGame,
  decodeSharedHash,
} from './shareCodec.js';
import { fetchPlayableCloudLevel } from './cloudLevels.js';
import { applyLevelKvOverrides, normalizeLevelCode } from './levelKv.js';
import { formatClearTime, recordVerifiedClear } from './clearCheck.js';
import { createFullscreenController } from './fullscreen.js';
import { GamepadController, getGamepadGlyphs } from './gamepadController.js';
import { StudioGamepadBuilder } from './studioGamepadBuilder.js';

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

// Phase 2 UI state
let inspectedContraption = null;
let pendingDeleteRoom = false;
let pendingDeleteRoomTimer = null;
let renamingRoomIndex = null;

// Memory-only Read-Only Shared Sandbox state (never writes to localStorage automatically)
let sharedPreviewProject = null;
let sharedSpriteRenderer = null;
let shareModalSlotId = null;

// Clear Check run state (Super Mario Maker style: must beat from Room 1 to publish)
let currentPlayStartedFromRoom0 = false;
let activeClearCheckKv = null;
let activeClearCheckRun = false;

// Track held physical key codes per logical action so releasing one alias doesn't cancel another
const heldActionKeys = {
  left: new Set(),
  right: new Set(),
  up: new Set(),
  down: new Set(),
  jump: new Set(),
  shoot: new Set(),
  dash: new Set(),
  spin: new Set(),
};

// DOM refs
const appShell = document.getElementById('app');
const mainCanvas = document.getElementById('main-canvas');
const mainCtx = mainCanvas.getContext('2d');
const stageContainer = document.getElementById('stage-container');
const levelSidebar = document.getElementById('level-sidebar');
const editorSubbar = document.getElementById('editor-subbar');
const roomSizeBar = document.getElementById('room-size-bar');
const contraptionBar = document.getElementById('contraption-bar');
const worldStrip = document.getElementById('world-strip');
const worldRoomTabs = document.getElementById('world-room-tabs');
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

function syncStudioFullscreenUI(active) {
  const playFsBtn = document.getElementById('btn-play-fullscreen');
  if (playFsBtn) {
    playFsBtn.classList.toggle('active', active);
    playFsBtn.setAttribute('aria-pressed', String(active));
    playFsBtn.textContent = active ? '✕ Exit Full' : '⛶ Fullscreen';
  }
  const hhFsBtn = document.getElementById('btn-handheld-fullscreen');
  if (hhFsBtn) {
    hhFsBtn.classList.toggle('active', active);
    hhFsBtn.setAttribute('aria-pressed', String(active));
    hhFsBtn.textContent = active ? '✕' : '⛶';
    hhFsBtn.title = active ? 'Exit Fullscreen' : 'Fullscreen';
  }
  requestAnimationFrame(() => resizeMainCanvas());
}

const studioFullscreen = createFullscreenController(appShell, {
  onChange: syncStudioFullscreenUI,
});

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
    const badgeEl = document.getElementById('overlay-badge');
    const clearStatusEl = document.getElementById('overlay-clear-status');
    const publishBtn = document.getElementById('btn-overlay-publish');

    badgeEl.textContent = activeClearCheckRun ? 'CLEAR CHECK PASSED!' : 'COURSE CLEAR!';
    document.getElementById('overlay-title').textContent = activeProj.title.toUpperCase();
    document.getElementById('overlay-stats').textContent =
      `Coins: ${coins}/${totalCoins}  ·  Time: ${time.toFixed(1)}s`;
    document.getElementById('btn-overlay-edit').textContent = sharedPreviewProject
      ? 'Back to My Studio'
      : '✎ Back to Editor';

    clearStatusEl.classList.add('hidden');
    clearStatusEl.classList.remove('clear-verified', 'clear-hint');
    publishBtn.classList.add('hidden');

    if (currentPlayStartedFromRoom0) {
      const kvToRecord = !sharedPreviewProject && Array.isArray(activeClearCheckKv) ? activeClearCheckKv : [];
      recordVerifiedClear(activeProj, {
        timeSec: time,
        coins,
        totalCoins,
        kvPairs: kvToRecord,
        source: 'studio',
      })
        .then((rec) => {
          if (!sharedPreviewProject) {
            clearStatusEl.textContent = `✓ Clear Check Verified (${formatClearTime(rec.clearTimeMs)}) — Ready to Publish!`;
            clearStatusEl.classList.add('clear-verified');
            clearStatusEl.classList.remove('hidden');
            publishBtn.classList.remove('hidden');
          }
        })
        .catch(() => {});
    } else if (!sharedPreviewProject) {
      clearStatusEl.textContent = 'Room tested! Start from Room 1 (or click Run Clear Check in Arcade) to verify for publishing.';
      clearStatusEl.classList.add('clear-hint');
      clearStatusEl.classList.remove('hidden');
    }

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
    if (studioGamepad && studioGamepad.connected) {
      studioGamepad.rumble(pattern);
    }
    triggerHaptic(pattern);
  },
});

const studioGamepadBar = document.getElementById('studio-gamepad-bar');
const gpStudioStatusEl = document.getElementById('gp-studio-status');
const gpPaletteOverlay = document.getElementById('gp-palette-overlay');
const gpPaletteTitleEl = document.getElementById('gp-palette-title');
const gpPaletteSelectedNameEl = document.getElementById('gp-palette-selected-name');
const gpPaletteTabsEl = document.getElementById('gp-palette-tabs');
const gpPaletteGridEl = document.getElementById('gp-palette-grid');
const gpStudioMenuOverlay = document.getElementById('gp-studio-menu');
const gpStudioMenuListEl = document.getElementById('gp-studio-menu-list');

const TOOL_LABELS = {
  paint: 'Paint',
  box: 'Box Fill',
  erase: 'Erase',
  pick: 'Pick Tile',
  link: 'Link Wire',
  pan: 'Pan',
};

let studioBuilder = null;
let studioGamepadVisible = false;

function isAnyStudioModalOpen() {
  const shareOpen = Boolean(shareModal && !shareModal.classList.contains('hidden'));
  const gamesEl = document.getElementById('games-modal');
  const arcadeEl = document.getElementById('arcade-modal');
  const gamesOpen = Boolean(gamesEl && !gamesEl.classList.contains('hidden'));
  const cloudOpen = Boolean(arcadeEl && !arcadeEl.classList.contains('hidden'));
  return shareOpen || gamesOpen || cloudOpen;
}

function syncStudioGamepadMode() {
  if (isPlaying) {
    const victoryOpen = !playOverlay.classList.contains('hidden');
    studioGamepad.setMode(victoryOpen ? 'menu' : 'game');
    return;
  }
  if (activeTab === 'level' && !isAnyStudioModalOpen()) {
    studioGamepad.setMode('editor');
  } else {
    studioGamepad.setMode('menu');
  }
}

function syncStudioGamepadGlyphs(glyphs = getGamepadGlyphs(studioGamepad.family)) {
  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  setText('gp-ed-paint', glyphs.confirm);
  setText('gp-ed-erase', glyphs.cancel);
  setText('gp-ed-palette', glyphs.palette);
  setText('gp-ed-tool', glyphs.tool);
  setText('gp-ed-tile', `${glyphs.tabPrev}/${glyphs.tabNext}`);
  setText('gp-ed-undo', `${glyphs.undo}/${glyphs.redo}`);
  setText('gp-ed-play', glyphs.pause);
  setText('gp-ed-menu', glyphs.menu);
  setText('gp-pal-tabs-hint', `${glyphs.tabPrev} / ${glyphs.tabNext}`);
  setText('gp-pal-confirm-hint', glyphs.confirm);
  setText('gp-pal-cancel-hint', glyphs.cancel);
  setText('gp-menu-confirm-hint', glyphs.confirm);
  setText('gp-menu-cancel-hint', glyphs.cancel);
}

function syncStudioGamepadBar() {
  if (!studioGamepadBar) return;
  const shouldShow = studioGamepadVisible && activeTab === 'level' && !isPlaying;
  studioGamepadBar.classList.toggle('hidden', !shouldShow);
  if (gpStudioStatusEl) {
    const toolLabel = TOOL_LABELS[levelEditor.tool] || 'Paint';
    const tileName = TILE_BY_ID[levelEditor.selectedTile]?.name || 'Tile';
    gpStudioStatusEl.textContent = `🎮 ${toolLabel} · ${tileName}`;
  }
}

function renderStudioGamepadOverlay(state) {
  if (!gpPaletteOverlay || !gpStudioMenuOverlay) return;
  gpPaletteOverlay.classList.toggle('hidden', state.overlay !== 'palette');
  gpStudioMenuOverlay.classList.toggle('hidden', state.overlay !== 'menu');

  if (state.overlay === 'palette' && state.paletteCategory) {
    if (gpPaletteTitleEl) gpPaletteTitleEl.textContent = state.paletteCategory.category;
    if (gpPaletteSelectedNameEl) {
      gpPaletteSelectedNameEl.textContent = state.focusedTile?.name || '';
    }

    if (gpPaletteTabsEl) {
      gpPaletteTabsEl.textContent = '';
      TILE_CATALOG.forEach((cat, idx) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'gp-palette-tab' + (idx === state.paletteCategoryIdx ? ' active' : '');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(idx === state.paletteCategoryIdx));
        tab.textContent = cat.category.split(' ')[0];
        tab.addEventListener('click', () => {
          if (!studioBuilder) return;
          studioBuilder.paletteCategoryIdx = idx;
          studioBuilder.paletteItemIdx = 0;
          renderStudioGamepadOverlay(studioBuilder.getOverlayState());
        });
        gpPaletteTabsEl.appendChild(tab);
      });
    }

    if (gpPaletteGridEl) {
      gpPaletteGridEl.textContent = '';
      state.paletteCategory.items.forEach((item, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isFocused = idx === state.paletteItemIdx;
        const isCurrent = item.id === levelEditor.selectedTile;
        btn.className = 'gp-tile-cell' + (isFocused ? ' focused' : '') + (isCurrent ? ' current' : '');
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(isFocused));

        const icon = document.createElement('canvas');
        icon.width = TILE_SIZE;
        icon.height = TILE_SIZE;
        const ictx = icon.getContext('2d');
        ictx.imageSmoothingEnabled = false;
        const spr = spriteRenderer.getCanvas(item.sprite);
        if (spr) ictx.drawImage(spr, 0, 0, TILE_SIZE, TILE_SIZE);

        const nameEl = document.createElement('span');
        nameEl.className = 'gp-tile-cell-name';
        nameEl.textContent = item.name;

        btn.appendChild(icon);
        btn.appendChild(nameEl);
        btn.addEventListener('click', () => {
          levelEditor.setSelectedTile(item.id);
          updateSelectedTileUI(item.id);
          if (levelEditor.tool === 'erase' || levelEditor.tool === 'pick' || levelEditor.tool === 'pan') {
            levelEditor.setTool('paint');
            updateToolUI('paint');
          }
          syncStudioGamepadBar();
          studioBuilder?.closeOverlay();
        });
        gpPaletteGridEl.appendChild(btn);
        if (isFocused) {
          btn.scrollIntoView({ block: 'nearest' });
        }
      });
    }
  } else if (state.overlay === 'menu' && gpStudioMenuListEl) {
    gpStudioMenuListEl.textContent = '';
    state.menuItems.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isFocused = idx === state.menuFocusIdx;
      btn.className = 'gp-menu-item' + (isFocused ? ' focused' : '');
      btn.setAttribute('role', 'menuitem');
      btn.textContent = item.label;
      btn.addEventListener('click', () => {
        studioBuilder?.closeOverlay();
        handleStudioQuickMenuAction(item.id);
      });
      gpStudioMenuListEl.appendChild(btn);
    });
  }
}

function handleStudioQuickMenuAction(actionId) {
  if (actionId === 'playtest') {
    startPlay();
  } else if (actionId === 'next-room') {
    const rooms = store.project.rooms || [];
    if (rooms.length > 1) {
      const nextIdx = (store.project.activeRoomIndex + 1) % rooms.length;
      store.switchRoom(nextIdx);
      levelEditor.focusOnSpawn();
      levelEditor.ensureGamepadCursor();
      showStatusToast(`Switched to ${store.getActiveRoom().name}`);
    } else {
      const res = store.addRoom();
      if (res?.ok !== false) {
        levelEditor.focusOnSpawn();
        levelEditor.ensureGamepadCursor();
        showStatusToast(`Created & switched to ${store.getActiveRoom().name}`);
      }
    }
  } else if (actionId === 'add-room') {
    document.getElementById('btn-room-add')?.click();
    levelEditor.ensureGamepadCursor();
  } else if (actionId === 'cycle-theme') {
    const themeIds = Object.keys(WORLD_THEMES);
    const curIdx = themeIds.indexOf(store.project.theme);
    const nextThemeId = themeIds[(curIdx + 1) % themeIds.length];
    store.pushHistory();
    store.project.theme = nextThemeId;
    store.notify('theme');
    syncThemeUI();
    showStatusToast(`Theme: ${WORLD_THEMES[nextThemeId].name}`);
  } else if (actionId === 'cycle-zoom') {
    studioBuilder?.cycleZoom();
  } else if (actionId === 'undo') {
    if (store.undo()) showStatusToast('Undid last change');
    else showStatusToast('Nothing to undo');
  } else if (actionId === 'redo') {
    if (store.redo()) showStatusToast('Redid change');
    else showStatusToast('Nothing to redo');
  } else if (actionId === 'open-player') {
    window.location.href = 'player.html';
  }
}

const studioGamepad = new GamepadController({
  onAction(action, isDown) {
    if (isPlaying && !waitingForTapStart) {
      engine.setKey(action, isDown);
    }
  },
  onNav(ev) {
    // Victory overlay during Studio Playtest
    if (isPlaying && !playOverlay.classList.contains('hidden')) {
      if (ev === 'confirm') {
        startPlay({ clearCheck: activeClearCheckRun, clearCheckKv: activeClearCheckKv });
        return;
      }
      if (ev === 'cancel' || ev === 'pause') {
        stopPlay();
        return;
      }
    }
    if (ev === 'pause') {
      if (isPlaying) stopPlay();
      else startPlay();
    } else if (ev === 'restart' && isPlaying) {
      startPlay({ clearCheck: activeClearCheckRun, clearCheckKv: activeClearCheckKv });
    }
  },
  onEditorPoll(snap, nowMs, dtMs) {
    if (activeTab !== 'level' || isPlaying || isAnyStudioModalOpen()) return;
    studioBuilder?.poll(snap, nowMs, dtMs);
  },
  onAnyInput({ glyphs }) {
    if (!studioGamepadVisible) {
      studioGamepadVisible = true;
      syncStudioGamepadGlyphs(glyphs);
      syncStudioGamepadBar();
    }
  },
  onConnectionChange({ connected, glyphs }) {
    studioGamepadVisible = connected;
    syncStudioGamepadGlyphs(glyphs);
    syncStudioGamepadBar();
    if (connected) {
      syncStudioGamepadMode();
      if (!isPlaying && activeTab === 'level') {
        levelEditor.ensureGamepadCursor();
      }
      showStatusToast(`🎮 ${glyphs.name} ready! D-Pad/Stick to build · ${glyphs.palette} Palette · ${glyphs.pause} Playtest.`);
    } else {
      studioBuilder?.closeOverlay();
      studioBuilder?.resetButtons();
      levelEditor.hideGamepadCursor();
    }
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
  onInspectContraption(item) {
    syncContraptionBar(item);
  },
  onToast(msg) {
    showStatusToast(msg);
  },
});

studioBuilder = new StudioGamepadBuilder({
  levelEditor,
  onSelectTile(tileId) {
    updateSelectedTileUI(tileId);
  },
  onSelectTool(tool) {
    updateToolUI(tool);
    showStatusToast(`Tool: ${TOOL_LABELS[tool] || tool}`);
  },
  onTogglePlaytest() {
    if (isPlaying) stopPlay();
    else startPlay();
  },
  onUndo() {
    if (store.undo()) showStatusToast('Undid last change');
  },
  onRedo() {
    if (store.redo()) showStatusToast('Redid change');
  },
  onCycleZoom(z) {
    updateZoomReadout(z);
    showStatusToast(`Zoom ${z.toFixed(1)}×`);
  },
  onMenuAction(actionId) {
    handleStudioQuickMenuAction(actionId);
  },
  onOverlayChange(state) {
    renderStudioGamepadOverlay(state);
  },
  onRumble(pattern) {
    studioGamepad.rumble(pattern);
  },
});
syncStudioGamepadMode();

// Pixel Art Editor
const pixelEditor = new PixelEditor({
  canvas: document.getElementById('pixel-canvas'),
  previewCanvas: document.getElementById('art-preview-canvas'),
  store,
  spriteRenderer,
  onSpriteUpdated(changedKey) {
    refreshTilePaletteThumbnails(changedKey);
    refreshSpriteListThumbnails(changedKey);
    refreshEnemyDesignerIcons(changedKey);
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

// Cloud Arcade & Level Key-Value Modal
const cloudModal = new CloudModal({
  store,
  onBeforeOpen() {
    if (sharedPreviewProject) exitSharedPreview({ silent: true });
    if (isPlaying) stopPlay();
    releaseAllInputs();
  },
  onPlayCloudProject(loaded) {
    enterSharedPreview(loaded.project);
    const kvNote = loaded.appliedOverrides.length
      ? ` (live KV: ${loaded.appliedOverrides.join(', ')})`
      : '';
    showStatusToast(`Playing ${loaded.record.code}: "${loaded.project.title}"${kvNote}`);
  },
  onCloneCloudProject(loaded) {
    const res = store.addSharedProject(loaded.project);
    if (!res.ok) {
      showStatusToast(res.error);
      return;
    }
    showStatusToast(`Cloned "${res.slot.project.title}" (${loaded.record.code}) to My Games!`);
  },
  onStartClearCheck(kvPairs) {
    startPlay({ clearCheck: true, clearCheckKv: kvPairs });
    showStatusToast('Clear Check started from Room 1 — reach the Goal Portal to unlock publishing!');
  },
  onToast(msg) {
    showStatusToast(msg);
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
  } else {
    studioBuilder?.closeOverlay();
    studioBuilder?.resetButtons();
    if (tab === 'art') {
      pixelEditor.render();
    } else if (tab === 'feel') {
      syncFeelLabUI();
    } else if (tab === 'sound') {
      renderSoundCards();
    }
  }
  syncStudioGamepadMode();
  syncStudioGamepadBar();
}

function startPlay({ pauseForTapStart = false, clearCheck = false, clearCheckKv = null } = {}) {
  if (activeTab !== 'level') {
    switchTab('level');
  }
  studioBuilder?.closeOverlay();
  studioBuilder?.resetButtons();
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
  activeClearCheckRun = Boolean(clearCheck && !sharedPreviewProject);
  activeClearCheckKv = activeClearCheckRun && Array.isArray(clearCheckKv) ? clearCheckKv : null;
  appShell.classList.add('handheld-playing');

  playOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  levelEditor.clearLinkSelection();
  contraptionBar.classList.add('hidden');
  roomSizeBar.classList.add('hidden');
  const sizeBtn = document.getElementById('btn-room-size');
  if (sizeBtn) sizeBtn.setAttribute('aria-expanded', 'false');
  worldStrip.classList.add('hidden');
  levelSidebar.classList.add('collapsed');
  editorSubbar.classList.add('hidden');
  playSubbar.classList.remove('hidden');
  mainCanvas.classList.add('playing-cursor');
  mainCanvas.classList.remove('pan-cursor', 'link-cursor');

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

  let projectToPlay = sharedPreviewProject || store.project;
  if (activeClearCheckRun && activeClearCheckKv && activeClearCheckKv.length > 0) {
    projectToPlay = applyLevelKvOverrides(projectToPlay, activeClearCheckKv).project;
  }
  const forcedStartRoom = sharedPreviewProject || activeClearCheckRun ? 0 : null;
  const effectiveStartRoom = forcedStartRoom !== null ? forcedStartRoom : Number(projectToPlay.activeRoomIndex) || 0;
  currentPlayStartedFromRoom0 = effectiveStartRoom === 0;

  engine.start(projectToPlay, forcedStartRoom);
  syncStudioGamepadMode();
  syncStudioGamepadBar();
  resizeMainCanvas();
}

function stopPlay() {
  if (sharedPreviewProject) {
    exitSharedPreview();
    return;
  }
  isPlaying = false;
  waitingForTapStart = false;
  currentPlayStartedFromRoom0 = false;
  activeClearCheckRun = false;
  activeClearCheckKv = null;
  releaseWakeLock();
  studioFullscreen.exit();
  studioBuilder?.resetButtons();
  appShell.classList.remove('handheld-playing');

  engine.stop();
  engine.spriteRenderer = spriteRenderer;
  releaseAllInputs();
  tapStartOverlay.classList.add('hidden');
  playOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  levelSidebar.classList.remove('collapsed');
  editorSubbar.classList.remove('hidden');
  worldStrip.classList.remove('hidden');
  playSubbar.classList.add('hidden');
  mainCanvas.classList.remove('playing-cursor');
  levelEditor.updateCursor();
  if (studioGamepad.connected) {
    levelEditor.ensureGamepadCursor();
  }

  playBtn.classList.remove('playing');
  playBtnIcon.textContent = '▶';
  playBtnLabel.textContent = 'PLAY';

  syncTopbarPlayDisabledState();
  syncStudioGamepadMode();
  syncStudioGamepadBar();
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

    const parts = [];
    if (stats.roomCount > 1) {
      parts.push(`${stats.roomCount} rooms`);
    }
    parts.push(`${fullUrl.length.toLocaleString()} chars`);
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
  if (cloudModal.isOpen()) cloudModal.close();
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
  studioFullscreen.exit();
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
  worldStrip.classList.remove('hidden');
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
  if (hash.startsWith('#play=')) {
    try {
      const { project } = await decodeSharedHash(hash);
      enterSharedPreview(project);
    } catch (err) {
      clearShareHashFromUrl();
      showStatusToast(err?.message || 'That shared game link was invalid — opened your studio instead.');
    }
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const codeParam = normalizeLevelCode(params.get('code') || '');
  if (codeParam) {
    try {
      showStatusToast(`Loading Arcade level ${codeParam}...`);
      const loaded = await fetchPlayableCloudLevel(codeParam);
      enterSharedPreview(loaded.project);
    } catch (err) {
      showStatusToast(err?.message || `Could not load Arcade level "${codeParam}".`);
    }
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
        if (
          levelEditor.tool === 'erase' ||
          levelEditor.tool === 'pan' ||
          levelEditor.tool === 'pick' ||
          levelEditor.tool === 'link'
        ) {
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
  syncStudioGamepadBar();
}

function updateToolUI(tool) {
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    const active = btn.dataset.tool === tool;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  syncStudioGamepadBar();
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

  const toggles = ['stomp', 'cape', 'blaster', 'doubleJump', 'wallJump', 'airDash'];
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

  for (const k of ['stomp', 'cape', 'blaster', 'doubleJump', 'wallJump', 'airDash']) {
    const el = document.getElementById(`toggle-${k}`);
    if (el) el.checked = !!phys[k];
  }

  const matchedId = detectMatchingPresetId(phys);
  document.querySelectorAll('.preset-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.presetId === matchedId);
  });
  syncEnemyDesignerUI();
}

// ===================== Phase 2: Enemy & Boss Designer =====================
const enemyDesignerCanvases = new Map(); // enemyKey -> { canvas, spriteKey }
const enemyDesignerRefs = new Map(); // enemyKey -> { hpSlider, hpVal, spdSlider, spdVal, stompBtn, blastBtn }

const ENEMY_ROLE_HINTS = {
  walker: 'Patrols & bounces off walls',
  edge: 'Patrols ledges without falling',
  hopper: 'Leaps toward the hero',
  flyer: 'Hovers in wave patterns',
  chaser: 'Swoops in when hero gets close',
  turret: 'Fires plasma bolts on a timer',
  boss: 'Giant 2× arena boss with Health Bar',
};

function buildEnemyDesigner() {
  const container = document.getElementById('enemy-designer-list');
  if (!container) return;
  container.textContent = '';
  enemyDesignerCanvases.clear();
  enemyDesignerRefs.clear();

  for (const [key, def] of Object.entries(DEFAULT_ENEMY_CONFIG)) {
    const cfg = store.project.enemyConfig[key] || { ...def };
    const isBoss = key === 'boss';
    const isTurret = key === 'turret';

    const card = document.createElement('div');
    card.className = 'enemy-card' + (isBoss ? ' boss-card' : '');

    // Header: Sprite icon + title + hint
    const head = document.createElement('div');
    head.className = 'enemy-card-head';

    const icon = document.createElement('canvas');
    icon.width = 16;
    icon.height = 16;
    icon.className = 'enemy-card-icon';
    enemyDesignerCanvases.set(key, { canvas: icon, spriteKey: def.sprite });
    head.appendChild(icon);

    const headText = document.createElement('div');
    const titleEl = document.createElement('div');
    titleEl.className = 'enemy-card-title';
    titleEl.textContent = def.label;
    const subEl = document.createElement('div');
    subEl.className = 'enemy-card-sub';
    subEl.textContent = ENEMY_ROLE_HINTS[key] || '';
    headText.appendChild(titleEl);
    headText.appendChild(subEl);
    head.appendChild(headText);
    card.appendChild(head);

    // HP Slider
    const hpRow = document.createElement('label');
    hpRow.className = 'slider-row';
    const hpMeta = document.createElement('div');
    hpMeta.className = 'slider-meta';
    const hpLabel = document.createElement('span');
    hpLabel.textContent = 'Health (HP)';
    const hpVal = document.createElement('span');
    hpVal.className = 'mono-readout';
    hpVal.textContent = `${cfg.hp} HP`;
    hpMeta.appendChild(hpLabel);
    hpMeta.appendChild(hpVal);

    const hpSlider = document.createElement('input');
    hpSlider.type = 'range';
    hpSlider.min = '1';
    hpSlider.max = isBoss ? '15' : '8';
    hpSlider.step = '1';
    hpSlider.value = String(cfg.hp);

    let hpPushed = false;
    hpSlider.addEventListener('input', () => {
      const cur = store.project.enemyConfig[key];
      const next = Number(hpSlider.value);
      if (!cur || cur.hp === next) return;
      if (!hpPushed) {
        store.pushHistory();
        hpPushed = true;
      }
      cur.hp = next;
      hpVal.textContent = `${next} HP`;
      store.saveAutosave();
      syncTopbarPlayDisabledState();
    });
    hpSlider.addEventListener('change', () => {
      if (hpPushed) {
        hpPushed = false;
        store.notify('enemy-config');
      }
    });
    hpRow.appendChild(hpMeta);
    hpRow.appendChild(hpSlider);
    card.appendChild(hpRow);

    // Speed Slider
    const spdRow = document.createElement('label');
    spdRow.className = 'slider-row';
    const spdMeta = document.createElement('div');
    spdMeta.className = 'slider-meta';
    const spdLabel = document.createElement('span');
    spdLabel.textContent = isTurret ? 'Speed (Fixed)' : 'Move Speed';
    const spdVal = document.createElement('span');
    spdVal.className = 'mono-readout';
    spdVal.textContent = isTurret ? 'Turret' : String(cfg.speed);
    spdMeta.appendChild(spdLabel);
    spdMeta.appendChild(spdVal);

    const spdSlider = document.createElement('input');
    spdSlider.type = 'range';
    spdSlider.min = isTurret ? '0' : '16';
    spdSlider.max = '140';
    spdSlider.step = '4';
    spdSlider.value = String(cfg.speed);
    if (isTurret) spdSlider.disabled = true;

    let spdPushed = false;
    spdSlider.addEventListener('input', () => {
      if (isTurret) return;
      const cur = store.project.enemyConfig[key];
      const next = Number(spdSlider.value);
      if (!cur || cur.speed === next) return;
      if (!spdPushed) {
        store.pushHistory();
        spdPushed = true;
      }
      cur.speed = next;
      spdVal.textContent = String(next);
      store.saveAutosave();
      syncTopbarPlayDisabledState();
    });
    spdSlider.addEventListener('change', () => {
      if (spdPushed) {
        spdPushed = false;
        store.notify('enemy-config');
      }
    });
    spdRow.appendChild(spdMeta);
    spdRow.appendChild(spdSlider);
    card.appendChild(spdRow);

    // Vulnerability Toggles
    const togglesRow = document.createElement('div');
    togglesRow.className = 'enemy-card-toggles';

    const stompBtn = document.createElement('button');
    stompBtn.type = 'button';
    stompBtn.className = 'enemy-chip-toggle' + (cfg.stompable ? ' active' : '');
    stompBtn.setAttribute('aria-pressed', String(!!cfg.stompable));
    stompBtn.textContent = cfg.stompable ? '✓ Stompable' : '✕ Armored Top';
    stompBtn.addEventListener('click', () => {
      const cur = store.project.enemyConfig[key];
      if (!cur) return;
      store.pushHistory();
      cur.stompable = !cur.stompable;
      store.notify('enemy-config');
      syncEnemyDesignerUI();
    });

    const blastBtn = document.createElement('button');
    blastBtn.type = 'button';
    blastBtn.className = 'enemy-chip-toggle' + (cfg.blastable ? ' active' : '');
    blastBtn.setAttribute('aria-pressed', String(!!cfg.blastable));
    blastBtn.textContent = cfg.blastable ? '✓ Blastable' : '✕ Blast-Proof';
    blastBtn.addEventListener('click', () => {
      const cur = store.project.enemyConfig[key];
      if (!cur) return;
      store.pushHistory();
      cur.blastable = !cur.blastable;
      store.notify('enemy-config');
      syncEnemyDesignerUI();
    });

    togglesRow.appendChild(stompBtn);
    togglesRow.appendChild(blastBtn);
    card.appendChild(togglesRow);

    enemyDesignerRefs.set(key, { hpSlider, hpVal, spdSlider, spdVal, stompBtn, blastBtn, isTurret });
    container.appendChild(card);
  }

  refreshEnemyDesignerIcons();
  syncEnemyDesignerUI();
}

function refreshEnemyDesignerIcons(onlySpriteKey = null) {
  for (const { canvas, spriteKey } of enemyDesignerCanvases.values()) {
    if (onlySpriteKey && spriteKey !== onlySpriteKey) continue;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 16, 16);
    const spr = spriteRenderer.getCanvas(spriteKey);
    if (spr) ctx.drawImage(spr, 0, 0);
  }
}

function syncEnemyDesignerUI() {
  const all = store.project.enemyConfig || {};
  for (const [key, refs] of enemyDesignerRefs.entries()) {
    const cfg = all[key] || DEFAULT_ENEMY_CONFIG[key];
    if (!cfg) continue;
    refs.hpSlider.value = String(cfg.hp);
    refs.hpVal.textContent = `${cfg.hp} HP`;
    refs.spdSlider.value = String(cfg.speed);
    refs.spdVal.textContent = refs.isTurret ? 'Turret' : String(cfg.speed);
    refs.stompBtn.classList.toggle('active', !!cfg.stompable);
    refs.stompBtn.setAttribute('aria-pressed', String(!!cfg.stompable));
    refs.stompBtn.textContent = cfg.stompable ? '✓ Stompable' : '✕ Armored Top';
    refs.blastBtn.classList.toggle('active', !!cfg.blastable);
    refs.blastBtn.setAttribute('aria-pressed', String(!!cfg.blastable));
    refs.blastBtn.textContent = cfg.blastable ? '✓ Blastable' : '✕ Blast-Proof';
  }
}

// ===================== Phase 2: Contraption Inspector Bar =====================
function syncContraptionBar(item) {
  inspectedContraption = item;
  if (!item || isPlaying) {
    contraptionBar.classList.add('hidden');
    requestAnimationFrame(resizeMainCanvas);
    return;
  }

  const room = store.getActiveRoom();
  const contraptions = room.contraptions;
  const badge = document.getElementById('contraption-badge');
  const hint = document.getElementById('contraption-hint');

  const signGroup = document.getElementById('inspect-sign-group');
  const warpGroup = document.getElementById('inspect-warp-group');
  const platGroup = document.getElementById('inspect-platform-group');
  const switchGroup = document.getElementById('inspect-switch-group');

  signGroup.classList.add('hidden');
  warpGroup.classList.add('hidden');
  platGroup.classList.add('hidden');
  switchGroup.classList.add('hidden');

  if (item.type === 'sign') {
    badge.textContent = 'SIGNPOST';
    hint.textContent = `At (${item.c}, ${item.r})`;
    const inp = document.getElementById('inspect-sign-input');
    inp.value = contraptions.signs[item.key] || '';
    signGroup.classList.remove('hidden');
    requestAnimationFrame(() => inp.focus());
  } else if (item.type === 'warp') {
    badge.textContent = 'WARP DOOR';
    hint.textContent = `At (${item.c}, ${item.r})`;
    const sel = document.getElementById('inspect-warp-room');
    sel.textContent = '';
    store.project.rooms.forEach((rm, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = `${idx + 1}. ${rm.name}`;
      sel.appendChild(opt);
    });
    const curTarget = contraptions.warps[item.key]?.targetRoom ?? 0;
    sel.value = String(Math.max(0, Math.min(store.project.rooms.length - 1, curTarget)));
    warpGroup.classList.remove('hidden');
  } else if (item.type === 'platform') {
    const cfg = contraptions.platforms[item.key] || { endC: item.c + 4, endR: item.r, speed: 48 };
    badge.textContent = 'MOVING PLATFORM';
    hint.textContent = `Tap any tile on the map to set endpoint (currently ${cfg.endC}, ${cfg.endR})`;
    const slider = document.getElementById('inspect-plat-speed');
    const valEl = document.getElementById('inspect-plat-speed-val');
    slider.value = String(cfg.speed);
    valEl.textContent = String(cfg.speed);
    platGroup.classList.remove('hidden');
  } else if (item.type === 'switch') {
    const wireCount = (contraptions.wires || []).filter((w) => w.from === item.key).length;
    badge.textContent = 'FLOOR SWITCH';
    hint.textContent = 'Tap any Blast Gate or Moving Platform on the map to wire/unwire it';
    document.getElementById('inspect-switch-count').textContent =
      `${wireCount} wire${wireCount === 1 ? '' : 's'}`;
    document.getElementById('btn-inspect-clear-wires').disabled = wireCount === 0;
    switchGroup.classList.remove('hidden');
  }

  contraptionBar.classList.remove('hidden');
  requestAnimationFrame(resizeMainCanvas);
}

// ===================== Phase 2: Multi-Room World Strip =====================
function renderWorldStrip() {
  if (!worldRoomTabs) return;
  const rooms = store.project.rooms || [];
  const activeIdx = store.project.activeRoomIndex || 0;
  worldRoomTabs.textContent = '';

  rooms.forEach((rm, idx) => {
    if (renamingRoomIndex === idx) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'room-rename-input';
      inp.maxLength = 24;
      inp.value = rm.name;
      inp.setAttribute('aria-label', 'Rename room');

      let done = false;
      const commit = () => {
        if (done) return;
        done = true;
        renamingRoomIndex = null;
        store.renameRoom(idx, inp.value);
        renderWorldStrip();
      };
      const cancel = () => {
        if (done) return;
        done = true;
        renamingRoomIndex = null;
        renderWorldStrip();
      };

      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') commit();
        else if (e.key === 'Escape') cancel();
      });
      inp.addEventListener('blur', commit);
      worldRoomTabs.appendChild(inp);
      requestAnimationFrame(() => {
        inp.focus();
        inp.select();
      });
      return;
    }

    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'room-tab' + (idx === activeIdx ? ' active' : '');
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(idx === activeIdx));
    tab.title = `Switch to ${rm.name}`;

    const dot = document.createElement('span');
    dot.className = 'room-tab-dot';
    const themeInfo = WORLD_THEMES[rm.theme] || WORLD_THEMES.overworld;
    dot.style.background = themeInfo.swatch;

    const label = document.createElement('span');
    label.textContent = rm.name;

    tab.appendChild(dot);
    tab.appendChild(label);

    tab.addEventListener('click', () => {
      pendingDeleteRoom = false;
      clearTimeout(pendingDeleteRoomTimer);
      if (idx !== store.project.activeRoomIndex) {
        store.switchRoom(idx);
      }
    });
    worldRoomTabs.appendChild(tab);
  });

  const addBtn = document.getElementById('btn-room-add');
  const dupBtn = document.getElementById('btn-room-dup');
  const delBtn = document.getElementById('btn-room-delete');
  if (addBtn) addBtn.disabled = rooms.length >= MAX_ROOMS;
  if (dupBtn) dupBtn.disabled = rooms.length >= MAX_ROOMS;
  if (delBtn) {
    delBtn.disabled = rooms.length <= 1;
    delBtn.classList.toggle('danger-confirm', pendingDeleteRoom);
    delBtn.textContent = pendingDeleteRoom ? 'Sure?' : '✕';
    delBtn.title = pendingDeleteRoom ? 'Click again to delete this room' : 'Delete active room';
  }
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
  const restartCurrentPlay = () =>
    startPlay({ clearCheck: activeClearCheckRun, clearCheckKv: activeClearCheckKv });

  playBtn.addEventListener('click', () => (isPlaying ? stopPlay() : startPlay()));
  document.getElementById('btn-feel-play').addEventListener('click', () => startPlay());
  document.getElementById('btn-art-play-preview').addEventListener('click', () => startPlay());
  document.getElementById('btn-overlay-replay').addEventListener('click', restartCurrentPlay);
  document.getElementById('btn-overlay-publish').addEventListener('click', () => {
    stopPlay();
    cloudModal.open('publish');
  });
  document.getElementById('btn-overlay-edit').addEventListener('click', stopPlay);
  document.getElementById('btn-play-restart').addEventListener('click', restartCurrentPlay);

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

  function syncRoomSizeUI() {
    const room = store.getActiveRoom();
    if (!room) return;
    const readout = document.getElementById('room-size-readout');
    const colsInp = document.getElementById('input-room-cols');
    const rowsInp = document.getElementById('input-room-rows');
    if (readout) readout.textContent = `${room.cols}×${room.rows}`;
    if (colsInp) colsInp.value = String(room.cols);
    if (rowsInp) rowsInp.value = String(room.rows);
  }

  function setRoomSizeBarOpen(open) {
    roomSizeBar.classList.toggle('hidden', !open);
    const btn = document.getElementById('btn-room-size');
    if (btn) {
      btn.setAttribute('aria-expanded', String(open));
      btn.classList.toggle('active', open);
    }
    if (open) syncRoomSizeUI();
    requestAnimationFrame(resizeMainCanvas);
  }

  store.onChange((_, reason) => {
    syncTopbarPlayDisabledState();
    gamesModal.syncCountBadge();
    if (reason === 'history' || reason === 'import' || reason === 'template' || reason === 'switch') {
      titleInput.value = store.project.title;
      spriteRenderer.rebuildAll(store.project.sprites);
      refreshTilePaletteThumbnails();
      refreshSpriteListThumbnails();
      refreshEnemyDesignerIcons();
      syncThemeUI();
      syncFeelLabUI();
      renderWorldStrip();
      syncRoomSizeUI();
      levelEditor.clearLinkSelection();
      pixelEditor.render();
      if (activeTab === 'sound') renderSoundCards();
    } else if (reason === 'title') {
      titleInput.value = store.project.title;
    } else if (reason === 'room-switch') {
      syncThemeUI();
      renderWorldStrip();
      syncRoomSizeUI();
      levelEditor.clearLinkSelection();
      engine.clearGhostTrail();
      levelEditor.focusOnSpawn();
    } else if (reason === 'room-resize') {
      syncRoomSizeUI();
      levelEditor.clearLinkSelection();
      levelEditor.clampCamera();
    } else if (reason === 'room-meta' || reason === 'theme') {
      renderWorldStrip();
    } else if (reason === 'enemy-config') {
      syncEnemyDesignerUI();
    }
    if (reason === 'import' || reason === 'template' || reason === 'switch') {
      engine.clearGhostTrail();
      levelEditor.focusOnSpawn();
    }
    if (store.lastStorageError) {
      showStatusToast('Browser storage full — export & delete old games to keep saving.');
    }
  });
  syncTopbarPlayDisabledState();
  syncRoomSizeUI();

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

  document.getElementById('btn-room-size').addEventListener('click', () => {
    const isHidden = roomSizeBar.classList.contains('hidden');
    setRoomSizeBarOpen(isHidden);
  });
  document.getElementById('btn-room-size-close').addEventListener('click', () => {
    setRoomSizeBarOpen(false);
  });

  // Quick Expand & Room Size Preset controls
  const applyRoomResize = (nextCols, nextRows, opts = {}) => {
    const res = store.resizeActiveRoom(nextCols, nextRows, opts);
    if (!res.ok) {
      if (res.unchanged) showStatusToast('Room is already that size (max 320×64).');
      else if (res.error) showStatusToast(res.error);
      return;
    }
    if (res.rowOffset) {
      levelEditor.camY += res.rowOffset * TILE_SIZE * levelEditor.zoom;
      levelEditor.clampCamera();
    }
    showStatusToast(`Room resized to ${res.cols}×${res.rows} (Ctrl+Z to undo)`);
  };

  document.getElementById('btn-expand-right').addEventListener('click', () => {
    const room = store.getActiveRoom();
    applyRoomResize(room.cols + 24, room.rows, { verticalAnchor: 'bottom', extendFloor: true });
  });
  document.getElementById('btn-expand-sky').addEventListener('click', () => {
    const room = store.getActiveRoom();
    applyRoomResize(room.cols, room.rows + 12, { verticalAnchor: 'bottom' });
  });
  document.getElementById('btn-expand-cave').addEventListener('click', () => {
    const room = store.getActiveRoom();
    applyRoomResize(room.cols, room.rows + 12, { verticalAnchor: 'top' });
  });

  const sizePresetSel = document.getElementById('room-size-preset');
  sizePresetSel.addEventListener('change', () => {
    const val = sizePresetSel.value;
    if (!val) return;
    const [w, h] = val.split('x').map(Number);
    sizePresetSel.value = '';
    if (w && h) {
      applyRoomResize(w, h, { verticalAnchor: 'bottom', extendFloor: true });
    }
  });

  const applyCustomSize = () => {
    const w = Number(document.getElementById('input-room-cols').value);
    const h = Number(document.getElementById('input-room-rows').value);
    applyRoomResize(w, h, { verticalAnchor: 'bottom', extendFloor: true });
  };
  document.getElementById('btn-room-size-apply').addEventListener('click', applyCustomSize);
  ['input-room-cols', 'input-room-rows'].forEach((id) => {
    document.getElementById(id).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyCustomSize();
      }
    });
  });

  document.getElementById('btn-toggle-grid').addEventListener('click', (e) => {
    levelEditor.showGrid = !levelEditor.showGrid;
    e.currentTarget.classList.toggle('active', levelEditor.showGrid);
    e.currentTarget.setAttribute('aria-pressed', String(levelEditor.showGrid));
  });
  document.getElementById('btn-toggle-minimap').addEventListener('click', (e) => {
    levelEditor.showMiniMap = !levelEditor.showMiniMap;
    e.currentTarget.classList.toggle('active', levelEditor.showMiniMap);
    e.currentTarget.setAttribute('aria-pressed', String(levelEditor.showMiniMap));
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

  // Starter templates & reset active room floor (preserving current room size!)
  document.getElementById('btn-load-template').addEventListener('click', () => {
    const tplId = document.getElementById('template-select').value;
    store.loadTemplate(tplId);
    showStatusToast(`Loaded "${store.project.title}"!`);
  });
  document.getElementById('btn-clear-level').addEventListener('click', () => {
    store.pushHistory();
    const room = store.getActiveRoom();
    const blankRoom = createBlankRoom(room.name, room.theme, room.cols, room.rows);
    room.grid = blankRoom.grid;
    room.cols = blankRoom.cols;
    room.rows = blankRoom.rows;
    room.contraptions = blankRoom.contraptions;
    store.notify('room-switch');
    showStatusToast(`Reset "${room.name}" to clean floor (Ctrl+Z to undo)`);
  });

  // Phase 2: Contraption Inspector controls
  const signInput = document.getElementById('inspect-sign-input');
  const saveSignMessage = () => {
    if (!inspectedContraption || inspectedContraption.type !== 'sign') return;
    const room = store.getActiveRoom();
    const cleaned = sanitizePlainText(signInput.value, 80, '');
    if ((room.contraptions.signs[inspectedContraption.key] || '') === cleaned) return;
    store.pushHistory();
    if (cleaned) {
      room.contraptions.signs[inspectedContraption.key] = cleaned;
    } else {
      delete room.contraptions.signs[inspectedContraption.key];
    }
    store.notify('level-edit');
    showStatusToast(cleaned ? 'Saved sign message!' : 'Cleared sign text');
  };
  document.getElementById('btn-inspect-sign-save').addEventListener('click', saveSignMessage);
  signInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveSignMessage();
      levelEditor.clearLinkSelection();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      levelEditor.clearLinkSelection();
    }
  });

  document.getElementById('inspect-warp-room').addEventListener('change', (e) => {
    if (!inspectedContraption || inspectedContraption.type !== 'warp') return;
    const room = store.getActiveRoom();
    const targetRoom = Math.max(0, Math.min(store.project.rooms.length - 1, Number(e.target.value) || 0));
    store.pushHistory();
    room.contraptions.warps[inspectedContraption.key] = { targetRoom };
    store.notify('level-edit');
    const destName = store.project.rooms[targetRoom]?.name || `Room ${targetRoom + 1}`;
    showStatusToast(`Warp Door linked to "${destName}"!`);
  });

  const platSpeedSlider = document.getElementById('inspect-plat-speed');
  const platSpeedVal = document.getElementById('inspect-plat-speed-val');
  let platSpeedPushed = false;
  platSpeedSlider.addEventListener('input', () => {
    if (!inspectedContraption || inspectedContraption.type !== 'platform') return;
    const room = store.getActiveRoom();
    const cfg = room.contraptions.platforms[inspectedContraption.key];
    if (!cfg) return;
    const next = Number(platSpeedSlider.value);
    if (cfg.speed === next) return;
    if (!platSpeedPushed) {
      store.pushHistory();
      platSpeedPushed = true;
    }
    cfg.speed = next;
    platSpeedVal.textContent = String(next);
    store.saveAutosave();
    syncTopbarPlayDisabledState();
  });
  platSpeedSlider.addEventListener('change', () => {
    if (platSpeedPushed) {
      platSpeedPushed = false;
      store.notify('level-edit');
    }
  });

  document.getElementById('btn-inspect-clear-wires').addEventListener('click', () => {
    if (!inspectedContraption || inspectedContraption.type !== 'switch') return;
    const room = store.getActiveRoom();
    const before = room.contraptions.wires.length;
    if (before === 0) return;
    store.pushHistory();
    room.contraptions.wires = room.contraptions.wires.filter((w) => w.from !== inspectedContraption.key);
    store.notify('level-edit');
    syncContraptionBar(inspectedContraption);
    showStatusToast('Cleared wires from switch');
  });

  document.getElementById('btn-inspect-close').addEventListener('click', () => {
    levelEditor.clearLinkSelection();
  });

  // Phase 2: Multi-Room World Strip controls
  document.getElementById('btn-room-add').addEventListener('click', () => {
    pendingDeleteRoom = false;
    const res = store.addRoom();
    if (!res.ok) {
      showStatusToast(res.error);
      return;
    }
    showStatusToast(`Added "${res.room.name}" — place a Warp Door to link rooms!`);
  });

  document.getElementById('btn-room-dup').addEventListener('click', () => {
    pendingDeleteRoom = false;
    const res = store.duplicateRoom(store.project.activeRoomIndex);
    if (!res.ok) {
      showStatusToast(res.error);
      return;
    }
    showStatusToast(`Duplicated room as "${res.room.name}"!`);
  });

  document.getElementById('btn-room-rename').addEventListener('click', () => {
    pendingDeleteRoom = false;
    renamingRoomIndex = store.project.activeRoomIndex;
    renderWorldStrip();
  });

  document.getElementById('btn-room-delete').addEventListener('click', () => {
    if (store.project.rooms.length <= 1) return;
    if (pendingDeleteRoom) {
      clearTimeout(pendingDeleteRoomTimer);
      pendingDeleteRoom = false;
      const oldName = store.getActiveRoom().name;
      const res = store.deleteRoom(store.project.activeRoomIndex);
      if (res.ok) showStatusToast(`Deleted room "${oldName}" (Ctrl+Z to undo)`);
    } else {
      pendingDeleteRoom = true;
      clearTimeout(pendingDeleteRoomTimer);
      pendingDeleteRoomTimer = setTimeout(() => {
        pendingDeleteRoom = false;
        renderWorldStrip();
      }, 3000);
      renderWorldStrip();
    }
  });

  // Phase 2: Enemy Designer reset
  document.getElementById('btn-reset-enemies').addEventListener('click', () => {
    store.pushHistory();
    store.project.enemyConfig = createDefaultEnemyConfig();
    store.notify('enemy-config');
    showStatusToast('Reset all enemy & boss stats to defaults');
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

  document.getElementById('btn-share-open-publish').addEventListener('click', () => {
    const slotId = shareModalSlotId;
    closeShareModal();
    if (slotId && slotId !== store.getActiveId()) {
      store.switchGame(slotId);
    }
    cloudModal.open('publish');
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
  document.getElementById('btn-handheld-fullscreen')?.addEventListener('click', () => studioFullscreen.toggle());
  document.getElementById('btn-handheld-restart').addEventListener('click', () =>
    startPlay({ clearCheck: activeClearCheckRun, clearCheckKv: activeClearCheckKv })
  );
  document.getElementById('btn-handheld-exit').addEventListener('click', () => stopPlay());
  document.getElementById('btn-play-fullscreen')?.addEventListener('click', () => studioFullscreen.toggle());
  document.getElementById('btn-play-edit-fs')?.addEventListener('click', () => stopPlay());

  document.getElementById('btn-tap-start').addEventListener('click', () => {
    audio.ensureContext();
    waitingForTapStart = false;
    tapStartOverlay.classList.add('hidden');
    acquireWakeLock();
    if (isMobileViewport()) studioFullscreen.enter();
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
    case 'KeyC':
      return 'spin';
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

  if (cloudModal.isOpen()) {
    if (e.code === 'Escape' && !isTextInputFocused()) {
      e.preventDefault();
      cloudModal.close();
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
    if (e.code === 'KeyF') {
      if (e.repeat) return;
      e.preventDefault();
      studioFullscreen.toggle();
      return;
    }
    if (e.code === 'KeyR') {
      if (e.repeat) return;
      startPlay({ clearCheck: activeClearCheckRun, clearCheckKv: activeClearCheckKv });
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
    if (e.code === 'Escape' && inspectedContraption) {
      e.preventDefault();
      levelEditor.clearLinkSelection();
    } else if (e.code === 'Space') {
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
    } else if (e.code === 'KeyL') {
      levelEditor.setTool('link');
      updateToolUI('link');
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

  syncStudioGamepadMode();
  studioGamepad.poll(now);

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

// Keep Player <-> Studio navigation inside the same borderless window in the Desktop/Steam shell
if (window.DesktopBridge && typeof window.DesktopBridge.getPlatform === 'function') {
  const playerLink = document.getElementById('btn-open-standalone-player');
  if (playerLink) playerLink.removeAttribute('target');
}

// Initialize Studio
buildTilePalette();
buildThemePicker();
buildSpriteList();
buildFeelLab();
buildEnemyDesigner();
renderWorldStrip();
bindControls();
levelEditor.focusOnSpawn();
window.addEventListener('hashchange', checkSharedHashOnUrl);
checkSharedHashOnUrl();
requestAnimationFrame(tick);
