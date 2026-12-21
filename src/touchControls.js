/**
 * Continuous multi-touch sliding D-Pad + ability-aware handheld action buttons.
 * Supports simultaneous thumb sliding (left/right/up/down with diagonals) and
 * multi-finger action buttons (JUMP, FIRE, DASH) without lifting thumbs.
 */
export function triggerHaptic(pattern = 10) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported devices
  }
}

export function isEditableTextTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = String(target.type || 'text').toLowerCase();
    return type === 'text' || type === 'search' || type === 'number' || type === 'url' || type === 'email';
  }
  return false;
}

/**
 * Prevents accidental browser text selection, drag ghosts, and long-press menus
 * on web controls and gameplay surfaces while keeping text inputs editable.
 */
export function installNoSelectGuard(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || typeof doc.addEventListener !== 'function') return () => {};

  const onSelectStart = (e) => {
    if (!isEditableTextTarget(e.target)) {
      e.preventDefault();
    }
  };
  const onDragStart = (e) => {
    if (!isEditableTextTarget(e.target)) {
      e.preventDefault();
    }
  };
  const onContextMenu = (e) => {
    const target = e.target;
    if (isEditableTextTarget(target)) return;
    if (target && typeof target.closest === 'function') {
      if (target.closest('canvas, .touch-controls, .play-view, .studio-shell.handheld-playing, .handheld-btn, .handheld-pill-btn')) {
        e.preventDefault();
      }
    }
  };

  doc.addEventListener('selectstart', onSelectStart);
  doc.addEventListener('dragstart', onDragStart);
  doc.addEventListener('contextmenu', onContextMenu);

  return () => {
    doc.removeEventListener('selectstart', onSelectStart);
    doc.removeEventListener('dragstart', onDragStart);
    doc.removeEventListener('contextmenu', onContextMenu);
  };
}

/**
 * Pure virtual D-pad / thumbstick resolver with a generous center dead zone,
 * hysteresis to prevent edge-chatter, and clean horizontal/vertical cones.
 */
export const DPAD_DEADZONE_ENTER = 0.25;
export const DPAD_DEADZONE_EXIT = 0.18;

export function computeDpadDirections(dx, dy, radius, prevState = null) {
  const next = { left: false, right: false, up: false, down: false };
  if (!Number.isFinite(radius) || radius <= 0) return next;

  const dist = Math.hypot(dx, dy);
  const hadAnyDir = Boolean(prevState && (prevState.left || prevState.right || prevState.up || prevState.down));
  const radialDeadzone = radius * (hadAnyDir ? DPAD_DEADZONE_EXIT : DPAD_DEADZONE_ENTER);

  if (dist < radialDeadzone) {
    return next;
  }

  // Horizontal run axis with gentle hysteresis for snappy, responsive left/right movement
  const horizEnter = radius * 0.23;
  const horizExit = radius * 0.16;
  const leftThresh = prevState?.left ? horizExit : horizEnter;
  const rightThresh = prevState?.right ? horizExit : horizEnter;

  if (dx <= -leftThresh) next.left = true;
  else if (dx >= rightThresh) next.right = true;

  // Vertical axis requires an intentional vertical push so running left/right avoids accidental Up/Down
  const vertEnter = radius * 0.36;
  const vertExit = radius * 0.27;
  const upThresh = prevState?.up ? vertExit : vertEnter;
  const downThresh = prevState?.down ? vertExit : vertEnter;

  if (dy <= -upThresh && Math.abs(dy) >= Math.abs(dx) * 0.9) next.up = true;
  else if (dy >= downThresh && Math.abs(dy) >= Math.abs(dx) * 0.9) next.down = true;

  return next;
}

export class TouchGamepad {
  constructor({ rootEl, onAction, onFirstTouch }) {
    this.rootEl = rootEl;
    this.onAction = onAction || (() => {});
    this.onFirstTouch = onFirstTouch || (() => {});

    this.dpadEl = rootEl.querySelector('#touch-dpad-pad');
    this.dirEls = {
      up: rootEl.querySelector('[data-dpad="up"]'),
      down: rootEl.querySelector('[data-dpad="down"]'),
      left: rootEl.querySelector('[data-dpad="left"]'),
      right: rootEl.querySelector('[data-dpad="right"]'),
    };
    this.actionBtns = {
      jump: rootEl.querySelector('[data-action="jump"]'),
      shoot: rootEl.querySelector('[data-action="shoot"]'),
      dash: rootEl.querySelector('[data-action="dash"]'),
    };

    this.dpadPointerId = null;
    this.dpadState = { left: false, right: false, up: false, down: false };
    this.actionPointers = new Map(); // pointerId -> { action, btn }

    this.bindEvents();
  }

