import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, screen, session, shell } from 'electron';

const DRIVER_SITE = 'https://vb-audio.com/';

const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { windowsHide: true }, (_err, stdout) => resolve(stdout ?? ''));
});
const voicemodRunning = async () =>
  /^"voicemod\.exe"/im.test(await run('tasklist', ['/FI', 'IMAGENAME eq Voicemod.exe', '/FO', 'CSV', '/NH']));
ipcMain.handle('voicemod:running', voicemodRunning);
ipcMain.handle('voicemod:close', async () => {
  await run('taskkill', ['/F', '/IM', 'Voicemod.exe']);
  return voicemodRunning();
});

let installing = null;
ipcMain.handle('cable:install', () => {
  installing ??= new Promise((resolve) => {
    const base = app.isPackaged ? process.resourcesPath : app.getAppPath();
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(base, 'vendor', 'cable.ps1')],
      { windowsHide: true }, (err) => {
        installing = null;
        resolve({ 0: 'ready', 10: 'restart', 20: 'denied' }[err ? err.code : 0] ?? 'failed');
      });
  });
  return installing;
});

if (!app.requestSingleInstanceLock()) app.quit();

app.whenReady().then(() => {
  const allowed = new Set(['media', 'speaker-selection']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

  const area = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.round(Math.min(1280, area.width * 0.94, (area.height * 0.96 * 16) / 9));
  const win = new BrowserWindow({
    width,
    height: Math.round((width * 9) / 16),
    minWidth: 860,
    minHeight: 560,
    icon: fileURLToPath(new URL('src/icon.png', import.meta.url)),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1b2c3d', symbolColor: '#c4d3de', height: 43 },
    backgroundColor: '#0f1c29',
    webPreferences: { backgroundThrottling: false, preload: fileURLToPath(new URL('preload.cjs', import.meta.url)) },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(DRIVER_SITE)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile('src/index.html');

  app.on('second-instance', () => {
    if (win.isMinimized()) win.restore();
    win.focus();
  });
});

app.on('window-all-closed', () => app.quit());
