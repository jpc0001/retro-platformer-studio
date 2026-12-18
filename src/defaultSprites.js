import { TILE_SIZE } from './constants.js';

/**
 * Helper to turn 16 compact ASCII rows + palette map into a 16x16 array of hex strings or null.
 */
function parsePixelArt(rows, palette) {
  const grid = [];
  for (let y = 0; y < TILE_SIZE; y++) {
    const line = rows[y] || '................';
    const row = [];
    for (let x = 0; x < TILE_SIZE; x++) {
      const ch = line[x] || '.';
      row.push(palette[ch] || null);
    }
    grid.push(row);
  }
  return grid;
}

export function createDefaultSprites() {
  return {
    // Hero: Retro NES/SNES Visor Adventurer (Mario cap + Samus visor vibe!)
    hero_idle: parsePixelArt([
      '....rrrrrr......',
      '...rrrrrrrrr....',
      '...rrryyrrrr....',
      '...ktttttttk....',
      '...ktcccccsk....',
      '...ksssssssk....',
      '....rrrrrrr.....',
      '...rryrrryrr....',
      '..rrryrrryrrr...',
      '..ss.rrrrr.ss...',
      '....bbbbbbb.....',
      '....bb...bb.....',
      '...bbb...bbb....',
      '...kkk...kkk....',
      '..kkkk...kkkk...',
      '................',
    ], {
      r: '#e84138', y: '#ffd23f', t: '#268b8c', c: '#73c8ff',
      s: '#f7c59f', b: '#1d4e9e', k: '#1e222e',
    }),

    hero_run: parsePixelArt([
      '.....rrrrrr.....',
      '....rrrrrrrrr...',
      '....rrryyrrrr...',
      '....ktttttttk...',
      '....ktcccccsk...',
      '....ksssssssk...',
      '...rrrrrrrr.....',
      '..rrryrrryrr....',
      '.ss..rrrrr..ss..',
      '.....bbbbb......',
      '...bbbb.bbb.....',
      '..bbb....bbb....',
      '..kkk.....kkk...',
      '.kkkk......kk...',
      '................',
      '................',
    ], {
      r: '#e84138', y: '#ffd23f', t: '#268b8c', c: '#73c8ff',
      s: '#f7c59f', b: '#1d4e9e', k: '#1e222e',
    }),

    hero_jump: parsePixelArt([
      '....rrrrrr..ss..',
      '...rrrrrrrrrss..',
      '...rrryyrrrrr...',
      '...ktttttttk....',
      '...ktcccccsk....',
      '...ksssssssk....',
      '..rrrrrrrrr.....',
      '.ss.ryrrryr.....',
      '....rrrrrrr.....',
      '...bbbbbbbb.....',
      '..bbb....bbb....',
      '..kkk.....kkk...',
      '..kk......kkk...',
      '................',
      '................',
      '................',
    ], {
      r: '#e84138', y: '#ffd23f', t: '#268b8c', c: '#73c8ff',
      s: '#f7c59f', b: '#1d4e9e', k: '#1e222e',
    }),

    // Enemies
    enemy_walker: parsePixelArt([
      '.....bbbbbb.....',
      '...bbbbbbbbbb...',
      '..bbbbddddbbbb..',
      '.bbbddddddddbbb.',
      '.bbdwkddddkwdbb.',
      '.bbdwkddddkwdbb.',
      '.bbbddddddddbbb.',
      '..bbbbbbbbbbbb..',
      '....ssssssss....',
      '...ssssssssss...',
      '...sskkkkkkss...',
      '....ssssssss....',
      '...kkk....kkk...',
      '..kkkk....kkkk..',
      '..kkkk....kkkk..',
      '................',
    ], { b: '#a85d34', d: '#6b3b28', w: '#f4f1ea', k: '#0f1117', s: '#f7c59f' }),

    enemy_edge: parsePixelArt([
      '................',
      '....gggggggg....',
      '..ggllllllllgg..',
      '.ggllggllggllgg.',
      '.gllggggggggllg.',
      'gglgggggggggglgg',
      'gllggwwwwwwggllg',
      'ggggwwwwwwwwgggg',
      'yyyyywwkwwkyyyyy',
      'yyyyywwkwwkyyyyy',
      '.yyyywwwwwwyyyy.',
      '..yyyyyyyyyyyy..',
      '...ooo....ooo...',
      '..oooo....oooo..',
      '..oooo....oooo..',
      '................',
    ], { g: '#226f41', l: '#7be05a', w: '#f4f1ea', k: '#0f1117', y: '#ffd23f', o: '#ff8c42' }),

    enemy_hopper: parsePixelArt([
      '................',
      '..pp........pp..',
      '...pp..pp..pp...',
      '....pppppppp....',
      '...ppmmmmmmpp...',
      '..ppmwkmmkwmpp..',
      '..ppmwkmmkwmpp..',
      '..ppmmmmmmmmpp..',
      '...pppmmmmppp...',
      '....pppppppp....',
      '...pp..pp..pp...',
      '..pp...pp...pp..',
      '.pp....pp....pp.',
      '.kk..........kk.',
      '................',
      '................',
    ], { p: '#9a4f78', m: '#d95b96', w: '#ffd23f', k: '#0f1117' }),

    enemy_flyer: parsePixelArt([
      '....cccccccc....',
      '..ccggggggggcc..',
      '.cggllggggllggc.',
      '.cglrrgllgrrlgc.',
      'cgglrrgllgrrlggc',
      'cggggggrrggggggc',
      'cgggrrgrrgrrgggc',
      '.cggggggggggggc.',
      '..ccggggggggcc..',
      '...c..c..c..c...',
      '..rr..c..c..rr..',
      '..r..rr..rr..r..',
      '.....r....r.....',
      '................',
      '................',
      '................',
    ], { c: '#73c8ff', g: '#38a852', l: '#7be05a', r: '#e84138' }),

    // Terrain & Blocks
    grass: parsePixelArt([
      'llllllllllllllll',
      'lgglgglllgglggll',
      'gggggggggggggggg',
      'gddggdddggddggdg',
      'dddbddddbddddbdd',
      'bbbbdbbbbbbbdbbb',
      'bbdbbbbbbdbbbbbb',
      'bbbbbbdbbbbbbdbb',
      'bbbdbbbbbbbdbbbb',
      'bbbbbdbbbbbbbbbb',
      'bdbbbbbbbdbbbdbb',
      'bbbbdbbbbbbbbbbb',
      'bbbbbbbdbbbdbbbb',
      'bbdbbbbbbbbbbbdb',
      'bbbbbbdbbbbdbbbb',
      'dddddddddddddddd',
    ], { l: '#7be05a', g: '#38a852', d: '#6b3b28', b: '#a85d34' }),

    dirt: parsePixelArt([
      'bbbbbbbbbbbbbbbb',
      'bbdbbbbbbbdbbbbb',
      'bbbbbbdbbbbbbbdb',
      'bbbdbbbbbbbdbbbb',
      'bbbbbbbbdbbbbbbb',
      'bdbbbbbbbbbbbdbb',
      'bbbbbbdbbbbbbbbb',
      'bbbdbbbbbdbbbbbb',
      'bbbbbbbbbbbbdbbb',
      'bbdbbbbbdbbbbbbb',
      'bbbbbbdbbbbbbbdb',
      'bdbbbbbbbbbdbbbb',
      'bbbbdbbbbbbbbbbb',
      'bbbbbbbbdbbbdbbb',
      'bbdbbbbbbbbbbbbb',
      'dddddddddddddddd',
    ], { b: '#a85d34', d: '#6b3b28' }),

    brick: parsePixelArt([
      'kkkkkkkkkkkkkkkk',
      'llllllkllllllllk',
      'lbbbbbkbbbbbbbbk',
      'lbbbbbkbbbbbbbbk',
      'kkkkkkkkkkkkkkkk',
      'lllkllllllllkllk',
      'bbbkbbbbbbbbkbbk',
      'bbbkbbbbbbbbkbbk',
      'kkkkkkkkkkkkkkkk',
      'llllllkllllllllk',
      'lbbbbbkbbbbbbbbk',
      'lbbbbbkbbbbbbbbk',
      'kkkkkkkkkkkkkkkk',
      'lllkllllllllkllk',
      'bbbkbbbbbbbbkbbk',
      'kkkkkkkkkkkkkkkk',
    ], { k: '#3d1e14', l: '#d98b54', b: '#b84a27' }),

    stone: parsePixelArt([
      'dddddddddddddddd',
      'dlllllllllllllld',
      'dlssssssssssssdd',
      'dlssmmssssmmssdd',
      'dlssmmssssmmssdd',
      'dlssssssssssssdd',
      'dlssddddddddssdd',
      'dlssdssssssdssdd',
      'dlssdssssssdssdd',
      'dlssddddddddssdd',
      'dlssssssssssssdd',
      'dlssmmssssmmssdd',
      'dlssmmssssmmssdd',
      'dlssssssssssssdd',
      'dmmmmmmmmmmmmmdd',
      'dddddddddddddddd',
    ], { d: '#1f2938', m: '#36465d', s: '#4c627e', l: '#708aa8' }),

    question: parsePixelArt([
      'kkkkkkkkkkkkkkkk',
      'kyyyyyyyyyyyyyyk',
      'kkoooooooooooook',
      'kkooyyyyyyyyookk',
      'kkooyykkkkyyookk',
      'kkooyykwwkyyookk',
      'kkooyykkwwyyookk',
      'kkooyyyywwyyookk',
      'kkooyyywwkyyookk',
      'kkooyyywwkyyookk',
      'kkooyyyyyyyyookk',
      'kkooyyywwyyyookk',
      'kkooyyywwyyyookk',
      'kkoooooooooooook',
      'kddddddddddddddk',
      'kkkkkkkkkkkkkkkk',
    ], { k: '#3b200c', y: '#ffd23f', o: '#e6a825', d: '#b36a1e', w: '#fff8db' }),

    question_used: parsePixelArt([
      'kkkkkkkkkkkkkkkk',
      'kmmmmmmmmmmmmmmk',
      'kmddddddddddddmk',
      'kmdkddddddddkdmk',
      'kmddddddddddddmk',
      'kmddddddddddddmk',
      'kmddddddddddddmk',
      'kmddddddddddddmk',
      'kmddddddddddddmk',
      'kmddddddddddddmk',
      'kmddddddddddddmk',
      'kmddddddddddddmk',
      'kmdkddddddddkdmk',
      'kmddddddddddddmk',
      'kmmmmmmmmmmmmmmk',
      'kkkkkkkkkkkkkkkk',
    ], { k: '#241b15', m: '#6e5849', d: '#4f3e34' }),

    cracked: parsePixelArt([
      'kkkkkkkkkkkkkkkk',
      'kllklllllllllllk',
      'klskssskssssssdk',
      'klssksssksssssdk',
      'klssskksssssssdk',
      'klssssskksssssdk',
      'klssskksskksssdk',
      'klssksssssskksdk',
      'klskssskksssssdk',
      'klssssskssskssdk',
      'klssssksssskssdk',
      'klsssksssssskskk',
      'klssskssssssskdk',
      'klssssssssssssdk',
      'kddddddddddddddk',
      'kkkkkkkkkkkkkkkk',
    ], { k: '#161b26', l: '#8ea2b8', s: '#5c6e85', d: '#3c495c' }),

    platform: parsePixelArt([
      'llllllllllllllll',
      'gggggggggggggggg',
      'bbbbbbbbbbbbbbbb',
      'bddbbddbbddbbddb',
      'kkkkkkkkkkkkkkkk',
      '..kk........kk..',
      '..kk........kk..',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
    ], { l: '#f2bd8b', g: '#d98b54', b: '#a85d34', d: '#6b3b28', k: '#2c1910' }),

    ladder: parsePixelArt([
      '..kk........kk..',
      '..bb........bb..',
      '..bbllllllllbb..',
      '..bbbbbbbbbbbb..',
      '..bb........bb..',
      '..bb........bb..',
      '..bbllllllllbb..',
      '..bbbbbbbbbbbb..',
      '..bb........bb..',
      '..bb........bb..',
      '..bbllllllllbb..',
      '..bbbbbbbbbbbb..',
      '..bb........bb..',
      '..bb........bb..',
      '..bbllllllllbb..',
      '..kk........kk..',
    ], { k: '#3d2214', b: '#a85d34', l: '#e6a825' }),

    ice: parsePixelArt([
      'wwwwwwwwwwwwwwww',
      'wccccccccccccccw',
      'wccwwccccccwwccw',
      'wcwwccccccwwcccw',
      'wcccccccccwccccw',
      'wccbbbbbbbbbbccw',
      'wccbbccbbbbbbccw',
      'wccbbcbbbbbbbccw',
      'wccbbbbbbbccbccw',
      'wccbbbbbbccbbccw',
      'wccbbbbbbbbbbccw',
      'wccccccccccccccw',
      'wbbbbbbbbbbbbbbw',
      'wbbwwbbbbbbwwbbw',
      'wbbbbbbbbbbbbbbw',
      'dddddddddddddddd',
    ], { w: '#e8f8ff', c: '#7fd4ff', b: '#3c8ce7', d: '#1d4e9e' }),

    spring: parsePixelArt([
      '................',
      '................',
      '................',
      '................',
      '................',
      '.rrrrrrrrrrrrrr.',
      '.yyyyyyyyyyyyyy.',
      '..kk........kk..',
      '...kkkkkkkkkk...',
      '....kk....kk....',
      '...kkkkkkkkkk...',
      '....kk....kk....',
      '..kkkkkkkkkkkk..',
      '.ssssssssssssss.',
      '.dddddddddddddd.',
      'kkkkkkkkkkkkkkkk',
    ], { r: '#e84138', y: '#ffd23f', k: '#222834', s: '#8d95a6', d: '#424756' }),

    spike: parsePixelArt([
      '................',
      '................',
      '................',
      '................',
      '................',
      '...w........w...',
      '...w........w...',
      '..wsw......wsw..',
      '..wsw......wsw..',
      '.wssdw....wssdw.',
      '.wssdw....wssdw.',
      '.wssdw....wssdw.',
      'wssssdw..wssssdw',
      'wssssdw..wssssdw',
      'dddddddddddddddd',
      'kkkkkkkkkkkkkkkk',
    ], { w: '#f4f1ea', s: '#9da6b8', d: '#525b6e', k: '#1a1e28' }),

    lava: parsePixelArt([
      '................',
      '..yy......yy....',
      '.yooy....yooy...',
      'yooryy..yooryy..',
      'oorrooyyoorrooyy',
      'rrrrrrrrrrrrrrrr',
      'rroorrrrrroorrrr',
      'rrrrrrrryyrrrrrr',
      'rrddrrrrrroorrrr',
      'rrrrrrrrrrrrrrrr',
      'rrrroorrrrrrddrr',
      'rrrrrryyrrrrrrrr',
      'ddrrrrrrrrrrddrr',
      'rrrrrrrrrrrrrrrr',
      'dddddddddddddddd',
      'dddddddddddddddd',
    ], { y: '#ffd23f', o: '#ff8c42', r: '#e84138', d: '#8f1d2c' }),

    // Pickups & Objects
    spawn: parsePixelArt([
      '................',
      '......gggg......',
      '.....gggggg.....',
      '....ggwwwwgg....',
      '....ggwggwgg....',
      '....ggwwwwgg....',
      '.....gggggg.....',
      '.......gg.......',
      '......gggg......',
      '.....gg..gg.....',
      '....gg....gg....',
      '................',
      '..gggggggggggg..',
      '.gllllllllllllg.',
      '.gggggggggggggg.',
      '................',
    ], { g: '#2ca36c', l: '#7be05a', w: '#f4f1ea' }),

    goal: parsePixelArt([
      '....cccccccc....',
      '..ccwwwwwwwwcc..',
      '.cwwyyyyyyyywwc.',
      '.cwyccccccccywc.',
      'cwyccwwwwwwccywc',
      'cwycwyyyyyywcywc',
      'cwycwyccccywcywc',
      'cwycwycwwcywcywc',
      'cwycwycwwcywcywc',
      'cwycwyccccywcywc',
      'cwycwyyyyyywcywc',
      'cwyccwwwwwwccywc',
      '.cwyccccccccywc.',
      '.cwwyyyyyyyywwc.',
      '..dddddddddddd..',
      '.dddddddddddddd.',
    ], { c: '#3c8ce7', w: '#73c8ff', y: '#ffd23f', d: '#424756' }),

    coin: parsePixelArt([
      '................',
      '.....yyyyyy.....',
      '....ywwwwyyy....',
      '...ywwyyyyooy...',
      '...ywyyooyyoy...',
      '...ywyyoyyyoy...',
      '...ywyyoyyyoy...',
      '...ywyyoyyyoy...',
      '...ywyyoyyyoy...',
      '...ywyyoyyyoy...',
      '...ywyyooyyoy...',
      '...yyyyyyyoo....',
      '....yyoooooy....',
      '.....oooooo.....',
      '................',
      '................',
    ], { y: '#ffd23f', w: '#fff9d6', o: '#d98b1c' }),

    checkpoint: parsePixelArt([
      '.......ss.......',
      '......swws......',
      '.....swrrws.....',
      '....swrrrrws....',
      '....swrrrrws....',
      '.....swrrws.....',
      '......swws......',
      '.......ss.......',
      '.......ss.......',
      '.......ss.......',
      '.......ss.......',
      '.......ss.......',
      '......ssss......',
      '....ssssssss....',
      '...dddddddddd...',
      '................',
    ], { s: '#8d95a6', d: '#424756', w: '#f4f1ea', r: '#e84138' }),

    heart: parsePixelArt([
      '................',
      '................',
      '...rrr....rrr...',
      '..rwwwr..rrrrr..',
      '.rwwrrrrrrrrrrr.',
      '.rwrrrrrrrrrrrr.',
      '.rrrrrrrrrrrrrr.',
      '.rrrrrrrrrrrrdr.',
      '..rrrrrrrrrrdr..',
      '...rrrrrrrrdr...',
      '....rrrrrrdr....',
      '.....rrrrdr.....',
      '......rrdr......',
      '.......dd.......',
      '................',
      '................',
    ], { r: '#e84138', w: '#ffb3b0', d: '#8f1d2c' }),

    power_blaster: parsePixelArt([
      '................',
      '.....cccccc.....',
      '....cwwwwwwc....',
      '...cwccccccwc...',
      '...cwcrrrrccw...',
      '..ttttrrrryyy...',
      '..tttttttttyyy..',
      '..tttcccccctyy..',
      '..tttttttttyyy..',
      '..ttttrrrryyy...',
      '....dddddddd....',
      '....dssssssd....',
      '...ddssssssdd...',
      '..dddddddddddd..',
      '..kkkkkkkkkkkk..',
      '................',
    ], { c: '#73c8ff', w: '#f4f1ea', r: '#e84138', y: '#ffd23f', t: '#268b8c', s: '#8d95a6', d: '#424756', k: '#141720' }),

    power_doublejump: parsePixelArt([
      '................',
      '.......yy.......',
      '......yyyy......',
      '.....yywwyy.....',
      '....yy.yy.yy....',
      '.......yy.......',
      '....gggggggg....',
      '...ggllllllgg...',
      '...ggllllllgg...',
      '...gggggggggg...',
      '..gggggggggggg..',
      '..wwggggggggww..',
      '...dddddddddd...',
      '..dddddddddddd..',
      '..kkkkkkkkkkkk..',
      '................',
    ], { y: '#ffd23f', w: '#f4f1ea', g: '#2ca36c', l: '#7be05a', d: '#424756', k: '#141720' }),

    power_dash: parsePixelArt([
      '................',
      '......yyyyyy....',
      '.....yyyyyy.....',
      '....yyywwy......',
      '...yyywwyy......',
      '..yyyyyyyyyy....',
      '....yyyyyyy.....',
      '.....yyyww......',
      '....yyyww.......',
      '...yyyyy........',
      '...yyyy.........',
      '....dddddddd....',
      '...ddssssssdd...',
      '..dddddddddddd..',
      '..kkkkkkkkkkkk..',
      '................',
    ], { y: '#ff8c42', w: '#fff4a3', s: '#8d95a6', d: '#424756', k: '#141720' }),
  };
}

/**
 * Maintains cached 16x16 offscreen canvases for every sprite key so 60 FPS rendering is instant.
 */
export class SpriteRenderer {
  constructor(sprites) {
    this.canvases = new Map();
    this.rebuildAll(sprites);
  }

  rebuildAll(sprites) {
    this.canvases.clear();
    for (const [key, grid] of Object.entries(sprites)) {
      this.updateSprite(key, grid);
    }
  }

  updateSprite(key, grid) {
    let canvas = this.canvases.get(key);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = TILE_SIZE;
      canvas.height = TILE_SIZE;
      this.canvases.set(key, canvas);
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    if (!Array.isArray(grid)) return canvas;
    for (let y = 0; y < TILE_SIZE; y++) {
      const row = grid[y];
      if (!Array.isArray(row)) continue;
      for (let x = 0; x < TILE_SIZE; x++) {
        const color = row[x];
        if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) {
          ctx.fillStyle = color;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    return canvas;
  }

  getCanvas(key) {
    return this.canvases.get(key) || null;
  }
}
