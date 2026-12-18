import {
  TILE_CATALOG,
  TILE_BY_ID,
  SPRITE_GROUPS,
  WORLD_THEMES,
  PHYSICS_PRESETS,
  TILES,
} from './constants.js';
import { SpriteRenderer } from './defaultSprites.js';
import { buildBlankLevel } from './defaultLevels.js';
import { RetroAudio, createDefaultSounds } from './audio.js';
import { ProjectStore } from './project.js';
import { PlatformerEngine } from './engine.js';
import { LevelEditor } from './levelEditor.js';
import { PixelEditor } from './pixelEditor.js';

// Core singletons
const store = new ProjectStore();
const audio = new RetroAudio();
const spriteRenderer = new SpriteRenderer(store.project.sprites);

let activeTab = 'level';
let isPlaying = false;
let touchPadEnabled = 'ontouchstart' in window && navigator.maxTouchPoints > 0;
let pickupToastTimer = null;
let statusToastTimer = null;

// DOM refs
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
const pickupToast = document.getElementById('pickup-toast');
const touchControls = document.getElementById('touch-controls');
const titleInput = document.getElementById('project-title-input');

function showStatusToast(msg) {
  const el = document.getElementById('status-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(statusToastTimer);
  statusToastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
}

function showPickupToast(title, desc) {
  document.getElementById('pickup-toast-title').textContent = title;
  document.getElementById('pickup-toast-desc').textContent = desc;
  pickupToast.classList.remove('hidden');
  clearTimeout(pickupToastTimer);
  pickupToastTimer = setTimeout(() => pickupToast.classList.add('hidden'), 3200);
}

// Engine
const engine = new PlatformerEngine({
  spriteRenderer,
  audio,
  onWin({ coins, totalCoins, time }) {
    document.getElementById('overlay-badge').textContent = 'COURSE CLEAR!';
    document.getElementById('overlay-title').textContent = store.project.title.toUpperCase();
    document.getElementById('overlay-stats').textContent =
      `Coins: ${coins}/${totalCoins}  ·  Time: ${time.toFixed(1)}s`;
    playOverlay.classList.remove('hidden');
  },
  onPickup(title, desc) {
    showPickupToast(title, desc);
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
    if (el) el.textContent = `${c}, ${r}`;
  },
  onToolChange(tool) {
    updateToolUI(tool);
  },
});

// Pixel Art Editor
const pixelEditor = new PixelEditor({
  canvas: document.getElementById('pixel-canvas'),
  previewCanvas: document.getElementById('art-preview-canvas'),
  store,
  spriteRenderer,
  onSpriteUpdated() {
    refreshTilePaletteThumbnails();
    refreshSpriteListThumbnails();
  },
});

// ===================== Canvas Sizing =====================
function resizeMainCanvas() {
  const rect = stageContainer.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  mainCanvas.width = Math.max(320, Math.floor(rect.width * dpr));
  mainCanvas.height = Math.max(200, Math.floor(rect.height * dpr));
  mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

window.addEventListener('resize', resizeMainCanvas);
resizeMainCanvas();

// ===================== Tab & Play/Edit Switching =====================
function switchTab(tab) {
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

function startPlay() {
  if (activeTab !== 'level') {
    switchTab('level');
  }
  audio.ensureContext();
  isPlaying = true;
  playOverlay.classList.add('hidden');
  pickupToast.classList.add('hidden');
  levelSidebar.classList.add('collapsed');
  editorSubbar.classList.add('hidden');
  playSubbar.classList.remove('hidden');
  mainCanvas.classList.add('playing-cursor');
  mainCanvas.classList.remove('pan-cursor');

  playBtn.classList.add('playing');
  playBtnIcon.textContent = '✎';
  playBtnLabel.textContent = 'EDIT';

  syncTouchPadVisibility();
  engine.start(store.project);
  setTimeout(resizeMainCanvas, 200);
  resizeMainCanvas();
}

function stopPlay() {
  isPlaying = false;
  engine.stop();
  engine.clearInputs();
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

  touchControls.classList.add('hidden');
  setTimeout(resizeMainCanvas, 200);
  resizeMainCanvas();
}

function syncTouchPadVisibility() {
  touchControls.classList.toggle('hidden', !(isPlaying && touchPadEnabled));
  document.getElementById('btn-toggle-touch')?.classList.toggle('active', touchPadEnabled);
  document.getElementById('btn-play-touch-toggle')?.classList.toggle('active', touchPadEnabled);
}

// ===================== Build Tile Palette & Theme UI =====================
const paletteCanvases = new Map(); // tileId -> { canvas, spriteKey }

function buildTilePalette() {
  const container = document.getElementById('tile-palette');
  container.innerHTML = '';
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

function refreshTilePaletteThumbnails() {
  for (const { canvas, spriteKey } of paletteCanvases.values()) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 16, 16);
    const spr = spriteRenderer.getCanvas(spriteKey);
    if (spr) ctx.drawImage(spr, 0, 0);
  }
}

function updateSelectedTileUI(tileId) {
  document.querySelectorAll('.tile-swatch').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.tileId) === tileId);
  });
  const info = TILE_BY_ID[tileId];
  const tag = document.getElementById('selected-tile-name');
  if (tag && info) tag.textContent = info.name;
}

