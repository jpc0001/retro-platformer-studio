import test from 'node:test';
import assert from 'node:assert/strict';
import { PlatformerEngine } from '../src/engine.js';
import { createNewProject } from '../src/project.js';
import { TILES, TILE_SIZE } from '../src/constants.js';
import { encodeSharedGame, decodeSharedHash } from '../src/shareCodec.js';
import { applyLevelKvOverrides } from '../src/levelKv.js';

const dummyAudio = { play() {}, ensureContext() {} };
const dummyRenderer = { getCanvas() { return null; } };

function makeEngine() {
  return new PlatformerEngine({
    spriteRenderer: dummyRenderer,
    audio: dummyAudio,
    onWin() {},
    onPickup() {},
    onAbilityChange() {},
    onHaptic() {},
  });
}

function stepFrames(engine, count, dt = 1 / 60) {
  for (let i = 0; i < count; i++) {
    engine.update(dt);
  }
}

test('player lands solidly on ground across all 10 premade levels and never falls through', () => {
  const templates = [
    'marathon',
    'crateria',
    'brinstar',
    'fortress',
    'skyrun',
    'cavern',
    'frostpeak',
    'starfleet',
    'cloudvault',
    'clockwork',
  ];
  for (const id of templates) {
    const proj = createNewProject(id);
    const eng = makeEngine();
    eng.start(proj, 0);
    stepFrames(eng, 90);
    assert.equal(eng.player.onGround, true, `Template ${id} player should stand on ground`);
    assert.ok(eng.player.y < eng.rows * TILE_SIZE, `Template ${id} player fell out of world`);
  }
});

test('decoded cloud level (#play=v2.) + applyLevelKvOverrides keeps valid grid and solid ground', async () => {
  const orig = createNewProject('marathon');
  const { hash } = await encodeSharedGame(orig);
  const decodedWrapper = await decodeSharedHash(hash);

  // Test both proper destructured project and defensive wrapper unwrap
  for (const input of [decodedWrapper.project, decodedWrapper]) {
    const { project } = applyLevelKvOverrides(input, [
      { key: 'difficulty', value: 'Hard', valueType: 'string' },
      { key: 'gravityOverride', value: '1400', valueType: 'number' },
    ]);
    const eng = makeEngine();
    eng.start(project, 0);
    stepFrames(eng, 90);
    assert.equal(eng.player.onGround, true, 'Decoded cloud level player must stand on solid ground');
    assert.equal(eng.project.physics.gravity, 1400);
    assert.ok(eng.player.y < eng.rows * TILE_SIZE);
  }
});

test('one-way platforms catch high-speed falls and do NOT drop through when running sideways with down held', () => {
  const proj = createNewProject('blank');
  const room = proj.rooms[0];
  // Clear room and place a one-way platform bridge at row 12, cols 2..20, and solid ground at row 18
  for (let r = 0; r < room.rows; r++) {
    for (let c = 0; c < room.cols; c++) {
      room.grid[r][c] = TILES.EMPTY;
    }
  }
  for (let c = 1; c <= 25; c++) {
    room.grid[12][c] = TILES.PLATFORM;
    room.grid[18][c] = TILES.GRASS;
  }
  room.grid[2][5] = TILES.SPAWN; // Drop from 10 tiles high to hit terminal velocity!
  proj.physics.gravity = 1800;

  const eng = makeEngine();
  eng.start(proj, 0);
  // Hold right + down simultaneously (simulating diagonal mobile touch D-pad!)
  eng.setKey('right', true);
  eng.setKey('down', true);
  stepFrames(eng, 120);

  const platformTopY = 12 * TILE_SIZE;
  assert.equal(eng.player.onGround, true, 'Player must land on one-way platform even when falling fast with down+right held');
  assert.equal(eng.player.y + eng.player.h, platformTopY, 'Player feet should rest cleanly on top of row 12 one-way platform');

  // Now release right and deliberately tap pure down -> SHOULD drop through!
  eng.setKey('right', false);
  eng.setKey('down', false);
  stepFrames(eng, 2);
  eng.setKey('down', true);
  stepFrames(eng, 45);
  assert.ok(eng.player.y + eng.player.h > platformTopY + 16, 'Deliberate pure-down tap should drop through one-way platform');
  assert.equal(eng.player.y + eng.player.h, 18 * TILE_SIZE, 'Player should land cleanly on lower solid ground');
});

