const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  ipcMain,
  powerMonitor,
  session,
  desktopCapturer,
  nativeImage,
  dialog
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { autoUpdater } = require('electron-updater');
const { fetchLyrics, parseLrc, fetchArtworkUrl } = require('./lyrics');
const SMTC_CMD_FILE = path.join(os.tmpdir(), 'constellation_smtc_cmd.txt');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const SETTINGS_PATH = path.join(app.getPath('userData'), 'settings.json');
const DEFAULT_SETTINGS = {
  edgeEnabled: true,
  edgeMode: 'album',
  edgeAnimation: 'sweep',
  edgeIntensity: 1.0,
  edgeThickness: 1.0,
  customColor: '#ff3b5c',
  posterIntro: true,
  backgroundMode: 'smoky',
  lyricOffsetMs: 0,
  idleSeconds: 60,
  idleMusicOnly: true,
  showTrackPill: true
};

let settings = { ...DEFAULT_SETTINGS };
let mainWin = null;
let tray = null;
let smtcProc = null;
let isLocked = false;
let idleTriggered = false;
let demoTimer = null;

let currentMedia = {
  active: false,
  title: '',
  artist: '',
  album: '',
  status: 'Stopped',
  positionMs: 0,
  durationMs: 0,
  lastUpdatedMs: 0,
  thumbnail: ''
};
let lastTrackKey = '';
let cachedTrackArt = '';

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      settings = { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) };
    }
  } catch {}
}

function saveSettings() {
  try {
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2));
  } catch {}
}

// Create a crisp 16x16 white 4-pointed star tray icon via raw RGBA buffer
function createStarTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  const cx = 7.5;
  const cy = 7.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - cx) / 7.0;
      const dy = Math.abs(y - cy) / 7.0;
      // Superellipse star shape: |dx|^0.55 + |dy|^0.55 <= 0.85
      const d = Math.pow(dx, 0.58) + Math.pow(dy, 0.58);
      if (d <= 0.92) {
        const alpha = Math.max(0, Math.min(255, Math.round((0.92 - d) * 4.5 * 255)));
        const idx = (y * size + x) * 4;
        buf[idx] = 255;
        buf[idx + 1] = 255;
        buf[idx + 2] = 255;
        buf[idx + 3] = alpha;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function createWindow() {
  mainWin = new BrowserWindow({
    width: 1280,
    height: 720,
    fullscreen: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  mainWin.loadFile('index.html');

  mainWin.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      unlockScreen();
    }
  });
}

function lockScreen() {
  if (!mainWin) return;
  isLocked = true;
  mainWin.setAlwaysOnTop(true, 'screen-saver');
  mainWin.setFullScreen(true);
  mainWin.show();
  app.focus({ steal: true });
  mainWin.focus();
  mainWin.webContents.send('lock-state', true);
  mainWin.webContents.send('settings-update', settings);
  mainWin.webContents.send('media-update', currentMedia);
}

function unlockScreen() {
  if (!mainWin) return;
  isLocked = false;
  stopDemo();
  mainWin.hide();
  mainWin.webContents.send('lock-state', false);
}

function toggleLockScreen() {
  if (isLocked) unlockScreen();
  else lockScreen();
}

function stopDemo() {
  if (demoTimer) {
    clearInterval(demoTimer);
    demoTimer = null;
  }
}

async function startDemo() {
  stopDemo();
  if (!isLocked) lockScreen();

  const demoArt = await fetchArtworkUrl("Can't Feel My Face", 'The Weeknd');

  const demoLrc = [
    '[00:00.20] And I know she\'ll be the death of me',
    '[00:04.00] at least we\'ll both be numb',
    '[00:07.20] And she\'ll always get the best of me',
    '[00:10.60] the worst is yet to come',
    '[00:14.00] I can\'t feel my face when I\'m with you',
    '[00:18.00] But I love it, but I love it'
  ].join('\n');

  const lines = parseLrc(demoLrc, 22000);
  const startAt = Date.now();
  lastTrackKey = '__demo__';

  mainWin.webContents.send('lyrics-update', { synced: true, lines });

  const emitDemo = () => {
    const elapsed = (Date.now() - startAt) % 22000;
    currentMedia = {
      active: true,
      title: "Can't Feel My Face (Demo)",
      artist: 'The Weeknd',
      album: 'Beauty Behind The Madness',
      status: 'Playing',
      positionMs: elapsed,
      durationMs: 22000,
      lastUpdatedMs: Date.now(),
      thumbnail: demoArt || ''
    };
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('media-update', currentMedia);
    }
  };

  emitDemo();
  demoTimer = setInterval(emitDemo, 400);
}