  bindEvents() {
    const blockEvent = (e) => e.preventDefault();
    this.rootEl.addEventListener('contextmenu', blockEvent);
    this.rootEl.addEventListener('selectstart', blockEvent);
    this.rootEl.addEventListener('dragstart', blockEvent);

    const clearBrowserSelection = () => {
      try {
        const sel = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null;
        if (sel && sel.rangeCount > 0) sel.removeAllRanges();
      } catch {
        // ignore
      }
    };

    if (this.dpadEl) {
      // Non-passive touchstart preventDefault prevents iOS Safari & Chrome long-press selection/loupe
      this.dpadEl.addEventListener('touchstart', blockEvent, { passive: false });
      this.dpadEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        clearBrowserSelection();
        this.onFirstTouch();
        if (this.dpadPointerId !== null) return;
        this.dpadPointerId = e.pointerId;
        try {
          this.dpadEl.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this.updateDpadFromPointer(e.clientX, e.clientY, true);
      });

      this.dpadEl.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.dpadPointerId) return;
        e.preventDefault();
        this.updateDpadFromPointer(e.clientX, e.clientY, false);
      });

      const releaseDpad = (e) => {
        if (e.pointerId !== this.dpadPointerId) return;
        e.preventDefault();
        this.resetDpad();
      };
      this.dpadEl.addEventListener('pointerup', releaseDpad);
      this.dpadEl.addEventListener('pointercancel', releaseDpad);
    }

    for (const [action, btn] of Object.entries(this.actionBtns)) {
      if (!btn) continue;

      btn.addEventListener('touchstart', blockEvent, { passive: false });
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        clearBrowserSelection();
        this.onFirstTouch();
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this.actionPointers.set(e.pointerId, { action, btn });
        btn.classList.add('pressed');
        triggerHaptic(8);
        this.onAction(action, true);
      });

      const releaseAction = (e) => {
        const entry = this.actionPointers.get(e.pointerId);
        if (!entry) return;
        e.preventDefault();
        this.actionPointers.delete(e.pointerId);
        entry.btn.classList.remove('pressed');
        const stillHeld = [...this.actionPointers.values()].some((v) => v.action === entry.action);
        if (!stillHeld) {
          this.onAction(entry.action, false);
        }
      };

      btn.addEventListener('pointerup', releaseAction);
      btn.addEventListener('pointercancel', releaseAction);
    }
  }

  updateDpadFromPointer(clientX, clientY, isInitialTap) {
    const rect = this.dpadEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = Math.min(rect.width, rect.height) / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;

    const next = computeDpadDirections(dx, dy, radius, this.dpadState);

    let anyNewlyPressed = false;
    for (const dir of ['left', 'right', 'up', 'down']) {
      if (this.dpadState[dir] !== next[dir]) {
        if (next[dir]) anyNewlyPressed = true;
        this.dpadState[dir] = next[dir];
        this.dirEls[dir]?.classList.toggle('active', next[dir]);
        this.onAction(dir, next[dir]);
      }
    }

    if (isInitialTap && anyNewlyPressed) {
      triggerHaptic(6);
    }
  }

  resetDpad() {
    if (this.dpadPointerId !== null && this.dpadEl) {
      try {
        this.dpadEl.releasePointerCapture(this.dpadPointerId);
      } catch {
        // ignore
      }
    }
    this.dpadPointerId = null;
    for (const dir of ['left', 'right', 'up', 'down']) {
      if (this.dpadState[dir]) {
        this.dpadState[dir] = false;
        this.onAction(dir, false);
      }
      this.dirEls[dir]?.classList.remove('active');
    }
  }

  releaseAll() {
    this.resetDpad();
    for (const { action, btn } of this.actionPointers.values()) {
      btn.classList.remove('pressed');
      this.onAction(action, false);
    }
    this.actionPointers.clear();
    Object.values(this.actionBtns).forEach((btn) => btn?.classList.remove('pressed'));
  }

  /**
   * Ability-aware action cluster: shows FIRE when Arm Cannon is unlocked and DASH when Air Dash is unlocked,
   * with a brief highlight pulse when newly unlocked mid-level!
   */
  syncAbilities(abilities, { pulseNew = false } = {}) {
    const toggleBtn = (btn, unlocked) => {
      if (!btn) return;
      const wasHidden = btn.classList.contains('ability-hidden');
      btn.classList.toggle('ability-hidden', !unlocked);
      btn.setAttribute('aria-hidden', String(!unlocked));
      if (unlocked && wasHidden && pulseNew) {
        btn.classList.remove('ability-unlock-pulse');
        void btn.offsetWidth;
        btn.classList.add('ability-unlock-pulse');
      }
    };

    toggleBtn(this.actionBtns.shoot, Boolean(abilities?.blaster));
    const hasDash = Boolean(abilities?.airDash);
    const hasCape = Boolean(abilities?.cape);
    if (this.actionBtns.dash) {
      this.actionBtns.dash.textContent = hasDash ? 'DASH' : 'SPIN';
      this.actionBtns.dash.setAttribute('aria-label', hasDash ? 'Air Dash' : 'Cape Spin');
    }
    toggleBtn(this.actionBtns.dash, hasDash || hasCape);
  }
}