function updateToolUI(tool) {
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
}

function buildThemePicker() {
  const container = document.getElementById('theme-picker');
  container.innerHTML = '';
  for (const theme of Object.values(WORLD_THEMES)) {
    const btn = document.createElement('button');
    btn.className = 'theme-btn' + (store.project.theme === theme.id ? ' active' : '');
    btn.dataset.themeId = theme.id;
    btn.innerHTML = `<span class="theme-dot" style="background:${theme.swatch}"></span><span>${theme.name}</span>`;
    btn.addEventListener('click', () => {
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
    btn.classList.toggle('active', btn.dataset.themeId === store.project.theme);
  });
}

// ===================== Build Pixel Art Sprite List =====================
const spriteListCanvases = new Map();

function buildSpriteList() {
  const container = document.getElementById('sprite-list');
  container.innerHTML = '';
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

function refreshSpriteListThumbnails() {
  for (const [key, canvas] of spriteListCanvases.entries()) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 16, 16);
    const spr = spriteRenderer.getCanvas(key);
    if (spr) ctx.drawImage(spr, 0, 0);
  }
}

// ===================== Hero & Feel Lab =====================
function buildFeelLab() {
  const presetBox = document.getElementById('physics-presets');
  presetBox.innerHTML = '';

  for (const preset of PHYSICS_PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'preset-btn';
    btn.dataset.presetId = preset.id;
    btn.innerHTML = `<span class="preset-name">${preset.name}</span><span class="preset-desc">${preset.desc}</span>`;
    btn.addEventListener('click', () => {
      store.pushHistory();
      store.project.physics = { ...preset.physics };
      store.notify('physics');
      syncFeelLabUI(preset.id);
      showStatusToast(`Loaded "${preset.name}" feel!`);
    });
    presetBox.appendChild(btn);
  }

  const sliders = ['runSpeed', 'jumpPower', 'gravity', 'airControl', 'maxHp'];
  for (const key of sliders) {
    const input = document.getElementById(`slider-${key}`);
    input.addEventListener('input', () => {
      store.project.physics[key] = Number(input.value);
      syncFeelLabUI();
      store.saveAutosave();
    });
  }

  const toggles = ['stomp', 'blaster', 'doubleJump', 'wallJump', 'airDash'];
  for (const key of toggles) {
    const input = document.getElementById(`toggle-${key}`);
    input.addEventListener('change', () => {
      store.pushHistory();
      store.project.physics[key] = input.checked;
      store.notify('physics');
    });
  }

  syncFeelLabUI('mario_metroid');
}

