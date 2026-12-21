import { TILE_CATALOG } from './constants.js';

export const BUILDER_TOOLS = ['paint', 'box', 'erase', 'pick', 'link'];
export const BUILDER_ZOOM_PRESETS = [1.5, 2.5, 3.5, 1.0];
export const ALL_PALETTE_TILES = TILE_CATALOG.flatMap((cat) => cat.items);

export const STUDIO_QUICK_MENU_ITEMS = [
  { id: 'playtest', label: '▶ Playtest Level' },
  { id: 'next-room', label: '🚪 Next Room' },
  { id: 'add-room', label: '+ Add New Room' },
  { id: 'cycle-theme', label: '🎨 Cycle World Theme' },
  { id: 'cycle-zoom', label: '🔍 Cycle Zoom' },
  { id: 'undo', label: '↶ Undo' },
  { id: 'redo', label: '↷ Redo' },
  { id: 'open-player', label: '🎮 Back to Arcade Player' },
];

const CURSOR_INITIAL_DELAY_MS = 200;
const CURSOR_REPEAT_SLOW_MS = 85;
const CURSOR_REPEAT_FAST_MS = 46;
const OVERLAY_REPEAT_DELAY_MS = 280;
const OVERLAY_REPEAT_INTERVAL_MS = 110;
const CAMERA_PAN_SPEED_PX = 480;

export class StudioGamepadBuilder {
  constructor({
    levelEditor,
    onSelectTile = null,
    onSelectTool = null,
    onTogglePlaytest = null,
    onUndo = null,
    onRedo = null,
    onCycleZoom = null,
    onMenuAction = null,
    onOverlayChange = null,
    onRumble = null,
    paletteCols = 4,
  }) {
    this.levelEditor = levelEditor;
    this.onSelectTile = onSelectTile || (() => {});
    this.onSelectTool = onSelectTool || (() => {});
    this.onTogglePlaytest = onTogglePlaytest || (() => {});
    this.onUndo = onUndo || (() => {});
    this.onRedo = onRedo || (() => {});
    this.onCycleZoom = onCycleZoom || (() => {});
    this.onMenuAction = onMenuAction || (() => {});
    this.onOverlayChange = onOverlayChange || (() => {});
    this.onRumble = onRumble || (() => {});
    this.paletteCols = paletteCols;

    this.overlay = null; // null | 'palette' | 'menu'
    this.paletteCategoryIdx = 0;
    this.paletteItemIdx = 0;
    this.menuFocusIdx = 0;

    this.prev = {
      a: false,
      b: false,
      x: false,
      y: false,
      lb: false,
      rb: false,
      lt: false,
      rt: false,
      l3: false,
      r3: false,
      select: false,
      start: false,
      up: false,
      down: false,
      left: false,
      right: false,
    };

    this.repeatTimers = { up: 0, down: 0, left: 0, right: 0 };
  }

  getOverlayState() {
    const category = TILE_CATALOG[this.paletteCategoryIdx] || TILE_CATALOG[0];
    const items = category?.items || [];
    const safeItemIdx = Math.max(0, Math.min(items.length - 1, this.paletteItemIdx));
    return {
      overlay: this.overlay,
      paletteCategoryIdx: this.paletteCategoryIdx,
      paletteItemIdx: safeItemIdx,
      paletteCategory: category,
      focusedTile: items[safeItemIdx] || null,
      menuFocusIdx: this.menuFocusIdx,
      menuItems: STUDIO_QUICK_MENU_ITEMS,
    };
  }

  syncPaletteCursorToTile(tileId) {
    for (let catIdx = 0; catIdx < TILE_CATALOG.length; catIdx++) {
      const idx = TILE_CATALOG[catIdx].items.findIndex((item) => item.id === tileId);
      if (idx >= 0) {
        this.paletteCategoryIdx = catIdx;
        this.paletteItemIdx = idx;
        return;
      }
    }
  }

