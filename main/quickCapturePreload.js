const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quickCapture', {
  submit: (text) => ipcRenderer.send('quickcapture:submit', text),
  cancel: () => ipcRenderer.send('quickcapture:cancel'),
  onShown: (cb) => ipcRenderer.on('quickcapture:shown', () => cb()),
});
