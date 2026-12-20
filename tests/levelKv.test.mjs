import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLevelKvOverrides,
  generateLevelCode,
  isValidKvKey,
  makeKvDocId,
  normalizeLevelCode,
  sanitizeKvEntry,
  sanitizeLevelRecordMetadata,
} from '../src/levelKv.js';
import { createNewProject } from '../src/project.js';

test('normalizeLevelCode enforces uppercase safe arcade codes', () => {
  assert.equal(normalizeLevelCode('  mario-7k3p  '), 'MARIO-7K3P');
  assert.equal(normalizeLevelCode('sky__run! 2026'), 'SKYRUN2026');
  assert.equal(normalizeLevelCode('ab'), '');
  assert.equal(normalizeLevelCode('---'), '');
  assert.equal(normalizeLevelCode(''), '');
});

test('generateLevelCode produces valid deterministic-format arcade codes', () => {
  const code = generateLevelCode('Mario Marathon');
  assert.match(code, /^[A-Z0-9][A-Z0-9-]{3,23}$/);
  assert.equal(normalizeLevelCode(code), code);
});

test('sanitizeKvEntry rejects prototype keys and strips unsafe control/bidi chars', () => {
  assert.equal(isValidKvKey('__proto__'), false);
  assert.equal(isValidKvKey('constructor'), false);
  assert.equal(isValidKvKey('prototype'), false);
  assert.equal(isValidKvKey('bad key!'), false);
  assert.equal(isValidKvKey('gravityOverride'), true);

  assert.throws(() =>
    sanitizeKvEntry({ levelCode: 'MARIO-1234', key: '__proto__', value: 'polluted', valueType: 'string' })
  );

  const clean = sanitizeKvEntry({
    levelCode: 'mario-1234',
    key: 'tagline',
    value: 'Fly\u0007 high \u202Eover lava!',
    valueType: 'string',
    isPublic: true,
  });
  assert.equal(clean.id, 'MARIO-1234__tagline');
  assert.equal(clean.levelCode, 'MARIO-1234');
  assert.equal(clean.value, 'Fly high over lava!');
  assert.equal(makeKvDocId('mario-1234', 'tagline'), 'MARIO-1234__tagline');

  const numEntry = sanitizeKvEntry({
    levelCode: 'MARIO-1234',
    key: 'gravityOverride',
    value: '720.5',
    valueType: 'number',
  });
  assert.equal(numEntry.value, '720.5');

  assert.throws(() =>
    sanitizeKvEntry({ levelCode: 'MARIO-1234', key: 'gravityOverride', value: 'NaN', valueType: 'number' })
  );

  const boolEntry = sanitizeKvEntry({
    levelCode: 'MARIO-1234',
    key: 'capeEnabled',
    value: 'YES',
    valueType: 'boolean',
  });
  assert.equal(boolEntry.value, 'true');
});

test('applyLevelKvOverrides clamps physics overrides and leaves original project untouched', () => {
  const proj = createNewProject('marathon');
  const origGravity = proj.physics.gravity;
  const origCape = proj.physics.cape;

  const res = applyLevelKvOverrides(proj, [
    { key: 'difficulty', value: 'Hard', valueType: 'string' },
    { key: 'tagline', value: 'Soar above the clouds!', valueType: 'string' },
    { key: 'gravityOverride', value: '99999', valueType: 'number' },
    { key: 'runSpeedOverride', value: '12', valueType: 'number' },
    { key: 'capeEnabled', value: 'true', valueType: 'boolean' },
    { key: 'doubleJumpEnabled', value: 'true', valueType: 'boolean' },
    { key: '__proto__', value: 'hack', valueType: 'string' },
  ]);

  assert.equal(proj.physics.gravity, origGravity);
  assert.equal(proj.physics.cape, origCape);
  assert.equal(res.project.physics.gravity, 1800);
  assert.equal(res.project.physics.maxSpeed, 90);
  assert.equal(res.project.physics.cape, true);
  assert.equal(res.project.physics.doubleJump, true);
  assert.equal(res.metadata.difficulty, 'Hard');
  assert.equal(res.metadata.tagline, 'Soar above the clouds!');
  assert.equal(Object.prototype.hasOwnProperty.call(res.metadata, '__proto__'), false);
});

test('sanitizeLevelRecordMetadata clamps rooms and validates themes', () => {
  const meta = sanitizeLevelRecordMetadata({
    code: 'sky-9999',
    title: '  Cloud\u0000 Castle  ',
    theme: 'invalid-theme',
    roomCount: 99,
    isPublic: true,
    ownerName: 'Alex',
  });
  assert.equal(meta.code, 'SKY-9999');
  assert.equal(meta.title, 'Cloud Castle');
  assert.equal(meta.theme, 'overworld');
  assert.equal(meta.roomCount, 8);
  assert.equal(meta.isPublic, true);
  assert.equal(meta.ownerName, 'Alex');
});
