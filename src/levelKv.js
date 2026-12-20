import { WORLD_THEMES } from './constants.js';
import { sanitizeTitle } from './shareCodec.js';

export const LEVEL_CODE_RE = /^[A-Z0-9][A-Z0-9-]{3,23}$/;
export const KV_KEY_RE = /^[a-zA-Z0-9_.-]{1,32}$/;
export const KV_VALUE_TYPES = Object.freeze(['string', 'number', 'boolean']);
export const MAX_KV_PAIRS_PER_LEVEL = 16;
export const MAX_KV_VALUE_LEN = 160;

const UNSAFE_KV_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const VALID_THEME_IDS = new Set(Object.keys(WORLD_THEMES));
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Curated key-value presets for levels. Creators can pick any of these or add
 * their own safe custom key-value pairs.
 */
export const SUGGESTED_KV_PRESETS = Object.freeze([
  { key: 'difficulty', valueType: 'string', defaultValue: 'Normal', placeholder: 'Easy / Normal / Hard / Kaizo', desc: 'Displayed as a badge in Arcade & Android' },
  { key: 'author', valueType: 'string', defaultValue: '', placeholder: 'Creator name', desc: 'Shown on level cards' },
  { key: 'tagline', valueType: 'string', defaultValue: '', placeholder: 'Can you fly over the lava pit?', desc: 'Short subtitle on level cards' },
  { key: 'parTime', valueType: 'number', defaultValue: '45', placeholder: 'Seconds (e.g. 45)', desc: 'Target speedrun time in seconds' },
  { key: 'gravityOverride', valueType: 'number', defaultValue: '', placeholder: '400 - 1800 (live tuning)', desc: 'Overrides room gravity live without re-exporting' },
  { key: 'runSpeedOverride', valueType: 'number', defaultValue: '', placeholder: '90 - 360 (live tuning)', desc: 'Overrides hero top speed live' },
  { key: 'capeEnabled', valueType: 'boolean', defaultValue: 'true', placeholder: 'true / false', desc: 'Live-toggle SNES Cape Feather ability' },
  { key: 'blasterEnabled', valueType: 'boolean', defaultValue: 'true', placeholder: 'true / false', desc: 'Live-toggle Arm Cannon Blaster' },
  { key: 'doubleJumpEnabled', valueType: 'boolean', defaultValue: 'true', placeholder: 'true / false', desc: 'Live-toggle Double Jump' },
  { key: 'wallJumpEnabled', valueType: 'boolean', defaultValue: 'true', placeholder: 'true / false', desc: 'Live-toggle Wall Jump' },
  { key: 'airDashEnabled', valueType: 'boolean', defaultValue: 'false', placeholder: 'true / false', desc: 'Live-toggle Air Dash' },
]);

export function normalizeLevelCode(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return LEVEL_CODE_RE.test(cleaned) ? cleaned : '';
}

export function generateLevelCode(title = 'LEVEL') {
  const prefixRaw = String(title || 'LEVEL')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5);
  const prefix = prefixRaw.length >= 2 ? prefixRaw : 'RETRO';
  let suffix = '';
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint8Array(4);
    cryptoObj.getRandomValues(buf);
    for (let i = 0; i < 4; i++) {
      suffix += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < 4; i++) {
      suffix += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
  }
  return `${prefix}-${suffix}`;
}

export function makeKvDocId(levelCode, key) {
  const normCode = normalizeLevelCode(levelCode);
  if (!normCode) throw new Error('Invalid level code.');
  if (!isValidKvKey(key)) throw new Error('Invalid key name.');
  return `${normCode}__${key}`;
}

export function isValidKvKey(key) {
  return typeof key === 'string' && KV_KEY_RE.test(key) && !FORBIDDEN_KEYS.has(key);
}

export function sanitizeKvValue(rawValue, valueType = 'string') {
  const type = KV_VALUE_TYPES.includes(valueType) ? valueType : 'string';
  if (type === 'boolean') {
    if (typeof rawValue === 'boolean') return rawValue ? 'true' : 'false';
    const lowered = String(rawValue ?? '').trim().toLowerCase();
    return lowered === 'true' || lowered === '1' || lowered === 'yes' ? 'true' : 'false';
  }
  if (type === 'number') {
    const n = Number(String(rawValue ?? '').trim());
    if (!Number.isFinite(n)) {
      throw new Error('Numeric key-value pair must be a valid finite number.');
    }
    return String(Math.round(n * 1000) / 1000).slice(0, 32);
  }
  const cleaned = String(rawValue ?? '')
    .replace(UNSAFE_KV_CHARS_RE, '')
    .trim()
    .slice(0, MAX_KV_VALUE_LEN);
  return cleaned;
}

