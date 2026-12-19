import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHARE_HASH_PREFIX,
  MAX_ENCODED_CHARS,
  MAX_ENEMIES_PER_LEVEL,
  encodeSharedGame,
  decodeSharedHash,
  sanitizeTitle,
} from '../src/shareCodec.js';
import { TILES } from '../src/constants.js';
import { createDefaultSprites } from '../src/defaultSprites.js';
import { createDefaultSounds } from '../src/audio.js';
import { getTemplateLevel } from '../src/defaultLevels.js';

function makeProject(tplId = 'crateria') {
  const tpl = getTemplateLevel(tplId);
  return {
    version: 1,
    title: tpl.title,
    theme: tpl.theme,
    cols: tpl.cols,
    rows: tpl.rows,
    grid: tpl.grid,
    physics: {
      runSpeed: 155,
      jumpPower: 354,
      gravity: 980,
      airControl: 85,
      maxHp: 3,
      stomp: true,
      blaster: false,
      doubleJump: false,
      wallJump: true,
      airDash: false,
    },
    sprites: createDefaultSprites(),
    sounds: createDefaultSounds(),
  };
}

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

test('round-trips starter level compactly (< 1,000 chars) with exact fidelity', async () => {
  const orig = makeProject('crateria');
  const { hash, stats } = await encodeSharedGame(orig);

  assert.ok(hash.startsWith(SHARE_HASH_PREFIX));
  assert.ok(stats.encodedChars < 1000, `Expected compact URL (< 1000 chars), got ${stats.encodedChars}`);
  assert.equal(stats.customSpriteCount, 0);

  const { project } = await decodeSharedHash(`https://jpc0001.github.io/retro-platformer-studio/${hash}`);
  assert.equal(project.title, orig.title);
  assert.equal(project.theme, orig.theme);
  assert.deepEqual(project.grid, orig.grid);
  assert.deepEqual(project.physics, orig.physics);
  assert.deepEqual(project.sprites.hero_idle, orig.sprites.hero_idle);
  assert.deepEqual(project.sounds, orig.sounds);
});

test('round-trips custom hero sprite, physics, and 8-bit sounds accurately', async () => {
  const orig = makeProject('cavern');
  orig.title = 'Samus Secret Boss';
  orig.physics.airDash = true;
  orig.physics.maxHp = 6;
  orig.sprites.hero_idle[0][0] = '#00ffaa';
  orig.sprites.hero_idle[15][15] = '#ff1122';
  orig.sounds.jump.wave = 'triangle';
  orig.sounds.jump.pitch = 420;

  const { hash, stats } = await encodeSharedGame(orig);
  assert.equal(stats.customSpriteCount, 1);
  assert.equal(stats.customSoundCount, 1);

  const { project } = await decodeSharedHash(hash);
  assert.equal(project.title, 'Samus Secret Boss');
  assert.equal(project.physics.airDash, true);
  assert.equal(project.physics.maxHp, 6);
  assert.equal(project.sprites.hero_idle[0][0], '#00ffaa');
  assert.equal(project.sprites.hero_idle[15][15], '#ff1122');
  assert.equal(project.sounds.jump.wave, 'triangle');
  assert.equal(project.sounds.jump.pitch, 420);
  assert.equal(project.sounds.jump.label, 'Jump');
});

test('SECURITY: blocks zip bomb payload before memory expansion', async () => {
  // 512 KB of zeroes compresses to ~520 bytes via deflate-raw!
  const bomb = new Uint8Array(512 * 1024);
  const compressed = await compressRaw(bomb);
  assert.ok(compressed.byteLength < 2000, 'Zip bomb should be tiny compressed');
  const fakeHash = `${SHARE_HASH_PREFIX}${toBase64Url(compressed)}`;

  await assert.rejects(
    () => decodeSharedHash(fakeHash),
    /exceeded maximum safe size/i
  );
});

test('SECURITY: rejects oversized URL strings before base64 decoding', async () => {
  const huge = `${SHARE_HASH_PREFIX}${'A'.repeat(MAX_ENCODED_CHARS + 100)}`;
  await assert.rejects(() => decodeSharedHash(huge), /maximum allowed length/i);
});

test('SECURITY: resists prototype pollution and strips unknown keys', async () => {
  const evilJson = JSON.stringify({
    v: 1,
    t: 'Safe\u202ETitle\x00Test',
    th: 'overworld',
    c: 4,
    r: 2,
    g: [0, 8],
    p: JSON.parse('{"__proto__":{"polluted":true},"maxHp":999999,"gravity":"NaN"}'),
    sd: { jump: [0, 99999, -50, 50000] },
  });
  const compressed = await compressRaw(new TextEncoder().encode(evilJson));
  const { project } = await decodeSharedHash(`${SHARE_HASH_PREFIX}${toBase64Url(compressed)}`);

  assert.equal(({}).polluted, undefined, 'Object.prototype must never be polluted');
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
