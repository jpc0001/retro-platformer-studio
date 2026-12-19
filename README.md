# Retro Platformer Studio

An NES/SNES-inspired, no-code 2D pixel-art platformer engine & game studio designed for young creators leveling up from Scratch—combining **Super Mario** platforming and **Metroid** exploration with a Chromebook-friendly (trackpad & touchscreen) workflow.

## Live Demo (GitHub Pages)
Once merged to `main` and GitHub Pages is set to **GitHub Actions** (Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**), the studio auto-deploys to:

`https://jpc0001.github.io/retro-platformer-studio/`

## What's in the Phase 1 Prototype
- **Level & World Editor:** Scrolling `16×16` pixel tilemap with Paint, Box Fill, Erase, Eyedropper, Pan, Zoom, Undo/Redo, 4 retro background themes, 3 playable starter levels (*Crateria Kingdom*, *Metroid Cavern*, *Sky Castle Run*), and a Mario Maker–style **Jump Trail**.
- **60 FPS Mario + Metroid Engine:** Variable jump height, coyote time, jump buffering, stompable enemies (4 AI types), `?` Mystery Blocks, **Arm Cannon Blaster**, **Cracked Breakable Blocks**, **Power-Up Pedestals** (Arm Cannon, Space Jump Boots, Speed Dash Core), Springs, Checkpoints, Lava/Spikes, and an optional on-screen **Touch Pad** for Chromebook touchscreens.
- **Live 16×16 Pixel Art Studio:** Repaint the Hero (`Idle`, `Run`, `Jump` with onion-skinning), Enemies, and Tiles using NES/SNES palettes, symmetry mirror, and flood fill—changes appear live in your level.
- **Hero & Feel Lab:** Instant presets (*Mario × Metroid*, *Classic NES Mario*, *Super Metroid*, *Hyper Runner*) plus physics sliders and ability toggles.
- **8-Bit Sound Lab:** Customizable procedural Web Audio API retro SFX (`Jump`, `Coin`, `Blaster`, `Block Break`, `Stomp`, `Spring`, `Power-Up`, `Hurt`, `Win`).
- **My Games Library (Multiple Save Slots & Cloning):** Store up to 40 games locally in your browser with live pixel-art preview thumbnails, one-click **Clone** (Scratch-style remixing), inline renaming, quick play, and non-destructive `.json` Export/Import.
- **Safe Serverless Shareable Links:** Click **Share** to generate a compact `#play=v1.` link (delta-encoded & deflated in the browser, \$0 storage). Friends open shared links in a **read-only memory sandbox** (strict CSP, zip-bomb cap, prototype-pollution guard, enemy cap) that never touches their saved games unless they click **Save Copy to My Games**.
- **Mobile Handheld Player (Portrait Game Boy & Landscape GBA):** Opening a game or shared link on a phone switches into a dedicated handheld console—with an unobstructed top screen + docked tactile controller deck in portrait, full-bleed controls in landscape, continuous sliding multi-touch D-Pad, ability-aware `FIRE`/`DASH` buttons that pop in when unlocked, and a **Tap to Play** iOS audio-unlock screen.

## Playtest Controls
| Action | Keyboard | Touchscreen |
| :--- | :--- | :--- |
| Move | `←` `→` or `A` `D` | On-screen `◀` `▶` |
| Climb Ladder / Drop Ledge | `↑` `↓` or `W` `S` | On-screen `▲` `▼` |
| Jump | `Space`, `Z`, `W`, or `↑` | On-screen `JUMP` |
| Fire Arm Cannon | `X` or `J` | On-screen `FIRE` |
| Air Dash | `Shift` or `K` | On-screen `DASH` |
| Flip Edit ↔ Play | `P` or `Ctrl+Enter` (`Esc` to exit play) | Top `PLAY` / `EDIT` button |
| Restart Run | `R` | `↻ Restart` button |

## Run Locally & Tests
No build step or dependencies required—serve the repo root with any static HTTP server:

```bash
python3 -m http.server 8080
```

Run the codec & security unit tests (Node 22+):

```bash
node --test tests/shareCodec.test.mjs
```

Then open `http://localhost:8080`.

## Documentation
- [Requirements Spec & Design (v2)](docs/SPEC.md)
