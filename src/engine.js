import {
  DEFAULT_ENEMY_CONFIG,
  ENEMY_KEY_BY_TILE,
  ENEMY_TILE_IDS,
  TILE_SIZE,
  TILES,
  SOLID_TILES,
  ONEWAY_TILES,
  HAZARD_TILES,
  CLIMB_TILES,
  WORLD_THEMES,
} from './constants.js';

/**
 * Shared retro parallax background renderer used by both the Editor and Live Engine.
 */
export function drawWorldBackground(ctx, themeId, camX, viewW, viewH, time = 0) {
  const theme = WORLD_THEMES[themeId] || WORLD_THEMES.overworld;
  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, theme.skyTop);
  grad.addColorStop(1, theme.skyBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);

  if (theme.stars) {
    ctx.fillStyle = 'rgba(235, 246, 255, 0.72)';
    for (let i = 0; i < 42; i++) {
      const sx = ((i * 197 - camX * 0.08) % (viewW + 40) + (viewW + 40)) % (viewW + 40) - 20;
      const sy = (i * 73) % Math.max(120, Math.floor(viewH * 0.65));
      const twinkle = Math.sin(time * 2.5 + i) > 0.3 ? 3 : 2;
      ctx.fillRect(Math.floor(sx), Math.floor(sy), twinkle, twinkle);
    }
  }

  if (theme.clouds) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    for (let i = 0; i < 8; i++) {
      const cx = ((i * 220 - camX * 0.14 + time * 6) % (viewW + 180) + (viewW + 180)) % (viewW + 180) - 90;
      const cy = 40 + (i % 3) * 44;
      ctx.fillRect(Math.floor(cx), cy, 68, 18);
      ctx.fillRect(Math.floor(cx) + 14, cy - 12, 40, 14);
    }
  }

  ctx.fillStyle = theme.hillFar;
  const farSpan = 260;
  const farOffset = -((camX * 0.18) % farSpan);
  for (let x = farOffset - farSpan; x < viewW + farSpan; x += farSpan) {
    ctx.beginPath();
    ctx.moveTo(x, viewH);
    ctx.lineTo(x + 70, viewH - 130);
    ctx.lineTo(x + 150, viewH - 95);
    ctx.lineTo(x + 215, viewH - 155);
    ctx.lineTo(x + farSpan, viewH);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = theme.hillNear;
  const nearSpan = 200;
  const nearOffset = -((camX * 0.34) % nearSpan);
  for (let x = nearOffset - nearSpan; x < viewW + nearSpan; x += nearSpan) {
    ctx.beginPath();
    ctx.moveTo(x, viewH);
    ctx.lineTo(x + 55, viewH - 78);
    ctx.lineTo(x + 135, viewH - 64);
    ctx.lineTo(x + nearSpan, viewH);
    ctx.closePath();
    ctx.fill();
  }
}

const DEATH_MESSAGES = {
  pit: {
    title: 'FELL INTO THE ABYSS!',
    subtitle: 'Watch that last step...',
    accent: '#73c8ff',
    particle: '#73c8ff',
  },
  lava: {
    title: 'MELTED IN MAGMA!',
    subtitle: 'Too hot to handle!',
    accent: '#ff8c42',
    particle: '#ff8c42',
  },
  spikes: {
    title: 'SPIKED!',
    subtitle: 'Sharp landing — watch your step!',
    accent: '#ff5d73',
    particle: '#ff5d73',
  },
  boss: {
    title: 'DEFEATED BY THE BOSS!',
    subtitle: 'Study its pattern and strike back!',
    accent: '#ff4d6d',
    particle: '#ffd23f',
  },
  plasma: {
    title: 'ZAPPED BY PLASMA!',
    subtitle: 'Dodge those turret shots!',
    accent: '#ffd23f',
    particle: '#ffd23f',
  },
  enemy: {
    title: "KO'D!",
    subtitle: 'Jump on top or blast them first!',
    accent: '#ff5d73',
    particle: '#e84138',
  },
};

export class PlatformerEngine {
  constructor({ spriteRenderer, audio, onWin, onPickup, onAbilityChange, onHaptic }) {
    this.spriteRenderer = spriteRenderer;
    this.audio = audio;
    this.onWin = onWin || (() => {});
    this.onPickup = onPickup || (() => {});
    this.onAbilityChange = onAbilityChange || (() => {});
    this.onHaptic = onHaptic || (() => {});

    this.running = false;
    this.won = false;
    this.project = null;

    // Multi-room runtime states
    this.roomStates = [];
    this.currentRoomIndex = 0;

    // Active room shortcuts
    this.grid = [];
    this.cols = 0;
    this.rows = 0;
    this.theme = 'overworld';
    this.roomName = '';
    this.contraptions = { wires: [], platforms: {}, signs: {}, warps: {} };
    this.usedQuestions = new Set();
    this.bumpedBlocks = new Map();
    this.springAnim = new Map();
    this.crumbleStates = new Map(); // "c,r" -> { state: 'shaking'|'broken', timer }
    this.activatedSwitches = new Set();
    this.wiredTargets = new Set(); // targets that require a switch
    this.movingPlatforms = [];
    this.enemies = [];

    this.player = null;
    this.spawnPos = { x: 32, y: 160 };
    this.activeCheckpoint = null; // { roomIndex, c, r, x, y }

    this.projectiles = [];
    this.enemyProjectiles = [];
    this.particles = [];
    this.ghostTrail = [];
    this.ghostTimer = 0;

    this.coins = 0;
    this.totalCoins = 0;
    this.keys = 0;
    this.elapsed = 0;
    this.time = 0;
    this.activeSign = null;
    this.warpFlashTimer = 0;
    this.deathCutscene = null;
    this.respawnFadeTimer = 0;

    this.camX = 0;
    this.camY = 0;
    this.shakeTimer = 0;
    this.shakeMag = 0;

    this.input = {
      left: false,
      right: false,
      up: false,
      upPressed: false,
      down: false,
      downPressed: false,
      jump: false,
      jumpPressed: false,
      shoot: false,
      shootPressed: false,
      dash: false,
      dashPressed: false,
      spin: false,
      spinPressed: false,
    };
  }

  getEnemySpec(tileId) {
    const key = ENEMY_KEY_BY_TILE[tileId] || 'walker';
    const def = DEFAULT_ENEMY_CONFIG[key] || DEFAULT_ENEMY_CONFIG.walker;
    const custom = this.project?.enemyConfig?.[key] || {};
    return {
      key,
      speed: custom.speed ?? def.speed,
      hp: custom.hp ?? def.hp,
      stompable: custom.stompable ?? def.stompable,
      blastable: custom.blastable ?? def.blastable,
    };
  }

