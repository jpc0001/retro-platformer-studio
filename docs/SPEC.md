# Retro 2D Platformer Engine & Studio — Requirements Spec & Design (v2)

## 1. Vision & Target User

**Target Creator:** A 12-year-old Scratch creator who loves **character and level design**, grew up playing **NES/SNES Mario & Metroid**, loves **retro pixel art**, prefers **visual creation over text coding**, and uses a **Chromebook (trackpad + touchscreen)**.

**The Problem with Staying in Scratch:**
Kids often end up rebuilding variations of the same game in Scratch because:
- **Repetitive boilerplate:** Gravity, floor/wall collisions, and scrolling cameras have to be wired up manually every time.
- **Tiny worlds:** Multi-screen scrolling levels and interconnected rooms are clunky to build.
- **Tedious art-to-code wiring:** Managing multi-frame animations (`Idle`, `Run`, `Jump`, `Shoot`) and hitboxes takes a lot of busywork.
- **Hard to scale mechanics:** Adding power-ups, breakable blocks, blaster shots, switches, locked doors, varied enemies, and boss fights quickly becomes a tangle of broadcasts and variables.

**The Goal:**
Build a **"Super Mario Maker × Metroid Maker"** 2D pixel-art studio where the engine handles the hard plumbing automatically (crisp 60 FPS NES/SNES-style physics, scrolling camera, collisions, animation playback, particles, chiptune SFX) while giving him **100% creative ownership** over characters, tiles, levels, power-ups, and contraptions—with zero text coding and first-class Chromebook trackpad/touch support.

---

## 2. Design Pillars

1. **Instant Playtest Loop:** Switching between **Edit** and **Play** takes one tap/click (or hotkey) with zero compile wait.
2. **NES/SNES Soul (Mario + Metroid DNA):** Supports both classic stage-based Mario platforming (stompable enemies, `?` blocks, springs, coins, pipes/goals) and Metroid-style exploration (blaster shots, breakable blocks, ability upgrades like Double Jump / High-Jump Boots / Charge Beam, color-coded doors, interconnected rooms).
3. **Everything Is Editable:** Pre-loaded 16×16 retro pixel art gets him playing in 2 minutes, and *every* hero, enemy, weapon shot, and tile can be repainted or customized.
4. **Chromebook Trackpad & Touch First:** No awkward right-click-drag requirements. Dedicated large tap-friendly tool buttons (`Paint`, `Erase`, `Pan`, `Fill`, `Pick`), easy zoom buttons (`+`/`-`), and smooth drawing with either a finger, stylus, or trackpad.
5. **Game Feel Built In:** Pro platformer touches—**coyote time**, **jump buffering**, variable jump height (tap for short hop, hold for full jump like Mario/Metroid), squash-and-stretch, dust puffs, and screen shake—work out of the box.
6. **Visual Logic, Zero Syntax:** Mechanics are controlled with sliders, toggles, visual wires (Switch → Door), and Scratch-inspired `WHEN → DO` rule cards.

---

## 3. Core Modules (The Four Studios)

```mermaid
flowchart LR
    subgraph Studio["NES/SNES 2D Platformer Studio"]
        A["🎨 Pixel Art & Animation Studio\n(16×16 NES/SNES Palettes)"]
        B["🗺️ Level & World Editor\n(Tilemap, Mario+Metroid Objects, Wiring)"]
        C["⚙️ Hero Feel, Power-Ups & Rules\n(Physics, Upgrades, Enemies, WHEN→DO)"]
        D["🔊 8-Bit / 16-Bit Sound Lab\n(Retro Synth SFX)"]
    end

    A --> B
    C --> B
    D --> B
    B <-->|"Instant 1-Tap Toggle"| P["▶ Live Playtest Engine\n(60 FPS Physics + Camera + Ghost Trail)"]
    P --> E["💾 Save JSON / Export Playable Game"]
```

### Module A: Level & World Editor ("The Canvas")
* **Scrolling Grid Tilemap:** Multi-screen levels (e.g., `80 × 18` tiles, expandable) with crisp `16×16` NES/SNES pixel tiles, zoom controls, undo/redo, and tap/trackpad-friendly tools (`Brush`, `Box Fill`, `Bucket`, `Eraser`, `Pan Hand`, `Eyedropper`).
* **Layer System:**
  * *Background:* Retro NES/SNES sky & cavern themes (Overworld Blue, Underground Cavern, Starry Alien Planet, Castle Lava) with subtle parallax.
  * *World Layer:* Solid terrain, one-way platforms, ladders, bouncy springs, ice, spikes/lava, and **breakable/destructible blocks** (cracked brick/missile blocks!).
  * *Decor Layer:* Non-colliding background props (pipes, alien vines, torches, bushes, signs).
