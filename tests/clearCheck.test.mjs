import test from 'node:test';
import assert from 'node:assert/strict';
import { createNewProject } from '../src/project.js';
import { TILES } from '../src/constants.js';
import {
  CLEAR_HASH_RE,
  clearMemoryVerifiedClears,
  computeGameplayFingerprint,
  formatClearTime,
  getVerifiedClear,
  recordVerifiedClear,
} from '../src/clearCheck.js';

test('computeGameplayFingerprint stays stable on cosmetic edits and changes on gameplay edits', async () => {
  const proj = createNewProject('marathon');
  const hash1 = await computeGameplayFingerprint(proj);
  assert.match(hash1, CLEAR_HASH_RE);

  // Cosmetic change (title / sprite / sound) should preserve clear check
  const renamed = JSON.parse(JSON.stringify(proj));
  renamed.title = 'Super Cape Run Deluxe';
  renamed.sounds.jump.pitch = 510;
  const hashCosmetic = await computeGameplayFingerprint(renamed);
  assert.equal(hashCosmetic, hash1);

  // Editing a single tile must invalidate the clear check
  const editedTile = JSON.parse(JSON.stringify(proj));
  editedTile.rooms[0].grid[10][10] = TILES.SPIKE;
  const hashTile = await computeGameplayFingerprint(editedTile);
  assert.notEqual(hashTile, hash1);

  // Editing physics or starting abilities must invalidate the clear check
  const editedPhysics = JSON.parse(JSON.stringify(proj));
  editedPhysics.physics.gravity = 1500;
  const hashPhysics = await computeGameplayFingerprint(editedPhysics);
  assert.notEqual(hashPhysics, hash1);

  // Adding a gameplay-affecting KV override must change the effective fingerprint
  const hashWithKvOverride = await computeGameplayFingerprint(proj, [
    { key: 'gravityOverride', value: '1400', valueType: 'number' },
  ]);
  assert.notEqual(hashWithKvOverride, hash1);

  // Adding a metadata-only KV pair (tagline/difficulty) preserves the fingerprint
  const hashWithMetaKv = await computeGameplayFingerprint(proj, [
    { key: 'difficulty', value: 'Hard', valueType: 'string' },
    { key: 'tagline', value: 'Can you fly?', valueType: 'string' },
  ]);
  assert.equal(hashWithMetaKv, hash1);
});

test('recordVerifiedClear and getVerifiedClear track completions and keep best time', async () => {
  clearMemoryVerifiedClears();
  const proj = createNewProject('crateria');
  assert.equal(await getVerifiedClear(proj), null);

  const rec1 = await recordVerifiedClear(proj, { timeSec: 18.4, coins: 5, totalCoins: 10, source: 'studio' });
  assert.equal(rec1.clearTimeMs, 18400);
  assert.equal(formatClearTime(rec1.clearTimeMs), '18.4s');

  const found = await getVerifiedClear(proj);
  assert.ok(found);
  assert.equal(found.clearHash, rec1.clearHash);
  assert.equal(found.clearTimeMs, 18400);

  // Faster clear updates best time
  const rec2 = await recordVerifiedClear(proj, { timeSec: 12.1, coins: 10, totalCoins: 10, source: 'player' });
  assert.equal(rec2.clearTimeMs, 12100);

  // Editing level invalidates previous clear
  const modified = JSON.parse(JSON.stringify(proj));
  modified.rooms[0].grid[5][5] = TILES.BRICK;
  assert.equal(await getVerifiedClear(modified), null);
});
