const { contextBridge, ipcRenderer } = require('electron');

const desktopApi = {
  isDesktop: true,
  platform: process.platform,
  saveSnapshotFile: (payload) => ipcRenderer.invoke('alle:save-snapshot-file', payload),
  openSnapshotsFolder: (bookTitle) => ipcRenderer.invoke('alle:open-snapshots-folder', bookTitle),
  getSnapshotsDir: (bookTitle) => ipcRenderer.invoke('alle:get-snapshots-dir', bookTitle)
};

contextBridge.exposeInMainWorld('alleDesktop', desktopApi);
contextBridge.exposeInMainWorld('folioDesktop', desktopApi);
