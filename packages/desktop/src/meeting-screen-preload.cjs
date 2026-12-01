'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// I18N-01: the picker's words (English underneath), applied by pages/page-text.js.
contextBridge.exposeInMainWorld('girruPageText', ipcRenderer.sendSync('girru:page-text'));
contextBridge.exposeInMainWorld('meetingShare', {
 list: () => ipcRenderer.invoke('dpro:meeting-screen-list'),
 choose: id => typeof id === 'string' ? ipcRenderer.invoke('dpro:meeting-screen-choose', id) : Promise.resolve(false),
 cancel: () => ipcRenderer.invoke('dpro:meeting-screen-cancel'),
});
