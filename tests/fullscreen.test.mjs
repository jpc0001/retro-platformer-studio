import test from 'node:test';
import assert from 'node:assert/strict';
import { createFullscreenController } from '../src/fullscreen.js';

function createMockClassList() {
  const set = new Set();
  return {
    toggle(cls, force) {
      if (force === undefined) {
        if (set.has(cls)) set.delete(cls);
        else set.add(cls);
      } else if (force) {
        set.add(cls);
      } else {
        set.delete(cls);
      }
    },
    contains(cls) {
      return set.has(cls);
    },
  };
}

function createMockDoc({ fullscreenEnabled = true } = {}) {
  const listeners = new Map();
  const doc = {
    fullscreenEnabled,
    fullscreenElement: null,
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, new Set());
      listeners.get(evt).add(fn);
    },
    removeEventListener(evt, fn) {
      listeners.get(evt)?.delete(fn);
    },
    emit(evt) {
      for (const fn of listeners.get(evt) || []) fn();
    },
    exitFullscreen() {
      doc.fullscreenElement = null;
      doc.emit('fullscreenchange');
      return Promise.resolve();
    },
  };
  return doc;
}

test('fullscreen controller enters and exits via native Fullscreen API', async () => {
  const doc = createMockDoc();
  let requestCalls = 0;
  let fakeNow = 1000;
  const el = {
    classList: createMockClassList(),
    requestFullscreen() {
      requestCalls += 1;
      doc.fullscreenElement = el;
      doc.emit('fullscreenchange');
      return Promise.resolve();
    },
  };

  const states = [];
  const ctrl = createFullscreenController(el, {
    doc,
    now: () => fakeNow,
    onChange: (s) => states.push(s),
  });

  assert.equal(ctrl.isActive(), false);
  ctrl.enter();
  await Promise.resolve();

  assert.equal(requestCalls, 1);
  assert.equal(ctrl.isActive(), true);
  assert.equal(ctrl.isNative(), true);
  assert.equal(el.classList.contains('is-fullscreen'), true);

  // Simulate user pressing Esc in browser after staying in fullscreen (> 450ms)
  fakeNow += 1500;
  doc.fullscreenElement = null;
  doc.emit('fullscreenchange');

  assert.equal(ctrl.isActive(), false);
  assert.equal(el.classList.contains('is-fullscreen'), false);
  assert.equal(states[states.length - 1], false);
  ctrl.destroy();
});

test('fullscreen controller falls back to CSS .is-fullscreen when native API is unavailable (e.g. iOS Safari)', () => {
  const doc = createMockDoc({ fullscreenEnabled: false });
  const el = { classList: createMockClassList() };

  const ctrl = createFullscreenController(el, { doc });
  assert.equal(ctrl.toggle(), true);
  assert.equal(ctrl.isActive(), true);
  assert.equal(ctrl.isNative(), false);
  assert.equal(el.classList.contains('is-fullscreen'), true);

  assert.equal(ctrl.toggle(), false);
  assert.equal(ctrl.isActive(), false);
  assert.equal(el.classList.contains('is-fullscreen'), false);
  ctrl.destroy();
});

test('fullscreen controller retains CSS fallback when native requestFullscreen rejects', async () => {
  const doc = createMockDoc();
  const el = {
    classList: createMockClassList(),
    requestFullscreen() {
      return Promise.reject(new Error('Permissions check failed'));
    },
  };

  const ctrl = createFullscreenController(el, { doc });
  ctrl.enter();
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(ctrl.isActive(), true);
  assert.equal(ctrl.isNative(), false);
  assert.equal(el.classList.contains('is-fullscreen'), true);

  ctrl.exit();
  assert.equal(ctrl.isActive(), false);
  assert.equal(el.classList.contains('is-fullscreen'), false);
  ctrl.destroy();
});

test('fullscreen controller retains CSS fallback when requestFullscreen resolves as a no-op', async () => {
  const doc = createMockDoc();
  const el = {
    classList: createMockClassList(),
    requestFullscreen() {
      // Simulates headless/webview environments where promise resolves without setting fullscreenElement
      return Promise.resolve();
    },
  };

  const ctrl = createFullscreenController(el, { doc });
  ctrl.enter();
  await Promise.resolve();

  assert.equal(ctrl.isActive(), true);
  assert.equal(ctrl.isNative(), false);
  assert.equal(el.classList.contains('is-fullscreen'), true);

  ctrl.toggle();
  assert.equal(ctrl.isActive(), false);
  assert.equal(el.classList.contains('is-fullscreen'), false);
  ctrl.destroy();
});

test('fullscreen controller retains CSS fallback if headless browser immediately aborts native fullscreen', async () => {
  const doc = createMockDoc();
  let fakeNow = 2000;
  const el = {
    classList: createMockClassList(),
    requestFullscreen() {
      doc.fullscreenElement = el;
      doc.emit('fullscreenchange');
      // Browser immediately drops native fullscreen 20ms later
      fakeNow += 20;
      doc.fullscreenElement = null;
      doc.emit('fullscreenchange');
      return Promise.resolve();
    },
  };

  const ctrl = createFullscreenController(el, { doc, now: () => fakeNow });
  ctrl.enter();
  await Promise.resolve();

  assert.equal(ctrl.isActive(), true);
  assert.equal(ctrl.isNative(), false);
  assert.equal(el.classList.contains('is-fullscreen'), true);

  // Explicit exit still works immediately
  ctrl.exit();
  assert.equal(ctrl.isActive(), false);
  assert.equal(el.classList.contains('is-fullscreen'), false);
  ctrl.destroy();
});
