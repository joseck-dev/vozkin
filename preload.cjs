const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('voicemod', {
  running: () => ipcRenderer.invoke('voicemod:running'),
  close: () => ipcRenderer.invoke('voicemod:close'),
});

contextBridge.exposeInMainWorld('cable', {
  install: () => ipcRenderer.invoke('cable:install'),
});
