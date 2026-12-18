import { DEFAULT_COLS, DEFAULT_ROWS, TILES } from './constants.js';

function makeEmptyGrid(cols = DEFAULT_COLS, rows = DEFAULT_ROWS) {
  return Array.from({ length: rows }, () => Array(cols).fill(TILES.EMPTY));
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

/**
 * Starter 1: "Crateria Kingdom" — Mario overworld meets Metroid cavern!
 */
export function buildCrateriaLevel() {
  const cols = 72;
  const rows = 18;
  const g = makeEmptyGrid(cols, rows);

  // Overworld ground (left half)
  fillRect(g, 0, 15, 22, 1, TILES.GRASS);
  fillRect(g, 0, 16, 22, 2, TILES.DIRT);

  // Spawn
  setTile(g, 2, 14, TILES.SPAWN);

  // Classic Mario ? blocks and bricks
  setTile(g, 7, 11, TILES.BRICK);
  setTile(g, 8, 11, TILES.QUESTION);
  setTile(g, 9, 11, TILES.BRICK);
  setTile(g, 10, 11, TILES.QUESTION);
  setTile(g, 11, 11, TILES.BRICK);
  setTile(g, 9, 7, TILES.COIN);
  setTile(g, 10, 7, TILES.COIN);

  // First Goomba Walker
  setTile(g, 14, 14, TILES.ENEMY_WALKER);

  // Spring pad leading up to Arm Cannon Pedestal!
  setTile(g, 18, 14, TILES.SPRING);
  fillRect(g, 15, 8, 6, 1, TILES.PLATFORM);
  setTile(g, 17, 7, TILES.POWER_BLASTER);
  setTile(g, 19, 7, TILES.COIN);

  // Gap with coins over it
  setTile(g, 22, 12, TILES.COIN);
  setTile(g, 23, 11, TILES.COIN);
  setTile(g, 24, 12, TILES.COIN);

  // Mid island leading into Metroid cavern
  fillRect(g, 25, 15, 13, 1, TILES.GRASS);
  fillRect(g, 25, 16, 13, 2, TILES.DIRT);
  setTile(g, 29, 14, TILES.ENEMY_EDGE);

  // Metroid Cavern wall with CRACKED BREAKABLE BLOCKS to blast through!
  fillRect(g, 33, 5, 2, 7, TILES.STONE);
  fillRect(g, 33, 12, 2, 3, TILES.CRACKED); // Blast through!
  fillRect(g, 35, 5, 22, 2, TILES.STONE);   // Cavern ceiling

  // Checkpoint right inside cavern
  setTile(g, 36, 14, TILES.CHECKPOINT);

  // Cavern terrain + lava pit + floating platforms + Metroid Flyer
  fillRect(g, 38, 16, 12, 2, TILES.LAVA);
  fillRect(g, 40, 13, 3, 1, TILES.PLATFORM);
  fillRect(g, 45, 11, 3, 1, TILES.PLATFORM);
  setTile(g, 41, 12, TILES.COIN);
  setTile(g, 46, 10, TILES.POWER_DOUBLEJUMP);
  setTile(g, 43, 9, TILES.ENEMY_FLYER);

  // Right cavern floor & climbing shaft
  fillRect(g, 50, 14, 12, 1, TILES.STONE);
  fillRect(g, 50, 15, 12, 3, TILES.STONE);
  setTile(g, 54, 13, TILES.ENEMY_HOPPER);
  setTile(g, 58, 13, TILES.HEART);

  // Cracked secret bonus ceiling or wall
  fillRect(g, 57, 7, 1, 7, TILES.LADDER);
  fillRect(g, 58, 10, 4, 1, TILES.PLATFORM);
  setTile(g, 59, 9, TILES.COIN);
  setTile(g, 60, 9, TILES.COIN);

  // Final climb & Goal Portal platform
  fillRect(g, 62, 12, 10, 1, TILES.GRASS);
  fillRect(g, 62, 13, 10, 5, TILES.DIRT);
  setTile(g, 64, 11, TILES.SPIKE);
  setTile(g, 68, 11, TILES.GOAL);
  setTile(g, 67, 9, TILES.COIN);
  setTile(g, 68, 9, TILES.COIN);
  setTile(g, 69, 9, TILES.COIN);

  return {
    title: 'Crateria Kingdom',
    theme: 'crateria',
    cols,
    rows,
    grid: g,
  };
}

/**
 * Starter 2: "Metroid Cavern" — Exploration, blaster tunnels, flyers, upgrades
 */
export function buildCavernLevel() {
  const cols = 72;
  const rows = 18;
  const g = makeEmptyGrid(cols, rows);

  // Outer ceiling & left wall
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
  setTile(g, 17, 8, TILES.ENEMY_FLYER);
  fillRect(g, 15, 11, 4, 1, TILES.PLATFORM);
  setTile(g, 16, 10, TILES.COIN);
  setTile(g, 17, 10, TILES.COIN);

  // Vertical wall-jump / ladder shaft over lava
  fillRect(g, 20, 16, 10, 2, TILES.LAVA);
  fillRect(g, 22, 13, 3, 1, TILES.STONE);
  fillRect(g, 26, 10, 3, 1, TILES.STONE);
  setTile(g, 27, 9, TILES.POWER_DASH);
  fillRect(g, 30, 12, 14, 6, TILES.STONE);
  setTile(g, 32, 11, TILES.CHECKPOINT);
  setTile(g, 37, 11, TILES.ENEMY_EDGE);
  setTile(g, 41, 11, TILES.SPIKE);

  // Upper secret tunnel with cracked blocks (reachable via stepping ledge)
  fillRect(g, 31, 9, 3, 1, TILES.PLATFORM);
  fillRect(g, 35, 6, 12, 1, TILES.STONE);
  fillRect(g, 35, 3, 1, 3, TILES.CRACKED);
  setTile(g, 38, 5, TILES.COIN);
  setTile(g, 40, 5, TILES.COIN);
  setTile(g, 42, 5, TILES.HEART);

  // Final gauntlet
  fillRect(g, 44, 16, 12, 2, TILES.LAVA);
  fillRect(g, 46, 13, 3, 1, TILES.ICE);
  fillRect(g, 51, 11, 3, 1, TILES.ICE);
  setTile(g, 49, 7, TILES.ENEMY_FLYER);

  fillRect(g, 56, 12, 16, 6, TILES.STONE);
  setTile(g, 60, 11, TILES.ENEMY_HOPPER);
  setTile(g, 66, 11, TILES.GOAL);

  return {
    title: 'Metroid Cavern',
    theme: 'cavern',
    cols,
    rows,
    grid: g,
  };
}

/**
 * Starter 3: "Sky Castle Run" — Classic Mario sky platforming + springs + coins
 */
export function buildSkyRunLevel() {
  const cols = 72;
  const rows = 18;
  const g = makeEmptyGrid(cols, rows);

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

  // Ice & spring sequence
  fillRect(g, 45, 11, 5, 1, TILES.ICE);
  setTile(g, 47, 9, TILES.COIN);
  fillRect(g, 53, 9, 5, 1, TILES.BRICK);
  setTile(g, 55, 8, TILES.ENEMY_WALKER);

  // Castle finish
  fillRect(g, 61, 11, 11, 1, TILES.GRASS);
  fillRect(g, 61, 12, 11, 6, TILES.DIRT);
  fillRect(g, 64, 7, 5, 1, TILES.BRICK);
  setTile(g, 66, 6, TILES.COIN);
  setTile(g, 68, 10, TILES.GOAL);

  return {
    title: 'Sky Castle Run',
    theme: 'overworld',
    cols,
    rows,
    grid: g,
  };
}

/**
 * Starter 4: Blank Canvas with a clean floor + spawn + goal ready to paint
 */
export function buildBlankLevel() {
  const cols = 72;
  const rows = 18;
  const g = makeEmptyGrid(cols, rows);
  fillRect(g, 0, 15, cols, 1, TILES.GRASS);
  fillRect(g, 0, 16, cols, 2, TILES.DIRT);
  setTile(g, 3, 14, TILES.SPAWN);
  setTile(g, 28, 14, TILES.GOAL);
  return {
    title: 'My New Game',
    theme: 'overworld',
    cols,
    rows,
    grid: g,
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