function startSmtcWorker() {
  const scriptPath = app.isPackaged
    ? path.join(process.resourcesPath, 'smtc-worker.ps1')
    : path.join(__dirname, 'smtc-worker.ps1');
  smtcProc = spawn('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', scriptPath
  ], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore']
  });

  let buffer = '';
  smtcProc.stdout.on('data', async (chunk) => {
    buffer += chunk.toString('utf8');
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const data = JSON.parse(line);
        if (demoTimer) continue; // Don't overwrite demo while previewing

        const offset = data.nowMs && data.lastUpdatedMs ? Math.max(0, data.nowMs - data.lastUpdatedMs) : 0;
        const adjustedPos = data.status === 'Playing' ? (data.positionMs || 0) + offset : (data.positionMs || 0);

        const trackKey = `${data.title || ''}|${data.artist || ''}`;
        const smtcThumb = data.thumbnail ? `data:image/jpeg;base64,${data.thumbnail}` : '';
        if (smtcThumb) cachedTrackArt = smtcThumb;

        currentMedia = {
          active: !!data.active,
          title: data.title || '',
          artist: data.artist || '',
          album: data.album || '',
          status: data.status || 'Stopped',
          positionMs: adjustedPos,
          durationMs: data.durationMs || 0,
          lastUpdatedMs: Date.now(),
          thumbnail: smtcThumb || (trackKey === lastTrackKey ? cachedTrackArt : '')
        };

        if (mainWin && !mainWin.isDestroyed()) {
          mainWin.webContents.send('media-update', currentMedia);
        }

        if (currentMedia.active && currentMedia.title && trackKey !== lastTrackKey) {
          lastTrackKey = trackKey;
          cachedTrackArt = smtcThumb;
          const [lyrics, artUrl] = await Promise.all([
            fetchLyrics(
              currentMedia.title,
              currentMedia.artist,
              currentMedia.album,
              currentMedia.durationMs
            ),
            smtcThumb ? Promise.resolve(smtcThumb) : fetchArtworkUrl(currentMedia.title, currentMedia.artist)
          ]);
          if (mainWin && !mainWin.isDestroyed() && lastTrackKey === trackKey) {
            if (artUrl && !cachedTrackArt) {
              cachedTrackArt = artUrl;
              currentMedia.thumbnail = artUrl;
              mainWin.webContents.send('media-update', currentMedia);
            }
            mainWin.webContents.send('lyrics-update', lyrics);
          }
        } else if (!currentMedia.active && lastTrackKey !== '') {
          lastTrackKey = '';
          cachedTrackArt = '';
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('lyrics-update', { synced: false, lines: [] });
          }
        }
      } catch {}
    }
  });

  smtcProc.on('exit', () => {
    if (!app.isQuitting) {
      setTimeout(startSmtcWorker, 3000);
    }
  });
}

async function checkForAppUpdates() {
  if (!app.isPackaged) {
    await dialog.showMessageBox({
      type: 'info',
      title: 'Updates',
      message: 'Automatic updates are available in the installed version of Constellation Lyrics.'
    });
    return;
  }

  try {
    const result = await autoUpdater.checkForUpdates();
    if (!result || result.isUpdateAvailable === false) {
      await dialog.showMessageBox({
        type: 'info',
        title: 'You’re up to date',
        message: `Constellation Lyrics ${app.getVersion()} is the latest version.`
      });
    }
  } catch {
    await dialog.showMessageBox({
      type: 'warning',
      title: 'Update check failed',
      message: 'Could not check for updates. Please check your internet connection and try again.'
    });
  }
}

function setupAutoUpdates() {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', () => {});
  autoUpdater.on('update-downloaded', async () => {
    const result = await dialog.showMessageBox({
      type: 'info',
      title: 'Update ready',
      message: 'A new version of Constellation Lyrics has downloaded.',
      detail: 'Restart the app now to install it. You can also choose Later; it will install when you next quit.',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1
    });
    if (result.response === 0) autoUpdater.quitAndInstall();
  });

  setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 15000);
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000);
}