test('moving platforms carry player horizontally, vertically rising, and vertically descending without fall-through', () => {
  const proj = createNewProject('blank');
  const room = proj.rooms[0];
  for (let r = 0; r < room.rows; r++) {
    for (let c = 0; c < room.cols; c++) {
      room.grid[r][c] = TILES.EMPTY;
    }
  }
  // Vertical elevator moving rapidly between row 14 and row 6
  room.grid[14][10] = TILES.MOVING_PLATFORM;
  room.contraptions.platforms['10,14'] = { endC: 16, endR: 6, speed: 120 };
  room.grid[10][10] = TILES.SPAWN;

  const eng = makeEngine();
  eng.start(proj, 0);

  // Let player fall onto the fast-rising diagonal moving platform and ride it for 3 full seconds (up AND back down!)
  stepFrames(eng, 180);
  const plat = eng.movingPlatforms[0];
  assert.equal(eng.player.onGround, true, 'Player must stay grounded on fast diagonal moving platform');
  assert.ok(
    Math.abs(eng.player.y + eng.player.h - plat.y) <= 2,
    `Player feet (${eng.player.y + eng.player.h}) should stay locked to moving platform top (${plat.y})`
  );
});

test('pressing Up does NOT jump on ground, climbs ladders, and Jump button jumps normally', () => {
  const proj = createNewProject('blank');
  const room = proj.rooms[0];
  for (let r = 0; r < room.rows; r++) {
    for (let c = 0; c < room.cols; c++) {
      room.grid[r][c] = TILES.EMPTY;
    }
  }
  for (let c = 1; c <= 20; c++) {
    room.grid[16][c] = TILES.GRASS;
  }
  room.grid[15][5] = TILES.SPAWN;
  // Ladder a few tiles to the right
  for (let r = 10; r <= 15; r++) {
    room.grid[r][10] = TILES.LADDER;
  }

  const eng = makeEngine();
  eng.start(proj, 0);
  stepFrames(eng, 15);
  assert.equal(eng.player.onGround, true);
  const groundedY = eng.player.y;

  // Pressing Up on flat ground must NOT jump!
  eng.setKey('up', true);
  stepFrames(eng, 15);
  assert.equal(eng.player.onGround, true, 'Pressing Up must NOT make the player jump');
  assert.equal(eng.player.y, groundedY, 'Player Y must stay unchanged when pressing Up off a ladder');
  eng.setKey('up', false);

  // Pressing Jump MUST jump normally!
  eng.setKey('jump', true);
  stepFrames(eng, 8);
  assert.equal(eng.player.onGround, false, 'Pressing Jump should lift player off ground');
  assert.ok(eng.player.y < groundedY - 12, 'Player should rise cleanly on Jump');
  eng.setKey('jump', false);
  stepFrames(eng, 60);
  assert.equal(eng.player.onGround, true);

  // Move onto ladder and verify Up still climbs ladders
  eng.player.x = 10 * TILE_SIZE + 2;
  const beforeClimbY = eng.player.y;
  eng.setKey('up', true);
  stepFrames(eng, 20);
  assert.equal(eng.player.onLadder, true, 'Pressing Up on a ladder should still climb');
  assert.ok(eng.player.y < beforeClimbY - 16, 'Player should climb upward on ladder');
});

