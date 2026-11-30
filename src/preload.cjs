'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const channel = 'local-account-menu:v1';
contextBridge.exposeInMainWorld(
  'localAccountMenu',
  Object.freeze({
    request: (action, id) => ipcRenderer.invoke(channel, { action, id }),
    report: (status) => {
      if (['renderer_ready', 'avatar_controls_mounted'].includes(status))
        ipcRenderer.send(channel + ':status', status);
    },
    onChanged: (callback) => {
      if (typeof callback !== 'function') return;
      const handler = (_event, state) => callback({ enabled: state?.enabled === true });
      ipcRenderer.on(channel + ':changed', handler);
      return () => ipcRenderer.removeListener(channel + ':changed', handler);
    },
  }),
);