  openPalette() {
    this.levelEditor.endGamepadStroke();
    this.syncPaletteCursorToTile(this.levelEditor.selectedTile);
    this.overlay = 'palette';
    this.resetRepeatTimers();
    this.onOverlayChange(this.getOverlayState());
  }

  openQuickMenu() {
    this.levelEditor.endGamepadStroke();
    this.overlay = 'menu';
    this.menuFocusIdx = 0;
    this.resetRepeatTimers();
    this.onOverlayChange(this.getOverlayState());
  }

  closeOverlay() {
    if (!this.overlay) return;
    this.overlay = null;
    this.resetRepeatTimers();
    this.onOverlayChange(this.getOverlayState());
  }

  resetRepeatTimers() {
    this.repeatTimers.up = 0;
    this.repeatTimers.down = 0;
    this.repeatTimers.left = 0;
    this.repeatTimers.right = 0;
  }

  resetButtons() {
    this.levelEditor.endGamepadStroke();
    for (const k of Object.keys(this.prev)) this.prev[k] = false;
    this.resetRepeatTimers();
  }

  cycleTile(delta) {
    const curIdx = ALL_PALETTE_TILES.findIndex((item) => item.id === this.levelEditor.selectedTile);
    const start = curIdx >= 0 ? curIdx : 0;
    const nextIdx = (start + delta + ALL_PALETTE_TILES.length) % ALL_PALETTE_TILES.length;
    const nextTile = ALL_PALETTE_TILES[nextIdx];
    if (!nextTile) return null;
    this.levelEditor.setSelectedTile(nextTile.id);
    this.onSelectTile(nextTile.id);
    this.onRumble(8);
    return nextTile;
  }

  cycleTool(delta = 1) {
    const curIdx = BUILDER_TOOLS.indexOf(this.levelEditor.tool);
    const start = curIdx >= 0 ? curIdx : 0;
    const nextTool = BUILDER_TOOLS[(start + delta + BUILDER_TOOLS.length) % BUILDER_TOOLS.length];
    this.levelEditor.setTool(nextTool);
    this.onSelectTool(nextTool);
    this.onRumble(10);
    return nextTool;
  }

  cycleZoom() {
    const cur = this.levelEditor.zoom;
    const idx = BUILDER_ZOOM_PRESETS.findIndex((z) => Math.abs(z - cur) < 0.2);
    const nextZoom = BUILDER_ZOOM_PRESETS[(idx + 1) % BUILDER_ZOOM_PRESETS.length];
    this.levelEditor.setZoom(nextZoom);
    this.levelEditor.scrollCursorIntoView(2);
    this.onCycleZoom(nextZoom);
    this.onRumble(8);
    return nextZoom;
  }

