const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  finish: (rect) => ipcRenderer.send('overlay:selection', rect),
  cancel: () => ipcRenderer.send('overlay:cancel'),
});