* **Mario + Metroid Interactive Objects:**
  * *Mario Classics:* Player Spawn, Goal Flag/Portal, Coins, `?` Mystery Blocks (drop coin or power-up when bonked from below), Checkpoints, Springs, Crumbling Platforms, Moving Platforms (visual path tool).
  * *Metroid Classics:* **Breakable Blocks** (shatter when shot or stomped), **Power-Up Pedestals** (unlock Blaster, Double Jump, Dash, or Super Jump mid-level!), **Color-Coded Doors & Keys/Switches** (Red/Blue/Green blast-open or switch-open doors), **Health/Energy Pickups**, **Save/Recharge Stations**, and **Room Doors / Warp Pipes** linking rooms together.
* **Visual Wiring Mode:** Tap a Switch and tap a Door or Moving Platform to connect them with a glowing dotted wire—no variables needed.
* **Jump Ghost Trail:** Switching back from Playtest to Edit shows a faint dotted trail of his last jump arc so he can tune jumps visually.
* **Multi-Room / Multi-Level Strip:** Manage multiple levels or interconnected Metroid-style rooms in a bottom strip.

### Module B: Pixel Art & Animation Studio ("The Workshop")
* **NES/SNES Pixel Editor:** Crisp `16×16` grid (with optional `16×24` or `32×32` for tall heroes & bosses), curated **NES 8-bit** and **SNES 16-bit** color palettes (plus custom colors), pencil, eraser, bucket fill, horizontal mirror/symmetry toggle, undo/redo, and tap-friendly pixel cells for Chromebook touchscreens.
* **Auto-Wired Animation Slots:** Paint directly into labeled slots—no animation code required:
  * *Hero:* `Idle`, `Run` (2–4 frames), `Jump`, `Fall`, `Shoot`
  * *Enemies:* `Move` (2 frames), `Hurt/Stomped`
  * *Tiles & Pickups:* Coins, `?` blocks, breakable bricks, energy orbs, blast doors
* **Onion-Skinning:** Faintly displays the previous animation frame underneath so drawing walk cycles is intuitive.
* **Custom Tile Creator:** Paint any custom `16×16` block and tag its physics (`Solid`, `One-Way`, `Breakable`, `Hazard`, `Bouncy`, `Slippery`, `Climbable`, `Decor`).

### Module C: Hero Feel, Power-Ups & Enemies ("The Brain")
* **Hero "Feel" Lab:**
  * *NES/SNES Presets:* `Classic Mario` (snappy run, variable jump, stomp), `Super Metroid` (floatier high jump, arm cannon, wall jump), `Speedrunner` (fast run + air dash), `Low-Gravity Moon`.
  * *Physics Sliders:* Run Speed, Jump Height, Gravity, Air Control.
  * *Ability & Power-Up Toggles:* Start with or unlock via in-level pedestals:
    * **Stomp Enemies** (Mario-style bounce off enemy heads)
    * **Arm Cannon / Blaster** (shoot pixel energy bolts; breaks cracked blocks & damages enemies)
    * **Double Jump / Space Jump**
    * **Wall Slide & Wall Jump**
    * **Air Dash**
* **Enemy Designer:** Pick a custom pixel sprite, choose an AI archetype, and tune speed & HP:
  * `Walker` (Goomba/Zoomer style, turns at walls)
  * `Edge-Smart Walker` (Koopa style, turns at ledges)
  * `Hopper` (jumps periodically)
  * `Flyer` (Metroid/Ripper sine-wave hover)
  * `Chaser` (swoops/moves toward hero when nearby)
  * `Turret` (fires slow dodgeable pixel orbs)
  * Traits: Stompable (`Yes/No`), Vulnerable to Blaster (`Yes/No`), Health (`1` for grunts, `3–10` for bosses).
* **Visual Rule Cards (Phase 3):** Scratch-inspired `WHEN [Trigger] → DO [Action]` cards for custom boss phases, secret rooms, and custom win conditions.

