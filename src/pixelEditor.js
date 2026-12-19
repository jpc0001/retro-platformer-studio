import { TILE_SIZE, SPRITE_GROUPS, COLOR_PALETTES } from './constants.js';
import { createDefaultSprites } from './defaultSprites.js';

export class PixelEditor {
  constructor({ canvas, previewCanvas, store, spriteRenderer, onSpriteUpdated, onToolChange }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.previewCanvas = previewCanvas;
    this.previewCtx = previewCanvas.getContext('2d');
    this.store = store;
    this.spriteRenderer = spriteRenderer;
    this.onSpriteUpdated = onSpriteUpdated || (() => {});
    this.onToolChange = onToolChange || (() => {});

    this.currentKey = 'hero_idle';
    this.tool = 'pencil'; // pencil | eraser | bucket | pick
    this.color = '#e84138';
    this.paletteName = 'nes';
    this.mirrorX = false;
    this.onionSkin = true;

    this.activePointerId = null;
    this.strokeValue = null;
    this.lastPixel = null;
    this.historyPushed = false;

    this.spriteMetaMap = new Map();
    for (const grp of SPRITE_GROUPS) {
      for (const item of grp.items) {
        this.spriteMetaMap.set(item.key, item);
      }
    }

    this.bindCanvasEvents();
  }

  selectSprite(key) {
    this.currentKey = key;
    const meta = this.spriteMetaMap.get(key);
    const badge = document.getElementById('art-editing-name');
    if (badge) badge.textContent = (meta ? meta.name : key).toUpperCase();
    const label = document.getElementById('art-preview-label');
    if (label) {
      label.textContent = key.startsWith('hero_')
        ? 'Live Animated Hero Cycle'
        : `${meta ? meta.name : key} (Live 4×)`;
    }
    const onionBtn = document.getElementById('art-toggle-onion');
    if (onionBtn) {
      const hasOnion = Boolean(meta && meta.onionBase);
      onionBtn.disabled = !hasOnion;
      onionBtn.title = hasOnion
        ? 'Show previous Hero frame faintly behind this animation frame'
        : 'Onion skin is available when editing Hero Run 1, Run 2, Jump, or Shoot';
    }
    this.render();
  }

  setTool(tool) {
    this.tool = tool;
  }

  setColor(hex) {
    this.color = hex.toLowerCase();
    const swatch = document.getElementById('active-color-swatch');
    const hexEl = document.getElementById('active-color-hex');
    const input = document.getElementById('custom-color-input');
    if (swatch) swatch.style.background = this.color;
    if (hexEl) hexEl.textContent = this.color.toUpperCase();
    if (input) input.value = this.color;
  }

  setPalette(name) {
    this.paletteName = name;
    this.renderPaletteSwatches();
  }

  renderPaletteSwatches() {
    const container = document.getElementById('color-swatches');
    if (!container) return;
    container.textContent = '';
    const colors = COLOR_PALETTES[this.paletteName] || COLOR_PALETTES.nes;
    for (const hex of colors) {
      const btn = document.createElement('button');
      btn.className = 'swatch-btn' + (hex.toLowerCase() === this.color.toLowerCase() ? ' active' : '');
      btn.style.background = hex;
      btn.title = hex;
      btn.setAttribute('aria-label', `Select color ${hex}`);
      btn.addEventListener('click', () => {
        this.setColor(hex);
        this.setTool('pencil');
        this.onToolChange('pencil');
        this.renderPaletteSwatches();
      });
      container.appendChild(btn);
    }
  }

  getGrid() {
    return this.store.project.sprites[this.currentKey] || null;
  }

