import {
  DEFAULT_ENEMY_CONFIG,
  MAX_COLS,
  MAX_ROOMS,
  MAX_ROWS,
  MIN_COLS,
  MIN_ROWS,
  PHYSICS_PRESETS,
  TILE_SIZE,
  TILES,
  VALID_TILE_IDS,
  WORLD_THEMES,
} from './constants.js';
import { createDefaultSprites } from './defaultSprites.js';
import {
  createBlankRoom,
  createEmptyContraptions,
  getTemplateLevel,
} from './defaultLevels.js';
import { createDefaultSounds } from './audio.js';

const LEGACY_STORAGE_KEY = 'retro_platformer_studio_v1';
const LIBRARY_STORAGE_KEY = 'retro_platformer_studio_library_v2';
const MAX_HISTORY = 35;
const MAX_SLOTS = 40;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const VALID_WAVES = new Set(['square', 'triangle', 'sawtooth', 'noise']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const COORD_KEY_RE = /^(\d{1,3}),(\d{1,2})$/;
const UNSAFE_TEXT_RE = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function generateSlotId() {
  return `game_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function generateRoomId() {
  return `room_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizePlainText(raw, maxLen = 32, fallback = '') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(UNSAFE_TEXT_RE, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

export function createDefaultEnemyConfig() {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_ENEMY_CONFIG)) {
    out[k] = {
      speed: def.speed,
      hp: def.hp,
      stompable: def.stompable,
      blastable: def.blastable,
    };
  }
  return out;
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

function sanitizeContraptions(raw, cols, rows, roomCount) {
  const clean = createEmptyContraptions();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;

  const isCoordValid = (key) => {
    if (typeof key !== 'string') return false;
    const m = COORD_KEY_RE.exec(key);
    if (!m) return false;
    const c = Number(m[1]);
    const r = Number(m[2]);
    return c >= 0 && c < cols && r >= 0 && r < rows;
  };

  if (Array.isArray(raw.wires)) {
    const seen = new Set();
    for (const w of raw.wires.slice(0, 120)) {
      if (!w || typeof w !== 'object') continue;
      if (!isCoordValid(w.from) || !isCoordValid(w.to) || w.from === w.to) continue;
      const sig = `${w.from}->${w.to}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      clean.wires.push({ from: w.from, to: w.to });
    }
  }

  if (raw.platforms && typeof raw.platforms === 'object' && !Array.isArray(raw.platforms)) {
    for (const [k, cfg] of Object.entries(raw.platforms).slice(0, 60)) {
      if (!isCoordValid(k) || !cfg || typeof cfg !== 'object') continue;
      clean.platforms[k] = {
        endC: Math.round(clampNum(cfg.endC, 0, cols - 1, 0)),
        endR: Math.round(clampNum(cfg.endR, 0, rows - 1, 0)),
        speed: Math.round(clampNum(cfg.speed, 16, 150, 48)),
      };
    }
  }

  if (raw.signs && typeof raw.signs === 'object' && !Array.isArray(raw.signs)) {
    for (const [k, text] of Object.entries(raw.signs).slice(0, 40)) {
      if (!isCoordValid(k)) continue;
      const cleanText = sanitizePlainText(text, 80, '');
      if (cleanText) clean.signs[k] = cleanText;
    }
  }

  if (raw.warps && typeof raw.warps === 'object' && !Array.isArray(raw.warps)) {
    for (const [k, cfg] of Object.entries(raw.warps).slice(0, 40)) {
      if (!isCoordValid(k) || !cfg || typeof cfg !== 'object') continue;
      const targetRoom = Math.round(clampNum(cfg.targetRoom, 0, Math.max(0, roomCount - 1), 0));
      clean.warps[k] = { targetRoom };
    }
  }

  return clean;
}

function sanitizeRoom(rawRoom, index, totalRooms) {
  if (!rawRoom || typeof rawRoom !== 'object' || Array.isArray(rawRoom)) return null;
  if (!Array.isArray(rawRoom.grid) || rawRoom.grid.length === 0 || rawRoom.grid.length > MAX_ROWS) {
    return null;
  }
  if (!Array.isArray(rawRoom.grid[0]) || rawRoom.grid[0].length === 0 || rawRoom.grid[0].length > MAX_COLS) {
    return null;
  }

  const rows = rawRoom.grid.length;
  const cols = rawRoom.grid[0].length;
  const cleanGrid = [];
  let spawnSeen = false;

  for (let r = 0; r < rows; r++) {
    const srcRow = rawRoom.grid[r];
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

  const theme = typeof rawRoom.theme === 'string' && Object.hasOwn(WORLD_THEMES, rawRoom.theme)
    ? rawRoom.theme
    : 'overworld';

  return {
    id: typeof rawRoom.id === 'string' && rawRoom.id.trim() ? rawRoom.id.trim().slice(0, 32) : generateRoomId(),
    name: sanitizePlainText(rawRoom.name, 24, `Room ${index + 1}`),
    theme,
    cols,
    rows,
    grid: cleanGrid,
    contraptions: sanitizeContraptions(rawRoom.contraptions, cols, rows, totalRooms),
  };
}

export function syncActiveRoomMirrors(project) {
  if (!project || !Array.isArray(project.rooms) || project.rooms.length === 0) return;
  const idx = Math.max(0, Math.min(project.rooms.length - 1, project.activeRoomIndex || 0));
  project.activeRoomIndex = idx;
  const room = project.rooms[idx];
  project.theme = room.theme;
  project.cols = room.cols;
  project.rows = room.rows;
  project.grid = room.grid;
  project.contraptions = room.contraptions;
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
  const project = {
    version: 2,
    title: tpl.title,
    activeRoomIndex: 0,
    rooms: tpl.rooms,
    physics: clone(PHYSICS_PRESETS[0].physics),
    enemyConfig: createDefaultEnemyConfig(),
    sprites: createDefaultSprites(),
    sounds: createDefaultSounds(),
  };
  syncActiveRoomMirrors(project);
  return project;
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

  getActiveRoom() {
    syncActiveRoomMirrors(this.project);
    return this.project.rooms[this.project.activeRoomIndex];
  }

  syncActiveProjectRef() {
    const slot = this.getActiveSlot();
    if (slot) {
      syncActiveRoomMirrors(slot.project);
      this.project = slot.project;
    }
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(reason = 'update') {
    // Keep active room in sync if caller mutated project.theme directly
    const room = this.project?.rooms?.[this.project.activeRoomIndex || 0];
    if (room && this.project.theme !== room.theme) {
      room.theme = this.project.theme;
    }
    syncActiveRoomMirrors(this.project);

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
    syncActiveRoomMirrors(this.project);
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
    syncActiveRoomMirrors(this.project);
    const slot = this.getActiveSlot();
    if (slot) slot.project = this.project;
    this.notify('history');
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.undoStack.push(clone(this.project));
    this.project = this.redoStack.pop();
    syncActiveRoomMirrors(this.project);
    const slot = this.getActiveSlot();
    if (slot) slot.project = this.project;
    this.notify('history');
    return true;
  }

  // ===================== Multi-Room Management (Phase 2) =====================

  switchRoom(index) {
    if (index < 0 || index >= this.project.rooms.length) return false;
    if (index === this.project.activeRoomIndex) return false;
    this.project.activeRoomIndex = index;
    syncActiveRoomMirrors(this.project);
    this.notify('room-switch');
    return true;
  }

  addRoom(name = null) {
    if (this.project.rooms.length >= MAX_ROOMS) {
      return { ok: false, error: `Maximum ${MAX_ROOMS} rooms per game.` };
    }
    this.pushHistory();
    const num = this.project.rooms.length + 1;
    const roomName = sanitizePlainText(name, 24, `${num}: Room ${num}`);
    const theme = this.getActiveRoom().theme;
    const room = createBlankRoom(roomName, theme);
    this.project.rooms.push(room);
    this.project.activeRoomIndex = this.project.rooms.length - 1;
    syncActiveRoomMirrors(this.project);
    this.notify('room-switch');
    return { ok: true, room };
  }

  duplicateRoom(index) {
    if (this.project.rooms.length >= MAX_ROOMS) {
      return { ok: false, error: `Maximum ${MAX_ROOMS} rooms per game.` };
    }
    const src = this.project.rooms[index];
    if (!src) return { ok: false, error: 'Room not found.' };
    this.pushHistory();
    const copy = clone(src);
    copy.id = generateRoomId();
    copy.name = sanitizePlainText(`${src.name} Copy`, 24, 'Room Copy');
    this.project.rooms.splice(index + 1, 0, copy);
    this.project.activeRoomIndex = index + 1;
    syncActiveRoomMirrors(this.project);
    this.notify('room-switch');
    return { ok: true, room: copy };
  }

  renameRoom(index, rawName) {
    const room = this.project.rooms[index];
    if (!room) return false;
    const clean = sanitizePlainText(rawName, 24, `Room ${index + 1}`);
    if (room.name === clean) return false;
    this.pushHistory();
    room.name = clean;
    this.notify('room-meta');
    return true;
  }

  deleteRoom(index) {
    if (this.project.rooms.length <= 1) {
      return { ok: false, error: 'A game must have at least 1 room.' };
    }
    if (index < 0 || index >= this.project.rooms.length) return { ok: false };
    this.pushHistory();
    this.project.rooms.splice(index, 1);

    // Remap warp destinations across remaining rooms
    for (const r of this.project.rooms) {
      for (const [k, warp] of Object.entries(r.contraptions.warps || {})) {
        if (warp.targetRoom === index) {
          warp.targetRoom = 0;
        } else if (warp.targetRoom > index) {
          warp.targetRoom--;
        }
        warp.targetRoom = Math.max(0, Math.min(this.project.rooms.length - 1, warp.targetRoom));
      }
    }

    if (this.project.activeRoomIndex >= this.project.rooms.length) {
      this.project.activeRoomIndex = this.project.rooms.length - 1;
    }
    syncActiveRoomMirrors(this.project);
    this.notify('room-switch');
    return { ok: true };
  }

  cleanupContraptionsAt(c, r) {
    const room = this.getActiveRoom();
    if (!room || !room.contraptions) return;
    const key = `${c},${r}`;
    const t = room.grid[r]?.[c];
    if (t !== TILES.SWITCH && t !== TILES.LOCKED_DOOR && t !== TILES.MOVING_PLATFORM) {
      room.contraptions.wires = room.contraptions.wires.filter((w) => w.from !== key && w.to !== key);
    }
    if (t !== TILES.MOVING_PLATFORM) delete room.contraptions.platforms[key];
    if (t !== TILES.SIGN) delete room.contraptions.signs[key];
    if (t !== TILES.WARP_DOOR) delete room.contraptions.warps[key];
  }

  /**
   * Resizes the active room cleanly with Undo support.
   * - verticalAnchor: 'bottom' adds/removes rows at the TOP (preserving ground floor & shifting contraption rows);
   *                   'top' adds/removes rows at the BOTTOM (great for digging underground caves!).
   * - extendFloor: when growing wider, optionally carries rightmost bottom terrain rows forward.
   */
  resizeActiveRoom(targetCols, targetRows, { verticalAnchor = 'bottom', extendFloor = false } = {}) {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: 'No active room.' };

    const newCols = Math.round(clampNum(targetCols, MIN_COLS, MAX_COLS, room.cols));
    const newRows = Math.round(clampNum(targetRows, MIN_ROWS, MAX_ROWS, room.rows));
    const oldCols = room.cols;
    const oldRows = room.rows;

    if (newCols === oldCols && newRows === oldRows) {
      return { ok: false, unchanged: true };
    }

    this.pushHistory();

    const rowOffset = verticalAnchor === 'bottom' ? newRows - oldRows : 0;
    const newGrid = Array.from({ length: newRows }, () => Array(newCols).fill(TILES.EMPTY));

    let hasSpawn = false;
    for (let oldR = 0; oldR < oldRows; oldR++) {
      const nr = oldR + rowOffset;
      if (nr < 0 || nr >= newRows) continue;
      for (let c = 0; c < Math.min(oldCols, newCols); c++) {
        const t = room.grid[oldR][c];
        newGrid[nr][c] = t;
        if (t === TILES.SPAWN) hasSpawn = true;
      }
    }

    // When extending width with extendFloor, continue bottom solid terrain rows from the old right edge
    if (extendFloor && newCols > oldCols && oldCols > 0) {
      const floorTerrain = new Set([TILES.GRASS, TILES.DIRT, TILES.STONE, TILES.BRICK, TILES.ICE]);
      const startFloorR = Math.max(0, newRows - 4);
      for (let nr = startFloorR; nr < newRows; nr++) {
        const edgeTile = newGrid[nr][oldCols - 1];
        if (floorTerrain.has(edgeTile)) {
          for (let c = oldCols; c < newCols; c++) {
            newGrid[nr][c] = edgeTile;
          }
        }
      }
    }

    // Guarantee a Hero Spawn exists if shrinking clipped it out
    if (!hasSpawn) {
      const spawnR = Math.max(1, newRows - 4);
      const spawnC = Math.min(2, newCols - 1);
      newGrid[spawnR][spawnC] = TILES.SPAWN;
    }

    // Remap contraption coordinates & drop any clipped out of bounds
    const oldCt = room.contraptions || createEmptyContraptions();
    const newCt = createEmptyContraptions();
    const remapCoord = (key) => {
      const m = COORD_KEY_RE.exec(key);
      if (!m) return null;
      const c = Number(m[1]);
      const nr = Number(m[2]) + rowOffset;
      if (c < 0 || c >= newCols || nr < 0 || nr >= newRows) return null;
      return `${c},${nr}`;
    };

    for (const w of oldCt.wires || []) {
      const from = remapCoord(w.from);
      const to = remapCoord(w.to);
      if (from && to && from !== to) {
        newCt.wires.push({ from, to });
      }
    }
    for (const [k, cfg] of Object.entries(oldCt.platforms || {})) {
      const nk = remapCoord(k);
      if (!nk) continue;
      newCt.platforms[nk] = {
        endC: Math.max(0, Math.min(newCols - 2, cfg.endC)),
        endR: Math.max(0, Math.min(newRows - 1, cfg.endR + rowOffset)),
        speed: cfg.speed || 48,
      };
    }
    for (const [k, txt] of Object.entries(oldCt.signs || {})) {
      const nk = remapCoord(k);
      if (nk && txt) newCt.signs[nk] = txt;
    }
    for (const [k, warp] of Object.entries(oldCt.warps || {})) {
      const nk = remapCoord(k);
      if (nk) newCt.warps[nk] = { targetRoom: warp.targetRoom || 0 };
    }

    room.cols = newCols;
    room.rows = newRows;
    room.grid = newGrid;
    room.contraptions = newCt;
    syncActiveRoomMirrors(this.project);
    this.notify('room-resize');
    return { ok: true, cols: newCols, rows: newRows, rowOffset };
  }

  // ===================== Multi-Slot Library Operations =====================

  listGames() {
    return this.games.map((slot) => {
      syncActiveRoomMirrors(slot.project);
      return {
        id: slot.id,
        updatedAt: slot.updatedAt,
        isActive: slot.id === this.activeId,
        title: slot.project.title,
        theme: slot.project.theme,
        roomCount: slot.project.rooms.length,
        cols: slot.project.cols,
        rows: slot.project.rows,
        project: slot.project,
      };
    });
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

    this.saveAutosave();
    this.activeId = target.id;
    syncActiveRoomMirrors(target.project);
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
      newProj.title = sanitizePlainText(customTitle, 32, newProj.title);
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
    syncActiveRoomMirrors(copiedProject);
    copiedProject.title = makeCopyTitle(
      source.project.title,
      this.games.map((g) => g.project.title)
    );

    const copySlot = {
      id: generateSlotId(),
      updatedAt: Date.now(),
      project: copiedProject,
    };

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
    const clean = sanitizePlainText(rawTitle, 32, 'Untitled Game');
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
      syncActiveRoomMirrors(next.project);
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
    this.project.rooms = tpl.rooms;
    this.project.activeRoomIndex = 0;
    syncActiveRoomMirrors(this.project);
    this.notify('template');
  }

  // ===================== Persistence & Validation =====================

  saveAutosave() {
    syncActiveRoomMirrors(this.project);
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

    // Hydrate either Phase 2 rooms[] or legacy Phase 1 single-grid format
    let rawRooms = [];
    if (Array.isArray(parsed.rooms) && parsed.rooms.length > 0) {
      rawRooms = parsed.rooms.slice(0, MAX_ROOMS);
    } else if (Array.isArray(parsed.grid) && parsed.grid.length > 0) {
      rawRooms = [{
        id: 'room_1',
        name: '1: Main Room',
        theme: parsed.theme,
        grid: parsed.grid,
        contraptions: parsed.contraptions,
      }];
    } else {
      return null;
    }

    const rooms = [];
    for (let i = 0; i < rawRooms.length; i++) {
      const cleanRoom = sanitizeRoom(rawRooms[i], i, rawRooms.length);
      if (cleanRoom) rooms.push(cleanRoom);
    }
    if (rooms.length === 0) return null;

    // Re-clamp warp targetRoom indices in case any invalid room was dropped
    for (const r of rooms) {
      for (const warp of Object.values(r.contraptions.warps)) {
        warp.targetRoom = Math.max(0, Math.min(rooms.length - 1, warp.targetRoom));
      }
    }

    const base = createNewProject('crateria');
    const title = sanitizePlainText(parsed.title, 32, base.title);
    const activeRoomIndex = Math.round(clampNum(parsed.activeRoomIndex, 0, rooms.length - 1, 0));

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
      cape: rawPhys.cape === undefined ? base.physics.cape : Boolean(rawPhys.cape),
    };

    const rawEnemyCfg = parsed.enemyConfig && typeof parsed.enemyConfig === 'object' ? parsed.enemyConfig : {};
    const enemyConfig = createDefaultEnemyConfig();
    for (const [key, def] of Object.entries(enemyConfig)) {
      const src = Object.hasOwn(rawEnemyCfg, key) && rawEnemyCfg[key] && typeof rawEnemyCfg[key] === 'object'
        ? rawEnemyCfg[key]
        : {};
      enemyConfig[key] = {
        speed: Math.round(clampNum(src.speed, 0, 140, def.speed)),
        hp: Math.round(clampNum(src.hp, 1, 15, def.hp)),
        stompable: src.stompable === undefined ? def.stompable : Boolean(src.stompable),
        blastable: src.blastable === undefined ? def.blastable : Boolean(src.blastable),
      };
    }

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

    const hydrated = {
      version: 2,
      title,
      activeRoomIndex,
      rooms,
      physics,
      enemyConfig,
      sprites,
      sounds,
    };
    syncActiveRoomMirrors(hydrated);
    return hydrated;
  }

  exportJson(slotId = null) {
    const slot = slotId ? this.games.find((g) => g.id === slotId) : this.getActiveSlot();
    const proj = slot ? slot.project : this.project;
    if (!proj) return;
    syncActiveRoomMirrors(proj);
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
