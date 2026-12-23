const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('constellationAPI', {
  onMediaUpdate: (cb) => ipcRenderer.on('media-update', (_e, data) => cb(data)),
  onLyricsUpdate: (cb) => ipcRenderer.on('lyrics-update', (_e, data) => cb(data)),
  onSettingsUpdate: (cb) => ipcRenderer.on('settings-update', (_e, data) => cb(data)),
  onLockStateChange: (cb) => ipcRenderer.on('lock-state', (_e, locked) => cb(locked)),
  unlock: () => ipcRenderer.send('unlock-screen'),
  updateSettings: (partial) => ipcRenderer.send('update-settings', partial),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  startDemo: () => ipcRenderer.send('start-demo'),
  nextSong: () => ipcRenderer.send('media-next'),
  togglePlayPause: () => ipcRenderer.send('media-toggle')
});
