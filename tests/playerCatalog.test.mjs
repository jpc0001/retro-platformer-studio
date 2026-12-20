import test from 'node:test';
import assert from 'node:assert/strict';
import { filterPlayableLevels, pickRandomLevel } from '../src/playerCatalog.js';

const SAMPLE = [
  { key: 'cloud:MARIO-7K3P', source: 'cloud', code: 'MARIO-7K3P', title: 'Cape Sky Run', ownerName: 'Alex', theme: 'overworld', kvSummary: ['difficulty: Hard'] },
  { key: 'cloud:LAVA-9Q2M', source: 'cloud', code: 'LAVA-9Q2M', title: 'Magma Boss Keep', ownerName: 'Sam', theme: 'castle', kvSummary: ['tagline: Watch out'] },
  { key: 'builtin:marathon', source: 'builtin', code: 'BUILT-IN', title: 'Mario Marathon', ownerName: 'Retro Studio', theme: 'overworld', kvSummary: [] },
  { key: 'saved:OLD-1111', source: 'saved', code: 'OLD-1111', title: 'Cavern Escape', ownerName: 'Alex', theme: 'cavern', kvSummary: [] },
];

test('filterPlayableLevels filters cleanly by source tab, theme, and search query', () => {
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'all' }).length, 4);
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'cloud' }).length, 2);
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'builtin' }).length, 1);
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'all', theme: 'overworld' }).length, 2);
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'all', query: 'magma' }).length, 1);
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'all', query: '7k3p' }).length, 1);
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'all', query: 'hard' }).length, 1);
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'cloud', theme: 'castle', query: 'sam' }).length, 1);
  assert.equal(filterPlayableLevels(SAMPLE, { tab: 'cloud', theme: 'cavern' }).length, 0);
});

test('pickRandomLevel avoids repeating the current level when multiple levels exist', () => {
  assert.equal(pickRandomLevel([]), null);
  assert.equal(pickRandomLevel([SAMPLE[0]], { excludeKey: SAMPLE[0].key }), SAMPLE[0]);

  for (let i = 0; i < 20; i++) {
    const picked = pickRandomLevel(SAMPLE, {
      excludeKey: 'cloud:MARIO-7K3P',
      rng: () => (i % 10) / 10,
    });
    assert.ok(picked);
    assert.notEqual(picked.key, 'cloud:MARIO-7K3P');
  }
});