function buildTrayMenu() {
  const modes = [
    { id: 'monochrome', label: 'Monochrome Silver' },
    { id: 'album', label: 'Album Art Aura' },
    { id: 'spectrum', label: 'Neon Spectrum' },
    { id: 'ember', label: 'Warm Ember' }
  ];

  const idleOptions = [
    { sec: 0, label: 'Off (Hotkey Only)' },
    { sec: 30, label: '30 seconds' },
    { sec: 60, label: '1 minute' },
    { sec: 120, label: '2 minutes' },
    { sec: 300, label: '5 minutes' }
  ];

  return Menu.buildFromTemplate([
    { label: isLocked ? 'Hide Lock Screen' : 'Enter Lock Screen (Ctrl+Alt+L)', click: toggleLockScreen },
    { label: 'Preview Demo Lyrics', click: startDemo },
    { label: 'Check for Updates…', click: checkForAppUpdates },
    { type: 'separator' },
    {
      label: 'Edge Lighting',
      type: 'checkbox',
      checked: settings.edgeEnabled,
      click: (item) => updateSettings({ edgeEnabled: item.checked })
    },
    {
      label: 'Lighting Style',
      submenu: modes.map(m => ({
        label: m.label,
        type: 'radio',
        checked: settings.edgeMode === m.id,
        click: () => updateSettings({ edgeMode: m.id })
      }))
    },
    {
      label: 'Auto-Start on Idle',
      submenu: idleOptions.map(o => ({
        label: o.label,
        type: 'radio',
        checked: settings.idleSeconds === o.sec,
        click: () => updateSettings({ idleSeconds: o.sec })
      }))
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);
}

function updateSettings(partial) {
  settings = { ...settings, ...partial };
  saveSettings();
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('settings-update', settings);
  }
  if (tray) tray.setContextMenu(buildTrayMenu());
}

app.whenReady().then(() => {
  loadSettings();
  setupAutoUpdates();

  // Grant loopback system audio automatically for edge lighting
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      callback({ video: sources[0], audio: 'loopback' });
    } catch {
      callback({});
    }
  });

  createWindow();

  const candidates = [
    { accel: 'CommandOrControl+Alt+L', label: 'Ctrl+Alt+L' },
    { accel: 'CommandOrControl+Shift+L', label: 'Ctrl+Shift+L' },
    { accel: 'Alt+Shift+L', label: 'Alt+Shift+L' }
  ];
  const registeredHotkeys = [];
  for (const c of candidates) {
    try {
      if (globalShortcut.register(c.accel, toggleLockScreen)) {
        registeredHotkeys.push(c.label);
      }
    } catch {}
  }

  tray = new Tray(createStarTrayIcon());
  const hotkeyHint = registeredHotkeys.length > 0 ? registeredHotkeys.join(' / ') : 'Tray Click';
  tray.setToolTip(`Constellation Lyrics (${hotkeyHint})`);
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', toggleLockScreen);

  ipcMain.handle('get-settings', () => settings);
  ipcMain.on('update-settings', (_e, partial) => updateSettings(partial));
  ipcMain.on('unlock-screen', unlockScreen);
  ipcMain.on('start-demo', startDemo);
  ipcMain.on('media-next', () => {
    try {
      fs.writeFileSync(SMTC_CMD_FILE, 'next', 'utf8');
    } catch {}
  });
  ipcMain.on('media-toggle', () => {
    try {
      fs.writeFileSync(SMTC_CMD_FILE, 'toggle', 'utf8');
    } catch {}
  });

  startSmtcWorker();

  // Idle monitor
  setInterval(() => {
    if (settings.idleSeconds <= 0) return;
    const idleSec = powerMonitor.getSystemIdleTime();
    if (!isLocked && !idleTriggered && idleSec >= settings.idleSeconds) {
      if (!settings.idleMusicOnly || (currentMedia.active && currentMedia.status === 'Playing')) {
        idleTriggered = true;
        lockScreen();
      }
    } else if (idleSec < 5) {
      idleTriggered = false;
    }
  }, 2000);

  // Open on launch unless started with --hidden (e.g. Windows Startup)
  if (!process.argv.includes('--hidden')) {
    mainWin.once('ready-to-show', () => {
      lockScreen();
    });
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (smtcProc) {
    try { smtcProc.kill(); } catch {}
  }
});
