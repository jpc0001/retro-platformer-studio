/**
 * Cross-platform Hardware Gamepad Controller (Xbox, Steam Deck, PlayStation, Switch Pro, 8BitDo).
 * Provides analog dead-zone handling, controller family detection, button glyphs,
 * dual-rumble feedback, and unified gameplay + menu navigation events.
 */

export const GAMEPAD_DEADZONE = 0.30;
export const NAV_REPEAT_DELAY_MS = 320;
export const NAV_REPEAT_INTERVAL_MS = 120;

export function detectGamepadFamily(padId = '') {
  const id = String(padId || '').toLowerCase();
  if (id.includes('xbox') || id.includes('xinput') || id.includes('045e') || id.includes('steam')) {
    return 'xbox';
  }
  if (
    id.includes('nintendo') ||
    id.includes('pro controller') ||
    id.includes('joy-con') ||
    id.includes('057e')
  ) {
    return 'nintendo';
  }
  if (
    id.includes('dualsense') ||
    id.includes('dualshock') ||
    id.includes('playstation') ||
    id.includes('sony') ||
    id.includes('wireless controller') ||
    id.includes('054c')
  ) {
    return 'playstation';
  }
  return 'xbox';
}

export function getGamepadGlyphs(family = 'xbox') {
  if (family === 'playstation') {
    return {
      family: 'playstation',
      name: 'PlayStation Controller',
      confirm: '✕',
      cancel: '○',
      jump: '✕',
      shoot: '□',
      spin: '△ / L1',
      dash: 'R1 / R2',
      random: '△',
      pause: 'Options',
      restart: 'Share',
      tabPrev: 'L1',
      tabNext: 'R1',
    };
  }
  if (family === 'nintendo') {
    return {
      family: 'nintendo',
      name: 'Switch Controller',
      confirm: 'B',
      cancel: 'A',
      jump: 'B',
      shoot: 'Y',
      spin: 'X / L',
      dash: 'R / ZR',
      random: 'X',
      pause: '+',
      restart: '−',
      tabPrev: 'L',
      tabNext: 'R',
    };
  }
  return {
    family: 'xbox',
    name: 'Xbox / Steam Deck',
    confirm: 'A',
    cancel: 'B',
    jump: 'A',
    shoot: 'X',
    spin: 'Y / LB',
    dash: 'RB / RT',
    random: 'Y',
    pause: 'Start',
    restart: 'View',
    tabPrev: 'LB',
    tabNext: 'RB',
  };
}

function isBtnPressed(pad, idx) {
  const btn = pad && pad.buttons && pad.buttons[idx];
  if (!btn) return false;
  return Boolean(btn.pressed || (typeof btn.value === 'number' && btn.value > 0.5));
}

export function readGamepadSnapshot(pad, deadzone = GAMEPAD_DEADZONE) {
  const empty = {
    actions: { left: false, right: false, up: false, down: false, jump: false, shoot: false, dash: false, spin: false },
    nav: {
      up: false,
      down: false,
      left: false,
      right: false,
      confirm: false,
      cancel: false,
      random: false,
      pause: false,
      restart: false,
      tabPrev: false,
      tabNext: false,
    },
    anyInput: false,
  };
  if (!pad || !pad.connected) return empty;

  const axX = Number(pad.axes?.[0]) || 0;
  const axY = Number(pad.axes?.[1]) || 0;
  const radial = Math.hypot(axX, axY);
  const stickX = radial >= deadzone ? axX : 0;
  const stickY = radial >= deadzone ? axY : 0;

  const left = stickX < -deadzone || isBtnPressed(pad, 14);
  const right = stickX > deadzone || isBtnPressed(pad, 15);
  const up = stickY < -Math.max(deadzone, 0.36) || isBtnPressed(pad, 12);
  const down = stickY > Math.max(deadzone, 0.36) || isBtnPressed(pad, 13);

  const btnA = isBtnPressed(pad, 0);
  const btnB = isBtnPressed(pad, 1);
  const btnX = isBtnPressed(pad, 2);
  const btnY = isBtnPressed(pad, 3);
  const btnLB = isBtnPressed(pad, 4);
  const btnRB = isBtnPressed(pad, 5);
  const btnRT = isBtnPressed(pad, 7);
  const btnSelect = isBtnPressed(pad, 8);
  const btnStart = isBtnPressed(pad, 9);

  const actions = {
    left,
    right,
    up,
    down,
    jump: btnA || btnB,
    shoot: btnX,
    dash: btnRB || btnRT,
    spin: btnY || btnLB,
  };

  const nav = {
    up,
    down,
    left,
    right,
    confirm: btnA,
    cancel: btnB,
    random: btnY,
    pause: btnStart,
    restart: btnSelect,
    tabPrev: btnLB,
    tabNext: btnRB,
  };

  const anyInput =
    Object.values(actions).some(Boolean) ||
    btnSelect ||
    btnStart;

  return { actions, nav, anyInput };
}

