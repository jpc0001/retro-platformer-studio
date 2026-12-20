import { TILE_SIZE, TILES, TILE_BY_ID } from './constants.js';
import { SpriteRenderer } from './defaultSprites.js';
import { drawWorldBackground } from './engine.js';
import { decodeSharedHash } from './shareCodec.js';
import {
  MAX_KV_PAIRS_PER_LEVEL,
  SUGGESTED_KV_PRESETS,
  generateLevelCode,
  normalizeLevelCode,
} from './levelKv.js';
import { formatClearTime, getVerifiedClear } from './clearCheck.js';
import {
  deleteCloudLevel,
  fetchPlayableCloudLevel,
  getSignedInUser,
  getStandaloneBrowserUrl,
  isEmbeddedPreviewFrame,
  isGoogleUser,
  listLevelKvPairs,
  listMyCloudLevels,
  listPublicLevels,
  publishCloudLevel,
  signInWithGoogle,
  signOutGoogle,
  subscribeAuthState,
} from './cloudLevels.js';

function renderThumbFromProject(canvas, project) {
  const w = 224;
  const h = 96;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  drawWorldBackground(ctx, project.theme, 0, w, h, 0);
  const renderer = new SpriteRenderer(project.sprites);
  const scale = 0.5;
  const tilePx = TILE_SIZE * scale;
  const visCols = Math.ceil(w / tilePx);
  const visRows = Math.ceil(h / tilePx);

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
      if (spr) ctx.drawImage(spr, x, y, tilePx, tilePx);
    }
  }
}

async function copyText(str) {
  try {
    await navigator.clipboard.writeText(str);
    return true;
  } catch {
    return false;
  }
}

export class CloudModal {
  constructor({ store, onBeforeOpen, onPlayCloudProject, onCloneCloudProject, onStartClearCheck, onToast }) {
    this.store = store;
    this.onBeforeOpen = onBeforeOpen || (() => {});
    this.onPlayCloudProject = onPlayCloudProject || (() => {});
    this.onCloneCloudProject = onCloneCloudProject || (() => {});
    this.onStartClearCheck = onStartClearCheck || (() => {});
    this.onToast = onToast || (() => {});

    this.modalEl = document.getElementById('arcade-modal');
    this.activeTab = 'browse'; // 'browse' | 'publish' | 'mine'
    this.currentUser = null;
    this.currentVerifiedClear = null;
    this.clearCheckSeq = 0;
    this.kvRows = [
      { key: 'difficulty', valueType: 'string', value: 'Normal' },
      { key: 'tagline', valueType: 'string', value: '' },
    ];
    this.pendingDeleteCode = null;
    this.pendingDeleteTimer = null;
    this.publishing = false;

    this.bindEvents();
    this.initAuthListener();
  }

  initAuthListener() {
    subscribeAuthState((user) => {
      this.currentUser = user;
      this.syncAuthUI();
      if (this.isOpen() && this.activeTab === 'mine') {
        this.loadMyLevels();
      }
    }).catch(() => {
      // Cloud config optional if offline
    });
  }

  isOpen() {
    return Boolean(this.modalEl && !this.modalEl.classList.contains('hidden'));
  }

  open(initialTab = 'browse') {
    this.onBeforeOpen();
    this.pendingDeleteCode = null;
    this.modalEl.classList.remove('hidden');
    this.setTab(initialTab);
  }

  close() {
    this.pendingDeleteCode = null;
    clearTimeout(this.pendingDeleteTimer);
    this.modalEl.classList.add('hidden');
  }

