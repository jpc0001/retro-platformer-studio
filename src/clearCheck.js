import { applyLevelKvOverrides } from './levelKv.js';

export const CLEAR_HASH_RE = /^[0-9a-f]{64}$/;
export const MIN_CLEAR_TIME_MS = 100;
export const MAX_CLEAR_TIME_MS = 3600000;
export const VERIFIED_CLEARS_STORAGE_KEY = 'retro_studio_verified_clears_v1';
const MAX_STORED_CLEARS = 100;

const memoryClears = new Map();

function sortObjectKeys(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const out = {};
  for (const key of Object.keys(obj).sort()) {
    const val = obj[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      out[key] = sortObjectKeys(val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

function canonicalizeContraptions(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const wires = Array.isArray(c.wires)
    ? c.wires
        .filter((w) => w && typeof w.from === 'string' && typeof w.to === 'string')
        .map((w) => `${w.from}->${w.to}`)
        .sort()
    : [];

  return {
    wires,
    platforms: sortObjectKeys(c.platforms),
    warps: sortObjectKeys(c.warps),
  };
}

/**
 * Produces a deterministic snapshot of all gameplay-affecting data in a level:
 * room grids, contraptions/wires/warps, physics & abilities, and enemy config.
 * Excludes cosmetic-only data (title, sprites, sounds, theme) so renaming or
 * repainting art after beating a level does not wipe a valid Clear Check.
 */
export function canonicalizeGameplayData(project) {
  const rooms = Array.isArray(project?.rooms) && project.rooms.length > 0
    ? project.rooms
    : [{
        cols: project?.cols || 0,
        rows: project?.rows || 0,
        grid: project?.grid || [],
        contraptions: project?.contraptions || {},
      }];

  return {
    v: 1,
    rooms: rooms.map((room) => ({
      cols: Number(room.cols) || 0,
      rows: Number(room.rows) || 0,
      grid: Array.isArray(room.grid) ? room.grid : [],
      contraptions: canonicalizeContraptions(room.contraptions),
    })),
    physics: sortObjectKeys(project?.physics),
    enemyConfig: sortObjectKeys(project?.enemyConfig),
  };
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Computes a 64-char SHA-256 hex fingerprint of the effective playable level
 * (including any live physics-override KV pairs).
 */
export async function computeGameplayFingerprint(project, kvPairs = []) {
  const effective = Array.isArray(kvPairs) && kvPairs.length > 0
    ? applyLevelKvOverrides(project, kvPairs).project
    : project;

  const json = JSON.stringify(canonicalizeGameplayData(effective));
  const data = new TextEncoder().encode(json);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') {
    throw new Error('Secure SHA-256 hashing is unavailable in this browser context.');
  }
  const digest = await subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

function loadStorageMap() {
  const map = new Map(memoryClears);
  try {
    if (typeof localStorage === 'undefined') return map;
    const raw = localStorage.getItem(VERIFIED_CLEARS_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return map;
    for (const [hash, rec] of Object.entries(parsed)) {
      if (!CLEAR_HASH_RE.test(hash) || !rec || typeof rec !== 'object') continue;
      const ms = Math.round(Number(rec.clearTimeMs));
      if (!Number.isFinite(ms) || ms < MIN_CLEAR_TIME_MS || ms > MAX_CLEAR_TIME_MS) continue;
      map.set(hash, {
        clearHash: hash,
        clearTimeMs: ms,
        coins: Math.max(0, Math.round(Number(rec.coins) || 0)),
        totalCoins: Math.max(0, Math.round(Number(rec.totalCoins) || 0)),
        source: typeof rec.source === 'string' ? rec.source : 'studio',
        clearedAt: Number(rec.clearedAt) || Date.now(),
      });
    }
  } catch {
    // Ignore storage read errors
  }
  return map;
}

function persistStorageMap(map) {
  const sorted = Array.from(map.values())
    .sort((a, b) => (b.clearedAt || 0) - (a.clearedAt || 0))
    .slice(0, MAX_STORED_CLEARS);

  memoryClears.clear();
  const obj = {};
  for (const rec of sorted) {
    memoryClears.set(rec.clearHash, rec);
    obj[rec.clearHash] = rec;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VERIFIED_CLEARS_STORAGE_KEY, JSON.stringify(obj));
    }
  } catch {
    // Ignore storage quota errors; in-memory map remains intact
  }
}

export async function recordVerifiedClear(
  project,
  { timeSec = 0, coins = 0, totalCoins = 0, kvPairs = [], source = 'studio' } = {}
) {
  const clearHash = await computeGameplayFingerprint(project, kvPairs);
  const clearTimeMs = Math.max(
    MIN_CLEAR_TIME_MS,
    Math.min(MAX_CLEAR_TIME_MS, Math.round((Number(timeSec) || 0) * 1000))
  );

  const map = loadStorageMap();
  const prev = map.get(clearHash);
  const record = {
    clearHash,
    clearTimeMs: prev ? Math.min(prev.clearTimeMs, clearTimeMs) : clearTimeMs,
    coins: Math.max(0, Math.round(Number(coins) || 0)),
    totalCoins: Math.max(0, Math.round(Number(totalCoins) || 0)),
    source,
    clearedAt: Date.now(),
  };
  map.set(clearHash, record);
  persistStorageMap(map);
  return record;
}

export async function getVerifiedClear(project, kvPairs = []) {
  const clearHash = await computeGameplayFingerprint(project, kvPairs);
  const map = loadStorageMap();
  return map.get(clearHash) || null;
}

export function clearMemoryVerifiedClears() {
  memoryClears.clear();
}

export function formatClearTime(clearTimeMs) {
  const ms = Number(clearTimeMs);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return `${(ms / 1000).toFixed(1)}s`;
}
