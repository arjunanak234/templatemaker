import * as pdfjs from '../node_modules/pdfjs-dist/build/pdf.mjs';
import * as imp from './import.js';
import {draw,annotate} from './annotate.js';
pdfjs.GlobalWorkerOptions.workerSrc='../node_modules/pdfjs-dist/build/pdf.worker.mjs';
const U={mm:72/25.4,pt:1,px:.75},ALIGN=['left','center','right','justify'];
const $=s=>document.querySelector(s);
const h=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
const btn=(t,fn,title='')=>h('button',{textContent:t,onclick:fn,title});
const choose=(opts,val,fn)=>h('select',{onchange:e=>fn(e.target.value)},...opts.map(o=>h('option',{textContent:o,selected:o===val})));
// salinan objek; string (gambar) tetap dibagi sehingga hemat memori
const clone=o=>Array.isArray(o)?o.map(clone):o&&typeof o==='object'?Object.fromEntries(Object.entries(o).map(([k,v])=>[k,clone(v)])):o;
const uid=()=>crypto.randomUUID();

let mode='template',unit='mm',to='kanvas',templates=[],doc=[],lib=[],fonts=[],cur=0,sel=new Set(),undo=[],redo=[];
const list=()=>mode==='template'?templates:doc, page=()=>list()[cur];
const blank=()=>({name:'Halaman '+(templates.length+1),w:595.28,h:841.89,items:[]});

const db=await new Promise(r=>{const q=indexedDB.open('tm',1);q.onupgradeneeded=()=>q.result.createObjectStore('s');q.onsuccess=()=>r(q.result)});
const store=()=>db.transaction('s','readwrite').objectStore('s');
const get=k=>new Promise(r=>{const q=store().get(k);q.onsuccess=()=>r(q.result)});
// tiap halaman disimpan terpisah; hanya halaman yang berubah yang ditulis ulang
const saved=new WeakSet();let timer;
function save(){clearTimeout(timer);timer=setTimeout(()=>{
  const s=store(),ids=l=>l.map(p=>{p.id??=uid();if(!saved.has(p)){s.put(p,'p:'+p.id);saved.add(p)}return p.id});
  s.put({t:ids(templates),d:ids(doc)},'idx');
},600)}
const idx=await get('idx'),old=!idx&&await get('data');
if(idx){const load=async a=>Promise.all(a.map(i=>get('p:'+i)));templates=await load(idx.t);doc=await load(idx.d);[...templates,...doc].forEach(p=>saved.add(p))}
else if(old)({templates,doc}=old);
lib=await get('lib')||[];fonts=await get('fonts')||[];
const addFont=async f=>document.fonts.add(await new FontFace(f.name,`url(${f.data})`).load());
for(const f of fonts)await addFont(f).catch(()=>{});
if(!templates.length)templates.push(blank());

function mark(){undo.push([templates.slice(),doc.slice()]);if(undo.length>60)undo.shift();redo=[]}
function change(fn){mark();if(page())list()[cur]=clone(page());fn(page());render()}
function travel(from,into){
  if(!from.length)return;into.push([templates.slice(),doc.slice()]);[templates,doc]=from.pop();
  cur=Math.max(0,Math.min(cur,list().length-1));sel.clear();render();
}
onkeydown=e=>{
  if(!e.ctrlKey||/INPUT|TEXTAREA/.test(e.target.tagName))return;const k=e.key.toLowerCase();
  if(k==='z'&&!e.shiftKey)travel(undo,redo);else if(k==='y'||k==='z')travel(redo,undo);else return;e.preventDefault();
};