  setTab(tab) {
    this.activeTab = tab;
    this.modalEl.querySelectorAll('.arcade-tab-btn').forEach((btn) => {
      const active = btn.dataset.arcadeTab === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    this.modalEl.querySelectorAll('.arcade-pane').forEach((pane) => {
      pane.classList.toggle('hidden', pane.id !== `arcade-pane-${tab}`);
    });

    if (tab === 'browse') {
      this.loadPublicLevels();
    } else if (tab === 'publish') {
      this.preparePublishForm();
    } else if (tab === 'mine') {
      this.loadMyLevels();
    }
  }

  bindEvents() {
    document.getElementById('btn-open-arcade').addEventListener('click', () => this.open('browse'));
    document.getElementById('btn-close-arcade-modal').addEventListener('click', () => this.close());
    this.modalEl.addEventListener('click', (e) => {
      if (e.target === this.modalEl) this.close();
    });

    this.modalEl.querySelectorAll('.arcade-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.setTab(btn.dataset.arcadeTab));
    });

    // Play by short code
    const codeInput = document.getElementById('arcade-code-input');
    const playCode = async () => {
      const code = normalizeLevelCode(codeInput.value);
      if (!code) {
        this.onToast('Enter a valid arcade code (e.g. MARIO-7K3P)');
        return;
      }
      await this.playByCode(code);
    };
    document.getElementById('btn-arcade-play-code').addEventListener('click', playCode);
    codeInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') playCode();
    });

    document.getElementById('btn-arcade-refresh').addEventListener('click', () => this.loadPublicLevels());
    document.getElementById('btn-mine-refresh').addEventListener('click', () => this.loadMyLevels());

    // Auth buttons
    document.getElementById('btn-cloud-signin').addEventListener('click', () => this.handleSignIn());
    document.getElementById('btn-cloud-signout').addEventListener('click', async () => {
      try {
        await signOutGoogle();
        this.onToast('Signed out');
      } catch (err) {
        this.onToast(err?.message || 'Sign-out failed');
      }
    });
    document.getElementById('btn-mine-signin').addEventListener('click', () => this.handleSignIn());

    // Publish form actions
    document.getElementById('btn-publish-random-code').addEventListener('click', () => {
      const inp = document.getElementById('publish-code-input');
      inp.value = generateLevelCode(this.store.project.title);
    });

    document.getElementById('btn-kv-add-custom').addEventListener('click', () => {
      if (this.kvRows.length >= MAX_KV_PAIRS_PER_LEVEL) {
        this.onToast(`Maximum ${MAX_KV_PAIRS_PER_LEVEL} key-value pairs per level.`);
        return;
      }
      this.kvRows.push({ key: '', valueType: 'string', value: '' });
      this.renderKvEditor();
    });

    // Preset quick-add chips
    const presetRow = document.getElementById('kv-preset-chips');
    presetRow.textContent = '';
    for (const preset of SUGGESTED_KV_PRESETS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'kv-preset-chip';
      chip.textContent = `+ ${preset.key}`;
      chip.title = preset.desc;
      chip.addEventListener('click', () => {
        if (this.kvRows.some((r) => r.key === preset.key)) {
          this.onToast(`"${preset.key}" is already in the list`);
          return;
        }
        if (this.kvRows.length >= MAX_KV_PAIRS_PER_LEVEL) {
          this.onToast(`Maximum ${MAX_KV_PAIRS_PER_LEVEL} key-value pairs per level.`);
          return;
        }
        this.kvRows.push({
          key: preset.key,
          valueType: preset.valueType,
          value: preset.defaultValue,
        });
        this.renderKvEditor();
        this.refreshClearCheckStatus();
      });
      presetRow.appendChild(chip);
    }

    document.getElementById('btn-run-clear-check').addEventListener('click', () => {
      const kvPairs = this.getNonEmptyKvRows();
      this.close();
      this.onStartClearCheck(kvPairs);
    });

    document.getElementById('btn-publish-submit').addEventListener('click', () => this.handlePublish());

    document.getElementById('btn-copy-published-code').addEventListener('click', async () => {
      const code = document.getElementById('published-result-code').textContent;
      if (code && (await copyText(code))) {
        this.onToast(`Copied code ${code}!`);
      }
    });

