import {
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

  // Twinkling retro pixel stars for alien planet theme
  if (theme.stars) {
    ctx.fillStyle = 'rgba(235, 246, 255, 0.72)';
    for (let i = 0; i < 42; i++) {
      const sx = ((i * 197 - camX * 0.08) % (viewW + 40) + (viewW + 40)) % (viewW + 40) - 20;
      const sy = (i * 73) % Math.max(120, Math.floor(viewH * 0.65));
      const twinkle = Math.sin(time * 2.5 + i) > 0.3 ? 3 : 2;
      ctx.fillRect(Math.floor(sx), Math.floor(sy), twinkle, twinkle);
    }
  }

  // Blocky Mario clouds for overworld theme
  if (theme.clouds) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    for (let i = 0; i < 8; i++) {
      const cx = ((i * 220 - camX * 0.14 + time * 6) % (viewW + 180) + (viewW + 180)) % (viewW + 180) - 90;
      const cy = 40 + (i % 3) * 44;
      ctx.fillRect(Math.floor(cx), cy, 68, 18);
      ctx.fillRect(Math.floor(cx) + 14, cy - 12, 40, 14);
    }
  }

  // Far parallax hills / silhouettes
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

  // Near parallax hills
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

    this.grid = [];
    this.cols = 0;
    this.rows = 0;
    this.usedQuestions = new Set();
    this.bumpedBlocks = new Map(); // "c,r" -> timer
    this.springAnim = new Map();   // "c,r" -> timer

    this.player = null;
    this.spawnPos = { x: 32, y: 160 };
    this.activeCheckpoint = null;

    this.enemies = [];
    this.projectiles = [];
    this.particles = [];
    this.ghostTrail = [];
    this.ghostTimer = 0;

    this.coins = 0;
    this.totalCoins = 0;
    this.elapsed = 0;
    this.time = 0;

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
    };
  }

  start(project) {
    this.project = project;
    this.cols = project.cols;
    this.rows = project.rows;
    this.grid = project.grid.map((row) => row.slice());
    this.usedQuestions.clear();
    this.bumpedBlocks.clear();
    this.springAnim.clear();

    this.enemies = [];
    this.projectiles = [];
    this.particles = [];
    this.ghostTrail = [];
    this.ghostTimer = 0;
    this.coins = 0;
    this.totalCoins = 0;
    this.elapsed = 0;
    this.won = false;
    this.running = true;
    this.activeCheckpoint = null;
    this.shakeTimer = 0;
    this.shakeMag = 0;
    this.clearInputs();

    // Scan level for spawn, enemies, and coins
    this.spawnPos = { x: 2 * TILE_SIZE, y: Math.max(0, (this.rows - 4) * TILE_SIZE) };
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const t = this.grid[r][c];
        if (t === TILES.SPAWN) {
          this.spawnPos = { x: c * TILE_SIZE + 2, y: r * TILE_SIZE + 2 };
          this.grid[r][c] = TILES.EMPTY;
        } else if (t === TILES.COIN || t === TILES.QUESTION) {
          this.totalCoins++;
        } else if (
          t === TILES.ENEMY_WALKER ||
          t === TILES.ENEMY_EDGE ||
          t === TILES.ENEMY_HOPPER ||
          t === TILES.ENEMY_FLYER
        ) {
          this.enemies.push(this.createEnemy(t, c * TILE_SIZE, r * TILE_SIZE));
          this.grid[r][c] = TILES.EMPTY;
        }
      }
    }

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
      shootCooldown: 0,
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
      },
    };

    this.camX = Math.max(0, this.player.x - 160);
    this.camY = 0;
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
    return {
      type,
      x: x + 1,
      y: y + 2,
      startX: x + 1,
      startY: y + 2,
      w: 14,
      h: 14,
      vx: type === TILES.ENEMY_FLYER ? 38 : -44,
      vy: 0,
      onGround: false,
      activated: false,
      hp: type === TILES.ENEMY_FLYER ? 2 : 1,
      hopTimer: 0.7 + Math.random() * 0.6,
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
    if (c < 0 || c >= this.cols) return TILES.STONE; // solid world edges
    if (r < 0) return TILES.EMPTY;
    if (r >= this.rows) return TILES.EMPTY;
    return this.grid[r][c];
  }

  isSolid(t) {
    return SOLID_TILES.has(t);
  }

  update(dt) {
    if (!this.running || !this.player) return;
    this.time += dt;

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) this.shakeMag = 0;
    }

    // Tick block bump & spring timers
    for (const [k, v] of this.bumpedBlocks.entries()) {
      if (v - dt <= 0) this.bumpedBlocks.delete(k);
      else this.bumpedBlocks.set(k, v - dt);
    }
    for (const [k, v] of this.springAnim.entries()) {
      if (v - dt <= 0) this.springAnim.delete(k);
      else this.springAnim.set(k, v - dt);
    }

    this.updateParticles(dt);

    if (this.won) {
      this.consumeEdgeInputs();
      return;
    }

    this.elapsed += dt;
    this.updatePlayer(dt);
    this.updateProjectiles(dt);
    this.updateEnemies(dt);
    this.consumeEdgeInputs();
  }

  consumeEdgeInputs() {
    this.input.jumpPressed = false;
    this.input.upPressed = false;
    this.input.downPressed = false;
    this.input.shootPressed = false;
    this.input.dashPressed = false;
  }

  detectAdjacentWall(pl) {
    const topR = Math.floor((pl.y + 1) / TILE_SIZE);
    const botR = Math.floor((pl.y + pl.h - 1) / TILE_SIZE);
    const rightC = Math.floor((pl.x + pl.w + 1) / TILE_SIZE);
    const leftC = Math.floor((pl.x - 1) / TILE_SIZE);

    for (let r = topR; r <= botR; r++) {
      if (this.isSolid(this.tileAt(rightC, r))) return 1;
    }
    for (let r = topR; r <= botR; r++) {
      if (this.isSolid(this.tileAt(leftC, r))) return -1;
    }
    return 0;
  }

  updatePlayer(dt) {
    const pl = this.player;
    const phys = this.project.physics;

    if (pl.invulnTimer > 0) pl.invulnTimer = Math.max(0, pl.invulnTimer - dt);
    if (pl.stompGraceTimer > 0) pl.stompGraceTimer = Math.max(0, pl.stompGraceTimer - dt);
    if (pl.shootCooldown > 0) pl.shootCooldown = Math.max(0, pl.shootCooldown - dt);
    if (pl.dashCooldown > 0) pl.dashCooldown = Math.max(0, pl.dashCooldown - dt);
    if (pl.ladderCooldown > 0) pl.ladderCooldown = Math.max(0, pl.ladderCooldown - dt);
    if (pl.dropThroughTimer > 0) pl.dropThroughTimer = Math.max(0, pl.dropThroughTimer - dt);

    // Smooth squash/stretch return to 1
    pl.squashX += (1 - pl.squashX) * Math.min(1, dt * 16);
    pl.squashY += (1 - pl.squashY) * Math.min(1, dt * 16);

    // Check ladder overlap & ladder directly beneath feet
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
        pl.dashTimer = 0;
        pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
      } else if ((nearLadder || ladderBelow) && this.input.down) {
        pl.onLadder = true;
        pl.dashTimer = 0;
        pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
        if (!nearLadder && ladderBelow) {
          pl.y += 2; // step down smoothly onto ladder beneath platform
        }
      }
    }
    if (!nearLadder && !ladderBelow) {
      pl.onLadder = false;
    }

    // One-way platform drop-through tap window
    if (this.input.downPressed && pl.onGround && !pl.onLadder) {
      const botR = Math.floor((pl.y + pl.h + 1) / TILE_SIZE);
      const leftC = Math.floor((pl.x + 0.5) / TILE_SIZE);
      const rightC = Math.floor((pl.x + pl.w - 0.5) / TILE_SIZE);
      let standingOnlyOneWay = false;
      for (let c = leftC; c <= rightC; c++) {
        const t = this.tileAt(c, botR);
        if (this.isSolid(t)) {
          standingOnlyOneWay = false;
          break;
        }
        if (ONEWAY_TILES.has(t)) standingOnlyOneWay = true;
      }
      if (standingOnlyOneWay) {
        pl.dropThroughTimer = 0.16;
        pl.onGround = false;
        pl.y += 2;
      }
    }

    // Horizontal input
    const moveDir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    if (moveDir !== 0) pl.facing = moveDir;

    // Wall detection via 1px sensors + brief wall-coyote window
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

    // Air Dash activation
    if (this.input.dashPressed && pl.abilities.airDash && pl.dashCooldown <= 0) {
      pl.dashTimer = 0.14;
      pl.dashCooldown = 0.55;
      pl.vx = pl.facing * phys.runSpeed * 2.35;
      pl.vy = 0;
      pl.onLadder = false;
      pl.jumpCuttable = false;
      pl.squashX = 1.32;
      pl.squashY = 0.72;
      this.sfx('spring');
      this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h / 2, '#ffd23f', 9, 95, 40, 3);
    }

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
      // Standard run acceleration (Mario-like crisp feel, ice slide when on ice)
      const airFactor = pl.onGround ? 1 : phys.airControl / 100;
      const accel = (pl.onIce ? 340 : 1250) * airFactor;
      const decel = (pl.onIce ? 160 : 1350) * airFactor;
      const targetVx = moveDir * phys.runSpeed;

      if (moveDir !== 0) {
        if (pl.vx < targetVx) pl.vx = Math.min(targetVx, pl.vx + accel * dt);
        else if (pl.vx > targetVx) pl.vx = Math.max(targetVx, pl.vx - accel * dt);
      } else {
        if (pl.vx > 0) pl.vx = Math.max(0, pl.vx - decel * dt);
        else if (pl.vx < 0) pl.vx = Math.min(0, pl.vx + decel * dt);
      }

      if (pl.onLadder) {
        pl.vy = ((this.input.down ? 1 : 0) - (this.input.up ? 1 : 0)) * 95;
      } else {
        // Gravity (with Metroid-style wall-slide friction when pressing into wall)
        let grav = phys.gravity;
        if (pl.abilities.wallJump && pl.wallDir !== 0 && !pl.onGround && pl.vy > 0 && moveDir === pl.wallDir) {
          pl.vy = Math.min(pl.vy + grav * 0.35 * dt, 78);
        } else {
          pl.vy = Math.min(pl.vy + grav * dt, 520);
        }
      }
    }

    // Coyote time & jump buffering (Up also triggers jump ONLY when not on/near a ladder)
    if (pl.onGround) {
      pl.coyoteTimer = 0.10;
      pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
    } else {
      pl.coyoteTimer = Math.max(0, pl.coyoteTimer - dt);
    }

    const upActsAsJump = !nearLadder && !pl.onLadder;
    const wantsJumpPress = this.input.jumpPressed || (upActsAsJump && this.input.upPressed);
    const holdingJump = this.input.jump || (upActsAsJump && this.input.up);

    if (wantsJumpPress) {
      pl.jumpBufferTimer = 0.11;
    } else {
      pl.jumpBufferTimer = Math.max(0, pl.jumpBufferTimer - dt);
    }

    // Perform Jump (ground/coyote, ladder hop-off, wall kick, or mid-air double jump)
    if (pl.jumpBufferTimer > 0) {
      if (pl.coyoteTimer > 0 || pl.onLadder) {
        if (pl.onLadder) pl.ladderCooldown = 0.2;
        pl.vy = -phys.jumpPower;
        pl.onGround = false;
        pl.onLadder = false;
        pl.dashTimer = 0;
        pl.coyoteTimer = 0;
        pl.jumpBufferTimer = 0;
        pl.jumpCuttable = true;
        pl.squashX = 0.78;
        pl.squashY = 1.24;
        this.sfx('jump');
        this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h, '#e6e2d8', 5, 55, 160, 2);
      } else if (pl.abilities.wallJump && pl.wallCoyoteDir !== 0) {
        const kickDir = -pl.wallCoyoteDir;
        pl.vy = -phys.jumpPower * 0.94;
        pl.vx = kickDir * phys.runSpeed * 1.15;
        pl.facing = kickDir;
        pl.dashTimer = 0;
        pl.wallCoyoteTimer = 0;
        pl.wallCoyoteDir = 0;
        pl.jumpBufferTimer = 0;
        pl.jumpCuttable = true;
        pl.squashX = 0.76;
        pl.squashY = 1.25;
        this.sfx('jump');
        this.spawnParticles(
          kickDir < 0 ? pl.x + pl.w : pl.x,
          pl.y + pl.h / 2,
          '#73c8ff',
          6,
          70,
          140,
          2
        );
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

    // Variable jump height (applies only to player-initiated jumps, never springs/stomps)
    if (!holdingJump && pl.jumpCuttable && pl.vy < -80) {
      pl.vy *= 0.48;
      pl.jumpCuttable = false;
    }
    if (pl.vy >= 0) {
      pl.jumpCuttable = false;
    }

    // Arm Cannon Blaster fire!
    if (this.input.shootPressed && pl.abilities.blaster && pl.shootCooldown <= 0) {
      pl.shootCooldown = 0.22;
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

    // Snapshot vertical velocity before Y collision for reliable enemy stomp checks
    pl.prevVy = pl.vy;

    // Move & Collide X
    pl.x += pl.vx * dt;
    this.resolvePlayerX(pl);

    // Move & Collide Y
    const wasOnGround = pl.onGround;
    const prevBottom = pl.y + pl.h;
    pl.y += pl.vy * dt;
    pl.onGround = false;
    pl.onIce = false;
    this.resolvePlayerY(pl, prevBottom);

    if (!wasOnGround && pl.onGround) {
      pl.squashX = 1.22;
      pl.squashY = 0.8;
      this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h, '#d9d4c7', 5, 45, 180, 2);
    }

    // Run animation timer
    if (pl.onGround && Math.abs(pl.vx) > 15) {
      pl.runAnim += dt * (Math.abs(pl.vx) / 22);
    } else {
      pl.runAnim = 0;
    }

    // Record jump ghost trail for Mario Maker editor view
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

    // Check overlapping pickups, springs, hazards, goal
    this.checkPlayerTriggers(pl);

    // Pit fall respawn
    if (pl.y > this.rows * TILE_SIZE + 32) {
      this.hurtPlayer(99);
    }
  }

  resolvePlayerX(pl) {
    const topR = Math.floor(pl.y / TILE_SIZE);
    const botR = Math.floor((pl.y + pl.h - 0.01) / TILE_SIZE);

    if (pl.vx > 0) {
      const rightC = Math.floor((pl.x + pl.w) / TILE_SIZE);
      for (let r = topR; r <= botR; r++) {
        if (this.isSolid(this.tileAt(rightC, r))) {
          pl.x = rightC * TILE_SIZE - pl.w;
          pl.vx = 0;
          break;
        }
      }
    } else if (pl.vx < 0) {
      const leftC = Math.floor(pl.x / TILE_SIZE);
      for (let r = topR; r <= botR; r++) {
        if (this.isSolid(this.tileAt(leftC, r))) {
          pl.x = (leftC + 1) * TILE_SIZE;
          pl.vx = 0;
          break;
        }
      }
    }
  }

  resolvePlayerY(pl, prevBottom) {
    const leftC = Math.floor((pl.x + 0.5) / TILE_SIZE);
    const rightC = Math.floor((pl.x + pl.w - 0.5) / TILE_SIZE);

    if (pl.vy >= 0) {
      const botR = Math.floor((pl.y + pl.h) / TILE_SIZE);
      let landed = false;
      for (let c = leftC; c <= rightC; c++) {
        const t = this.tileAt(c, botR);
        const tileTop = botR * TILE_SIZE;
        const hitOneWay =
          ONEWAY_TILES.has(t) &&
          prevBottom <= tileTop + 3 &&
          !this.input.down &&
          pl.dropThroughTimer <= 0;
        if (this.isSolid(t) || hitOneWay) {
          if (!landed) {
            pl.y = tileTop - pl.h;
            pl.vy = 0;
            pl.onGround = true;
            landed = true;
          }
          if (t === TILES.ICE) pl.onIce = true;
        }
      }
    } else if (pl.vy < 0) {
      const topR = Math.floor(pl.y / TILE_SIZE);
      const centerX = pl.x + pl.w / 2;
      let bestCol = null;
      let bestDist = Infinity;
      let bestTile = TILES.EMPTY;

      for (let c = leftC; c <= rightC; c++) {
        const t = this.tileAt(c, topR);
        if (this.isSolid(t)) {
          const dist = Math.abs((c + 0.5) * TILE_SIZE - centerX);
          if (dist < bestDist) {
            bestDist = dist;
            bestCol = c;
            bestTile = t;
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
    this.triggerShake(3.5, 0.12);
    this.spawnParticles(c * TILE_SIZE + 8, r * TILE_SIZE + 8, '#8ea2b8', 12, 130, 380, 3);
  }

  checkPlayerTriggers(pl) {
    const leftC = Math.floor(pl.x / TILE_SIZE);
    const rightC = Math.floor((pl.x + pl.w - 0.1) / TILE_SIZE);
    const topR = Math.floor(pl.y / TILE_SIZE);
    const botR = Math.floor((pl.y + pl.h - 0.1) / TILE_SIZE);

    for (let r = topR; r <= botR; r++) {
      for (let c = leftC; c <= rightC; c++) {
        const t = this.tileAt(c, r);
        const cx = c * TILE_SIZE + 8;
        const cy = r * TILE_SIZE + 8;

        if (t === TILES.COIN) {
          this.grid[r][c] = TILES.EMPTY;
          this.coins++;
          this.sfx('coin');
          this.spawnParticles(cx, cy, '#ffd23f', 8, 70, 120, 2);
        } else if (t === TILES.HEART) {
          this.grid[r][c] = TILES.EMPTY;
          pl.hp = Math.min(pl.maxHp, pl.hp + 1);
          this.sfx('powerup');
          this.spawnParticles(cx, cy, '#e84138', 10, 80, 90, 3);
        } else if (t === TILES.CHECKPOINT) {
          if (!this.activeCheckpoint || this.activeCheckpoint.c !== c || this.activeCheckpoint.r !== r) {
            this.activeCheckpoint = { c, r, x: c * TILE_SIZE + 2, y: r * TILE_SIZE + 2 };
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
        } else if (t === TILES.SPRING && pl.vy >= -20) {
          pl.vy = -this.project.physics.jumpPower * 1.48;
          pl.onGround = false;
          pl.onLadder = false;
          pl.dashTimer = 0;
          pl.coyoteTimer = 0;
          pl.jumpCuttable = false;
          pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
          pl.squashX = 0.72;
          pl.squashY = 1.32;
          this.springAnim.set(`${c},${r}`, 0.2);
          this.sfx('spring');
          this.spawnParticles(cx, cy, '#ffd23f', 8, 90, 140, 2);
        } else if (t === TILES.LAVA) {
          // Magma pits respawn cleanly rather than bouncing and falling through into void
          this.hurtPlayer(99);
          return;
        } else if (HAZARD_TILES.has(t)) {
          const respawned = this.hurtPlayer(1);
          if (respawned) return;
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

  hurtPlayer(amount) {
    const pl = this.player;
    if (amount < 50 && pl.invulnTimer > 0) return false;

    pl.hp -= amount;
    pl.dashTimer = 0;
    pl.onLadder = false;
    pl.jumpCuttable = false;
    this.sfx('hurt');
    this.triggerShake(5, 0.2);
    this.spawnParticles(pl.x + pl.w / 2, pl.y + pl.h / 2, '#e84138', 12, 110, 240, 3);

    if (pl.hp <= 0) {
      const target = this.activeCheckpoint || this.spawnPos;
      pl.x = target.x;
      pl.y = target.y;
      pl.vx = 0;
      pl.vy = 0;
      pl.hp = pl.maxHp;
      pl.invulnTimer = 1.2;
      pl.coyoteTimer = 0;
      pl.jumpBufferTimer = 0;
      pl.wallDir = 0;
      pl.wallCoyoteDir = 0;
      pl.wallCoyoteTimer = 0;
      pl.ladderCooldown = 0;
      pl.dropThroughTimer = 0;
      pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
      return true;
    }

    pl.invulnTimer = 1.2;
    pl.vy = -210;
    pl.vx = -pl.facing * 120;
    return false;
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

      // Tile collision
      const c = Math.floor((b.x + b.w / 2) / TILE_SIZE);
      const r = Math.floor((b.y + b.h / 2) / TILE_SIZE);
      const t = this.tileAt(c, r);
      if (this.isSolid(t)) {
        if (t === TILES.CRACKED) {
          this.shatterBlock(c, r);
        } else {
          this.spawnParticles(b.x + 3, b.y + 2, '#73c8ff', 5, 70, 40, 2);
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      // Enemy hit
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (this.aabb(b, e)) {
          e.hp -= 1;
          e.hurtTimer = 0.14;
          this.projectiles.splice(i, 1);
          if (e.hp <= 0) {
            e.alive = false;
            this.sfx('break');
            this.triggerShake(3, 0.1);
            this.spawnParticles(e.x + e.w / 2, e.y + e.h / 2, '#ff8c42', 14, 125, 220, 3);
          } else {
            this.sfx('stomp');
            this.spawnParticles(e.x + e.w / 2, e.y + e.h / 2, '#73c8ff', 6, 85, 80, 2);
          }
          break;
        }
      }
    }
  }

  updateEnemies(dt) {
    const pl = this.player;
    const prevPlayerVy = pl.prevVy;
    let stompedThisFrame = false;

    for (const e of this.enemies) {
      if (!e.alive) continue;

      // Activate only once near player so off-screen enemies don't suicide before arrival
      if (!e.activated) {
        if (Math.abs(e.x - pl.x) < 270) {
          e.activated = true;
        } else {
          continue;
        }
      }

      if (e.hurtTimer > 0) e.hurtTimer = Math.max(0, e.hurtTimer - dt);
      const prevEnemyY = e.y;

      if (e.type === TILES.ENEMY_FLYER) {
        e.phase += dt * 3.4;
        e.x += e.vx * dt;
        e.y = e.startY + Math.sin(e.phase) * 14;

        // Keep Flyer patrolling within ±5.5 tiles of home and push cleanly out of solid walls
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
        if (this.isSolid(this.tileAt(checkC, midR))) {
          e.x = e.vx > 0 ? checkC * TILE_SIZE - e.w : (checkC + 1) * TILE_SIZE;
          e.vx = -e.vx;
        }
      } else {
        // Grounded enemies: check hop trigger BEFORE applying gravity
        if (e.type === TILES.ENEMY_HOPPER) {
          e.hopTimer -= dt;
          if (e.hopTimer <= 0 && e.onGround) {
            e.vy = -255;
            e.onGround = false;
            e.hopTimer = 1.15;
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
          if (this.isSolid(this.tileAt(sideC, r))) {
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
            if (this.isSolid(t) || ONEWAY_TILES.has(t)) {
              e.y = floorR * TILE_SIZE - e.h;
              e.vy = 0;
              e.onGround = true;
              break;
            }
          }
          // Edge-Smart enemy checks ledge ahead (and avoids 60Hz jitter on 1-tile pillars)
          if (e.onGround && e.type === TILES.ENEMY_EDGE) {
            const aheadC = Math.floor((e.vx > 0 ? e.x + e.w + 2 : e.x - 2) / TILE_SIZE);
            const behindC = Math.floor((e.vx > 0 ? e.x - 2 : e.x + e.w + 2) / TILE_SIZE);
            const belowAhead = this.tileAt(aheadC, floorR);
            const belowBehind = this.tileAt(behindC, floorR);
            const hasAhead = this.isSolid(belowAhead) || ONEWAY_TILES.has(belowAhead);
            const hasBehind = this.isSolid(belowBehind) || ONEWAY_TILES.has(belowBehind);
            if (!hasAhead && hasBehind) {
              e.vx = -e.vx;
            } else if (!hasAhead && !hasBehind) {
              e.x = Math.floor((e.x + e.w / 2) / TILE_SIZE) * TILE_SIZE + 1;
            }
          }
        } else {
          const ceilR = Math.floor(e.y / TILE_SIZE);
          for (let c = leftC; c <= rightC; c++) {
            if (this.isSolid(this.tileAt(c, ceilR))) {
              e.y = (ceilR + 1) * TILE_SIZE;
              e.vy = 0;
              break;
            }
          }
        }

        // Cull enemies that fall into pits/lava
        if (e.y > this.rows * TILE_SIZE + 64) {
          e.alive = false;
          continue;
        }
      }

      // Player vs Enemy interaction
      if (this.aabb(pl, e)) {
        const playerFalling = prevPlayerVy > 0 || stompedThisFrame || pl.stompGraceTimer > 0;
        const playerAbove = pl.y + pl.h - Math.max(0, prevPlayerVy) * dt <= Math.min(e.y, prevEnemyY) + 8;
        const isStomp = pl.abilities.stomp && playerFalling && (playerAbove || stompedThisFrame);

        if (isStomp) {
          e.alive = false;
          stompedThisFrame = true;
          pl.stompGraceTimer = 0.08;
          pl.vy = this.input.jump || this.input.up
            ? -this.project.physics.jumpPower * 0.95
            : -this.project.physics.jumpPower * 0.62;
          pl.jumpCuttable = false;
          pl.dashTimer = 0;
          pl.airJumpsLeft = pl.abilities.doubleJump ? 1 : 0;
          pl.squashX = 1.25;
          pl.squashY = 0.78;
          this.sfx('stomp');
          this.triggerShake(2.5, 0.09);
          this.spawnParticles(e.x + e.w / 2, e.y + e.h / 2, '#ffd23f', 10, 100, 240, 3);
        } else {
          this.hurtPlayer(1);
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

    // Fit level cleanly with generous horizontal visibility on narrow mobile portrait screens
    const worldH = this.rows * TILE_SIZE;
    const worldW = this.cols * TILE_SIZE;
    const minScale = viewW < 520 ? 1.5 : 2;
    let rawScale = Math.max(minScale, Math.min(3.5, viewH / worldH));
    if (viewW < 520) {
      rawScale = Math.max(1.5, Math.min(rawScale, viewW / (14 * TILE_SIZE)));
    }
    const scale = Math.round(rawScale * 2) / 2; // snap to 0.5x steps to minimize pixel shimmer
    const visW = viewW / scale;
    const visH = viewH / scale;

    // Framerate-independent smooth camera follow
    const targetCamX = Math.max(
      0,
      Math.min(Math.max(0, worldW - visW), this.player.x + this.player.facing * 24 - visW * 0.45)
    );
    const targetCamY = Math.max(
      0,
      Math.min(Math.max(0, worldH - visH), this.player.y - visH * 0.55)
    );
    const camAlpha = 1 - Math.exp(-9 * Math.min(0.05, frameDt));
    this.camX += (targetCamX - this.camX) * camAlpha;
    this.camY += (targetCamY - this.camY) * camAlpha;

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0) {
      shakeX = Math.round((Math.random() - 0.5) * 2 * this.shakeMag);
      shakeY = Math.round((Math.random() - 0.5) * 2 * this.shakeMag);
    }

    drawWorldBackground(ctx, this.project.theme, this.camX * scale, viewW, viewH, this.time);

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
        const x = c * TILE_SIZE;
        let y = r * TILE_SIZE;
        const key = `${c},${r}`;

        // Gentle bob for coins, hearts, upgrades
        if (
          t === TILES.COIN ||
          t === TILES.HEART ||
          t === TILES.POWER_BLASTER ||
          t === TILES.POWER_DOUBLEJUMP ||
          t === TILES.POWER_DASH
        ) {
          y += Math.sin(this.time * 4.5 + c * 0.7) * 1.5;
        }

        // Bump offset for ? blocks / bricks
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

        // Active checkpoint beacon glow
        if (t === TILES.CHECKPOINT && this.activeCheckpoint && this.activeCheckpoint.c === c && this.activeCheckpoint.r === r) {
          ctx.fillStyle = 'rgba(123, 224, 90, 0.35)';
          ctx.fillRect(x + 4, y + 1, 8, 8);
        }
      }
    }

    // Draw enemies
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const spriteKey =
        e.type === TILES.ENEMY_WALKER ? 'enemy_walker' :
        e.type === TILES.ENEMY_EDGE ? 'enemy_edge' :
        e.type === TILES.ENEMY_HOPPER ? 'enemy_hopper' : 'enemy_flyer';
      const spr = this.spriteRenderer.getCanvas(spriteKey);
      if (spr) {
        ctx.save();
        ctx.translate(Math.floor(e.x + e.w / 2), Math.floor(e.y + e.h / 2));
        if (e.vx > 0) ctx.scale(-1, 1);
        if (e.hurtTimer > 0) ctx.globalAlpha = 0.55;
        ctx.drawImage(spr, -TILE_SIZE / 2, -TILE_SIZE / 2 - 1);
        ctx.restore();
      }
    }

    // Draw blaster bolts
    for (const b of this.projectiles) {
      ctx.fillStyle = '#73c8ff';
      ctx.fillRect(Math.floor(b.x - 1), Math.floor(b.y - 1), b.w + 2, b.h + 2);
      ctx.fillStyle = '#fff9d6';
      ctx.fillRect(Math.floor(b.x), Math.floor(b.y), b.w, b.h);
    }

    // Draw hero
    const pl = this.player;
    const blinkHide = pl.invulnTimer > 0 && Math.floor(pl.invulnTimer * 18) % 2 === 0;
    if (!blinkHide) {
      let heroKey = 'hero_idle';
      if (!pl.onGround && !pl.onLadder) heroKey = 'hero_jump';
      else if ((Math.abs(pl.vx) > 15 || (pl.onLadder && Math.abs(pl.vy) > 10)) && Math.floor(this.time * 9) % 2 === 0) heroKey = 'hero_run';

      const heroSpr = this.spriteRenderer.getCanvas(heroKey);
      if (heroSpr) {
        ctx.save();
        ctx.translate(Math.floor(pl.x + pl.w / 2), Math.floor(pl.y + pl.h));
        ctx.scale(pl.facing * pl.squashX, pl.squashY);
        ctx.drawImage(heroSpr, -TILE_SIZE / 2, -TILE_SIZE);
        ctx.restore();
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

    // Draw crisp NES/SNES HUD overlay
    this.renderHud(ctx, viewW, viewH);
  }

  spriteKeyForTile(t, key) {
    if (t === TILES.QUESTION && this.usedQuestions.has(key)) return 'question_used';
    switch (t) {
      case TILES.GRASS: return 'grass';
      case TILES.DIRT: return 'dirt';
      case TILES.BRICK: return 'brick';
      case TILES.STONE: return 'stone';
      case TILES.QUESTION: return 'question';
      case TILES.CRACKED: return 'cracked';
      case TILES.PLATFORM: return 'platform';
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

    const useNumericHp = compact && pl.maxHp > 4;
    let coinX;
    let leftPillW;

    if (useNumericHp) {
      const hpStr = `${pl.hp}/${pl.maxHp}`;
      const hpTextW = ctx.measureText(hpStr).width;
      coinX = pad + 8 + iconSize + 4 + hpTextW + 10;
      leftPillW = coinX - pad + iconSize + 4 + coinTextW + 10;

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
      leftPillW = coinX - pad + iconSize + 4 + coinTextW + (compact ? 10 : 14);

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

    // Coin count
    if (coinSpr) ctx.drawImage(coinSpr, coinX, iconY, iconSize, iconSize);
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(coinStr, coinX + iconSize + 4, textY);

    // Right HUD pill: Active Abilities (full width) + Timer
    const badges = [];
    if (!compact) {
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

    ctx.restore();
  }
}
