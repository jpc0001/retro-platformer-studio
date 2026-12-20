import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDpadDirections,
  DPAD_DEADZONE_ENTER,
  DPAD_DEADZONE_EXIT,
} from '../src/touchControls.js';

test('virtual D-pad stays completely neutral inside the center dead zone', () => {
  const radius = 70;
  const samples = [
    [0, 0],
    [10, 0],
    [-15, 8],
    [0, -20],
    [18, 12], // dist ~21.6 < 70 * 0.34 = 23.8
    [-22, 0], // dist 22 < 23.8
  ];
  for (const [dx, dy] of samples) {
    const res = computeDpadDirections(dx, dy, radius, null);
    assert.deepEqual(
      res,
      { left: false, right: false, up: false, down: false },
      `Expected neutral inside dead zone for (${dx}, ${dy})`
    );
  }
  assert.ok(DPAD_DEADZONE_ENTER >= 0.3, 'Enter dead zone should be at least 30% of pad radius');
  assert.ok(DPAD_DEADZONE_EXIT < DPAD_DEADZONE_ENTER, 'Exit dead zone should provide hysteresis');
});

test('virtual D-pad registers clean horizontal running without accidental Up or Down', () => {
  const radius = 70;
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
  // Push right firmly past enter dead zone (23.8px)
  const engaged = computeDpadDirections(36, 0, radius, null);
  assert.deepEqual(engaged, { left: false, right: true, up: false, down: false });

  // Slightly pull back to 20px (between exit 16.8px and enter 23.8px): should stay engaged cleanly
  const held = computeDpadDirections(20, 0, radius, engaged);
  assert.deepEqual(held, { left: false, right: true, up: false, down: false });

  // Slide back into center (12px < 16.8px): returns cleanly to neutral
  const released = computeDpadDirections(12, 0, radius, held);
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
