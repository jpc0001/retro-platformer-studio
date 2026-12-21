import { TILE_SIZE, TILES, TILE_BY_ID } from './constants.js';
import { drawWorldBackground } from './engine.js';

export class LevelEditor {
  constructor({
    canvas,
    store,
    spriteRenderer,
    onSelectTile,
    onHoverCoord,
    onToolChange,
    onZoomChange,
    onInspectContraption,
    onToast,
  }) {
    this.canvas = canvas;
    this.store = store;
    this.spriteRenderer = spriteRenderer;
    this.onSelectTile = onSelectTile || (() => {});
    this.onHoverCoord = onHoverCoord || (() => {});
    this.onToolChange = onToolChange || (() => {});
    this.onZoomChange = onZoomChange || (() => {});
    this.onInspectContraption = onInspectContraption || (() => {});
    this.onToast = onToast || (() => {});

    this.tool = 'paint';
    this.selectedTile = TILES.GRASS;
    this.zoom = 2.5;
    this.camX = 0;
    this.camY = 0;
    this.showGrid = true;
    this.showGhost = true;
    this.showMiniMap = true;

    this.spacePanning = false;
    this.activePointerId = null;
    this.activeAction = null; // 'paint' | 'erase' | 'box' | 'pan' | 'minimap'
    this.panStart = null;
    this.lastCell = null;
    this.boxStart = null;
    this.hoverCell = null;
    this.historyPushedForStroke = false;

    // Phase 2 Visual Wiring & Contraption Inspector state
    this.pendingLinkFrom = null; // { type: 'switch'|'platform'|'sign'|'warp', c, r, key }
    this.hintedContraptions = new Set();

    // Console / Steam Deck hardware controller cursor state
    this.gamepadCursor = { active: false, c: 4, r: 10 };
    this.gamepadStrokeAction = null; // 'paint' | 'erase' | null
    this.gamepadBoxStart = null; // { c, r } | null

    this.bindEvents();
  }

  setTool(tool) {
    this.tool = tool;
    if (tool !== 'link' && this.pendingLinkFrom) {
      this.clearLinkSelection();
    }
    if (tool !== 'box') {
      this.gamepadBoxStart = null;
    }
    this.updateCursor();
  }

  clearLinkSelection() {
    if (!this.pendingLinkFrom) return;
    this.pendingLinkFrom = null;
    this.onInspectContraption(null);
  }

  setSelectedTile(tileId) {
    this.selectedTile = tileId;
  }

  setZoom(nextZoom, anchorX = null, anchorY = null) {
    const prevZoom = this.zoom;
    const clamped = Math.max(0.75, Math.min(4.5, nextZoom));
    this.zoom = Math.round(clamped * 20) / 20;
    const viewW = this.canvas.clientWidth || 800;
    const viewH = this.canvas.clientHeight || 450;
    const ax = anchorX === null ? viewW / 2 : anchorX;
    const ay = anchorY === null ? viewH / 2 : anchorY;

    if (prevZoom > 0 && this.zoom !== prevZoom) {
      const ratio = this.zoom / prevZoom;
      this.camX = (ax + this.camX) * ratio - ax;
      this.camY = (ay + this.camY) * ratio - ay;
    }

    this.clampCamera();
    this.onZoomChange(this.zoom);
    return this.zoom;
  }

  focusOnSpawn() {
    const p = this.store.project;
    if (!p || !Array.isArray(p.grid)) return;
    let spawnC = 2;
    let spawnR = Math.max(0, p.rows - 4);
    outer: for (let r = 0; r < p.rows; r++) {
      for (let c = 0; c < p.cols; c++) {
        if (p.grid[r][c] === TILES.SPAWN) {
          spawnC = c;
          spawnR = r;
          break outer;
        }
      }
    }
    const viewW = this.canvas.clientWidth || 800;
    const viewH = this.canvas.clientHeight || 450;
    this.camX = spawnC * TILE_SIZE * this.zoom - viewW * 0.18;
    this.camY = spawnR * TILE_SIZE * this.zoom - viewH * 0.72;
    this.clampCamera();
  }

  getMiniMapRect(viewW, viewH) {
    const p = this.store.project;
    if (!this.showMiniMap || !p || viewW < 360 || viewH < 220) return null;
    const maxW = Math.min(188, Math.floor(viewW * 0.28));
    const maxH = 74;
    const scale = Math.min(maxW / p.cols, maxH / p.rows, 2.5);
    const w = Math.max(48, Math.round(p.cols * scale));
    const h = Math.max(24, Math.round(p.rows * scale));
    return {
      x: viewW - w - 14,
      y: viewH - h - 14,
      w,
      h,
      scaleX: w / p.cols,
      scaleY: h / p.rows,
    };
  }

  jumpCameraFromMiniMap(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const mm = this.getMiniMapRect(rect.width, rect.height);
    if (!mm) return false;
    const p = this.store.project;
    const relX = Math.max(0, Math.min(1, (sx - mm.x) / mm.w));
    const relY = Math.max(0, Math.min(1, (sy - mm.y) / mm.h));
    this.camX = relX * p.cols * TILE_SIZE * this.zoom - rect.width / 2;
    this.camY = relY * p.rows * TILE_SIZE * this.zoom - rect.height / 2;
    this.clampCamera();
    return true;
  }