  handleOverlayPoll(raw, dirs, nowMs) {
    const justPressed = (key) => Boolean(raw[key] && !this.prev[key]);

    // Start always closes overlay & launches playtest
    if (justPressed('start')) {
      this.closeOverlay();
      this.onTogglePlaytest();
      return;
    }

    const dirSteps = { up: false, down: false, left: false, right: false };
    for (const d of ['up', 'down', 'left', 'right']) {
      if (dirs[d] && !this.prev[d]) {
        dirSteps[d] = true;
        this.repeatTimers[d] = nowMs + OVERLAY_REPEAT_DELAY_MS;
      } else if (dirs[d] && this.prev[d] && nowMs >= this.repeatTimers[d]) {
        dirSteps[d] = true;
        this.repeatTimers[d] = nowMs + OVERLAY_REPEAT_INTERVAL_MS;
      } else if (!dirs[d]) {
        this.repeatTimers[d] = 0;
      }
    }

    if (this.overlay === 'palette') {
      if (justPressed('b') || justPressed('x')) {
        this.closeOverlay();
        return;
      }
      if (justPressed('lb') || justPressed('rb')) {
        const delta = justPressed('rb') ? 1 : -1;
        this.paletteCategoryIdx = (this.paletteCategoryIdx + delta + TILE_CATALOG.length) % TILE_CATALOG.length;
        this.paletteItemIdx = 0;
        this.onOverlayChange(this.getOverlayState());
        return;
      }

      const items = TILE_CATALOG[this.paletteCategoryIdx]?.items || [];
      if (items.length > 0) {
        let nextIdx = this.paletteItemIdx;
        if (dirSteps.right) nextIdx = Math.min(items.length - 1, nextIdx + 1);
        else if (dirSteps.left) nextIdx = Math.max(0, nextIdx - 1);
        else if (dirSteps.down) nextIdx = Math.min(items.length - 1, nextIdx + this.paletteCols);
        else if (dirSteps.up) nextIdx = Math.max(0, nextIdx - this.paletteCols);

        if (nextIdx !== this.paletteItemIdx) {
          this.paletteItemIdx = nextIdx;
          this.onOverlayChange(this.getOverlayState());
        }

        if (justPressed('a')) {
          const chosen = items[this.paletteItemIdx];
          if (chosen) {
            this.levelEditor.setSelectedTile(chosen.id);
            this.onSelectTile(chosen.id);
            if (this.levelEditor.tool === 'erase' || this.levelEditor.tool === 'pick' || this.levelEditor.tool === 'pan') {
              this.levelEditor.setTool('paint');
              this.onSelectTool('paint');
            }
            this.onRumble(12);
          }
          this.closeOverlay();
        }
      }
      return;
    }

    if (this.overlay === 'menu') {
      if (justPressed('b') || justPressed('select')) {
        this.closeOverlay();
        return;
      }
      if (dirSteps.down) {
        this.menuFocusIdx = (this.menuFocusIdx + 1) % STUDIO_QUICK_MENU_ITEMS.length;
        this.onOverlayChange(this.getOverlayState());
      } else if (dirSteps.up) {
        this.menuFocusIdx = (this.menuFocusIdx - 1 + STUDIO_QUICK_MENU_ITEMS.length) % STUDIO_QUICK_MENU_ITEMS.length;
        this.onOverlayChange(this.getOverlayState());
      }
      if (justPressed('a')) {
        const item = STUDIO_QUICK_MENU_ITEMS[this.menuFocusIdx];
        if (item) {
          this.onRumble(10);
          const keepOpen = item.id === 'undo' || item.id === 'redo' || item.id === 'cycle-theme' || item.id === 'cycle-zoom';
          if (!keepOpen) this.closeOverlay();
          this.onMenuAction(item.id);
        }
      }
    }
  }

