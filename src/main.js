const {app,BrowserWindow,ipcMain,dialog}=require('electron');
const fs=require('fs/promises'),path=require('path');
const exporters=require('./export');
app.whenReady().then(()=>new BrowserWindow({width:1300,height:850,autoHideMenuBar:true,
  webPreferences:{preload:path.join(__dirname,'preload.js')}}).loadFile(path.join(__dirname,'index.html')));
app.on('window-all-closed',()=>app.quit());
async function pdf(pages){
  const w=new BrowserWindow({show:false});
  const css=pages.map((p,i)=>`@page p${i}{size:${p.w}pt ${p.h}pt;margin:0}`).join('');
  const body=pages.map((p,i)=>`<div style="page:p${i};position:relative;width:${p.w}pt;height:${p.h}pt;overflow:hidden;break-after:page">`+
    p.items.map(e=>{const s=`position:absolute;left:${e.x}pt;top:${e.y}pt;width:${e.w}pt;height:${e.h}pt`;
      return e.type==='image'?(e.src?`<img src="${e.src}" style="${s}">`:''):
      `<div style="${s};font:${e.bold?'bold ':''}${e.size}pt Arial;color:${e.color||'#000'};text-align:${e.align||'left'};white-space:pre-wrap;overflow:hidden">${String(e.text).replace(/&/g,'&amp;').replace(/</g,'&lt;')}</div>`}).join('')+'</div>').join('');
  const tmp=path.join(app.getPath('temp'),'tm-export.html');
  await fs.writeFile(tmp,`<meta charset="utf-8"><style>body{margin:0}${css}</style>${body}`);
  await w.loadFile(tmp);
  const out=await w.webContents.printToPDF({preferCSSPageSize:true,printBackground:true});
  w.destroy();return out;
}
ipcMain.handle('import-xlsx',(_,buf)=>exporters.importXlsx(buf));
ipcMain.handle('export',async(_,format,pages)=>{
  const r=await dialog.showSaveDialog({defaultPath:'dokumen.'+format,filters:[{name:format,extensions:[format]}]});
  if(r.canceled)return 'Dibatalkan';
  await fs.writeFile(r.filePath,await(format==='pdf'?pdf(pages):exporters[format](pages)));
  return 'Tersimpan: '+r.filePath;
});
