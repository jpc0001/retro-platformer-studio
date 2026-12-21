import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Optional Steamworks SDK bridge (via steamworks.js).
 * Automatically initializes when steamworks.js is installed AND a Steam App ID is
 * configured via STEAM_APP_ID env var or steam_appid.txt. Otherwise runs cleanly
 * in standalone / Non-Steam Game mode with zero errors.
 */
export async function initSteamBridge() {
  const state = {
    available: false,
    appId: null,
    playerName: null,
    unlockedAchievements: new Set(),
    client: null,
  };

  let appId = Number(process.env.STEAM_APP_ID) || null;
  if (!appId) {
    const candidates = [
      resolve(process.cwd(), 'steam_appid.txt'),
      resolve(__dirname, 'steam_appid.txt'),
    ];
    for (const file of candidates) {
      if (existsSync(file)) {
        const parsed = Number(readFileSync(file, 'utf8').trim());
        if (Number.isInteger(parsed) && parsed > 0) {
          appId = parsed;
          break;
        }
      }
    }
  }

  if (!appId) {
    return createBridgeHandle(state);
  }

  try {
    const steamworks = await import('steamworks.js');
    const api = steamworks.default || steamworks;
    if (typeof api.init === 'function') {
      const client = api.init(appId);
      state.available = true;
      state.appId = appId;
      state.client = client;
      try {
        state.playerName = client.localplayer?.getName?.() || null;
      } catch {
        state.playerName = null;
      }
      if (typeof api.electronEnableSteamOverlay === 'function') {
        api.electronEnableSteamOverlay();
      }
    }
  } catch {
    // steamworks.js not installed or Steam client not running — run cleanly in standalone mode
  }

  return createBridgeHandle(state);
}

function createBridgeHandle(state) {
  return {
    getInfo() {
      return {
        available: state.available,
        appId: state.appId,
        playerName: state.playerName,
      };
    },
    unlockAchievement(rawId) {
      const id = String(rawId || '').replace(/[^A-Z0-9_]/g, '').slice(0, 48);
      if (!id || state.unlockedAchievements.has(id)) return false;
      state.unlockedAchievements.add(id);
      if (!state.available || !state.client?.achievement) return false;
      try {
        state.client.achievement.activate(id);
        return true;
      } catch {
        return false;
      }
    },
  };
}