  setSpacePanning(active) {
    this.spacePanning = active;
    this.updateCursor();
  }

  cancelStroke() {
    if (this.activePointerId !== null) {
      try {
        this.canvas.releasePointerCapture(this.activePointerId);
      } catch {
        // ignore if already released
      }
    }
    if (this.historyPushedForStroke) {
      this.store.notify('level-edit');
    }
    this.activePointerId = null;
    this.activeAction = null;
    this.panStart = null;
    this.lastCell = null;
    this.boxStart = null;
    this.gamepadStrokeAction = null;
    this.historyPushedForStroke = false;
  }

  ensureGamepadCursor() {
    const p = this.store.project;
    if (!p) return { c: 0, r: 0 };
    const viewW = this.canvas?.clientWidth || 800;
    const viewH = this.canvas?.clientHeight || 450;

    if (!this.gamepadCursor.active) {
      // Snap initial cursor right to the center of the current viewport
      const centerC = Math.floor((this.camX + viewW * 0.5) / (TILE_SIZE * this.zoom));
      const centerR = Math.floor((this.camY + viewH * 0.5) / (TILE_SIZE * this.zoom));
      this.gamepadCursor.c = Math.max(0, Math.min(p.cols - 1, centerC));
      this.gamepadCursor.r = Math.max(0, Math.min(p.rows - 1, centerR));
      this.gamepadCursor.active = true;
    } else {
      this.gamepadCursor.c = Math.max(0, Math.min(p.cols - 1, this.gamepadCursor.c));
      this.gamepadCursor.r = Math.max(0, Math.min(p.rows - 1, this.gamepadCursor.r));
    }

    this.hoverCell = { c: this.gamepadCursor.c, r: this.gamepadCursor.r };
    this.onHoverCoord(this.gamepadCursor.c, this.gamepadCursor.r);
    return { c: this.gamepadCursor.c, r: this.gamepadCursor.r };
  }

  hideGamepadCursor() {
    if (!this.gamepadCursor.active && !this.gamepadStrokeAction && !this.gamepadBoxStart) return;
    if (this.gamepadStrokeAction) {
      this.endGamepadStroke();
    }
    this.gamepadBoxStart = null;
    this.gamepadCursor.active = false;
  }

  scrollCursorIntoView(marginTiles = 2) {
    if (!this.gamepadCursor.active) return;
    const viewW = this.canvas?.clientWidth || 800;
    const viewH = this.canvas?.clientHeight || 450;
    const tilePx = TILE_SIZE * this.zoom;
    const marginPx = marginTiles * tilePx;
    const cx = this.gamepadCursor.c * tilePx;
    const cy = this.gamepadCursor.r * tilePx;

    if (cx < this.camX + marginPx) {
      this.camX = cx - marginPx;
    } else if (cx + tilePx > this.camX + viewW - marginPx) {
      this.camX = cx + tilePx - viewW + marginPx;
    }

    if (cy < this.camY + marginPx) {
      this.camY = cy - marginPx;
    } else if (cy + tilePx > this.camY + viewH - marginPx) {
      this.camY = cy + tilePx - viewH + marginPx;
    }
    this.clampCamera();
  }

  moveGamepadCursor(dc, dr) {
    const p = this.store.project;
    if (!p) return { c: 0, r: 0, moved: false };
    const prev = this.ensureGamepadCursor();
    const nextC = Math.max(0, Math.min(p.cols - 1, prev.c + dc));
    const nextR = Math.max(0, Math.min(p.rows - 1, prev.r + dr));
    const moved = nextC !== prev.c || nextR !== prev.r;

    this.gamepadCursor.c = nextC;
    this.gamepadCursor.r = nextR;
    this.hoverCell = { c: nextC, r: nextR };
    this.onHoverCoord(nextC, nextR);
    this.scrollCursorIntoView(2);

    if (moved && (this.gamepadStrokeAction === 'paint' || this.gamepadStrokeAction === 'erase')) {
      const tile = this.gamepadStrokeAction === 'erase' ? TILES.EMPTY : this.selectedTile;
      this.paintLine(prev.c, prev.r, nextC, nextR, tile);
    }

    return { c: nextC, r: nextR, moved };
  }

  panCameraBy(dxPx, dyPx) {
    const p = this.store.project;
    if (!p) return;
    this.camX += dxPx;
    this.camY += dyPx;
    this.clampCamera();

    if (this.gamepadCursor.active) {
      const viewW = this.canvas?.clientWidth || 800;
      const viewH = this.canvas?.clientHeight || 450;
      const tilePx = TILE_SIZE * this.zoom;
      const minC = Math.max(0, Math.ceil(this.camX / tilePx));
      const maxC = Math.min(p.cols - 1, Math.floor((this.camX + viewW) / tilePx) - 1);
      const minR = Math.max(0, Math.ceil(this.camY / tilePx));
      const maxR = Math.min(p.rows - 1, Math.floor((this.camY + viewH) / tilePx) - 1);
      if (minC <= maxC) {
        this.gamepadCursor.c = Math.max(minC, Math.min(maxC, this.gamepadCursor.c));
      }
      if (minR <= maxR) {
        this.gamepadCursor.r = Math.max(minR, Math.min(maxR, this.gamepadCursor.r));
      }
      this.hoverCell = { c: this.gamepadCursor.c, r: this.gamepadCursor.r };
      this.onHoverCoord(this.gamepadCursor.c, this.gamepadCursor.r);
    }
  }

