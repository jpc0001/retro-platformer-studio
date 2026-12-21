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
      studio: '□',
      palette: '□',
      tool: '△',
      undo: 'L2',
      redo: 'R2',
      pick: 'L3',
      zoom: 'R3',
      menu: 'Share',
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
      studio: 'Y',
      palette: 'Y',
      tool: 'X',
      undo: 'ZL',
      redo: 'ZR',
      pick: 'LS',
      zoom: 'RS',
      menu: '−',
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
    studio: 'X',
    palette: 'X',
    tool: 'Y',
    undo: 'LT',
    redo: 'RT',
    pick: 'LS',
    zoom: 'RS',
    menu: 'View',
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

function applyRadialDeadzone(rawX, rawY, deadzone) {
  const mag = Math.hypot(rawX, rawY);
  if (mag < deadzone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - deadzone) / Math.max(0.001, 1 - deadzone));
  return {
    x: (rawX / mag) * scaled,
    y: (rawY / mag) * scaled,
  };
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
      studio: false,
      pause: false,
      restart: false,
      tabPrev: false,
      tabNext: false,
    },
    raw: {
      lx: 0,
      ly: 0,
      rx: 0,
      ry: 0,
      dpad: { up: false, down: false, left: false, right: false },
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
    },
    anyInput: false,
  };
  if (!pad || !pad.connected) return empty;

  const axX = Number(pad.axes?.[0]) || 0;
  const axY = Number(pad.axes?.[1]) || 0;
  const radial = Math.hypot(axX, axY);
  const stickX = radial >= deadzone ? axX : 0;
  const stickY = radial >= deadzone ? axY : 0;
  const leftStick = applyRadialDeadzone(axX, axY, deadzone);

  const rxRaw = Number(pad.axes?.[2]) || 0;
  const ryRaw = Number(pad.axes?.[3]) || 0;
  const rightStick = applyRadialDeadzone(rxRaw, ryRaw, deadzone);

  const dpadUp = isBtnPressed(pad, 12);
  const dpadDown = isBtnPressed(pad, 13);
  const dpadLeft = isBtnPressed(pad, 14);
  const dpadRight = isBtnPressed(pad, 15);

  const left = stickX < -deadzone || dpadLeft;
  const right = stickX > deadzone || dpadRight;
  const up = stickY < -Math.max(deadzone, 0.36) || dpadUp;
  const down = stickY > Math.max(deadzone, 0.36) || dpadDown;

  const btnA = isBtnPressed(pad, 0);
  const btnB = isBtnPressed(pad, 1);
  const btnX = isBtnPressed(pad, 2);
  const btnY = isBtnPressed(pad, 3);
  const btnLB = isBtnPressed(pad, 4);
  const btnRB = isBtnPressed(pad, 5);
  const btnLT = isBtnPressed(pad, 6);
  const btnRT = isBtnPressed(pad, 7);
  const btnSelect = isBtnPressed(pad, 8);
  const btnStart = isBtnPressed(pad, 9);
  const btnL3 = isBtnPressed(pad, 10);
  const btnR3 = isBtnPressed(pad, 11);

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
    studio: btnX,
    pause: btnStart,
    restart: btnSelect,
    tabPrev: btnLB,
    tabNext: btnRB,
  };

  const raw = {
    lx: leftStick.x,
    ly: leftStick.y,
    rx: rightStick.x,
    ry: rightStick.y,
    dpad: { up: dpadUp, down: dpadDown, left: dpadLeft, right: dpadRight },
    a: btnA,
    b: btnB,
    x: btnX,
    y: btnY,
    lb: btnLB,
    rb: btnRB,
    lt: btnLT,
    rt: btnRT,
    l3: btnL3,
    r3: btnR3,
    select: btnSelect,
    start: btnStart,
  };

  const anyInput =
    Object.values(actions).some(Boolean) ||
    btnLT ||
    btnL3 ||
    btnR3 ||
    btnSelect ||
    btnStart ||
    rightStick.x !== 0 ||
    rightStick.y !== 0;

  return { actions, nav, raw, anyInput };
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
    onEditorPoll = null,
    onConnectionChange = null,
    onAnyInput = null,
    getPads = null,
  } = {}) {
    this.onAction = onAction || (() => {});
    this.onNav = onNav || (() => {});
    this.onEditorPoll = onEditorPoll || null;
    this.onConnectionChange = onConnectionChange || (() => {});
    this.onAnyInput = onAnyInput || (() => {});
    this.getPads = getPads || (() => (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : []));

    this.mode = 'menu'; // 'menu' | 'game' | 'editor'
    this.connected = false;
    this.family = 'xbox';
    this.padId = '';
    this.lastPollMs = 0;

    this.prevActions = { left: false, right: false, up: false, down: false, jump: false, shoot: false, dash: false, spin: false };
    this.prevNav = { up: false, down: false, left: false, right: false, confirm: false, cancel: false, random: false, studio: false, pause: false, restart: false, tabPrev: false, tabNext: false };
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
    const dtMs = this.lastPollMs > 0 ? Math.max(0, Math.min(80, nowMs - this.lastPollMs)) : 16;
    this.lastPollMs = nowMs;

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

    if (this.mode === 'editor') {
      if (this.onEditorPoll) {
        this.onEditorPoll(snap, nowMs, dtMs);
      }
      this.prevNav = { ...snap.nav };
      return;
    }

    // Pause and Restart work as edge-triggered buttons in both menu and game modes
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

      for (const btn of ['confirm', 'cancel', 'random', 'studio', 'tabPrev', 'tabNext']) {
        if (snap.nav[btn] && !this.prevNav[btn]) {
          this.onNav(btn);
        }
      }
    }

    this.prevNav = { ...snap.nav };
  }
}
