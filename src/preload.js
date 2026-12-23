const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('api',{export:(f,p)=>ipcRenderer.invoke('export',f,p)});