test('walking and jumping on a moving platform is smooth with zero onGround flicker or vertical jitter', () => {
  const proj = createNewProject('blank');
  const room = proj.rooms[0];
  for (let r = 0; r < room.rows; r++) {
    for (let c = 0; c < room.cols; c++) {
      room.grid[r][c] = TILES.EMPTY;
    }
  }
  // Wide diagonal moving platform
  room.grid[14][10] = TILES.MOVING_PLATFORM;
  room.contraptions.platforms['10,14'] = { endC: 22, endR: 10, speed: 70 };
  room.grid[13][10] = TILES.SPAWN;

  const eng = makeEngine();
  eng.start(proj, 0);
  stepFrames(eng, 15);
  const plat = eng.movingPlatforms[0];
  assert.equal(eng.player.ridingPlatform, plat, 'Player should attach explicitly to moving platform');

  // Stand still for 40 frames: onGround MUST stay true every single frame with zero vertical offset
  for (let i = 0; i < 40; i++) {
    eng.update(1 / 60);
    assert.equal(eng.player.onGround, true, `Frame ${i}: onGround must not flicker while riding`);
    assert.equal(eng.player.ridingPlatform, plat, `Frame ${i}: ridingPlatform must remain locked`);
    assert.ok(Math.abs(eng.player.y + eng.player.h - plat.y) < 0.001, `Frame ${i}: feet must stay exact on platform top`);
  }

  // Walk smoothly right and then left while on the moving platform
  const relStart = eng.player.x - plat.x;
  eng.setKey('right', true);
  for (let i = 0; i < 10; i++) {
    eng.update(1 / 60);
    assert.equal(eng.player.onGround, true, `Walk-right frame ${i}: must stay grounded smoothly`);
  }
  const relAfterRight = eng.player.x - plat.x;
  assert.ok(relAfterRight > relStart + 4, 'Walking right on moving platform should advance relative to platform');

  eng.setKey('right', false);
  eng.setKey('left', true);
  for (let i = 0; i < 18; i++) {
    eng.update(1 / 60);
    assert.equal(eng.player.onGround, true, `Walk-left frame ${i}: must stay grounded smoothly`);
  }
  const relAfterLeft = eng.player.x - plat.x;
  assert.ok(relAfterLeft < relAfterRight - 2, 'Walking left on moving platform should move left relative to platform');
  eng.setKey('left', false);

  // Jump cleanly off the moving platform on the very first press
  const preJumpY = eng.player.y;
  eng.setKey('jump', true);
  eng.update(1 / 60);
  assert.equal(eng.player.ridingPlatform, null, 'Jumping must detach from moving platform immediately');
  assert.equal(eng.player.onGround, false, 'Jumping must lift off moving platform immediately');
  stepFrames(eng, 8);
  assert.ok(eng.player.y < preJumpY - 12, 'Player should rise cleanly after jumping off moving platform');
});