    document.getElementById('btn-copy-published-link').addEventListener('click', async () => {
      const code = document.getElementById('published-result-code').textContent;
      if (!code) return;
      const link = `${window.location.origin}${window.location.pathname}?code=${encodeURIComponent(code)}`;
      if (await copyText(link)) {
        this.onToast('Copied short Arcade play link!');
      }
    });
  }

  getNonEmptyKvRows() {
    return this.kvRows.filter((r) => String(r.key || '').trim() && String(r.value ?? '').trim() !== '');
  }

  showAuthFallbackBanner(reason = '') {
    const banner = document.getElementById('cloud-auth-fallback');
    const link = document.getElementById('cloud-auth-fallback-link');
    const msg = document.getElementById('cloud-auth-fallback-msg');
    if (!banner || !link) return;
    link.href = getStandaloneBrowserUrl();
    if (msg) {
      msg.textContent =
        reason ||
        'Sign-in popups can be blocked inside embedded previews. Open in a full browser tab to sign in with Google:';
    }
    banner.classList.remove('hidden');
  }

  hideAuthFallbackBanner() {
    const banner = document.getElementById('cloud-auth-fallback');
    if (banner) banner.classList.add('hidden');
  }

  async handleSignIn() {
    this.hideAuthFallbackBanner();
    try {
      const user = await signInWithGoogle();
      if (user) {
        this.currentUser = user;
        this.syncAuthUI();
        this.onToast(`Signed in as ${user.displayName || user.email}`);
        if (this.activeTab === 'mine') {
          this.loadMyLevels();
        }
      }
    } catch (err) {
      const code = err?.code || '';
      if (
        isEmbeddedPreviewFrame() ||
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        this.showAuthFallbackBanner(
          code === 'auth/unauthorized-domain'
            ? 'This preview origin is not yet authorized for sign-in. Open in the live browser window:'
            : 'Google Sign-In popup was blocked or closed. Open in a standalone browser tab to sign in:'
        );
      } else {
        this.onToast(err?.message || 'Could not sign in with Google.');
      }
    }
  }

  syncPublishButtonState() {
    const submitBtn = document.getElementById('btn-publish-submit');
    if (!submitBtn || this.publishing) return;
    const user = this.currentUser || getSignedInUser();
    const googleOk = isGoogleUser(user);
    const clearOk = Boolean(this.currentVerifiedClear);

    submitBtn.disabled = !(googleOk && clearOk);
    if (!googleOk) {
      submitBtn.textContent = '🔒 Sign in with Google to Publish';
    } else if (!clearOk) {
      submitBtn.textContent = '🚩 Complete Clear Check to Publish';
    } else {
      submitBtn.textContent = '★ Publish Level & Key-Value Settings';
    }
  }

  syncAuthUI() {
    const user = this.currentUser || getSignedInUser();
    const googleOk = isGoogleUser(user);
    const statusEl = document.getElementById('cloud-auth-status');
    const signInBtn = document.getElementById('btn-cloud-signin');
    const signOutBtn = document.getElementById('btn-cloud-signout');
    const gateRow = document.getElementById('gate-auth-row');
    const gateIcon = document.getElementById('gate-auth-icon');

    if (googleOk) {
      statusEl.textContent = `Signed in with Google as ${user.displayName || user.email || 'Creator'}`;
      signInBtn.classList.add('hidden');
      signOutBtn.classList.remove('hidden');
      if (gateRow) {
        gateRow.classList.add('gate-passed');
        gateRow.classList.remove('gate-pending');
      }
      if (gateIcon) gateIcon.textContent = '✓';
      this.hideAuthFallbackBanner();
    } else {
      statusEl.textContent = 'Sign in with your Google account to upload or publish levels.';
      signInBtn.classList.remove('hidden');
      signOutBtn.classList.add('hidden');
      if (gateRow) {
        gateRow.classList.remove('gate-passed');
        gateRow.classList.add('gate-pending');
      }
      if (gateIcon) gateIcon.textContent = '🔒';
    }
    this.syncPublishButtonState();
  }

  async refreshClearCheckStatus() {
    const seq = ++this.clearCheckSeq;
    const gateRow = document.getElementById('gate-clear-row');
    const gateIcon = document.getElementById('gate-clear-icon');
    const statusEl = document.getElementById('publish-clear-status');
    const runBtn = document.getElementById('btn-run-clear-check');

    let verified = null;
    try {
      verified = await getVerifiedClear(this.store.project, this.getNonEmptyKvRows());
    } catch {
      verified = null;
    }
    if (seq !== this.clearCheckSeq) return;

    this.currentVerifiedClear = verified;
    if (verified) {
      if (gateRow) {
        gateRow.classList.add('gate-passed');
        gateRow.classList.remove('gate-pending');
      }
      if (gateIcon) gateIcon.textContent = '✓';
      if (statusEl) {
        const via = verified.source === 'player' ? 'Studio Player' : 'Studio Editor';
        statusEl.textContent = `Clear Check verified in ${formatClearTime(verified.clearTimeMs)} (${via}) — ready to publish!`;
      }
      if (runBtn) runBtn.textContent = '↻ Re-run Clear Check';
    } else {
      if (gateRow) {
        gateRow.classList.remove('gate-passed');
        gateRow.classList.add('gate-pending');
      }
      if (gateIcon) gateIcon.textContent = '🚩';
      if (statusEl) {
        statusEl.textContent =
          'Complete this level from Room 1 in the Studio Editor or Player (with these settings) to unlock publishing.';
      }
      if (runBtn) runBtn.textContent = '▶ Run Clear Check';
    }
    this.syncPublishButtonState();
  }

  preparePublishForm({ existingCode = null, existingPublic = true, existingKv = null } = {}) {
    this.syncAuthUI();
    document.getElementById('publish-game-title').textContent = this.store.project.title;
    const codeInput = document.getElementById('publish-code-input');
    if (existingCode) {
      codeInput.value = existingCode;
    } else if (!normalizeLevelCode(codeInput.value)) {
      codeInput.value = generateLevelCode(this.store.project.title);
    }
    document.getElementById('publish-public-toggle').checked = Boolean(existingPublic);
    document.getElementById('publish-result-box').classList.add('hidden');
    document.getElementById('publish-error-note').classList.add('hidden');

    if (Array.isArray(existingKv)) {
      this.kvRows = existingKv.map((entry) => ({
        key: entry.key,
        valueType: entry.valueType || 'string',
        value: entry.value ?? '',
      }));
    }
    this.renderKvEditor();
    this.refreshClearCheckStatus();
  }

  renderKvEditor() {
    const container = document.getElementById('publish-kv-list');
    container.textContent = '';

    if (this.kvRows.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'card-note';
      empty.textContent = 'No key-value pairs yet. Click a preset above or "+ Custom Pair" to add live metadata or gameplay overrides.';
      container.appendChild(empty);
      return;
    }

    this.kvRows.forEach((row, index) => {
      const el = document.createElement('div');
      el.className = 'kv-editor-row';

      const keyInput = document.createElement('input');
      keyInput.type = 'text';
      keyInput.className = 'kv-input kv-key-input';
      keyInput.placeholder = 'key (e.g. difficulty)';
      keyInput.maxLength = 32;
      keyInput.value = row.key;
      keyInput.setAttribute('aria-label', 'Setting key');
      keyInput.addEventListener('input', () => {
        row.key = keyInput.value;
        this.refreshClearCheckStatus();
      });
      keyInput.addEventListener('keydown', (e) => e.stopPropagation());

      const typeSelect = document.createElement('select');
      typeSelect.className = 'console-select kv-type-select';
      typeSelect.setAttribute('aria-label', 'Value type');
      for (const t of ['string', 'number', 'boolean']) {
        const opt = document.createElement('option');
        opt.value = t;
        opt.textContent = t;
        opt.selected = row.valueType === t;
        typeSelect.appendChild(opt);
      }
      typeSelect.addEventListener('change', () => {
        row.valueType = typeSelect.value;
        if (row.valueType === 'boolean' && row.value !== 'true' && row.value !== 'false') {
          row.value = 'true';
        }
        this.renderKvEditor();
        this.refreshClearCheckStatus();
      });

      let valInput;
      if (row.valueType === 'boolean') {
        valInput = document.createElement('select');
        valInput.className = 'console-select kv-val-input';
        valInput.setAttribute('aria-label', 'Boolean value');
        for (const b of ['true', 'false']) {
          const opt = document.createElement('option');
          opt.value = b;
          opt.textContent = b;
          opt.selected = String(row.value) === b;
          valInput.appendChild(opt);
        }
        valInput.addEventListener('change', () => {
          row.value = valInput.value;
          this.refreshClearCheckStatus();
        });
      } else {
        valInput = document.createElement('input');
        valInput.type = row.valueType === 'number' ? 'number' : 'text';
        valInput.className = 'kv-input kv-val-input';
        valInput.placeholder = row.valueType === 'number' ? 'Numeric value' : 'Value (max 160 chars)';
        valInput.maxLength = 160;
        valInput.value = row.value;
        valInput.setAttribute('aria-label', 'Setting value');
        valInput.addEventListener('input', () => {
          row.value = valInput.value;
          this.refreshClearCheckStatus();
        });
        valInput.addEventListener('keydown', (e) => e.stopPropagation());
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'icon-btn kv-remove-btn';
      removeBtn.textContent = '✕';
      removeBtn.title = 'Remove pair';
      removeBtn.setAttribute('aria-label', `Remove ${row.key || 'pair'}`);
      removeBtn.addEventListener('click', () => {
        this.kvRows.splice(index, 1);
        this.renderKvEditor();
        this.refreshClearCheckStatus();
      });

      el.append(keyInput, typeSelect, valInput, removeBtn);
      container.appendChild(el);
    });
  }

  async handlePublish() {
    if (this.publishing) return;
    const errEl = document.getElementById('publish-error-note');
    const resultBox = document.getElementById('publish-result-box');
    const submitBtn = document.getElementById('btn-publish-submit');

    errEl.classList.add('hidden');
    resultBox.classList.add('hidden');

    const user = this.currentUser || getSignedInUser();
    if (!isGoogleUser(user)) {
      errEl.textContent = 'Please sign in with Google before publishing your level.';
      errEl.classList.remove('hidden');
      return;
    }

    const nonEmptyKv = this.getNonEmptyKvRows();
    const verified = await getVerifiedClear(this.store.project, nonEmptyKv);
    if (!verified) {
      this.currentVerifiedClear = null;
      this.syncPublishButtonState();
      errEl.textContent = 'Clear Check required! Click "Run Clear Check" and beat the level from Room 1 before publishing.';
      errEl.classList.remove('hidden');
      return;
    }

    const rawCode = document.getElementById('publish-code-input').value;
    const code = normalizeLevelCode(rawCode);
    if (!code) {
      errEl.textContent = 'Please enter a level code (4-24 uppercase letters, numbers, or hyphens).';
      errEl.classList.remove('hidden');
      return;
    }

    const isPublic = document.getElementById('publish-public-toggle').checked;

    this.publishing = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Publishing...';

    try {
      const result = await publishCloudLevel({
        project: this.store.project,
        code,
        isPublic,
        kvPairs: nonEmptyKv,
      });
      if (!result) return;
      document.getElementById('publish-code-input').value = result.code;
      document.getElementById('published-result-code').textContent = result.code;
      const clearStr = result.clearTimeMs ? ` · Cleared ${formatClearTime(result.clearTimeMs)}` : '';
      document.getElementById('published-result-meta').textContent =
        `${result.isPublic ? 'Live in Arcade & Android' : 'Private Cloud Draft'} · ${result.kvCount} KV setting${result.kvCount === 1 ? '' : 's'}${clearStr}`;
      resultBox.classList.remove('hidden');
      this.onToast(`Published "${result.title}" as ${result.code}!`);
      this.syncAuthUI();
    } catch (err) {
      const errCode = err?.code || '';
      if (
        isEmbeddedPreviewFrame() ||
        errCode === 'auth/popup-blocked' ||
        errCode === 'auth/popup-closed-by-user' ||
        errCode === 'auth/unauthorized-domain'
      ) {
        this.showAuthFallbackBanner();
      }
      errEl.textContent = err?.message || 'Could not publish level. Check your settings and try again.';
      errEl.classList.remove('hidden');
    } finally {
      this.publishing = false;
      this.syncPublishButtonState();
    }
  }

  async playByCode(code) {
    try {
      this.onToast(`Loading ${code}...`);
      const loaded = await fetchPlayableCloudLevel(code);
      this.close();
      this.onPlayCloudProject(loaded);
    } catch (err) {
      this.onToast(err?.message || `Could not load level ${code}.`);
    }
  }

  async loadPublicLevels() {
    const grid = document.getElementById('arcade-browse-grid');
    const status = document.getElementById('arcade-browse-status');
    grid.textContent = '';
    status.textContent = 'Loading published levels...';

    try {
      const levels = await listPublicLevels(36);
      if (levels.length === 0) {
        status.textContent = 'No public levels published yet — open the Publish tab to share your first level!';
        return;
      }
      status.textContent = `${levels.length} published level${levels.length === 1 ? '' : 's'} ready to play`;
      for (const level of levels) {
        grid.appendChild(this.buildLevelCard(level, { isOwnerView: false }));
      }
    } catch (err) {
      status.textContent = 'Could not load Arcade levels right now.';
      console.error(err);
    }
  }

  async loadMyLevels() {
    const grid = document.getElementById('arcade-mine-grid');
    const status = document.getElementById('arcade-mine-status');
    const signInPrompt = document.getElementById('arcade-mine-signin-box');
    grid.textContent = '';

    const user = this.currentUser || getSignedInUser();
    if (!user) {
      status.textContent = '';
      signInPrompt.classList.remove('hidden');
      return;
    }

    signInPrompt.classList.add('hidden');
    status.textContent = 'Loading your published levels...';

    try {
      const levels = await listMyCloudLevels(40);
      if (levels.length === 0) {
        status.textContent = 'You have not published any levels yet. Switch to Publish & Key-Value to publish one!';
        return;
      }
      status.textContent = `${levels.length} published level${levels.length === 1 ? '' : 's'} owned by you`;
      for (const level of levels) {
        grid.appendChild(this.buildLevelCard(level, { isOwnerView: true }));
      }
    } catch (err) {
      status.textContent = 'Could not load your published levels.';
      console.error(err);
    }
  }

  buildLevelCard(level, { isOwnerView = false } = {}) {
    const card = document.createElement('article');
    card.className = 'game-card arcade-card';

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'game-card-thumb-wrap';
    const canvas = document.createElement('canvas');
    canvas.className = 'game-card-thumb';
    thumbWrap.appendChild(canvas);

    const codeBadge = document.createElement('span');
    codeBadge.className = 'game-card-badge arcade-code-badge';
    codeBadge.textContent = level.code;
    codeBadge.title = 'Click to copy code';
    codeBadge.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await copyText(level.code)) {
        this.onToast(`Copied code ${level.code}`);
      }
    });
    thumbWrap.appendChild(codeBadge);

    if (!level.isPublic) {
      const priv = document.createElement('span');
      priv.className = 'arcade-private-pill';
      priv.textContent = 'PRIVATE';
      thumbWrap.appendChild(priv);
    }

    thumbWrap.addEventListener('click', () => this.playByCode(level.code));
    card.appendChild(thumbWrap);

    // Decode thumbnail asynchronously so grid paints immediately
    decodeSharedHash(level.payload)
      .then(({ project }) => renderThumbFromProject(canvas, project))
      .catch(() => {});

    const body = document.createElement('div');
    body.className = 'game-card-body';

    const h3 = document.createElement('h3');
    h3.className = 'game-card-title';
    h3.textContent = level.title;
    body.appendChild(h3);

    const meta = document.createElement('div');
    meta.className = 'game-card-meta';
    const clearLabel = level.clearTimeMs ? ` · ✓ ${formatClearTime(level.clearTimeMs)}` : '';
    meta.textContent = `By ${level.ownerName} · ${level.roomCount} room${level.roomCount === 1 ? '' : 's'} · ${level.theme}${clearLabel}`;
    body.appendChild(meta);

    const kvBar = document.createElement('div');
    kvBar.className = 'arcade-kv-tags';
    body.appendChild(kvBar);

    listLevelKvPairs(level.code, { ownerOnly: isOwnerView && !level.isPublic })
      .then((pairs) => {
        for (const p of pairs.slice(0, 4)) {
          const tag = document.createElement('span');
          tag.className = 'arcade-kv-tag';
          tag.textContent = `${p.key}: ${p.value}`;
          kvBar.appendChild(tag);
        }
      })
      .catch(() => {});

    const actions = document.createElement('div');
    actions.className = 'game-card-actions';

    const playBtn = document.createElement('button');
    playBtn.className = 'card-btn primary-play';
    playBtn.textContent = '▶ Play';
    playBtn.addEventListener('click', () => this.playByCode(level.code));
    actions.appendChild(playBtn);

    const cloneBtn = document.createElement('button');
    cloneBtn.className = 'card-btn';
    cloneBtn.textContent = '+ Clone';
    cloneBtn.title = 'Save a remixable copy to My Games';
    cloneBtn.addEventListener('click', async () => {
      try {
        const loaded = await fetchPlayableCloudLevel(level.code);
        this.close();
        this.onCloneCloudProject(loaded);
      } catch (err) {
        this.onToast(err?.message || 'Could not clone level');
      }
    });
    actions.appendChild(cloneBtn);

    if (isOwnerView) {
      const editKvBtn = document.createElement('button');
      editKvBtn.className = 'card-btn';
      editKvBtn.textContent = '⚙ KV';
      editKvBtn.title = 'Edit code & centralized key-value settings';
      editKvBtn.addEventListener('click', async () => {
        const pairs = await listLevelKvPairs(level.code, { ownerOnly: true }).catch(() => []);
        this.setTab('publish');
        this.preparePublishForm({
          existingCode: level.code,
          existingPublic: level.isPublic,
          existingKv: pairs,
        });
      });
      actions.appendChild(editKvBtn);

      const delBtn = document.createElement('button');
      const armed = this.pendingDeleteCode === level.code;
      delBtn.className = armed ? 'card-btn danger armed' : 'card-btn danger';
      delBtn.textContent = armed ? 'Confirm?' : '✕';
      delBtn.title = armed ? 'Click again to delete published level' : 'Delete from Arcade';
      delBtn.addEventListener('click', async () => {
        if (this.pendingDeleteCode !== level.code) {
          this.pendingDeleteCode = level.code;
          clearTimeout(this.pendingDeleteTimer);
          this.pendingDeleteTimer = setTimeout(() => {
            this.pendingDeleteCode = null;
            this.loadMyLevels();
          }, 3500);
          delBtn.className = 'card-btn danger armed';
          delBtn.textContent = 'Confirm?';
          return;
        }
        try {
          await deleteCloudLevel(level.code);
          this.pendingDeleteCode = null;
          this.onToast(`Deleted "${level.code}" from Arcade`);
          this.loadMyLevels();
        } catch (err) {
          this.onToast(err?.message || 'Delete failed');
        }
      });
      actions.appendChild(delBtn);
    }

    body.appendChild(actions);
    card.appendChild(body);
    return card;
  }
}
