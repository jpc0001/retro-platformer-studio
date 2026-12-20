export const TILE_SIZE = 16;
export const DEFAULT_COLS = 120;
export const DEFAULT_ROWS = 24;
export const MIN_COLS = 40;
export const MAX_COLS = 320;
export const MIN_ROWS = 16;
export const MAX_ROWS = 64;
export const MAX_ROOMS = 8;

export const ROOM_SIZE_PRESETS = [
  { id: 'standard', label: 'Standard (96×20)', cols: 96, rows: 20 },
  { id: 'long', label: 'Long Course (180×24)', cols: 180, rows: 24 },
  { id: 'tower', label: 'Tall Shaft (80×48)', cols: 80, rows: 48 },
  { id: 'giant', label: 'Giant World (240×40)', cols: 240, rows: 40 },
];

export const TILES = {
  EMPTY: 0,
  GRASS: 1,
  DIRT: 2,
  BRICK: 3,
  STONE: 4,
  QUESTION: 5,
  CRACKED: 6,
  PLATFORM: 7,
  LADDER: 8,
  ICE: 9,
  SPRING: 10,
  SPIKE: 11,
  LAVA: 12,
  // Phase 2 Contraptions
  CRUMBLE: 13,
  MOVING_PLATFORM: 14,
  SWITCH: 15,
  LOCKED_DOOR: 16,
  KEY: 17,
  KEY_DOOR: 18,
  SIGN: 19,
  // Pickups & Goals
  SPAWN: 20,
  GOAL: 21,
  COIN: 22,
  CHECKPOINT: 23,
  HEART: 24,
  POWER_BLASTER: 25,
  POWER_DOUBLEJUMP: 26,
  POWER_DASH: 27,
  WARP_DOOR: 28,
  POWER_CAPE: 29,
  // Enemies & Boss
  ENEMY_WALKER: 30,
  ENEMY_EDGE: 31,
  ENEMY_HOPPER: 32,
  ENEMY_FLYER: 33,
  ENEMY_CHASER: 34,
  ENEMY_TURRET: 35,
  ENEMY_BOSS: 36,
};

export const SOLID_TILES = new Set([
  TILES.GRASS,
  TILES.DIRT,
  TILES.BRICK,
  TILES.STONE,
  TILES.QUESTION,
  TILES.CRACKED,
  TILES.ICE,
  TILES.CRUMBLE,
]);

export const ONEWAY_TILES = new Set([TILES.PLATFORM]);
export const HAZARD_TILES = new Set([TILES.SPIKE, TILES.LAVA]);
export const CLIMB_TILES = new Set([TILES.LADDER]);

export const ENEMY_TILE_IDS = new Set([
  TILES.ENEMY_WALKER,
  TILES.ENEMY_EDGE,
  TILES.ENEMY_HOPPER,
  TILES.ENEMY_FLYER,
  TILES.ENEMY_CHASER,
  TILES.ENEMY_TURRET,
  TILES.ENEMY_BOSS,
]);

