import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHARE_HASH_PREFIX,
  SHARE_HASH_PREFIX_V2,
  MAX_ENCODED_CHARS,
  MAX_ENEMIES_PER_LEVEL,
  encodeSharedGame,
  decodeSharedHash,
  sanitizeTitle,
} from '../src/shareCodec.js';
import { MAX_ROOMS, TILES } from '../src/constants.js';
import { createNewProject } from '../src/project.js';

async function compressRaw(uint8) {
  const cs = new CompressionStream('deflate-raw');
  const w = cs.writable.getWriter();
  w.write(uint8);
  w.close();
  const r = cs.readable.getReader();
  const parts = [];
  let total = 0;
  while (true) {
    const { done, value } = await r.read();
    if (done) break;
    parts.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

test('round-trips expanded 2-room Crateria Kingdom (120×22 + 84×22) compactly (< 2,000 chars)', async () => {
  const orig = createNewProject('crateria');
  assert.equal(orig.rooms.length, 2);

  const { hash, stats } = await encodeSharedGame(orig);

  assert.ok(hash.startsWith(SHARE_HASH_PREFIX_V2));
  assert.ok(stats.encodedChars < 2000, `Expected compact multi-room URL (< 2000 chars), got ${stats.encodedChars}`);
  assert.equal(stats.customSpriteCount, 0);
  assert.equal(stats.roomCount, 2);

  const { project } = await decodeSharedHash(`https://jpc0001.github.io/retro-platformer-studio/${hash}`);
  assert.equal(project.title, orig.title);
  assert.equal(project.rooms.length, 2);
  assert.equal(project.rooms[0].cols, 120);
  assert.equal(project.rooms[0].rows, 22);
  assert.equal(project.rooms[1].cols, 84);
  assert.equal(project.rooms[1].rows, 22);
  assert.deepEqual(project.rooms[0].grid, orig.rooms[0].grid);
  assert.deepEqual(project.rooms[1].grid, orig.rooms[1].grid);
  assert.deepEqual(project.rooms[0].contraptions, orig.rooms[0].contraptions);
  assert.deepEqual(project.rooms[1].contraptions, orig.rooms[1].contraptions);
  assert.deepEqual(project.physics, orig.physics);
  assert.deepEqual(project.enemyConfig, orig.enemyConfig);
  assert.deepEqual(project.sprites.hero_idle, orig.sprites.hero_idle);
  assert.deepEqual(project.sounds, orig.sounds);
});

test('round-trips big premade levels (Marathon, Brinstar, Fortress, Frostbite, Starfleet, Cloud Vault, Clockwork) compactly', async () => {
  for (const id of ['marathon', 'brinstar', 'fortress', 'frostpeak', 'starfleet', 'cloudvault', 'clockwork']) {
    const orig = createNewProject(id);
    const { hash, stats } = await encodeSharedGame(orig);
    assert.ok(hash.startsWith(SHARE_HASH_PREFIX_V2));
    assert.ok(stats.encodedChars < 2500, `Expected compact URL for ${id}, got ${stats.encodedChars}`);
    const { project } = await decodeSharedHash(hash);
    assert.equal(project.title, orig.title);
    assert.equal(project.rooms.length, orig.rooms.length);
    for (let i = 0; i < orig.rooms.length; i++) {
      assert.equal(project.rooms[i].cols, orig.rooms[i].cols);
      assert.equal(project.rooms[i].rows, orig.rooms[i].rows);
      assert.deepEqual(project.rooms[i].grid, orig.rooms[i].grid);
      assert.deepEqual(project.rooms[i].contraptions, orig.rooms[i].contraptions);
    }
  }
});

test('round-trips custom hero sprite, cape physics, enemyConfig, and 8-bit sounds accurately', async () => {
  const orig = createNewProject('cavern');
  orig.title = 'Samus Secret Boss';
  orig.physics.airDash = true;
  orig.physics.cape = true;
  orig.physics.maxHp = 6;
  orig.rooms[0].grid[22][5] = TILES.POWER_CAPE;
  orig.enemyConfig.boss.hp = 12;
  orig.enemyConfig.boss.stompable = false;
  orig.enemyConfig.chaser.speed = 92;
  orig.sprites.hero_shoot[0][0] = '#00ffaa';
  orig.sprites.hero_shoot[15][15] = '#ff1122';
  orig.sounds.jump.wave = 'triangle';
  orig.sounds.jump.pitch = 420;
  orig.sounds.cape.endPitch = 780;

  const { hash, stats } = await encodeSharedGame(orig);
  assert.equal(stats.customSpriteCount, 1);
  assert.equal(stats.customSoundCount, 2);

  const { project } = await decodeSharedHash(hash);
  assert.equal(project.title, 'Samus Secret Boss');
  assert.equal(project.physics.airDash, true);
  assert.equal(project.physics.cape, true);
  assert.equal(project.physics.maxHp, 6);
  assert.equal(project.rooms[0].grid[22][5], TILES.POWER_CAPE);
  assert.equal(project.enemyConfig.boss.hp, 12);
  assert.equal(project.enemyConfig.boss.stompable, false);
  assert.equal(project.enemyConfig.chaser.speed, 92);
  assert.equal(project.sprites.hero_shoot[0][0], '#00ffaa');
  assert.equal(project.sprites.hero_shoot[15][15], '#ff1122');
  assert.equal(project.sounds.jump.wave, 'triangle');
  assert.equal(project.sounds.jump.pitch, 420);
  assert.equal(project.sounds.jump.label, 'Jump');
  assert.equal(project.sounds.cape.endPitch, 780);
  assert.equal(project.sounds.cape.label, 'Cape Swoop');
});

test('BACKWARDS COMPAT: decodes legacy Phase 1 #play=v1. share links into valid multi-room projects', async () => {
  const legacyV1 = {
    v: 1,
    t: 'Classic Phase 1 Map',
    th: 'overworld',
    c: 4,
    r: 2,
    g: [TILES.SPAWN, 1, TILES.EMPTY, 3, TILES.GRASS, 4],
    p: { runSpeed: 180, maxHp: 4, blaster: true },
  };
  const compressed = await compressRaw(new TextEncoder().encode(JSON.stringify(legacyV1)));
  const { project } = await decodeSharedHash(`${SHARE_HASH_PREFIX}${toBase64Url(compressed)}`);

  assert.equal(project.title, 'Classic Phase 1 Map');
  assert.equal(project.rooms.length, 1);
  assert.equal(project.theme, 'overworld');
  assert.equal(project.grid[0][0], TILES.SPAWN);
  assert.equal(project.grid[1][0], TILES.GRASS);
  assert.equal(project.physics.runSpeed, 180);
  assert.equal(project.physics.blaster, true);
  assert.ok(project.enemyConfig.boss.hp >= 1);
});

test('SECURITY: blocks zip bomb payload before memory expansion', async () => {
  // 512 KB of zeroes compresses to ~520 bytes via deflate-raw!
  const bomb = new Uint8Array(512 * 1024);
  const compressed = await compressRaw(bomb);
  assert.ok(compressed.byteLength < 2000, 'Zip bomb should be tiny compressed');
  const fakeHash = `${SHARE_HASH_PREFIX_V2}${toBase64Url(compressed)}`;

  await assert.rejects(
    () => decodeSharedHash(fakeHash),
    /exceeded maximum safe size/i
  );
});

test('SECURITY: rejects oversized URL strings before base64 decoding', async () => {
  const huge = `${SHARE_HASH_PREFIX_V2}${'A'.repeat(MAX_ENCODED_CHARS + 100)}`;
  await assert.rejects(() => decodeSharedHash(huge), /maximum allowed length/i);
});

test('SECURITY: rejects payloads exceeding MAX_ROOMS cleanly', async () => {
  const tooManyRooms = Array.from({ length: MAX_ROOMS + 2 }, (_, i) => ({
    n: `Room ${i + 1}`,
    th: 'overworld',
    c: 4,
    r: 2,
    g: [0, 8],
  }));
  const compressed = await compressRaw(new TextEncoder().encode(JSON.stringify({ v: 2, t: 'Spam', rm: tooManyRooms })));
  await assert.rejects(
    () => decodeSharedHash(`${SHARE_HASH_PREFIX_V2}${toBase64Url(compressed)}`),
    /Invalid room count/i
  );
});

test('SECURITY: resists prototype pollution, sanitizes sign text, clamps enemyConfig & wires', async () => {
  const evilJson = JSON.stringify({
    v: 2,
    t: 'Safe\u202ETitle\x00Test',
    rm: [
      {
        n: 'Room 1',
        th: 'overworld',
        c: 4,
        r: 2,
        g: [0, 8],
        ct: {
          w: [['0,0', '999,999'], ['1,1', '2,1']],
          s: { '1,0': `Hello\u202E\x00${'X'.repeat(120)}` },
          d: { '2,0': 99 },
        },
      },
      { n: 'Room 2', th: 'castle', c: 4, r: 2, g: [0, 8] },
    ],
    p: JSON.parse('{"__proto__":{"polluted":true},"maxHp":999999,"gravity":"NaN"}'),
    ec: { boss: [9999, 999, 1, 0] },
    sd: { jump: [0, 99999, -50, 50000] },
  });
  const compressed = await compressRaw(new TextEncoder().encode(evilJson));
  const { project } = await decodeSharedHash(`${SHARE_HASH_PREFIX_V2}${toBase64Url(compressed)}`);

  assert.equal(({}).polluted, undefined, 'Object.prototype must never be polluted');
  assert.equal(project.rooms.length, 2);
  assert.equal(project.rooms[0].contraptions.wires.length, 1, 'Out-of-bounds wires must be dropped');
  assert.equal(project.rooms[0].contraptions.signs['1,0'].length, 80, 'Sign text must cap at 80 chars');
  assert.ok(!project.rooms[0].contraptions.signs['1,0'].includes('\u202E'));
  assert.equal(project.rooms[0].contraptions.warps['2,0'].targetRoom, 1, 'Warp target must clamp to room count - 1');
  assert.equal(project.enemyConfig.boss.speed, 140, 'Enemy speed must clamp to 140');
  assert.equal(project.enemyConfig.boss.hp, 15, 'Enemy HP must clamp to 15');
  assert.equal(project.physics.maxHp, 8, 'maxHp must clamp to 8');
  assert.equal(project.physics.gravity, 980, 'NaN gravity must fall back safely');
  assert.equal(project.sounds.jump.pitch, 1400, 'pitch must clamp');
  assert.equal(project.sounds.jump.label, 'Jump', 'sound label must stay canonical');
  assert.equal(project.title, 'SafeTitleTest', 'control & bidi chars must be stripped');
});

test('SECURITY: caps enemy flood levels to prevent FPS DoS', async () => {
  const floodPayload = {
    v: 1,
    t: 'Enemy Flood',
    th: 'castle',
    c: 40,
    r: 10,
    g: [TILES.ENEMY_WALKER, 400], // 400 enemies!
  };
  const compressed = await compressRaw(new TextEncoder().encode(JSON.stringify(floodPayload)));
  const { project, stats } = await decodeSharedHash(`${SHARE_HASH_PREFIX}${toBase64Url(compressed)}`);

  let actualEnemies = 0;
  for (const row of project.grid) {
    for (const tile of row) {
      if (tile === TILES.ENEMY_WALKER) actualEnemies++;
    }
  }
  assert.equal(actualEnemies, MAX_ENEMIES_PER_LEVEL);
  assert.equal(stats.enemyCount, MAX_ENEMIES_PER_LEVEL);
});

test('SECURITY: rejects malformed RLE and invalid sprite colors cleanly', async () => {
  const badRle = { v: 1, t: 'Bad', th: 'overworld', c: 4, r: 2, g: [0, -5] };
  const c1 = await compressRaw(new TextEncoder().encode(JSON.stringify(badRle)));
  await assert.rejects(() => decodeSharedHash(`${SHARE_HASH_PREFIX}${toBase64Url(c1)}`));

  const badColor = {
    v: 1, t: 'BadColor', th: 'overworld', c: 2, r: 2, g: [0, 4],
    sp: { hero_idle: [['javascript:alert(1)'], [1, 256]] },
  };
  const c2 = await compressRaw(new TextEncoder().encode(JSON.stringify(badColor)));
  await assert.rejects(() => decodeSharedHash(`${SHARE_HASH_PREFIX}${toBase64Url(c2)}`), /Invalid sprite color/i);
});

test('sanitizeTitle strips control/bidi chars and enforces 32-char limit', () => {
  assert.equal(sanitizeTitle('  \u202E<script>\x07  '), '<script>');
  assert.equal(sanitizeTitle('A'.repeat(60)).length, 32);
  assert.equal(sanitizeTitle('   '), 'Shared Game');
});