function syncFeelLabUI(activePresetId = null) {
  const phys = store.project.physics;
  const setSlider = (k, suffix = '') => {
    const el = document.getElementById(`slider-${k}`);
    const val = document.getElementById(`val-${k}`);
    if (el) el.value = phys[k];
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

  if (activePresetId !== null) {
    document.querySelectorAll('.preset-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.presetId === activePresetId);
    });
  }
}

// ===================== 8-Bit Sound Lab =====================
function renderSoundCards() {
  const container = document.getElementById('sound-cards');
  container.innerHTML = '';
  const sounds = store.project.sounds;

  for (const [key, cfg] of Object.entries(sounds)) {
    const card = document.createElement('div');
    card.className = 'sound-card';

    const head = document.createElement('div');
    head.className = 'sound-card-head';
    head.innerHTML = `<span class="sound-card-title">${cfg.label}</span>`;

    const testBtn = document.createElement('button');
    testBtn.className = 'small-btn';
    testBtn.textContent = '▶ Test';
    testBtn.addEventListener('click', () => audio.play(key, store.project.sounds));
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
        cfg.wave = w;
        store.saveAutosave();
        waveRow.querySelectorAll('.wave-btn').forEach((x) => x.classList.remove('active'));
        wb.classList.add('active');
        audio.play(key, store.project.sounds);
      });
      waveRow.appendChild(wb);
    }
    card.appendChild(waveRow);

    // Pitch & Duration sliders
    const addSlider = (label, prop, min, max, step, fmt) => {
      const row = document.createElement('label');
      row.className = 'slider-row';
      const valSpan = document.createElement('span');
      valSpan.className = 'mono-readout';
      valSpan.textContent = fmt(cfg[prop]);
      const meta = document.createElement('div');
      meta.className = 'slider-meta';
      meta.innerHTML = `<span>${label}</span>`;
      meta.appendChild(valSpan);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(cfg[prop]);
      inp.addEventListener('input', () => {
        cfg[prop] = Number(inp.value);
        valSpan.textContent = fmt(cfg[prop]);
        store.saveAutosave();
      });
      inp.addEventListener('change', () => audio.play(key, store.project.sounds));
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

  // Title input
  titleInput.value = store.project.title;
  titleInput.addEventListener('input', () => {
    store.project.title = titleInput.value || 'Untitled Game';
    store.saveAutosave();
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
  const syncHistoryBtns = () => {
    undoBtn.disabled = !store.canUndo();
    redoBtn.disabled = !store.canRedo();
  };
  undoBtn.addEventListener('click', () => {
    if (store.undo()) showStatusToast('Undid last change');
  });
  redoBtn.addEventListener('click', () => {
    if (store.redo()) showStatusToast('Redid change');
  });

  store.onChange((_, reason) => {
    syncHistoryBtns();
    if (reason === 'history' || reason === 'import' || reason === 'template') {
      titleInput.value = store.project.title;
      spriteRenderer.rebuildAll(store.project.sprites);
      refreshTilePaletteThumbnails();
      refreshSpriteListThumbnails();
      syncThemeUI();
      syncFeelLabUI();
      pixelEditor.render();
      if (activeTab === 'sound') renderSoundCards();
    }
  });
  syncHistoryBtns();

  // Save / Load JSON
  document.getElementById('btn-save-json').addEventListener('click', () => {
    store.exportJson();
    showStatusToast('Saved project (.json) to Downloads!');
  });
  const fileInput = document.getElementById('file-load-input');
  document.getElementById('btn-load-json').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      await store.importJsonFile(file);
      showStatusToast(`Loaded "${store.project.title}"!`);
    } catch {
      showStatusToast('Could not read that JSON file.');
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
  const updateZoomLabel = (z) => {
    document.getElementById('zoom-readout').textContent = `${z.toFixed(2).replace(/\.00$/, '')}×`;
  };
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    updateZoomLabel(levelEditor.setZoom(levelEditor.zoom + 0.5));
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    updateZoomLabel(levelEditor.setZoom(levelEditor.zoom - 0.5));
  });

  document.getElementById('btn-toggle-grid').addEventListener('click', (e) => {
    levelEditor.showGrid = !levelEditor.showGrid;
    e.currentTarget.classList.toggle('active', levelEditor.showGrid);
  });
  document.getElementById('btn-toggle-ghost').addEventListener('click', (e) => {
    levelEditor.showGhost = !levelEditor.showGhost;
    e.currentTarget.classList.toggle('active', levelEditor.showGhost);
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
    levelEditor.camX = 0;
    levelEditor.camY = 0;
    showStatusToast(`Loaded "${store.project.title}"!`);
  });
  document.getElementById('btn-clear-level').addEventListener('click', () => {
    store.pushHistory();
    const blank = buildBlankLevel();
    store.project.grid = blank.grid;
    store.project.cols = blank.cols;
    store.project.rows = blank.rows;
    store.notify('template');
    levelEditor.camX = 0;
    showStatusToast('Reset level to clean floor (Ctrl+Z to undo)');
  });

  // Pixel Art tools
  document.querySelectorAll('[data-art-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pixelEditor.setTool(btn.dataset.artTool);
      document.querySelectorAll('[data-art-tool]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });
  document.getElementById('art-toggle-mirror').addEventListener('click', (e) => {
    pixelEditor.mirrorX = !pixelEditor.mirrorX;
    e.currentTarget.classList.toggle('active', pixelEditor.mirrorX);
    pixelEditor.render();
  });
  document.getElementById('art-toggle-onion').addEventListener('click', (e) => {
    pixelEditor.onionSkin = !pixelEditor.onionSkin;
    e.currentTarget.classList.toggle('active', pixelEditor.onionSkin);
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

  // On-Screen Touch Gamepad buttons
  document.querySelectorAll('.touch-btn').forEach((btn) => {
    const key = btn.dataset.key;
    const press = (e) => {
      e.preventDefault();
      btn.classList.add('pressed');
      engine.setKey(key, true);
    };
    const release = (e) => {
      e.preventDefault();
      btn.classList.remove('pressed');
      engine.setKey(key, false);
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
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
  const inInput = document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'SELECT';
  if (inInput) return;

  // Tab flips cleanly between Edit and Play
  if (e.code === 'Tab') {
    e.preventDefault();
    isPlaying ? stopPlay() : startPlay();
    return;
  }

  // Undo / Redo
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !isPlaying) {
    e.preventDefault();
    e.shiftKey ? store.redo() : store.undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY' && !isPlaying) {
    e.preventDefault();
    store.redo();
    return;
  }

  if (isPlaying) {
    if (e.code === 'Escape') {
      stopPlay();
      return;
    }
    if (e.code === 'KeyR') {
      startPlay();
      return;
    }
    // W / Up jumps too if not on a ladder (classic Chromebook familiarity)
    if (e.code === 'KeyW' || e.code === 'ArrowUp') {
      engine.setKey('up', true);
      engine.setKey('jump', true);
      e.preventDefault();
      return;
    }
    const action = mapKeyToAction(e.code);
    if (action) {
      e.preventDefault();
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
  }
});

window.addEventListener('keyup', (e) => {
  if (isPlaying) {
    if (e.code === 'KeyW' || e.code === 'ArrowUp') {
      engine.setKey('up', false);
      engine.setKey('jump', false);
      return;
    }
    const action = mapKeyToAction(e.code);
    if (action) engine.setKey(action, false);
  } else if (e.code === 'Space') {
    levelEditor.setSpacePanning(false);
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
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        engine.update(FIXED_DT);
        accumulator -= FIXED_DT;
      }
      engine.render(mainCtx, viewW, viewH);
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
requestAnimationFrame(tick);