  buildRoomState(roomDef) {
    const cols = roomDef.cols || roomDef.grid[0].length;
    const rows = roomDef.rows || roomDef.grid.length;
    const grid = roomDef.grid.map((row) => row.slice());
    const contraptions = roomDef.contraptions || { wires: [], platforms: {}, signs: {}, warps: {} };

    const wiredTargets = new Set((contraptions.wires || []).map((w) => w.to));
    const enemies = [];
    const movingPlatforms = [];
    let spawnPos = { x: 2 * TILE_SIZE, y: Math.max(0, (rows - 4) * TILE_SIZE) };
    let coinCount = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const t = grid[r][c];
        const key = `${c},${r}`;
        if (t === TILES.SPAWN) {
          spawnPos = { x: c * TILE_SIZE + 2, y: r * TILE_SIZE + 2 };
          grid[r][c] = TILES.EMPTY;
        } else if (t === TILES.COIN || t === TILES.QUESTION) {
          coinCount++;
        } else if (t === TILES.MOVING_PLATFORM) {
          const cfg = contraptions.platforms?.[key];
          const endC = cfg ? cfg.endC : Math.min(cols - 3, c + 5);
          const endR = cfg ? cfg.endR : r;
          const speed = cfg ? cfg.speed : 48;
          movingPlatforms.push({
            key,
            startX: c * TILE_SIZE,
            startY: r * TILE_SIZE,
            endX: endC * TILE_SIZE,
            endY: endR * TILE_SIZE,
            x: c * TILE_SIZE,
            y: r * TILE_SIZE,
            dx: 0,
            dy: 0,
            w: TILE_SIZE * 2,
            h: 8,
            speed,
            progress: 0,
            dir: 1,
            powered: !wiredTargets.has(key),
          });
          grid[r][c] = TILES.EMPTY;
        } else if (ENEMY_TILE_IDS.has(t)) {
          enemies.push(this.createEnemy(t, c * TILE_SIZE, r * TILE_SIZE));
          grid[r][c] = TILES.EMPTY;
        }
      }
    }

    return {
      name: roomDef.name || 'Room',
      theme: roomDef.theme || 'overworld',
      cols,
      rows,
      grid,
      contraptions,
      wiredTargets,
      usedQuestions: new Set(),
      bumpedBlocks: new Map(),
      springAnim: new Map(),
      crumbleStates: new Map(),
      activatedSwitches: new Set(),
      movingPlatforms,
      enemies,
      spawnPos,
      coinCount,
    };
  }

  bindActiveRoom(index) {
    const state = this.roomStates[index] || this.roomStates[0];
    this.currentRoomIndex = index;
    this.roomName = state.name;
    this.theme = state.theme;
    this.cols = state.cols;
    this.rows = state.rows;
    this.grid = state.grid;
    this.contraptions = state.contraptions;
    this.wiredTargets = state.wiredTargets;
    this.usedQuestions = state.usedQuestions;
    this.bumpedBlocks = state.bumpedBlocks;
    this.springAnim = state.springAnim;
    this.crumbleStates = state.crumbleStates;
    this.activatedSwitches = state.activatedSwitches;
    this.movingPlatforms = state.movingPlatforms;
    this.enemies = state.enemies;
    this.spawnPos = state.spawnPos;
  }

  start(project, startRoomIndex = null) {
    this.project = project;
    const rooms = Array.isArray(project.rooms) && project.rooms.length > 0
      ? project.rooms
      : [{
          name: '1: Main Room',
          theme: project.theme || 'overworld',
          cols: project.cols,
          rows: project.rows,
          grid: project.grid,
          contraptions: project.contraptions || { wires: [], platforms: {}, signs: {}, warps: {} },
        }];

    this.roomStates = rooms.map((rm) => this.buildRoomState(rm));
    this.totalCoins = this.roomStates.reduce((acc, s) => acc + s.coinCount, 0);

    const initialRoom = startRoomIndex !== null
      ? Math.max(0, Math.min(this.roomStates.length - 1, startRoomIndex))
      : Math.max(0, Math.min(this.roomStates.length - 1, project.activeRoomIndex || 0));

    this.bindActiveRoom(initialRoom);

    this.projectiles = [];
    this.enemyProjectiles = [];
    this.particles = [];
    this.ghostTrail = [];
    this.ghostTimer = 0;
    this.coins = 0;
    this.keys = 0;
    this.elapsed = 0;
    this.won = false;
    this.running = true;
    this.activeCheckpoint = null;
    this.activeSign = null;
    this.warpFlashTimer = 0;
    this.deathCutscene = null;
    this.respawnFadeTimer = 0;
    this.shakeTimer = 0;
    this.shakeMag = 0;
    this.clearInputs();

    const p = project.physics;
    this.player = {
      x: this.spawnPos.x,
      y: this.spawnPos.y,
      w: 12,
      h: 14,
      vx: 0,
      vy: 0,
      prevVy: 0,
      facing: 1,
      onGround: false,
      onIce: false,
      onLadder: false,
      ridingPlatform: null,
      ladderCooldown: 0,
      dropThroughTimer: 0,
      wallDir: 0,
      wallCoyoteDir: 0,
      wallCoyoteTimer: 0,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      jumpCuttable: false,
      airJumpsLeft: p.doubleJump ? 1 : 0,
      dashTimer: 0,
      dashCooldown: 0,
      capeCharge: 0,
      capeChargeGrace: 0,
      capeFlying: false,
      capeGliding: false,
      capeFlightEnergy: 1,
      capeSwoopCooldown: 0,
      capeSpinTimer: 0,
      capeSpinCooldown: 0,
      capePrevBackHeld: false,
      shootCooldown: 0,
      shootAnimTimer: 0,
      warpCooldown: 0.4,
      invulnTimer: 0,
      stompGraceTimer: 0,
      hp: p.maxHp,
      maxHp: p.maxHp,
      runAnim: 0,
      squashX: 1,
      squashY: 1,
      abilities: {
        stomp: !!p.stomp,
        blaster: !!p.blaster,
        doubleJump: !!p.doubleJump,
        wallJump: !!p.wallJump,
        airDash: !!p.airDash,
        cape: !!p.cape,
      },
    };

    this.camX = Math.max(0, this.player.x - 160);
    this.camY = Math.max(0, this.player.y - 120);
    this.snapCameraOnNextRender = true;
    this.onAbilityChange(this.player.abilities, false);
  }

  stop() {
    this.running = false;
  }

  getGhostTrail() {
    return this.ghostTrail;
  }

  clearGhostTrail() {
    this.ghostTrail = [];
  }

  createEnemy(type, x, y) {
    const spec = this.getEnemySpec(type);
    const isBoss = type === TILES.ENEMY_BOSS;
    const w = isBoss ? 26 : 14;
    const h = isBoss ? 26 : 14;
    const startX = isBoss ? x - 5 : x + 1;
    const startY = isBoss ? y - 10 : y + 2;
    const dir = type === TILES.ENEMY_FLYER ? 1 : -1;

    return {
      type,
      x: startX,
      y: startY,
      startX,
      startY,
      w,
      h,
      vx: spec.speed * dir,
      vy: 0,
      speed: spec.speed,
      onGround: false,
      activated: false,
      hp: spec.hp,
      maxHp: spec.hp,
      stompable: spec.stompable,
      blastable: spec.blastable,
      isBoss,
      hopTimer: isBoss ? 1.8 : 0.7 + Math.random() * 0.6,
      fireTimer: isBoss ? 2.2 : 1.4 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      hurtTimer: 0,
      alive: true,
    };
  }

  setKey(action, isDown) {
    if (action === 'jump') {
      if (isDown && !this.input.jump) this.input.jumpPressed = true;
      this.input.jump = isDown;
    } else if (action === 'up') {
      if (isDown && !this.input.up) this.input.upPressed = true;
      this.input.up = isDown;
    } else if (action === 'down') {
      if (isDown && !this.input.down) this.input.downPressed = true;
      this.input.down = isDown;
    } else if (action === 'shoot') {
      if (isDown && !this.input.shoot) this.input.shootPressed = true;
      this.input.shoot = isDown;
    } else if (action === 'dash') {
      if (isDown && !this.input.dash) this.input.dashPressed = true;
      this.input.dash = isDown;
    } else if (action === 'spin') {
      if (isDown && !this.input.spin) this.input.spinPressed = true;
      this.input.spin = isDown;
    } else if (action in this.input) {
      this.input[action] = isDown;
    }
  }

  clearInputs() {
    for (const k of Object.keys(this.input)) this.input[k] = false;
  }

  sfx(name) {
    this.audio.play(name, this.project?.sounds);
  }

  triggerShake(mag = 4, dur = 0.14) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTimer = Math.max(this.shakeTimer, dur);
  }

  spawnParticles(x, y, color, count = 8, speed = 80, gravity = 320, size = 3) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        life: 0.25 + Math.random() * 0.3,
        maxLife: 0.55,
        color,
        gravity,
        size,
      });
    }
  }

  tileAt(c, r) {
    if (c < 0 || c >= this.cols) return TILES.STONE;
    if (r < 0) return TILES.EMPTY;
    if (r >= this.rows) return TILES.EMPTY;
    return this.grid[r][c];
  }

  isSolidTileAt(c, r) {
    const t = this.tileAt(c, r);
    if (t === TILES.LOCKED_DOOR || t === TILES.KEY_DOOR) return true;
    if (t === TILES.CRUMBLE) {
      const st = this.crumbleStates.get(`${c},${r}`);
      if (st && st.state === 'broken') return false;
      return true;
    }
    return SOLID_TILES.has(t);
  }

  update(dt) {
    if (!this.running || !this.player) return;
    this.time += dt;

    if (this.warpFlashTimer > 0) this.warpFlashTimer = Math.max(0, this.warpFlashTimer - dt);
    if (this.respawnFadeTimer > 0) this.respawnFadeTimer = Math.max(0, this.respawnFadeTimer - dt);
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) this.shakeMag = 0;
    }

    if (this.deathCutscene) {
      this.updateParticles(dt);
      this.updateDeathCutscene(dt);
      this.consumeEdgeInputs();
      return;
    }

    for (const [k, v] of this.bumpedBlocks.entries()) {
      if (v - dt <= 0) this.bumpedBlocks.delete(k);
      else this.bumpedBlocks.set(k, v - dt);
    }
    for (const [k, v] of this.springAnim.entries()) {
      if (v - dt <= 0) this.springAnim.delete(k);
      else this.springAnim.set(k, v - dt);
    }

    this.updateCrumbleBlocks(dt);
    this.updateMovingPlatforms(dt);
    this.updateParticles(dt);

    if (this.won) {
      this.consumeEdgeInputs();
      return;
    }

    this.elapsed += dt;
    this.updatePlayer(dt);
    this.updateProjectiles(dt);
    this.updateEnemyProjectiles(dt);
    this.updateEnemies(dt);
    this.consumeEdgeInputs();
  }

  consumeEdgeInputs() {
    this.input.jumpPressed = false;
    this.input.upPressed = false;
    this.input.downPressed = false;
    this.input.shootPressed = false;
    this.input.dashPressed = false;
    this.input.spinPressed = false;
  }

  updateCrumbleBlocks(dt) {
    for (const [key, st] of this.crumbleStates.entries()) {
      st.timer -= dt;
      if (st.state === 'shaking' && st.timer <= 0) {
        st.state = 'broken';
        st.timer = 3.5;
        const [c, r] = key.split(',').map(Number);
        this.sfx('break');
        this.spawnParticles(c * TILE_SIZE + 8, r * TILE_SIZE + 8, '#b3896d', 10, 95, 320, 3);
      } else if (st.state === 'broken' && st.timer <= 0) {
        this.crumbleStates.delete(key);
      }
    }
  }

  updateMovingPlatforms(dt) {
    for (const plat of this.movingPlatforms) {
      const prevX = plat.x;
      const prevY = plat.y;
      if (!plat.powered) {
        plat.dx = 0;
        plat.dy = 0;
        continue;
      }
      const dist = Math.hypot(plat.endX - plat.startX, plat.endY - plat.startY);
      if (dist < 1) {
        plat.dx = 0;
        plat.dy = 0;
        continue;
      }
      plat.progress += (plat.speed / dist) * dt * plat.dir;
      if (plat.progress >= 1) {
        plat.progress = 1;
        plat.dir = -1;
      } else if (plat.progress <= 0) {
        plat.progress = 0;
        plat.dir = 1;
      }
      // Smooth cosine ease at endpoints so turnaround feels silky-smooth instead of an abrupt velocity snap
      const eased = 0.5 - 0.5 * Math.cos(plat.progress * Math.PI);
      plat.x = plat.startX + (plat.endX - plat.startX) * eased;
      plat.y = plat.startY + (plat.endY - plat.startY) * eased;
      plat.dx = plat.x - prevX;
      plat.dy = plat.y - prevY;
    }
  }

  activateSwitch(c, r) {
    const key = `${c},${r}`;
    if (this.activatedSwitches.has(key)) return;
    this.activatedSwitches.add(key);
    this.sfx('door');
    this.onHaptic(12);
    this.spawnParticles(c * TILE_SIZE + 8, r * TILE_SIZE + 8, '#7be05a', 12, 95, 140, 3);

    const targets = (this.contraptions.wires || [])
      .filter((w) => w.from === key)
      .map((w) => w.to);

    for (const targetKey of targets) {
      const [tc, tr] = targetKey.split(',').map(Number);
      if (this.tileAt(tc, tr) === TILES.LOCKED_DOOR) {
        this.grid[tr][tc] = TILES.EMPTY;
        this.spawnParticles(tc * TILE_SIZE + 8, tr * TILE_SIZE + 8, '#73c8ff', 10, 100, 140, 3);
      }
      for (const plat of this.movingPlatforms) {
        if (plat.key === targetKey) {
          plat.powered = true;
          this.spawnParticles(plat.x + plat.w / 2, plat.y + 4, '#ffd23f', 10, 90, 100, 2);
        }
      }
    }
  }

  tryOpenKeyDoor(c, r) {
    if (this.tileAt(c, r) !== TILES.KEY_DOOR || this.keys <= 0) return false;
    this.keys--;
    this.sfx('door');
    this.onHaptic([12, 24, 14]);
    this.triggerShake(2.5, 0.1);

    // Open all vertically connected Key Door tiles as one doorframe
    let topR = r;
    while (topR > 0 && this.tileAt(c, topR - 1) === TILES.KEY_DOOR) topR--;
    let rr = topR;
    while (rr < this.rows && this.tileAt(c, rr) === TILES.KEY_DOOR) {
      this.grid[rr][c] = TILES.EMPTY;
      this.spawnParticles(c * TILE_SIZE + 8, rr * TILE_SIZE + 8, '#ffd23f', 12, 110, 160, 3);
      rr++;
    }
    return true;
  }

  warpToRoom(targetRoomIdx, sourceRoomIdx) {
    if (targetRoomIdx < 0 || targetRoomIdx >= this.roomStates.length) return;
    const pl = this.player;
    this.bindActiveRoom(targetRoomIdx);
    this.projectiles = [];
    this.enemyProjectiles = [];
    this.particles = [];
    this.activeSign = null;
    this.warpFlashTimer = 0.28;
    this.sfx('door');
    this.onHaptic([12, 25, 16]);

    // Arrive at a Warp Door pointing back to sourceRoomIdx if one exists, otherwise room's Spawn
    let dest = this.spawnPos;
    for (const [k, warp] of Object.entries(this.contraptions.warps || {})) {
      if (warp.targetRoom === sourceRoomIdx) {
        const [wc, wr] = k.split(',').map(Number);
        if (this.tileAt(wc, wr) === TILES.WARP_DOOR) {
          dest = { x: wc * TILE_SIZE + 2, y: wr * TILE_SIZE + 2 };
          break;
        }
      }
    }

    pl.x = dest.x;
    pl.y = dest.y;
    pl.vx = 0;
    pl.vy = 0;
    pl.dashTimer = 0;
    pl.capeFlying = false;
    pl.capeGliding = false;
    pl.capeCharge = 0;
    pl.onLadder = false;
    pl.ridingPlatform = null;
    pl.warpCooldown = 0.75;
    this.camX = Math.max(0, pl.x - 160);
    this.camY = Math.max(0, pl.y - 120);
    this.snapCameraOnNextRender = true;
    this.onPickup(this.roomName.toUpperCase(), 'Entered new room');
  }

  detectAdjacentWall(pl) {
    const topR = Math.floor((pl.y + 1) / TILE_SIZE);
    const botR = Math.floor((pl.y + pl.h - 1) / TILE_SIZE);
    const rightC = Math.floor((pl.x + pl.w + 1) / TILE_SIZE);
    const leftC = Math.floor((pl.x - 1) / TILE_SIZE);

    for (let r = topR; r <= botR; r++) {
      if (this.isSolidTileAt(rightC, r)) return 1;
    }
    for (let r = topR; r <= botR; r++) {
      if (this.isSolidTileAt(leftC, r)) return -1;
    }
    return 0;
  }

  updatePlayer(dt) {
    const pl = this.player;
    const phys = this.project.physics;

    if (pl.invulnTimer > 0) pl.invulnTimer = Math.max(0, pl.invulnTimer - dt);
    if (pl.stompGraceTimer > 0) pl.stompGraceTimer = Math.max(0, pl.stompGraceTimer - dt);
    if (pl.shootCooldown > 0) pl.shootCooldown = Math.max(0, pl.shootCooldown - dt);
    if (pl.shootAnimTimer > 0) pl.shootAnimTimer = Math.max(0, pl.shootAnimTimer - dt);
    if (pl.dashCooldown > 0) pl.dashCooldown = Math.max(0, pl.dashCooldown - dt);
    if (pl.capeSwoopCooldown > 0) pl.capeSwoopCooldown = Math.max(0, pl.capeSwoopCooldown - dt);
    if (pl.capeSpinTimer > 0) pl.capeSpinTimer = Math.max(0, pl.capeSpinTimer - dt);
    if (pl.capeSpinCooldown > 0) pl.capeSpinCooldown = Math.max(0, pl.capeSpinCooldown - dt);
    if (pl.ladderCooldown > 0) pl.ladderCooldown = Math.max(0, pl.ladderCooldown - dt);
    if (pl.dropThroughTimer > 0) pl.dropThroughTimer = Math.max(0, pl.dropThroughTimer - dt);
    if (pl.warpCooldown > 0) pl.warpCooldown = Math.max(0, pl.warpCooldown - dt);

    pl.squashX += (1 - pl.squashX) * Math.min(1, dt * 16);
    pl.squashY += (1 - pl.squashY) * Math.min(1, dt * 16);

    // Carry player strictly when explicitly riding a Moving Platform (never snags player off nearby solid ground!)
    if (pl.ridingPlatform && pl.onGround && !pl.onLadder && pl.dropThroughTimer <= 0) {
      const plat = pl.ridingPlatform;
      if (this.movingPlatforms.includes(plat)) {
        if (plat.dx !== 0) {
          pl.x += plat.dx;
          this.resolvePlayerX(pl, plat.dx, false);
        }
        pl.y = plat.y - pl.h;
        if (plat.dy < 0) {
          // If a rising platform pushes the hero's head into a solid ceiling, stop at the ceiling and detach cleanly
          const topR = Math.floor(pl.y / TILE_SIZE);
          const leftC = Math.floor((pl.x + 0.5) / TILE_SIZE);
          const rightC = Math.floor((pl.x + pl.w - 0.5) / TILE_SIZE);
          for (let c = leftC; c <= rightC; c++) {
            if (this.isSolidTileAt(c, topR)) {
              pl.y = (topR + 1) * TILE_SIZE;
              pl.ridingPlatform = null;
              break;
            }
          }
        }
      } else {
        pl.ridingPlatform = null;
      }
    }

    // Ladder detection
    const centerC = Math.floor((pl.x + pl.w / 2) / TILE_SIZE);
    const centerR = Math.floor((pl.y + pl.h / 2) / TILE_SIZE);
    const feetR = Math.floor((pl.y + pl.h - 1) / TILE_SIZE);
    const belowFeetR = Math.floor((pl.y + pl.h + 1) / TILE_SIZE);
    const nearLadder =
      CLIMB_TILES.has(this.tileAt(centerC, centerR)) ||
      CLIMB_TILES.has(this.tileAt(centerC, feetR));
    const ladderBelow = CLIMB_TILES.has(this.tileAt(centerC, belowFeetR));

    if (pl.ladderCooldown <= 0) {
      if (nearLadder && this.input.up) {
        pl.onLadder = true;
        pl.ridingPlatform = null;
        pl.dashTimer = 0;
        pl.capeFlying = false;
        pl.capeGliding = false;
        pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
      } else if ((nearLadder || ladderBelow) && this.input.down) {
        pl.onLadder = true;
        pl.ridingPlatform = null;
        pl.dashTimer = 0;
        pl.capeFlying = false;
        pl.capeGliding = false;
        pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
        if (!nearLadder && ladderBelow) pl.y += 2;
      }
    }
    if (!nearLadder && !ladderBelow) {
      pl.onLadder = false;
    }

    // One-way platform drop-through (deliberate pure-down tap only — never drops while running sideways on touch D-pad!)
    if (this.input.downPressed && !this.input.left && !this.input.right && pl.onGround && !pl.onLadder) {
      let standingOnlyOneWay = Boolean(pl.ridingPlatform);
      if (!standingOnlyOneWay) {
        const botR = Math.floor((pl.y + pl.h + 1) / TILE_SIZE);
        const leftC = Math.floor((pl.x + 0.5) / TILE_SIZE);
        const rightC = Math.floor((pl.x + pl.w - 0.5) / TILE_SIZE);
        for (let c = leftC; c <= rightC; c++) {
          if (this.isSolidTileAt(c, botR)) {
            standingOnlyOneWay = false;
            break;
          }
          if (ONEWAY_TILES.has(this.tileAt(c, botR))) standingOnlyOneWay = true;
        }
      }
      if (standingOnlyOneWay) {
        pl.dropThroughTimer = 0.2;
        pl.onGround = false;
        pl.ridingPlatform = null;
        pl.y += 2;
      }
    }

    const moveDir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    // Keep flight direction locked while actively soaring so pulling back swoops instead of flipping!
    if (moveDir !== 0 && !pl.capeFlying) pl.facing = moveDir;

    if (!pl.onGround && !pl.onLadder) {
      const sensed = this.detectAdjacentWall(pl);
      pl.wallDir = sensed;
      if (sensed !== 0) {
        pl.wallCoyoteDir = sensed;
        pl.wallCoyoteTimer = 0.09;
      } else {
        pl.wallCoyoteTimer = Math.max(0, pl.wallCoyoteTimer - dt);
        if (pl.wallCoyoteTimer === 0) pl.wallCoyoteDir = 0;
      }
    } else {
      pl.wallDir = 0;
      pl.wallCoyoteDir = 0;
      pl.wallCoyoteTimer = 0;
    }

    // SNES Cape Feather: P-Meter Sprint Charge on Ground
    if (pl.abilities.cape) {
      if (pl.onGround && !pl.onLadder) {
        pl.capeFlying = false;
        pl.capeGliding = false;
        pl.capeFlightEnergy = 1;
        pl.capePrevBackHeld = false;
        const sprinting = moveDir !== 0 && Math.abs(pl.vx) >= phys.runSpeed * 0.78;
        if (sprinting) {
          pl.capeCharge = Math.min(1, pl.capeCharge + dt * 1.45);
          pl.capeChargeGrace = 0.35;
          if (pl.capeCharge >= 0.96 && Math.random() < 0.32) {
            this.particles.push({
              x: pl.x + pl.w / 2 - pl.facing * 6,
              y: pl.y + pl.h - 2,
              vx: -pl.facing * 26,
              vy: -14 - Math.random() * 18,
              life: 0.2,
              maxLife: 0.2,
              color: '#ffd23f',
              gravity: 0,
              size: 2,
            });
          }
        } else {
          pl.capeChargeGrace = Math.max(0, pl.capeChargeGrace - dt);
          if (pl.capeChargeGrace <= 0) {
            pl.capeCharge = Math.max(0, pl.capeCharge - dt * 1.65);
          }
        }
      } else if (!pl.capeFlying) {
        pl.capeCharge = Math.max(0, pl.capeCharge - dt * 0.55);
      }
    } else {
      pl.capeCharge = 0;
      pl.capeFlying = false;
      pl.capeGliding = false;
    }

    // SNES Cape Spin (KeyC, touch SPIN, or Shift/K when Cape is active)
    const wantsCapeSpin =
      pl.abilities.cape &&
      pl.capeSpinCooldown <= 0 &&
      (this.input.spinPressed || (this.input.dashPressed && !pl.abilities.airDash));
    if (wantsCapeSpin) {
      this.triggerCapeSpin();
    }

    // Air Dash (if Cape is also unlocked, dashing triggers a Golden Cape Dash Spin!)
    if (this.input.dashPressed && pl.abilities.airDash && pl.dashCooldown <= 0) {
      pl.dashTimer = 0.14;
      pl.dashCooldown = 0.55;
      pl.vx = pl.facing * phys.runSpeed * 2.35;
      pl.vy = 0;
      pl.onLadder = false;
      pl.ridingPlatform = null;
      pl.capeFlying = false;
      pl.capeGliding = false;
      pl.jumpCuttable = false;
      pl.squashX = 1.32;
      pl.squashY = 0.72;
      if (pl.abilities.cape && pl.capeSpinCooldown <= 0) {
        this.triggerCapeSpin();
      } else {
        this.sfx('spring');
        this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h / 2, '#ffd23f', 9, 95, 40, 3);
      }
    }

    const wantsJumpPress = this.input.jumpPressed;
    const holdingJump = this.input.jump;

    if (pl.dashTimer > 0) {
      pl.dashTimer = Math.max(0, pl.dashTimer - dt);
      pl.vy = 0;
      this.particles.push({
        x: pl.x + pl.w / 2,
        y: pl.y + pl.h / 2,
        vx: -pl.facing * 20,
        vy: 0,
        life: 0.14,
        maxLife: 0.14,
        color: '#ff8c42',
        gravity: 0,
        size: 4,
      });
    } else {
      const airFactor = pl.onGround ? 1 : phys.airControl / 100;
      const accel = (pl.onIce ? 340 : 1250) * airFactor;
      const decel = (pl.onIce ? 160 : 1350) * airFactor;
      const runBonus = pl.abilities.cape && pl.capeCharge >= 0.9 ? 1.12 : 1;
      const targetVx = moveDir * phys.runSpeed * runBonus;

      if (pl.capeFlying && holdingJump && !pl.onGround && !pl.onLadder) {
        // Maintain brisk forward SNES soaring momentum while allowing diving/pull-back swoops
        const pressingBack = (pl.facing > 0 && this.input.left) || (pl.facing < 0 && this.input.right);
        const pressingForward = (pl.facing > 0 && this.input.right) || (pl.facing < 0 && this.input.left);
        const minCruise = phys.runSpeed * (pressingBack ? 0.65 : pressingForward ? 1.2 : 0.95);
        const cruiseTarget = pl.facing * minCruise;
        pl.vx += (cruiseTarget - pl.vx) * Math.min(1, dt * 6);
      } else if (moveDir !== 0) {
        if (pl.vx < targetVx) pl.vx = Math.min(targetVx, pl.vx + accel * dt);
        else if (pl.vx > targetVx) pl.vx = Math.max(targetVx, pl.vx - accel * dt);
      } else {
        if (pl.vx > 0) pl.vx = Math.max(0, pl.vx - decel * dt);
        else if (pl.vx < 0) pl.vx = Math.min(0, pl.vx + decel * dt);
      }

      if (pl.onLadder) {
        pl.vy = ((this.input.down ? 1 : 0) - (this.input.up ? 1 : 0)) * 95;
      } else if (pl.abilities.cape && !pl.onGround && holdingJump && (pl.capeFlying || pl.vy > 18)) {
        // SNES Cape Gliding & Rhythmic Swoop Flight!
        pl.capeGliding = true;
        if (pl.capeFlying) {
          const pressingBack = (pl.facing > 0 && this.input.left) || (pl.facing < 0 && this.input.right);
          const pressingForward = (pl.facing > 0 && this.input.right) || (pl.facing < 0 && this.input.left);
          const diving = this.input.down || pressingForward;

          // Pull back (opposite flight dir) or tap Up to SWOOP UPWARD SNES-style!
          if (
            ((pressingBack && !pl.capePrevBackHeld) || this.input.upPressed) &&
            pl.capeSwoopCooldown <= 0 &&
            pl.capeFlightEnergy > 0.12
          ) {
            pl.vy = -Math.max(198, phys.jumpPower * 0.62);
            pl.capeSwoopCooldown = 0.30;
            pl.capeFlightEnergy = Math.max(0, pl.capeFlightEnergy - 0.16);
            pl.squashX = 1.2;
            pl.squashY = 0.84;
            this.sfx('cape');
            this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h, '#ffd23f', 7, 80, 60, 2);
          }
          pl.capePrevBackHeld = pressingBack;

          if (diving && pl.vy >= 0) {
            pl.vy = Math.min(pl.vy + phys.gravity * 0.72 * dt, 220);
            if (pl.vy > 105) {
              pl.capeFlightEnergy = Math.min(1, pl.capeFlightEnergy + dt * 0.9);
            }
          } else {
            const glideGrav = pl.vy < 0 ? phys.gravity * 0.62 : phys.gravity * 0.28;
            pl.vy = Math.min(pl.vy + glideGrav * dt, 68);
          }

          if (Math.random() < 0.25) {
            this.particles.push({
              x: pl.x + pl.w / 2 - pl.facing * 7,
              y: pl.y + pl.h / 2,
              vx: -pl.facing * 30,
              vy: (Math.random() - 0.5) * 14,
              life: 0.22,
              maxLife: 0.22,
              color: '#fff4a3',
              gravity: 0,
              size: 2,
            });
          }
        } else {
          // Gentle Cape Glide from any regular jump while holding Jump!
          pl.vy = Math.min(pl.vy + phys.gravity * 0.34 * dt, 62);
        }
      } else {
        pl.capeGliding = false;
        if (!holdingJump) {
          pl.capeFlying = false;
          pl.capePrevBackHeld = false;
        }
        let grav = phys.gravity;
        if (pl.abilities.wallJump && pl.wallDir !== 0 && !pl.onGround && pl.vy > 0 && moveDir === pl.wallDir) {
          pl.vy = Math.min(pl.vy + grav * 0.35 * dt, 78);
        } else {
          pl.vy = Math.min(pl.vy + grav * dt, 520);
        }
      }
    }

    if (pl.onGround) {
      pl.coyoteTimer = 0.10;
      pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
    } else {
      pl.coyoteTimer = Math.max(0, pl.coyoteTimer - dt);
    }

    if (wantsJumpPress) {
      pl.jumpBufferTimer = 0.11;
    } else {
      pl.jumpBufferTimer = Math.max(0, pl.jumpBufferTimer - dt);
    }

    if (pl.jumpBufferTimer > 0) {
      if (pl.coyoteTimer > 0 || pl.onLadder) {
        if (pl.onLadder) pl.ladderCooldown = 0.2;
        const capeTakeoff = !pl.onLadder && pl.abilities.cape && pl.capeCharge >= 0.85;
        pl.vy = capeTakeoff ? -phys.jumpPower * 1.24 : -phys.jumpPower;
        pl.onGround = false;
        pl.onLadder = false;
        pl.ridingPlatform = null;
        pl.dashTimer = 0;
        pl.coyoteTimer = 0;
        pl.jumpBufferTimer = 0;
        pl.jumpCuttable = !capeTakeoff;
        pl.squashX = capeTakeoff ? 0.72 : 0.78;
        pl.squashY = capeTakeoff ? 1.32 : 1.24;

        if (capeTakeoff) {
          pl.capeFlying = true;
          pl.capeGliding = true;
          pl.capeFlightEnergy = 1;
          pl.capeSpinTimer = 0.22;
          pl.vx = pl.facing * Math.max(Math.abs(pl.vx), phys.runSpeed * 1.18);
          this.sfx('cape');
          this.onHaptic([10, 22, 14]);
          this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h, '#ffd23f', 14, 110, 120, 3);
        } else {
          this.sfx('jump');
          this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h, '#e6e2d8', 5, 55, 160, 2);
        }
      } else if (pl.abilities.wallJump && pl.wallCoyoteDir !== 0) {
        const kickDir = -pl.wallCoyoteDir;
        pl.vy = -phys.jumpPower * 0.94;
        pl.vx = kickDir * phys.runSpeed * 1.15;
        pl.facing = kickDir;
        pl.dashTimer = 0;
        pl.capeFlying = false;
        pl.wallCoyoteTimer = 0;
        pl.wallCoyoteDir = 0;
        pl.jumpBufferTimer = 0;
        pl.jumpCuttable = true;
        pl.squashX = 0.76;
        pl.squashY = 1.25;
        this.sfx('jump');
        this.spawnParticles(kickDir < 0 ? pl.x + pl.w : pl.x, pl.y + pl.h / 2, '#73c8ff', 6, 70, 140, 2);
      } else if (pl.abilities.doubleJump && pl.airJumpsLeft > 0) {
        pl.vy = -phys.jumpPower * 0.9;
        pl.airJumpsLeft--;
        pl.dashTimer = 0;
        pl.jumpBufferTimer = 0;
        pl.jumpCuttable = true;
        pl.squashX = 0.76;
        pl.squashY = 1.26;
        this.sfx('jump');
        this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h, '#7be05a', 8, 75, 90, 2);
      }
    }

    if (!holdingJump && pl.jumpCuttable && pl.vy < -80) {
      pl.vy *= 0.48;
      pl.jumpCuttable = false;
    }
    if (pl.vy >= 0) pl.jumpCuttable = false;

    // Arm Cannon Blaster fire (triggers hero_shoot frame!)
    if (this.input.shootPressed && pl.abilities.blaster && pl.shootCooldown <= 0) {
      pl.shootCooldown = 0.22;
      pl.shootAnimTimer = 0.18;
      const bx = pl.facing > 0 ? pl.x + pl.w + 1 : pl.x - 6;
      const by = pl.y + 5;
      this.projectiles.push({
        x: bx,
        y: by,
        w: 6,
        h: 4,
        vx: pl.facing * 290,
        life: 0.95,
      });
      this.sfx('blaster');
      this.spawnParticles(bx + 2, by + 2, '#73c8ff', 4, 55, 0, 2);
    }

    pl.prevVy = pl.vy;

    // Move & Collide X (check Key Door unlock before solid stop!)
    const stepX = pl.vx * dt;
    pl.x += stepX;
    this.resolvePlayerX(pl, stepX, true);

    // Move & Collide Y
    const wasOnGround = pl.onGround;
    const prevBottom = pl.y + pl.h;

    if (pl.ridingPlatform && pl.vy >= 0 && pl.dropThroughTimer <= 0 && !pl.onLadder) {
      const plat = pl.ridingPlatform;
      const stillOverPlat = pl.x + pl.w > plat.x && pl.x < plat.x + plat.w;
      if (stillOverPlat) {
        pl.y = plat.y - pl.h;
        pl.vy = 0;
        pl.onGround = true;
        pl.onIce = false;

        // If the platform descends into solid ground, hand the hero off cleanly onto the solid floor
        const botR = Math.floor((pl.y + pl.h - 0.01) / TILE_SIZE);
        const leftC = Math.floor((pl.x + 0.5) / TILE_SIZE);
        const rightC = Math.floor((pl.x + pl.w - 0.5) / TILE_SIZE);
        for (let c = leftC; c <= rightC; c++) {
          if (this.isSolidTileAt(c, botR)) {
            const tileTop = botR * TILE_SIZE;
            if (tileTop <= plat.y + 0.5) {
              pl.y = tileTop - pl.h;
              pl.ridingPlatform = null;
              break;
            }
          }
        }
      } else {
        // Walked cleanly off the edge of the moving platform
        pl.ridingPlatform = null;
        pl.y += pl.vy * dt;
        pl.onGround = false;
        pl.onIce = false;
        this.resolvePlayerY(pl, prevBottom);
      }
    } else {
      pl.ridingPlatform = null;
      pl.y += pl.vy * dt;
      pl.onGround = false;
      pl.onIce = false;
      this.resolvePlayerY(pl, prevBottom);
    }

    if (!wasOnGround && pl.onGround) {
      pl.squashX = 1.22;
      pl.squashY = 0.8;
      this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h, '#d9d4c7', 5, 45, 180, 2);
    }

    if (pl.onGround && Math.abs(pl.vx) > 15) {
      pl.runAnim += dt * (Math.abs(pl.vx) / 18);
    } else {
      pl.runAnim = 0;
    }

    this.ghostTimer += dt;
    if (this.ghostTimer >= 0.055) {
      this.ghostTimer = 0;
      const gx = pl.x + pl.w / 2;
      const gy = pl.y + pl.h / 2;
      const last = this.ghostTrail[this.ghostTrail.length - 1];
      if (!last || Math.hypot(gx - last.x, gy - last.y) > 4) {
        this.ghostTrail.push({ x: gx, y: gy, air: !pl.onGround });
        if (this.ghostTrail.length > 150) this.ghostTrail.shift();
      }
    }

    this.checkPlayerTriggers(pl);

    if (pl.y > this.rows * TILE_SIZE + 32) {
      this.hurtPlayer(99, 'pit');
    }
  }

  resolvePlayerX(pl, moveX = pl.vx, zeroVxOnHit = true) {
    const topR = Math.floor(pl.y / TILE_SIZE);
    const botR = Math.floor((pl.y + pl.h - 0.01) / TILE_SIZE);

    if (moveX > 0) {
      const rightC = Math.floor((pl.x + pl.w) / TILE_SIZE);
      for (let r = topR; r <= botR; r++) {
        if (this.tileAt(rightC, r) === TILES.KEY_DOOR && this.tryOpenKeyDoor(rightC, r)) continue;
        if (this.isSolidTileAt(rightC, r)) {
          pl.x = rightC * TILE_SIZE - pl.w;
          if (zeroVxOnHit) pl.vx = 0;
          break;
        }
      }
    } else if (moveX < 0) {
      const leftC = Math.floor(pl.x / TILE_SIZE);
      for (let r = topR; r <= botR; r++) {
        if (this.tileAt(leftC, r) === TILES.KEY_DOOR && this.tryOpenKeyDoor(leftC, r)) continue;
        if (this.isSolidTileAt(leftC, r)) {
          pl.x = (leftC + 1) * TILE_SIZE;
          if (zeroVxOnHit) pl.vx = 0;
          break;
        }
      }
    }
  }

  resolvePlayerY(pl, prevBottom) {
    const leftC = Math.floor((pl.x + 0.5) / TILE_SIZE);
    const rightC = Math.floor((pl.x + pl.w - 0.5) / TILE_SIZE);

    if (pl.vy >= 0) {
      const newBottom = pl.y + pl.h;
      const startR = Math.max(0, Math.floor((prevBottom - 0.01) / TILE_SIZE));
      const endR = Math.floor((newBottom + 0.05) / TILE_SIZE);
      let landed = false;

      for (let r = startR; r <= endR; r++) {
        const tileTop = r * TILE_SIZE;
        if (newBottom < tileTop - 0.05) continue;

        for (let c = leftC; c <= rightC; c++) {
          const t = this.tileAt(c, r);
          const solid = this.isSolidTileAt(c, r);
          const hitOneWay =
            ONEWAY_TILES.has(t) &&
            pl.dropThroughTimer <= 0 &&
            prevBottom <= tileTop + 4;

          if (solid || hitOneWay) {
            if (!landed) {
              pl.y = tileTop - pl.h;
              pl.vy = 0;
              pl.onGround = true;
              pl.ridingPlatform = null;
              landed = true;
            }
            if (t === TILES.ICE) pl.onIce = true;
            if (t === TILES.CRUMBLE) {
              const ckey = `${c},${r}`;
              if (!this.crumbleStates.has(ckey)) {
                this.crumbleStates.set(ckey, { state: 'shaking', timer: 0.45 });
              }
            }
          }
        }
        if (landed) break;
      }

      // Check landing on Moving Platforms (swept against both prevPlatY and plat.y so fast rising & descending platforms never tunnel!)
      if (!landed && pl.dropThroughTimer <= 0) {
        for (const plat of this.movingPlatforms) {
          const prevPlatY = plat.y - plat.dy;
          const horizOverlap = pl.x + pl.w > plat.x && pl.x < plat.x + plat.w;
          const maxTop = Math.max(prevPlatY, plat.y);
          if (horizOverlap && prevBottom <= maxTop + 4 && newBottom >= plat.y - 0.5) {
            pl.y = plat.y - pl.h;
            pl.vy = 0;
            pl.onGround = true;
            pl.ridingPlatform = plat;
            landed = true;
            break;
          }
        }
      }
    } else if (pl.vy < 0) {
      const topR = Math.floor(pl.y / TILE_SIZE);
      const centerX = pl.x + pl.w / 2;
      let bestCol = null;
      let bestDist = Infinity;
      let bestTile = TILES.EMPTY;

      for (let c = leftC; c <= rightC; c++) {
        if (this.isSolidTileAt(c, topR)) {
          const dist = Math.abs((c + 0.5) * TILE_SIZE - centerX);
          if (dist < bestDist) {
            bestDist = dist;
            bestCol = c;
            bestTile = this.tileAt(c, topR);
          }
        }
      }
      if (bestCol !== null) {
        pl.y = (topR + 1) * TILE_SIZE;
        pl.vy = 0;
        this.bonkBlock(bestCol, topR, bestTile);
      }
    }
  }

  bonkBlock(c, r, tile) {
    const key = `${c},${r}`;
    if (tile === TILES.QUESTION && !this.usedQuestions.has(key)) {
      this.usedQuestions.add(key);
      this.bumpedBlocks.set(key, 0.16);
      this.coins++;
      this.sfx('coin');
      this.spawnParticles(c * TILE_SIZE + 8, r * TILE_SIZE - 4, '#ffd23f', 10, 95, 220, 3);
    } else if (tile === TILES.CRACKED) {
      this.shatterBlock(c, r);
    } else if (tile === TILES.BRICK) {
      this.bumpedBlocks.set(key, 0.12);
      this.sfx('stomp');
    }
  }

  shatterBlock(c, r) {
    this.grid[r][c] = TILES.EMPTY;
    this.sfx('break');
    this.onHaptic(12);
    this.triggerShake(3.5, 0.12);
    this.spawnParticles(c * TILE_SIZE + 8, r * TILE_SIZE + 8, '#8ea2b8', 12, 130, 380, 3);
  }

  triggerCapeSpin() {
    const pl = this.player;
    pl.capeSpinTimer = 0.24;
    pl.capeSpinCooldown = 0.36;
    if (!pl.onGround && pl.vy > 25) {
      pl.vy = Math.min(pl.vy, 25); // classic SNES mid-air cape spin hover stall!
    }
    pl.squashX = 1.24;
    pl.squashY = 0.84;
    this.sfx('cape');
    this.onHaptic(10);

    const cx = pl.x + pl.w / 2;
    const cy = pl.y + pl.h / 2;
    this.spawnParticles(cx, cy, '#ffd23f', 10, 105, 40, 3);

    // Hit nearby enemies within golden cape sweep radius
    const spinBox = { x: pl.x - 14, y: pl.y - 4, w: pl.w + 28, h: pl.h + 8 };
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (this.aabb(spinBox, e) && (e.stompable || e.blastable)) {
        const pushDir = e.x + e.w / 2 >= cx ? 1 : -1;
        e.vx = pushDir * Math.max(Math.abs(e.vx), 90);
        e.vy = -120;
        this.damageEnemy(e, 1);
      }
    }

    // Deflect / destroy nearby enemy plasma bolts
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i--) {
      const orb = this.enemyProjectiles[i];
      if (this.aabb(spinBox, orb)) {
        this.spawnParticles(orb.x + orb.w / 2, orb.y + orb.h / 2, '#ffd23f', 8, 95, 60, 2);
        this.enemyProjectiles.splice(i, 1);
      }
    }

    // Bump adjacent ? blocks, cracked blocks, and switches to the left & right!
    const midR = Math.floor(cy / TILE_SIZE);
    const leftC = Math.floor((pl.x - 10) / TILE_SIZE);
    const rightC = Math.floor((pl.x + pl.w + 10) / TILE_SIZE);
    for (const col of [leftC, rightC]) {
      const t = this.tileAt(col, midR);
      if (t === TILES.QUESTION || t === TILES.CRACKED) {
        this.bonkBlock(col, midR, t);
      } else if (t === TILES.SWITCH) {
        this.activateSwitch(col, midR);
      } else if (t === TILES.LOCKED_DOOR && !this.wiredTargets.has(`${col},${midR}`)) {
        this.openDoorStack(col, midR, TILES.LOCKED_DOOR);
      }
    }
  }

  checkPlayerTriggers(pl) {
    const leftC = Math.floor(pl.x / TILE_SIZE);
    const rightC = Math.floor((pl.x + pl.w - 0.1) / TILE_SIZE);
    const topR = Math.floor(pl.y / TILE_SIZE);
    const botR = Math.floor((pl.y + pl.h - 0.1) / TILE_SIZE);

    this.activeSign = null;

    for (let r = topR; r <= botR; r++) {
      for (let c = leftC; c <= rightC; c++) {
        const t = this.tileAt(c, r);
        const key = `${c},${r}`;
        const cx = c * TILE_SIZE + 8;
        const cy = r * TILE_SIZE + 8;

        if (t === TILES.COIN) {
          this.grid[r][c] = TILES.EMPTY;
          this.coins++;
          this.sfx('coin');
          this.spawnParticles(cx, cy, '#ffd23f', 8, 70, 120, 2);
        } else if (t === TILES.KEY) {
          this.grid[r][c] = TILES.EMPTY;
          this.keys++;
          this.sfx('powerup');
          this.onHaptic(12);
          this.spawnParticles(cx, cy, '#ffd23f', 12, 90, 110, 3);
          this.onPickup('GOLD KEY FOUND!', 'Walk into a locked Key Door to open it');
        } else if (t === TILES.SWITCH) {
          this.activateSwitch(c, r);
        } else if (t === TILES.SIGN) {
          const text = this.contraptions.signs?.[key] || 'Watch out ahead!';
          this.activeSign = { x: cx, y: r * TILE_SIZE, text };
        } else if (t === TILES.WARP_DOOR && pl.warpCooldown <= 0) {
          const warp = this.contraptions.warps?.[key];
          const defaultNext = this.roomStates.length > 1
            ? (this.currentRoomIndex + 1) % this.roomStates.length
            : this.currentRoomIndex;
          const targetIdx = warp ? warp.targetRoom : defaultNext;
          if (targetIdx !== this.currentRoomIndex) {
            this.warpToRoom(targetIdx, this.currentRoomIndex);
            return;
          }
        } else if (t === TILES.HEART) {
          this.grid[r][c] = TILES.EMPTY;
          pl.hp = Math.min(pl.maxHp, pl.hp + 1);
          this.sfx('powerup');
          this.spawnParticles(cx, cy, '#e84138', 10, 80, 90, 3);
        } else if (t === TILES.CHECKPOINT) {
          if (
            !this.activeCheckpoint ||
            this.activeCheckpoint.roomIndex !== this.currentRoomIndex ||
            this.activeCheckpoint.c !== c ||
            this.activeCheckpoint.r !== r
          ) {
            this.activeCheckpoint = {
              roomIndex: this.currentRoomIndex,
              c,
              r,
              x: c * TILE_SIZE + 2,
              y: r * TILE_SIZE + 2,
            };
            this.sfx('powerup');
            this.spawnParticles(cx, cy - 4, '#7be05a', 12, 90, 80, 3);
            this.onPickup('SAVE BEACON ACTIVATED!', 'You will respawn here if knocked out');
          }
        } else if (t === TILES.POWER_BLASTER) {
          this.grid[r][c] = TILES.EMPTY;
          pl.abilities.blaster = true;
          this.sfx('powerup');
          this.onHaptic([14, 28, 18]);
          this.spawnParticles(cx, cy, '#73c8ff', 16, 110, 80, 3);
          this.onAbilityChange(pl.abilities, true);
          this.onPickup('ARM CANNON ACQUIRED!', 'Tap FIRE (or X / J) to blast enemies & cracked blocks');
        } else if (t === TILES.POWER_DOUBLEJUMP) {
          this.grid[r][c] = TILES.EMPTY;
          pl.abilities.doubleJump = true;
          pl.airJumpsLeft = 1;
          this.sfx('powerup');
          this.onHaptic([14, 28, 18]);
          this.spawnParticles(cx, cy, '#7be05a', 16, 110, 80, 3);
          this.onAbilityChange(pl.abilities, true);
          this.onPickup('SPACE JUMP BOOTS!', 'Tap Jump again in mid-air for a Double Jump');
        } else if (t === TILES.POWER_DASH) {
          this.grid[r][c] = TILES.EMPTY;
          pl.abilities.airDash = true;
          this.sfx('powerup');
          this.onHaptic([14, 28, 18]);
          this.spawnParticles(cx, cy, '#ff8c42', 16, 110, 80, 3);
          this.onAbilityChange(pl.abilities, true);
          this.onPickup('SPEED DASH CORE!', 'Tap DASH (or Shift / K) to burst across gaps');
        } else if (t === TILES.POWER_CAPE) {
          this.grid[r][c] = TILES.EMPTY;
          pl.abilities.cape = true;
          pl.capeFlightEnergy = 1;
          this.sfx('powerup');
          this.onHaptic([14, 28, 18]);
          this.spawnParticles(cx, cy, '#ffd23f', 18, 120, 80, 3);
          this.onAbilityChange(pl.abilities, true);
          this.onPickup('CAPE FEATHER!', 'Sprint & Jump to SOAR · Hold Jump to Glide · Pull Back to Swoop · C to Spin');
        } else if (t === TILES.SPRING && pl.vy >= -20) {
          pl.vy = -this.project.physics.jumpPower * 1.48;
          pl.onGround = false;
          pl.onLadder = false;
          pl.ridingPlatform = null;
          pl.dashTimer = 0;
          pl.coyoteTimer = 0;
          pl.jumpCuttable = false;
          pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
          if (pl.abilities.cape && this.input.jump) {
            pl.capeFlying = true;
            pl.capeGliding = true;
            pl.capeFlightEnergy = 1;
          }
          pl.squashX = 0.72;
          pl.squashY = 1.32;
          this.springAnim.set(key, 0.2);
          this.sfx('spring');
          this.spawnParticles(cx, cy, '#ffd23f', 8, 90, 140, 2);
        } else if (t === TILES.LAVA) {
          this.hurtPlayer(99, 'lava');
          return;
        } else if (HAZARD_TILES.has(t)) {
          const defeated = this.hurtPlayer(1, 'spikes');
          if (defeated) return;
        } else if (t === TILES.GOAL) {
          this.won = true;
          this.sfx('win');
          this.spawnParticles(cx, cy, '#ffd23f', 26, 150, 160, 3);
          this.spawnParticles(cx, cy, '#73c8ff', 22, 140, 140, 3);
          this.onWin({
            coins: this.coins,
            totalCoins: this.totalCoins,
            time: this.elapsed,
          });
          return;
        }
      }
    }
  }

  hurtPlayer(amount, cause = 'enemy') {
    const pl = this.player;
    if (!pl || this.deathCutscene || this.won) return false;
    if (amount < 50 && pl.invulnTimer > 0) return false;

    pl.hp = Math.max(0, pl.hp - amount);
    pl.dashTimer = 0;
    pl.onLadder = false;
    pl.ridingPlatform = null;
    pl.jumpCuttable = false;

    if (pl.hp <= 0) {
      const msg = DEATH_MESSAGES[cause] || DEATH_MESSAGES.enemy;
      const hasCheckpoint = !!this.activeCheckpoint;
      const worldBottom = this.rows * TILE_SIZE;
      const hopStartY = cause === 'pit' ? Math.min(pl.y, worldBottom - 8) : pl.y;

      this.sfx('death');
      this.onHaptic([32, 48, 38]);
      this.triggerShake(7, 0.28);
      this.spawnParticles(pl.x + pl.w / 2, hopStartY + pl.h / 2, msg.particle, 18, 135, 220, 3);
      this.spawnParticles(pl.x + pl.w / 2, hopStartY + pl.h / 2, '#fff9d6', 8, 95, 160, 2);

      pl.vx = 0;
      pl.vy = 0;
      pl.invulnTimer = 0;
      pl.squashX = 1.28;
      pl.squashY = 0.72;
      this.activeSign = null;

      this.deathCutscene = {
        cause,
        title: msg.title,
        subtitle: msg.subtitle,
        accent: msg.accent,
        respawnLabel: hasCheckpoint ? 'Returning to Save Beacon...' : 'Returning to Start...',
        timer: 0,
        freezeDuration: 0.30,
        skipReadyAt: 0.58,
        fadeStart: 1.32,
        duration: 1.66,
        heroX: pl.x,
        heroY: hopStartY,
        heroVy: cause === 'pit' ? -295 : -245,
        heroSpin: 0,
        hopStarted: false,
      };
      return true;
    }

    this.sfx('hurt');
    this.onHaptic(22);
    this.triggerShake(5, 0.2);
    this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h / 2, '#e84138', 12, 110, 240, 3);
    pl.invulnTimer = 1.2;
    pl.vy = -210;
    pl.vx = -pl.facing * 120;
    return false;
  }

  updateDeathCutscene(dt) {
    const dc = this.deathCutscene;
    const pl = this.player;
    if (!dc || !pl) return;

    dc.timer += dt;

    if (dc.timer >= dc.freezeDuration) {
      dc.hopStarted = true;
      dc.heroVy += 740 * dt;
      dc.heroY += dc.heroVy * dt;
      dc.heroSpin += 9.5 * dt * (pl.facing || 1);
      pl.squashX += (1 - pl.squashX) * Math.min(1, dt * 12);
      pl.squashY += (1 - pl.squashY) * Math.min(1, dt * 12);
    }

    // Allow impatient players to fast-forward straight into the fade after skipReadyAt
    if (
      dc.timer >= dc.skipReadyAt &&
      dc.timer < dc.fadeStart &&
      (this.input.jumpPressed || this.input.shootPressed)
    ) {
      dc.timer = dc.fadeStart;
    }

    if (dc.timer >= dc.duration) {
      this.completeDeathRespawn();
    }
  }

  completeDeathRespawn() {
    const pl = this.player;
    if (!pl) {
      this.deathCutscene = null;
      return;
    }

    if (this.activeCheckpoint && this.activeCheckpoint.roomIndex !== this.currentRoomIndex) {
      this.bindActiveRoom(this.activeCheckpoint.roomIndex);
    }
    const target = this.activeCheckpoint || this.spawnPos;
    pl.x = target.x;
    pl.y = target.y;
    pl.vx = 0;
    pl.vy = 0;
    pl.prevVy = 0;
    pl.hp = pl.maxHp;
    pl.invulnTimer = 1.2;
    pl.coyoteTimer = 0;
    pl.jumpBufferTimer = 0;
    pl.wallDir = 0;
    pl.wallCoyoteDir = 0;
    pl.wallCoyoteTimer = 0;
    pl.ladderCooldown = 0;
    pl.dropThroughTimer = 0;
    pl.ridingPlatform = null;
    pl.onLadder = false;
    pl.capeFlying = false;
    pl.capeGliding = false;
    pl.capeCharge = 0;
    pl.capeFlightEnergy = 1;
    pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
    pl.squashX = 1;
    pl.squashY = 1;
    this.projectiles = [];
    this.enemyProjectiles = [];
    this.deathCutscene = null;
    this.respawnFadeTimer = 0.28;
    this.snapCameraOnNextRender = true;
    this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h / 2, '#73c8ff', 10, 80, 60, 2);
  }

  damageEnemy(e, dmg = 1) {
    e.hp -= dmg;
    e.hurtTimer = 0.16;
    if (e.hp <= 0) {
      e.alive = false;
      this.sfx(e.isBoss ? 'powerup' : 'break');
      this.onHaptic(e.isBoss ? [20, 35, 25] : 12);
      this.triggerShake(e.isBoss ? 7 : 3, e.isBoss ? 0.35 : 0.1);
      this.spawnParticles(e.x + e.w / 2, e.y + e.h / 2, '#ff8c42', e.isBoss ? 30 : 14, e.isBoss ? 170 : 125, 220, e.isBoss ? 4 : 3);
      if (e.isBoss) {
        this.spawnParticles(e.x + e.w / 2, e.y + e.h / 2, '#ffd23f', 26, 150, 140, 3);
        this.onPickup('BOSS DEFEATED!', 'The arena is clear!');
      }
    } else {
      this.sfx('stomp');
      this.spawnParticles(e.x + e.w / 2, e.y + e.h / 2, '#73c8ff', 6, 85, 80, 2);
    }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const b = this.projectiles[i];
      b.x += b.vx * dt;
      b.life -= dt;
      if (b.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const c = Math.floor((b.x + b.w / 2) / TILE_SIZE);
      const r = Math.floor((b.y + b.h / 2) / TILE_SIZE);
      const t = this.tileAt(c, r);

      // Shooting a Switch flips it!
      if (t === TILES.SWITCH) {
        this.activateSwitch(c, r);
        this.projectiles.splice(i, 1);
        continue;
      }

      if (this.isSolidTileAt(c, r)) {
        const key = `${c},${r}`;
        if (t === TILES.CRACKED) {
          this.shatterBlock(c, r);
        } else if (t === TILES.LOCKED_DOOR && !this.wiredTargets.has(key)) {
          // Unwired Metroid Blue Blast Door opens when shot!
          this.grid[r][c] = TILES.EMPTY;
          this.sfx('door');
          this.spawnParticles(c * TILE_SIZE + 8, r * TILE_SIZE + 8, '#73c8ff', 12, 110, 140, 3);
        } else {
          this.spawnParticles(b.x + 3, b.y + 2, '#73c8ff', 5, 70, 40, 2);
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (this.aabb(b, e)) {
          this.projectiles.splice(i, 1);
          if (e.blastable) {
            this.damageEnemy(e, 1);
          } else {
            this.spawnParticles(b.x + 3, b.y + 2, '#8d95a6', 5, 80, 80, 2);
          }
          break;
        }
      }
    }
  }

  updateEnemyProjectiles(dt) {
    const pl = this.player;
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i--) {
      const orb = this.enemyProjectiles[i];
      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;
      orb.life -= dt;
      if (orb.life <= 0) {
        this.enemyProjectiles.splice(i, 1);
        continue;
      }
      const c = Math.floor((orb.x + orb.w / 2) / TILE_SIZE);
      const r = Math.floor((orb.y + orb.h / 2) / TILE_SIZE);
      if (this.isSolidTileAt(c, r)) {
        this.spawnParticles(orb.x + 3, orb.y + 3, '#ff8c42', 4, 60, 40, 2);
        this.enemyProjectiles.splice(i, 1);
        continue;
      }
      if (this.aabb(orb, pl)) {
        this.enemyProjectiles.splice(i, 1);
        this.hurtPlayer(1, 'plasma');
      }
    }
  }

  updateEnemies(dt) {
    const pl = this.player;
    const prevPlayerVy = pl.prevVy;
    let stompedThisFrame = false;

    for (const e of this.enemies) {
      if (!e.alive) continue;

      if (!e.activated) {
        if (Math.abs(e.x - pl.x) < 270) {
          e.activated = true;
        } else {
          continue;
        }
      }

      if (e.hurtTimer > 0) e.hurtTimer = Math.max(0, e.hurtTimer - dt);
      const prevEnemyY = e.y;

      if (e.type === TILES.ENEMY_TURRET) {
        // Stationary turret aims at player and shoots dodgeable plasma orbs
        const dx = pl.x + pl.w / 2 - (e.x + e.w / 2);
        const dy = pl.y + pl.h / 2 - (e.y + e.h / 2);
        e.vx = dx >= 0 ? 1 : -1; // facing only
        e.fireTimer -= dt;
        if (e.fireTimer <= 0 && Math.abs(dx) < 220) {
          e.fireTimer = 1.85;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const spd = 115;
          this.enemyProjectiles.push({
            x: e.x + e.w / 2 - 3,
            y: e.y + 5,
            w: 6,
            h: 6,
            vx: (dx / dist) * spd,
            vy: (dy / dist) * spd * 0.4,
            life: 2.4,
          });
          this.sfx('blaster');
        }
      } else if (e.type === TILES.ENEMY_CHASER) {
        // Swoops smoothly toward hero within sight radius
        const dx = pl.x + pl.w / 2 - (e.x + e.w / 2);
        const dy = pl.y + pl.h / 2 - (e.y + e.h / 2);
        const dist = Math.hypot(dx, dy);
        if (dist > 4 && dist < 210) {
          const spd = Math.max(24, e.speed);
          e.vx += ((dx / dist) * spd - e.vx) * Math.min(1, dt * 4);
          e.vy += ((dy / dist) * spd - e.vy) * Math.min(1, dt * 4);
        } else {
          e.vx *= 0.94;
          e.vy *= 0.94;
        }
        const nextX = e.x + e.vx * dt;
        const sideC = Math.floor((e.vx > 0 ? nextX + e.w : nextX) / TILE_SIZE);
        const midR = Math.floor((e.y + e.h / 2) / TILE_SIZE);
        if (!this.isSolidTileAt(sideC, midR)) e.x = nextX;
        const nextY = e.y + e.vy * dt;
        const midC = Math.floor((e.x + e.w / 2) / TILE_SIZE);
        const vertR = Math.floor((e.vy > 0 ? nextY + e.h : nextY) / TILE_SIZE);
        if (!this.isSolidTileAt(midC, vertR)) e.y = nextY;
      } else if (e.type === TILES.ENEMY_FLYER) {
        e.phase += dt * 3.4;
        e.x += e.vx * dt;
        e.y = e.startY + Math.sin(e.phase) * 14;

        const patrolRadius = 5.5 * TILE_SIZE;
        if (e.x > e.startX + patrolRadius) {
          e.x = e.startX + patrolRadius;
          e.vx = -Math.abs(e.vx);
        } else if (e.x < e.startX - patrolRadius) {
          e.x = e.startX - patrolRadius;
          e.vx = Math.abs(e.vx);
        }

        const checkC = Math.floor((e.vx > 0 ? e.x + e.w : e.x) / TILE_SIZE);
        const midR = Math.floor((e.y + e.h / 2) / TILE_SIZE);
        if (this.isSolidTileAt(checkC, midR)) {
          e.x = e.vx > 0 ? checkC * TILE_SIZE - e.w : (checkC + 1) * TILE_SIZE;
          e.vx = -e.vx;
        }
      } else {
        // Grounded enemies: Walker, Edge, Hopper, and Boss!
        if (e.type === TILES.ENEMY_HOPPER || e.isBoss) {
          e.hopTimer -= dt;
          if (e.hopTimer <= 0 && e.onGround) {
            e.vy = e.isBoss ? -290 : -255;
            e.onGround = false;
            e.hopTimer = e.isBoss ? 1.9 : 1.15;
            if (e.isBoss) {
              // Boss steers toward hero on leap
              e.vx = (pl.x > e.x ? 1 : -1) * Math.max(45, e.speed);
            }
          }
        }

        if (e.isBoss) {
          e.fireTimer -= dt;
          if (e.fireTimer <= 0) {
            e.fireTimer = 2.1;
            const dir = pl.x >= e.x ? 1 : -1;
            for (const vyOff of [-28, 0]) {
              this.enemyProjectiles.push({
                x: e.x + e.w / 2 - 3,
                y: e.y + 10,
                w: 7,
                h: 7,
                vx: dir * 135,
                vy: vyOff,
                life: 2.2,
              });
            }
            this.sfx('blaster');
          }
        }

        e.vy = Math.min(e.vy + 900 * dt, 420);

        // Move X
        e.x += e.vx * dt;
        const topR = Math.floor(e.y / TILE_SIZE);
        const botR = Math.floor((e.y + e.h - 0.1) / TILE_SIZE);
        const sideC = Math.floor((e.vx > 0 ? e.x + e.w : e.x) / TILE_SIZE);
        let hitWall = false;
        for (let r = topR; r <= botR; r++) {
          if (this.isSolidTileAt(sideC, r)) {
            hitWall = true;
            break;
          }
        }
        if (hitWall) {
          e.x = e.vx > 0 ? sideC * TILE_SIZE - e.w : (sideC + 1) * TILE_SIZE;
          e.vx = -e.vx;
        }

        // Move Y
        e.y += e.vy * dt;
        e.onGround = false;
        const leftC = Math.floor((e.x + 1) / TILE_SIZE);
        const rightC = Math.floor((e.x + e.w - 1) / TILE_SIZE);
        if (e.vy >= 0) {
          const floorR = Math.floor((e.y + e.h) / TILE_SIZE);
          for (let c = leftC; c <= rightC; c++) {
            const t = this.tileAt(c, floorR);
            if (this.isSolidTileAt(c, floorR) || ONEWAY_TILES.has(t)) {
              e.y = floorR * TILE_SIZE - e.h;
              e.vy = 0;
              e.onGround = true;
              break;
            }
          }
          if (e.onGround && (e.type === TILES.ENEMY_EDGE || e.isBoss)) {
            const aheadC = Math.floor((e.vx > 0 ? e.x + e.w + 2 : e.x - 2) / TILE_SIZE);
            const behindC = Math.floor((e.vx > 0 ? e.x - 2 : e.x + e.w + 2) / TILE_SIZE);
            const hasAhead = this.isSolidTileAt(aheadC, floorR) || ONEWAY_TILES.has(this.tileAt(aheadC, floorR));
            const hasBehind = this.isSolidTileAt(behindC, floorR) || ONEWAY_TILES.has(this.tileAt(behindC, floorR));
            if (!hasAhead && hasBehind) {
              e.vx = -e.vx;
            } else if (!hasAhead && !hasBehind && !e.isBoss) {
              e.x = Math.floor((e.x + e.w / 2) / TILE_SIZE) * TILE_SIZE + 1;
            }
          }
        } else {
          const ceilR = Math.floor(e.y / TILE_SIZE);
          for (let c = leftC; c <= rightC; c++) {
            if (this.isSolidTileAt(c, ceilR)) {
              e.y = (ceilR + 1) * TILE_SIZE;
              e.vy = 0;
              break;
            }
          }
        }

        if (e.y > this.rows * TILE_SIZE + 64) {
          e.alive = false;
          continue;
        }
      }

      // Player vs Enemy
      if (this.aabb(pl, e)) {
        const playerFalling = prevPlayerVy > 0 || stompedThisFrame || pl.stompGraceTimer > 0;
        const playerAbove = pl.y + pl.h - Math.max(0, prevPlayerVy) * dt <= Math.min(e.y, prevEnemyY) + (e.isBoss ? 12 : 8);
        const isStomp = pl.abilities.stomp && e.stompable && playerFalling && (playerAbove || stompedThisFrame);

        if (isStomp) {
          stompedThisFrame = true;
          pl.stompGraceTimer = 0.08;
          pl.vy = this.input.jump
            ? -this.project.physics.jumpPower * 0.95
            : -this.project.physics.jumpPower * 0.65;
          pl.jumpCuttable = false;
          pl.dashTimer = 0;
          pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
          pl.squashX = 1.25;
          pl.squashY = 0.78;
          this.damageEnemy(e, 1);
        } else {
          this.hurtPlayer(1, e.isBoss ? 'boss' : 'enemy');
        }
      }
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  aabb(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  render(ctx, viewW, viewH, frameDt = 1 / 60) {
    if (!this.player) return;

    const worldH = this.rows * TILE_SIZE;
    const worldW = this.cols * TILE_SIZE;
    const minScale = viewW < 520 ? 1.5 : 2;
    // Keep crisp retro NES/SNES zoom on tall rooms (>18 rows) so vertical Metroid shafts scroll cleanly
    const refHeight = Math.min(worldH, 18 * TILE_SIZE);
    let rawScale = Math.max(minScale, Math.min(3.5, viewH / refHeight));
    if (viewW < 520) {
      rawScale = Math.max(1.5, Math.min(rawScale, viewW / (14 * TILE_SIZE)));
    }
    const scale = Math.round(rawScale * 2) / 2;
    const visW = viewW / scale;
    const visH = viewH / scale;

    const targetCamX = Math.max(
      0,
      Math.min(Math.max(0, worldW - visW), this.player.x + this.player.facing * 24 - visW * 0.45)
    );
    const targetCamY = Math.max(
      0,
      Math.min(Math.max(0, worldH - visH), this.player.y - visH * 0.55)
    );
    if (this.snapCameraOnNextRender) {
      this.camX = targetCamX;
      this.camY = targetCamY;
      this.snapCameraOnNextRender = false;
    } else if (!this.deathCutscene) {
      const camAlpha = 1 - Math.exp(-9 * Math.min(0.05, frameDt));
      this.camX += (targetCamX - this.camX) * camAlpha;
      this.camY += (targetCamY - this.camY) * camAlpha;
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0) {
      shakeX = Math.round((Math.random() - 0.5) * 2 * this.shakeMag);
      shakeY = Math.round((Math.random() - 0.5) * 2 * this.shakeMag);
    }

    drawWorldBackground(ctx, this.theme, this.camX * scale, viewW, viewH, this.time);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.scale(scale, scale);
    ctx.translate(-Math.floor(this.camX) + shakeX, -Math.floor(this.camY) + shakeY);

    // Draw visible tiles
    const startC = Math.max(0, Math.floor(this.camX / TILE_SIZE) - 1);
    const endC = Math.min(this.cols - 1, Math.ceil((this.camX + visW) / TILE_SIZE) + 1);
    const startR = Math.max(0, Math.floor(this.camY / TILE_SIZE) - 1);
    const endR = Math.min(this.rows - 1, Math.ceil((this.camY + visH) / TILE_SIZE) + 1);

    for (let r = startR; r <= endR; r++) {
      for (let c = startC; c <= endC; c++) {
        const t = this.grid[r][c];
        if (t === TILES.EMPTY) continue;
        let x = c * TILE_SIZE;
        let y = r * TILE_SIZE;
        const key = `${c},${r}`;

        // Crumble block shake or broken ghost outline
        if (t === TILES.CRUMBLE) {
          const st = this.crumbleStates.get(key);
          if (st && st.state === 'broken') {
            ctx.strokeStyle = 'rgba(179, 137, 109, 0.35)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);
            continue;
          }
          if (st && st.state === 'shaking') {
            x += Math.sin(this.time * 55) * 1.2;
          }
        }

        if (
          t === TILES.COIN ||
          t === TILES.KEY ||
          t === TILES.HEART ||
          t === TILES.POWER_BLASTER ||
          t === TILES.POWER_DOUBLEJUMP ||
          t === TILES.POWER_DASH
        ) {
          y += Math.sin(this.time * 4.5 + c * 0.7) * 1.5;
        }

        if (this.bumpedBlocks.has(key)) {
          y -= Math.sin((this.bumpedBlocks.get(key) / 0.16) * Math.PI) * 5;
        }

        const spriteKey = this.spriteKeyForTile(t, key);
        const spr = this.spriteRenderer.getCanvas(spriteKey);
        if (spr) {
          if (t === TILES.SPRING && this.springAnim.has(key)) {
            ctx.drawImage(spr, x, y - 3, TILE_SIZE, TILE_SIZE + 3);
          } else {
            ctx.drawImage(spr, x, y);
          }
        }

        if (
          t === TILES.CHECKPOINT &&
          this.activeCheckpoint &&
          this.activeCheckpoint.roomIndex === this.currentRoomIndex &&
          this.activeCheckpoint.c === c &&
          this.activeCheckpoint.r === r
        ) {
          ctx.fillStyle = 'rgba(123, 224, 90, 0.35)';
          ctx.fillRect(x + 4, y + 1, 8, 8);
        }
      }
    }

    // Draw Moving Platforms (2 tiles wide + subtle track dots)
    const platSpr = this.spriteRenderer.getCanvas('moving_platform');
    for (const plat of this.movingPlatforms) {
      ctx.save();
      ctx.strokeStyle = plat.powered ? 'rgba(115, 200, 255, 0.25)' : 'rgba(255, 140, 66, 0.25)';
      ctx.setLineDash([2, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plat.startX + plat.w / 2, plat.startY + 4);
      ctx.lineTo(plat.endX + plat.w / 2, plat.endY + 4);
      ctx.stroke();
      ctx.restore();

      if (platSpr) {
        const px = Math.round(plat.x);
        const py = Math.round(plat.y);
        ctx.drawImage(platSpr, px, py);
        ctx.drawImage(platSpr, px + TILE_SIZE, py);
      }
    }

    // Draw enemies & Boss
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const spriteKey = DEFAULT_ENEMY_CONFIG[ENEMY_KEY_BY_TILE[e.type]]?.sprite || 'enemy_walker';
      const spr = this.spriteRenderer.getCanvas(spriteKey);
      if (spr) {
        const drawSize = e.isBoss ? TILE_SIZE * 2 : TILE_SIZE;
        ctx.save();
        ctx.translate(Math.floor(e.x + e.w / 2), Math.floor(e.y + e.h / 2));
        if (e.vx > 0) ctx.scale(-1, 1);
        if (e.hurtTimer > 0) ctx.globalAlpha = 0.5;
        ctx.drawImage(spr, -drawSize / 2, -drawSize / 2 - (e.isBoss ? 2 : 1), drawSize, drawSize);
        ctx.restore();
      }
    }

    // Draw player blaster bolts
    for (const b of this.projectiles) {
      ctx.fillStyle = '#73c8ff';
      ctx.fillRect(Math.floor(b.x - 1), Math.floor(b.y - 1), b.w + 2, b.h + 2);
      ctx.fillStyle = '#fff9d6';
      ctx.fillRect(Math.floor(b.x), Math.floor(b.y), b.w, b.h);
    }

    // Draw enemy plasma orbs
    for (const orb of this.enemyProjectiles) {
      ctx.fillStyle = '#e84138';
      ctx.fillRect(Math.floor(orb.x - 1), Math.floor(orb.y - 1), orb.w + 2, orb.h + 2);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(Math.floor(orb.x), Math.floor(orb.y), orb.w, orb.h);
    }

    // Draw hero (multi-frame Run 1 / Run 2 + Shoot + Jump, or Death Hop Cutscene!)
    const pl = this.player;
    const dc = this.deathCutscene;
    if (dc) {
      const heroSpr = this.spriteRenderer.getCanvas('hero_jump') || this.spriteRenderer.getCanvas('hero_idle');
      if (heroSpr) {
        ctx.save();
        const tremorX = !dc.hopStarted ? Math.sin(dc.timer * 90) * 1.3 : 0;
        const cx = Math.round(dc.heroX + pl.w / 2 + tremorX);
        const cy = Math.round(dc.heroY + pl.h / 2);

        // Brief impact flash ring on freeze-frame hit
        if (!dc.hopStarted) {
          const ringAlpha = Math.max(0, 1 - dc.timer / dc.freezeDuration) * 0.7;
          ctx.fillStyle = `rgba(255, 249, 214, ${ringAlpha.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, 11 + dc.timer * 18, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.translate(cx, cy);
        if (dc.hopStarted) {
          ctx.rotate(dc.heroSpin);
        }
        ctx.scale(pl.facing * pl.squashX, pl.squashY);
        ctx.drawImage(heroSpr, -TILE_SIZE / 2, -TILE_SIZE / 2);
        ctx.restore();
      }
    } else {
      const blinkHide = pl.invulnTimer > 0 && Math.floor(pl.invulnTimer * 18) % 2 === 0;
      if (!blinkHide) {
        let heroKey = 'hero_idle';
        if (pl.shootAnimTimer > 0) {
          heroKey = 'hero_shoot';
        } else if (!pl.onGround && !pl.onLadder) {
          heroKey = 'hero_jump';
        } else if (Math.abs(pl.vx) > 15 || (pl.onLadder && Math.abs(pl.vy) > 10)) {
          const frame = Math.floor(this.time * 10) % 4;
          heroKey = frame === 1 ? 'hero_run' : frame === 3 ? 'hero_run2' : 'hero_idle';
        }

        const heroSpr = this.spriteRenderer.getCanvas(heroKey) || this.spriteRenderer.getCanvas('hero_idle');
        if (heroSpr) {
          ctx.save();
          // Pixel-lock hero to moving platform when riding so there is zero 1px sub-pixel shimmer!
          let drawX = Math.round(pl.x + pl.w / 2);
          let drawY = Math.round(pl.y + pl.h);
          if (pl.ridingPlatform) {
            drawX = Math.round(pl.ridingPlatform.x) + Math.round(pl.x - pl.ridingPlatform.x + pl.w / 2);
            drawY = Math.round(pl.ridingPlatform.y);
          }
          ctx.translate(drawX, drawY);
          ctx.scale(pl.facing * pl.squashX, pl.squashY);

          // Dynamic flowing SNES Golden Cape behind hero (works with any custom Hero pixel art!)
          if (pl.abilities.cape) {
            this.renderHeroCape(ctx, pl);
          }

          ctx.drawImage(heroSpr, -TILE_SIZE / 2, -TILE_SIZE);

          // Golden Cape Spin swoosh overlay
          if (pl.capeSpinTimer > 0) {
            const spinPct = pl.capeSpinTimer / 0.24;
            ctx.fillStyle = `rgba(255, 210, 63, ${(0.45 + spinPct * 0.45).toFixed(2)})`;
            ctx.fillRect(-15, -10, 30, 4);
            ctx.fillStyle = `rgba(255, 249, 214, ${(spinPct * 0.85).toFixed(2)})`;
            ctx.fillRect(-13, -9, 26, 2);
          }
          ctx.restore();
        }
      }
    }

    // Draw particles
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 0.35));
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.floor(p.x), Math.floor(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Draw active Signpost speech bubble in crisp screen space!
    if (this.activeSign && !dc) {
      const sx = (this.activeSign.x - Math.floor(this.camX)) * scale;
      const sy = (this.activeSign.y - Math.floor(this.camY)) * scale - 14;
      this.renderSignBubble(ctx, sx, sy, this.activeSign.text, viewW);
    }

    // Room Warp flash
    if (this.warpFlashTimer > 0) {
      ctx.fillStyle = `rgba(115, 200, 255, ${(this.warpFlashTimer / 0.28) * 0.45})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    this.renderHud(ctx, viewW, viewH);

    // Retro Death Cutscene banner & fade transition
    if (dc) {
      this.renderDeathCutsceneOverlay(ctx, viewW, viewH, dc);
    } else if (this.respawnFadeTimer > 0) {
      const fadeInAlpha = Math.max(0, Math.min(1, this.respawnFadeTimer / 0.28));
      ctx.fillStyle = `rgba(9, 11, 18, ${fadeInAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }
  }

  renderDeathCutsceneOverlay(ctx, viewW, viewH, dc) {
    ctx.save();

    // Subtle dark retro vignette so the tumbling hero remains visible behind the banner
    const vignetteAlpha = Math.min(1, dc.timer / 0.26) * 0.54;
    ctx.fillStyle = `rgba(9, 11, 18, ${vignetteAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, viewW, viewH);

    // Slide-in retro arcade banner card (0.10s -> 0.34s ease-out)
    const entryRaw = Math.max(0, Math.min(1, (dc.timer - 0.10) / 0.24));
    const entryEase = 1 - Math.pow(1 - entryRaw, 3);

    if (entryRaw > 0) {
      const compact = viewW < 520 || viewH < 430;
      const cardW = Math.min(compact ? 320 : 410, viewW - 28);
      const cardH = compact ? 124 : 146;
      const cx = Math.floor(viewW / 2);
      const baseCenterY = Math.floor(viewH * (compact ? 0.46 : 0.44));
      const slideOffset = Math.round((1 - entryEase) * -22);
      const cardX = Math.floor(cx - cardW / 2);
      const cardY = Math.max(46, Math.floor(baseCenterY - cardH / 2 + slideOffset));

      ctx.globalAlpha = entryEase;

      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath();
      ctx.roundRect(cardX + 4, cardY + 6, cardW, cardH, 10);
      ctx.fill();

      // Main card background
      ctx.fillStyle = 'rgba(14, 18, 30, 0.94)';
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 10);
      ctx.fill();

      // Accent border
      ctx.strokeStyle = dc.accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Top accent stripe
      ctx.fillStyle = dc.accent;
      ctx.beginPath();
      ctx.roundRect(cardX + 2, cardY + 2, cardW - 4, 5, [8, 8, 0, 0]);
      ctx.fill();

      // Text alignment centered
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Top status badge
      ctx.font = `700 ${compact ? 10 : 11}px "Silkscreen", monospace`;
      ctx.fillStyle = dc.accent;
      ctx.fillText('✖  KNOCKED OUT  ✖', cx, cardY + (compact ? 24 : 28));

      // Main cause headline (auto-fit width if narrow)
      let titleSize = compact ? 15 : 19;
      ctx.font = `700 ${titleSize}px "Silkscreen", monospace`;
      while (titleSize > 11 && ctx.measureText(dc.title).width > cardW - 28) {
        titleSize -= 1;
        ctx.font = `700 ${titleSize}px "Silkscreen", monospace`;
      }
      ctx.fillStyle = '#fff9eb';
      ctx.fillText(dc.title, cx, cardY + (compact ? 50 : 58));

      // Cause flavor subtitle
      ctx.font = `600 ${compact ? 12 : 14}px "Space Grotesk", sans-serif`;
      ctx.fillStyle = '#d8e0f0';
      ctx.fillText(dc.subtitle, cx, cardY + (compact ? 74 : 85));

      // Subtle divider
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(cardX + 22, cardY + (compact ? 91 : 104), cardW - 44, 1);

      // Respawn destination + skip hint
      const showSkip = dc.timer >= dc.skipReadyAt && dc.timer < dc.fadeStart;
      ctx.font = `600 ${compact ? 10 : 11}px "Space Grotesk", sans-serif`;
      ctx.fillStyle = showSkip ? '#ffd23f' : '#96a8c8';
      const footerText = showSkip
        ? `${dc.respawnLabel}  ·  Press JUMP to retry`
        : dc.respawnLabel;
      ctx.fillText(footerText, cx, cardY + (compact ? 106 : 122));

      // Smooth bottom countdown bar
      const pct = Math.max(0, Math.min(1, dc.timer / dc.fadeStart));
      const barPad = 14;
      const barW = cardW - barPad * 2;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fillRect(cardX + barPad, cardY + cardH - 7, barW, 3);
      ctx.fillStyle = dc.accent;
      ctx.fillRect(cardX + barPad, cardY + cardH - 7, Math.round(barW * (1 - pct)), 3);
    }

    // Smooth fade-out curtain into respawn
    if (dc.timer >= dc.fadeStart) {
      const fadeSpan = Math.max(0.05, dc.duration - dc.fadeStart);
      const fadeAlpha = Math.max(0, Math.min(1, (dc.timer - dc.fadeStart) / fadeSpan));
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(9, 11, 18, ${fadeAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    ctx.restore();
  }

  renderHeroCape(ctx, pl) {
    const wave = Math.sin(this.time * (pl.capeGliding || pl.capeCharge > 0.7 ? 20 : 9));
    const speedRatio = Math.min(1, Math.abs(pl.vx) / Math.max(60, this.project.physics.runSpeed));

    ctx.save();
    ctx.beginPath();
    if (pl.capeGliding || pl.capeFlying) {
      // Billowing SNES glider cape arching behind & above hero's shoulders!
      const lift = pl.capeFlying ? -17 + wave * 2.5 : -14 + wave * 1.8;
      const tailX = pl.capeFlying ? -16 : -13;
      ctx.moveTo(-2, -10);
      ctx.quadraticCurveTo(-9, lift, tailX, -11 + wave * 2.5);
      ctx.lineTo(tailX + 2, -4 + wave * 1.5);
      ctx.quadraticCurveTo(-8, -5, -2, -4);
      ctx.closePath();
    } else if (speedRatio > 0.25) {
      // Streaming flutter cape behind running hero (longer as P-Meter charges!)
      const len = 8 + speedRatio * 5 + pl.capeCharge * 3;
      ctx.moveTo(-2, -10);
      ctx.lineTo(-2 - len, -10 + wave * 2.2);
      ctx.lineTo(-1 - len, -4 + wave * 1.6);
      ctx.lineTo(-2, -3);
      ctx.closePath();
    } else {
      // Classic draped yellow cape while standing idle
      ctx.moveTo(-2, -10);
      ctx.lineTo(-7, -9);
      ctx.lineTo(-8, -2 + wave * 0.5);
      ctx.lineTo(-2, -2);
      ctx.closePath();
    }

    ctx.fillStyle = pl.capeFlying ? '#fff078' : '#ffd23f';
    ctx.fill();
    ctx.strokeStyle = '#9c5210';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Inner warm orange cape fold
    ctx.fillStyle = '#ff8c42';
    ctx.fillRect(-5, -8, 3, 4);
    ctx.restore();
  }

  renderSignBubble(ctx, x, y, text, viewW) {
    ctx.save();
    ctx.font = '600 12px "Space Grotesk", sans-serif';
    const maxW = Math.min(260, viewW - 24);
    const words = text.split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxW - 20 && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);

    const boxW = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 22);
    const boxH = lines.length * 16 + 14;
    const bx = Math.max(10, Math.min(viewW - boxW - 10, x - boxW / 2));
    const by = Math.max(52, y - boxH);

    ctx.fillStyle = 'rgba(18, 22, 32, 0.94)';
    ctx.strokeStyle = 'rgba(230, 168, 37, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f2efe7';
    lines.forEach((line, idx) => {
      ctx.fillText(line, bx + 11, by + 18 + idx * 16);
    });
    ctx.restore();
  }

  spriteKeyForTile(t, key) {
    if (t === TILES.QUESTION && this.usedQuestions.has(key)) return 'question_used';
    if (t === TILES.SWITCH) return this.activatedSwitches.has(key) ? 'switch_on' : 'switch_off';
    switch (t) {
      case TILES.GRASS: return 'grass';
      case TILES.DIRT: return 'dirt';
      case TILES.BRICK: return 'brick';
      case TILES.STONE: return 'stone';
      case TILES.QUESTION: return 'question';
      case TILES.CRACKED: return 'cracked';
      case TILES.CRUMBLE: return 'crumble';
      case TILES.PLATFORM: return 'platform';
      case TILES.LOCKED_DOOR: return 'locked_door';
      case TILES.KEY: return 'key';
      case TILES.KEY_DOOR: return 'key_door';
      case TILES.SIGN: return 'sign';
      case TILES.WARP_DOOR: return 'warp_door';
      case TILES.LADDER: return 'ladder';
      case TILES.ICE: return 'ice';
      case TILES.SPRING: return 'spring';
      case TILES.SPIKE: return 'spike';
      case TILES.LAVA: return 'lava';
      case TILES.GOAL: return 'goal';
      case TILES.COIN: return 'coin';
      case TILES.CHECKPOINT: return 'checkpoint';
      case TILES.HEART: return 'heart';
      case TILES.POWER_BLASTER: return 'power_blaster';
      case TILES.POWER_DOUBLEJUMP: return 'power_doublejump';
      case TILES.POWER_DASH: return 'power_dash';
      case TILES.POWER_CAPE: return 'power_cape';
      default: return null;
    }
  }

  renderHud(ctx, viewW, viewH = 600) {
    const pl = this.player;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    const compact = viewW < 520 || viewH < 430;
    const pad = compact ? 8 : 12;
    const pillH = compact ? 28 : 34;
    const iconSize = compact ? 14 : 18;
    const fontSize = compact ? 11 : 13;
    const textY = pad + (compact ? 18 : 22);
    const iconY = pad + Math.floor((pillH - iconSize) / 2);

    const coinStr = `${this.coins}/${this.totalCoins}`;
    ctx.font = `700 ${fontSize}px "Silkscreen", monospace`;
    const coinTextW = ctx.measureText(coinStr).width;
    const heartSpr = this.spriteRenderer.getCanvas('heart');
    const coinSpr = this.spriteRenderer.getCanvas('coin');
    const keySpr = this.spriteRenderer.getCanvas('key');

    const hasKeys = this.keys > 0;
    const keyStr = String(this.keys);
    const keyExtraW = hasKeys ? iconSize + 4 + ctx.measureText(keyStr).width + 10 : 0;

    const useNumericHp = compact && pl.maxHp > 4;
    let coinX;
    let leftPillW;

    if (useNumericHp) {
      const hpStr = `${pl.hp}/${pl.maxHp}`;
      const hpTextW = ctx.measureText(hpStr).width;
      coinX = pad + 8 + iconSize + 4 + hpTextW + 10;
      leftPillW = coinX - pad + iconSize + 4 + coinTextW + keyExtraW + 10;

      ctx.fillStyle = 'rgba(15, 18, 26, 0.8)';
      ctx.beginPath();
      ctx.roundRect(pad, pad, leftPillW, pillH, 7);
      ctx.fill();

      if (heartSpr) ctx.drawImage(heartSpr, pad + 8, iconY, iconSize, iconSize);
      ctx.fillStyle = '#ff9a96';
      ctx.fillText(hpStr, pad + 8 + iconSize + 4, textY);
    } else {
      const heartStep = compact ? 15 : 20;
      coinX = Math.max(pad + (compact ? 74 : 106), pad + 14 + pl.maxHp * heartStep);
      leftPillW = coinX - pad + iconSize + 4 + coinTextW + keyExtraW + (compact ? 10 : 14);

      ctx.fillStyle = 'rgba(15, 18, 26, 0.8)';
      ctx.beginPath();
      ctx.roundRect(pad, pad, leftPillW, pillH, 7);
      ctx.fill();

      for (let i = 0; i < pl.maxHp; i++) {
        const hx = pad + 8 + i * heartStep;
        if (heartSpr) {
          ctx.globalAlpha = i < pl.hp ? 1 : 0.22;
          ctx.drawImage(heartSpr, hx, iconY, iconSize, iconSize);
        }
      }
      ctx.globalAlpha = 1;
    }

    if (coinSpr) ctx.drawImage(coinSpr, coinX, iconY, iconSize, iconSize);
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(coinStr, coinX + iconSize + 4, textY);

    if (hasKeys) {
      const kx = coinX + iconSize + 4 + coinTextW + 10;
      if (keySpr) ctx.drawImage(keySpr, kx, iconY, iconSize, iconSize);
      ctx.fillStyle = '#fff4a3';
      ctx.fillText(keyStr, kx + iconSize + 3, textY);
    }

    // SNES Cape P-Meter Flight Gauge (shown below left HUD when charging or soaring!)
    if (pl.abilities.cape && (pl.capeCharge > 0.04 || pl.capeFlying || pl.capeGliding)) {
      const py = pad + pillH + 6;
      const pw = compact ? 112 : 134;
      const ph = 22;
      const fillVal = pl.capeFlying ? pl.capeFlightEnergy : pl.capeCharge;
      const isFull = pl.capeFlying || pl.capeCharge >= 0.85;
      const flash = isFull && Math.floor(this.time * 12) % 2 === 0;

      ctx.fillStyle = 'rgba(15, 18, 26, 0.84)';
      ctx.beginPath();
      ctx.roundRect(pad, py, pw, ph, 6);
      ctx.fill();

      const segs = 6;
      const segW = compact ? 11 : 13;
      for (let i = 0; i < segs; i++) {
        const lit = fillVal >= (i + 1) / segs - 0.06;
        ctx.fillStyle = lit ? (flash ? '#fff9d6' : '#ffd23f') : '#2a3040';
        ctx.fillRect(pad + 8 + i * (segW + 2), py + 6, segW, 10);
      }

      ctx.font = '700 10px "Silkscreen", monospace';
      ctx.fillStyle = isFull ? (flash ? '#fff9d6' : '#ffd23f') : '#7b8498';
      ctx.fillText('P', pad + pw - 17, py + 15);
    }

    // Right HUD pill: Active Abilities (full width) + Timer
    const badges = [];
    if (!compact) {
      if (pl.abilities.cape) badges.push('CAPE');
      if (pl.abilities.blaster) badges.push('BLASTER');
      if (pl.abilities.doubleJump) badges.push('2xJUMP');
      if (pl.abilities.airDash) badges.push('DASH');
    }

    const timeStr = `${this.elapsed.toFixed(1)}s`;
    const hudText = badges.length ? `${badges.join(' · ')}   ${timeStr}` : timeStr;
    ctx.font = `700 ${compact ? 11 : 12}px "Silkscreen", monospace`;
    const tw = ctx.measureText(hudText).width + (compact ? 18 : 24);
    ctx.fillStyle = 'rgba(15, 18, 26, 0.8)';
    ctx.beginPath();
    ctx.roundRect(viewW - tw - pad, pad, tw, pillH, 7);
    ctx.fill();
    ctx.fillStyle = '#f2efe7';
    ctx.fillText(hudText, viewW - tw - pad + (compact ? 9 : 12), textY);

    // Dedicated Arena Boss Health Bar when an activated Boss is alive!
    const boss = this.enemies.find((e) => e.isBoss && e.alive && e.activated);
    if (boss) {
      const barW = Math.min(260, viewW - 40);
      const bx = Math.floor((viewW - barW) / 2);
      const by = compact ? pad + pillH + 8 : pad;
      ctx.fillStyle = 'rgba(15, 18, 26, 0.86)';
      ctx.beginPath();
      ctx.roundRect(bx, by, barW, 28, 7);
      ctx.fill();

      ctx.font = '700 10px "Silkscreen", monospace';
      ctx.fillStyle = '#ff9a96';
      ctx.fillText('BOSS', bx + 9, by + 18);

      const trackX = bx + 54;
      const trackW = barW - 64;
      ctx.fillStyle = '#2b2028';
      ctx.fillRect(trackX, by + 9, trackW, 10);
      const pct = Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp)));
      ctx.fillStyle = '#e84138';
      ctx.fillRect(trackX, by + 9, Math.round(trackW * pct), 10);
    }

    ctx.restore();
  }
}
