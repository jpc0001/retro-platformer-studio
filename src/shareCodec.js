import {
  PHYSICS_PRESETS,
  TILE_SIZE,
  TILES,
  VALID_TILE_IDS,
  WORLD_THEMES,
} from './constants.js';
import { createDefaultSprites } from './defaultSprites.js';
import { createDefaultSounds } from './audio.js';

export const SHARE_HASH_PREFIX = '#play=v1.';
export const MAX_ENCODED_CHARS = 16000;
export const MAX_COMPRESSED_BYTES = 12288;
export const MAX_DECOMPRESSED_BYTES = 131072; // 128 KB hard streaming cap (zip-bomb protection)
export const RECOMMENDED_URL_CHARS = 8000;
export const MAX_ENEMIES_PER_LEVEL = 60;

const MAX_COLS = 256;
const MAX_ROWS = 64;
const WAVES = ['square', 'triangle', 'sawtooth', 'noise'];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const UNSAFE_TITLE_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

const ENEMY_TILES = new Set([
  TILES.ENEMY_WALKER,
  TILES.ENEMY_EDGE,
  TILES.ENEMY_HOPPER,
  TILES.ENEMY_FLYER,
]);

const DEFAULT_PHYSICS = PHYSICS_PRESETS[0].physics;

export function sanitizeTitle(raw, fallback = 'Shared Game') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(UNSAFE_TITLE_CHARS_RE, '').trim().slice(0, 32);
  return cleaned || fallback;
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  if (typeof str !== 'string' || str.length === 0 || !BASE64URL_RE.test(str)) {
    throw new Error('Malformed base64url share payload.');
  }
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deflateRaw(uint8) {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('This browser does not support CompressionStream.');
  }
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  writer.write(uint8);
  writer.close();

  const reader = cs.readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Streaming bounded decompression — aborts immediately if output exceeds maxBytes (blocks zip bombs).
 */
export async function inflateRawBounded(uint8, maxBytes = MAX_DECOMPRESSED_BYTES) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(uint8).then(() => writer.close()).catch(() => {});

  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('Shared link payload exceeded maximum safe size.');
      }
      chunks.push(value);
    }
  } finally {
    await writePromise;
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function rleEncodeFlat(arr) {
  const out = [];
  if (arr.length === 0) return out;
  let cur = arr[0];
  let count = 1;
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] === cur) {
      count++;
    } else {
      out.push(cur, count);
      cur = arr[i];
      count = 1;
    }
  }
  out.push(cur, count);
  return out;
}

function rleDecodeFlat(pairs, expectedLen) {
  if (!Array.isArray(pairs) || pairs.length % 2 !== 0) {
    throw new Error('Invalid RLE stream.');
  }
  const out = new Array(expectedLen);
  let idx = 0;
  for (let i = 0; i < pairs.length; i += 2) {
    const val = pairs[i];
    const count = pairs[i + 1];
    if (!Number.isInteger(val) || !Number.isInteger(count) || count <= 0) {
      throw new Error('Invalid RLE run entry.');
    }
    if (idx + count > expectedLen) {
      throw new Error('RLE stream exceeds expected bounds.');
    }
    for (let k = 0; k < count; k++) {
      out[idx++] = val;
    }
  }
  if (idx !== expectedLen) {
    throw new Error('RLE stream length mismatch.');
  }
  return out;
}

function spritesEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== TILE_SIZE || b.length !== TILE_SIZE) {
    return false;
  }
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const ca = a[y]?.[x] ? a[y][x].toLowerCase() : null;
      const cb = b[y]?.[x] ? b[y][x].toLowerCase() : null;
      if (ca !== cb) return false;
    }
  }
  return true;
}