export const TILE_CATALOG = [
  {
    category: 'Terrain',
    items: [
      { id: TILES.GRASS, name: 'Grass Ground', sprite: 'grass' },
      { id: TILES.DIRT, name: 'Earth Block', sprite: 'dirt' },
      { id: TILES.BRICK, name: 'Mario Brick', sprite: 'brick' },
      { id: TILES.STONE, name: 'Alien Stone', sprite: 'stone' },
      { id: TILES.PLATFORM, name: 'One-Way Ledge', sprite: 'platform' },
      { id: TILES.LADDER, name: 'Climb Ladder', sprite: 'ladder' },
      { id: TILES.ICE, name: 'Slippery Ice', sprite: 'ice' },
      { id: TILES.CRUMBLE, name: 'Crumble Block', sprite: 'crumble' },
    ],
  },
  {
    category: 'Mario & Metroid Contraptions',
    items: [
      { id: TILES.QUESTION, name: '? Mystery Block', sprite: 'question' },
      { id: TILES.CRACKED, name: 'Cracked Block (Blast!)', sprite: 'cracked' },
      { id: TILES.MOVING_PLATFORM, name: 'Moving Platform (Link path)', sprite: 'moving_platform' },
      { id: TILES.SWITCH, name: 'Floor Switch (Wire to Gate)', sprite: 'switch_off' },
      { id: TILES.LOCKED_DOOR, name: 'Blast / Switch Gate', sprite: 'locked_door' },
      { id: TILES.KEY, name: 'Gold Key', sprite: 'key' },
      { id: TILES.KEY_DOOR, name: 'Key Door', sprite: 'key_door' },
      { id: TILES.SIGN, name: 'Readable Sign (Edit text)', sprite: 'sign' },
      { id: TILES.SPRING, name: 'Bounce Spring', sprite: 'spring' },
      { id: TILES.SPIKE, name: 'Spikes', sprite: 'spike' },
      { id: TILES.LAVA, name: 'Magma Lava', sprite: 'lava' },
    ],
  },
  {
    category: 'Rooms, Pickups & Goals',
    items: [
      { id: TILES.SPAWN, name: 'Hero Start', sprite: 'spawn', unique: true },
      { id: TILES.WARP_DOOR, name: 'Room Warp Door', sprite: 'warp_door' },
      { id: TILES.GOAL, name: 'Goal Portal', sprite: 'goal' },
      { id: TILES.COIN, name: 'Gold Coin', sprite: 'coin' },
      { id: TILES.CHECKPOINT, name: 'Save Beacon', sprite: 'checkpoint' },
      { id: TILES.HEART, name: 'Energy Heart', sprite: 'heart' },
      { id: TILES.POWER_BLASTER, name: 'Arm Cannon Upgrade', sprite: 'power_blaster' },
      { id: TILES.POWER_DOUBLEJUMP, name: 'Space Jump Boots', sprite: 'power_doublejump' },
      { id: TILES.POWER_DASH, name: 'Speed Dash Core', sprite: 'power_dash' },
      { id: TILES.POWER_CAPE, name: 'Cape Feather (SNES Flight)', sprite: 'power_cape' },
    ],
  },
  {
    category: 'Enemies & Bosses',
    items: [
      { id: TILES.ENEMY_WALKER, name: 'Walker (Walls)', sprite: 'enemy_walker' },
      { id: TILES.ENEMY_EDGE, name: 'Shell Patrol (Ledges)', sprite: 'enemy_edge' },
      { id: TILES.ENEMY_HOPPER, name: 'Alien Hopper', sprite: 'enemy_hopper' },
      { id: TILES.ENEMY_FLYER, name: 'Metroid Flyer', sprite: 'enemy_flyer' },
      { id: TILES.ENEMY_CHASER, name: 'Swoop Chaser', sprite: 'enemy_chaser' },
      { id: TILES.ENEMY_TURRET, name: 'Plasma Turret', sprite: 'enemy_turret' },
      { id: TILES.ENEMY_BOSS, name: 'Arena Boss (Multi-HP)', sprite: 'enemy_boss' },
    ],
  },
];

export const TILE_BY_ID = Object.fromEntries(
  TILE_CATALOG.flatMap((c) => c.items).map((item) => [item.id, item])
);

export const DEFAULT_ENEMY_CONFIG = {
  walker: { label: 'Walker', tileId: TILES.ENEMY_WALKER, sprite: 'enemy_walker', speed: 44, hp: 1, stompable: true, blastable: true },
  edge:   { label: 'Shell Patrol', tileId: TILES.ENEMY_EDGE, sprite: 'enemy_edge', speed: 48, hp: 1, stompable: true, blastable: true },
  hopper: { label: 'Alien Hopper', tileId: TILES.ENEMY_HOPPER, sprite: 'enemy_hopper', speed: 44, hp: 1, stompable: true, blastable: true },
  flyer:  { label: 'Metroid Flyer', tileId: TILES.ENEMY_FLYER, sprite: 'enemy_flyer', speed: 40, hp: 2, stompable: true, blastable: true },
  chaser: { label: 'Swoop Chaser', tileId: TILES.ENEMY_CHASER, sprite: 'enemy_chaser', speed: 58, hp: 2, stompable: true, blastable: true },
  turret: { label: 'Plasma Turret', tileId: TILES.ENEMY_TURRET, sprite: 'enemy_turret', speed: 0, hp: 2, stompable: false, blastable: true },
  boss:   { label: 'Arena Boss', tileId: TILES.ENEMY_BOSS, sprite: 'enemy_boss', speed: 56, hp: 6, stompable: true, blastable: true },
};

