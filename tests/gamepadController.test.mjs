import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectGamepadFamily,
  getGamepadGlyphs,
  readGamepadSnapshot,
  triggerGamepadRumble,
  GamepadController,
  NAV_REPEAT_DELAY_MS,
  NAV_REPEAT_INTERVAL_MS,
} from '../src/gamepadController.js';

function makePad({ id = 'Xbox 360 Controller', axes = [0, 0], pressed = [], vibrationActuator = null } = {}) {
  const buttons = Array.from({ length: 16 }, (_, idx) => ({
    pressed: pressed.includes(idx),
    value: pressed.includes(idx) ? 1 : 0,
  }));
  return {
    id,
    connected: true,
    axes,
    buttons,
    vibrationActuator,
  };
}

test('detectGamepadFamily identifies Xbox/Steam Deck, PlayStation, and Nintendo controllers', () => {
  assert.equal(detectGamepadFamily('Steam Virtual Gamepad'), 'xbox');
  assert.equal(detectGamepadFamily('Xbox Wireless Controller (STANDARD GAMEPAD)'), 'xbox');
  assert.equal(detectGamepadFamily('DualSense Wireless Controller (Vendor: 054c)'), 'playstation');
  assert.equal(detectGamepadFamily('Sony Interactive Entertainment Wireless Controller'), 'playstation');
  assert.equal(detectGamepadFamily('Nintendo Switch Pro Controller (Vendor: 057e)'), 'nintendo');

  assert.equal(getGamepadGlyphs('playstation').confirm, '✕');
  assert.equal(getGamepadGlyphs('xbox').confirm, 'A');
  assert.equal(getGamepadGlyphs('nintendo').confirm, 'B');
});

test('readGamepadSnapshot applies radial analog dead zone and maps gameplay + nav buttons', () => {
  // Inside dead zone: completely neutral
  const idle = readGamepadSnapshot(makePad({ axes: [0.18, -0.15] }));
  assert.equal(idle.actions.left, false);
  assert.equal(idle.actions.right, false);
  assert.equal(idle.actions.up, false);
  assert.equal(idle.anyInput, false);

  // Pushing stick right + A (jump) + X (shoot) + RB (dash)
  const active = readGamepadSnapshot(makePad({ axes: [0.85, 0.1], pressed: [0, 2, 5] }));
  assert.equal(active.actions.right, true);
  assert.equal(active.actions.down, false);
  assert.equal(active.actions.jump, true);
  assert.equal(active.actions.shoot, true);
  assert.equal(active.actions.dash, true);
  assert.equal(active.nav.confirm, true);
  assert.equal(active.anyInput, true);
});

test('GamepadController emits menu nav with repeat and gameplay actions with clean mode switching', () => {
  let activePad = makePad({ axes: [0, 0], pressed: [] });
  const navEvents = [];
  const actionEvents = [];
  const connEvents = [];

  const ctrl = new GamepadController({
    getPads: () => (activePad ? [activePad] : []),
    onNav: (ev) => navEvents.push(ev),
    onAction: (act, down) => actionEvents.push([act, down]),
    onConnectionChange: (info) => connEvents.push(info),
  });

  // Connect & press right in menu mode
  activePad = makePad({ pressed: [15] });
  ctrl.poll(1000);
  assert.equal(connEvents.length, 1);
  assert.equal(connEvents[0].connected, true);
  assert.deepEqual(navEvents, ['right']);

  // Holding past repeat delay triggers smooth auto-repeat
  ctrl.poll(1000 + NAV_REPEAT_DELAY_MS + 5);
  assert.deepEqual(navEvents, ['right', 'right']);
  ctrl.poll(1000 + NAV_REPEAT_DELAY_MS + NAV_REPEAT_INTERVAL_MS + 10);
  assert.deepEqual(navEvents, ['right', 'right', 'right']);

  // Switch to gameplay mode & press Jump + Start
  ctrl.setMode('game');
  activePad = makePad({ pressed: [0, 9] });
  ctrl.poll(2000);
  assert.ok(actionEvents.some(([a, d]) => a === 'jump' && d === true));
  assert.equal(navEvents[navEvents.length - 1], 'pause');

  // Switching back to menu releases held gameplay actions cleanly
  ctrl.setMode('menu');
  assert.ok(actionEvents.some(([a, d]) => a === 'jump' && d === false));
});

test('triggerGamepadRumble invokes dual-rumble vibrationActuator safely', () => {
  const calls = [];
  const pad = makePad({
    vibrationActuator: {
      playEffect(type, opts) {
        calls.push({ type, opts });
        return Promise.resolve('complete');
      },
    },
  });
  const ok = triggerGamepadRumble([20, 40], [pad]);
  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'dual-rumble');
  assert.ok(calls[0].opts.duration >= 30);
});