export function triggerGamepadRumble(pattern = 14, padsOverride = null) {
  try {
    const pads = padsOverride || (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : null);
    if (!pads) return false;
    const pad = Array.from(pads).find((p) => p && p.connected && p.vibrationActuator && typeof p.vibrationActuator.playEffect === 'function');
    if (!pad) return false;

    const arr = Array.isArray(pattern) ? pattern : [pattern];
    const baseMs = Number(arr[0]) || 14;
    const duration = Math.max(30, Math.min(260, baseMs * 3.2));
    const strong = Math.max(0.15, Math.min(0.85, baseMs / 36));
    const weak = Math.max(0.25, Math.min(1.0, baseMs / 24));

    const res = pad.vibrationActuator.playEffect('dual-rumble', {
      startDelay: 0,
      duration,
      weakMagnitude: weak,
      strongMagnitude: strong,
    });
    if (res && typeof res.catch === 'function') res.catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export class GamepadController {
  constructor({
    onAction = null,
    onNav = null,
    onConnectionChange = null,
    onAnyInput = null,
    getPads = null,
  } = {}) {
    this.onAction = onAction || (() => {});
    this.onNav = onNav || (() => {});
    this.onConnectionChange = onConnectionChange || (() => {});
    this.onAnyInput = onAnyInput || (() => {});
    this.getPads = getPads || (() => (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : []));

    this.mode = 'menu'; // 'menu' | 'game'
    this.connected = false;
    this.family = 'xbox';
    this.padId = '';

    this.prevActions = { left: false, right: false, up: false, down: false, jump: false, shoot: false, dash: false, spin: false };
    this.prevNav = { up: false, down: false, left: false, right: false, confirm: false, cancel: false, random: false, pause: false, restart: false, tabPrev: false, tabNext: false };
    this.repeatTimers = { up: 0, down: 0, left: 0, right: 0 };
  }

  setMode(nextMode) {
    if (this.mode === nextMode) return;
    if (this.mode === 'game') {
      this.releaseAllActions();
    }
    this.mode = nextMode;
  }

  releaseAllActions() {
    for (const k of Object.keys(this.prevActions)) {
      if (this.prevActions[k]) {
        this.prevActions[k] = false;
        this.onAction(k, false);
      }
    }
  }

  getActivePad() {
    const pads = this.getPads();
    if (!pads) return null;
    return Array.from(pads).find((p) => p && p.connected) || null;
  }

  rumble(pattern = 14) {
    return triggerGamepadRumble(pattern, this.getPads());
  }

  poll(nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
    const pad = this.getActivePad();
    const isConn = Boolean(pad);
    const nextFamily = pad ? detectGamepadFamily(pad.id) : this.family;
    const nextId = pad ? String(pad.id || '') : '';

    if (isConn !== this.connected || (isConn && (nextFamily !== this.family || nextId !== this.padId))) {
      this.connected = isConn;
      this.family = nextFamily;
      this.padId = nextId;
      if (!isConn) {
        this.releaseAllActions();
        for (const k of Object.keys(this.prevNav)) this.prevNav[k] = false;
      }
      this.onConnectionChange({
        connected: this.connected,
        family: this.family,
        id: this.padId,
        glyphs: getGamepadGlyphs(this.family),
      });
    }

    if (!pad) return;

    const snap = readGamepadSnapshot(pad);
    if (snap.anyInput) {
      this.onAnyInput({ family: this.family, glyphs: getGamepadGlyphs(this.family) });
    }

    // Pause and Restart work as edge-triggered buttons in both modes
    if (snap.nav.pause && !this.prevNav.pause) {
      this.onNav('pause');
    }
    if (snap.nav.restart && !this.prevNav.restart) {
      this.onNav('restart');
    }

    if (this.mode === 'game') {
      for (const k of Object.keys(snap.actions)) {
        if (snap.actions[k] !== this.prevActions[k]) {
          this.prevActions[k] = snap.actions[k];
          this.onAction(k, snap.actions[k]);
        }
      }
    } else {
      // Menu navigation mode with smooth directional hold-repeat
      for (const dir of ['up', 'down', 'left', 'right']) {
        const down = snap.nav[dir];
        const wasDown = this.prevNav[dir];
        if (down && !wasDown) {
          this.onNav(dir);
          this.repeatTimers[dir] = nowMs + NAV_REPEAT_DELAY_MS;
        } else if (down && wasDown && nowMs >= this.repeatTimers[dir]) {
          this.onNav(dir);
          this.repeatTimers[dir] = nowMs + NAV_REPEAT_INTERVAL_MS;
        } else if (!down) {
          this.repeatTimers[dir] = 0;
        }
      }

      for (const btn of ['confirm', 'cancel', 'random', 'tabPrev', 'tabNext']) {
        if (snap.nav[btn] && !this.prevNav[btn]) {
          this.onNav(btn);
        }
      }
    }

    this.prevNav = { ...snap.nav };
  }
}
