const {app,BrowserWindow,ipcMain,dialog}=require('electron');
const fs=require('fs/promises'),path=require('path');
const exporters=require('./export');
app.whenReady().then(()=>new BrowserWindow({width:1300,height:850,autoHideMenuBar:true,
  webPreferences:{preload:path.join(__dirname,'preload.js')}}).loadFile(path.join(__dirname,'index.html')));
app.on('window-all-closed',()=>app.quit());
async function pdf(pages,fonts=[]){
  const w=new BrowserWindow({show:false});
  const css=pages.map((p,i)=>`@page p${i}{size:${p.w}pt ${p.h}pt;margin:0}`).join('');
  const body=pages.map((p,i)=>`<div style="page:p${i};position:relative;width:${p.w}pt;height:${p.h}pt;overflow:hidden;break-after:page">`+
    p.items.map(e=>{const s=`position:absolute;left:${e.x}pt;top:${e.y}pt;width:${e.w}pt;height:${e.h}pt`;
      if(e.type==='image')return e.src?`<img src="${e.src}" style="${s}">`:'';
      const esc=v=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/["']/g,''),span=q=>`<span style="font:${q.italic?'italic ':''}${q.bold?'bold ':''}${q.size}pt '${esc(q.font||'Arial')}';color:${esc(q.color||'#000')};text-decoration:${q.underline?'underline ':''}${q.strike?'line-through':''}">${String(q.t).replace(/&/g,'&amp;').replace(/</g,'&lt;')}</span>`;
      const [l,t,r,b]=e.pad||[0,0,0,0],v={middle:'center',bottom:'flex-end'}[e.valign]||'flex-start';
      return `<div style="${s};box-sizing:border-box;display:flex;flex-direction:column;justify-content:${v};padding:${t}pt ${r}pt ${b}pt ${l}pt;line-height:${e.line||1.2};transform:rotate(${e.angle||0}deg);font:${e.bold?'bold ':''}${e.size}pt/${e.line||1.2} '${String(e.font||'Arial').replace(/["'<>;]/g,'')}';color:${e.color||'#000'};text-align:${e.align||'left'};white-space:${e.nowrap?'pre':'pre-wrap'};overflow:hidden"><div>${(e.runs||[{t:e.text}]).map(q=>span({...e,...q})).join('')}</div></div>`}).join('')+'</div>').join('');
  const tmp=path.join(app.getPath('temp'),'tm-export.html');
  await fs.writeFile(tmp,`<meta charset="utf-8"><style>${fonts.map(f=>`@font-face{font-family:"${f.name}";src:url(${f.data})}`).join('')}body{margin:0}${css}</style>${body}`);
  await w.loadFile(tmp);
  await w.webContents.executeJavaScript('document.fonts.ready.then(()=>1)');
  const out=await w.webContents.printToPDF({preferCSSPageSize:true,printBackground:true});
  w.destroy();return out;
}
const filtersOf=x=>[{name:x==='tmdoc'?'Laporan':'Template',extensions:[x]}];
const info=p=>({path:p,name:path.basename(p,path.extname(p))});
ipcMain.handle('version',()=>app.getVersion());
ipcMain.handle('save-tpl',async(_,json,name,file,ext)=>{const filters=filtersOf(ext);
  if(!file?.endsWith('.'+ext)){const r=await dialog.showSaveDialog({defaultPath:name+'.'+ext,filters});if(r.canceled)return;file=r.filePath}
  await fs.writeFile(file,json);return info(file);
});
ipcMain.handle('open-tpl',async(_,file,ext)=>{const filters=filtersOf(ext);
  if(!file?.endsWith('.'+ext)){const r=await dialog.showOpenDialog({filters,properties:['openFile']});if(r.canceled)return;file=r.filePaths[0]}
  return{...info(file),text:await fs.readFile(file,'utf8')};
});
ipcMain.handle('import-xlsx',(_,buf)=>exporters.importXlsx(buf));
ipcMain.handle('export',async(_,format,pages,fonts)=>{
  const r=await dialog.showSaveDialog({defaultPath:'dokumen.'+format,filters:[{name:format,extensions:[format]}]});
  if(r.canceled)return 'Dibatalkan';
  await fs.writeFile(r.filePath,await(format==='pdf'?pdf(pages,fonts):exporters[format](pages)));
  return 'Tersimpan: '+r.filePath;
});