### Module D: 8-Bit / 16-Bit Sound & Juice ("The Polish")
* **Retro NES/SNES SFX Synth:** Web Audio API square/triangle/noise synthesizer with instant presets (`Jump`, `Coin`, `Blaster`, `Block Break`, `Stomp`, `Power-Up`, `Door Open`, `Hurt`, `Win`) and 3 simple sliders (*Pitch*, *Length*, *8-Bit Crunch*).
* **Juice Toggles:** Pixel dust puffs on land/turn, brick shatter debris, blaster muzzle flash, enemy flash on hit, screen shake, and victory fanfare.

---

## 4. Chromebook-Friendly UX & Controls

* **Editor Controls (Trackpad + Touchscreen):**
  * Zero reliance on right-click or middle-click—explicit mode buttons (`Paint`, `Erase`, `Fill`, `Pick`, `Pan`) with keyboard shortcuts (`B`, `E`, `G`, `I`, `Space` to pan) for when he uses the keyboard.
  * Generous hit targets (≥ 40px buttons) for touchscreen tapping.
  * Clear Zoom (`-` / `100%` / `+`) and Undo/Redo buttons always visible.
* **Playtest Controls:**
  * **Keyboard (Chromebook primary):** `Arrow Keys` or `WASD` to move, `Space` / `Z` / `W` to jump, `X` / `J` to fire Blaster, `Shift` / `K` to Dash, `Esc` or `Tab` to flip back to Edit.
  * **Optional On-Screen Touch D-Pad + A/B Buttons:** Toggleable for tablet/touchscreen playtesting.

---

## 5. Technical Architecture

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Stack** | Clean Vite + TypeScript (or vanilla ES Modules) HTML5 Canvas Web App | Runs directly in Chrome on a Chromebook with zero installation; clean modular structure in Git; easy to deploy to GitHub Pages later so he can open it from a bookmark anytime. |
| **Rendering** | 2D Canvas (`imageSmoothingEnabled = false`) | Razor-sharp NES/SNES pixel art at integer scaling, smooth 60 FPS scrolling, particle overlays, and jump ghost trails. |
| **Physics** | Fixed-timestep (60 Hz) AABB tile & entity physics + Coyote Time + Jump Buffer + Variable Jump | Rock-solid Mario/Metroid feel without clipping or sticky ledges. |
| **Audio** | Native Web Audio API 8-bit synth (Pulse, Triangle, Noise channels) | Authentic NES feel with zero external audio asset dependencies. |
| **Storage** | Clean `.json` project format + `localStorage` autosave | Portable save files that work cleanly on a Chromebook's Downloads/Drive folder. |
| **Sharing** | Standalone `.html` export + optional GitHub Pages hosting | Lets him play on his Chromebook via URL or email standalone games to friends/family. |

---

## 6. Phased Build Roadmap

### Phase 1: Playable Core Prototype (MVP)
- 60 FPS Mario + Metroid platformer engine (scrolling camera, variable jump, coyote time, jump buffer, stomp + arm cannon blaster, breakable blocks, particles, squash & stretch, jump ghost trail).
- Chromebook-friendly Level Editor (`Paint`, `Erase`, `Box`, `Pan`, `Zoom`, `Undo/Redo`) with starter NES/SNES tiles, coins, `?` blocks, breakable blocks, springs, spikes, enemies, power-up pickups, spawn, and goal.
- Live `16×16` Pixel Art Editor with curated NES/SNES palettes (paint Hero, Enemy, and Tile art and see changes live in-game).
- Hero Feel Lab (`Classic Mario`, `Super Metroid`, `Speedrunner`, `Moon` presets + sliders + Double Jump / Blaster / Wall Jump / Dash toggles).
- Procedural 8-bit Web Audio SFX.
- Instant `Edit ↔ Play` toggle + Save/Load `.json` project.

### Phase 2: Metroid Rooms, Contraptions & Animation
- Multi-frame sprite animation editor (`Idle`, `Run`, `Jump`, `Shoot`) with onion-skinning.
- Multi-room / multi-level World Strip with **Warp Pipes & Blast Doors** linking rooms together.
- Moving platforms (drawn paths), Switches & Locked Doors (visual wiring), Keys, Checkpoints, Crumbling blocks, Readable Signs.
- Full Enemy Designer (Walker, Edge-Smart, Hopper, Flyer, Chaser, Turret, multi-HP Bosses).

### Phase 3: Visual Rules, Chiptune Music & Sharing
- Scratch-inspired `WHEN → DO` Rule Cards for custom mechanics and boss fights.
- Simple 8-bit chiptune loop sequencer for background music.
- One-click **Export Standalone `.html` Game** (plus GitHub Pages deployment for easy Chromebook access).
