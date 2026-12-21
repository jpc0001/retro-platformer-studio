import { app, BrowserWindow, ipcMain } from 'electron';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initSteamBridge } from './steamBridge.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WWW_ROOT = resolve(__dirname, 'www');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Keep Chromium gamepad & Steam Deck Steam Input active even without focus quirks
app.commandLine.appendSwitch('disable-background-timer-throttling');

function startLocalAssetServer() {
  return new Promise((resolvePromise, rejectPromise) => {
    const server = createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let pathname = decodeURIComponent(reqUrl.pathname);
        if (pathname === '/' || pathname === '/player') pathname = '/player.html';
        if (pathname === '/studio') pathname = '/index.html';

        const safeRel = normalize(pathname).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
        const fullPath = resolve(WWW_ROOT, safeRel);
        if (!fullPath.startsWith(WWW_ROOT)) {
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          res.end('Forbidden');
          return;
        }

        const data = await readFile(fullPath);
        const ext = extname(fullPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
      }
    });

    server.on('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({ server, port: addr.port });
    });
  });
}

let mainWindow = null;
let assetServer = null;
let steamBridge = null;

async function createMainWindow(port) {
  const startWindowed = process.argv.includes('--windowed');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 540,
    fullscreen: !startWindowed,
    autoHideMenuBar: true,
    backgroundColor: '#151820',
    title: 'Retro Arcade — Platformer Studio',
    webPreferences: {
      preload: resolve(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Only allow trusted local origin + Firebase Google Sign-In auth popups
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (
        u.hostname === '127.0.0.1' ||
        u.hostname === 'accounts.google.com' ||
        u.hostname.endsWith('.firebaseapp.com')
      ) {
        return { action: 'allow' };
      }
    } catch {
      // ignore invalid URL
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.key === 'F11' || (input.alt && input.key === 'Enter'))) {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
      }
    }
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/player.html`);
}

app.whenReady().then(async () => {
  steamBridge = await initSteamBridge();
  const started = await startLocalAssetServer();
  assetServer = started.server;

  ipcMain.handle('desktop:quit', () => {
    app.quit();
  });
  ipcMain.handle('desktop:toggle-fullscreen', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });
  ipcMain.handle('desktop:is-fullscreen', () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
  });
  ipcMain.handle('desktop:steam-info', () => steamBridge.getInfo());
  ipcMain.handle('desktop:unlock-achievement', (_evt, id) => steamBridge.unlockAchievement(id));

  await createMainWindow(started.port);

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow(started.port);
    }
  });
});

app.on('window-all-closed', () => {
  if (assetServer) {
    assetServer.close();
    assetServer = null;
  }
  app.quit();
});