  beginGamepadPrimary() {
    const { c, r } = this.ensureGamepadCursor();
    if (this.tool === 'pick') {
      this.pickTile(c, r);
      return 'pick';
    }
    if (this.tool === 'link') {
      this.handleLinkClick(c, r);
      return 'link';
    }
    if (this.tool === 'box') {
      if (!this.gamepadBoxStart) {
        this.gamepadBoxStart = { c, r };
        this.onToast('Box start set — move cursor & press Paint again to fill!');
        return 'box-start';
      }
      this.historyPushedForStroke = false;
      this.fillBox(this.gamepadBoxStart, { c, r }, this.selectedTile);
      if (this.historyPushedForStroke) {
        this.store.notify('level-edit');
      }
      this.historyPushedForStroke = false;
      this.gamepadBoxStart = null;
      return 'box-fill';
    }
    if (this.tool === 'erase') {
      this.gamepadStrokeAction = 'erase';
      this.historyPushedForStroke = false;
      this.paintCell(c, r, TILES.EMPTY);
      return 'erase';
    }
    this.gamepadStrokeAction = 'paint';
    this.historyPushedForStroke = false;
    this.paintCell(c, r, this.selectedTile);
    return 'paint';
  }

  beginGamepadErase() {
    const { c, r } = this.ensureGamepadCursor();
    if (this.gamepadBoxStart) {
      this.gamepadBoxStart = null;
      this.onToast('Box fill cancelled');
      return 'cancel-box';
    }
    if (this.pendingLinkFrom) {
      this.clearLinkSelection();
      return 'cancel-link';
    }
    this.gamepadStrokeAction = 'erase';
    this.historyPushedForStroke = false;
    this.paintCell(c, r, TILES.EMPTY);
    return 'erase';
  }

  endGamepadStroke() {
    if (this.historyPushedForStroke) {
      this.store.notify('level-edit');
    }
    this.gamepadStrokeAction = null;
    this.historyPushedForStroke = false;
  }

  updateCursor() {
    if (this.tool === 'pan' || this.spacePanning) {
      this.canvas.classList.add('pan-cursor');
    } else {
      this.canvas.classList.remove('pan-cursor');
    }
    this.canvas.classList.toggle('link-cursor', this.tool === 'link' && !this.spacePanning);
  }

  clampCamera() {
    const project = this.store.project;
    const worldW = project.cols * TILE_SIZE * this.zoom;
    const worldH = project.rows * TILE_SIZE * this.zoom;
    const viewW = this.canvas.clientWidth || 800;
    const viewH = this.canvas.clientHeight || 450;

    const maxX = Math.max(0, worldW - viewW + 96);
    const maxY = Math.max(0, worldH - viewH + 64);
    this.camX = Math.max(-48, Math.min(maxX, this.camX));
    this.camY = Math.max(-32, Math.min(maxY, this.camY));
  }

