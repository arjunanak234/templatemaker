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

let meta={name:'Template baru'},recent=[],version='',zoom=null,mode='template',unit='mm',to='kanvas',templates=[],doc=[],lib=[],fonts=[],cur=0,sel=new Set(),undo=[],redo=[];
const list=()=>mode==='template'?templates:doc, page=()=>list()[cur];
const blank=()=>({name:'Halaman '+(templates.length+1),w:595.28,h:841.89,items:[]});

const db=await new Promise(r=>{const q=indexedDB.open('tm',1);q.onupgradeneeded=()=>q.result.createObjectStore('s');q.onsuccess=()=>r(q.result)});
const store=()=>db.transaction('s','readwrite').objectStore('s');
const get=k=>new Promise(r=>{const q=store().get(k);q.onsuccess=()=>r(q.result)});
// tiap halaman disimpan terpisah; hanya halaman yang berubah yang ditulis ulang
const saved=new WeakSet();let timer;
function save(){clearTimeout(timer);timer=setTimeout(()=>{
  const s=store(),ids=l=>l.map(p=>{p.id??=uid();if(!saved.has(p)){s.put(p,'p:'+p.id);saved.add(p)}return p.id});
  s.put({t:ids(templates),d:ids(doc),meta},'idx');
},600)}
const idx=await get('idx'),old=!idx&&await get('data');
if(idx){const load=async a=>Promise.all(a.map(i=>get('p:'+i)));templates=await load(idx.t);doc=await load(idx.d);[...templates,...doc].forEach(p=>saved.add(p))}
else if(old)({templates,doc}=old);
if(idx?.meta)meta=idx.meta;recent=await get('recent')||[];version=await window.api.version();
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
  const key=JSON.stringify([e.w,e.h,e.zoom,e.px,e.py,e.rot,e.fh,e.fv,notes&&e.notes]);
  const m=cache.get(e.img)||cache.set(e.img,new Map()).get(e.img);if(m.has(key))return m.get(key);
  const im=new Image();im.src=e.img;await im.decode();
  const c=h('canvas',{width:Math.round(e.w*2),height:Math.round(e.h*2)}),g=c.getContext('2d'),f=fit(e,c.width,c.height,im);
  g.translate(c.width/2,c.height/2);g.rotate(f.t);g.scale(e.fh?-1:1,e.fv?-1:1);
  g.drawImage(im,-im.width*f.k/2+f.rx*(.5-(e.px??.5)),-im.height*f.k/2+f.ry*(.5-(e.py??.5)),im.width*f.k,im.height*f.k);
  g.setTransform(1,0,0,1,0,0);if(notes)draw(c,e.notes);
  const url=c.toDataURL('image/png');if(m.size>3)m.clear();m.set(key,url);return url;
}
// skala "cover" dan ruang geser untuk gambar yang diputar
function fit(e,W,H,im){
  const t=(e.rot||0)*Math.PI/180,C=Math.abs(Math.cos(t)),S=Math.abs(Math.sin(t)),bw=W*C+H*S,bh=W*S+H*C;
  const k=Math.max(bw/im.width,bh/im.height)*(e.zoom||1);
  return{t,k,rx:im.width*k-bw,ry:im.height*k-bh};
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
// file template (.tmpl)
function remember(){recent=[{path:meta.path,name:meta.name},...recent.filter(r=>r.path!==meta.path)].slice(0,8);store().put(recent,'recent')}
async function saveTpl(as){
  const used=new Set(templates.flatMap(p=>p.items.map(e=>e.font)));
  const json=JSON.stringify({format:'templatemaker',name:meta.name,pages:templates,fonts:fonts.filter(f=>used.has(f.name))});
  try{const r=await window.api.saveTpl(json,meta.name,as?null:meta.path);if(!r)return;meta=r;remember();render()}catch(x){alert('Gagal menyimpan: '+x.message)}
}
const fresh=(pages,extra)=>clone(pages).map(p=>({...p,...extra,id:uid()}));
async function useTpl(t,path){
  for(const f of t.fonts||[])if(!fonts.some(x=>x.name===f.name)){await addFont(f);fonts.push(f);store().put(fonts,'fonts')}
  mark();sel.clear();zoom=null;
  if(mode==='template'){templates=fresh(t.pages);meta={name:t.name,path};cur=0}
  else{cur=doc.length;doc.push(...fresh(t.pages,{tpl:t.name,gid:uid()}))}
}
async function openTpl(path){
  try{const r=await window.api.openTpl(path);if(!r)return;const t=JSON.parse(r.text);if(!t.pages?.length)throw Error('bukan file template');
    await useTpl(t,r.path);meta.path===r.path&&(meta.name=r.name);recent=[{path:r.path,name:r.name},...recent.filter(x=>x.path!==r.path)].slice(0,8);store().put(recent,'recent');render()}
  catch(x){alert('Gagal membuka: '+x.message)}
}
const title=t=>h('h4',{textContent:t});
const row=(...k)=>h('div',{className:'row'},...k);
const listbox=(opts,val,fn,size=5)=>h('select',{size,onchange:e=>fn(e.target.value)},...opts.map(([v,t])=>h('option',{value:v,textContent:t,selected:v===val})));
const show=i=>{cur=i;sel.clear();render()};
const gid=p=>p.gid||p.id||p.name;
const recents=()=>[title('Recent'),...recent.map(r=>btn(r.name,()=>openTpl(r.path),r.path))];
function layers(p){
  const rows=p.items.map((e,i)=>({e,i})).filter(x=>mode==='template'||!x.e.locked).reverse();
  return[title('Layer'),h('div',{id:'layers'},...rows.map(({e,i})=>h('div',{className:sel.has(i)?'on':'',
    onclick:v=>{if(v.shiftKey)sel.has(i)?sel.delete(i):sel.add(i);else sel=new Set([i]);render()}},
    `${e.type==='text'?'T':'🖼'} ${e.label||(e.type==='text'?e.text.slice(0,24):'Gambar '+(i+1))}${e.locked?' 🔒':''}`)))];
}
const move=d=>change(p=>{const i=[...sel][0],j=i+d;if(sel.size!==1||!p.items[j])return;[p.items[i],p.items[j]]=[p.items[j],p.items[i]];sel=new Set([j])});
function side(){
  const p=page(),T=mode==='template';
  const go=m=>{mode=m;sel.clear();zoom=null;show(0)};
  const top=[row(btn('Template',()=>go('template')),btn('Dokumen',()=>go('document'))),h('h3',{textContent:T?'Mode Template':'Mode Dokumen'}),
    row(btn('↶ Undo',()=>travel(undo,redo),'Ctrl+Z'),btn('↷ Redo',()=>travel(redo,undo),'Ctrl+Y'))];
  if(T){
    top.push(title('File template'),h('input',{value:meta.name,onchange:e=>{meta.name=e.target.value||'Template';render()}}),
      row(btn('Simpan',()=>saveTpl(false)),btn('Simpan sebagai',()=>saveTpl(true))),
      row(btn('Baru',()=>{mark();templates=[];templates.push(blank());meta={name:'Template baru'};show(0)}),btn('Browse…',()=>openTpl())),...recents(),
      ...(lib.length?[title('Pustaka versi lama'),...lib.map(t=>btn(t.name,async()=>{await useTpl(t);render()}))]:[]),
      title('Halaman'),listbox(templates.map((t,i)=>[String(i),`${i+1}. ${t.name}`]),String(cur),v=>show(+v)),
      row(btn('+ Halaman',()=>addPages([blank()])),btn('Hapus halaman',()=>{mark();templates.splice(cur,1);if(!templates.length)templates.push(blank());show(0)})),
      btn('Import PDF/DOCX/PPTX/XLSX',()=>pick('.pdf,.docx,.pptx,.xlsx',importFile)),row(btn('+ Teks',()=>add('text')),btn('+ Gambar',()=>add('image'))));
  }else{
    top.push(btn('[+] Tambah file template (Browse…)',()=>openTpl()),...recents());
    if(p){const groups=[...new Map(doc.map(x=>[gid(x),x.tpl||x.name]))],mine=doc.map((x,i)=>[x,i]).filter(([x])=>gid(x)===gid(p));
      top.push(title('Template di dokumen'),listbox(groups,gid(p),v=>show(doc.findIndex(x=>gid(x)===v)),3),
        btn('Hapus template ini',()=>{mark();doc=doc.filter(x=>gid(x)!==gid(p));show(0)}),
        title('Halaman'),listbox(mine.map(([x,i])=>[String(i),x.name]),String(cur),v=>show(+v),4),
        title('Export'),row(...['pdf','docx','pptx','xlsx'].map(f=>btn(f,()=>exportDoc(f)))));
    }
  }
  if(p)top.push(...layers(p));
  $('#side').replaceChildren(...top);
}
const setImage=i=>pick('image/*',async f=>{const url=await dataURL(f);change(p=>Object.assign(p.items[i],{img:url,px:.5,py:.5,zoom:1,rot:0,notes:[]}))});
function align(axis,size,f){
  change(p=>{const a=[...sel].map(i=>p.items[i]);
    const lo=to==='kanvas'?0:Math.min(...a.map(e=>e[axis])),hi=to==='kanvas'?p[size]:Math.max(...a.map(e=>e[axis]+e[size]));
    a.forEach(e=>e[axis]=lo+(hi-lo-e[size])*f)});
}
function field(label,value,fn,type='number'){
  return h('label',{},label,h('input',{type,value,step:type==='number'?'0.01':undefined,onchange:e=>change(p=>fn(type==='number'?+e.target.value:e.target.value,p))}));
}
const slider=(label,value,min,max,step,fn)=>h('label',{},label,h('input',{type:'range',min,max,step,value,onchange:e=>change(p=>fn(+e.target.value,p))}));
function imageTools(e,i){
  const set=o=>change(q=>Object.assign(q.items[i],o)),out=[btn(e.img?'Ganti gambar':'Isi gambar',()=>setImage(i))];
  if(!e.img)return out;
  return[...out,btn('Annotate',async()=>{const t={...e,notes:[...e.notes||[]]};annotate(t,await crop(e,false),()=>set({notes:t.notes}))}),
    h('small',{},'Geser gambar di kanvas untuk mengatur crop.'),
    slider('Zoom gambar',e.zoom||1,1,5,.01,(v,q)=>q.items[i].zoom=v),
    slider(`Putar ${e.rot||0}°`,e.rot||0,-180,180,1,(v,q)=>q.items[i].rot=v),field('Derajat',e.rot||0,(v,q)=>q.items[i].rot=Math.round(v)),
    row(btn('⟲ 90°',()=>set({rot:((e.rot||0)+270)%360})),btn('⟳ 90°',()=>set({rot:((e.rot||0)+90)%360}))),
    row(btn('Flip ↔',()=>set({fh:!e.fh})),btn('Flip ↕',()=>set({fv:!e.fv}))),
    btn('Reset crop',()=>set({px:.5,py:.5,zoom:1,rot:0,fh:false,fv:false}))];
}
function textTools(e){
  const all=(k,v)=>change(q=>sel.forEach(i=>q.items[i][k]=v));
  return[h('label',{},'Font',choose([...new Set(['Arial','Calibri','Times New Roman','Georgia','Verdana','Segoe UI','Courier New',...fonts.map(f=>f.name),e.font||'Arial'])],e.font||'Arial',v=>all('font',v))),
    btn('Import font',()=>pick('.ttf,.otf,.woff,.woff2',async f=>{try{const x={name:f.name.replace(/\.\w+$/,''),data:await dataURL(f)};await addFont(x);fonts.push(x);store().put(fonts,'fonts');all('font',x.name)}catch{alert('Font tidak bisa dibaca')}})),
    h('label',{},'Perataan teks',choose(ALIGN,e.align||'left',v=>all('align',v))),
    field('Font (pt)',e.size||12,v=>sel.forEach(i=>page().items[i].size=v)),
    h('label',{},'Warna',h('input',{type:'color',value:/^#[0-9a-f]{6}$/i.test(e.color)?e.color:'#000000',onchange:v=>all('color',v.target.value)}))];
}
const textbox=(e,i)=>[h('small',{},e.label||'Teks'),h('textarea',{value:e.text,onchange:v=>change(q=>q.items[i].text=v.target.value)})];
function panel(){
  const a=$('#panel'),p=page(),T=mode==='template';a.replaceChildren();if(!p)return a.append('Tambahkan file template dari sidebar.');
  const i=[...sel][0],e=p.items[i];
  if(T){
    const size=(label,k)=>field(`${label} (${unit})`,+(p[k]/U[unit]).toFixed(3),(v,q)=>q[k]=Math.max(1,v*U[unit]));
    const lockAll=v=>change(q=>q.items.forEach(x=>x.locked=v));
    if(!e)return a.append(title('Halaman'),field('Nama halaman',p.name,(v,q)=>q.name=v,'text'),h('label',{},'Satuan',choose(Object.keys(U),unit,v=>{unit=v;render()})),size('Lebar kanvas','w'),size('Tinggi kanvas','h'),
      btn('🔒 Mark Page as Locked',()=>lockAll(true)),btn('🔓 Buka semua kunci',()=>lockAll(false)));
    const items=[...sel].map(j=>p.items[j]);
    a.append(title('Elemen'),h('label',{},'Terkunci',h('input',{type:'checkbox',checked:items.every(x=>x.locked),onchange:v=>change(q=>sel.forEach(j=>q.items[j].locked=v.target.checked))})),
      h('label',{},'Ratakan terhadap',choose(['kanvas','seleksi'],to,v=>to=v)),
      row(btn('⇤',()=>align('x','w',0)),btn('↔ Center H',()=>align('x','w',.5)),btn('⇥',()=>align('x','w',1))),
      row(btn('⤒',()=>align('y','h',0)),btn('↕ Center V',()=>align('y','h',.5)),btn('⤓',()=>align('y','h',1))),
      row(btn('Naikkan layer',()=>move(1)),btn('Turunkan layer',()=>move(-1))));
    if(items.some(x=>x.type==='text'))a.append(...textTools(e));
    if(sel.size===1){
      const num=(label,k)=>field(`${label} (${unit})`,+(e[k]/U[unit]).toFixed(3),(v,q)=>q.items[i][k]=k==='w'||k==='h'?Math.max(1,v*U[unit]):v*U[unit]);
      a.append(field('Nama layer',e.label||'',(v,q)=>q.items[i].label=v,'text'),num('X','x'),num('Y','y'),num('Lebar','w'),num('Tinggi','h'),...(e.type==='image'?imageTools(e,i):textbox(e,i)));
    }
    a.append(btn('Hapus elemen',()=>change(q=>{q.items=q.items.filter((_,j)=>!sel.has(j));sel.clear()})));
  }else{
    if(e&&!e.locked)return a.append(title(e.label||'Elemen'),...(e.type==='image'?imageTools(e,i):[...textbox(e,i),...textTools(e)]));
    a.append(title('Isi halaman'),...p.items.flatMap((x,j)=>x.locked?[]:x.type==='text'?textbox(x,j):[btn(`${x.img?'Ganti':'+'} ${x.label||'Gambar'}`,()=>setImage(j))]));
  }
}
let scale=1,seq=0;
function setZoom(f){zoom=Math.min(8,Math.max(.1,scale*f));stage()}
$('#in').onclick=()=>setZoom(1.2);$('#out').onclick=()=>setZoom(1/1.2);$('#fit').onclick=()=>{zoom=null;stage()};
$('#view').addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();setZoom(e.deltaY<0?1.1:1/1.1)}},{passive:false});
onresize=()=>stage();
async function stage(){
  const s=$('#stage'),v=$('#view'),p=page(),n=++seq;s.hidden=!p;if(!p)return;
  const k=zoom||Math.max(.1,Math.min((v.clientWidth-48)/p.w,(v.clientHeight-80)/p.h));
  const box=(e,d)=>(Object.assign(d.style,{left:e.x*k+'px',top:e.y*k+'px',width:e.w*k+'px',height:e.h*k+'px'}),d);
  const nodes=await Promise.all(p.items.map(async(e,i)=>{
    const d=box(e,h('div',{className:'el'}));d.dataset.i=i;
    Object.assign(d.style,{fontSize:e.size*k+'px',color:e.color||'',fontWeight:e.bold?'bold':'',textAlign:e.align||'left',fontFamily:`"${e.font||'Arial'}"`});
    if(e.type==='text')d.textContent=e.text;
    else d.append(e.img?h('img',{src:await crop(e)}):h('div',{className:'plus',textContent:'+'}));
    d.onpointerdown=ev=>down(ev,i,k);
    return d;
  }));
  if(n!==seq)return; // sudah ada render yang lebih baru
  scale=k;$('#pct').textContent=Math.round(k*100)+'%';s.style.width=p.w*k+'px';s.style.height=p.h*k+'px';
  s.replaceChildren(...nodes,...[...sel].filter(i=>p.items[i]).map(i=>box(p.items[i],h('div',{className:'mark'}))));
}
function down(ev,i,k){
  ev.preventDefault();document.activeElement.blur();
  const p=page(),r=$('#stage').getBoundingClientRect(),x=(ev.clientX-r.left)/k,y=(ev.clientY-r.top)/k;
  // layer yang dipilih di sidebar diutamakan walau tertutup elemen lain
  if(!ev.shiftKey)i=[...sel].find(j=>{const t=p.items[j];return x>=t.x&&x<=t.x+t.w&&y>=t.y&&y<=t.y+t.h})??i;
  const e=p.items[i],T=mode==='template';
  if(!T&&e.locked)return;
  if(ev.shiftKey){sel.has(i)?sel.delete(i):sel.add(i);return render()}
  if(!sel.has(i))sel=new Set([i]);
  if(!T&&e.type==='image'&&!e.img){render();return setImage(i)}
  let dx=0,dy=0;
  const nodes=T?[...$('#stage').children].filter(c=>c.className==='el'&&sel.has(+c.dataset.i)):[];
  onpointermove=m=>{dx=m.clientX-ev.clientX;dy=m.clientY-ev.clientY;nodes.forEach(c=>c.style.translate=`${dx}px ${dy}px`)};
  onpointerup=async()=>{onpointermove=onpointerup=null;
    if(!dx&&!dy)return render();
    if(T)return change(q=>sel.forEach(j=>{const t=q.items[j];t.x=+(t.x+dx/k).toFixed(2);t.y=+(t.y+dy/k).toFixed(2)}));
    if(e.type!=='image')return;
    const im=new Image();im.src=e.img;await im.decode();
    const f=fit(e,e.w*k,e.h*k,im),c=Math.cos(f.t),sn=Math.sin(f.t),lx=(dx*c+dy*sn)*(e.fh?-1:1),ly=(dy*c-dx*sn)*(e.fv?-1:1),lim=v=>Math.min(1,Math.max(0,v));
    change(q=>{const t=q.items[i];if(f.rx>.5)t.px=lim((e.px??.5)-lx/f.rx);if(f.ry>.5)t.py=lim((e.py??.5)-ly/f.ry)});
  };
}
function render(){save();document.title=`TemplateMaker v${version} — ${mode==='template'?meta.name:'Dokumen'}`;side();panel();stage()}
render();