export const ENEMY_KEY_BY_TILE = {
  [TILES.ENEMY_WALKER]: 'walker',
  [TILES.ENEMY_EDGE]: 'edge',
  [TILES.ENEMY_HOPPER]: 'hopper',
  [TILES.ENEMY_FLYER]: 'flyer',
  [TILES.ENEMY_CHASER]: 'chaser',
  [TILES.ENEMY_TURRET]: 'turret',
  [TILES.ENEMY_BOSS]: 'boss',
};

export const SPRITE_GROUPS = [
  {
    title: 'Hero (Auto-Animated)',
    items: [
      { key: 'hero_idle', name: 'Hero Idle', onionBase: null },
      { key: 'hero_run', name: 'Hero Run 1', onionBase: 'hero_idle' },
      { key: 'hero_run2', name: 'Hero Run 2', onionBase: 'hero_run' },
      { key: 'hero_jump', name: 'Hero Jump', onionBase: 'hero_idle' },
      { key: 'hero_shoot', name: 'Hero Shoot', onionBase: 'hero_idle' },
    ],
  },
  {
    title: 'Enemies & Bosses',
    items: [
      { key: 'enemy_walker', name: 'Walker' },
      { key: 'enemy_edge', name: 'Shell Patrol' },
      { key: 'enemy_hopper', name: 'Hopper' },
      { key: 'enemy_flyer', name: 'Metroid Flyer' },
      { key: 'enemy_chaser', name: 'Swoop Chaser' },
      { key: 'enemy_turret', name: 'Plasma Turret' },
      { key: 'enemy_boss', name: 'Arena Boss' },
    ],
  },
  {
    title: 'Blocks & Contraptions',
    items: [
      { key: 'grass', name: 'Grass' },
      { key: 'dirt', name: 'Earth' },
      { key: 'brick', name: 'Brick' },
      { key: 'stone', name: 'Alien Stone' },
      { key: 'question', name: '? Block' },
      { key: 'cracked', name: 'Cracked' },
      { key: 'crumble', name: 'Crumble' },
      { key: 'platform', name: 'One-Way' },
      { key: 'moving_platform', name: 'Moving Plat' },
      { key: 'switch_off', name: 'Switch' },
      { key: 'locked_door', name: 'Blast Gate' },
      { key: 'key_door', name: 'Key Door' },
      { key: 'ladder', name: 'Ladder' },
      { key: 'ice', name: 'Ice' },
      { key: 'spring', name: 'Spring' },
      { key: 'spike', name: 'Spikes' },
      { key: 'lava', name: 'Lava' },
    ],
  },
  {
    title: 'Rooms, Pickups & Upgrades',
    items: [
      { key: 'warp_door', name: 'Warp Door' },
      { key: 'sign', name: 'Signpost' },
      { key: 'key', name: 'Gold Key' },
      { key: 'coin', name: 'Coin' },
      { key: 'goal', name: 'Goal Portal' },
      { key: 'checkpoint', name: 'Save Beacon' },
      { key: 'heart', name: 'Heart' },
      { key: 'power_blaster', name: 'Arm Cannon' },
      { key: 'power_doublejump', name: 'Jump Boots' },
      { key: 'power_dash', name: 'Dash Core' },
      { key: 'power_cape', name: 'Cape Feather' },
    ],
  },
];

