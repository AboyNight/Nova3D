import { app, BrowserWindow, Menu, ipcMain, dialog, shell } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

let mainWindow: BrowserWindow | null = null;
let currentProjectPath: string | null = null;

function autosavePath(): string {
  const dir = path.join(app.getPath('userData'), 'autosave');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'autosave.nova3d');
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 920,
    minWidth: 1100,
    minHeight: 680,
    title: 'NOVA 3D',
    backgroundColor: '#16181d',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.once('ready-to-show', () => mainWindow?.show());

  mainWindow.on('close', (e) => {
    if (mainWindow) {
      mainWindow.webContents.send('app:closing');
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Fichier',
      submenu: [
        { label: 'Nouveau projet', accelerator: 'CmdOrCtrl+N', click: () => mainWindow?.webContents.send('menu:new-project') },
        { label: 'Ouvrir un projet…', accelerator: 'CmdOrCtrl+O', click: () => mainWindow?.webContents.send('menu:open-project') },
        { type: 'separator' },
        { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: () => mainWindow?.webContents.send('menu:save') },
        { label: 'Enregistrer sous…', accelerator: 'CmdOrCtrl+Shift+S', click: () => mainWindow?.webContents.send('menu:save-as') },
        { type: 'separator' },
        { label: 'Exporter en GLB…', accelerator: 'CmdOrCtrl+E', click: () => mainWindow?.webContents.send('menu:export') },
        { type: 'separator' },
        { role: 'quit', label: 'Quitter' }
      ]
    },
    {
      label: 'Édition',
      submenu: [
        { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', click: () => mainWindow?.webContents.send('menu:undo') },
        { label: 'Rétablir', accelerator: 'CmdOrCtrl+Y', click: () => mainWindow?.webContents.send('menu:redo') },
        { type: 'separator' },
        { role: 'copy', label: 'Copier' },
        { role: 'paste', label: 'Coller' }
      ]
    },
    {
      label: 'Affichage',
      submenu: [
        { label: 'Vue de face', click: () => mainWindow?.webContents.send('menu:view', 'front') },
        { label: 'Vue de côté', click: () => mainWindow?.webContents.send('menu:view', 'side') },
        { label: 'Vue de dessus', click: () => mainWindow?.webContents.send('menu:view', 'top') },
        { label: 'Vue arrière', click: () => mainWindow?.webContents.send('menu:view', 'back') },
        { type: 'separator' },
        { role: 'reload', label: 'Recharger' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Aide',
      submenu: [
        { label: 'Tutoriel interactif', click: () => mainWindow?.webContents.send('menu:tutorial') },
        { label: 'À propos de NOVA 3D', click: () => mainWindow?.webContents.send('menu:about') }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc(): void {
  ipcMain.handle('project:open-dialog', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Ouvrir un projet NOVA 3D',
      filters: [{ name: 'Projet NOVA 3D', extensions: ['nova3d'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      currentProjectPath = filePath;
      return { path: filePath, name: path.basename(filePath, '.nova3d'), content };
    } catch (err) {
      dialog.showErrorBox('Erreur', 'Impossible de lire ce fichier projet.');
      return null;
    }
  });

  ipcMain.handle('project:save-dialog', async (_e, payload: { content: string; saveAs?: boolean; suggestedName?: string }) => {
    if (!mainWindow) return null;
    let filePath = currentProjectPath;
    if (!filePath || payload.saveAs) {
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Enregistrer le projet',
        defaultPath: payload.suggestedName ? payload.suggestedName + '.nova3d' : 'MonProjet.nova3d',
        filters: [{ name: 'Projet NOVA 3D', extensions: ['nova3d'] }]
      });
      if (result.canceled || !result.filePath) return null;
      filePath = result.filePath;
    }
    try {
      fs.writeFileSync(filePath, payload.content, 'utf8');
      currentProjectPath = filePath;
      return { path: filePath, name: path.basename(filePath, '.nova3d') };
    } catch (err) {
      dialog.showErrorBox('Erreur', "Impossible d'enregistrer le fichier projet.");
      return null;
    }
  });

  ipcMain.handle('project:set-path', (_e, p: string | null) => {
    currentProjectPath = p;
  });
  ipcMain.handle('project:get-path', () => currentProjectPath);
  ipcMain.handle('project:get-name', () => currentProjectPath ? path.basename(currentProjectPath, '.nova3d') : null);

  ipcMain.handle('export:file', async (_e, payload: { data: ArrayBuffer; defaultName: string; extensions: string[]; label: string }) => {
    if (!mainWindow) return false;
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Exporter',
      defaultPath: payload.defaultName,
      filters: [{ name: payload.label, extensions: payload.extensions }]
    });
    if (result.canceled || !result.filePath) return false;
    try {
      fs.writeFileSync(result.filePath, Buffer.from(payload.data));
      return true;
    } catch (err) {
      dialog.showErrorBox('Erreur', "Impossible d'écrire le fichier exporté.");
      return false;
    }
  });

  ipcMain.handle('autosave:write', (_e, content: string) => {
    try { fs.writeFileSync(autosavePath(), content, 'utf8'); return true; } catch { return false; }
  });

  ipcMain.handle('autosave:read', () => {
    const p = autosavePath();
    if (!fs.existsSync(p)) return null;
    try {
      const stats = fs.statSync(p);
      const content = fs.readFileSync(p, 'utf8');
      const parsed = JSON.parse(content);
      return { content, mtime: stats.mtimeMs, name: (parsed && parsed.meta && parsed.meta.name) || 'Récupération automatique' };
    } catch { return null; }
  });

  ipcMain.handle('autosave:clear', () => {
    try { if (fs.existsSync(autosavePath())) fs.unlinkSync(autosavePath()); } catch { /* ignore */ }
  });
}

app.whenReady().then(() => {
  registerIpc();
  buildMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
