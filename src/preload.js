const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('api',{importXlsx:b=>ipcRenderer.invoke('import-xlsx',b),export:(f,p)=>ipcRenderer.invoke('export',f,p)});
