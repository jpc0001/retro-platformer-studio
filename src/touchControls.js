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
    this.rootEl.addEventListener('contextmenu', (e) => e.preventDefault());

    if (this.dpadEl) {
      this.dpadEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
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

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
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
    const dist = Math.hypot(dx, dy);

    const deadzone = radius * 0.16;
    const next = { left: false, right: false, up: false, down: false };

    if (dist >= deadzone) {
      // Slightly favor horizontal run precision so running left/right doesn't accidentally drop through ledges
      const horizThresh = radius * 0.22;
      const vertThresh = radius * 0.34;

      if (dx < -horizThresh) next.left = true;
      else if (dx > horizThresh) next.right = true;

      if (dy < -vertThresh && Math.abs(dy) >= Math.abs(dx) * 0.55) next.up = true;
      else if (dy > vertThresh && Math.abs(dy) >= Math.abs(dx) * 0.55) next.down = true;

      // Ensure cardinal taps near center-edge always register the dominant axis
      if (!next.left && !next.right && !next.up && !next.down) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          if (dx < 0) next.left = true;
          else next.right = true;
        } else {
          if (dy < 0) next.up = true;
          else next.down = true;
        }
      }
    }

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
