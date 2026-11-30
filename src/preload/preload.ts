import { contextBridge, ipcRenderer } from 'electron';

const api = {
  openProjectDialog: () => ipcRenderer.invoke('project:open-dialog'),
  saveProjectDialog: (content: string, saveAs?: boolean, suggestedName?: string) =>
    ipcRenderer.invoke('project:save-dialog', { content, saveAs, suggestedName }),
  setProjectPath: (p: string | null) => ipcRenderer.invoke('project:set-path', p),
  getProjectPath: () => ipcRenderer.invoke('project:get-path'),
  getProjectName: () => ipcRenderer.invoke('project:get-name'),
  exportFile: (data: ArrayBuffer, defaultName: string, extensions: string[], label: string) =>
    ipcRenderer.invoke('export:file', { data, defaultName, extensions, label }),
  autosaveWrite: (content: string) => ipcRenderer.invoke('autosave:write', content),
  autosaveRead: () => ipcRenderer.invoke('autosave:read'),
  autosaveClear: () => ipcRenderer.invoke('autosave:clear'),
  onMenu: (channel: string, handler: (payload?: unknown) => void) => {
    const valid = ['menu:new-project', 'menu:open-project', 'menu:save', 'menu:save-as', 'menu:export',
      'menu:undo', 'menu:redo', 'menu:view', 'menu:tutorial', 'menu:about', 'app:closing'];
    if (!valid.includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => handler(payload));
  }
};

contextBridge.exposeInMainWorld('nova', api);

export type NovaApi = typeof api;
