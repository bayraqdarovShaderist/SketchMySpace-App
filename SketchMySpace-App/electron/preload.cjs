const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('smsNative', {
  saveFile: (name, text) => ipcRenderer.invoke('save-file', name, text),
  savePng: (name, dataUrl) => ipcRenderer.invoke('save-png', name, dataUrl),
  openFile: () => ipcRenderer.invoke('open-file'),
});
