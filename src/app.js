import * as pdfjs from '../node_modules/pdfjs-dist/build/pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc='../node_modules/pdfjs-dist/build/pdf.worker.mjs';
const U={mm:72/25.4,pt:1,px:.75};
const $=s=>document.querySelector(s);
const h=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
let mode='template',unit='mm',templates=[],doc=[],cur=0,sel=null,scale=1;
const blank=()=>({name:'Halaman '+(templates.length+1),w:595.28,h:841.89,items:[]});
const list=()=>mode==='template'?templates:doc;
const page=()=>list()[cur];
const db=await new Promise(r=>{const q=indexedDB.open('tm',1);q.onupgradeneeded=()=>q.result.createObjectStore('s');q.onsuccess=()=>r(q.result)});
const store=()=>db.transaction('s','readwrite').objectStore('s');
const save=()=>store().put({templates,doc},'data');
await new Promise(r=>{const q=store().get('data');q.onsuccess=()=>{if(q.result)({templates,doc}=q.result);r()}});
if(!templates.length)templates.push(blank());

const pick=(accept,fn)=>h('input',{type:'file',accept,onchange:e=>e.target.files[0]&&fn(e.target.files[0])}).click();
const dataURL=f=>new Promise(r=>{const x=new FileReader();x.onload=()=>r(x.result);x.readAsDataURL(f)});
async function crop(e){ // gambar dipotong sesuai rasio kotak + zoom/geser
  if(!e.img)return null;
  const im=new Image();im.src=e.img;await im.decode();
  const c=h('canvas',{width:Math.round(e.w*3),height:Math.round(e.h*3)});
  const k=Math.max(c.width/im.width,c.height/im.height)*(e.zoom||1);
  c.getContext('2d').drawImage(im,(c.width-im.width*k)*(e.px??.5),(c.height-im.height*k)*(e.py??.5),im.width*k,im.height*k);
  return c.toDataURL('image/png');
}
async function importPdf(f){
  const pdf=await pdfjs.getDocument({data:await f.arrayBuffer()}).promise;
  for(let i=1;i<=pdf.numPages;i++){
    const p=await pdf.getPage(i),v=p.getViewport({scale:1}),big=p.getViewport({scale:2});
    const c=h('canvas',{width:big.width,height:big.height});
    await p.render({canvasContext:c.getContext('2d'),viewport:big}).promise;
    templates.push({name:`${f.name} ${i}`,w:v.width,h:v.height,items:[{type:'image',bg:true,img:c.toDataURL(),x:0,y:0,w:v.width,h:v.height}]});
  }
  cur=templates.length-1;render();
}
function add(type){
  sel={type,label:(type==='text'?'Teks ':'Gambar ')+(page().items.length+1),x:36,y:36,w:200,h:type==='text'?40:150,size:12,text:'Teks'};
  page().items.push(sel);render();
}
async function exportDoc(f){
  if(!doc.length)return alert('Tambahkan halaman di mode Dokumen dulu');
  const pages=await Promise.all(doc.map(async p=>({...p,items:await Promise.all(p.items.map(async e=>e.type==='image'?{...e,img:null,src:await crop(e)}:e))})));
  alert(await window.api.export(f,pages).catch(e=>'Gagal: '+e.message));
}
const btn=(t,fn)=>h('button',{textContent:t,onclick:fn});
function field(label,value,fn,type='number'){
  return h('label',{},label,h('input',{type,value,step:'0.01',onchange:e=>{fn(type==='number'?+e.target.value:e.target.value);render()}}));
}
function header(){
  const go=m=>{mode=m;cur=0;sel=null;render()};
  const tools=mode==='template'
    ?[btn('Halaman baru',()=>{templates.push(blank());cur=templates.length-1;render()}),btn('Import PDF',()=>pick('.pdf',importPdf)),btn('+ Teks',()=>add('text')),btn('+ Gambar',()=>add('image'))]
    :[...templates.map(t=>btn('+ '+t.name,()=>{doc.push(structuredClone(t));cur=doc.length-1;render()})),...['pdf','docx','pptx','xlsx'].map(f=>btn('Export '+f,()=>exportDoc(f)))];
  $('header').replaceChildren(btn('Template',()=>go('template')),btn('Dokumen',()=>go('document')),h('b',{textContent:mode==='template'?'Mode Template |':'Mode Dokumen |'}),...tools);
}
async function stage(){
  const s=$('#stage'),p=page();s.hidden=!p;if(!p)return;
  scale=Math.min(700/p.w,700/p.h);s.style.width=p.w*scale+'px';s.style.height=p.h*scale+'px';
  const nodes=await Promise.all(p.items.map(async e=>{
    const d=h('div',{className:'el'+(e===sel?' sel':'')});
    Object.assign(d.style,{left:e.x*scale+'px',top:e.y*scale+'px',width:e.w*scale+'px',height:e.h*scale+'px',fontSize:e.size*scale+'px'});
    if(e.type==='text')d.textContent=e.text;
    else d.append(e.img?h('img',{src:await crop(e)}):h('div',{className:'plus',textContent:'+'}));
    d.onpointerdown=ev=>{
      sel=e;
      if(mode==='document'){if(e.type==='image'&&!e.img&&!e.bg)pick('image/*',async f=>{e.img=await dataURL(f);render()});return render()}
      const {clientX:x0,clientY:y0}=ev,{x,y}=e;let nx=x,ny=y;
      onpointermove=m=>{nx=+(x+(m.clientX-x0)/scale).toFixed(2);ny=+(y+(m.clientY-y0)/scale).toFixed(2);d.style.left=nx*scale+'px';d.style.top=ny*scale+'px'};
      onpointerup=()=>{onpointermove=onpointerup=null;e.x=nx;e.y=ny;render()};
    };
    return d;
  }));
  s.replaceChildren(...nodes);
}
function side(){
  const a=$('aside'),p=page();
  a.replaceChildren(h('select',{size:6,onchange:e=>{cur=+e.target.value;sel=null;render()}},...list().map((t,i)=>h('option',{value:i,textContent:`${i+1}. ${t.name}`,selected:i===cur}))));
  if(!p)return a.append('Klik "+ nama halaman" di atas.');
  a.append(btn('Hapus halaman',()=>{list().splice(cur,1);cur=0;sel=null;if(!templates.length)templates.push(blank());render()}));
  if(mode==='template'){
    const u=h('select',{onchange:e=>{unit=e.target.value;render()}},...Object.keys(U).map(k=>h('option',{textContent:k,selected:k===unit})));
    const num=(o,k,l)=>field(`${l} (${unit})`,+(o[k]/U[unit]).toFixed(3),v=>o[k]=['w','h'].includes(k)?Math.max(1,v*U[unit]):v*U[unit]);
    a.append(field('Nama halaman',p.name,v=>p.name=v,'text'),h('label',{},'Satuan',u),num(p,'w','Lebar kanvas'),num(p,'h','Tinggi kanvas'));
    if(sel)a.append(h('hr'),field('Nama kotak',sel.label||'',v=>sel.label=v,'text'),num(sel,'x','X'),num(sel,'y','Y'),num(sel,'w','Lebar'),num(sel,'h','Tinggi'),
      ...(sel.type==='text'?[field('Font (pt)',sel.size,v=>sel.size=v)]:[]),btn('Hapus kotak',()=>{p.items.splice(p.items.indexOf(sel),1);sel=null;render()}));
  }else for(const e of p.items){
    if(e.bg)continue;
    if(e.type==='text')a.append(e.label,h('textarea',{value:e.text,onchange:v=>{e.text=v.target.value;render()}}));
    else{
      a.append(btn(`${e.img?'Ganti':'+'} ${e.label}`,()=>pick('image/*',async f=>{e.img=await dataURL(f);render()})));
      if(e.img)for(const [k,l,min,max,def] of [['zoom','Zoom',1,4,1],['px','Geser X',0,1,.5],['py','Geser Y',0,1,.5]])
        a.append(h('label',{},l,h('input',{type:'range',min,max,step:.01,value:e[k]??def,onchange:v=>{e[k]=+v.target.value;render()}})));
    }
  }
}
function render(){save();header();side();stage()}
render();
