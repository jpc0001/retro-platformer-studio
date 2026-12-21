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

import { TILES } from '../src/constants.js';
import { ProjectStore } from '../src/project.js';
import { LevelEditor } from '../src/levelEditor.js';
import { StudioGamepadBuilder } from '../src/studioGamepadBuilder.js';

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

test('StudioGamepadBuilder supports continuous paint/erase, box fill, undo/redo, palette drawer, right-stick pan, and quick menu', () => {
  const store = new ProjectStore();
  store.loadTemplate('blank');
  const mockCanvas = {
    clientWidth: 800,
    clientHeight: 450,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  };
  const editor = new LevelEditor({
    canvas: mockCanvas,
    store,
    spriteRenderer: { getCanvas() { return null; } },
  });
  editor.setSelectedTile(TILES.BRICK);

  const selectedTiles = [];
  const selectedTools = [];
  const menuActions = [];
  let playtestToggles = 0;

  const builder = new StudioGamepadBuilder({
    levelEditor: editor,
    onSelectTile: (id) => selectedTiles.push(id),
    onSelectTool: (t) => selectedTools.push(t),
    onTogglePlaytest: () => { playtestToggles += 1; },
    onUndo: () => store.undo(),
    onRedo: () => store.redo(),
    onMenuAction: (id) => menuActions.push(id),
  });

  let activePad = makePad({ axes: [0, 0, 0, 0], pressed: [] });
  const ctrl = new GamepadController({
    getPads: () => [activePad],
    onEditorPoll: (snap, nowMs, dtMs) => builder.poll(snap, nowMs, dtMs),
  });
  ctrl.setMode('editor');

  // Position cursor cleanly at (10, 10)
  editor.ensureGamepadCursor();
  editor.gamepadCursor.c = 10;
  editor.gamepadCursor.r = 10;

  // 1. Hold A (button 0) + step right twice -> paints 3 consecutive Brick tiles in 1 stroke!
  activePad = makePad({ pressed: [0] });
  ctrl.poll(1000);
  assert.equal(store.project.grid[10][10], TILES.BRICK);

  activePad = makePad({ pressed: [0, 15] }); // D-Pad right while holding A
  ctrl.poll(1050);
  assert.equal(store.project.grid[10][11], TILES.BRICK);

  activePad = makePad({ pressed: [0] });
  ctrl.poll(1100);
  activePad = makePad({ pressed: [0, 15] });
  ctrl.poll(1150);
  assert.equal(store.project.grid[10][12], TILES.BRICK);

  // Release A
  activePad = makePad({ pressed: [] });
  ctrl.poll(1200);

  // 2. Press LT (button 6) -> undoes the entire 3-tile stroke cleanly!
  activePad = makePad({ pressed: [6] });
  ctrl.poll(1250);
  assert.equal(store.project.grid[10][10], TILES.EMPTY);
  assert.equal(store.project.grid[10][12], TILES.EMPTY);

  // Press RT (button 7) -> redoes the 3-tile stroke!
  activePad = makePad({ pressed: [7] });
  ctrl.poll(1300);
  assert.equal(store.project.grid[10][10], TILES.BRICK);
  assert.equal(store.project.grid[10][12], TILES.BRICK);

  // 3. Press B (button 1) -> erases cell (12, 10)
  activePad = makePad({ pressed: [1] });
  ctrl.poll(1350);
  assert.equal(store.project.grid[10][12], TILES.EMPTY);
  activePad = makePad({ pressed: [] });
  ctrl.poll(1400);

  // 4. Press Y (button 3) -> cycles tool from paint to box, then 2-corner box fill!
  activePad = makePad({ pressed: [3] });
  ctrl.poll(1450);
  assert.equal(editor.tool, 'box');
  assert.equal(selectedTools[selectedTools.length - 1], 'box');

  activePad = makePad({ pressed: [0] }); // set start corner at (12, 10)
  ctrl.poll(1500);
  assert.ok(editor.gamepadBoxStart);
  activePad = makePad({ pressed: [15, 13] }); // move right + down to (13, 11)
  ctrl.poll(1550);
  activePad = makePad({ pressed: [0] }); // confirm fill 2x2 box!
  ctrl.poll(1600);
  assert.equal(editor.gamepadBoxStart, null);
  assert.equal(store.project.grid[10][12], TILES.BRICK);
  assert.equal(store.project.grid[11][13], TILES.BRICK);
  activePad = makePad({ pressed: [] });
  ctrl.poll(1650);

  // 5. Press X (button 2) -> opens Console Tile Palette, RB switches category, A picks tile & switches back to paint!
  activePad = makePad({ pressed: [2] });
  ctrl.poll(1700);
  assert.equal(builder.overlay, 'palette');

  activePad = makePad({ pressed: [5] }); // RB next category
  ctrl.poll(1750);
  const nextCatIdx = builder.paletteCategoryIdx;
  assert.ok(nextCatIdx >= 0);

  activePad = makePad({ pressed: [0] }); // A confirm tile
  ctrl.poll(1800);
  assert.equal(builder.overlay, null);
  assert.ok(selectedTiles.length >= 1);

  // 6. Right stick pan moves camera smoothly
  const startCamX = editor.camX;
  activePad = makePad({ axes: [0, 0, 0.95, 0], pressed: [] });
  ctrl.poll(1860);
  assert.ok(editor.camX > startCamX + 5, 'Right stick should pan camera smoothly');

  // 7. Select/View (button 8) opens Studio Quick Menu, A runs focused action, Start toggles playtest
  activePad = makePad({ pressed: [8] });
  ctrl.poll(1900);
  assert.equal(builder.overlay, 'menu');
  activePad = makePad({ pressed: [0] });
  ctrl.poll(1950);
  assert.equal(builder.overlay, null);
  assert.equal(menuActions[0], 'playtest');

  activePad = makePad({ pressed: [9] });
  ctrl.poll(2000);
  assert.equal(playtestToggles, 1);
});

