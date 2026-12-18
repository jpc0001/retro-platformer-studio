import {
  PHYSICS_PRESETS,
  TILE_SIZE,
  TILES,
  VALID_TILE_IDS,
  WORLD_THEMES,
} from './constants.js';
import { createDefaultSprites } from './defaultSprites.js';
import { getTemplateLevel } from './defaultLevels.js';
import { createDefaultSounds } from './audio.js';

const STORAGE_KEY = 'retro_platformer_studio_v1';
const MAX_HISTORY = 35;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_COLS = 256;
const MAX_ROWS = 64;
const VALID_WAVES = new Set(['square', 'triangle', 'sawtooth', 'noise']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeSpriteGrid(raw, fallback) {
  if (!Array.isArray(raw) || raw.length !== TILE_SIZE) {
    return clone(fallback);
  }
  const out = [];
  for (let y = 0; y < TILE_SIZE; y++) {
    const row = raw[y];
    if (!Array.isArray(row) || row.length !== TILE_SIZE) {
      return clone(fallback);
    }
    const cleanRow = [];
    for (let x = 0; x < TILE_SIZE; x++) {
      const px = row[x];
      if (px === null || px === '' || px === undefined) {
        cleanRow.push(null);
      } else if (typeof px === 'string' && HEX_COLOR_RE.test(px)) {
        cleanRow.push(px.toLowerCase());
      } else {
        cleanRow.push(null);
      }
    }
    out.push(cleanRow);
  }
  return out;
}

export function createNewProject(templateId = 'crateria') {
  const tpl = getTemplateLevel(templateId);
  return {
    version: 1,
    title: tpl.title,
    theme: tpl.theme,
    cols: tpl.cols,
    rows: tpl.rows,
    grid: tpl.grid,
    physics: clone(PHYSICS_PRESETS[0].physics),
    sprites: createDefaultSprites(),
    sounds: createDefaultSounds(),
  };
}

export class ProjectStore {
  constructor() {
    this.project = this.loadAutosave() || createNewProject('crateria');
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(reason = 'update') {
    this.saveAutosave();
    for (const fn of this.listeners) {
      fn(this.project, reason);
    }
  }

  pushHistory(snapshotOverride = null) {
    this.undoStack.push(clone(snapshotOverride || this.project));
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    if (!this.canUndo()) return false;
    this.redoStack.push(clone(this.project));
    this.project = this.undoStack.pop();
    this.notify('history');
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.undoStack.push(clone(this.project));
    this.project = this.redoStack.pop();
    this.notify('history');
    return true;
  }

  loadTemplate(templateId) {
    this.pushHistory();
    const tpl = getTemplateLevel(templateId);
    this.project.title = tpl.title;
    this.project.theme = tpl.theme;
    this.project.cols = tpl.cols;
    this.project.rows = tpl.rows;
    this.project.grid = tpl.grid;
    this.notify('template');
  }

  saveAutosave() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.project));
    } catch {
      // Ignore storage quota errors
    }
  }

  loadAutosave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return this.validateAndHydrate(parsed);
    } catch {
      return null;
    }
  }

  validateAndHydrate(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    if (!Array.isArray(parsed.grid) || parsed.grid.length === 0 || parsed.grid.length > MAX_ROWS) {
      return null;
    }
    if (!Array.isArray(parsed.grid[0]) || parsed.grid[0].length === 0 || parsed.grid[0].length > MAX_COLS) {
      return null;
    }

    const rows = parsed.grid.length;
    const cols = parsed.grid[0].length;
    const cleanGrid = [];
    let spawnSeen = false;

    for (let r = 0; r < rows; r++) {
      const srcRow = parsed.grid[r];
      if (!Array.isArray(srcRow)) return null;
      const row = [];
      for (let c = 0; c < cols; c++) {
        const val = srcRow[c];
        let tile = typeof val === 'number' && VALID_TILE_IDS.has(val) ? val : TILES.EMPTY;
        if (tile === TILES.SPAWN) {
          if (spawnSeen) tile = TILES.EMPTY;
          else spawnSeen = true;
        }
        row.push(tile);
      }
      cleanGrid.push(row);
    }

    const base = createNewProject('crateria');
    const rawTitle = typeof parsed.title === 'string' ? parsed.title.trim() : '';
    const title = (rawTitle || base.title).slice(0, 32);
    const theme = typeof parsed.theme === 'string' && Object.hasOwn(WORLD_THEMES, parsed.theme)
      ? parsed.theme
      : base.theme;

    // Whitelist and clamp physics fields
    const rawPhys = parsed.physics && typeof parsed.physics === 'object' ? parsed.physics : {};
    const physics = {
      runSpeed: clampNum(rawPhys.runSpeed, 90, 260, base.physics.runSpeed),
      jumpPower: clampNum(rawPhys.jumpPower, 220, 470, base.physics.jumpPower),
      gravity: clampNum(rawPhys.gravity, 420, 1500, base.physics.gravity),
      airControl: clampNum(rawPhys.airControl, 35, 100, base.physics.airControl),
      maxHp: Math.round(clampNum(rawPhys.maxHp, 1, 8, base.physics.maxHp)),
      stomp: rawPhys.stomp === undefined ? base.physics.stomp : Boolean(rawPhys.stomp),
      blaster: rawPhys.blaster === undefined ? base.physics.blaster : Boolean(rawPhys.blaster),
      doubleJump: rawPhys.doubleJump === undefined ? base.physics.doubleJump : Boolean(rawPhys.doubleJump),
      wallJump: rawPhys.wallJump === undefined ? base.physics.wallJump : Boolean(rawPhys.wallJump),
      airDash: rawPhys.airDash === undefined ? base.physics.airDash : Boolean(rawPhys.airDash),
    };

    // Whitelist and strictly normalize all 16x16 sprites
    const rawSprites = parsed.sprites && typeof parsed.sprites === 'object' ? parsed.sprites : {};
    const sprites = {};
    for (const [key, fallbackGrid] of Object.entries(base.sprites)) {
      sprites[key] = Object.hasOwn(rawSprites, key)
        ? sanitizeSpriteGrid(rawSprites[key], fallbackGrid)
        : clone(fallbackGrid);
    }

    // Whitelist sounds and preserve canonical labels (prevents XSS / invalid Web Audio values)
    const rawSounds = parsed.sounds && typeof parsed.sounds === 'object' ? parsed.sounds : {};
    const sounds = {};
    for (const [key, fallbackSound] of Object.entries(base.sounds)) {
      const src = Object.hasOwn(rawSounds, key) && rawSounds[key] && typeof rawSounds[key] === 'object'
        ? rawSounds[key]
        : {};
      sounds[key] = {
        label: fallbackSound.label,
        wave: VALID_WAVES.has(src.wave) ? src.wave : fallbackSound.wave,
        pitch: Math.round(clampNum(src.pitch, 80, 1400, fallbackSound.pitch)),
        endPitch: Math.round(clampNum(src.endPitch, 60, 1600, fallbackSound.endPitch)),
        duration: Number(clampNum(src.duration, 0.05, 0.55, fallbackSound.duration).toFixed(2)),
      };
    }

    return {
      version: 1,
      title,
      theme,
      cols,
      rows,
      grid: cleanGrid,
      physics,
      sprites,
      sounds,
    };
  }

  exportJson() {
    const safeName = (this.project.title || 'retro-game')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'retro-game';
    const blob = new Blob([JSON.stringify(this.project, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async importJsonFile(file) {
    if (!file || file.size > MAX_IMPORT_BYTES) {
      throw new Error('Project file is too large (max 2 MB).');
    }
    const text = await file.text();
    const parsed = JSON.parse(text);
    const hydrated = this.validateAndHydrate(parsed);
    if (!hydrated) {
      throw new Error('Invalid Retro Platformer Studio project file.');
    }
    this.pushHistory();
    this.project = hydrated;
    this.notify('import');
  }
}
