# Retro Platformer Studio

An NES/SNES-inspired, no-code 2D pixel-art platformer engine & game studio designed for young creators leveling up from Scratch—combining **Super Mario** platforming and **Metroid** exploration with a Chromebook-friendly (trackpad & touchscreen) workflow.

## Live Demo (GitHub Pages)
Once merged to `main` and GitHub Pages is set to **GitHub Actions** (Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**), the studio auto-deploys to:

`https://jpc0001.github.io/retro-platformer-studio/`

## Features
- **Big Multi-Room Level & World Editor (Up to 320×64 × 8 Rooms):** Scrolling `16×16` pixel tilemap with Paint, Box Fill, Erase, Eyedropper, **Link (Visual Wiring)**, Pan, `0.75×–4.5×` Zoom, **Interactive Mini-Map Navigator**, **One-Click Room Resizer** (`+24 Wide →`, `+12 Sky ↑`, `+12 Cave ↓`, size presets & custom W×H with Undo), Undo/Redo, 4 retro background themes, a bottom **World Strip** for up to **8 linked rooms per game** connected via **Warp Doors**, **6 playable premade levels** (*Crateria Kingdom* 2-room adventure, *Mario Marathon* 200-wide course, *Brinstar Tower* 80×48 vertical shaft, *Volcano Fortress* 2-room boss keep, *Metroid Cavern*, *Sky Castle Run*) + *Blank Canvas*, and a Mario Maker–style **Jump Trail**.
- **Mario & Metroid Contraptions + Visual Wiring:** Tap the **Link (`L`)** tool to wire **Floor Switches** to **Blast/Switch Gates** or **Moving Platforms**, set **Moving Platform** travel paths & speed, link **Warp Doors** between rooms, write custom messages on **Readable Signs**, and place **Gold Keys & Key Doors** and **Crumbling Blocks**.
- **60 FPS Mario + Metroid Engine & Arena Bosses:** Variable jump height, coyote time, jump buffering, 7 enemy types (**Walker**, **Shell Patrol**, **Alien Hopper**, **Metroid Flyer**, **Swoop Chaser**, **Plasma Turret**, and giant `2×` multi-HP **Arena Boss** with Boss Health Bar), `?` Mystery Blocks, **SNES Cape Feather** (P-Meter sprint takeoff, mid-air gliding, pull-back swooping & Cape Spin), **Arm Cannon Blaster**, **Cracked Breakable Blocks**, **Power-Up Pedestals** (Cape Feather, Arm Cannon, Space Jump Boots, Speed Dash Core), Springs, Checkpoints, Lava/Spikes, and an optional on-screen **Touch Pad**.
- **Live 16×16 Pixel Art Studio:** Repaint 5 auto-animated Hero frames (`Idle`, `Run 1`, `Run 2`, `Jump`, `Shoot` with onion-skinning), all 7 Enemies/Bosses, Contraptions, and Tiles using NES/SNES palettes, symmetry mirror, and flood fill—changes appear live in your level.
- **Hero Physics & Enemy Designer:** Instant console feel presets (*Mario × Metroid*, *Classic SNES Mario*, *Super Metroid*, *Hyper Runner*), hero physics sliders, ability toggles, plus per-enemy **HP**, **Speed**, **Stompable**, and **Blastable** tuning.
- **8-Bit Sound Lab:** Customizable procedural Web Audio API retro SFX (`Jump`, `Coin`, `Blaster`, `Block Break`, `Stomp`, `Spring`, `Cape Swoop`, `Switch / Door`, `Power-Up`, `Hurt`, `Win`).
- **My Games Library (Multiple Save Slots & Cloning):** Store up to 40 games locally in your browser with live pixel-art preview thumbnails, one-click **Clone** (Scratch-style remixing), inline renaming, quick play, and non-destructive `.json` Export/Import.
- **Cloud Arcade & Centralized Level Key-Value Store:** Publish games with short arcade codes (e.g. `MARIO-7K3P`) and safe centralized key-value settings (`difficulty`, `tagline`, `author`, `parTime`, plus live gameplay overrides like `gravityOverride`, `runSpeedOverride`, and `capeEnabled`). Backed by Firestore (`retro-studio-db`), Google Sign-In for publishing/ownership, and audited least-privilege security rules (`firestore.rules`).
- **Standalone Android APK Player (`android/`):** A dedicated Kotlin + AndroidX `WebViewAssetLoader` landscape handheld player app that fetches published Cloud Arcade levels & live key-value overrides, caches played levels for offline play, supports Bluetooth/USB gamepads and native haptics, and ships with built-in worlds—with 100% engine parity (including SNES Cape Feather). Built automatically via `.github/workflows/build-android-apk.yml`.
- **Safe Serverless Shareable Links (`#play=v2.` & legacy `#play=v1.`):** Click **Share** to generate a compact multi-room share link (delta-encoded & deflated in the browser, \$0 storage). Friends open shared links in a **read-only memory sandbox** (strict CSP, zip-bomb cap, prototype-pollution guard, enemy cap) that never touches their saved games unless they click **Save Copy to My Games**.
- **Mobile Handheld Player (Portrait Game Boy & Landscape GBA):** Opening a game or shared link on a phone switches into a dedicated handheld console—with an unobstructed top screen + docked tactile controller deck in portrait, full-bleed controls in landscape, continuous sliding multi-touch D-Pad, ability-aware `FIRE`/`DASH`/`SPIN` buttons that pop in when unlocked, and a **Tap to Play** iOS audio-unlock screen.

## Playtest Controls
| Action | Keyboard | Touchscreen |
| :--- | :--- | :--- |
| Move | `←` `→` or `A` `D` | Sliding D-Pad `◀` `▶` |
| Climb / Warp / Swoop / Drop | `↑` `↓` or `W` `S` | Sliding D-Pad `▲` `▼` |
| Jump / Hold to Cape Glide | `Space`, `Z`, `W`, or `↑` | On-screen `JUMP` (hold to glide) |
| Fire Arm Cannon | `X` or `J` | On-screen `FIRE` |
| Cape Spin / Air Dash | `C`, `Shift`, or `K` | On-screen `SPIN` / `DASH` |
| Flip Edit ↔ Play | `P` or `Ctrl+Enter` (`Esc` to exit play) | Top `PLAY` / `EDIT` button |
| Restart Run | `R` | `↻ Restart` button |

## Run Locally, Tests & Android APK Build
Install dependencies, bundle the self-hosted Firebase SDK, and run the studio server (Node 22+):

```bash
npm install
npm run build
npm start
```

Run the codec, security, multi-room store, and centralized level key-value unit tests:

```bash
npm test
```

Build the standalone Android `.apk` locally (requires JDK 21 + Android SDK 35):

```bash
npm run build
npm run sync:android
gradle -p android assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

## Documentation
- [Requirements Spec & Design (v2)](docs/SPEC.md)
