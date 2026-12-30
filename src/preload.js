const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('api',{version:()=>ipcRenderer.invoke('version'),saveTpl:(j,n,p,x)=>ipcRenderer.invoke('save-tpl',j,n,p,x),openTpl:(p,x)=>ipcRenderer.invoke('open-tpl',p,x),importXlsx:b=>ipcRenderer.invoke('import-xlsx',b),export:(f,p,n)=>ipcRenderer.invoke('export',f,p,n)});
