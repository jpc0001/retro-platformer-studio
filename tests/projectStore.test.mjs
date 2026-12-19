import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal in-memory localStorage polyfill for Node testing
function createMemoryStorage(maxBytes = 5 * 1024 * 1024) {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      const str = String(v);
      if (str.length > maxBytes) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, str);
    },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

globalThis.localStorage = createMemoryStorage();

const { ProjectStore, createNewProject } = await import('../src/project.js');

test('migrates legacy v1 autosave seamlessly into v2 library slot #1', () => {
  localStorage.clear();
  const legacy = createNewProject('skyrun');
  legacy.title = 'My Legacy Mario';
  localStorage.setItem('retro_platformer_studio_v1', JSON.stringify(legacy));

  const store = new ProjectStore();
  assert.equal(store.getGameCount(), 1);
  assert.equal(store.project.title, 'My Legacy Mario');
  assert.ok(localStorage.getItem('retro_platformer_studio_library_v2'));
});

test('supports create, clone (with smart copy titles), rename, switch, and delete', () => {
  localStorage.clear();
  const store = new ProjectStore();
  assert.equal(store.getGameCount(), 1);
  const firstId = store.getActiveId();

  // Create new game from template
  const created = store.createGame('cavern');
  assert.equal(created.ok, true);
  assert.equal(store.getGameCount(), 2);
  assert.equal(store.project.title, 'Metroid Cavern');

  // Clone twice -> smart copy numbering without "(Copy) (Copy)"
  const clone1 = store.cloneGame(created.slot.id);
  assert.equal(clone1.ok, true);
  assert.equal(clone1.slot.project.title, 'Metroid Cavern (Copy)');

  const clone2 = store.cloneGame(clone1.slot.id);
  assert.equal(clone2.ok, true);
  assert.equal(clone2.slot.project.title, 'Metroid Cavern (Copy 2)');
  assert.equal(store.getGameCount(), 4);

  // Rename non-active slot
  assert.equal(store.renameGame(clone1.slot.id, 'Boss Rush'), true);
  assert.equal(store.listGames().find((g) => g.id === clone1.slot.id).title, 'Boss Rush');

  // Switch back to first slot
  assert.equal(store.switchGame(firstId), true);
  assert.equal(store.getActiveId(), firstId);

  // Delete cloned slots and verify persistence across reload
  assert.equal(store.deleteGame(clone2.slot.id).ok, true);
  assert.equal(store.getGameCount(), 3);

  const reloaded = new ProjectStore();
  assert.equal(reloaded.getGameCount(), 3);
  assert.equal(reloaded.getActiveId(), firstId);
  assert.ok(reloaded.listGames().some((g) => g.title === 'Boss Rush'));
});

test('addSharedProject saves shared copy without overwriting existing slots and deduplicates title', () => {
  localStorage.clear();
  const store = new ProjectStore();
  const shared = createNewProject('crateria');
  shared.title = 'Crateria Kingdom';

  const res = store.addSharedProject(shared);
  assert.equal(res.ok, true);
  assert.equal(store.getGameCount(), 2);
  assert.equal(res.slot.project.title, 'Crateria Kingdom (Copy)');
  assert.equal(store.getActiveId(), res.slot.id);
});

test('deleting the last remaining game cleanly replaces it with a fresh Blank Canvas', () => {
  localStorage.clear();
  const store = new ProjectStore();
  const onlyId = store.getActiveId();
  const res = store.deleteGame(onlyId);
  assert.equal(res.ok, true);
  assert.equal(res.replacedLast, true);
  assert.equal(store.getGameCount(), 1);
  assert.equal(store.project.title, 'My New Game');
});
