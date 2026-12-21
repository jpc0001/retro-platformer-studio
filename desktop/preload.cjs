const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('DesktopBridge', {
  getPlatform: () => `electron-${process.platform}`,
  quitApp: () => ipcRenderer.invoke('desktop:quit'),
  toggleFullscreen: () => ipcRenderer.invoke('desktop:toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('desktop:is-fullscreen'),
  getSteamInfo: () => ipcRenderer.invoke('desktop:steam-info'),
  unlockAchievement: (id) => ipcRenderer.invoke('desktop:unlock-achievement', String(id || '')),
});
