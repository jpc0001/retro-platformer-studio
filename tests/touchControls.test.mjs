import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDpadDirections,
  DPAD_DEADZONE_ENTER,
  DPAD_DEADZONE_EXIT,
  isEditableTextTarget,
  installNoSelectGuard,
} from '../src/touchControls.js';

test('virtual D-pad stays completely neutral inside the center dead zone', () => {
  const radius = 70;
  // Enter dead zone is 70 * 0.25 = 17.5px
  const samples = [
    [0, 0],
    [8, 0],
    [-12, 6],
    [0, -15],
    [13, 10], // dist ~16.4 < 17.5
    [-17, 0], // dist 17 < 17.5
  ];
  for (const [dx, dy] of samples) {
    const res = computeDpadDirections(dx, dy, radius, null);
    assert.deepEqual(
      res,
      { left: false, right: false, up: false, down: false },
      `Expected neutral inside dead zone for (${dx}, ${dy})`
    );
  }
  assert.ok(DPAD_DEADZONE_ENTER > 0.16 && DPAD_DEADZONE_ENTER < 0.34, 'Dead zone should sit between 0.16 and 0.34');
  assert.ok(DPAD_DEADZONE_EXIT < DPAD_DEADZONE_ENTER, 'Exit dead zone should provide hysteresis');
});

test('virtual D-pad registers clean horizontal running without accidental Up or Down', () => {
  const radius = 70;
  // Mid-range thumb push right (20px > 17.5px) engages cleanly now
  const gentleRight = computeDpadDirections(20, 0, radius, null);
  assert.deepEqual(gentleRight, { left: false, right: true, up: false, down: false });

  // Running right with natural slight upward or downward thumb drift
  const slightUpRight = computeDpadDirections(48, -22, radius, null);
  assert.deepEqual(slightUpRight, { left: false, right: true, up: false, down: false });

  const slightDownRight = computeDpadDirections(48, 25, radius, null);
  assert.deepEqual(slightDownRight, { left: false, right: true, up: false, down: false });

  const cleanLeft = computeDpadDirections(-45, 5, radius, null);
  assert.deepEqual(cleanLeft, { left: true, right: false, up: false, down: false });
});

test('virtual D-pad hysteresis prevents chatter near the dead-zone boundary and releases near center', () => {
  const radius = 70;
  // Push right firmly past enter dead zone (17.5px)
  const engaged = computeDpadDirections(30, 0, radius, null);
  assert.deepEqual(engaged, { left: false, right: true, up: false, down: false });

  // Slightly pull back to 15px (between exit 12.6px and enter 17.5px): should stay engaged cleanly
  const held = computeDpadDirections(15, 0, radius, engaged);
  assert.deepEqual(held, { left: false, right: true, up: false, down: false });

  // Slide back into center (9px < 12.6px): returns cleanly to neutral
  const released = computeDpadDirections(9, 0, radius, held);
  assert.deepEqual(released, { left: false, right: false, up: false, down: false });
});

test('virtual D-pad registers intentional Up and Down pushes for ladders and drop-through', () => {
  const radius = 70;
  assert.deepEqual(
    computeDpadDirections(4, -48, radius, null),
    { left: false, right: false, up: true, down: false }
  );
  assert.deepEqual(
    computeDpadDirections(-5, 48, radius, null),
    { left: false, right: false, up: false, down: true }
  );
});

test('installNoSelectGuard blocks selectstart/dragstart on UI controls while keeping text inputs editable', () => {
  const listeners = new Map();
  const mockDoc = {
    addEventListener(name, fn) {
      listeners.set(name, fn);
    },
    removeEventListener(name) {
      listeners.delete(name);
    },
  };

  const cleanup = installNoSelectGuard(mockDoc);
  const dispatch = (name, target) => {
    let prevented = false;
    listeners.get(name)?.({ target, preventDefault() { prevented = true; } });
    return prevented;
  };

  // UI buttons, text spans, sliders, and canvas must be blocked from selection & drag
  assert.equal(dispatch('selectstart', { tagName: 'BUTTON' }), true);
  assert.equal(dispatch('selectstart', { tagName: 'SPAN' }), true);
  assert.equal(dispatch('selectstart', { tagName: 'INPUT', type: 'range' }), true);
  assert.equal(dispatch('dragstart', { tagName: 'CANVAS' }), true);

  // Editable text inputs remain selectable for typing/editing
  assert.equal(isEditableTextTarget({ tagName: 'INPUT', type: 'text' }), true);
  assert.equal(isEditableTextTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(dispatch('selectstart', { tagName: 'INPUT', type: 'text' }), false);
  assert.equal(dispatch('selectstart', { tagName: 'TEXTAREA' }), false);

  cleanup();
});