export const WORLD_THEMES = {
  overworld: {
    id: 'overworld',
    name: 'Overworld',
    swatch: '#4b9ae6',
    skyTop: '#2e6ec8',
    skyBottom: '#7dc0f7',
    hillFar: '#3d7c66',
    hillNear: '#2b6149',
    stars: false,
    clouds: true,
  },
  crateria: {
    id: 'crateria',
    name: 'Crateria',
    swatch: '#1c3b52',
    skyTop: '#0b1624',
    skyBottom: '#1c3a50',
    hillFar: '#162d3d',
    hillNear: '#10202e',
    stars: true,
    clouds: false,
  },
  cavern: {
    id: 'cavern',
    name: 'Cavern',
    swatch: '#2a2232',
    skyTop: '#12101a',
    skyBottom: '#221d30',
    hillFar: '#1b1826',
    hillNear: '#14111d',
    stars: false,
    clouds: false,
  },
  castle: {
    id: 'castle',
    name: 'Volcano',
    swatch: '#5e2320',
    skyTop: '#1c0b0c',
    skyBottom: '#4b1a19',
    hillFar: '#331214',
    hillNear: '#240c0f',
    stars: false,
    clouds: false,
  },
};

export const VALID_TILE_IDS = new Set(Object.values(TILES));

export const PHYSICS_PRESETS = [
  {
    id: 'mario_metroid',
    name: 'Mario × Metroid',
    desc: 'Crisp Mario jump + stomp with Metroid blaster ready to unlock.',
    physics: {
      runSpeed: 155,
      jumpPower: 354,
      gravity: 980,
      airControl: 85,
      maxHp: 3,
      stomp: true,
      blaster: false,
      doubleJump: false,
      wallJump: true,
      airDash: false,
      cape: false,
    },
  },
  {
    id: 'classic_mario',
    name: 'Classic SNES Mario',
    desc: 'Snappy ground run, classic stomps, and SNES Cape Feather ready to fly!',
    physics: {
      runSpeed: 165,
      jumpPower: 355,
      gravity: 1060,
      airControl: 80,
      maxHp: 3,
      stomp: true,
      blaster: false,
      doubleJump: false,
      wallJump: false,
      airDash: false,
      cape: true,
    },
  },
  {
    id: 'super_metroid',
    name: 'Super Metroid',
    desc: 'Floatier high leaps, Arm Cannon online, and wall kicks.',
    physics: {
      runSpeed: 150,
      jumpPower: 355,
      gravity: 820,
      airControl: 90,
      maxHp: 5,
      stomp: false,
      blaster: true,
      doubleJump: true,
      wallJump: true,
      airDash: false,
      cape: false,
    },
  },
  {
    id: 'speedrunner',
    name: 'Hyper Runner',
    desc: 'Fast movement, Cape Flight, double jump, wall jump, and air dash unlocked!',
    physics: {
      runSpeed: 205,
      jumpPower: 375,
      gravity: 1060,
      airControl: 100,
      maxHp: 4,
      stomp: true,
      blaster: true,
      doubleJump: true,
      wallJump: true,
      airDash: true,
      cape: true,
    },
  },
];

export const COLOR_PALETTES = {
  nes: [
    '#0f1117', '#424756', '#8d95a6', '#f4f1ea',
    '#b81d24', '#e84138', '#ff8c42', '#ffd23f',
    '#226f41', '#38a852', '#7be05a', '#268b8c',
    '#1d4e9e', '#3c8ce7', '#73c8ff', '#a85d34',
    '#d98b54', '#f7c59f', '#6b3b28', '#9a4f78',
    '#d95b96', '#ff9ec7', '#543864', '#8e62b5',
  ],
  snes: [
    '#141013', '#3b2d38', '#736572', '#ede5dc',
    '#8f1d2c', '#d63447', '#f57b51', '#f6c90e',
    '#1e6248', '#2da46e', '#8ce06c', '#1c7c8c',
    '#204999', '#3f84e5', '#7fd4ff', '#6e3f28',
    '#b36a3c', '#f2bd8b', '#4d2b3b', '#9c3f6b',
    '#e36397', '#ffc2d9', '#3f3063', '#7f6bc4',
  ],
};