test('fatal damage plays retro death cutscene with cause message, Mario death hop, paused timer, and clean respawn', () => {
  const playedSounds = [];
  const proj = createNewProject('blank');
  const room = proj.rooms[0];
  for (let r = 0; r < room.rows; r++) {
    for (let c = 0; c < room.cols; c++) {
      room.grid[r][c] = TILES.EMPTY;
    }
  }
  for (let c = 1; c <= 20; c++) {
    room.grid[16][c] = TILES.GRASS;
  }
  room.grid[15][4] = TILES.SPAWN;
  room.grid[15][10] = TILES.CHECKPOINT;
  room.grid[16][14] = TILES.LAVA;

  const eng = new PlatformerEngine({
    spriteRenderer: dummyRenderer,
    audio: { play(key) { playedSounds.push(key); }, ensureContext() {} },
    onWin() {},
    onPickup() {},
    onAbilityChange() {},
    onHaptic() {},
  });
  eng.start(proj, 0);
  stepFrames(eng, 15);

  // Activate checkpoint first, then step into lava
  eng.player.x = 10 * TILE_SIZE + 2;
  stepFrames(eng, 2);
  assert.ok(eng.activeCheckpoint, 'Checkpoint should activate');

  const elapsedBeforeDeath = eng.elapsed;
  const deathX = 14 * TILE_SIZE + 2;
  eng.player.x = deathX;
  eng.player.y = 15 * TILE_SIZE + 4;
  stepFrames(eng, 2);

  // Must NOT abruptly teleport on frame 0 — must enter deathCutscene!
  assert.ok(eng.deathCutscene, 'Fatal lava hit must trigger deathCutscene');
  assert.equal(eng.deathCutscene.cause, 'lava');
  assert.equal(eng.deathCutscene.title, 'MELTED IN MAGMA!');
  assert.equal(eng.deathCutscene.respawnLabel, 'Returning to Save Beacon...');
  assert.ok(playedSounds.includes('death'), 'Must trigger descending 8-bit death jingle');
  assert.equal(eng.player.hp, 0, 'HUD hearts should show 0 HP during death cutscene');
  assert.equal(eng.hurtPlayer(99, 'pit'), false, 'Double-kill calls during cutscene must be ignored');

  // Freeze-frame phase (~0.15s in): world paused, hero has not hopped yet
  const startHeroY = eng.deathCutscene.heroY;
  stepFrames(eng, 9);
  assert.equal(eng.deathCutscene.hopStarted, false, 'Hero should hold briefly in freeze-frame before hopping');
  assert.equal(eng.deathCutscene.heroY, startHeroY);

  // Hop phase (~0.45s in): hero arcs upward and spins while elapsed timer stays frozen
  stepFrames(eng, 18);
  assert.equal(eng.deathCutscene.hopStarted, true, 'Hero should start classic death hop after freeze-frame');
  assert.ok(eng.deathCutscene.heroY < startHeroY - 12, 'Hero should arc upward at start of death hop');
  assert.ok(Math.abs(eng.deathCutscene.heroSpin) > 0.5, 'Hero should spin during tumble');
  assert.ok(eng.elapsed - elapsedBeforeDeath < 0.06, 'Course timer must pause while death cutscene plays');

  // Let cutscene finish (total ~1.75s) -> clean respawn at checkpoint with full HP and fade-in curtain!
  stepFrames(eng, 78);
  assert.equal(eng.deathCutscene, null, 'Death cutscene should finish cleanly');
  assert.equal(eng.player.x, eng.activeCheckpoint.x, 'Hero should respawn at activated checkpoint X');
  assert.equal(eng.player.y, eng.activeCheckpoint.y, 'Hero should respawn at activated checkpoint Y');
  assert.equal(eng.player.hp, eng.player.maxHp, 'Hero should respawn with full HP');
  assert.ok(eng.respawnFadeTimer > 0, 'Respawn should trigger brief smooth fade-in curtain');

  // Fade-in curtain should finish cleanly within 0.35s
  stepFrames(eng, 22);
  assert.equal(eng.respawnFadeTimer, 0, 'Respawn fade-in curtain should decay to 0');
});

test('pressing Jump after skipReadyAt fast-forwards death cutscene into respawn fade', () => {
  const proj = createNewProject('blank');
  const eng = makeEngine();
  eng.start(proj, 0);
  stepFrames(eng, 10);

  eng.hurtPlayer(99, 'pit');
  assert.ok(eng.deathCutscene);
  assert.equal(eng.deathCutscene.title, 'FELL INTO THE ABYSS!');
  assert.equal(eng.deathCutscene.respawnLabel, 'Returning to Start...');

  // Advance past skipReadyAt (0.58s -> ~38 frames)
  stepFrames(eng, 38);
  assert.ok(eng.deathCutscene.timer >= eng.deathCutscene.skipReadyAt);
  assert.ok(eng.deathCutscene.timer < eng.deathCutscene.fadeStart);

  // Tap Jump -> should immediately jump to fadeStart and finish shortly after
  eng.setKey('jump', true);
  eng.update(1 / 60);
  eng.setKey('jump', false);
  assert.ok(eng.deathCutscene.timer >= eng.deathCutscene.fadeStart, 'Jump press should skip straight to fade transition');

  stepFrames(eng, 25);
  assert.equal(eng.deathCutscene, null, 'Skipped cutscene should finish respawn quickly');
  assert.equal(eng.player.hp, eng.player.maxHp);
});

