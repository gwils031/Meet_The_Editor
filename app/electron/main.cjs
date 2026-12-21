const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

function sanitizeSegment(raw, fallback) {
  const clean = String(raw || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return clean || fallback;
}

function resolveSnapshotsDir(bookTitle) {
  const base = path.join(app.getPath('documents'), 'Alle Snapshots');
  return bookTitle ? path.join(base, sanitizeSegment(bookTitle, 'Untitled Book')) : base;
}

ipcMain.handle('alle:save-snapshot-file', async (_event, payload) => {
  try {
    const dir = resolveSnapshotsDir(payload?.bookTitle);
    fs.mkdirSync(dir, { recursive: true });
    const chNum = String(Number(payload?.chapterNumber) || 1).padStart(2, '0');
    const safeCh = sanitizeSegment(payload?.chapterTitle, `Chapter ${chNum}`).replace(/\s+/g, '_');
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '_',
      String(now.getHours()).padStart(2, '0'),
      '-',
      String(now.getMinutes()).padStart(2, '0'),
      '-',
      String(now.getSeconds()).padStart(2, '0')
    ].join('');
    const fileName = `Ch${chNum}_${safeCh}_${stamp}.md`;
    const filePath = path.join(dir, fileName);
    const header = [
      `# ${payload?.bookTitle || 'Manuscript'} — Chapter ${chNum}: ${payload?.chapterTitle || ''}`,
      `> Snapshot: ${payload?.snapshotLabel || 'Snapshot'} · ${Number(payload?.wordCount) || 0} words · ${now.toLocaleString()}`,
      '',
      String(payload?.content || '')
    ].join('\n');
    fs.writeFileSync(filePath, header, 'utf8');
    return { ok: true, filePath };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('alle:open-snapshots-folder', async (_event, bookTitle) => {
  const dir = resolveSnapshotsDir(bookTitle);
  fs.mkdirSync(dir, { recursive: true });
  await shell.openPath(dir);
  return dir;
});

ipcMain.handle('alle:get-snapshots-dir', async (_event, bookTitle) => {
  return resolveSnapshotsDir(bookTitle);
});

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL);
let mainWindow = null;

// Prevent duplicate Alle instances and focus existing window if launched again
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 940,
    minHeight: 620,
    title: 'Alle',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#FBF9F5',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow = win;

  const reveal = () => {
    if (!win.isDestroyed() && !win.isVisible()) {
      win.show();
      win.focus();
    }
  };

  win.once('ready-to-show', reveal);
  // Safety net: ensure window always appears even if a slow asset delays ready-to-show
  const revealTimer = setTimeout(reveal, 2500);
  win.on('closed', () => {
    clearTimeout(revealTimer);
    if (mainWindow === win) mainWindow = null;
  });

  // Open external links (AI provider key portals, etc.) in the user's default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  // Clean native application menu with standard Edit & View shortcuts
  const template = [
    {
      label: 'File',
      submenu: [{ role: 'quit' }]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
