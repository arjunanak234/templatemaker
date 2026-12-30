const hex=c=>{if(!c)return '000000';if(c[0]==='#')return c.slice(1);return c.match(/\d+/g).slice(0,3).map(n=>(+n).toString(16).padStart(2,'0')).join('')};
const runs=e=>(e.runs||[{t:e.text}]).map(r=>({...e,...r}));
const docx=require('docx'),Pptx=require('pptxgenjs'),Excel=require('exceljs');
exports.pptx=async pages=>{
  const p=new Pptx();
  // PowerPoint hanya punya satu ukuran slide: pakai halaman pertama
  p.defineLayout({name:'T',width:pages[0].w/72,height:pages[0].h/72});p.layout='T';
  for(const pg of pages){const s=p.addSlide();for(const e of pg.items){
    const box={x:e.x/72,y:e.y/72,w:e.w/72,h:e.h/72};
    if(e.type==='text')s.addText(runs(e).map(r=>({text:r.t,options:{fontSize:r.size,fontFace:r.font||'Arial',color:hex(r.color),bold:!!r.bold,italic:!!r.italic,underline:r.underline?{style:'sng'}:undefined,strike:r.strike?'sngStrike':undefined}})),
      {...box,rotate:((e.angle||0)+360)%360,margin:(([l,t,r,b])=>[l,r,b,t])(e.pad||[0,0,0,0]),valign:e.valign||'top',align:e.align||'left'});
    else if(e.src)s.addImage({...box,data:e.src});
  }}
  return p.write({outputType:'uint8array'});
};
exports.docx=pages=>docx.Packer[typeof window==='undefined'?'toBuffer':'toBlob'](new docx.Document({sections:pages.map(pg=>({
  properties:{page:{size:{width:Math.round(pg.w*20),height:Math.round(pg.h*20)},margin:{top:0,bottom:0,left:0,right:0}}},
  children:[new docx.Paragraph({children:pg.items.filter(e=>e.type==='image'&&e.src).map(e=>new docx.ImageRun({
      type:e.src.startsWith('data:image/jpeg')?'jpg':'png',data:Buffer.from(e.src.split(',')[1],'base64'),transformation:{width:e.w*4/3,height:e.h*4/3,rotation:e.angle||0},
      floating:{horizontalPosition:{relative:'page',offset:Math.round(e.x*12700)},verticalPosition:{relative:'page',offset:Math.round(e.y*12700)}}}))}),
    ...pg.items.filter(e=>e.type==='text').map(e=>new docx.Paragraph({
      frame:{type:'absolute',position:{x:Math.round(e.x*20),y:Math.round(e.y*20)},width:Math.round(e.w*20),height:Math.round(e.h*20),anchor:{horizontal:'page',vertical:'page'}},
      alignment:{center:'center',right:'right',justify:'both'}[e.align]||'left',children:runs(e).flatMap(r=>r.t.split('\n').map((t,i)=>new docx.TextRun({text:t,break:i?1:0,size:Math.round(r.size*2),font:r.font||'Arial',color:hex(r.color),bold:!!r.bold,italics:!!r.italic,underline:r.underline?{}:undefined,strike:!!r.strike})))}))]
}))}));
exports.xlsx=async pages=>{
  const wb=new Excel.Workbook(),G=10; // grid 10pt: posisi teks dibulatkan ke grid
  pages.forEach((pg,n)=>{
    const ws=wb.addWorksheet(`${n+1} ${pg.name}`.replace(/[\\/*?:\[\]]/g,'').slice(0,31));
    for(let c=1;c<=Math.ceil(pg.w/G);c++)ws.getColumn(c).width=G*4/3/7;
    for(let r=1;r<=Math.ceil(pg.h/G);r++)ws.getRow(r).height=G;
    for(const e of pg.items){
      if(e.type==='image'){if(e.src)ws.addImage(wb.addImage({base64:e.src,extension:e.src.startsWith('data:image/jpeg')?'jpeg':'png'}),{tl:{col:e.x/G,row:e.y/G},ext:{width:e.w*4/3,height:e.h*4/3}});continue}
      const r=Math.floor(e.y/G)+1,c=Math.floor(e.x/G)+1,cell=ws.getCell(r,c);
      cell.value={richText:runs(e).map(r=>({text:r.t,font:{name:r.font||'Arial',size:r.size,bold:!!r.bold,italic:!!r.italic,underline:!!r.underline,strike:!!r.strike,color:{argb:'FF'+hex(r.color)}}}))};cell.font??={name:e.font||'Arial',size:e.size,bold:!!e.bold,color:{argb:'FF'+hex(e.color)}};cell.alignment={wrapText:true,vertical:'top',horizontal:['center','right','justify'].includes(e.align)?e.align:'left'};
      try{ws.mergeCells(r,c,Math.max(r,Math.ceil((e.y+e.h)/G)),Math.max(c,Math.ceil((e.x+e.w)/G)))}catch{}
    }
  });
  return wb.xlsx.writeBuffer();
};
exports.importXlsx=async buf=>{
  const wb=new Excel.Workbook();await wb.xlsx.load(Buffer.from(buf));
  return wb.worksheets.map(ws=>{
    const xs=[0],ys=[0],media=ws.getImages();
    const cols=Math.max(ws.columnCount,...media.map(m=>Math.ceil(m.range.br?.col??0)),1),rows=Math.max(ws.rowCount,...media.map(m=>Math.ceil(m.range.br?.row??0)),1);
    for(let c=1;c<=cols;c++)xs.push(xs[c-1]+(ws.getColumn(c).width||9)*5.25);
    for(let r=1;r<=rows;r++)ys.push(ys[r-1]+(ws.getRow(r).height||15));
    const items=media.map(m=>{const {tl,br,ext}=m.range,d=wb.getImage(Number(m.imageId));
      const at=(a,v)=>{const i=Math.floor(v);return a[i]+((a[i+1]??a[i])-a[i])*(v-i)};
      const x=at(xs,tl.col),y=at(ys,tl.row);
      return{type:'image',x,y,w:br?at(xs,br.col)-x:ext.width*.75,h:br?at(ys,br.row)-y:ext.height*.75,img:`data:image/${d.extension};base64,${Buffer.from(d.buffer).toString('base64')}`}});
    ws.eachRow((row,r)=>row.eachCell((cell,c)=>{
      if(cell.isMerged&&cell.master!==cell)return;
      let R=r,C=c;while(C<cols&&ws.getCell(r,C+1).master===cell)C++;while(R<rows&&ws.getCell(R+1,c).master===cell)R++;
      if(cell.text)items.push({type:'text',x:xs[c-1],y:ys[r-1],w:xs[C]-xs[c-1],h:ys[R]-ys[r-1],text:cell.text,size:cell.font?.size||11,bold:!!cell.font?.bold,align:cell.alignment?.horizontal,valign:{middle:'middle',bottom:'bottom'}[cell.alignment?.vertical],font:cell.font?.name});
    }));
    return{name:ws.name,w:xs[cols],h:ys[rows],items};
  });
};
