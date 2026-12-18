import { PHYSICS_PRESETS } from './constants.js';
import { createDefaultSprites } from './defaultSprites.js';
import { getTemplateLevel } from './defaultLevels.js';
import { createDefaultSounds } from './audio.js';

const STORAGE_KEY = 'retro_platformer_studio_v1';
const MAX_HISTORY = 35;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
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

  pushHistory() {
    this.undoStack.push(clone(this.project));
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
    if (!parsed || !Array.isArray(parsed.grid) || parsed.grid.length === 0) {
      return null;
    }
    const base = createNewProject('crateria');
    return {
      version: 1,
      title: typeof parsed.title === 'string' ? parsed.title : base.title,
      theme: typeof parsed.theme === 'string' ? parsed.theme : base.theme,
      cols: parsed.grid[0].length,
      rows: parsed.grid.length,
      grid: parsed.grid,
      physics: { ...base.physics, ...(parsed.physics || {}) },
      sprites: { ...base.sprites, ...(parsed.sprites || {}) },
      sounds: { ...base.sounds, ...(parsed.sounds || {}) },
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
    a.click();
    URL.revokeObjectURL(url);
  }

  async importJsonFile(file) {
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