function encodeSpriteCompact(grid) {
  const palette = [];
  const colorToIdx = new Map();
  const flat = new Array(TILE_SIZE * TILE_SIZE);
  let k = 0;
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const px = grid[y]?.[x];
      if (typeof px === 'string' && HEX_COLOR_RE.test(px)) {
        const norm = px.toLowerCase();
        let idx = colorToIdx.get(norm);
        if (idx === undefined) {
          palette.push(norm);
          idx = palette.length; // 1-based; 0 = transparent
          colorToIdx.set(norm, idx);
        }
        flat[k++] = idx;
      } else {
        flat[k++] = 0;
      }
    }
  }
  return [palette, rleEncodeFlat(flat)];
}

function decodeSpriteCompact(entry) {
  if (!Array.isArray(entry) || entry.length !== 2) {
    throw new Error('Malformed sprite entry.');
  }
  const [rawPalette, rle] = entry;
  if (!Array.isArray(rawPalette) || rawPalette.length > 256) {
    throw new Error('Malformed sprite palette.');
  }
  const palette = rawPalette.map((c) => {
    if (typeof c !== 'string' || !HEX_COLOR_RE.test(c)) {
      throw new Error('Invalid sprite color.');
    }
    return c.toLowerCase();
  });

  const flat = rleDecodeFlat(rle, TILE_SIZE * TILE_SIZE);
  const grid = [];
  for (let y = 0; y < TILE_SIZE; y++) {
    const row = [];
    for (let x = 0; x < TILE_SIZE; x++) {
      const idx = flat[y * TILE_SIZE + x];
      if (idx === 0) {
        row.push(null);
      } else if (idx >= 1 && idx <= palette.length) {
        row.push(palette[idx - 1]);
      } else {
        throw new Error('Sprite color index out of bounds.');
      }
    }
    grid.push(row);
  }
  return grid;
}

/**
 * Encodes a project into a compact, delta-compressed Base64URL payload.
 */
export async function encodeSharedGame(project) {
  const defaultSprites = createDefaultSprites();
  const defaultSounds = createDefaultSounds();

  const cols = Math.max(1, Math.min(MAX_COLS, project.cols || project.grid?.[0]?.length || 72));
  const rows = Math.max(1, Math.min(MAX_ROWS, project.rows || project.grid?.length || 18));

  const flatGrid = [];
  for (let r = 0; r < rows; r++) {
    const row = project.grid[r] || [];
    for (let c = 0; c < cols; c++) {
      const val = row[c];
      flatGrid.push(VALID_TILE_IDS.has(val) ? val : TILES.EMPTY);
    }
  }

  const compact = {
    v: 1,
    t: sanitizeTitle(project.title, 'Retro Game'),
    th: Object.hasOwn(WORLD_THEMES, project.theme) ? project.theme : 'overworld',
    c: cols,
    r: rows,
    g: rleEncodeFlat(flatGrid),
  };

  // Delta physics
  const deltaPhys = {};
  let physDiffCount = 0;
  for (const [k, defVal] of Object.entries(DEFAULT_PHYSICS)) {
    if (project.physics && project.physics[k] !== defVal) {
      deltaPhys[k] = project.physics[k];
      physDiffCount++;
    }
  }
  if (physDiffCount > 0) compact.p = deltaPhys;

  // Delta sprites
  const deltaSprites = {};
  let customSpriteCount = 0;
  for (const [key, defGrid] of Object.entries(defaultSprites)) {
    const srcGrid = project.sprites?.[key];
    if (srcGrid && !spritesEqual(srcGrid, defGrid)) {
      deltaSprites[key] = encodeSpriteCompact(srcGrid);
      customSpriteCount++;
    }
  }
  if (customSpriteCount > 0) compact.sp = deltaSprites;

  // Delta sounds (labels intentionally omitted; canonical labels restored on decode)
  const deltaSounds = {};
  let customSoundCount = 0;
  for (const [key, defSnd] of Object.entries(defaultSounds)) {
    const src = project.sounds?.[key];
    if (!src) continue;
    const waveIdx = Math.max(0, WAVES.indexOf(src.wave));
    const defWaveIdx = Math.max(0, WAVES.indexOf(defSnd.wave));
    const pitch = Math.round(clampNum(src.pitch, 80, 1400, defSnd.pitch));
    const endPitch = Math.round(clampNum(src.endPitch, 60, 1600, defSnd.endPitch));
    const durMs = Math.round(clampNum(src.duration, 0.05, 0.55, defSnd.duration) * 1000);
    const defDurMs = Math.round(defSnd.duration * 1000);
    if (waveIdx !== defWaveIdx || pitch !== defSnd.pitch || endPitch !== defSnd.endPitch || durMs !== defDurMs) {
      deltaSounds[key] = [waveIdx, pitch, endPitch, durMs];
      customSoundCount++;
    }
  }
  if (customSoundCount > 0) compact.sd = deltaSounds;

  const jsonBytes = new TextEncoder().encode(JSON.stringify(compact));
  const compressed = await deflateRaw(jsonBytes);
  const encoded = bytesToBase64Url(compressed);

  if (encoded.length > MAX_ENCODED_CHARS) {
    throw new Error('This game has too much custom pixel art for a URL link — use Export .json instead.');
  }

  return {
    hash: `${SHARE_HASH_PREFIX}${encoded}`,
    encoded,
    stats: {
      encodedChars: encoded.length,
      compressedBytes: compressed.byteLength,
      rawCompactBytes: jsonBytes.byteLength,
      customSpriteCount,
      customSoundCount,
      isLongUrl: encoded.length > RECOMMENDED_URL_CHARS,
    },
  };
}

