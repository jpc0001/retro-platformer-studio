import { TILE_SIZE, SPRITE_GROUPS, COLOR_PALETTES } from './constants.js';
import { createDefaultSprites } from './defaultSprites.js';

export class PixelEditor {
  constructor({ canvas, previewCanvas, store, spriteRenderer, onSpriteUpdated }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.previewCanvas = previewCanvas;
    this.previewCtx = previewCanvas.getContext('2d');
    this.store = store;
    this.spriteRenderer = spriteRenderer;
    this.onSpriteUpdated = onSpriteUpdated || (() => {});

    this.currentKey = 'hero_idle';
    this.tool = 'pencil'; // pencil | eraser | bucket | pick
    this.color = '#e84138';
    this.paletteName = 'nes';
    this.mirrorX = false;
    this.onionSkin = true;

    this.isDrawing = false;
    this.historyPushed = false;
    this.previewTick = 0;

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
    this.render();
  }

  setTool(tool) {
    this.tool = tool;
  }

  setColor(hex) {
    this.color = hex;
    const swatch = document.getElementById('active-color-swatch');
    const hexEl = document.getElementById('active-color-hex');
    const input = document.getElementById('custom-color-input');
    if (swatch) swatch.style.background = hex;
    if (hexEl) hexEl.textContent = hex.toUpperCase();
    if (input) input.value = hex;
  }

  setPalette(name) {
    this.paletteName = name;
    this.renderPaletteSwatches();
  }

  renderPaletteSwatches() {
    const container = document.getElementById('color-swatches');
    if (!container) return;
    container.innerHTML = '';
    const colors = COLOR_PALETTES[this.paletteName] || COLOR_PALETTES.nes;
    for (const hex of colors) {
      const btn = document.createElement('button');
      btn.className = 'swatch-btn' + (hex.toLowerCase() === this.color.toLowerCase() ? ' active' : '');
      btn.style.background = hex;
      btn.title = hex;
      btn.addEventListener('click', () => {
        this.setColor(hex);
        this.setTool('pencil');
        document.querySelectorAll('[data-art-tool]').forEach((b) => {
          b.classList.toggle('active', b.dataset.artTool === 'pencil');
        });
        this.renderPaletteSwatches();
      });
      container.appendChild(btn);
    }
  }

  getGrid() {
    return this.store.project.sprites[this.currentKey];
  }

  pointerToPixel(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * TILE_SIZE);
    const y = Math.floor(((clientY - rect.top) / rect.height) * TILE_SIZE);
    return { x, y };
  }

  bindCanvasEvents() {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      const { x, y } = this.pointerToPixel(e.clientX, e.clientY);
      if (x < 0 || x >= TILE_SIZE || y < 0 || y >= TILE_SIZE) return;

      if (e.button === 2) {
        this.isDrawing = true;
        this.historyPushed = false;
        this.applyPixel(x, y, null);
        return;
      }

      if (this.tool === 'pick') {
        const picked = this.getGrid()[y][x];
        if (picked) {
          this.setColor(picked);
          this.setTool('pencil');
          document.querySelectorAll('[data-art-tool]').forEach((b) => {
            b.classList.toggle('active', b.dataset.artTool === 'pencil');
          });
          this.renderPaletteSwatches();
        }
        return;
      }

      if (this.tool === 'bucket') {
        this.store.pushHistory();
        this.floodFill(x, y, this.color);
        this.commitSpriteChange();
        return;
      }

      this.isDrawing = true;
      this.historyPushed = false;
      this.applyPixel(x, y, this.tool === 'eraser' ? null : this.color);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isDrawing) return;
      const { x, y } = this.pointerToPixel(e.clientX, e.clientY);
      if (x < 0 || x >= TILE_SIZE || y < 0 || y >= TILE_SIZE) return;
      const val = e.buttons === 2 || this.tool === 'eraser' ? null : this.color;
      this.applyPixel(x, y, val);
    });

    const endDraw = () => {
      if (!this.isDrawing) return;
      this.isDrawing = false;
      if (this.historyPushed) {
        this.store.notify('sprite-edit');
      }
      this.historyPushed = false;
    };

    this.canvas.addEventListener('pointerup', endDraw);
    this.canvas.addEventListener('pointercancel', endDraw);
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

  floodFill(startX, startY, fillColor) {
    const grid = this.getGrid();
    const target = grid[startY][startX];
    if (target === fillColor) return;
    const stack = [[startX, startY]];
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || x >= TILE_SIZE || y < 0 || y >= TILE_SIZE) continue;
      if (grid[y][x] !== target) continue;
      grid[y][x] = fillColor;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
  }

  flipHorizontal() {
    this.store.pushHistory();
    const grid = this.getGrid();
    for (let y = 0; y < TILE_SIZE; y++) {
      grid[y].reverse();
    }
    this.commitSpriteChange();
  }

  clearCurrent() {
    this.store.pushHistory();
    const grid = this.getGrid();
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        grid[y][x] = null;
      }
    }
    this.commitSpriteChange();
  }

  resetCurrent() {
    const defaults = createDefaultSprites();
    if (!defaults[this.currentKey]) return;
    this.store.pushHistory();
    this.store.project.sprites[this.currentKey] = defaults[this.currentKey];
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
      const frames = ['hero_idle', 'hero_run', 'hero_idle', 'hero_jump'];
      const idx = Math.floor(time * 4) % frames.length;
      const spr = this.spriteRenderer.getCanvas(frames[idx]);
      if (spr) {
        const yOff = idx === 3 ? 8 : 16;
        pctx.drawImage(spr, 16, yOff, 64, 64);
      }
      // Little ground strip
      const grass = this.spriteRenderer.getCanvas('grass');
      if (grass) {
        pctx.drawImage(grass, 0, 80, 32, 32);
        pctx.drawImage(grass, 32, 80, 32, 32);
        pctx.drawImage(grass, 64, 80, 32, 32);
      }
    } else if (['grass', 'dirt', 'brick', 'stone', 'cracked', 'ice'].includes(this.currentKey)) {
      // Show 2x2 tiled block preview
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
