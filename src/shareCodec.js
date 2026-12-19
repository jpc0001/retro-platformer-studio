import {
  DEFAULT_ENEMY_CONFIG,
  ENEMY_TILE_IDS,
  MAX_COLS,
  MAX_ROOMS,
  MAX_ROWS,
  PHYSICS_PRESETS,
  TILE_SIZE,
  TILES,
  VALID_TILE_IDS,
  WORLD_THEMES,
} from './constants.js';
import { createDefaultSprites } from './defaultSprites.js';
import { createEmptyContraptions } from './defaultLevels.js';
import { createDefaultSounds } from './audio.js';
import { createDefaultEnemyConfig, syncActiveRoomMirrors } from './project.js';

export const SHARE_HASH_PREFIX = '#play=v1.';
export const SHARE_HASH_PREFIX_V2 = '#play=v2.';
export const MAX_ENCODED_CHARS = 16000;
export const MAX_COMPRESSED_BYTES = 12288;
export const MAX_DECOMPRESSED_BYTES = 262144; // 256 KB hard streaming cap (zip-bomb protection)
export const RECOMMENDED_URL_CHARS = 8000;
export const MAX_ENEMIES_PER_LEVEL = 120;

const WAVES = ['square', 'triangle', 'sawtooth', 'noise'];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const COORD_KEY_RE = /^(\d{1,3}),(\d{1,2})$/;
const UNSAFE_TITLE_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

const DEFAULT_PHYSICS = PHYSICS_PRESETS[0].physics;

export function sanitizeTitle(raw, fallback = 'Shared Game', maxLen = 32) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(UNSAFE_TITLE_CHARS_RE, '').trim().slice(0, maxLen);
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
          idx = palette.length;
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

function encodeRoomCompact(room) {
  const cols = Math.max(1, Math.min(MAX_COLS, room.cols || room.grid?.[0]?.length || 72));
  const rows = Math.max(1, Math.min(MAX_ROWS, room.rows || room.grid?.length || 18));
  const flatGrid = [];
  for (let r = 0; r < rows; r++) {
    const row = room.grid[r] || [];
    for (let c = 0; c < cols; c++) {
      const val = row[c];
      flatGrid.push(VALID_TILE_IDS.has(val) ? val : TILES.EMPTY);
    }
  }
  const out = {
    n: sanitizeTitle(room.name, 'Room', 24),
    th: Object.hasOwn(WORLD_THEMES, room.theme) ? room.theme : 'overworld',
    c: cols,
    r: rows,
    g: rleEncodeFlat(flatGrid),
  };

  const ct = room.contraptions;
  if (ct) {
    const packedCt = {};
    let hasCt = false;
    if (Array.isArray(ct.wires) && ct.wires.length > 0) {
      packedCt.w = ct.wires.map((w) => [w.from, w.to]);
      hasCt = true;
    }
    if (ct.platforms && Object.keys(ct.platforms).length > 0) {
      packedCt.p = Object.fromEntries(
        Object.entries(ct.platforms).map(([k, v]) => [k, [v.endC, v.endR, v.speed || 48]])
      );
      hasCt = true;
    }
    if (ct.signs && Object.keys(ct.signs).length > 0) {
      packedCt.s = Object.fromEntries(
        Object.entries(ct.signs).map(([k, txt]) => [k, sanitizeTitle(txt, '', 80)])
      );
      hasCt = true;
    }
    if (ct.warps && Object.keys(ct.warps).length > 0) {
      packedCt.d = Object.fromEntries(
        Object.entries(ct.warps).map(([k, v]) => [k, v.targetRoom || 0])
      );
      hasCt = true;
    }
    if (hasCt) out.ct = packedCt;
  }

  return out;
}