/**
 * Safely parses and validates a shared game URL/hash with strict zip-bomb, prototype-pollution,
 * XSS, and entity-flood defenses.
 */
export async function decodeSharedHash(hashOrUrl) {
  if (typeof hashOrUrl !== 'string') {
    throw new Error('Missing share link.');
  }

  let hash = hashOrUrl.trim();
  const idx = hash.indexOf(SHARE_HASH_PREFIX);
  if (idx === -1) {
    throw new Error('Unrecognized share link format.');
  }
  const encoded = hash.slice(idx + SHARE_HASH_PREFIX.length).split(/[&#\s]/)[0];

  if (!encoded || encoded.length > MAX_ENCODED_CHARS) {
    throw new Error('Shared link is empty or exceeds maximum allowed length.');
  }

  const compressed = base64UrlToBytes(encoded);
  if (compressed.byteLength === 0 || compressed.byteLength > MAX_COMPRESSED_BYTES) {
    throw new Error('Shared link payload size out of bounds.');
  }

  const rawBytes = await inflateRawBounded(compressed, MAX_DECOMPRESSED_BYTES);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);

  // Strip dangerous keys during JSON parsing to guarantee zero prototype pollution
  const parsed = JSON.parse(text, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    return value;
  });

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.v !== 1) {
    throw new Error('Unsupported or malformed shared game version.');
  }

  const cols = parsed.c;
  const rows = parsed.r;
  if (!Number.isInteger(cols) || cols < 1 || cols > MAX_COLS || !Number.isInteger(rows) || rows < 1 || rows > MAX_ROWS) {
    throw new Error('Invalid level dimensions.');
  }

  const flat = rleDecodeFlat(parsed.g, cols * rows);
  const grid = [];
  let spawnSeen = false;
  let enemyCount = 0;

  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const rawTile = flat[r * cols + c];
      let tile = VALID_TILE_IDS.has(rawTile) ? rawTile : TILES.EMPTY;

      if (tile === TILES.SPAWN) {
        if (spawnSeen) tile = TILES.EMPTY;
        else spawnSeen = true;
      } else if (ENEMY_TILES.has(tile)) {
        if (enemyCount >= MAX_ENEMIES_PER_LEVEL) {
          tile = TILES.EMPTY;
        } else {
          enemyCount++;
        }
      }
      row.push(tile);
    }
    grid.push(row);
  }

  const title = sanitizeTitle(parsed.t, 'Shared Game');
  const theme = typeof parsed.th === 'string' && Object.hasOwn(WORLD_THEMES, parsed.th)
    ? parsed.th
    : 'overworld';

  // Strict allowlisted physics hydration
  const rawPhys = parsed.p && typeof parsed.p === 'object' && !Array.isArray(parsed.p) ? parsed.p : {};
  const physics = {
    runSpeed: clampNum(rawPhys.runSpeed, 90, 260, DEFAULT_PHYSICS.runSpeed),
    jumpPower: clampNum(rawPhys.jumpPower, 220, 470, DEFAULT_PHYSICS.jumpPower),
    gravity: clampNum(rawPhys.gravity, 420, 1500, DEFAULT_PHYSICS.gravity),
    airControl: clampNum(rawPhys.airControl, 35, 100, DEFAULT_PHYSICS.airControl),
    maxHp: Math.round(clampNum(rawPhys.maxHp, 1, 8, DEFAULT_PHYSICS.maxHp)),
    stomp: Object.hasOwn(rawPhys, 'stomp') ? Boolean(rawPhys.stomp) : DEFAULT_PHYSICS.stomp,
    blaster: Object.hasOwn(rawPhys, 'blaster') ? Boolean(rawPhys.blaster) : DEFAULT_PHYSICS.blaster,
    doubleJump: Object.hasOwn(rawPhys, 'doubleJump') ? Boolean(rawPhys.doubleJump) : DEFAULT_PHYSICS.doubleJump,
    wallJump: Object.hasOwn(rawPhys, 'wallJump') ? Boolean(rawPhys.wallJump) : DEFAULT_PHYSICS.wallJump,
    airDash: Object.hasOwn(rawPhys, 'airDash') ? Boolean(rawPhys.airDash) : DEFAULT_PHYSICS.airDash,
  };

  // Strict allowlisted sprite hydration
  const defaultSprites = createDefaultSprites();
  const rawSprites = parsed.sp && typeof parsed.sp === 'object' && !Array.isArray(parsed.sp) ? parsed.sp : {};
  const sprites = {};
  let customSpriteCount = 0;
  for (const [key, defGrid] of Object.entries(defaultSprites)) {
    if (Object.hasOwn(rawSprites, key)) {
      sprites[key] = decodeSpriteCompact(rawSprites[key]);
      customSpriteCount++;
    } else {
      sprites[key] = defGrid;
    }
  }

  // Strict allowlisted sound hydration (always keeping canonical labels)
  const defaultSounds = createDefaultSounds();
  const rawSounds = parsed.sd && typeof parsed.sd === 'object' && !Array.isArray(parsed.sd) ? parsed.sd : {};
  const sounds = {};
  for (const [key, defSnd] of Object.entries(defaultSounds)) {
    if (Object.hasOwn(rawSounds, key) && Array.isArray(rawSounds[key]) && rawSounds[key].length === 4) {
      const [waveIdx, pitch, endPitch, durMs] = rawSounds[key];
      const wave = Number.isInteger(waveIdx) && waveIdx >= 0 && waveIdx < WAVES.length
        ? WAVES[waveIdx]
        : defSnd.wave;
      sounds[key] = {
        label: defSnd.label,
        wave,
        pitch: Math.round(clampNum(pitch, 80, 1400, defSnd.pitch)),
        endPitch: Math.round(clampNum(endPitch, 60, 1600, defSnd.endPitch)),
        duration: Number(clampNum(durMs / 1000, 0.05, 0.55, defSnd.duration).toFixed(2)),
      };
    } else {
      sounds[key] = { ...defSnd };
    }
  }

  return {
    project: {
      version: 1,
      title,
      theme,
      cols,
      rows,
      grid,
      physics,
      sprites,
      sounds,
    },
    stats: {
      encodedChars: encoded.length,
      enemyCount,
      customSpriteCount,
    },
  };
}
