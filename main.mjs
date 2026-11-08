// Desktop app for the career-ops job-search dashboard (Electron).
// Runs its own local server on a random free port, reads the tracker on every load,
// and reloads itself when the tracker or a report changes. Read-only: it never writes your data.
import { app, BrowserWindow, Menu, shell, dialog, powerSaveBlocker } from 'electron';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ICON = path.join(here, 'icon.png');
// own app identity so Windows shows this icon in the taskbar instead of grouping it under Electron
app.setAppUserModelId('com.jobsearch.dashboard');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
let server = null;
let origin = '';
let lib = null;
const watchers = [];

async function startServer() {
  lib = await import('./server.mjs');
  const started = await lib.startServer(0);
  server = started.server;
  origin = `http://127.0.0.1:${started.port}`;
  // real folder dialog for the "Browse..." buttons: it returns the chosen path to the page
  lib.setFolderPicker(async (start) => {
    const opts = { title: 'Choose a folder with images, PDFs or notes', properties: ['openDirectory'] };
    if (start && fs.existsSync(start)) opts.defaultPath = start;
    const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return r.canceled || !r.filePaths.length ? '' : r.filePaths[0];
  });
}

function watchForChanges() {
  let timer = null;
  const bump = () => { clearTimeout(timer); timer = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 700); };
  const targets = [path.dirname(lib.trackerFile()), path.join(lib.dataRoot, 'reports')];
  for (const dir of targets) {
    try { watchers.push(fs.watch(dir, { persistent: false }, bump)); } catch { /* folder may not exist yet */ }
  }
}

function openExternalOrFile(url) {
  try {
    const u = new URL(url);
    if (u.origin === origin && u.pathname === '/file') {
      const abs = lib.resolveServedFile(u.searchParams.get('p'));
      if (abs) shell.openPath(abs); // opens in your default app (PDF viewer, editor)
      return;
    }
    if (/^https?:$/.test(u.protocol)) shell.openExternal(url);
  } catch { /* ignore malformed URLs */ }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1560, height: 1000, minWidth: 900, minHeight: 600,
    backgroundColor: '#0f1318', title: 'My Job Search', autoHideMenuBar: true, icon: ICON,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => { openExternalOrFile(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin)) { e.preventDefault(); openExternalOrFile(url); } });
  win.webContents.on('did-fail-load', (_e, code, desc) => {
    if (code === -3) return;
    win.loadURL('data:text/html,' + encodeURIComponent(`<body style="background:#0f1318;color:#e6ebf2;font:14px Segoe UI;padding:40px"><h2>Could not load the dashboard</h2><p>${desc}</p><p>Press F5 to try again.</p></body>`));
  });
  win.loadURL(origin + '/');
  win.on('closed', () => { win = null; });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { watchers.forEach((w) => w.close()); server?.close(); });

app.whenReady().then(async () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'View', submenu: [
      { label: 'Refresh', accelerator: 'F5', click: () => win?.webContents.reload() },
      { label: 'Refresh', accelerator: 'CmdOrCtrl+R', visible: false, click: () => win?.webContents.reload() },
      { type: 'separator' },
      { role: 'zoomIn', accelerator: 'CmdOrCtrl+=' }, { role: 'zoomOut' }, { role: 'resetZoom' },
      { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' },
    ] },
    { label: 'File', submenu: [
      { label: 'Open reports folder', click: () => shell.openPath(path.join(lib.dataRoot, 'reports')) },
      { label: 'Open tracker (applications.md)', click: () => shell.openPath(lib.trackerFile()) },
      { type: 'separator' }, { role: 'quit' },
    ] },
  ]));
  // While phone access is on, keep the PC from going to sleep (the screen may still turn off), so the phone can reach it.
  let awake = null;
  const syncAwake = () => {
    let on = false; try { on = !!JSON.parse(fs.readFileSync(path.join(lib.dataRoot, 'data', 'dashboard-phone.json'), 'utf8')).enabled; } catch { /* off */ }
    if (on && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
    if (!on && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
  };
  try {
    await startServer();
    syncAwake(); setInterval(syncAwake, 60_000);
    createWindow();
  } catch (e) {
    dialog.showErrorBox('Job Search Dashboard', 'Could not start: ' + (e && e.message ? e.message : e));
    app.quit();
  }
});
