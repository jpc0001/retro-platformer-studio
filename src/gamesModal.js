import { TILE_SIZE, TILES, TILE_BY_ID, WORLD_THEMES } from './constants.js';
import { SpriteRenderer } from './defaultSprites.js';
import { drawWorldBackground } from './engine.js';

function formatRelativeTime(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Renders a crisp pixel-art preview of a saved game's starting area, tiles, and custom Hero sprite.
 */
function renderGameThumbnail(canvas, project) {
  const w = 224;
  const h = 96;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  drawWorldBackground(ctx, project.theme, 0, w, h, 0);

  const renderer = new SpriteRenderer(project.sprites);
  const scale = 0.5; // 8px per 16x16 tile -> 28x12 tiles visible
  const tilePx = TILE_SIZE * scale;
  const visCols = Math.ceil(w / tilePx);
  const visRows = Math.ceil(h / tilePx);

  // Locate Hero Spawn so the thumbnail centers around the starting action
  let spawnC = 2;
  let spawnR = Math.max(0, project.rows - 4);
  for (let r = 0; r < project.rows; r++) {
    for (let c = 0; c < project.cols; c++) {
      if (project.grid[r][c] === TILES.SPAWN) {
        spawnC = c;
        spawnR = r;
        break;
      }
    }
  }

  const startC = Math.max(0, Math.min(Math.max(0, project.cols - visCols), spawnC - 4));
  const startR = Math.max(0, Math.min(Math.max(0, project.rows - visRows), spawnR - Math.floor(visRows * 0.65)));

  for (let r = startR; r < Math.min(project.rows, startR + visRows); r++) {
    for (let c = startC; c < Math.min(project.cols, startC + visCols); c++) {
      const t = project.grid[r][c];
      if (t === TILES.EMPTY) continue;
      const x = (c - startC) * tilePx;
      const y = (r - startR) * tilePx;

      if (t === TILES.SPAWN) {
        const heroSpr = renderer.getCanvas('hero_idle');
        if (heroSpr) ctx.drawImage(heroSpr, x, y, tilePx, tilePx);
        continue;
      }

      const info = TILE_BY_ID[t];
      const spr = info && renderer.getCanvas(info.sprite);
      if (spr) {
        ctx.drawImage(spr, x, y, tilePx, tilePx);
      }
    }
  }
}

export class GamesModal {
  constructor({ store, onBeforeOpen, onPlayGame, onShareGame, onToast, onRequestImport }) {
    this.store = store;
    this.onBeforeOpen = onBeforeOpen || (() => {});
    this.onPlayGame = onPlayGame || (() => {});
    this.onShareGame = onShareGame || (() => {});
    this.onToast = onToast || (() => {});
    this.onRequestImport = onRequestImport || (() => {});

    this.modalEl = document.getElementById('games-modal');
    this.gridEl = document.getElementById('games-grid');
    this.statsEl = document.getElementById('games-storage-stats');
    this.countBadgeEl = document.getElementById('games-count-badge');
    this.templateSelect = document.getElementById('modal-new-template');

    this.pendingDeleteId = null;
    this.pendingDeleteTimer = null;
    this.renamingId = null;

    this.bindEvents();
    this.syncCountBadge();
  }

  isOpen() {
    return !this.modalEl.classList.contains('hidden');
  }

  open() {
    this.onBeforeOpen();
    this.pendingDeleteId = null;
    this.renamingId = null;
    this.modalEl.classList.remove('hidden');
    this.render();
  }

  close() {
    this.pendingDeleteId = null;
    this.renamingId = null;
    clearTimeout(this.pendingDeleteTimer);
    this.modalEl.classList.add('hidden');
  }

  syncCountBadge() {
    if (this.countBadgeEl) {
      this.countBadgeEl.textContent = String(this.store.getGameCount());
    }
  }

  bindEvents() {
    document.getElementById('btn-open-games').addEventListener('click', () => this.open());
    document.getElementById('btn-close-games-modal').addEventListener('click', () => this.close());

    // Close when clicking dark backdrop outside modal shell
    this.modalEl.addEventListener('click', (e) => {
      if (e.target === this.modalEl) this.close();
    });

    document.getElementById('btn-modal-new-game').addEventListener('click', () => {
      const tpl = this.templateSelect.value;
      const res = this.store.createGame(tpl);
      if (!res.ok) {
        this.onToast(res.error);
        return;
      }
      this.onToast(`Created "${res.slot.project.title}"!`);
      this.close();
    });

    document.getElementById('btn-modal-clone-active').addEventListener('click', () => {
      const activeId = this.store.getActiveId();
      const res = this.store.cloneGame(activeId, { switchToCopy: false });
      if (!res.ok) {
        this.onToast(res.error);
        return;
      }
      this.onToast(`Cloned "${res.slot.project.title}"!`);
      this.render();
    });

    document.getElementById('btn-modal-import-json').addEventListener('click', () => {
      this.onRequestImport();
    });
  }

  render() {
    this.syncCountBadge();
    if (!this.isOpen()) return;

    const games = this.store.listGames();
    const stats = this.store.getStorageStats();
    if (this.statsEl) {
      this.statsEl.textContent = `${stats.count} / ${stats.maxSlots} slots · ~${stats.kb} KB in browser localStorage`;
    }

    this.gridEl.textContent = '';

    for (const game of games) {
      const card = document.createElement('article');
      card.className = 'game-card' + (game.isActive ? ' active-card' : '');
      card.dataset.gameId = game.id;

      // Live pixel-art preview thumbnail
      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'game-card-thumb-wrap';
      thumbWrap.title = game.isActive ? 'Currently open in editor' : `Open "${game.title}"`;
      thumbWrap.addEventListener('click', () => {
        if (!game.isActive) {
          this.store.switchGame(game.id);
          this.onToast(`Opened "${game.title}"`);
        }
        this.close();
      });

      const canvas = document.createElement('canvas');
      canvas.className = 'game-card-thumb';
      renderGameThumbnail(canvas, game.project);
      thumbWrap.appendChild(canvas);

      if (game.isActive) {
        const badge = document.createElement('span');
        badge.className = 'game-card-badge';
        badge.textContent = 'EDITING';
        thumbWrap.appendChild(badge);
      }

      card.appendChild(thumbWrap);

      // Card body
      const body = document.createElement('div');
      body.className = 'game-card-body';

      // Title / inline rename row
      const titleRow = document.createElement('div');
      titleRow.className = 'game-card-title-row';

      if (this.renamingId === game.id) {
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'game-rename-input';
        inp.maxLength = 32;
        inp.value = game.title;
        inp.setAttribute('aria-label', 'Rename game');

        let finished = false;
        const commit = () => {
          if (finished) return;
          finished = true;
          this.renamingId = null;
          this.store.renameGame(game.id, inp.value);
          this.render();
        };
        const cancel = () => {
          if (finished) return;
          finished = true;
          this.renamingId = null;
          this.render();
        };

        inp.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') cancel();
        });
        inp.addEventListener('blur', commit);
        titleRow.appendChild(inp);
        requestAnimationFrame(() => {
          inp.focus();
          inp.select();
        });
      } else {
        const h3 = document.createElement('h3');
        h3.className = 'game-card-title';
        h3.textContent = game.title;
        h3.title = game.title;
        titleRow.appendChild(h3);

        const renameBtn = document.createElement('button');
        renameBtn.className = 'card-btn';
        renameBtn.textContent = '✎';
        renameBtn.title = `Rename "${game.title}"`;
        renameBtn.setAttribute('aria-label', `Rename ${game.title}`);
        renameBtn.addEventListener('click', () => {
          this.renamingId = game.id;
          this.render();
        });
        titleRow.appendChild(renameBtn);
      }

      body.appendChild(titleRow);

      // Meta row: theme + updated time
      const meta = document.createElement('div');
      meta.className = 'game-card-meta';

      const themeInfo = WORLD_THEMES[game.theme] || WORLD_THEMES.overworld;
      const themeWrap = document.createElement('span');
      themeWrap.className = 'game-card-theme';
      const dot = document.createElement('span');
      dot.className = 'theme-dot';
      dot.style.background = themeInfo.swatch;
      const themeName = document.createElement('span');
      themeName.textContent = themeInfo.name;
      themeWrap.appendChild(dot);
      themeWrap.appendChild(themeName);

      const timeEl = document.createElement('span');
      const roomLabel = game.roomCount > 1 ? `${game.roomCount} rooms · ` : '';
      timeEl.textContent = `${roomLabel}${formatRelativeTime(game.updatedAt)}`;

      meta.appendChild(themeWrap);
      meta.appendChild(timeEl);
      body.appendChild(meta);

      // Action buttons
      const actions = document.createElement('div');
      actions.className = 'game-card-actions';

      const openBtn = document.createElement('button');
      openBtn.className = 'card-btn primary';
      openBtn.textContent = game.isActive ? 'Continue' : 'Open';
      openBtn.addEventListener('click', () => {
        if (!game.isActive) {
          this.store.switchGame(game.id);
          this.onToast(`Opened "${game.title}"`);
        }
        this.close();
      });
      actions.appendChild(openBtn);

      const playBtn = document.createElement('button');
      playBtn.className = 'card-btn play-quick';
      playBtn.textContent = '▶';
      playBtn.title = `Play "${game.title}"`;
      playBtn.setAttribute('aria-label', `Play ${game.title}`);
      playBtn.addEventListener('click', () => {
        if (!game.isActive) {
          this.store.switchGame(game.id);
        }
        this.close();
        this.onPlayGame();
      });
      actions.appendChild(playBtn);

      const cloneBtn = document.createElement('button');
      cloneBtn.className = 'card-btn';
      cloneBtn.textContent = 'Clone';
      cloneBtn.title = `Make a copy of "${game.title}"`;
      cloneBtn.addEventListener('click', () => {
        const res = this.store.cloneGame(game.id, { switchToCopy: false });
        if (!res.ok) {
          this.onToast(res.error);
          return;
        }
        this.onToast(`Cloned "${res.slot.project.title}"!`);
        this.render();
      });
      actions.appendChild(cloneBtn);

      const shareBtn = document.createElement('button');
      shareBtn.className = 'card-btn';
      shareBtn.textContent = 'Share';
      shareBtn.title = `Create a shareable link for "${game.title}"`;
      shareBtn.addEventListener('click', () => {
        this.close();
        this.onShareGame(game.id);
      });
      actions.appendChild(shareBtn);

      const exportBtn = document.createElement('button');
      exportBtn.className = 'card-btn';
      exportBtn.textContent = 'Export';
      exportBtn.title = `Download "${game.title}" as .json`;
      exportBtn.addEventListener('click', () => {
        this.store.exportJson(game.id);
        this.onToast(`Exported "${game.title}.json"`);
      });
      actions.appendChild(exportBtn);

      const delBtn = document.createElement('button');
      const isConfirming = this.pendingDeleteId === game.id;
      delBtn.className = 'card-btn' + (isConfirming ? ' danger-confirm' : '');
      delBtn.textContent = isConfirming ? 'Sure?' : '✕';
      delBtn.title = isConfirming ? 'Click again to delete permanently' : `Delete "${game.title}"`;
      delBtn.setAttribute('aria-label', isConfirming ? `Confirm delete ${game.title}` : `Delete ${game.title}`);
      delBtn.addEventListener('click', () => {
        if (this.pendingDeleteId === game.id) {
          clearTimeout(this.pendingDeleteTimer);
          this.pendingDeleteId = null;
          const res = this.store.deleteGame(game.id);
          this.onToast(res.replacedLast ? `Deleted "${game.title}" (started fresh canvas)` : `Deleted "${game.title}"`);
          this.render();
        } else {
          this.pendingDeleteId = game.id;
          clearTimeout(this.pendingDeleteTimer);
          this.pendingDeleteTimer = setTimeout(() => {
            this.pendingDeleteId = null;
            if (this.isOpen()) this.render();
          }, 3000);
          this.render();
        }
      });
      actions.appendChild(delBtn);

      body.appendChild(actions);
      card.appendChild(body);
      this.gridEl.appendChild(card);
    }
  }
}
