import { DEFAULT_COLS, DEFAULT_ROWS, TILES } from './constants.js';

export const TEMPLATE_CATALOG = [
  { id: 'crateria', label: 'Crateria Kingdom (2 Rooms · 120×22)' },
  { id: 'marathon', label: 'Mario Marathon (200-Wide Course)' },
  { id: 'brinstar', label: 'Brinstar Tower (Tall 80×48 Shaft)' },
  { id: 'fortress', label: 'Volcano Fortress (2 Rooms · Boss Keep)' },
  { id: 'cavern', label: 'Metroid Cavern (120×26 Maze)' },
  { id: 'skyrun', label: 'Sky Castle Run (144×24 Sky)' },
  { id: 'frostpeak', label: 'Frostbite Peak (160×28 Ice Ridge)' },
  { id: 'starfleet', label: 'Starfleet Hangar (2 Rooms · Blaster Boss)' },
  { id: 'cloudvault', label: 'Cape Cloud Vault (184×30 Sky Flight)' },
  { id: 'clockwork', label: 'Clockwork Citadel (156×26 Contraptions)' },
  { id: 'blank', label: 'Blank Canvas (120×24)' },
];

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

export function createBlankRoom(
  name = 'New Room',
  theme = 'overworld',
  cols = DEFAULT_COLS,
  rows = DEFAULT_ROWS
) {
  const g = makeEmptyGrid(cols, rows);
  const floorR = Math.max(4, rows - 3);
  fillRect(g, 0, floorR, cols, 1, TILES.GRASS);
  fillRect(g, 0, floorR + 1, cols, rows - (floorR + 1), TILES.DIRT);
  setTile(g, 3, floorR - 1, TILES.SPAWN);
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
 * Starter 1: "Crateria Kingdom" — Expanded 2-Room Mario × Metroid Adventure!
 * Room 1 (120×22): Overworld + Arm Cannon + Cracked Wall + Moving Platform + Gold Key Vault + Switch Gate + Warp Door
 * Room 2 (84×22): Boss Chamber + Space Jump + Crumble Bridge + Tactical Arena Boss + Goal Portal
 */
export function buildCrateriaLevel() {
  // === Room 1: Overworld & Cavern Gate (120×22) ===
  const cols1 = 120;
  const rows1 = 22;
  const g1 = makeEmptyGrid(cols1, rows1);
  const c1 = createEmptyContraptions();

  fillRect(g1, 0, 19, 24, 1, TILES.GRASS);
  fillRect(g1, 0, 20, 24, 2, TILES.DIRT);
  setTile(g1, 2, 18, TILES.SPAWN);

  setTile(g1, 5, 18, TILES.SIGN);
  c1.signs['5,18'] = 'Use the Spring to grab the Arm Cannon, then blast the cracked wall!';

  // Classic Mario ? blocks and bricks
  setTile(g1, 8, 15, TILES.BRICK);
  setTile(g1, 9, 15, TILES.QUESTION);
  setTile(g1, 10, 15, TILES.BRICK);
  setTile(g1, 11, 15, TILES.QUESTION);
  setTile(g1, 12, 15, TILES.BRICK);
  setTile(g1, 10, 11, TILES.COIN);
  setTile(g1, 11, 11, TILES.COIN);
  setTile(g1, 15, 18, TILES.ENEMY_WALKER);

  // Spring pad up to Arm Cannon Pedestal + High Bonus Ledge
  setTile(g1, 19, 18, TILES.SPRING);
  fillRect(g1, 16, 12, 7, 1, TILES.PLATFORM);
  setTile(g1, 18, 11, TILES.POWER_BLASTER);
  setTile(g1, 20, 11, TILES.COIN);
  fillRect(g1, 26, 9, 8, 1, TILES.PLATFORM);
  for (let x = 27; x <= 32; x++) setTile(g1, x, 7, TILES.COIN);

  // Gap with coin arc
  setTile(g1, 24, 16, TILES.COIN);
  setTile(g1, 25, 15, TILES.COIN);
  setTile(g1, 26, 16, TILES.COIN);

  // Mid island leading into Crateria cavern
  fillRect(g1, 27, 19, 17, 1, TILES.GRASS);
  fillRect(g1, 27, 20, 17, 2, TILES.DIRT);
  setTile(g1, 31, 18, TILES.ENEMY_EDGE);

  // Cracked wall to blast through
  fillRect(g1, 36, 7, 2, 9, TILES.STONE);
  fillRect(g1, 36, 16, 2, 3, TILES.CRACKED);
  fillRect(g1, 38, 7, 50, 2, TILES.STONE);

  // Checkpoint + Moving Platform over lava pit!
  setTile(g1, 40, 18, TILES.CHECKPOINT);
  fillRect(g1, 44, 20, 14, 2, TILES.LAVA);
  setTile(g1, 45, 17, TILES.MOVING_PLATFORM);
  c1.platforms['45,17'] = { endC: 54, endR: 17, speed: 54 };
  setTile(g1, 49, 15, TILES.COIN);
  setTile(g1, 50, 15, TILES.COIN);
  setTile(g1, 51, 12, TILES.ENEMY_FLYER);

  // Central cavern with Optional Gold Key & Treasure Vault
  fillRect(g1, 58, 18, 28, 4, TILES.STONE);
  setTile(g1, 61, 17, TILES.ENEMY_HOPPER);
  fillRect(g1, 64, 13, 1, 5, TILES.LADDER);
  fillRect(g1, 65, 13, 8, 1, TILES.PLATFORM);
  setTile(g1, 69, 12, TILES.KEY);
  setTile(g1, 72, 11, TILES.ENEMY_CHASER);

  // Optional Key Door alcove holding Heart & Coins
  fillRect(g1, 75, 12, 1, 4, TILES.STONE);
  setTile(g1, 75, 16, TILES.KEY_DOOR);
  setTile(g1, 75, 17, TILES.KEY_DOOR);
  fillRect(g1, 75, 12, 8, 1, TILES.STONE);
  setTile(g1, 78, 17, TILES.HEART);
  setTile(g1, 80, 17, TILES.COIN);
  setTile(g1, 81, 17, TILES.COIN);

  // Crumble gap into Switch Gate section
  fillRect(g1, 86, 20, 8, 2, TILES.LAVA);
  setTile(g1, 88, 18, TILES.CRUMBLE);
  setTile(g1, 89, 18, TILES.CRUMBLE);
  setTile(g1, 91, 18, TILES.CRUMBLE);
  setTile(g1, 92, 18, TILES.CRUMBLE);

  // Right fortress: Floor Switch wired to 3-tile Blast Gate + Turret
  fillRect(g1, 94, 18, 26, 4, TILES.STONE);
  setTile(g1, 97, 17, TILES.ENEMY_TURRET);
  setTile(g1, 100, 17, TILES.SWITCH);
  fillRect(g1, 106, 9, 2, 6, TILES.STONE);
  setTile(g1, 106, 15, TILES.LOCKED_DOOR);
  setTile(g1, 106, 16, TILES.LOCKED_DOOR);
  setTile(g1, 106, 17, TILES.LOCKED_DOOR);
  c1.wires.push(
    { from: '100,17', to: '106,15' },
    { from: '100,17', to: '106,16' },
    { from: '100,17', to: '106,17' }
  );

  // Sign & Warp Door to Room 2 (Boss Chamber!)
  setTile(g1, 111, 17, TILES.SIGN);
  c1.signs['111,17'] = 'Boss Chamber ahead! Enter the Warp Door!';
  setTile(g1, 115, 17, TILES.WARP_DOOR);
  c1.warps['115,17'] = { targetRoom: 1 };

  // === Room 2: Boss Chamber (84×22) ===
  const cols2 = 84;
  const rows2 = 22;
  const g2 = makeEmptyGrid(cols2, rows2);
  const c2 = createEmptyContraptions();

  fillRect(g2, 0, 0, cols2, 2, TILES.STONE);
  fillRect(g2, 0, 2, 2, 20, TILES.STONE);
  fillRect(g2, cols2 - 2, 2, 2, 20, TILES.STONE);
  fillRect(g2, 0, 19, 14, 3, TILES.STONE);

  setTile(g2, 3, 18, TILES.SPAWN);
  setTile(g2, 5, 18, TILES.WARP_DOOR);
  c2.warps['5,18'] = { targetRoom: 0 };
  setTile(g2, 8, 18, TILES.POWER_DOUBLEJUMP);
  setTile(g2, 11, 18, TILES.HEART);

  // Magma approach: Crumble bridge + Moving Platform
  fillRect(g2, 14, 20, 20, 2, TILES.LAVA);
  setTile(g2, 16, 18, TILES.CRUMBLE);
  setTile(g2, 17, 18, TILES.CRUMBLE);
  setTile(g2, 19, 17, TILES.CRUMBLE);
  setTile(g2, 20, 17, TILES.CRUMBLE);
  setTile(g2, 22, 16, TILES.MOVING_PLATFORM);
  c2.platforms['22,16'] = { endC: 30, endR: 16, speed: 50 };
  setTile(g2, 26, 13, TILES.COIN);
  setTile(g2, 27, 13, TILES.COIN);
  setTile(g2, 28, 10, TILES.ENEMY_CHASER);

  // Spacious Boss Arena floor & tactical multi-tier platforms
  fillRect(g2, 34, 19, 48, 3, TILES.STONE);
  fillRect(g2, 41, 15, 6, 1, TILES.PLATFORM);
  fillRect(g2, 53, 13, 6, 1, TILES.PLATFORM);
  fillRect(g2, 65, 15, 6, 1, TILES.PLATFORM);
  setTile(g2, 36, 18, TILES.CHECKPOINT);
  setTile(g2, 44, 14, TILES.COIN);
  setTile(g2, 68, 14, TILES.HEART);
  setTile(g2, 56, 17, TILES.ENEMY_BOSS);
  setTile(g2, 77, 18, TILES.GOAL);

  return {
    title: 'Crateria Kingdom',
    rooms: [
      { id: 'room_1', name: '1: Overworld', theme: 'crateria', cols: cols1, rows: rows1, grid: g1, contraptions: c1 },
      { id: 'room_2', name: '2: Boss Chamber', theme: 'castle', cols: cols2, rows: rows2, grid: g2, contraptions: c2 },
    ],
  };
}

/**
 * Starter 2: "Mario Marathon" — Epic 200-Wide Classic Scrolling Mario Adventure!
 * 10 NES screens wide: Overworld Hills -> Sky Canyon -> Ice Ridge -> Switch Castle -> Goal!
 */
export function buildMarioMarathonLevel() {
  const cols = 200;
  const rows = 22;
  const g = makeEmptyGrid(cols, rows);
  const c = createEmptyContraptions();

  // Zone 1: Rolling Green Hills (0..48)
  fillRect(g, 0, 19, 30, 1, TILES.GRASS);
  fillRect(g, 0, 20, 30, 2, TILES.DIRT);
  setTile(g, 2, 18, TILES.SPAWN);
  setTile(g, 5, 18, TILES.SIGN);
  c.signs['5,18'] = 'Grab the SNES Cape Feather! Sprint + Jump to SOAR, pull back to swoop!';
  setTile(g, 8, 18, TILES.POWER_CAPE);

  // Iconic ? block clusters
  setTile(g, 9, 15, TILES.QUESTION);
  setTile(g, 13, 15, TILES.BRICK);
  setTile(g, 14, 15, TILES.QUESTION);
  setTile(g, 15, 15, TILES.BRICK);
  setTile(g, 16, 15, TILES.QUESTION);
  setTile(g, 17, 15, TILES.BRICK);
  setTile(g, 15, 11, TILES.QUESTION);
  setTile(g, 18, 18, TILES.ENEMY_WALKER);
  setTile(g, 23, 18, TILES.ENEMY_WALKER);

  // Spring up to Sky Coin Highway
  setTile(g, 27, 18, TILES.SPRING);
  fillRect(g, 26, 10, 14, 1, TILES.PLATFORM);
  for (let x = 28; x <= 38; x += 2) setTile(g, x, 8, TILES.COIN);

  // Small hill & pit
  fillRect(g, 33, 17, 14, 1, TILES.GRASS);
  fillRect(g, 33, 18, 14, 4, TILES.DIRT);
  setTile(g, 38, 16, TILES.ENEMY_EDGE);
  setTile(g, 43, 16, TILES.ENEMY_HOPPER);

  // Zone 2: Canyon of Moving Platforms & Crumble Bridges (48..98)
  fillRect(g, 50, 18, 10, 1, TILES.GRASS);
  fillRect(g, 50, 19, 10, 3, TILES.DIRT);
  setTile(g, 53, 17, TILES.CHECKPOINT);
  setTile(g, 57, 17, TILES.POWER_DOUBLEJUMP);

  // Moving platform crossing
  setTile(g, 62, 16, TILES.MOVING_PLATFORM);
  c.platforms['62,16'] = { endC: 70, endR: 13, speed: 54 };
  setTile(g, 66, 12, TILES.COIN);
  setTile(g, 67, 12, TILES.COIN);

  fillRect(g, 73, 14, 7, 1, TILES.GRASS);
  fillRect(g, 73, 15, 7, 1, TILES.DIRT);
  setTile(g, 76, 13, TILES.ENEMY_EDGE);

  // Crumble dash bridge
  for (let x = 82; x <= 93; x++) {
    if (x !== 86 && x !== 90) setTile(g, x, 14, TILES.CRUMBLE);
    if (x % 2 === 0) setTile(g, x, 12, TILES.COIN);
  }
  setTile(g, 88, 9, TILES.ENEMY_FLYER);

  // Zone 3: Slippery Ice Mountain & Hidden Key (98..148)
  fillRect(g, 97, 17, 22, 1, TILES.ICE);
  fillRect(g, 97, 18, 22, 4, TILES.STONE);
  setTile(g, 100, 16, TILES.CHECKPOINT);
  setTile(g, 106, 16, TILES.ENEMY_EDGE);
  setTile(g, 113, 16, TILES.ENEMY_HOPPER);

  // Upper ice shelf with Gold Key
  fillRect(g, 108, 12, 10, 1, TILES.ICE);
  setTile(g, 113, 11, TILES.KEY);
  setTile(g, 111, 11, TILES.COIN);
  setTile(g, 115, 11, TILES.COIN);

  // Stepping ice pillars
  fillRect(g, 122, 15, 5, 1, TILES.ICE);
  fillRect(g, 130, 13, 6, 1, TILES.ICE);
  setTile(g, 133, 12, TILES.ENEMY_WALKER);
  fillRect(g, 139, 16, 7, 1, TILES.ICE);
  setTile(g, 142, 15, TILES.SPRING);

  // Zone 4: Brick Castle & Pyramid Finale (148..200)
  fillRect(g, 148, 18, 52, 4, TILES.STONE);
  setTile(g, 151, 17, TILES.POWER_BLASTER);
  setTile(g, 155, 17, TILES.HEART);

  // Castle ceiling & switch/key choice
  fillRect(g, 157, 9, 20, 2, TILES.BRICK);
  setTile(g, 160, 17, TILES.ENEMY_TURRET);
  setTile(g, 164, 17, TILES.SWITCH);

  // Switch-controlled Gate
  fillRect(g, 169, 11, 2, 4, TILES.BRICK);
  setTile(g, 169, 15, TILES.LOCKED_DOOR);
  setTile(g, 169, 16, TILES.LOCKED_DOOR);
  setTile(g, 169, 17, TILES.LOCKED_DOOR);
  c.wires.push(
    { from: '164,17', to: '169,15' },
    { from: '164,17', to: '169,16' },
    { from: '164,17', to: '169,17' }
  );

  // Bonus Key Vault above Castle
  fillRect(g, 171, 6, 1, 3, TILES.KEY_DOOR);
  setTile(g, 173, 8, TILES.COIN);
  setTile(g, 174, 8, TILES.COIN);
  setTile(g, 175, 8, TILES.COIN);

  // Classic Mario Pyramid Staircase to Goal Portal
  for (let step = 0; step < 6; step++) {
    fillRect(g, 180 + step, 17 - step, 6 - step, 1, TILES.BRICK);
  }
  setTile(g, 193, 17, TILES.GOAL);

  return {
    title: 'Mario Marathon',
    rooms: [
      { id: 'room_1', name: '1: Grand Course', theme: 'overworld', cols, rows, grid: g, contraptions: c },
    ],
  };
}

/**
 * Starter 3: "Brinstar Tower" — Vertical 80×48 Super Metroid Shaft (2 Rooms!)
 * Room 1 (80×48): Deep Alien Shaft — climb 40+ tiles vertically via Space Jump, Wall Kicks, Ladders & Elevators!
 * Room 2 (96×22): Starry Planet Surface Peak & Goal Portal
 */
export function buildBrinstarTowerLevel() {
  // === Room 1: Deep Vertical Shaft (80×48) ===
  const cols1 = 80;
  const rows1 = 48;
  const g1 = makeEmptyGrid(cols1, rows1);
  const c1 = createEmptyContraptions();

  // Outer shaft walls & floor
  fillRect(g1, 0, 0, cols1, 2, TILES.STONE);
  fillRect(g1, 0, 45, cols1, 3, TILES.STONE);
  fillRect(g1, 0, 2, 3, 43, TILES.STONE);
  fillRect(g1, cols1 - 3, 2, 3, 43, TILES.STONE);

  // Bottom Landing (Row 44)
  setTile(g1, 6, 44, TILES.SPAWN);
  setTile(g1, 10, 44, TILES.SIGN);
  c1.signs['10,44'] = 'Climb the 48-tile Metroid shaft! Grab Space Jump & Arm Cannon!';
  setTile(g1, 15, 44, TILES.POWER_DOUBLEJUMP);
  setTile(g1, 20, 44, TILES.POWER_BLASTER);
  setTile(g1, 28, 44, TILES.ENEMY_WALKER);
  setTile(g1, 36, 44, TILES.SPRING);

  // Tier 1 (Row 40..36)
  fillRect(g1, 30, 39, 16, 1, TILES.STONE);
  setTile(g1, 38, 38, TILES.ENEMY_EDGE);
  fillRect(g1, 48, 36, 18, 1, TILES.STONE);
  setTile(g1, 56, 35, TILES.ENEMY_HOPPER);
  fillRect(g1, 62, 31, 1, 5, TILES.LADDER);
  fillRect(g1, 52, 31, 14, 1, TILES.PLATFORM);
  setTile(g1, 54, 30, TILES.COIN);
  setTile(g1, 56, 30, TILES.COIN);

  // Vertical Moving Elevator 1 (left-center shaft: Row 35 -> Row 26)
  setTile(g1, 22, 35, TILES.MOVING_PLATFORM);
  c1.platforms['22,35'] = { endC: 22, endR: 26, speed: 46 };
  fillRect(g1, 8, 34, 11, 1, TILES.PLATFORM);
  setTile(g1, 13, 33, TILES.HEART);
  setTile(g1, 15, 30, TILES.ENEMY_FLYER);

  // Mid-Tower Checkpoint Deck (Row 25)
  fillRect(g1, 3, 25, 38, 2, TILES.STONE);
  setTile(g1, 26, 24, TILES.CHECKPOINT);
  setTile(g1, 34, 24, TILES.ENEMY_TURRET);

  // Cracked wall secret chamber on left (Row 20..24)
  fillRect(g1, 14, 20, 2, 2, TILES.STONE);
  fillRect(g1, 14, 22, 2, 3, TILES.CRACKED);
  fillRect(g1, 3, 20, 12, 1, TILES.STONE);
  setTile(g1, 6, 24, TILES.COIN);
  setTile(g1, 8, 24, TILES.COIN);
  setTile(g1, 10, 24, TILES.POWER_DASH);

  // Right Crumble & Chaser Ascent (Row 25 -> Row 14)
  fillRect(g1, 44, 22, 8, 1, TILES.STONE);
  setTile(g1, 55, 20, TILES.CRUMBLE);
  setTile(g1, 56, 20, TILES.CRUMBLE);
  setTile(g1, 57, 20, TILES.CRUMBLE);
  fillRect(g1, 61, 18, 13, 1, TILES.STONE);
  setTile(g1, 66, 17, TILES.ENEMY_TURRET);
  setTile(g1, 52, 14, TILES.ENEMY_CHASER);

  // Vertical Moving Elevator 2 (Row 18 -> Row 9)
  setTile(g1, 45, 17, TILES.MOVING_PLATFORM);
  c1.platforms['45,17'] = { endC: 45, endR: 9, speed: 48 };
  fillRect(g1, 24, 14, 16, 1, TILES.PLATFORM);
  setTile(g1, 30, 13, TILES.COIN);
  setTile(g1, 32, 13, TILES.COIN);
  setTile(g1, 28, 10, TILES.ENEMY_FLYER);

  // Summit Chamber with Switch Gate & Warp Door (Row 8)
  fillRect(g1, 3, 9, 40, 2, TILES.STONE);
  setTile(g1, 34, 8, TILES.SWITCH);
  fillRect(g1, 24, 2, 2, 4, TILES.STONE);
  setTile(g1, 24, 6, TILES.LOCKED_DOOR);
  setTile(g1, 24, 7, TILES.LOCKED_DOOR);
  setTile(g1, 24, 8, TILES.LOCKED_DOOR);
  c1.wires.push(
    { from: '34,8', to: '24,6' },
    { from: '34,8', to: '24,7' },
    { from: '34,8', to: '24,8' }
  );
  setTile(g1, 17, 8, TILES.SIGN);
  c1.signs['17,8'] = 'You reached the top! Step through to the planet surface!';
  setTile(g1, 11, 8, TILES.WARP_DOOR);
  c1.warps['11,8'] = { targetRoom: 1 };

  // === Room 2: Starry Surface Peak (96×22) ===
  const cols2 = 96;
  const rows2 = 22;
  const g2 = makeEmptyGrid(cols2, rows2);
  const c2 = createEmptyContraptions();

  fillRect(g2, 0, 18, 22, 4, TILES.STONE);
  setTile(g2, 4, 17, TILES.SPAWN);
  setTile(g2, 7, 17, TILES.WARP_DOOR);
  c2.warps['7,17'] = { targetRoom: 0 };
  setTile(g2, 12, 17, TILES.HEART);
  setTile(g2, 16, 17, TILES.CHECKPOINT);

  // Surface canyon run
  fillRect(g2, 26, 16, 10, 1, TILES.STONE);
  setTile(g2, 31, 15, TILES.ENEMY_EDGE);
  setTile(g2, 40, 15, TILES.MOVING_PLATFORM);
  c2.platforms['40,15'] = { endC: 50, endR: 13, speed: 56 };
  setTile(g2, 46, 10, TILES.ENEMY_CHASER);

  fillRect(g2, 54, 15, 10, 1, TILES.STONE);
  setTile(g2, 58, 14, TILES.ENEMY_TURRET);
  for (let x = 67; x <= 74; x++) {
    if (x !== 70) setTile(g2, x, 15, TILES.CRUMBLE);
    setTile(g2, x, 13, TILES.COIN);
  }

  // Landing pad & Goal Portal
  fillRect(g2, 77, 17, 19, 5, TILES.STONE);
  setTile(g2, 88, 16, TILES.GOAL);

  return {
    title: 'Brinstar Tower',
    rooms: [
      { id: 'room_1', name: '1: Deep Shaft', theme: 'cavern', cols: cols1, rows: rows1, grid: g1, contraptions: c1 },
      { id: 'room_2', name: '2: Surface Peak', theme: 'crateria', cols: cols2, rows: rows2, grid: g2, contraptions: c2 },
    ],
  };
}

/**
 * Starter 4: "Volcano Fortress" — 2-Room Magma Castle & Boss Gauntlet!
 * Room 1 (140×28): Magma Keep with Switch-powered Lava Ferry, High Gold Key, Key Door & Warp Door
 * Room 2 (84×24): Core Throne Arena Boss showdown!
 */
export function buildVolcanoFortressLevel() {
  // === Room 1: Magma Keep (140×28) ===
  const cols1 = 140;
  const rows1 = 28;
  const g1 = makeEmptyGrid(cols1, rows1);
  const c1 = createEmptyContraptions();

  fillRect(g1, 0, 0, cols1, 2, TILES.STONE);
  fillRect(g1, 0, 2, 2, 26, TILES.STONE);
  fillRect(g1, 0, 24, 24, 4, TILES.STONE);

  setTile(g1, 4, 23, TILES.SPAWN);
  setTile(g1, 8, 23, TILES.SIGN);
  c1.signs['8,23'] = 'Grab the Arm Cannon & Dash Core! Find the Gold Key to unlock the Boss Door!';
  setTile(g1, 13, 23, TILES.POWER_BLASTER);
  setTile(g1, 17, 23, TILES.POWER_DASH);
  setTile(g1, 21, 23, TILES.ENEMY_WALKER);

  // First magma chasm with crumble stepping stones
  fillRect(g1, 24, 26, 22, 2, TILES.LAVA);
  fillRect(g1, 27, 23, 3, 1, TILES.CRUMBLE);
  fillRect(g1, 33, 21, 3, 1, TILES.CRUMBLE);
  fillRect(g1, 39, 23, 3, 1, TILES.CRUMBLE);
  setTile(g1, 34, 18, TILES.COIN);
  setTile(g1, 35, 18, TILES.COIN);
  setTile(g1, 36, 15, TILES.ENEMY_CHASER);

  // Central Keep (46..88) with Upper Gold Key Sanctuary!
  fillRect(g1, 46, 24, 42, 4, TILES.STONE);
  setTile(g1, 49, 23, TILES.CHECKPOINT);
  setTile(g1, 56, 23, TILES.ENEMY_TURRET);
  setTile(g1, 63, 23, TILES.ENEMY_HOPPER);

  // Upper path up to the Gold Key (Row 12)
  setTile(g1, 52, 23, TILES.SPRING);
  fillRect(g1, 55, 17, 10, 1, TILES.PLATFORM);
  fillRect(g1, 68, 14, 14, 1, TILES.STONE);
  setTile(g1, 74, 13, TILES.KEY);
  setTile(g1, 78, 13, TILES.HEART);
  setTile(g1, 71, 13, TILES.ENEMY_EDGE);

  // Switch-powered Lava Ferry across giant magma lake (88..114)
  setTile(g1, 84, 23, TILES.SWITCH);
  fillRect(g1, 88, 26, 26, 2, TILES.LAVA);
  setTile(g1, 90, 22, TILES.MOVING_PLATFORM);
  c1.platforms['90,22'] = { endC: 109, endR: 22, speed: 58 };
  c1.wires.push({ from: '84,23', to: '90,22' });
  setTile(g1, 99, 18, TILES.ENEMY_FLYER);
  setTile(g1, 104, 19, TILES.COIN);
  setTile(g1, 105, 19, TILES.COIN);

  // Boss Ante-Chamber with Key Door & Warp Door
  fillRect(g1, 114, 24, 26, 4, TILES.STONE);
  setTile(g1, 118, 23, TILES.ENEMY_TURRET);
  fillRect(g1, 124, 2, 2, 19, TILES.STONE);
  setTile(g1, 124, 21, TILES.KEY_DOOR);
  setTile(g1, 124, 22, TILES.KEY_DOOR);
  setTile(g1, 124, 23, TILES.KEY_DOOR);
  setTile(g1, 129, 23, TILES.SIGN);
  c1.signs['129,23'] = 'The Core Boss awaits inside!';
  setTile(g1, 134, 23, TILES.WARP_DOOR);
  c1.warps['134,23'] = { targetRoom: 1 };

  // === Room 2: Core Throne (84×24) ===
  const cols2 = 84;
  const rows2 = 24;
  const g2 = makeEmptyGrid(cols2, rows2);
  const c2 = createEmptyContraptions();

  fillRect(g2, 0, 0, cols2, 2, TILES.STONE);
  fillRect(g2, 0, 2, 2, 22, TILES.STONE);
  fillRect(g2, cols2 - 2, 2, 2, 22, TILES.STONE);
  fillRect(g2, 0, 21, 84, 3, TILES.STONE);

  // Decorative lava pits in the floor edges
  fillRect(g2, 24, 22, 6, 2, TILES.LAVA);
  fillRect(g2, 58, 22, 6, 2, TILES.LAVA);
  fillRect(g2, 24, 21, 6, 1, TILES.PLATFORM);
  fillRect(g2, 58, 21, 6, 1, TILES.PLATFORM);

  setTile(g2, 4, 20, TILES.SPAWN);
  setTile(g2, 7, 20, TILES.WARP_DOOR);
  c2.warps['7,20'] = { targetRoom: 0 };
  setTile(g2, 11, 20, TILES.POWER_DOUBLEJUMP);
  setTile(g2, 14, 20, TILES.HEART);
  setTile(g2, 17, 20, TILES.CHECKPOINT);

  // Elevated Boss Arena platforms
  fillRect(g2, 28, 16, 8, 1, TILES.PLATFORM);
  fillRect(g2, 42, 13, 10, 1, TILES.PLATFORM);
  fillRect(g2, 58, 16, 8, 1, TILES.PLATFORM);
  setTile(g2, 46, 12, TILES.HEART);
  setTile(g2, 48, 12, TILES.COIN);

  setTile(g2, 49, 19, TILES.ENEMY_BOSS);
  setTile(g2, 76, 20, TILES.GOAL);

  return {
    title: 'Volcano Fortress',
    rooms: [
      { id: 'room_1', name: '1: Magma Keep', theme: 'castle', cols: cols1, rows: rows1, grid: g1, contraptions: c1 },
      { id: 'room_2', name: '2: Core Throne', theme: 'castle', cols: cols2, rows: rows2, grid: g2, contraptions: c2 },
    ],
  };
}

/**
 * Starter 5: "Metroid Cavern" — Expanded 120×26 Underground Exploration Maze
 */
export function buildCavernLevel() {
  const cols = 120;
  const rows = 26;
  const g = makeEmptyGrid(cols, rows);
  const c = createEmptyContraptions();

  fillRect(g, 0, 0, cols, 2, TILES.STONE);
  fillRect(g, 0, 2, 2, 24, TILES.STONE);
  fillRect(g, 0, 23, 24, 3, TILES.STONE);

  setTile(g, 3, 22, TILES.SPAWN);
  setTile(g, 7, 22, TILES.POWER_BLASTER);

  // Breakable barrier wall
  fillRect(g, 11, 2, 2, 18, TILES.STONE);
  fillRect(g, 11, 20, 2, 3, TILES.CRACKED);

  // Entry cavern + upper key ledge
  setTile(g, 17, 22, TILES.ENEMY_HOPPER);
  setTile(g, 19, 14, TILES.ENEMY_CHASER);
  fillRect(g, 15, 18, 6, 1, TILES.PLATFORM);
  fillRect(g, 18, 14, 7, 1, TILES.PLATFORM);
  setTile(g, 21, 13, TILES.KEY);

  // Lava chasm with stepping stones & Dash Core
  fillRect(g, 24, 24, 16, 2, TILES.LAVA);
  fillRect(g, 26, 21, 3, 1, TILES.STONE);
  fillRect(g, 31, 18, 3, 1, TILES.STONE);
  setTile(g, 32, 17, TILES.POWER_DASH);
  fillRect(g, 36, 20, 3, 1, TILES.STONE);

  // Central cavern with upper secret blaster tunnel
  fillRect(g, 40, 20, 22, 6, TILES.STONE);
  setTile(g, 43, 19, TILES.CHECKPOINT);
  setTile(g, 49, 19, TILES.ENEMY_EDGE);
  setTile(g, 55, 19, TILES.SPIKE);

  fillRect(g, 44, 16, 4, 1, TILES.PLATFORM);
  fillRect(g, 49, 12, 16, 1, TILES.STONE);
  fillRect(g, 49, 8, 1, 4, TILES.CRACKED);
  setTile(g, 53, 11, TILES.COIN);
  setTile(g, 55, 11, TILES.COIN);
  setTile(g, 57, 11, TILES.HEART);
  setTile(g, 60, 11, TILES.POWER_DOUBLEJUMP);

  // Moving lift & Ice magma gauntlet
  fillRect(g, 62, 24, 24, 2, TILES.LAVA);
  setTile(g, 64, 20, TILES.MOVING_PLATFORM);
  c.platforms['64,20'] = { endC: 72, endR: 17, speed: 48 };
  fillRect(g, 76, 18, 4, 1, TILES.ICE);
  fillRect(g, 82, 16, 4, 1, TILES.ICE);
  setTile(g, 78, 12, TILES.ENEMY_FLYER);

  // Switch gate + Key Door finale
  fillRect(g, 86, 20, 34, 6, TILES.STONE);
  setTile(g, 90, 19, TILES.ENEMY_TURRET);
  setTile(g, 94, 19, TILES.SWITCH);
  fillRect(g, 100, 2, 1, 15, TILES.STONE);
  setTile(g, 100, 17, TILES.LOCKED_DOOR);
  setTile(g, 100, 18, TILES.LOCKED_DOOR);
  setTile(g, 100, 19, TILES.LOCKED_DOOR);
  c.wires.push(
    { from: '94,19', to: '100,17' },
    { from: '94,19', to: '100,18' },
    { from: '94,19', to: '100,19' }
  );

  fillRect(g, 108, 2, 1, 15, TILES.STONE);
  setTile(g, 108, 17, TILES.KEY_DOOR);
  setTile(g, 108, 18, TILES.KEY_DOOR);
  setTile(g, 108, 19, TILES.KEY_DOOR);
  setTile(g, 114, 19, TILES.GOAL);

  return {
    title: 'Metroid Cavern',
    rooms: [
      { id: 'room_1', name: '1: Cavern Sector', theme: 'cavern', cols, rows, grid: g, contraptions: c },
    ],
  };
}

/**
 * Starter 6: "Sky Castle Run" — Expanded 144×24 High-Altitude Mario Speedrun!
 */
export function buildSkyRunLevel() {
  const cols = 144;
  const rows = 24;
  const g = makeEmptyGrid(cols, rows);
  const c = createEmptyContraptions();

  fillRect(g, 0, 19, 12, 1, TILES.GRASS);
  fillRect(g, 0, 20, 12, 4, TILES.DIRT);
  setTile(g, 2, 18, TILES.SPAWN);
  setTile(g, 9, 18, TILES.POWER_CAPE);
  setTile(g, 6, 15, TILES.QUESTION);
  setTile(g, 7, 15, TILES.BRICK);
  setTile(g, 8, 15, TILES.QUESTION);

  // Sky islands
  fillRect(g, 15, 17, 8, 1, TILES.GRASS);
  fillRect(g, 15, 18, 8, 1, TILES.DIRT);
  setTile(g, 18, 16, TILES.ENEMY_WALKER);
  setTile(g, 21, 16, TILES.SPRING);

  fillRect(g, 25, 11, 10, 1, TILES.PLATFORM);
  for (let x = 26; x <= 33; x++) setTile(g, x, 9, TILES.COIN);

  fillRect(g, 37, 17, 12, 1, TILES.GRASS);
  fillRect(g, 37, 18, 12, 6, TILES.DIRT);
  setTile(g, 39, 16, TILES.CHECKPOINT);
  setTile(g, 43, 16, TILES.ENEMY_EDGE);
  setTile(g, 46, 16, TILES.POWER_DOUBLEJUMP);

  // Moving platform + crumbling blocks
  setTile(g, 52, 16, TILES.MOVING_PLATFORM);
  c.platforms['52,16'] = { endC: 60, endR: 13, speed: 50 };
  setTile(g, 56, 12, TILES.COIN);
  setTile(g, 64, 14, TILES.CRUMBLE);
  setTile(g, 65, 14, TILES.CRUMBLE);
  setTile(g, 67, 14, TILES.CRUMBLE);
  setTile(g, 68, 14, TILES.CRUMBLE);

  // Mid-sky ice fortress
  fillRect(g, 72, 15, 16, 1, TILES.ICE);
  fillRect(g, 72, 16, 16, 3, TILES.STONE);
  setTile(g, 75, 14, TILES.CHECKPOINT);
  setTile(g, 80, 14, TILES.ENEMY_HOPPER);
  setTile(g, 84, 14, TILES.POWER_DASH);

  // Dash + Moving platform finale
  fillRect(g, 92, 14, 6, 1, TILES.GRASS);
  setTile(g, 95, 13, TILES.SPRING);
  fillRect(g, 101, 9, 9, 1, TILES.PLATFORM);
  for (let x = 102; x <= 108; x++) setTile(g, x, 7, TILES.COIN);
  setTile(g, 113, 13, TILES.MOVING_PLATFORM);
  c.platforms['113,13'] = { endC: 123, endR: 15, speed: 56 };
  setTile(g, 118, 10, TILES.ENEMY_FLYER);

  // Castle finish
  fillRect(g, 127, 16, 17, 1, TILES.GRASS);
  fillRect(g, 127, 17, 17, 7, TILES.DIRT);
  fillRect(g, 131, 12, 6, 1, TILES.BRICK);
  setTile(g, 134, 11, TILES.COIN);
  setTile(g, 138, 15, TILES.GOAL);

  return {
    title: 'Sky Castle Run',
    rooms: [
      { id: 'room_1', name: '1: Sky World', theme: 'overworld', cols, rows, grid: g, contraptions: c },
    ],
  };
}

/**
 * Starter 7: "Frostbite Peak" — 160×28 Slippery Alpine Ice Ridge & Gondola Run!
 */
export function buildFrostPeakLevel() {
  const cols = 160;
  const rows = 28;
  const g = makeEmptyGrid(cols, rows);
  const c = createEmptyContraptions();

  // Starting alpine outpost
  fillRect(g, 0, 23, 20, 1, TILES.ICE);
  fillRect(g, 0, 24, 20, 4, TILES.STONE);
  setTile(g, 2, 22, TILES.SPAWN);
  setTile(g, 5, 22, TILES.SIGN);
  c.signs['5,22'] = 'Watch your footing on the ice! Grab the Space Jump Boots up on the ridge.';
  setTile(g, 10, 19, TILES.QUESTION);
  setTile(g, 11, 19, TILES.ICE);
  setTile(g, 12, 19, TILES.QUESTION);
  setTile(g, 16, 22, TILES.ENEMY_WALKER);

  // Slippery stepping glaciers over spike canyon
  fillRect(g, 20, 26, 22, 2, TILES.STONE);
  fillRect(g, 20, 25, 22, 1, TILES.SPIKE);
  fillRect(g, 23, 22, 6, 1, TILES.ICE);
  fillRect(g, 32, 20, 7, 1, TILES.ICE);
  setTile(g, 35, 19, TILES.ENEMY_EDGE);
  for (let x = 24; x <= 27; x++) setTile(g, x, 20, TILES.COIN);

  // Mid glacier with spring to upper Space Jump ridge
  fillRect(g, 42, 21, 22, 1, TILES.ICE);
  fillRect(g, 42, 22, 22, 6, TILES.STONE);
  setTile(g, 45, 20, TILES.CHECKPOINT);
  setTile(g, 50, 20, TILES.SPRING);
  fillRect(g, 47, 13, 13, 1, TILES.PLATFORM);
  setTile(g, 53, 12, TILES.POWER_DOUBLEJUMP);
  for (let x = 49; x <= 57; x += 2) setTile(g, x, 10, TILES.COIN);
  setTile(g, 58, 20, TILES.ENEMY_HOPPER);

  // Crumbling icicle bridge + safe stone pillars
  fillRect(g, 64, 26, 24, 2, TILES.STONE);
  fillRect(g, 64, 25, 24, 1, TILES.SPIKE);
  setTile(g, 67, 20, TILES.CRUMBLE);
  setTile(g, 68, 20, TILES.CRUMBLE);
  setTile(g, 69, 20, TILES.CRUMBLE);
  fillRect(g, 73, 19, 4, 1, TILES.ICE);
  setTile(g, 75, 17, TILES.COIN);
  setTile(g, 79, 18, TILES.CRUMBLE);
  setTile(g, 80, 18, TILES.CRUMBLE);
  setTile(g, 81, 18, TILES.CRUMBLE);
  setTile(g, 84, 17, TILES.CRUMBLE);
  setTile(g, 85, 17, TILES.CRUMBLE);

  // Upper ski chalet + Moving Gondola over deep chasm
  fillRect(g, 88, 18, 16, 1, TILES.ICE);
  fillRect(g, 88, 19, 16, 9, TILES.STONE);
  setTile(g, 91, 17, TILES.CHECKPOINT);
  setTile(g, 95, 17, TILES.HEART);
  setTile(g, 99, 17, TILES.POWER_DASH);
  setTile(g, 106, 17, TILES.MOVING_PLATFORM);
  c.platforms['106,17'] = { endC: 118, endR: 13, speed: 52 };
  setTile(g, 112, 11, TILES.ENEMY_FLYER);
  for (let x = 109; x <= 116; x += 2) setTile(g, x, 12, TILES.COIN);

  // High alpine dash cliffs + ladder ascent to summit
  fillRect(g, 122, 14, 12, 1, TILES.ICE);
  fillRect(g, 122, 15, 12, 13, TILES.STONE);
  setTile(g, 127, 13, TILES.ENEMY_EDGE);
  setTile(g, 131, 13, TILES.SPRING);

  fillRect(g, 136, 9, 8, 1, TILES.PLATFORM);
  setTile(g, 139, 8, TILES.ENEMY_CHASER);
  for (let x = 137; x <= 142; x++) setTile(g, x, 7, TILES.COIN);

  // Summit peak sanctuary
  fillRect(g, 145, 12, 15, 1, TILES.ICE);
  fillRect(g, 145, 13, 15, 15, TILES.STONE);
  for (let r = 12; r <= 18; r++) setTile(g, 144, r, TILES.LADDER);
  fillRect(g, 141, 19, 5, 1, TILES.STONE);
  setTile(g, 154, 11, TILES.GOAL);

  return {
    title: 'Frostbite Peak',
    rooms: [
      { id: 'room_1', name: '1: Glacial Ridge', theme: 'crateria', cols, rows, grid: g, contraptions: c },
    ],
  };
}

/**
 * Starter 8: "Starfleet Hangar" — 2-Room Sci-Fi Metroid Combat & Reactor Boss!
 */
export function buildStarfleetHangarLevel() {
  // === Room 1: Docking Bay (136×24) ===
  const cols1 = 136;
  const rows1 = 24;
  const g1 = makeEmptyGrid(cols1, rows1);
  const c1 = createEmptyContraptions();

  // Ceiling & floor framing
  fillRect(g1, 0, 0, cols1, 2, TILES.STONE);
  fillRect(g1, 0, 21, 38, 3, TILES.STONE);
  setTile(g1, 3, 20, TILES.SPAWN);
  setTile(g1, 6, 20, TILES.SIGN);
  c1.signs['6,20'] = 'Arm Cannon online! Blast cracked bulkheads & turrets to reach the Reactor Warp.';
  setTile(g1, 10, 20, TILES.POWER_BLASTER);

  // First cracked bulkhead + turret hallway
  fillRect(g1, 18, 2, 2, 15, TILES.STONE);
  fillRect(g1, 18, 17, 2, 4, TILES.CRACKED);
  setTile(g1, 26, 20, TILES.ENEMY_WALKER);
  fillRect(g1, 29, 16, 6, 1, TILES.PLATFORM);
  setTile(g1, 32, 15, TILES.ENEMY_TURRET);
  for (let x = 23; x <= 28; x += 2) setTile(g1, x, 17, TILES.COIN);

  // Cargo bay chasm with moving catwalk lift
  fillRect(g1, 38, 22, 18, 2, TILES.LAVA);
  setTile(g1, 40, 19, TILES.MOVING_PLATFORM);
  c1.platforms['40,19'] = { endC: 51, endR: 16, speed: 50 };
  setTile(g1, 46, 12, TILES.ENEMY_FLYER);
  setTile(g1, 45, 14, TILES.COIN);
  setTile(g1, 47, 14, TILES.COIN);

  // Security deck with upper switch room + blast gate
  fillRect(g1, 56, 18, 38, 6, TILES.STONE);
  setTile(g1, 59, 17, TILES.CHECKPOINT);
  setTile(g1, 64, 17, TILES.ENEMY_HOPPER);
  for (let r = 10; r <= 17; r++) setTile(g1, 68, r, TILES.LADDER);
  fillRect(g1, 66, 10, 18, 1, TILES.PLATFORM);
  setTile(g1, 74, 9, TILES.ENEMY_TURRET);
  setTile(g1, 80, 9, TILES.SWITCH);
  setTile(g1, 82, 9, TILES.HEART);

  // Blast Gate blocking lower corridor wired to switch at 80,9
  fillRect(g1, 86, 2, 2, 12, TILES.STONE);
  setTile(g1, 86, 14, TILES.LOCKED_DOOR);
  setTile(g1, 86, 15, TILES.LOCKED_DOOR);
  setTile(g1, 86, 16, TILES.LOCKED_DOOR);
  setTile(g1, 86, 17, TILES.LOCKED_DOOR);
  c1.wires.push(
    { from: '80,9', to: '86,14' },
    { from: '80,9', to: '86,15' },
    { from: '80,9', to: '86,16' },
    { from: '80,9', to: '86,17' }
  );

  // Final hangar sprint + cracked vault + Warp Door to Reactor
  fillRect(g1, 94, 20, 42, 4, TILES.STONE);
  setTile(g1, 98, 19, TILES.ENEMY_CHASER);
  fillRect(g1, 105, 15, 10, 1, TILES.PLATFORM);
  for (let x = 106; x <= 113; x++) setTile(g1, x, 13, TILES.COIN);
  setTile(g1, 110, 19, TILES.ENEMY_TURRET);
  fillRect(g1, 118, 2, 2, 14, TILES.STONE);
  fillRect(g1, 118, 16, 2, 4, TILES.CRACKED);
  setTile(g1, 125, 19, TILES.CHECKPOINT);
  setTile(g1, 129, 19, TILES.WARP_DOOR);
  c1.warps['129,19'] = { targetRoom: 1 };

  // === Room 2: Reactor Core Boss Arena (96×24) ===
  const cols2 = 96;
  const rows2 = 24;
  const g2 = makeEmptyGrid(cols2, rows2);
  const c2 = createEmptyContraptions();

  fillRect(g2, 0, 0, cols2, 2, TILES.STONE);
  fillRect(g2, 0, 20, cols2, 4, TILES.STONE);
  fillRect(g2, 0, 2, 2, 18, TILES.STONE);
  fillRect(g2, cols2 - 2, 2, 2, 18, TILES.STONE);

  setTile(g2, 5, 19, TILES.SPAWN);
  setTile(g2, 9, 19, TILES.POWER_BLASTER);
  setTile(g2, 12, 19, TILES.POWER_DOUBLEJUMP);
  setTile(g2, 15, 19, TILES.HEART);
  setTile(g2, 18, 19, TILES.SIGN);
  c2.signs['18,19'] = 'Reactor Boss ahead! Use the catwalks and blast or stomp to clear the core!';

  // Multi-tier catwalks in boss chamber
  fillRect(g2, 28, 15, 10, 1, TILES.PLATFORM);
  fillRect(g2, 44, 12, 12, 1, TILES.PLATFORM);
  fillRect(g2, 62, 15, 10, 1, TILES.PLATFORM);
  setTile(g2, 33, 19, TILES.SPRING);
  setTile(g2, 67, 19, TILES.SPRING);
  for (let x = 46; x <= 54; x += 2) setTile(g2, x, 10, TILES.COIN);
  setTile(g2, 50, 19, TILES.ENEMY_BOSS);

  // Escape bay & Goal
  setTile(g2, 84, 19, TILES.HEART);
  setTile(g2, 88, 19, TILES.GOAL);

  return {
    title: 'Starfleet Hangar',
    rooms: [
      { id: 'room_1', name: '1: Docking Bay', theme: 'cavern', cols: cols1, rows: rows1, grid: g1, contraptions: c1 },
      { id: 'room_2', name: '2: Reactor Core', theme: 'castle', cols: cols2, rows: rows2, grid: g2, contraptions: c2 },
    ],
  };
}

/**
 * Starter 9: "Cape Cloud Vault" — 184×30 SNES Cape Feather Sky Playground!
 * Dual-route design: soar across coin-filled cloud decks OR run/spring the lower islands!
 */
export function buildCapeCloudVaultLevel() {
  const cols = 184;
  const rows = 30;
  const g = makeEmptyGrid(cols, rows);
  const c = createEmptyContraptions();

  // Long takeoff runway with immediate Cape Feather
  fillRect(g, 0, 24, 30, 1, TILES.GRASS);
  fillRect(g, 0, 25, 30, 5, TILES.DIRT);
  setTile(g, 2, 23, TILES.SPAWN);
  setTile(g, 5, 23, TILES.SIGN);
  c.signs['5,23'] = 'Sprint + Jump to SOAR with the Cape! Hold Jump to glide, pull back to swoop!';
  setTile(g, 9, 23, TILES.POWER_CAPE);
  setTile(g, 15, 20, TILES.QUESTION);
  setTile(g, 16, 20, TILES.BRICK);
  setTile(g, 17, 20, TILES.QUESTION);
  setTile(g, 27, 23, TILES.SPRING);

  // High sky cloud decks (rows 9–13) with giant coin arcs for Cape soaring
  fillRect(g, 34, 13, 14, 1, TILES.PLATFORM);
  for (let x = 36; x <= 46; x += 2) setTile(g, x, 11, TILES.COIN);
  fillRect(g, 56, 10, 16, 1, TILES.PLATFORM);
  for (let x = 58; x <= 70; x += 2) setTile(g, x, 8, TILES.COIN);
  setTile(g, 64, 9, TILES.HEART);
  fillRect(g, 82, 12, 14, 1, TILES.PLATFORM);
  for (let x = 84; x <= 94; x += 2) setTile(g, x, 10, TILES.COIN);
  fillRect(g, 110, 9, 18, 1, TILES.PLATFORM);
  for (let x = 112; x <= 126; x += 2) setTile(g, x, 7, TILES.COIN);
  fillRect(g, 138, 11, 14, 1, TILES.PLATFORM);
  for (let x = 140; x <= 150; x += 2) setTile(g, x, 9, TILES.COIN);

  // Classic lower islands so players can always recover or climb back up
  fillRect(g, 35, 24, 16, 1, TILES.GRASS);
  fillRect(g, 35, 25, 16, 5, TILES.DIRT);
  setTile(g, 41, 23, TILES.ENEMY_WALKER);
  setTile(g, 48, 23, TILES.SPRING);

  fillRect(g, 56, 23, 18, 1, TILES.GRASS);
  fillRect(g, 56, 24, 18, 6, TILES.DIRT);
  setTile(g, 59, 22, TILES.CHECKPOINT);
  setTile(g, 64, 22, TILES.POWER_CAPE);
  setTile(g, 69, 22, TILES.ENEMY_EDGE);
  setTile(g, 72, 22, TILES.SPRING);

  // Mid moving cloud bridge
  setTile(g, 78, 22, TILES.MOVING_PLATFORM);
  c.platforms['78,22'] = { endC: 90, endR: 19, speed: 52 };
  setTile(g, 84, 18, TILES.ENEMY_FLYER);

  // Mid runway island #2
  fillRect(g, 94, 23, 24, 1, TILES.GRASS);
  fillRect(g, 94, 24, 24, 6, TILES.DIRT);
  setTile(g, 97, 22, TILES.CHECKPOINT);
  setTile(g, 102, 22, TILES.ENEMY_WALKER);
  setTile(g, 107, 19, TILES.BRICK);
  setTile(g, 108, 19, TILES.QUESTION);
  setTile(g, 109, 19, TILES.BRICK);
  setTile(g, 114, 22, TILES.SPRING);

  // Stepping sky pillars + bounce springs
  fillRect(g, 123, 22, 8, 1, TILES.GRASS);
  fillRect(g, 123, 23, 8, 7, TILES.DIRT);
  setTile(g, 127, 21, TILES.ENEMY_HOPPER);

  fillRect(g, 136, 20, 10, 1, TILES.GRASS);
  fillRect(g, 136, 21, 10, 9, TILES.DIRT);
  setTile(g, 141, 19, TILES.POWER_DOUBLEJUMP);
  setTile(g, 144, 19, TILES.SPRING);

  setTile(g, 150, 19, TILES.MOVING_PLATFORM);
  c.platforms['150,19'] = { endC: 160, endR: 19, speed: 50 };

  // Cloud Vault Castle Finale
  fillRect(g, 164, 21, 20, 1, TILES.GRASS);
  fillRect(g, 164, 22, 20, 8, TILES.DIRT);
  fillRect(g, 168, 17, 7, 1, TILES.BRICK);
  for (let x = 169; x <= 173; x++) setTile(g, x, 15, TILES.COIN);
  setTile(g, 178, 20, TILES.GOAL);

  return {
    title: 'Cape Cloud Vault',
    rooms: [
      { id: 'room_1', name: '1: Sky Runway', theme: 'overworld', cols, rows, grid: g, contraptions: c },
    ],
  };
}

/**
 * Starter 10: "Clockwork Citadel" — 156×26 Contraption, Switch & Key Heist Castle!
 */
export function buildClockworkCitadelLevel() {
  const cols = 156;
  const rows = 26;
  const g = makeEmptyGrid(cols, rows);
  const c = createEmptyContraptions();

  // Castle ceiling & starting battlement
  fillRect(g, 0, 0, cols, 2, TILES.STONE);
  fillRect(g, 0, 21, 20, 5, TILES.STONE);
  setTile(g, 2, 20, TILES.SPAWN);
  setTile(g, 5, 20, TILES.SIGN);
  c.signs['5,20'] = 'Hit the Switch in the Clockwork Shaft to unlock the Gold Key, then escape!';
  setTile(g, 12, 20, TILES.ENEMY_WALKER);
  setTile(g, 16, 17, TILES.QUESTION);
  setTile(g, 17, 17, TILES.BRICK);

  // Magma crumble bridge gauntlet
  fillRect(g, 20, 24, 24, 2, TILES.LAVA);
  setTile(g, 23, 20, TILES.CRUMBLE);
  setTile(g, 24, 20, TILES.CRUMBLE);
  setTile(g, 25, 20, TILES.CRUMBLE);
  fillRect(g, 29, 20, 4, 4, TILES.STONE);
  setTile(g, 31, 19, TILES.COIN);
  setTile(g, 35, 19, TILES.CRUMBLE);
  setTile(g, 36, 19, TILES.CRUMBLE);
  setTile(g, 37, 19, TILES.CRUMBLE);
  setTile(g, 40, 18, TILES.CRUMBLE);
  setTile(g, 41, 18, TILES.CRUMBLE);

  // Clockwork Lift Shaft + Wired Switch & Gold Key Vault
  fillRect(g, 44, 20, 40, 6, TILES.STONE);
  setTile(g, 47, 19, TILES.CHECKPOINT);
  setTile(g, 52, 19, TILES.ENEMY_EDGE);

  // Vertical clockwork elevator + ladder backup up to Switch & Key Vault
  setTile(g, 56, 18, TILES.MOVING_PLATFORM);
  c.platforms['56,18'] = { endC: 56, endR: 10, speed: 46 };
  for (let r = 10; r <= 19; r++) setTile(g, 60, r, TILES.LADDER);

  // Upper Switch ledge (left) and Vault chamber (right)
  fillRect(g, 48, 10, 14, 1, TILES.PLATFORM);
  setTile(g, 51, 9, TILES.SWITCH);
  setTile(g, 54, 9, TILES.COIN);

  fillRect(g, 64, 10, 18, 1, TILES.STONE);
  fillRect(g, 64, 2, 1, 5, TILES.STONE);
  setTile(g, 64, 7, TILES.LOCKED_DOOR);
  setTile(g, 64, 8, TILES.LOCKED_DOOR);
  setTile(g, 64, 9, TILES.LOCKED_DOOR);
  c.wires.push(
    { from: '51,9', to: '64,7' },
    { from: '51,9', to: '64,8' },
    { from: '51,9', to: '64,9' }
  );
  setTile(g, 69, 9, TILES.KEY);
  setTile(g, 73, 9, TILES.POWER_BLASTER);
  setTile(g, 77, 9, TILES.HEART);
  for (let x = 67; x <= 79; x += 3) setTile(g, x, 7, TILES.COIN);

  // Magma Gondola crossing with Plasma Turret & Flyer
  fillRect(g, 84, 24, 30, 2, TILES.LAVA);
  setTile(g, 87, 19, TILES.MOVING_PLATFORM);
  c.platforms['87,19'] = { endC: 98, endR: 16, speed: 50 };
  fillRect(g, 100, 18, 6, 6, TILES.STONE);
  setTile(g, 103, 17, TILES.ENEMY_TURRET);
  setTile(g, 108, 17, TILES.MOVING_PLATFORM);
  c.platforms['108,17'] = { endC: 113, endR: 19, speed: 46 };
  setTile(g, 95, 12, TILES.ENEMY_FLYER);

  // Final Keep, Key Door & Throne Room Goal
  fillRect(g, 114, 20, 42, 6, TILES.STONE);
  setTile(g, 117, 19, TILES.CHECKPOINT);
  setTile(g, 123, 19, TILES.ENEMY_HOPPER);
  fillRect(g, 130, 2, 2, 15, TILES.STONE);
  setTile(g, 130, 17, TILES.KEY_DOOR);
  setTile(g, 130, 18, TILES.KEY_DOOR);
  setTile(g, 130, 19, TILES.KEY_DOOR);
  setTile(g, 138, 19, TILES.ENEMY_EDGE);
  fillRect(g, 141, 15, 6, 1, TILES.PLATFORM);
  for (let x = 142; x <= 145; x++) setTile(g, x, 13, TILES.COIN);
  setTile(g, 149, 19, TILES.GOAL);

  return {
    title: 'Clockwork Citadel',
    rooms: [
      { id: 'room_1', name: '1: Citadel Keep', theme: 'castle', cols, rows, grid: g, contraptions: c },
    ],
  };
}

/**
 * Starter 11: Blank Canvas (120×24) with clean floor + spawn + goal ready to paint
 */
export function buildBlankLevel() {
  const room = createBlankRoom('1: Main Room', 'overworld');
  const floorR = room.rows - 3;
  setTile(room.grid, 36, floorR - 1, TILES.GOAL);
  return {
    title: 'My New Game',
    rooms: [room],
  };
}

export function getTemplateLevel(id) {
  switch (id) {
    case 'marathon': return buildMarioMarathonLevel();
    case 'brinstar': return buildBrinstarTowerLevel();
    case 'fortress': return buildVolcanoFortressLevel();
    case 'cavern': return buildCavernLevel();
    case 'skyrun': return buildSkyRunLevel();
    case 'frostpeak': return buildFrostPeakLevel();
    case 'starfleet': return buildStarfleetHangarLevel();
    case 'cloudvault': return buildCapeCloudVaultLevel();
    case 'clockwork': return buildClockworkCitadelLevel();
    case 'blank': return buildBlankLevel();
    case 'crateria':
    default: return buildCrateriaLevel();
  }
}
