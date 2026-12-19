import { DEFAULT_COLS, DEFAULT_ROWS, TILES } from './constants.js';

export function makeEmptyGrid(cols = DEFAULT_COLS, rows = DEFAULT_ROWS) {
  return Array.from({ length: rows }, () => Array(cols).fill(TILES.EMPTY));
}

export function createEmptyContraptions() {
  return {
    wires: [],      // [{ from: "c,r", to: "c,r" }]
    platforms: {},  // { "c,r": { endC, endR, speed } }
    signs: {},      // { "c,r": "Hello!" }
    warps: {},      // { "c,r": { targetRoom: 1 } }
  };
}

function fillRect(grid, x, y, w, h, tile) {
  for (let r = y; r < y + h; r++) {
    if (r < 0 || r >= grid.length) continue;
    for (let c = x; c < x + w; c++) {
      if (c < 0 || c >= grid[0].length) continue;
      grid[r][c] = tile;
    }
  }
}

function setTile(grid, x, y, tile) {
  if (y >= 0 && y < grid.length && x >= 0 && x < grid[0].length) {
    grid[y][x] = tile;
  }
}

export function createBlankRoom(name = 'New Room', theme = 'overworld', cols = DEFAULT_COLS, rows = DEFAULT_ROWS) {
  const g = makeEmptyGrid(cols, rows);
  fillRect(g, 0, 15, cols, 1, TILES.GRASS);
  fillRect(g, 0, 16, cols, 2, TILES.DIRT);
  setTile(g, 3, 14, TILES.SPAWN);
  return {
    id: `room_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    theme,
    cols,
    rows,
    grid: g,
    contraptions: createEmptyContraptions(),
  };
}

/**
 * Starter 1: "Crateria Kingdom" — 2-Room Mario × Metroid Adventure!
 * Room 1: Overworld + Arm Cannon + Cracked Wall + Switch->Gate + Moving Platform + Warp Door
 * Room 2: Boss Chamber + Space Jump + Crumble Blocks + Turret + Arena Boss + Goal Portal
 */
export function buildCrateriaLevel() {
  // === Room 1: Overworld & Gate ===
  const cols1 = 72;
  const rows1 = 18;
  const g1 = makeEmptyGrid(cols1, rows1);
  const c1 = createEmptyContraptions();

  fillRect(g1, 0, 15, 22, 1, TILES.GRASS);
  fillRect(g1, 0, 16, 22, 2, TILES.DIRT);
  setTile(g1, 2, 14, TILES.SPAWN);

  // Welcome signpost
  setTile(g1, 5, 14, TILES.SIGN);
  c1.signs['5,14'] = 'Use the Spring to grab the Arm Cannon, then blast the cracked wall!';

  // Classic Mario ? blocks and bricks
  setTile(g1, 7, 11, TILES.BRICK);
  setTile(g1, 8, 11, TILES.QUESTION);
  setTile(g1, 9, 11, TILES.BRICK);
  setTile(g1, 10, 11, TILES.QUESTION);
  setTile(g1, 11, 11, TILES.BRICK);
  setTile(g1, 9, 7, TILES.COIN);
  setTile(g1, 10, 7, TILES.COIN);

  setTile(g1, 14, 14, TILES.ENEMY_WALKER);

  // Spring pad up to Arm Cannon Pedestal
  setTile(g1, 18, 14, TILES.SPRING);
  fillRect(g1, 15, 8, 6, 1, TILES.PLATFORM);
  setTile(g1, 17, 7, TILES.POWER_BLASTER);
  setTile(g1, 19, 7, TILES.COIN);

  // Gap with coins
  setTile(g1, 22, 12, TILES.COIN);
  setTile(g1, 23, 11, TILES.COIN);
  setTile(g1, 24, 12, TILES.COIN);

  // Mid island leading into Metroid cavern
  fillRect(g1, 25, 15, 13, 1, TILES.GRASS);
  fillRect(g1, 25, 16, 13, 2, TILES.DIRT);
  setTile(g1, 29, 14, TILES.ENEMY_EDGE);

  // Cracked wall to blast through
  fillRect(g1, 33, 5, 2, 7, TILES.STONE);
  fillRect(g1, 33, 12, 2, 3, TILES.CRACKED);
  fillRect(g1, 35, 5, 24, 2, TILES.STONE);

  // Checkpoint + Moving Platform over lava pit!
  setTile(g1, 36, 14, TILES.CHECKPOINT);
  fillRect(g1, 38, 16, 12, 2, TILES.LAVA);
  setTile(g1, 40, 13, TILES.MOVING_PLATFORM);
  c1.platforms['40,13'] = { endC: 47, endR: 13, speed: 52 };
  setTile(g1, 43, 11, TILES.COIN);
  setTile(g1, 44, 11, TILES.COIN);
  setTile(g1, 45, 9, TILES.ENEMY_FLYER);

  // Right cavern: Floor Switch wired to Locked Gate!
  fillRect(g1, 50, 14, 22, 4, TILES.STONE);
  setTile(g1, 53, 13, TILES.ENEMY_HOPPER);
  setTile(g1, 56, 13, TILES.SWITCH);
  fillRect(g1, 61, 7, 2, 4, TILES.STONE);
  setTile(g1, 61, 11, TILES.LOCKED_DOOR);
  setTile(g1, 61, 12, TILES.LOCKED_DOOR);
  setTile(g1, 61, 13, TILES.LOCKED_DOOR);
  c1.wires.push(
    { from: '56,13', to: '61,11' },
    { from: '56,13', to: '61,12' },
    { from: '56,13', to: '61,13' }
  );

  // Sign & Warp Door to Room 2 (Boss Chamber!)
  setTile(g1, 65, 13, TILES.SIGN);
  c1.signs['65,13'] = 'Boss Chamber ahead! Enter the Warp Door!';
  setTile(g1, 68, 13, TILES.WARP_DOOR);
  c1.warps['68,13'] = { targetRoom: 1 };

  // === Room 2: Boss Chamber ===
  const cols2 = 44;
  const rows2 = 18;
  const g2 = makeEmptyGrid(cols2, rows2);
  const c2 = createEmptyContraptions();

  fillRect(g2, 0, 0, cols2, 2, TILES.STONE);
  fillRect(g2, 0, 2, 2, 16, TILES.STONE);
  fillRect(g2, cols2 - 2, 2, 2, 16, TILES.STONE);
  fillRect(g2, 0, 15, 12, 3, TILES.STONE);

  setTile(g2, 3, 14, TILES.SPAWN);
  setTile(g2, 5, 14, TILES.WARP_DOOR);
  c2.warps['5,14'] = { targetRoom: 0 };
  setTile(g2, 7, 14, TILES.POWER_DOUBLEJUMP);
  setTile(g2, 9, 14, TILES.HEART);

  // Crumble bridge over magma into Boss Arena
  fillRect(g2, 12, 16, 8, 2, TILES.LAVA);
  setTile(g2, 13, 14, TILES.CRUMBLE);
  setTile(g2, 14, 14, TILES.CRUMBLE);
  setTile(g2, 16, 13, TILES.CRUMBLE);
  setTile(g2, 17, 13, TILES.CRUMBLE);
  setTile(g2, 18, 14, TILES.CRUMBLE);
  setTile(g2, 15, 11, TILES.COIN);

  // Boss Arena floor & tactical platforms
  fillRect(g2, 20, 15, 22, 3, TILES.STONE);
  fillRect(g2, 23, 11, 4, 1, TILES.PLATFORM);
  fillRect(g2, 32, 11, 4, 1, TILES.PLATFORM);
  setTile(g2, 21, 14, TILES.CHECKPOINT);
  setTile(g2, 29, 13, TILES.ENEMY_BOSS);
  setTile(g2, 38, 14, TILES.GOAL);

  return {
    title: 'Crateria Kingdom',
    rooms: [
      { id: 'room_1', name: '1: Overworld', theme: 'crateria', cols: cols1, rows: rows1, grid: g1, contraptions: c1 },
      { id: 'room_2', name: '2: Boss Chamber', theme: 'castle', cols: cols2, rows: rows2, grid: g2, contraptions: c2 },
    ],
  };
}

/**
 * Starter 2: "Metroid Cavern" — Exploration, blaster tunnels, key doors, chasers & turrets
 */
export function buildCavernLevel() {
  const cols = 72;
  const rows = 18;
  const g = makeEmptyGrid(cols, rows);
  const c = createEmptyContraptions();

  fillRect(g, 0, 0, cols, 2, TILES.STONE);
  fillRect(g, 0, 2, 2, 16, TILES.STONE);
  fillRect(g, 0, 15, 20, 3, TILES.STONE);

  setTile(g, 3, 14, TILES.SPAWN);
  setTile(g, 7, 14, TILES.POWER_BLASTER);

  // Breakable barrier wall
  fillRect(g, 11, 2, 2, 10, TILES.STONE);
  fillRect(g, 11, 12, 2, 3, TILES.CRACKED);

  // Enemy room
  setTile(g, 16, 14, TILES.ENEMY_HOPPER);
  setTile(g, 17, 8, TILES.ENEMY_CHASER);
  fillRect(g, 15, 11, 4, 1, TILES.PLATFORM);
  setTile(g, 16, 10, TILES.KEY);

  // Vertical shaft over lava
  fillRect(g, 20, 16, 10, 2, TILES.LAVA);
  fillRect(g, 22, 13, 3, 1, TILES.STONE);
  fillRect(g, 26, 10, 3, 1, TILES.STONE);
  setTile(g, 27, 9, TILES.POWER_DASH);
  fillRect(g, 30, 12, 14, 6, TILES.STONE);
  setTile(g, 32, 11, TILES.CHECKPOINT);
  setTile(g, 37, 11, TILES.ENEMY_EDGE);
  setTile(g, 41, 11, TILES.SPIKE);

  // Upper secret tunnel with cracked blocks
  fillRect(g, 31, 9, 3, 1, TILES.PLATFORM);
  fillRect(g, 35, 6, 12, 1, TILES.STONE);
  fillRect(g, 35, 3, 1, 3, TILES.CRACKED);
  setTile(g, 38, 5, TILES.COIN);
  setTile(g, 40, 5, TILES.COIN);
  setTile(g, 42, 5, TILES.HEART);

  // Final gauntlet with Key Door + Turret
  fillRect(g, 44, 16, 12, 2, TILES.LAVA);
  fillRect(g, 46, 13, 3, 1, TILES.ICE);
  fillRect(g, 51, 11, 3, 1, TILES.ICE);
  setTile(g, 49, 7, TILES.ENEMY_FLYER);

  fillRect(g, 56, 12, 16, 6, TILES.STONE);
  setTile(g, 59, 11, TILES.ENEMY_TURRET);
  fillRect(g, 63, 2, 1, 8, TILES.STONE);
  setTile(g, 63, 10, TILES.KEY_DOOR);
  setTile(g, 63, 11, TILES.KEY_DOOR);
  setTile(g, 67, 11, TILES.GOAL);

  return {
    title: 'Metroid Cavern',
    rooms: [
      { id: 'room_1', name: '1: Cavern Sector', theme: 'cavern', cols, rows, grid: g, contraptions: c },
    ],
  };
}

/**
 * Starter 3: "Sky Castle Run" — Classic Mario sky platforming + moving platforms + crumbling bridges
 */
export function buildSkyRunLevel() {
  const cols = 72;
  const rows = 18;
  const g = makeEmptyGrid(cols, rows);
  const c = createEmptyContraptions();

  fillRect(g, 0, 14, 10, 1, TILES.GRASS);
  fillRect(g, 0, 15, 10, 3, TILES.DIRT);
  setTile(g, 2, 13, TILES.SPAWN);
  setTile(g, 5, 10, TILES.QUESTION);
  setTile(g, 6, 10, TILES.BRICK);
  setTile(g, 7, 10, TILES.QUESTION);

  // Sky islands
  fillRect(g, 13, 12, 7, 1, TILES.GRASS);
  fillRect(g, 13, 13, 7, 1, TILES.DIRT);
  setTile(g, 16, 11, TILES.ENEMY_WALKER);
  setTile(g, 18, 11, TILES.SPRING);

  fillRect(g, 22, 7, 8, 1, TILES.PLATFORM);
  for (let x = 23; x <= 28; x++) setTile(g, x, 5, TILES.COIN);

  fillRect(g, 32, 12, 10, 1, TILES.GRASS);
  fillRect(g, 32, 13, 10, 5, TILES.DIRT);
  setTile(g, 34, 11, TILES.CHECKPOINT);
  setTile(g, 38, 11, TILES.ENEMY_EDGE);
  setTile(g, 40, 11, TILES.POWER_DOUBLEJUMP);

  // Moving platform + crumbling blocks
  setTile(g, 45, 11, TILES.MOVING_PLATFORM);
  c.platforms['45,11'] = { endC: 50, endR: 9, speed: 46 };
  setTile(g, 47, 8, TILES.COIN);
  setTile(g, 53, 9, TILES.CRUMBLE);
  setTile(g, 54, 9, TILES.CRUMBLE);
  setTile(g, 55, 9, TILES.CRUMBLE);
  setTile(g, 56, 9, TILES.CRUMBLE);

  // Castle finish
  fillRect(g, 61, 11, 11, 1, TILES.GRASS);
  fillRect(g, 61, 12, 11, 6, TILES.DIRT);
  fillRect(g, 64, 7, 5, 1, TILES.BRICK);
  setTile(g, 66, 6, TILES.COIN);
  setTile(g, 68, 10, TILES.GOAL);

  return {
    title: 'Sky Castle Run',
    rooms: [
      { id: 'room_1', name: '1: Sky World', theme: 'overworld', cols, rows, grid: g, contraptions: c },
    ],
  };
}

/**
 * Starter 4: Blank Canvas with a clean floor + spawn + goal ready to paint
 */
export function buildBlankLevel() {
  const room = createBlankRoom('1: Main Room', 'overworld');
  setTile(room.grid, 28, 14, TILES.GOAL);
  return {
    title: 'My New Game',
    rooms: [room],
  };
}

export function getTemplateLevel(id) {
  switch (id) {
    case 'cavern': return buildCavernLevel();
    case 'skyrun': return buildSkyRunLevel();
    case 'blank': return buildBlankLevel();
    case 'crateria':
    default: return buildCrateriaLevel();
  }
}
