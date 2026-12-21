# Retro Arcade — Cross-Platform Desktop & Steam Build

Packages **Retro Arcade Player + Level Studio** as a native offline-capable Electron app for **Windows**, **macOS**, and **Linux / Steam Deck** with full controller support (Xbox, PlayStation, Nintendo Switch Pro, 8BitDo, Steam Deck), dual-rumble haptics, borderless fullscreen, and an optional Steamworks SDK bridge.

## Controller Layout
- **Lobby:** `D-Pad / Left Stick` browse levels · `A / ✕` Play · `Y / △` Random Level · `LB / RB` switch tabs
- **In-Game:** `D-Pad / Left Stick` Move & Climb · `A / B` Jump & Cape Glide · `X / □` Arm Cannon · `Y / LB` Cape Spin · `RB / RT` Air Dash · `Start` Pause Menu · `Select / View` Quick Restart
- **Window:** `F11` or `Alt+Enter` toggles fullscreen

## Run Locally
From the repository root:
```bash
npm install
npm run build
npm run sync:desktop
cd desktop
npm install
npm start            # Launches borderless fullscreen
npm run start:windowed
```

## Download Prebuilt Binaries (Windows / macOS / Steam Deck)
Every push to `main` builds ready-to-run artifacts in GitHub Actions (**Build Desktop & Steam Packages**):
- **Windows:** `retro-arcade-windows-x64` (`.exe` portable + installer)
- **Steam Deck / Linux:** `retro-arcade-linux-steamdeck` (`.AppImage` + `.tar.gz`)
- **macOS:** `retro-arcade-macos` (`.dmg` + `.zip`)

### Play on Steam / Steam Deck for Free (Non-Steam Game)
1. Download the Windows `.exe` or Linux/Steam Deck `.AppImage` from GitHub Actions.
2. On Steam Deck (Desktop Mode): right-click the `.AppImage` → **Properties → Permissions → Is Executable**, then right-click → **Add to Steam**.
3. Switch back to Gaming Mode — Retro Arcade launches directly in fullscreen with full Steam Deck controller + rumble support!

## Enabling Steamworks SDK (When Publishing on Steam)
1. Install `steamworks.js` inside `desktop/`:
   ```bash
   cd desktop && npm install steamworks.js
   ```
2. Place your Steam App ID in `desktop/steam_appid.txt` (or set `STEAM_APP_ID` in the environment).
3. `desktop/steamBridge.js` automatically initializes the Steam Overlay and unlocks achievements (`FIRST_CLEAR`, `ALL_COINS`) whenever courses are cleared.
