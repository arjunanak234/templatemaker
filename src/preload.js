const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('api',{version:()=>ipcRenderer.invoke('version'),saveTpl:(j,n,p)=>ipcRenderer.invoke('save-tpl',j,n,p),openTpl:p=>ipcRenderer.invoke('open-tpl',p),importXlsx:b=>ipcRenderer.invoke('import-xlsx',b),export:(f,p,n)=>ipcRenderer.invoke('export',f,p,n)});