  poll(snap, nowMs = 0, dtMs = 16) {
    if (!snap || !snap.raw) return;
    const raw = snap.raw;
    const dirs = {
      up: Boolean(raw.dpad.up || raw.ly < -0.35),
      down: Boolean(raw.dpad.down || raw.ly > 0.35),
      left: Boolean(raw.dpad.left || raw.lx < -0.35),
      right: Boolean(raw.dpad.right || raw.lx > 0.35),
    };

    if (this.overlay) {
      this.handleOverlayPoll(raw, dirs, nowMs);
      this.commitPrev(raw, dirs);
      return;
    }

    const justPressed = (key) => Boolean(raw[key] && !this.prev[key]);
    const justReleased = (key) => Boolean(!raw[key] && this.prev[key]);

    // Ensure console reticle wakes up as soon as any builder button or stick moves
    if (snap.anyInput) {
      this.levelEditor.ensureGamepadCursor();
    }

    // Playtest toggle (Start / Options / +)
    if (justPressed('start')) {
      this.levelEditor.endGamepadStroke();
      this.onTogglePlaytest();
      this.commitPrev(raw, dirs);
      return;
    }

    // Studio Quick Menu (Select / View / Share)
    if (justPressed('select')) {
      this.openQuickMenu();
      this.commitPrev(raw, dirs);
      return;
    }

    // Tile Palette Drawer (X / Square / Y)
    if (justPressed('x')) {
      this.openPalette();
      this.commitPrev(raw, dirs);
      return;
    }

    // Quick-cycle tool (Y / Triangle / X)
    if (justPressed('y')) {
      this.cycleTool(1);
    }

    // Quick-cycle tiles (LB / RB)
    if (justPressed('lb')) {
      this.cycleTile(-1);
    } else if (justPressed('rb')) {
      this.cycleTile(1);
    }

    // Undo / Redo (LT / RT)
    if (justPressed('lt')) {
      this.levelEditor.endGamepadStroke();
      this.onUndo();
      this.onRumble(10);
    } else if (justPressed('rt')) {
      this.levelEditor.endGamepadStroke();
      this.onRedo();
      this.onRumble(10);
    }

    // Eyedropper pick (L3) & Zoom preset cycle (R3)
    if (justPressed('l3')) {
      const cur = this.levelEditor.ensureGamepadCursor();
      this.levelEditor.pickTile(cur.c, cur.r);
      this.onRumble(10);
    }
    if (justPressed('r3')) {
      this.cycleZoom();
    }

    // Right Stick smooth camera pan
    if (raw.rx !== 0 || raw.ry !== 0) {
      const dtSec = Math.max(0.001, dtMs / 1000);
      this.levelEditor.panCameraBy(raw.rx * CAMERA_PAN_SPEED_PX * dtSec, raw.ry * CAMERA_PAN_SPEED_PX * dtSec);
    }

    // Primary Paint / Apply Tool (A hold) & Quick Erase (B hold)
    if (justPressed('a')) {
      const res = this.levelEditor.beginGamepadPrimary();
      if (res) this.onRumble(res === 'box-fill' ? 16 : 9);
    } else if (justReleased('a')) {
      this.levelEditor.endGamepadStroke();
    }

    if (justPressed('b')) {
      const res = this.levelEditor.beginGamepadErase();
      if (res) this.onRumble(8);
    } else if (justReleased('b')) {
      this.levelEditor.endGamepadStroke();
    }

    // D-Pad + Left Stick crisp grid cursor stepping (accelerates when stick is pushed far!)
    let dc = 0;
    let dr = 0;
    const stickMag = Math.hypot(raw.lx, raw.ly);
    const repeatInterval = stickMag > 0.85 ? CURSOR_REPEAT_FAST_MS : CURSOR_REPEAT_SLOW_MS;

    for (const d of ['up', 'down', 'left', 'right']) {
      if (dirs[d] && !this.prev[d]) {
        if (d === 'left') dc -= 1;
        if (d === 'right') dc += 1;
        if (d === 'up') dr -= 1;
        if (d === 'down') dr += 1;
        this.repeatTimers[d] = nowMs + CURSOR_INITIAL_DELAY_MS;
      } else if (dirs[d] && this.prev[d] && nowMs >= this.repeatTimers[d]) {
        if (d === 'left') dc -= 1;
        if (d === 'right') dc += 1;
        if (d === 'up') dr -= 1;
        if (d === 'down') dr += 1;
        this.repeatTimers[d] = nowMs + repeatInterval;
      } else if (!dirs[d]) {
        this.repeatTimers[d] = 0;
      }
    }

    if (dc !== 0 || dr !== 0) {
      this.levelEditor.moveGamepadCursor(dc, dr);
    }

    this.commitPrev(raw, dirs);
  }

  commitPrev(raw, dirs) {
    this.prev.a = Boolean(raw.a);
    this.prev.b = Boolean(raw.b);
    this.prev.x = Boolean(raw.x);
    this.prev.y = Boolean(raw.y);
    this.prev.lb = Boolean(raw.lb);
    this.prev.rb = Boolean(raw.rb);
    this.prev.lt = Boolean(raw.lt);
    this.prev.rt = Boolean(raw.rt);
    this.prev.l3 = Boolean(raw.l3);
    this.prev.r3 = Boolean(raw.r3);
    this.prev.select = Boolean(raw.select);
    this.prev.start = Boolean(raw.start);
    this.prev.up = Boolean(dirs.up);
    this.prev.down = Boolean(dirs.down);
    this.prev.left = Boolean(dirs.left);
    this.prev.right = Boolean(dirs.right);
  }
}