  pointerToPixel(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * TILE_SIZE);
    const y = Math.floor(((clientY - rect.top) / rect.height) * TILE_SIZE);
    return { x, y };
  }

  cancelStroke() {
    if (this.activePointerId !== null) {
      try {
        this.canvas.releasePointerCapture(this.activePointerId);
      } catch {
        // ignore
      }
    }
    if (this.historyPushed) {
      this.store.notify('sprite-edit');
    }
    this.activePointerId = null;
    this.lastPixel = null;
    this.historyPushed = false;
  }

  bindCanvasEvents() {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.activePointerId !== null) return;
      if (e.button > 2) return;
      const grid = this.getGrid();
      if (!grid) return;

      const { x, y } = this.pointerToPixel(e.clientX, e.clientY);
      if (x < 0 || x >= TILE_SIZE || y < 0 || y >= TILE_SIZE) return;

      if (e.button === 0 && this.tool === 'pick') {
        const picked = grid[y]?.[x];
        if (picked) {
          this.setColor(picked);
          this.setTool('pencil');
          this.onToolChange('pencil');
          this.renderPaletteSwatches();
        }
        return;
      }

      if (e.button === 0 && this.tool === 'bucket') {
        const changed = this.floodFillWithHistory(x, y, this.color);
        if (changed) this.commitSpriteChange();
        return;
      }

      this.activePointerId = e.pointerId;
      this.historyPushed = false;
      this.strokeValue = e.button === 2 || this.tool === 'eraser' ? null : this.color;
      this.lastPixel = { x, y };
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      this.applyPixel(x, y, this.strokeValue);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.activePointerId === null || e.pointerId !== this.activePointerId) return;
      const { x, y } = this.pointerToPixel(e.clientX, e.clientY);
      if (x < 0 || x >= TILE_SIZE || y < 0 || y >= TILE_SIZE) return;
      if (this.lastPixel) {
        this.applyLine(this.lastPixel.x, this.lastPixel.y, x, y, this.strokeValue);
      } else {
        this.applyPixel(x, y, this.strokeValue);
      }
      this.lastPixel = { x, y };
    });

    const endDraw = (e) => {
      if (this.activePointerId === null || e.pointerId !== this.activePointerId) return;
      this.cancelStroke();
    };

    this.canvas.addEventListener('pointerup', endDraw);
    this.canvas.addEventListener('pointercancel', endDraw);
  }

  applyLine(x0, y0, x1, y1, color) {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0;
    let y = y0;
    while (true) {
      this.applyPixel(x, y, color);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
    }
  }

  applyPixel(x, y, color) {
    const grid = this.getGrid();
    if (!grid) return;

    const mirrorCol = TILE_SIZE - 1 - x;
    const changedPrimary = grid[y][x] !== color;
    const changedMirror = this.mirrorX && grid[y][mirrorCol] !== color;
    if (!changedPrimary && !changedMirror) return;

    if (!this.historyPushed) {
      this.store.pushHistory();
      this.historyPushed = true;
    }

    grid[y][x] = color;
    if (this.mirrorX) grid[y][mirrorCol] = color;

    this.spriteRenderer.updateSprite(this.currentKey, grid);
    this.onSpriteUpdated(this.currentKey);
    this.render();
  }

  floodFillWithHistory(startX, startY, fillColor) {
    const grid = this.getGrid();
    if (!grid) return false;
    const normFill = fillColor.toLowerCase();
    const seeds = [[startX, startY]];
    if (this.mirrorX) seeds.push([TILE_SIZE - 1 - startX, startY]);

    // Check if any seed actually changes pixels before pushing history
    const willChange = seeds.some(([sx, sy]) => (grid[sy]?.[sx] || null) !== normFill);
    if (!willChange) return false;

    this.store.pushHistory();
    for (const [sx, sy] of seeds) {
      this.floodFillRegion(grid, sx, sy, normFill);
    }
    return true;
  }

  floodFillRegion(grid, startX, startY, fillColor) {
    const target = grid[startY][startX];
    if (target === fillColor) return;
    const visited = new Uint8Array(TILE_SIZE * TILE_SIZE);
    const stack = [[startX, startY]];
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || x >= TILE_SIZE || y < 0 || y >= TILE_SIZE) continue;
      const idx = y * TILE_SIZE + x;
      if (visited[idx]) continue;
      if (grid[y][x] !== target) continue;
      visited[idx] = 1;
      grid[y][x] = fillColor;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
  }

  flipHorizontal() {
    const grid = this.getGrid();
    if (!grid) return;
    this.store.pushHistory();
    for (let y = 0; y < TILE_SIZE; y++) {
      grid[y].reverse();
    }
    this.commitSpriteChange();
  }

  clearCurrent() {
    const grid = this.getGrid();
    if (!grid) return;
    const hasPixels = grid.some((row) => row.some((px) => px !== null));
    if (!hasPixels) return;
    this.store.pushHistory();
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        grid[y][x] = null;
      }
    }
    this.commitSpriteChange();
  }

  resetCurrent() {
    const defaults = createDefaultSprites();
    const defGrid = defaults[this.currentKey];
    const current = this.getGrid();
    if (!defGrid || !current) return;
    if (JSON.stringify(current) === JSON.stringify(defGrid)) return;
    this.store.pushHistory();
    this.store.project.sprites[this.currentKey] = defGrid;
    this.commitSpriteChange();
  }

  commitSpriteChange() {
    this.spriteRenderer.updateSprite(this.currentKey, this.getGrid());
    this.onSpriteUpdated(this.currentKey);
    this.store.notify('sprite-edit');
    this.render();
  }

  render() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cell = w / TILE_SIZE;

    // Subtle transparency checkerboard
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#181c26' : '#202634';
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }

    // Optional onion-skinning for animation frames
    const meta = this.spriteMetaMap.get(this.currentKey);
    if (this.onionSkin && meta && meta.onionBase) {
      const baseGrid = this.store.project.sprites[meta.onionBase];
      if (baseGrid) {
        ctx.save();
        ctx.globalAlpha = 0.25;
        for (let y = 0; y < TILE_SIZE; y++) {
          for (let x = 0; x < TILE_SIZE; x++) {
            const col = baseGrid[y][x];
            if (col) {
              ctx.fillStyle = col;
              ctx.fillRect(x * cell, y * cell, cell, cell);
            }
          }
        }
        ctx.restore();
      }
    }

    // Current sprite pixels
    const grid = this.getGrid();
    if (grid) {
      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          const col = grid[y][x];
          if (col) {
            ctx.fillStyle = col;
            ctx.fillRect(x * cell, y * cell, cell, cell);
          }
        }
      }
    }

    // Grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < TILE_SIZE; i++) {
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, h);
      ctx.moveTo(0, i * cell);
      ctx.lineTo(w, i * cell);
    }
    ctx.stroke();

    // Mirror X center symmetry guide
    if (this.mirrorX) {
      ctx.strokeStyle = 'rgba(230, 168, 37, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w / 2, h);
      ctx.stroke();
    }
  }

  renderPreview(time) {
    const pctx = this.previewCtx;
    const pw = this.previewCanvas.width;
    const ph = this.previewCanvas.height;
    pctx.clearRect(0, 0, pw, ph);
    pctx.imageSmoothingEnabled = false;

    if (this.currentKey.startsWith('hero_')) {
      const frames = ['hero_idle', 'hero_run', 'hero_run2', 'hero_jump', 'hero_shoot'];
      const idx = Math.floor(time * 4) % frames.length;
      const spr = this.spriteRenderer.getCanvas(frames[idx]);
      if (spr) {
        const yOff = idx === 3 ? 8 : 16;
        pctx.drawImage(spr, 16, yOff, 64, 64);
      }
      const grass = this.spriteRenderer.getCanvas('grass');
      if (grass) {
        pctx.drawImage(grass, 0, 80, 32, 32);
        pctx.drawImage(grass, 32, 80, 32, 32);
        pctx.drawImage(grass, 64, 80, 32, 32);
      }
    } else if (['grass', 'dirt', 'brick', 'stone', 'cracked', 'ice', 'crumble'].includes(this.currentKey)) {
      const spr = this.spriteRenderer.getCanvas(this.currentKey);
      if (spr) {
        pctx.drawImage(spr, 16, 16, 32, 32);
        pctx.drawImage(spr, 48, 16, 32, 32);
        pctx.drawImage(spr, 16, 48, 32, 32);
        pctx.drawImage(spr, 48, 48, 32, 32);
      }
    } else {
      const spr = this.spriteRenderer.getCanvas(this.currentKey);
      if (spr) pctx.drawImage(spr, 16, 16, 64, 64);
    }
  }
}