const pick=(accept,fn)=>h('input',{type:'file',accept,onchange:e=>e.target.files[0]&&fn(e.target.files[0])}).click();
const dataURL=f=>new Promise(r=>{const x=new FileReader();x.onload=()=>r(x.result);x.readAsDataURL(f)});
const cache=new Map();
async function crop(e,notes=true){
  if(!e.img)return null;
  const key=JSON.stringify([e.w,e.h,e.zoom,e.px,e.py,notes&&e.notes]);
  const m=cache.get(e.img)||cache.set(e.img,new Map()).get(e.img);if(m.has(key))return m.get(key);
  const im=new Image();im.src=e.img;await im.decode();
  const c=h('canvas',{width:Math.round(e.w*2),height:Math.round(e.h*2)});
  const k=Math.max(c.width/im.width,c.height/im.height)*(e.zoom||1);
  c.getContext('2d').drawImage(im,(c.width-im.width*k)*(e.px??.5),(c.height-im.height*k)*(e.py??.5),im.width*k,im.height*k);
  if(notes)draw(c,e.notes);
  const url=c.toDataURL('image/png');if(m.size>3)m.clear();m.set(key,url);return url;
}
function addPages(pages){mark();cur=templates.length;templates.push(...pages);sel.clear();render()}
async function importFile(f){
  try{
    const ext=f.name.split('.').pop().toLowerCase(),buf=await f.arrayBuffer();let pages=[];
    if(ext==='pdf'){
      const pdf=await pdfjs.getDocument({data:buf}).promise;
      for(let i=1;i<=pdf.numPages;i++){
        const p=await pdf.getPage(i),v=p.getViewport({scale:1}),big=p.getViewport({scale:2});
        const c=h('canvas',{width:big.width,height:big.height});
        await p.render({canvasContext:c.getContext('2d'),viewport:big}).promise;
        pages.push({name:`${f.name} ${i}`,w:v.width,h:v.height,items:[{type:'image',locked:true,img:c.toDataURL('image/jpeg',.9),x:0,y:0,w:v.width,h:v.height}]});
      }
    }else pages=ext==='xlsx'?await window.api.importXlsx(buf):await imp[ext](buf);
    if(!pages.length)throw Error('tidak ada halaman');
    addPages(pages);
  }catch(x){alert('Import gagal: '+x.message)}
}
function add(type){
  change(p=>{p.items.push({type,label:(type==='text'?'Teks ':'Gambar ')+(p.items.length+1),x:36,y:36,w:200,h:type==='text'?40:150,size:12,text:'Teks'});sel=new Set([p.items.length-1])});
}
async function exportDoc(f){
  if(!doc.length)return alert('Tambahkan halaman di mode Dokumen dulu');
  const pages=await Promise.all(doc.map(async p=>({...p,items:await Promise.all(p.items.map(async e=>e.type==='image'?{...e,img:null,notes:null,src:await crop(e)}:e))})));
  alert(await window.api.export(f,pages,fonts).catch(e=>'Gagal: '+e.message));
}
// pustaka template
const saveLib=()=>store().put(lib,'lib');
function toLib(name,pages){lib.push({id:uid(),name:name||'Template '+(lib.length+1),pages:clone(pages)});saveLib();render()}
const fresh=pages=>clone(pages).map(p=>({...p,id:uid()}));
function library(){
  const s=h('select',{},...lib.map((t,i)=>h('option',{value:i,textContent:`${t.name} (${t.pages.length} hal)`})));
  const chosen=()=>lib[s.value],name=h('input',{placeholder:'nama template'});
  const open=()=>{const t=chosen();if(!t)return;mark();if(mode==='template')templates=fresh(t.pages);else doc.push(...fresh(t.pages));cur=0;sel.clear();render()};
  return h('fieldset',{},h('legend',{},'Pustaka Template'),s,btn(mode==='template'?'Buka':'Pakai di dokumen',open),
    ...(mode==='template'?[name,btn('Simpan semua halaman',()=>toLib(name.value,templates)),btn('Simpan halaman ini',()=>toLib(name.value,[page()])),
      btn('Hapus dari pustaka',()=>{if(chosen()){lib.splice(s.value,1);saveLib();render()}}),
      btn('Ekspor file',()=>{const t=chosen();if(t)h('a',{href:URL.createObjectURL(new Blob([JSON.stringify(t)])),download:t.name+'.tmpl'}).click()}),
      btn('Impor file',()=>pick('.tmpl',async f=>{const t=JSON.parse(await f.text());toLib(t.name,t.pages)}))]:[]));
}
function header(){
  const go=m=>{mode=m;cur=0;sel.clear();render()};
  const tools=mode==='template'
    ?[btn('Template baru',()=>{mark();templates=[];templates.push(blank());cur=0;sel.clear();render()}),btn('Halaman baru',()=>addPages([blank()])),
      btn('Import PDF/DOCX/PPTX/XLSX',()=>pick('.pdf,.docx,.pptx,.xlsx',importFile)),btn('+ Teks',()=>add('text')),btn('+ Gambar',()=>add('image'))]
    :[...templates.map(t=>btn('+ '+t.name,()=>{mark();doc.push(...fresh([t]));cur=doc.length-1;sel.clear();render()})),...['pdf','docx','pptx','xlsx'].map(f=>btn('Export '+f,()=>exportDoc(f)))];
  $('header').replaceChildren(btn('Template',()=>go('template')),btn('Dokumen',()=>go('document')),h('b',{textContent:mode==='template'?'Mode Template |':'Mode Dokumen |'}),
    btn('↶ Undo',()=>travel(undo,redo),'Ctrl+Z'),btn('↷ Redo',()=>travel(redo,undo),'Ctrl+Y'),...tools);
}
let scale=1,seq=0;
async function stage(){
  const s=$('#stage'),p=page(),n=++seq;s.hidden=!p;if(!p)return;
  const k=Math.min(700/p.w,700/p.h);
  const nodes=await Promise.all(p.items.map(async(e,i)=>{
    const d=h('div',{className:'el'+(sel.has(i)?' sel':'')});d.dataset.i=i;
    Object.assign(d.style,{left:e.x*k+'px',top:e.y*k+'px',width:e.w*k+'px',height:e.h*k+'px',fontSize:e.size*k+'px',color:e.color||'',fontWeight:e.bold?'bold':'',textAlign:e.align||'left',fontFamily:`"${e.font||'Arial'}"`});
    if(e.type==='text')d.textContent=e.text;
    else d.append(e.img?h('img',{src:await crop(e)}):h('div',{className:'plus',textContent:'+'}));
    d.onpointerdown=ev=>{
      if(mode==='document'){if(!e.locked&&e.type==='image'&&!e.img)setImage(i);return}
      ev.preventDefault();document.activeElement.blur();
      if(ev.shiftKey){sel.has(i)?sel.delete(i):sel.add(i);return render()}
      if(!sel.has(i))sel=new Set([i]);
      const moving=[...s.children].filter(c=>sel.has(+c.dataset.i));
      s.querySelectorAll('.el').forEach(c=>c.classList.toggle('sel',sel.has(+c.dataset.i)));
      let dx=0,dy=0;
      onpointermove=m=>{dx=m.clientX-ev.clientX;dy=m.clientY-ev.clientY;moving.forEach(c=>c.style.translate=`${dx}px ${dy}px`)};
      onpointerup=()=>{onpointermove=onpointerup=null;
        if(dx||dy)change(q=>sel.forEach(j=>{const t=q.items[j];t.x=+(t.x+dx/k).toFixed(2);t.y=+(t.y+dy/k).toFixed(2)}));else render()};
    };
    return d;
  }));
  if(n!==seq)return; // sudah ada render yang lebih baru
  scale=k;s.style.width=p.w*k+'px';s.style.height=p.h*k+'px';s.replaceChildren(...nodes);
}
const setImage=i=>pick('image/*',async f=>{const url=await dataURL(f);change(p=>p.items[i].img=url)});
function align(axis,size,f){
  change(p=>{const a=[...sel].map(i=>p.items[i]);
    const lo=to==='kanvas'?0:Math.min(...a.map(e=>e[axis])),hi=to==='kanvas'?p[size]:Math.max(...a.map(e=>e[axis]+e[size]));
    a.forEach(e=>e[axis]=lo+(hi-lo-e[size])*f)});
}
function field(label,value,fn,type='number'){
  return h('label',{},label,h('input',{type,value,step:'0.01',onchange:e=>change(p=>fn(type==='number'?+e.target.value:e.target.value,p))}));
}
function props(a,p){
  const u=choose(Object.keys(U),unit,v=>{unit=v;render()});
  const size=(label,k)=>field(`${label} (${unit})`,+(p[k]/U[unit]).toFixed(3),(v,q)=>q[k]=Math.max(1,v*U[unit]));
  const lockAll=v=>change(q=>q.items.forEach(e=>e.locked=v));
  a.append(field('Nama halaman',p.name,(v,q)=>q.name=v,'text'),h('label',{},'Satuan',u),size('Lebar kanvas','w'),size('Tinggi kanvas','h'),
    btn('🔒 Mark Page as Locked',()=>lockAll(true)),btn('🔓 Buka semua kunci',()=>lockAll(false)));
  if(!sel.size)return a.append(h('small',{},'Shift+klik untuk memilih banyak elemen.'));
  a.append(h('hr'),h('label',{},'Ratakan terhadap',choose(['kanvas','seleksi'],to,v=>to=v)),
    h('div',{},btn('⇤',()=>align('x','w',0),'Rata kiri'),btn('↔ Center H',()=>align('x','w',.5)),btn('⇥',()=>align('x','w',1),'Rata kanan'),
      btn('⤒',()=>align('y','h',0),'Rata atas'),btn('↕ Center V',()=>align('y','h',.5)),btn('⤓',()=>align('y','h',1),'Rata bawah')));
  const items=[...sel].map(i=>p.items[i]),e=items[0],all=fn=>v=>change(q=>sel.forEach(i=>fn(q.items[i],v)));
  a.append(h('label',{},'Terkunci',h('input',{type:'checkbox',checked:items.every(x=>x.locked),onchange:v=>all((t,c)=>t.locked=c)(v.target.checked)})));
  if(items.some(x=>x.type==='text'))a.append(
    h('label',{},'Font',choose([...new Set(['Arial','Calibri','Times New Roman','Georgia','Verdana','Segoe UI','Courier New',...fonts.map(f=>f.name),e.font||'Arial'])],e.font||'Arial',all((t,v)=>t.font=v))),
    btn('Import font',()=>pick('.ttf,.otf,.woff,.woff2',async f=>{try{const x={name:f.name.replace(/\.\w+$/,''),data:await dataURL(f)};await addFont(x);fonts.push(x);store().put(fonts,'fonts');all((t,v)=>t.font=v)(x.name)}catch{alert('Font tidak bisa dibaca')}})),
    h('label',{},'Perataan teks',choose(ALIGN,e.align||'left',all((t,v)=>t.align=v))),
    field('Font (pt)',e.size||12,v=>sel.forEach(i=>page().items[i].size=v)),
    h('label',{},'Warna',h('input',{type:'color',value:/^#[0-9a-f]{6}$/i.test(e.color)?e.color:'#000000',onchange:v=>all((t,c)=>t.color=c)(v.target.value)})));
  if(sel.size===1){
    const i=[...sel][0],num=(label,k)=>field(`${label} (${unit})`,+(e[k]/U[unit]).toFixed(3),(v,q)=>q.items[i][k]=k==='w'||k==='h'?Math.max(1,v*U[unit]):v*U[unit]);
    a.append(field('Nama kotak',e.label||'',(v,q)=>q.items[i].label=v,'text'),num('X','x'),num('Y','y'),num('Lebar','w'),num('Tinggi','h'));
    if(e.type==='image')a.append(btn(e.img?'Ganti isi gambar':'Isi gambar',()=>setImage(i)));
  }
  a.append(btn('Hapus elemen',()=>change(q=>{q.items=q.items.filter((_,i)=>!sel.has(i));sel.clear()})));
}
function form(a,p){
  p.items.forEach((e,i)=>{
    if(e.locked)return;const label=e.label||(e.type==='text'?'Teks':'Gambar');
    if(e.type==='text')return a.append(label,h('textarea',{value:e.text,onchange:v=>change(q=>q.items[i].text=v.target.value)}));
    a.append(btn(`${e.img?'Ganti':'+'} ${label}`,()=>setImage(i)));
    if(!e.img)return;
    a.append(btn('Anotasi '+label,async()=>{const t={...e,notes:[...e.notes||[]]};annotate(t,await crop(e,false),()=>change(q=>q.items[i].notes=t.notes))}));
    for(const [k,l,min,max,def] of [['zoom','Zoom',1,4,1],['px','Geser X',0,1,.5],['py','Geser Y',0,1,.5]])
      a.append(h('label',{},l,h('input',{type:'range',min,max,step:.01,value:e[k]??def,onchange:v=>change(q=>q.items[i][k]=+v.target.value)})));
  });
}
function side(){
  const a=$('aside'),p=page();
  a.replaceChildren(library(),h('select',{size:6,onchange:e=>{cur=+e.target.value;sel.clear();render()}},...list().map((t,i)=>h('option',{value:i,textContent:`${i+1}. ${t.name}`,selected:i===cur}))));
  if(!p)return a.append('Tambahkan halaman atau pakai template dari pustaka.');
  a.append(btn('Hapus halaman',()=>{mark();list().splice(cur,1);cur=0;sel.clear();if(!templates.length)templates.push(blank());render()}));
  (mode==='template'?props:form)(a,p);
}
function render(){save();header();side();stage()}
render();