export function sanitizeKvEntry({ levelCode, key, value, valueType = 'string', isPublic = true }) {
  const normCode = normalizeLevelCode(levelCode);
  if (!normCode) {
    throw new Error('Level code must be 4-24 uppercase letters, digits, or hyphens.');
  }
  const trimmedKey = typeof key === 'string' ? key.trim() : '';
  if (!isValidKvKey(trimmedKey)) {
    throw new Error('Key must be 1-32 characters (letters, numbers, _, ., -).');
  }
  const type = KV_VALUE_TYPES.includes(valueType) ? valueType : 'string';
  const cleanVal = sanitizeKvValue(value, type);
  return {
    id: `${normCode}__${trimmedKey}`,
    levelCode: normCode,
    key: trimmedKey,
    value: cleanVal,
    valueType: type,
    isPublic: Boolean(isPublic),
  };
}

export function parseTypedKvValue(entry) {
  if (!entry || typeof entry !== 'object') return '';
  if (entry.valueType === 'boolean') return entry.value === 'true';
  if (entry.valueType === 'number') {
    const n = Number(entry.value);
    return Number.isFinite(n) ? n : 0;
  }
  return typeof entry.value === 'string' ? entry.value : String(entry.value ?? '');
}

export function sanitizeLevelRecordMetadata({ code, title, theme, roomCount, isPublic, ownerName }) {
  const normCode = normalizeLevelCode(code);
  if (!normCode) {
    throw new Error('Level code must be 4-24 uppercase letters, numbers, or hyphens.');
  }
  const cleanTitle = sanitizeTitle(title, 'Untitled Level', 32);
  const cleanTheme = VALID_THEME_IDS.has(theme) ? theme : 'overworld';
  const cleanRooms = Math.max(1, Math.min(8, Math.round(Number(roomCount) || 1)));
  const cleanOwner = sanitizeTitle(ownerName, 'Creator', 40);
  return {
    code: normCode,
    title: cleanTitle,
    theme: cleanTheme,
    roomCount: cleanRooms,
    isPublic: Boolean(isPublic),
    ownerName: cleanOwner,
  };
}

/**
 * Safely applies centralized Firestore key-value entries to a decoded level project.
 * Only whitelisted gameplay tuning keys can patch physics; all values are strictly clamped.
 * Never mutates the original project object or Object.prototype.
 */
export function applyLevelKvOverrides(rawProject, kvEntries = []) {
  const project =
    rawProject && typeof rawProject === 'object' && !Array.isArray(rawProject.rooms) && rawProject.project
      ? rawProject.project
      : rawProject;
  const patched = {
    ...project,
    physics: { ...(project?.physics || {}) },
  };
  const metadata = Object.create(null);
  const customPairs = [];
  const appliedOverrides = [];

  if (!Array.isArray(kvEntries)) {
    return { project: patched, metadata, customPairs, appliedOverrides };
  }

  for (const raw of kvEntries.slice(0, MAX_KV_PAIRS_PER_LEVEL)) {
    if (!raw || typeof raw !== 'object' || !isValidKvKey(raw.key)) continue;
    const key = raw.key;
    const valueType = KV_VALUE_TYPES.includes(raw.valueType) ? raw.valueType : 'string';
    let cleanVal;
    try {
      cleanVal = sanitizeKvValue(raw.value, valueType);
    } catch {
      continue;
    }
    const typed = parseTypedKvValue({ value: cleanVal, valueType });
    customPairs.push({ key, value: cleanVal, valueType, typed });

    if (key === 'difficulty' || key === 'author' || key === 'tagline' || key === 'hint' || key === 'parTime') {
      metadata[key] = cleanVal;
      continue;
    }

    if (key === 'gravityOverride' && typeof typed === 'number' && Number.isFinite(typed)) {
      patched.physics.gravity = Math.max(400, Math.min(1800, Math.round(typed)));
      appliedOverrides.push(`gravity=${patched.physics.gravity}`);
    } else if (key === 'runSpeedOverride' && typeof typed === 'number' && Number.isFinite(typed)) {
      patched.physics.maxSpeed = Math.max(90, Math.min(360, Math.round(typed)));
      appliedOverrides.push(`speed=${patched.physics.maxSpeed}`);
    } else if (key === 'capeEnabled' && typeof typed === 'boolean') {
      patched.physics.cape = typed;
      appliedOverrides.push(`cape=${typed ? 'on' : 'off'}`);
    } else if (key === 'blasterEnabled' && typeof typed === 'boolean') {
      patched.physics.blaster = typed;
      appliedOverrides.push(`blaster=${typed ? 'on' : 'off'}`);
    } else if (key === 'doubleJumpEnabled' && typeof typed === 'boolean') {
      patched.physics.doubleJump = typed;
      appliedOverrides.push(`doubleJump=${typed ? 'on' : 'off'}`);
    } else if (key === 'wallJumpEnabled' && typeof typed === 'boolean') {
      patched.physics.wallJump = typed;
      appliedOverrides.push(`wallJump=${typed ? 'on' : 'off'}`);
    } else if (key === 'airDashEnabled' && typeof typed === 'boolean') {
      patched.physics.airDash = typed;
      appliedOverrides.push(`airDash=${typed ? 'on' : 'off'}`);
    }
  }

  return { project: patched, metadata, customPairs, appliedOverrides };
}