  screenToCell(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx + Math.floor(this.camX)) / this.zoom;
    const wy = (sy + Math.floor(this.camY)) / this.zoom;
    return {
      c: Math.floor(wx / TILE_SIZE),
      r: Math.floor(wy / TILE_SIZE),
      sx,
      sy,
    };
  }

  bindEvents() {
    if (!this.canvas || typeof this.canvas.addEventListener !== 'function') return;
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Two-finger trackpad scroll to pan, smooth proportional pinch-zoom anchored at cursor
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.canvas.classList.contains('playing-cursor')) return;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
          const rect = this.canvas.getBoundingClientRect();
          const sx = e.clientX - rect.left;
          const sy = e.clientY - rect.top;
          const factor = Math.exp(-e.deltaY * 0.004);
          this.setZoom(this.zoom * factor, sx, sy);
        } else {
          this.camX += e.deltaX;
          this.camY += e.deltaY;
          this.clampCamera();
        }
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.canvas.classList.contains('playing-cursor')) return;
      if (this.activePointerId !== null) return; // isolate single active touch/pointer
      if (e.button > 2) return; // ignore extra mouse side buttons
      this.hideGamepadCursor();

      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const mm = this.getMiniMapRect(rect.width, rect.height);
      if (mm && sx >= mm.x - 4 && sx <= mm.x + mm.w + 4 && sy >= mm.y - 4 && sy <= mm.y + mm.h + 4) {
        this.activePointerId = e.pointerId;
        this.activeAction = 'minimap';
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this.jumpCameraFromMiniMap(e.clientX, e.clientY);
        return;
      }

      const pos = this.screenToCell(e.clientX, e.clientY);
      this.hoverCell = { c: pos.c, r: pos.r };

      if (this.tool === 'pick' && e.button === 0 && !this.spacePanning) {
        this.pickTile(pos.c, pos.r);
        return;
      }

      if (this.tool === 'link' && e.button === 0 && !this.spacePanning) {
        this.handleLinkClick(pos.c, pos.r);
        return;
      }

      this.activePointerId = e.pointerId;
      this.historyPushedForStroke = false;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture errors
      }

      if (e.button === 1 || this.tool === 'pan' || this.spacePanning) {
        this.activeAction = 'pan';
        this.panStart = { x: e.clientX, y: e.clientY, camX: this.camX, camY: this.camY };
        return;
      }

      if (e.button === 2 || this.tool === 'erase') {
        this.activeAction = 'erase';
        this.paintCell(pos.c, pos.r, TILES.EMPTY);
        this.lastCell = { c: pos.c, r: pos.r };
        return;
      }

      if (this.tool === 'box') {
        this.activeAction = 'box';
        this.boxStart = { c: pos.c, r: pos.r };
        return;
      }

      this.activeAction = 'paint';
      this.paintCell(pos.c, pos.r, this.selectedTile);
      this.lastCell = { c: pos.c, r: pos.r };
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.canvas.classList.contains('playing-cursor')) return;
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      this.hideGamepadCursor();

      const pos = this.screenToCell(e.clientX, e.clientY);
      this.hoverCell = { c: pos.c, r: pos.r };
      const p = this.store.project;
      const inBounds = pos.c >= 0 && pos.c < p.cols && pos.r >= 0 && pos.r < p.rows;
      this.onHoverCoord(inBounds ? pos.c : null, inBounds ? pos.r : null);

      if (this.activePointerId === null) return;

      if (this.activeAction === 'minimap') {
        this.jumpCameraFromMiniMap(e.clientX, e.clientY);
        return;
      }

      if (this.activeAction === 'pan' && this.panStart) {
        this.camX = this.panStart.camX - (e.clientX - this.panStart.x);
        this.camY = this.panStart.camY - (e.clientY - this.panStart.y);
        this.clampCamera();
        return;
      }

      if (this.activeAction === 'paint' || this.activeAction === 'erase') {
        const tile = this.activeAction === 'erase' ? TILES.EMPTY : this.selectedTile;
        if (this.lastCell) {
          this.paintLine(this.lastCell.c, this.lastCell.r, pos.c, pos.r, tile);
        } else {
          this.paintCell(pos.c, pos.r, tile);
        }
        this.lastCell = { c: pos.c, r: pos.r };
      }
    });

    const finishStroke = (e) => {
      if (this.activePointerId === null || e.pointerId !== this.activePointerId) return;
      if (this.activeAction === 'box' && this.boxStart && this.hoverCell) {
        this.fillBox(this.boxStart, this.hoverCell, this.selectedTile);
      }
      this.cancelStroke();
    };

    this.canvas.addEventListener('pointerup', finishStroke);
    this.canvas.addEventListener('pointercancel', finishStroke);
    this.canvas.addEventListener('pointerleave', () => {
      if (this.activePointerId === null) {
        this.hoverCell = null;
        this.onHoverCoord(null, null);
      }
    });
  }

  handleLinkClick(c, r) {
    const p = this.store.project;
    if (r < 0 || r >= p.rows || c < 0 || c >= p.cols) return;

    const room = this.store.getActiveRoom();
    const contraptions = room.contraptions;
    const tile = p.grid[r][c];
    const key = `${c},${r}`;

    // If a Switch is currently selected, clicking a Gate or Moving Platform toggles a wire!
    if (this.pendingLinkFrom && this.pendingLinkFrom.type === 'switch') {
      if (this.pendingLinkFrom.key === key) {
        this.clearLinkSelection();
        return;
      }
      if (tile === TILES.LOCKED_DOOR || tile === TILES.MOVING_PLATFORM) {
        this.store.pushHistory();
        const existingIdx = contraptions.wires.findIndex(
          (w) => w.from === this.pendingLinkFrom.key && w.to === key
        );
        if (existingIdx >= 0) {
          contraptions.wires.splice(existingIdx, 1);
          this.onToast('Disconnected wire');
        } else {
          contraptions.wires.push({ from: this.pendingLinkFrom.key, to: key });
          this.onToast(
            tile === TILES.LOCKED_DOOR
              ? 'Wired Switch → Blast Gate!'
              : 'Wired Switch → Moving Platform!'
          );
        }
        this.store.notify('level-edit');
        this.onInspectContraption({ ...this.pendingLinkFrom });
        return;
      }
    }

    // If a Moving Platform is currently selected, clicking any other cell sets its destination!
    if (this.pendingLinkFrom && this.pendingLinkFrom.type === 'platform') {
      if (this.pendingLinkFrom.key === key) {
        this.clearLinkSelection();
        return;
      }
      this.store.pushHistory();
      const prev = contraptions.platforms[this.pendingLinkFrom.key] || { speed: 48 };
      const clampedEndC = Math.max(0, Math.min(p.cols - 2, c));
      contraptions.platforms[this.pendingLinkFrom.key] = {
        endC: clampedEndC,
        endR: r,
        speed: prev.speed || 48,
      };
      this.store.notify('level-edit');
      this.onToast(`Moving Platform path set to (${clampedEndC}, ${r})!`);
      this.onInspectContraption({ ...this.pendingLinkFrom });
      return;
    }

    // Otherwise select a configurable contraption at (c, r)
    if (tile === TILES.SWITCH) {
      this.pendingLinkFrom = { type: 'switch', c, r, key };
      this.onInspectContraption({ ...this.pendingLinkFrom });
    } else if (tile === TILES.MOVING_PLATFORM) {
      if (!contraptions.platforms[key]) {
        contraptions.platforms[key] = {
          endC: Math.min(p.cols - 2, c + 4),
          endR: r,
          speed: 48,
        };
      }
      this.pendingLinkFrom = { type: 'platform', c, r, key };
      this.onInspectContraption({ ...this.pendingLinkFrom });
    } else if (tile === TILES.SIGN) {
      this.pendingLinkFrom = { type: 'sign', c, r, key };
      this.onInspectContraption({ ...this.pendingLinkFrom });
    } else if (tile === TILES.WARP_DOOR) {
      this.pendingLinkFrom = { type: 'warp', c, r, key };
      this.onInspectContraption({ ...this.pendingLinkFrom });
    } else {
      this.clearLinkSelection();
      this.onToast('Tap a Switch, Moving Platform, Sign, or Warp Door to configure it.');
    }
  }

  ensureHistoryPushed() {
    if (!this.historyPushedForStroke) {
      this.store.pushHistory();
      this.historyPushedForStroke = true;
    }
  }

  paintCell(c, r, tileId) {
    const p = this.store.project;
    if (r < 0 || r >= p.rows || c < 0 || c >= p.cols) return;
    if (p.grid[r][c] === tileId) return;

    this.ensureHistoryPushed();

    // Enforce unique tiles (e.g. only one Hero Spawn per room)
    const info = TILE_BY_ID[tileId];
    if (info && info.unique) {
      for (let rr = 0; rr < p.rows; rr++) {
        for (let cc = 0; cc < p.cols; cc++) {
          if (p.grid[rr][cc] === tileId) {
            p.grid[rr][cc] = TILES.EMPTY;
            this.store.cleanupContraptionsAt(cc, rr);
          }
        }
      }
    }

    p.grid[r][c] = tileId;
    this.store.cleanupContraptionsAt(c, r);

    // Helpful defaults when placing new contraptions
    const room = this.store.getActiveRoom();
    const key = `${c},${r}`;
    if (tileId === TILES.MOVING_PLATFORM && !room.contraptions.platforms[key]) {
      room.contraptions.platforms[key] = {
        endC: Math.min(p.cols - 2, c + 4),
        endR: r,
        speed: 48,
      };
      if (!this.hintedContraptions.has('platform')) {
        this.hintedContraptions.add('platform');
        this.onToast('Tip: Use Link tool (L) to tap this platform & set its path!');
      }
    } else if (tileId === TILES.SWITCH && !this.hintedContraptions.has('switch')) {
      this.hintedContraptions.add('switch');
      this.onToast('Tip: Use Link tool (L) to wire this Switch to a Blast Gate or Platform!');
    } else if (tileId === TILES.SIGN && !room.contraptions.signs[key]) {
      room.contraptions.signs[key] = 'Watch your step!';
      if (!this.hintedContraptions.has('sign')) {
        this.hintedContraptions.add('sign');
        this.onToast('Tip: Use Link tool (L) and tap the Sign to write your own message!');
      }
    } else if (tileId === TILES.WARP_DOOR && !room.contraptions.warps[key]) {
      const nextRoom = p.rooms.length > 1 ? (p.activeRoomIndex + 1) % p.rooms.length : 0;
      room.contraptions.warps[key] = { targetRoom: nextRoom };
      if (!this.hintedContraptions.has('warp')) {
        this.hintedContraptions.add('warp');
        this.onToast('Tip: Use Link tool (L) to choose which room this Warp Door leads to!');
      }
    }

    if (this.pendingLinkFrom && this.pendingLinkFrom.key === key) {
      this.clearLinkSelection();
    }
  }

  paintLine(c0, r0, c1, r1, tileId) {
    const dc = Math.abs(c1 - c0);
    const dr = Math.abs(r1 - r0);
    const sc = c0 < c1 ? 1 : -1;
    const sr = r0 < r1 ? 1 : -1;
    let err = dc - dr;
    let c = c0;
    let r = r0;
    while (true) {
      this.paintCell(c, r, tileId);
      if (c === c1 && r === r1) break;
      const e2 = 2 * err;
      if (e2 > -dr) { err -= dr; c += sc; }
      if (e2 < dc) { err += dc; r += sr; }
    }
  }

  fillBox(a, b, tileId) {
    const p = this.store.project;
    const cMin = Math.max(0, Math.min(a.c, b.c));
    const cMax = Math.min(p.cols - 1, Math.max(a.c, b.c));
    const rMin = Math.max(0, Math.min(a.r, b.r));
    const rMax = Math.min(p.rows - 1, Math.max(a.r, b.r));
    if (cMin > cMax || rMin > rMax) return;

    const info = TILE_BY_ID[tileId];
    if (info && info.unique) {
      const clampedC = Math.max(0, Math.min(p.cols - 1, b.c));
      const clampedR = Math.max(0, Math.min(p.rows - 1, b.r));
      this.paintCell(clampedC, clampedR, tileId);
      return;
    }

    for (let r = rMin; r <= rMax; r++) {
      for (let c = cMin; c <= cMax; c++) {
        this.paintCell(c, r, tileId);
      }
    }
  }

  pickTile(c, r) {
    const p = this.store.project;
    if (r < 0 || r >= p.rows || c < 0 || c >= p.cols) return;
    const t = p.grid[r][c];
    if (t !== TILES.EMPTY && TILE_BY_ID[t]) {
      this.selectedTile = t;
      this.onSelectTile(t);
      this.setTool('paint');
      this.onToolChange('paint');
    }
  }

  parseCoordKey(key) {
    const [cs, rs] = key.split(',');
    return { c: Number(cs), r: Number(rs) };
  }

  render(ctx, viewW, viewH, ghostTrail = [], time = 0) {
    const p = this.store.project;
    const contraptions = p.contraptions || { wires: [], platforms: {}, signs: {}, warps: {} };
    this.clampCamera();

    drawWorldBackground(ctx, p.theme, this.camX, viewW, viewH, time);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(-Math.floor(this.camX), -Math.floor(this.camY));
    ctx.scale(this.zoom, this.zoom);

    const worldW = p.cols * TILE_SIZE;
    const worldH = p.rows * TILE_SIZE;

    // Subtle world bounds border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1 / this.zoom;
    ctx.strokeRect(0, 0, worldW, worldH);

    // Draw tile grid + NES/SNES screen guides (every 20 tiles)
    if (this.showGrid) {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1 / this.zoom;
      for (let c = 1; c < p.cols; c++) {
        ctx.moveTo(c * TILE_SIZE, 0);
        ctx.lineTo(c * TILE_SIZE, worldH);
      }
      for (let r = 1; r < p.rows; r++) {
        ctx.moveTo(0, r * TILE_SIZE);
        ctx.lineTo(worldW, r * TILE_SIZE);
      }
      ctx.stroke();

      // Screen divider guides
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(230, 168, 37, 0.22)';
      ctx.beginPath();
      for (let c = 20; c < p.cols; c += 20) {
        ctx.moveTo(c * TILE_SIZE, 0);
        ctx.lineTo(c * TILE_SIZE, worldH);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Draw Moving Platform travel tracks behind tiles so paths are always clear
    for (const [key, cfg] of Object.entries(contraptions.platforms || {})) {
      const start = this.parseCoordKey(key);
      if (p.grid[start.r]?.[start.c] !== TILES.MOVING_PLATFORM) continue;
      const sx = start.c * TILE_SIZE + TILE_SIZE;
      const sy = start.r * TILE_SIZE + 4;
      const ex = cfg.endC * TILE_SIZE + TILE_SIZE;
      const ey = cfg.endR * TILE_SIZE + 4;
      const isSelected = this.pendingLinkFrom?.type === 'platform' && this.pendingLinkFrom.key === key;

      ctx.save();
      ctx.strokeStyle = isSelected ? '#ffd23f' : 'rgba(115, 230, 224, 0.72)';
      ctx.lineWidth = (isSelected ? 2 : 1.4) / this.zoom;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ghost platform box at destination
      ctx.fillStyle = isSelected ? 'rgba(255, 210, 63, 0.22)' : 'rgba(115, 230, 224, 0.18)';
      ctx.strokeStyle = isSelected ? '#ffd23f' : 'rgba(115, 230, 224, 0.75)';
      ctx.fillRect(cfg.endC * TILE_SIZE, cfg.endR * TILE_SIZE, TILE_SIZE * 2, 8);
      ctx.strokeRect(cfg.endC * TILE_SIZE, cfg.endR * TILE_SIZE, TILE_SIZE * 2, 8);
      ctx.restore();
    }

    // Draw visible tiles (draw bosses in a second pass so 2x sprite never gets clipped by adjacent tiles)
    const startC = Math.max(0, Math.floor(this.camX / (TILE_SIZE * this.zoom)) - 2);
    const endC = Math.min(p.cols - 1, Math.ceil((this.camX + viewW) / (TILE_SIZE * this.zoom)) + 2);
    const startR = Math.max(0, Math.floor(this.camY / (TILE_SIZE * this.zoom)) - 2);
    const endR = Math.min(p.rows - 1, Math.ceil((this.camY + viewH) / (TILE_SIZE * this.zoom)) + 2);
    const bossesToDraw = [];

    for (let r = startR; r <= endR; r++) {
      for (let c = startC; c <= endC; c++) {
        const t = p.grid[r][c];
        if (t === TILES.EMPTY) continue;
        if (t === TILES.ENEMY_BOSS) {
          bossesToDraw.push({ c, r });
          continue;
        }
        const info = TILE_BY_ID[t];
        if (!info) continue;
        const spr = this.spriteRenderer.getCanvas(info.sprite);
        if (spr) {
          if (t === TILES.MOVING_PLATFORM) {
            ctx.drawImage(spr, c * TILE_SIZE, r * TILE_SIZE);
            ctx.drawImage(spr, (c + 1) * TILE_SIZE, r * TILE_SIZE);
          } else {
            ctx.drawImage(spr, c * TILE_SIZE, r * TILE_SIZE);
          }
        }

        // Compact badges for Warp Doors & Signs
        if (t === TILES.WARP_DOOR) {
          const warp = contraptions.warps?.[`${c},${r}`];
          const destNum = (warp ? warp.targetRoom : 0) + 1;
          ctx.save();
          ctx.fillStyle = 'rgba(13, 18, 28, 0.88)';
          ctx.fillRect(c * TILE_SIZE - 1, r * TILE_SIZE - 7, 18, 8);
          ctx.strokeStyle = 'rgba(115, 200, 255, 0.85)';
          ctx.lineWidth = 0.8 / this.zoom;
          ctx.strokeRect(c * TILE_SIZE - 1, r * TILE_SIZE - 7, 18, 8);
          ctx.fillStyle = '#73c8ff';
          ctx.font = 'bold 6px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`→${destNum}`, c * TILE_SIZE + 8, r * TILE_SIZE - 2.8);
          ctx.restore();
        } else if (t === TILES.SIGN && contraptions.signs?.[`${c},${r}`]) {
          ctx.fillStyle = '#ffd23f';
          ctx.beginPath();
          ctx.arc(c * TILE_SIZE + 13, r * TILE_SIZE + 3, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Draw 2x Arena Bosses so creators see their true arena scale
    const bossSpr = this.spriteRenderer.getCanvas('enemy_boss');
    if (bossSpr) {
      for (const b of bossesToDraw) {
        ctx.drawImage(bossSpr, b.c * TILE_SIZE - 8, b.r * TILE_SIZE - 16, TILE_SIZE * 2, TILE_SIZE * 2);
      }
    }

    // Draw Switch -> Gate / Moving Platform visual wires
    for (const wire of contraptions.wires || []) {
      const from = this.parseCoordKey(wire.from);
      const to = this.parseCoordKey(wire.to);
      const fx = from.c * TILE_SIZE + 8;
      const fy = from.r * TILE_SIZE + 8;
      const tx = to.c * TILE_SIZE + 8;
      const ty = to.r * TILE_SIZE + 8;
      const isHighlighted =
        this.pendingLinkFrom?.type === 'switch' && this.pendingLinkFrom.key === wire.from;
      const midX = (fx + tx) / 2;
      const midY = Math.min(fy, ty) - 10;

      ctx.save();
      ctx.strokeStyle = isHighlighted ? '#ffd23f' : 'rgba(115, 230, 224, 0.85)';
      ctx.lineWidth = (isHighlighted ? 2.2 : 1.5) / this.zoom;
      ctx.setLineDash([3, 2.5]);
      ctx.lineDashOffset = -time * 12;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(midX, midY, tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = isHighlighted ? '#ffd23f' : '#73e6e0';
      ctx.beginPath();
      ctx.arc(fx, fy, 2.3, 0, Math.PI * 2);
      ctx.arc(tx, ty, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active Link selection pulse + rubber-band preview line
    if (this.pendingLinkFrom) {
      const sel = this.pendingLinkFrom;
      const pulse = 0.65 + Math.sin(time * 7) * 0.35;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 210, 63, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 2 / this.zoom;
      const boxW = sel.type === 'platform' ? TILE_SIZE * 2 : TILE_SIZE;
      ctx.strokeRect(sel.c * TILE_SIZE - 1, sel.r * TILE_SIZE - 1, boxW + 2, TILE_SIZE + 2);

      if (
        this.tool === 'link' &&
        (sel.type === 'switch' || sel.type === 'platform') &&
        this.hoverCell &&
        this.hoverCell.c >= 0 &&
        this.hoverCell.c < p.cols &&
        this.hoverCell.r >= 0 &&
        this.hoverCell.r < p.rows
      ) {
        const sx = sel.c * TILE_SIZE + (sel.type === 'platform' ? TILE_SIZE : 8);
        const sy = sel.r * TILE_SIZE + 8;
        const hx = this.hoverCell.c * TILE_SIZE + 8;
        const hy = this.hoverCell.r * TILE_SIZE + 8;
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = 1.6 / this.zoom;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(hx, hy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Mario Maker Jump Ghost Trail from last playtest!
    if (this.showGhost && ghostTrail && ghostTrail.length > 1) {
      for (let i = 0; i < ghostTrail.length; i++) {
        const pt = ghostTrail[i];
        const alpha = 0.2 + (i / ghostTrail.length) * 0.55;
        ctx.fillStyle = pt.air
          ? `rgba(255, 210, 63, ${alpha.toFixed(2)})`
          : `rgba(115, 200, 255, ${(alpha * 0.7).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.air ? 2.4 : 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Box fill live preview (mouse drag OR gamepad two-corner box fill!)
    const activeBoxOrigin =
      (this.activePointerId !== null && this.activeAction === 'box' && this.boxStart) ||
      (this.gamepadCursor.active && this.tool === 'box' && this.gamepadBoxStart) ||
      null;

    if (activeBoxOrigin && this.hoverCell) {
      const cMin = Math.max(0, Math.min(activeBoxOrigin.c, this.hoverCell.c));
      const cMax = Math.min(p.cols - 1, Math.max(activeBoxOrigin.c, this.hoverCell.c));
      const rMin = Math.max(0, Math.min(activeBoxOrigin.r, this.hoverCell.r));
      const rMax = Math.min(p.rows - 1, Math.max(activeBoxOrigin.r, this.hoverCell.r));
      ctx.fillStyle = 'rgba(230, 168, 37, 0.22)';
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 1.5 / this.zoom;
      ctx.fillRect(cMin * TILE_SIZE, rMin * TILE_SIZE, (cMax - cMin + 1) * TILE_SIZE, (rMax - rMin + 1) * TILE_SIZE);
      ctx.strokeRect(cMin * TILE_SIZE, rMin * TILE_SIZE, (cMax - cMin + 1) * TILE_SIZE, (rMax - rMin + 1) * TILE_SIZE);
    } else if (
      this.hoverCell &&
      (this.gamepadCursor.active || (this.tool !== 'pan' && !this.spacePanning)) &&
      this.hoverCell.c >= 0 &&
      this.hoverCell.c < p.cols &&
      this.hoverCell.r >= 0 &&
      this.hoverCell.r < p.rows
    ) {
      const x = this.hoverCell.c * TILE_SIZE;
      const y = this.hoverCell.r * TILE_SIZE;
      if (this.tool === 'paint' || this.tool === 'box') {
        const info = TILE_BY_ID[this.selectedTile];
        const spr = info && this.spriteRenderer.getCanvas(info.sprite);
        if (spr) {
          ctx.globalAlpha = this.gamepadCursor.active ? 0.65 : 0.55;
          if (this.selectedTile === TILES.ENEMY_BOSS) {
            ctx.drawImage(spr, x - 8, y - 16, TILE_SIZE * 2, TILE_SIZE * 2);
          } else if (this.selectedTile === TILES.MOVING_PLATFORM) {
            ctx.drawImage(spr, x, y);
            ctx.drawImage(spr, x + TILE_SIZE, y);
          } else {
            ctx.drawImage(spr, x, y);
          }
          ctx.globalAlpha = 1;
        }
      }

      const cursorColor =
        this.tool === 'erase' || this.gamepadStrokeAction === 'erase'
          ? '#ff6b66'
          : this.tool === 'link' || this.tool === 'pick'
            ? '#73e6e0'
            : '#ffd23f';

      ctx.strokeStyle = cursorColor;
      ctx.lineWidth = (this.gamepadCursor.active ? 1.8 : 1.5) / this.zoom;
      ctx.strokeRect(x, y, TILE_SIZE, TILE_SIZE);

      // Animated high-contrast corner reticle brackets when building with a controller
      if (this.gamepadCursor.active) {
        const pulse = 1.6 + Math.sin(time * 7) * 0.9;
        const arm = 4.5;
        const x0 = x - pulse;
        const y0 = y - pulse;
        const x1 = x + TILE_SIZE + pulse;
        const y1 = y + TILE_SIZE + pulse;

        ctx.save();
        ctx.strokeStyle = '#0c101b';
        ctx.lineWidth = 3.2 / this.zoom;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
        // Top-right
        ctx.moveTo(x1 - arm, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + arm);
        // Bottom-left
        ctx.moveTo(x0, y1 - arm); ctx.lineTo(x0, y1); ctx.lineTo(x0 + arm, y1);
        // Bottom-right
        ctx.moveTo(x1 - arm, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - arm);
        ctx.stroke();

        ctx.strokeStyle = cursorColor;
        ctx.lineWidth = 1.8 / this.zoom;
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();

    // Interactive Retro Mini-Map Navigator (bottom-right)
    this.renderMiniMap(ctx, viewW, viewH);
  }

  renderMiniMap(ctx, viewW, viewH) {
    const mm = this.getMiniMapRect(viewW, viewH);
    if (!mm) return;
    const p = this.store.project;

    ctx.save();
    // Chassis panel
    ctx.fillStyle = 'rgba(13, 17, 25, 0.84)';
    ctx.fillRect(mm.x - 4, mm.y - 4, mm.w + 8, mm.h + 8);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(mm.x - 4, mm.y - 4, mm.w + 8, mm.h + 8);

    // Tile dots
    const sx = mm.scaleX;
    const sy = mm.scaleY;
    const pw = Math.max(1, Math.ceil(sx));
    const ph = Math.max(1, Math.ceil(sy));

    for (let r = 0; r < p.rows; r++) {
      const row = p.grid[r];
      for (let c = 0; c < p.cols; c++) {
        const t = row[c];
        if (t === TILES.EMPTY) continue;
        let color = '#60708a';
        if (t === TILES.GRASS) color = '#4ac96b';
        else if (t === TILES.DIRT || t === TILES.BRICK || t === TILES.CRUMBLE) color = '#b57445';
        else if (t === TILES.ICE) color = '#7fd4ff';
        else if (t === TILES.LAVA || t === TILES.SPIKE) color = '#e84138';
        else if (t === TILES.SPAWN) color = '#73e6e0';
        else if (t === TILES.GOAL) color = '#ffd23f';
        else if (t === TILES.WARP_DOOR) color = '#b388ff';
        else if (t === TILES.ENEMY_BOSS) color = '#ff3b5c';
        else if (t === TILES.COIN || t === TILES.KEY || t === TILES.QUESTION) color = '#ffd23f';
        else if (t >= 30) color = '#ff7b54';
        ctx.fillStyle = color;
        ctx.fillRect(mm.x + c * sx, mm.y + r * sy, pw, ph);
      }
    }

    // Current viewport window rectangle
    const worldW = p.cols * TILE_SIZE * this.zoom;
    const worldH = p.rows * TILE_SIZE * this.zoom;
    const vx = mm.x + (Math.max(0, this.camX) / worldW) * mm.w;
    const vy = mm.y + (Math.max(0, this.camY) / worldH) * mm.h;
    const vw = Math.min(mm.w, (viewW / worldW) * mm.w);
    const vh = Math.min(mm.h, (viewH / worldH) * mm.h);

    ctx.fillStyle = 'rgba(255, 210, 63, 0.14)';
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 1.25;
    ctx.fillRect(vx, vy, Math.max(6, vw), Math.max(6, vh));
    ctx.strokeRect(vx, vy, Math.max(6, vw), Math.max(6, vh));

    ctx.restore();
  }
}
