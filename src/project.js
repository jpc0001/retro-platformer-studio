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

const LEGACY_STORAGE_KEY = 'retro_platformer_studio_v1';
const LIBRARY_STORAGE_KEY = 'retro_platformer_studio_library_v2';
const MAX_HISTORY = 35;
const MAX_SLOTS = 40;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_COLS = 256;
const MAX_ROWS = 64;
const VALID_WAVES = new Set(['square', 'triangle', 'sawtooth', 'noise']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function generateSlotId() {
  return `game_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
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

function makeCopyTitle(baseTitle, existingTitles) {
  const taken = new Set(existingTitles.map((t) => t.toLowerCase()));
  const stem = (baseTitle || 'Untitled').replace(/\s*\(Copy(?:\s+\d+)?\)$/i, '').trim() || 'Untitled';

  const fit = (suffix) => {
    const maxStem = Math.max(1, 32 - suffix.length);
    return `${stem.slice(0, maxStem).trim()}${suffix}`;
  };

  let candidate = fit(' (Copy)');
  if (!taken.has(candidate.toLowerCase())) return candidate;

  for (let i = 2; i <= 99; i++) {
    candidate = fit(` (Copy ${i})`);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return fit(` (${Date.now().toString().slice(-3)})`);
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
    this.games = [];
    this.activeId = null;
    this.project = null;
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.lastStorageError = null;

    this.initLibrary();
  }

  initLibrary() {
    const loaded = this.loadLibraryFromStorage();
    if (loaded && loaded.games.length > 0) {
      this.games = loaded.games;
      this.activeId = loaded.activeId;
    } else {
      // Seamlessly migrate single-slot v1 autosave if present
      const migrated = this.loadLegacyAutosave();
      const firstProject = migrated || createNewProject('crateria');
      const firstSlot = {
        id: generateSlotId(),
        updatedAt: Date.now(),
        project: firstProject,
      };
      this.games = [firstSlot];
      this.activeId = firstSlot.id;
      this.saveLibrary();
    }
    this.syncActiveProjectRef();
  }

  getActiveSlot() {
    let slot = this.games.find((g) => g.id === this.activeId);
    if (!slot && this.games.length > 0) {
      slot = this.games[0];
      this.activeId = slot.id;
    }
    return slot || null;
  }

  syncActiveProjectRef() {
    const slot = this.getActiveSlot();
    if (slot) {
      this.project = slot.project;
    }
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(reason = 'update') {
    const slot = this.getActiveSlot();
    if (slot) {
      slot.project = this.project;
      slot.updatedAt = Date.now();
    }
    this.saveLibrary();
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

  clearHistory() {
    this.undoStack = [];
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
    const slot = this.getActiveSlot();
    if (slot) slot.project = this.project;
    this.notify('history');
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.undoStack.push(clone(this.project));
    this.project = this.redoStack.pop();
    const slot = this.getActiveSlot();
    if (slot) slot.project = this.project;
    this.notify('history');
    return true;
  }

  // ===================== Multi-Slot Library Operations =====================

  listGames() {
    return this.games.map((slot) => ({
      id: slot.id,
      updatedAt: slot.updatedAt,
      isActive: slot.id === this.activeId,
      title: slot.project.title,
      theme: slot.project.theme,
      cols: slot.project.cols,
      rows: slot.project.rows,
      project: slot.project,
    }));
  }

  getActiveId() {
    return this.activeId;
  }

  getGameCount() {
    return this.games.length;
  }

  getStorageStats() {
    try {
      const raw = localStorage.getItem(LIBRARY_STORAGE_KEY) || '';
      const bytes = new Blob([raw]).size;
      return {
        count: this.games.length,
        maxSlots: MAX_SLOTS,
        bytes,
        kb: Math.max(1, Math.round(bytes / 1024)),
      };
    } catch {
      return { count: this.games.length, maxSlots: MAX_SLOTS, bytes: 0, kb: 0 };
    }
  }

  switchGame(id) {
    if (id === this.activeId) return false;
    const target = this.games.find((g) => g.id === id);
    if (!target) return false;

    // Persist current active slot before switching
    this.saveAutosave();
    this.activeId = target.id;
    this.project = target.project;
    this.clearHistory();
    this.saveLibrary();
    for (const fn of this.listeners) {
      fn(this.project, 'switch');
    }
    return true;
  }

  createGame(templateId = 'crateria', customTitle = null) {
    if (this.games.length >= MAX_SLOTS) {
      return { ok: false, error: `Library limit reached (${MAX_SLOTS} games). Delete or export an older game first.` };
    }

    const newProj = createNewProject(templateId);
    if (typeof customTitle === 'string' && customTitle.trim()) {
      newProj.title = customTitle.trim().slice(0, 32);
    } else if (this.games.some((g) => g.project.title.toLowerCase() === newProj.title.toLowerCase())) {
      const existing = this.games.map((g) => g.project.title);
      newProj.title = makeCopyTitle(newProj.title, existing);
    }

    const slot = {
      id: generateSlotId(),
      updatedAt: Date.now(),
      project: newProj,
    };

    this.games.unshift(slot);
    const saved = this.saveLibrary();
    if (!saved) {
      this.games.shift();
      return { ok: false, error: 'Browser storage is full. Export and delete an older game to free space.' };
    }

    this.activeId = slot.id;
    this.project = slot.project;
    this.clearHistory();
    this.saveLibrary();
    for (const fn of this.listeners) {
      fn(this.project, 'switch');
    }
    return { ok: true, slot };
  }

  cloneGame(id, { switchToCopy = false } = {}) {
    if (this.games.length >= MAX_SLOTS) {
      return { ok: false, error: `Library limit reached (${MAX_SLOTS} games). Delete or export an older game first.` };
    }

    const idx = this.games.findIndex((g) => g.id === id);
    if (idx === -1) return { ok: false, error: 'Game not found.' };

    const source = this.games[idx];
    const copiedProject = clone(source.project);
    copiedProject.title = makeCopyTitle(
      source.project.title,
      this.games.map((g) => g.project.title)
    );

    const copySlot = {
      id: generateSlotId(),
      updatedAt: Date.now(),
      project: copiedProject,
    };

    // Place clone directly after the source so it's easy to spot
    this.games.splice(idx + 1, 0, copySlot);
    const saved = this.saveLibrary();
    if (!saved) {
      this.games.splice(idx + 1, 1);
      return { ok: false, error: 'Browser storage is full. Export and delete an older game to free space.' };
    }

    if (switchToCopy) {
      this.activeId = copySlot.id;
      this.project = copySlot.project;
      this.clearHistory();
      this.saveLibrary();
    }

    for (const fn of this.listeners) {
      fn(this.project, switchToCopy ? 'switch' : 'library');
    }
    return { ok: true, slot: copySlot };
  }

  renameGame(id, rawTitle) {
    const slot = this.games.find((g) => g.id === id);
    if (!slot) return false;
    const clean = (typeof rawTitle === 'string' ? rawTitle.trim() : '').slice(0, 32) || 'Untitled Game';
    if (slot.project.title === clean) return false;

    if (slot.id === this.activeId) {
      this.pushHistory();
      this.project.title = clean;
      this.notify('title');
      return true;
    }

    slot.project.title = clean;
    slot.updatedAt = Date.now();
    this.saveLibrary();
    for (const fn of this.listeners) {
      fn(this.project, 'library');
    }
    return true;
  }

  deleteGame(id) {
    const idx = this.games.findIndex((g) => g.id === id);
    if (idx === -1) return { ok: false };

    const wasActive = id === this.activeId;
    this.games.splice(idx, 1);

    // Always keep at least one editable game slot
    if (this.games.length === 0) {
      const fresh = {
        id: generateSlotId(),
        updatedAt: Date.now(),
        project: createNewProject('blank'),
      };
      this.games.push(fresh);
      this.activeId = fresh.id;
      this.project = fresh.project;
      this.clearHistory();
      this.saveLibrary();
      for (const fn of this.listeners) {
        fn(this.project, 'switch');
      }
      return { ok: true, replacedLast: true };
    }

    if (wasActive) {
      const next = this.games[Math.min(idx, this.games.length - 1)];
      this.activeId = next.id;
      this.project = next.project;
      this.clearHistory();
    }

    this.saveLibrary();
    for (const fn of this.listeners) {
      fn(this.project, wasActive ? 'switch' : 'library');
    }
    return { ok: true, replacedLast: false };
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

  // ===================== Persistence & Validation =====================

  saveAutosave() {
    const slot = this.getActiveSlot();
    if (slot) {
      slot.project = this.project;
      slot.updatedAt = Date.now();
    }
    return this.saveLibrary();
  }

  saveLibrary() {
    try {
      const payload = {
        version: 2,
        activeId: this.activeId,
        games: this.games,
      };
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(payload));
      this.lastStorageError = null;
      return true;
    } catch (err) {
      this.lastStorageError = err?.name || 'StorageError';
      return false;
    }
  }

  loadLibraryFromStorage() {
    try {
      const raw = localStorage.getItem(LIBRARY_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.games)) {
        return null;
      }

      const validGames = [];
      const seenIds = new Set();
      for (const entry of parsed.games.slice(0, MAX_SLOTS)) {
        if (!entry || typeof entry !== 'object') continue;
        const hydrated = this.validateAndHydrate(entry.project);
        if (!hydrated) continue;
        let id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : generateSlotId();
        if (seenIds.has(id)) id = generateSlotId();
        seenIds.add(id);
        const updatedAt = Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : Date.now();
        validGames.push({ id, updatedAt, project: hydrated });
      }

      if (validGames.length === 0) return null;
      const activeId = validGames.some((g) => g.id === parsed.activeId)
        ? parsed.activeId
        : validGames[0].id;
      return { activeId, games: validGames };
    } catch {
      return null;
    }
  }

  loadLegacyAutosave() {
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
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

    const rawSprites = parsed.sprites && typeof parsed.sprites === 'object' ? parsed.sprites : {};
    const sprites = {};
    for (const [key, fallbackGrid] of Object.entries(base.sprites)) {
      sprites[key] = Object.hasOwn(rawSprites, key)
        ? sanitizeSpriteGrid(rawSprites[key], fallbackGrid)
        : clone(fallbackGrid);
    }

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

  exportJson(slotId = null) {
    const slot = slotId ? this.games.find((g) => g.id === slotId) : this.getActiveSlot();
    const proj = slot ? slot.project : this.project;
    if (!proj) return;
    const safeName = (proj.title || 'retro-game')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'retro-game';
    const blob = new Blob([JSON.stringify(proj, null, 2)], {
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

  /**
   * Imports a .json game non-destructively as a brand-new slot in the library and opens it.
   */
  async importJsonFile(file) {
    if (!file || file.size > MAX_IMPORT_BYTES) {
      throw new Error('Project file is too large (max 2 MB).');
    }
    if (this.games.length >= MAX_SLOTS) {
      throw new Error(`Library limit reached (${MAX_SLOTS} games). Delete an older game first.`);
    }
    const text = await file.text();
    const parsed = JSON.parse(text);
    const hydrated = this.validateAndHydrate(parsed);
    if (!hydrated) {
      throw new Error('Invalid Retro Platformer Studio project file.');
    }

    const slot = {
      id: generateSlotId(),
      updatedAt: Date.now(),
      project: hydrated,
    };
    this.games.unshift(slot);
    const saved = this.saveLibrary();
    if (!saved) {
      this.games.shift();
      throw new Error('Browser storage is full. Delete an older game first.');
    }

    this.activeId = slot.id;
    this.project = slot.project;
    this.clearHistory();
    this.saveLibrary();
    for (const fn of this.listeners) {
      fn(this.project, 'import');
    }
    return slot;
  }

  /**
   * Explicitly saves a validated in-memory shared game into a new library slot (user opt-in).
   */
  addSharedProject(sharedProject) {
    if (this.games.length >= MAX_SLOTS) {
      return { ok: false, error: `Library limit reached (${MAX_SLOTS} games). Delete an older game first.` };
    }
    const hydrated = this.validateAndHydrate(sharedProject);
    if (!hydrated) {
      return { ok: false, error: 'Shared game data is invalid.' };
    }
    const existing = this.games.map((g) => g.project.title);
    if (existing.some((t) => t.toLowerCase() === hydrated.title.toLowerCase())) {
      hydrated.title = makeCopyTitle(hydrated.title, existing);
    }

    const slot = {
      id: generateSlotId(),
      updatedAt: Date.now(),
      project: hydrated,
    };
    this.games.unshift(slot);
    const saved = this.saveLibrary();
    if (!saved) {
      this.games.shift();
      return { ok: false, error: 'Browser storage is full. Export and delete an older game first.' };
    }

    this.activeId = slot.id;
    this.project = slot.project;
    this.clearHistory();
    this.saveLibrary();
    for (const fn of this.listeners) {
      fn(this.project, 'switch');
    }
    return { ok: true, slot };
  }
}