function decodeRoomCompact(rawRoom, index, totalRooms) {
  if (!rawRoom || typeof rawRoom !== 'object' || Array.isArray(rawRoom)) {
    throw new Error('Malformed room data.');
  }
  const cols = rawRoom.c;
  const rows = rawRoom.r;
  if (!Number.isInteger(cols) || cols < 1 || cols > MAX_COLS || !Number.isInteger(rows) || rows < 1 || rows > MAX_ROWS) {
    throw new Error('Invalid level dimensions.');
  }

  const flat = rleDecodeFlat(rawRoom.g, cols * rows);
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
      } else if (ENEMY_TILE_IDS.has(tile)) {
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

  const contraptions = createEmptyContraptions();
  const isCoordValid = (key) => {
    if (typeof key !== 'string') return false;
    const m = COORD_KEY_RE.exec(key);
    if (!m) return false;
    const c = Number(m[1]);
    const r = Number(m[2]);
    return c >= 0 && c < cols && r >= 0 && r < rows;
  };

  const ct = rawRoom.ct;
  if (ct && typeof ct === 'object' && !Array.isArray(ct)) {
    if (Array.isArray(ct.w)) {
      const seen = new Set();
      for (const pair of ct.w.slice(0, 120)) {
        if (!Array.isArray(pair) || pair.length !== 2) continue;
        const [from, to] = pair;
        if (!isCoordValid(from) || !isCoordValid(to) || from === to) continue;
        const sig = `${from}->${to}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        contraptions.wires.push({ from, to });
      }
    }
    if (ct.p && typeof ct.p === 'object' && !Array.isArray(ct.p)) {
      for (const [k, arr] of Object.entries(ct.p).slice(0, 60)) {
        if (!isCoordValid(k) || !Array.isArray(arr) || arr.length < 2) continue;
        contraptions.platforms[k] = {
          endC: Math.round(clampNum(arr[0], 0, cols - 1, 0)),
          endR: Math.round(clampNum(arr[1], 0, rows - 1, 0)),
          speed: Math.round(clampNum(arr[2], 16, 150, 48)),
        };
      }
    }
    if (ct.s && typeof ct.s === 'object' && !Array.isArray(ct.s)) {
      for (const [k, txt] of Object.entries(ct.s).slice(0, 40)) {
        if (!isCoordValid(k)) continue;
        const cleanTxt = sanitizeTitle(txt, '', 80);
        if (cleanTxt) contraptions.signs[k] = cleanTxt;
      }
    }
    if (ct.d && typeof ct.d === 'object' && !Array.isArray(ct.d)) {
      for (const [k, target] of Object.entries(ct.d).slice(0, 40)) {
        if (!isCoordValid(k)) continue;
        contraptions.warps[k] = {
          targetRoom: Math.round(clampNum(target, 0, Math.max(0, totalRooms - 1), 0)),
        };
      }
    }
  }

  return {
    room: {
      id: `room_${index + 1}`,
      name: sanitizeTitle(rawRoom.n, `Room ${index + 1}`, 24),
      theme: typeof rawRoom.th === 'string' && Object.hasOwn(WORLD_THEMES, rawRoom.th) ? rawRoom.th : 'overworld',
      cols,
      rows,
      grid,
      contraptions,
    },
    enemyCount,
  };
}

/**
 * Encodes a Phase 1 or Phase 2 project into a compact delta-compressed Base64URL payload (#play=v2.).
 */
export async function encodeSharedGame(project) {
  const defaultSprites = createDefaultSprites();
  const defaultSounds = createDefaultSounds();
  const defaultEnemies = createDefaultEnemyConfig();

  const sourceRooms = Array.isArray(project.rooms) && project.rooms.length > 0
    ? project.rooms.slice(0, MAX_ROOMS)
    : [{
        name: '1: Main Room',
        theme: project.theme,
        cols: project.cols,
        rows: project.rows,
        grid: project.grid,
        contraptions: project.contraptions,
      }];

  const compact = {
    v: 2,
    t: sanitizeTitle(project.title, 'Retro Game'),
    rm: sourceRooms.map(encodeRoomCompact),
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

  // Delta enemyConfig
  const deltaEnemies = {};
  let enemyDiffCount = 0;
  if (project.enemyConfig) {
    for (const [key, def] of Object.entries(defaultEnemies)) {
      const src = project.enemyConfig[key];
      if (!src) continue;
      if (src.speed !== def.speed || src.hp !== def.hp || src.stompable !== def.stompable || src.blastable !== def.blastable) {
        deltaEnemies[key] = [src.speed, src.hp, src.stompable ? 1 : 0, src.blastable ? 1 : 0];
        enemyDiffCount++;
      }
    }
  }
  if (enemyDiffCount > 0) compact.ec = deltaEnemies;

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

  // Delta sounds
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
    hash: `${SHARE_HASH_PREFIX_V2}${encoded}`,
    encoded,
    stats: {
      encodedChars: encoded.length,
      compressedBytes: compressed.byteLength,
      rawCompactBytes: jsonBytes.byteLength,
      customSpriteCount,
      customSoundCount,
      roomCount: sourceRooms.length,
      isLongUrl: encoded.length > RECOMMENDED_URL_CHARS,
    },
  };
}

/**
 * Safely decodes both legacy #play=v1. and Phase 2 #play=v2. share links.
 */
export async function decodeSharedHash(hashOrUrl) {
  if (typeof hashOrUrl !== 'string') {
    throw new Error('Missing share link.');
  }

  const trimmed = hashOrUrl.trim();
  let prefix = null;
  let idx = trimmed.indexOf(SHARE_HASH_PREFIX_V2);
  if (idx !== -1) {
    prefix = SHARE_HASH_PREFIX_V2;
  } else {
    idx = trimmed.indexOf(SHARE_HASH_PREFIX);
    if (idx !== -1) prefix = SHARE_HASH_PREFIX;
  }
  if (!prefix) {
    throw new Error('Unrecognized share link format.');
  }

  const encoded = trimmed.slice(idx + prefix.length).split(/[&#\s]/)[0];
  if (!encoded || encoded.length > MAX_ENCODED_CHARS) {
    throw new Error('Shared link is empty or exceeds maximum allowed length.');
  }

  const compressed = base64UrlToBytes(encoded);
  if (compressed.byteLength === 0 || compressed.byteLength > MAX_COMPRESSED_BYTES) {
    throw new Error('Shared link payload size out of bounds.');
  }

  const rawBytes = await inflateRawBounded(compressed, MAX_DECOMPRESSED_BYTES);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);

  const parsed = JSON.parse(text, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    return value;
  });

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (parsed.v !== 1 && parsed.v !== 2)) {
    throw new Error('Unsupported or malformed shared game version.');
  }

  const rooms = [];
  let totalEnemyCount = 0;

  if (parsed.v === 1) {
    const decoded = decodeRoomCompact({
      n: '1: Main Room',
      th: parsed.th,
      c: parsed.c,
      r: parsed.r,
      g: parsed.g,
    }, 0, 1);
    rooms.push(decoded.room);
    totalEnemyCount = decoded.enemyCount;
  } else {
    if (!Array.isArray(parsed.rm) || parsed.rm.length === 0 || parsed.rm.length > MAX_ROOMS) {
      throw new Error('Invalid room count in shared game.');
    }
    for (let i = 0; i < parsed.rm.length; i++) {
      const decoded = decodeRoomCompact(parsed.rm[i], i, parsed.rm.length);
      rooms.push(decoded.room);
      totalEnemyCount += decoded.enemyCount;
    }
  }

  const title = sanitizeTitle(parsed.t, 'Shared Game');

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
    cape: Object.hasOwn(rawPhys, 'cape') ? Boolean(rawPhys.cape) : DEFAULT_PHYSICS.cape,
  };

  const enemyConfig = createDefaultEnemyConfig();
  const rawEc = parsed.ec && typeof parsed.ec === 'object' && !Array.isArray(parsed.ec) ? parsed.ec : {};
  for (const [key, def] of Object.entries(enemyConfig)) {
    if (Object.hasOwn(rawEc, key) && Array.isArray(rawEc[key]) && rawEc[key].length === 4) {
      const [spd, hp, stompFlag, blastFlag] = rawEc[key];
      enemyConfig[key] = {
        speed: Math.round(clampNum(spd, 0, 140, def.speed)),
        hp: Math.round(clampNum(hp, 1, 15, def.hp)),
        stompable: Boolean(stompFlag),
        blastable: Boolean(blastFlag),
      };
    }
  }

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

  const project = {
    version: 2,
    title,
    activeRoomIndex: 0,
    rooms,
    physics,
    enemyConfig,
    sprites,
    sounds,
  };
  syncActiveRoomMirrors(project);

  return {
    project,
    stats: {
      encodedChars: encoded.length,
      enemyCount: totalEnemyCount,
      customSpriteCount,
      roomCount: rooms.length,
    },
  };
}
