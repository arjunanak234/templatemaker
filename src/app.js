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

let dmeta={name:'Laporan baru'},drecent=[],meta={name:'Template baru'},recent=[],version='',zoom=null,mode='template',unit='mm',to='kanvas',templates=[],doc=[],lib=[],fonts=[],cur=0,sel=new Set(),undo=[],redo=[];
const list=()=>mode==='template'?templates:doc, page=()=>list()[cur];
const blank=()=>({name:'Halaman '+(templates.length+1),w:595.28,h:841.89,items:[]});

const db=await new Promise(r=>{const q=indexedDB.open('tm',1);q.onupgradeneeded=()=>q.result.createObjectStore('s');q.onsuccess=()=>r(q.result)});
const store=()=>db.transaction('s','readwrite').objectStore('s');
const get=k=>new Promise(r=>{const q=store().get(k);q.onsuccess=()=>r(q.result)});
// tiap halaman disimpan terpisah; hanya halaman yang berubah yang ditulis ulang
const saved=new WeakSet();let timer;
function save(){clearTimeout(timer);timer=setTimeout(flush,600)}
function flush(){clearTimeout(timer);
  const s=store(),ids=l=>l.map(p=>{p.id??=uid();if(!saved.has(p)){s.put(p,'p:'+p.id);saved.add(p)}return p.id});
  s.put({t:ids(templates),d:ids(doc),meta,dmeta},'idx');
}
const idx=await get('idx'),old=!idx&&await get('data');
if(idx){const load=async a=>Promise.all(a.map(i=>get('p:'+i)));templates=await load(idx.t);doc=await load(idx.d);[...templates,...doc].forEach(p=>saved.add(p))}
else if(old)({templates,doc}=old);
if(idx?.meta)meta=idx.meta;if(idx?.dmeta)dmeta=idx.dmeta;drecent=await get('drecent')||[];recent=await get('recent')||[];version=await window.api.version();
lib=await get('lib')||[];fonts=await get('fonts')||[];
const addFont=async f=>document.fonts.add(await new FontFace(f.name,`url(${f.data})`).load());
for(const f of fonts)await addFont(f).catch(()=>{});
if(!templates.length)templates.push(blank());

function mark(){undo.push([templates.slice(),doc.slice(),meta]);if(undo.length>60)undo.shift();redo=[]}
function change(fn){mark();if(page())list()[cur]=clone(page());fn(page());render()}
function travel(from,into){
  if(!from.length)return;into.push([templates.slice(),doc.slice(),meta]);[templates,doc,meta]=from.pop();
  cur=Math.max(0,Math.min(cur,list().length-1));sel.clear();render();
}
onkeydown=e=>{
  if(/INPUT|TEXTAREA/.test(e.target.tagName))return;const k=e.key.toLowerCase();
  if(k==='delete'&&mode==='template')return delEl();if(!e.ctrlKey)return;
  if(k==='c')return copyEl();if(k==='d'){e.preventDefault();return pasteEl([...sel].map(i=>page().items[i]))}
  if(k==='z'&&!e.shiftKey)travel(undo,redo);else if(k==='y'||k==='z')travel(redo,undo);else return;e.preventDefault();
};

const pick=(accept,fn)=>h('input',{type:'file',accept,onchange:e=>e.target.files[0]&&fn(e.target.files[0])}).click();
const dataURL=f=>new Promise(r=>{const x=new FileReader();x.onload=()=>r(x.result);x.readAsDataURL(f)});
const cache=new Map();
async function crop(e,notes=true,res=2){
  if(!e.img)return null;
  const key=JSON.stringify([e.w,e.h,e.zoom,e.px,e.py,e.rot,e.fh,e.fv,notes&&e.notes,res]);
  const m=cache.get(e.img)||cache.set(e.img,new Map()).get(e.img);if(m.has(key))return m.get(key);
  const im=new Image();im.src=e.img;await im.decode();
  const c=h('canvas',{width:Math.round(e.w*res),height:Math.round(e.h*res)}),g=c.getContext('2d'),f=fit(e,c.width,c.height,im);
  g.translate(c.width/2,c.height/2);g.rotate(f.t);g.scale(e.fh?-1:1,e.fv?-1:1);
  g.drawImage(im,-im.width*f.k/2+f.rx*(.5-(e.px??.5)),-im.height*f.k/2+f.ry*(.5-(e.py??.5)),im.width*f.k,im.height*f.k);
  g.setTransform(1,0,0,1,0,0);if(notes)draw(c,e.notes);
  const url=res>2?encode(c):c.toDataURL('image/png');if(m.size>3)m.clear();m.set(key,url);return url;
}
// skala "cover" dan ruang geser untuk gambar yang diputar
function fit(e,W,H,im){
  const t=(e.rot||0)*Math.PI/180,C=Math.abs(Math.cos(t)),S=Math.abs(Math.sin(t)),bw=W*C+H*S,bh=W*S+H*C;
  const k=Math.max(bw/im.width,bh/im.height)*(e.zoom||1);
  return{t,k,rx:im.width*k-bw,ry:im.height*k-bh};
}
function addPages(pages){mark();cur=templates.length;templates.push(...pages);sel.clear();render()}
async function pdfPage(p,name){
  const v=p.getViewport({scale:1}),big=p.getViewport({scale:2}),c=h('canvas',{width:big.width,height:big.height}),g=c.getContext('2d'),ink=[];
  g.fillText=function(s,x,y){const m=this.getTransform();ink.push([(m.a*x+m.c*y+m.e)/2,(m.b*x+m.d*y+m.f)/2,this.fillStyle])};g.strokeText=()=>{};
  await p.render({canvasContext:g,viewport:big}).promise;
  const items=[{type:'image',locked:true,img:c.toDataURL('image/jpeg',.92),x:0,y:0,w:v.width,h:v.height}];let last;
  for(const t of (await p.getTextContent()).items){
    if(!t.str)continue;
    const m=pdfjs.Util.transform(v.transform,t.transform),size=+Math.hypot(m[2],m[3]).toFixed(1),x=m[4],base=m[5];
    let face='';try{face=p.commonObjs.get(t.fontName).name.replace(/^\w+\+/,'')}catch{}
    const color=ink.reduce((a,q)=>{const d=Math.hypot(q[0]-x,q[1]-base);return d<a[0]?[d,q[2]]:a},[size*2,'#000000'])[1];
    const r={t:t.str,size,bold:/bold|black|heavy/i.test(face),italic:/italic|oblique/i.test(face),color,font:face.split(/[-,]/)[0]||'Arial'};
    if(last&&Math.abs(last.base-base)<size*.3&&x-last.end<size&&x>=last.end-size){const e=last.e;e.runs.push(r);e.text+=r.t;last.end=x+t.width;e.w=last.end-e.x+2}
    else if(t.str.trim()){const e={type:'text',x,y:base-size*.95,w:t.width+2,h:size*1.2,text:r.t,runs:[r],size,font:r.font,color,nowrap:true};items.push(e);last={e,base,end:x+t.width}}
  }
  return{name,w:v.width,h:v.height,items};
}
async function importFile(f){
  try{
    const ext=f.name.split('.').pop().toLowerCase(),buf=await f.arrayBuffer();let pages=[];
    if(ext==='pdf'){
      const pdf=await pdfjs.getDocument({data:buf}).promise;
      for(let i=1;i<=pdf.numPages;i++)pages.push(await pdfPage(await pdf.getPage(i),`${f.name} ${i}`));
    }else pages=ext==='xlsx'?await window.api.importXlsx(buf):await imp[ext](buf);
    if(!pages.length)throw Error('tidak ada halaman');
    const picked=await choosePages(f.name,pages);if(!picked.length)return;
    mark();mode='template';templates=picked;meta={name:f.name.replace(/\.\w+$/,'')};cur=0;sel.clear();zoom=null;render();
  }catch(x){alert('Import gagal: '+x.message)}
}
const KEYS=[['bold','B'],['italic','I'],['underline','U'],['strike','S']];
const runs=e=>(e.runs||[{t:e.text}]).map(r=>({...e,...r}));
const deco=r=>[r.underline&&'underline',r.strike&&'line-through'].filter(Boolean).join(' ')||'none';
const spans=(e,k)=>h('div',{},...runs(e).map(r=>{const s=h('span',{textContent:r.t});Object.assign(s.style,{fontSize:(r.size||12)*k+'px',fontWeight:r.bold?'bold':'normal',fontStyle:r.italic?'italic':'normal',textDecoration:deco(r),color:r.color||'',fontFamily:`"${r.font||'Arial'}"`});return s}));
const setStyle=(t,key,v)=>{t[key]=v;t.runs?.forEach(r=>delete r[key])};
// ganti isi teks tanpa membuang gaya per huruf
function retext(e,t){
  if(e.runs){const st=e.runs.flatMap(r=>Array.from(r.t,()=>r)),a=[...e.text],b=[...t];let p=0,q=0;
    while(p<a.length&&a[p]===b[p])p++;while(q<a.length-p&&q<b.length-p&&a.at(-1-q)===b.at(-1-q))q++;
    const out=[];let last;b.forEach((c,i)=>{const r=st[i<p?i:i>=b.length-q?a.length-b.length+i:Math.max(0,p-1)]||e.runs[0];if(r===last)out.at(-1).t+=c;else out.push({...r,t:c});last=r});e.runs=out}
  e.text=t;
}
let clip=[],snap=false,grid=false;
const copyEl=()=>{navigator.clipboard.writeText('TemplateMaker').catch(()=>{});clip=[...sel].map(i=>clone(page().items[i]))};
const pasteEl=(src=clip)=>{if(!src.length||!page())return;change(p=>{const n=p.items.length;p.items.push(...src.map(e=>({...clone(e),x:e.x+10,y:e.y+10,locked:false})));sel=new Set(src.map((_,i)=>n+i))})};
const delEl=()=>sel.size&&change(q=>{q.items=q.items.filter((e,j)=>!sel.has(j));sel.clear()});
const dupPage=()=>{if(!page())return;mark();const c={...clone(page()),id:uid()};c.name+=' (salinan)';list().splice(cur+1,0,c);show(cur+1)};
const delPage=()=>{if(!page())return;mark();list().splice(cur,1);if(!templates.length)templates.push(blank());show(Math.max(0,Math.min(cur,list().length-1)))};
const importFont=()=>pick('.ttf,.otf,.woff,.woff2',async f=>{try{const x={name:f.name.replace(/\.\w+$/,''),data:await dataURL(f)};await addFont(x);fonts.push(x);store().put(fonts,'fonts');render()}catch{alert('Font tidak bisa dibaca')}});
const importMenu=()=>h('details',{},h('summary',{textContent:'[+] Import'}),btn('Import file template',()=>openTpl()),btn('Import font',importFont));
// isi placeholder kosong dulu; sisanya jadi gambar baru di tengah, seukuran gambar terakhir
async function putImages(files,first){
  if(!page())return;const urls=await Promise.all(files.map(dataURL));
  change(p=>{
    const empty=p.items.flatMap((e,i)=>e.type==='image'&&!e.img&&!e.locked&&i!==first?[i]:[]);
    const targets=first==null?empty:[first,...empty];
    let last=p.items.findLast(e=>e.type==='image'&&!e.locked),id;
    urls.forEach((img,n)=>{
      const fill={img,px:.5,py:.5,zoom:1,rot:0,fh:false,fv:false,notes:[]};
      if(n<targets.length){id=targets[n];last=Object.assign(p.items[id],fill)}
      else{const w=last?.w??200,ht=last?.h??150,off=(n-targets.length)*12;
        id=p.items.push({type:'image',label:'Gambar '+(p.items.length+1),x:(p.w-w)/2+off,y:(p.h-ht)/2+off,w,h:ht,...fill})-1}
    });
    sel=new Set([id]);
  });
}
const images=list=>[...list||[]].filter(f=>f.type.startsWith('image/'));
const picked=()=>{const i=[...sel][0],e=page()?.items[i];return sel.size===1&&e.type==='image'&&!e.locked?i:null};
ondragover=e=>e.preventDefault();
ondrop=e=>{
  e.preventDefault();const files=images(e.dataTransfer.files);if(!files.length)return;
  const i=e.target.closest?.('.el')?.dataset.i,t=page()?.items[i];
  putImages(files,t&&t.type==='image'&&!t.img&&!t.locked?+i:undefined);
};
addEventListener('paste',e=>{
  const files=images(e.clipboardData.files);
  if(files.length){e.preventDefault();const i=picked();return putImages(i==null?files:files.slice(0,1),i??undefined)}
  if(!/INPUT|TEXTAREA/.test(e.target.tagName))pasteEl();
});
let lastClick={};
function node(e,k){
  const d=h('div',{className:'el'});
  Object.assign(d.style,{left:e.x*k+'px',top:e.y*k+'px',width:e.w*k+'px',height:e.h*k+'px',fontSize:(e.size||12)*k+'px',color:e.color||'',fontWeight:e.bold?'bold':'',textAlign:e.align||'left',fontFamily:`"${e.font||'Arial'}"`,
    padding:(e.pad||[0,0,0,0]).map((_,i,a)=>a[[1,2,3,0][i]]*k+'px').join(' '),lineHeight:e.line||1.2,whiteSpace:e.nowrap?'pre':'pre-wrap',transform:e.angle?`rotate(${e.angle}deg)`:'',justifyContent:{middle:'center',bottom:'flex-end'}[e.valign]||'flex-start'});
  return d;
}
const PH='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80"><rect width="100" height="80" fill="#e2e4e7"/><circle cx="68" cy="25" r="8" fill="#8c8f94"/><path d="M10 65L36 30L55 55L65 44L90 65Z" fill="#8c8f94"/></svg>');
const noPad=e=>{if(!e.pad)return;const [l,t,r,b]=e.pad;Object.assign(e,{x:e.x+l,y:e.y+t,w:e.w-l-r,h:e.h-t-b,pad:null})};
function choosePages(name,pages){
  return new Promise(done=>{
    const boxes=pages.map(()=>h('input',{type:'checkbox',checked:true}));
    const thumbs=pages.map((p,i)=>{const k=150/p.w,t=h('div',{className:'thumb'});t.style.height=p.h*k+'px';
      for(const e of p.items){const d=node(e,k);d.append(e.type==='text'?spans(e,k):e.img?h('img',{src:e.img}):'');t.append(d)}
      return h('label',{className:'pick'},t,h('span',{},boxes[i],` ${i+1}. ${p.name}`))});
    let result=[];const bare=h('input',{type:'checkbox'});
    const d=h('dialog',{},h('h3',{textContent:`Pilih halaman dari ${name}`}),
      row(btn('Pilih semua',()=>boxes.forEach(b=>b.checked=true)),btn('Kosongkan',()=>boxes.forEach(b=>b.checked=false))),h('div',{id:'thumbs'},...thumbs),
      h('label',{},bare,'Tanpa margin teks (kotak jadi pas dengan teks)'),
      row(btn('Buat template',()=>{result=pages.filter((_,i)=>boxes[i].checked);if(bare.checked)result.forEach(p=>p.items.forEach(noPad));d.close()}),btn('Batal',()=>d.close())));
    d.onclose=()=>{d.remove();done(result)};document.body.append(d);d.showModal();
  });
}
function add(type){
  change(p=>{p.items.push({type,label:(type==='text'?'Teks ':'Gambar ')+(p.items.length+1),x:36,y:36,w:200,h:type==='text'?40:150,size:12,text:'Teks'});sel=new Set([p.items.length-1])});
}
async function exportDoc(f){
  if(!doc.length)return alert('Tambahkan halaman di mode Dokumen dulu');
  const pages=await Promise.all(doc.map(async p=>({...p,items:await Promise.all(p.items.map(async e=>e.type==='image'?{...e,img:null,notes:null,src:await crop(e,true,4)||h('canvas',{width:Math.max(1,Math.round(e.w)),height:Math.max(1,Math.round(e.h))}).toDataURL('image/png')}:e))})));
  alert(await window.api.export(f,pages,fonts).catch(e=>'Gagal: '+e.message));
}
// JPEG bila tidak transparan, PNG bila ada bagian transparan
function encode(c){const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=4)if(d[i]<255)return c.toDataURL('image/png');return c.toDataURL('image/jpeg',.9)}
const slimmed=new Map();
async function slim(url){
  if(url.length<2e5||/^data:image\/(svg|gif)/.test(url))return url;if(slimmed.has(url))return slimmed.get(url);
  const im=new Image();im.src=url;await im.decode();
  const k=Math.min(1,3000/Math.max(im.width,im.height)),c=h('canvas',{width:Math.round(im.width*k),height:Math.round(im.height*k)});
  c.getContext('2d').drawImage(im,0,0,c.width,c.height);
  const out=encode(c),best=out.length<url.length?out:url;slimmed.set(url,best);return best;
}
async function pack(format,name,pages,used){
  const assets=[],ref=async url=>{const u=await slim(url);let n=assets.indexOf(u);if(n<0)n=assets.push(u)-1;return'@'+n},out=[];
  for(const p of pages){const items=[];for(const e of p.items)items.push(e.img?{...e,img:await ref(e.img)}:e);out.push({...p,items})}
  return JSON.stringify({format,version:2,name,pages:out,assets,fonts:fonts.filter(f=>used.has(f.name))});
}
const unpack=text=>{const t=JSON.parse(text);for(const p of t.pages||[])for(const e of p.items)if(e.img?.[0]==='@')e.img=t.assets[+e.img.slice(1)];return t};
// laporan (.tmdoc): draf otomatis tersimpan di perangkat, file manual bisa dibuka lagi
const rememberDoc=()=>{if(!dmeta.path)return;drecent=[{...dmeta},...drecent.filter(r=>r.path!==dmeta.path)].slice(0,8);store().put(drecent,'drecent')};
async function saveDoc(as){
  const used=new Set(doc.flatMap(p=>p.items.flatMap(e=>[e.font,...(e.runs||[]).map(r=>r.font)])));
  const json=await pack('templatemaker-doc',dmeta.name,doc,used);
  try{const r=await window.api.saveTpl(json,dmeta.name,as?null:dmeta.path,'tmdoc');if(!r)return;dmeta=r;rememberDoc();render();flush()}catch(x){alert('Gagal menyimpan: '+x.message)}
}
async function openDoc(path){
  try{const r=await window.api.openTpl(path,'tmdoc');if(!r)return;const t=unpack(r.text);if(t.format!=='templatemaker-doc')throw Error('bukan file laporan');
    for(const f of t.fonts||[])if(!fonts.some(x=>x.name===f.name)){await addFont(f);fonts.push(f);store().put(fonts,'fonts')}
    mark();doc=fresh(t.pages);dmeta={name:r.name,path:r.path};rememberDoc();sel.clear();show(0)}
  catch(x){alert('Gagal membuka: '+x.message)}
}
addEventListener('pagehide',flush);document.addEventListener('visibilitychange',()=>document.hidden&&flush());
// file template (.tmpl)
function remember(){recent=[{path:meta.path,name:meta.name},...recent.filter(r=>r.path!==meta.path)].slice(0,8);store().put(recent,'recent')}
async function saveTpl(as){
  const used=new Set(templates.flatMap(p=>p.items.map(e=>e.font)));
  const json=await pack('templatemaker',meta.name,templates,used);
  try{const r=await window.api.saveTpl(json,meta.name,as?null:meta.path,'tmpl');if(!r)return;meta=r;remember();render()}catch(x){alert('Gagal menyimpan: '+x.message)}
}
const fresh=(pages,extra)=>clone(pages).map(p=>({...p,...extra,id:uid()}));
async function useTpl(t,path){
  for(const f of t.fonts||[])if(!fonts.some(x=>x.name===f.name)){await addFont(f);fonts.push(f);store().put(fonts,'fonts')}
  mark();sel.clear();zoom=null;
  if(mode==='template'){templates=fresh(t.pages);meta={name:t.name,path};cur=0}
  else{cur=doc.length;const g=uid(),ps=fresh(t.pages,{tpl:t.name,gid:g});
    for(const p of ps)for(const e of p.items)if(e.type==='image'&&!e.locked){for(const k of ['notes','zoom','px','py','rot','fh','fv'])delete e[k];e.img=null}
    doc.push(...ps)}
}
async function openTpl(path){
  try{const r=await window.api.openTpl(path,'tmpl');if(!r)return;const t=unpack(r.text);if(!t.pages?.length)throw Error('bukan file template');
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
  const go=m=>{$('#side').classList.remove('open');mode=m;sel.clear();zoom=null;show(0)};
  const top=[row(btn('Template',()=>go('template')),btn('Dokumen',()=>go('document'))),h('h3',{textContent:T?'Mode Template':'Mode Dokumen'}),
    row(btn('↶ Undo',()=>travel(undo,redo),'Ctrl+Z'),btn('↷ Redo',()=>travel(redo,undo),'Ctrl+Y'))];
  if(T){
    top.push(title('File template'),h('input',{value:meta.name,onchange:e=>{meta.name=e.target.value||'Template';render()}}),
      row(btn('Simpan',()=>saveTpl(false)),btn('Simpan sebagai',()=>saveTpl(true))),
      importMenu(),row(btn('Baru',()=>{mark();templates=[];templates.push(blank());meta={name:'Template baru'};show(0)}),btn('Browse…',()=>openTpl())),...recents(),
      ...(lib.length?[title('Pustaka versi lama'),...lib.map(t=>btn(t.name,async()=>{await useTpl(t);render()}))]:[]),
      title('Halaman'),listbox(templates.map((t,i)=>[String(i),`${i+1}. ${t.name}`]),String(cur),v=>show(+v)),
      row(btn('+ Halaman',()=>addPages([blank()])),btn('Salin halaman',dupPage),btn('Hapus halaman',delPage)),
      btn('Import PDF/DOCX/PPTX/XLSX',()=>pick('.pdf,.docx,.pptx,.xlsx',importFile)),row(btn('+ Teks',()=>add('text')),btn('+ Gambar',()=>add('image'))));
  }else{
    top.push(title('Laporan (draf otomatis tersimpan)'),h('input',{value:dmeta.name,onchange:e=>{dmeta={name:e.target.value||'Laporan'};render()}}),
      row(btn('Simpan',()=>saveDoc(false)),btn('Simpan sebagai',()=>saveDoc(true))),
      row(btn('Buka laporan',()=>openDoc()),btn('Baru',()=>{mark();doc=[];dmeta={name:'Laporan baru'};show(0)})),
      ...drecent.map(r=>btn('📄 '+r.name,()=>openDoc(r.path),r.path)),title('Template'),importMenu(),...recents());
    if(p){const groups=[...new Map(doc.map(x=>[gid(x),x.tpl||x.name]))],mine=doc.map((x,i)=>[x,i]).filter(([x])=>gid(x)===gid(p));
      top.push(title('Template di dokumen'),listbox(groups,gid(p),v=>show(doc.findIndex(x=>gid(x)===v)),3),
        btn('Hapus template ini',()=>{mark();doc=doc.filter(x=>gid(x)!==gid(p));show(0)}),
        title('Halaman'),listbox(mine.map(([x,i])=>[String(i),x.name]),String(cur),v=>show(+v),4),row(btn('Salin halaman',dupPage),btn('Hapus halaman',delPage)),
        title('Export'),row(...['pdf','docx','pptx','xlsx'].map(f=>btn(f,()=>exportDoc(f)))));
    }
  }
  if(p)top.push(...layers(p));
  $('#side').replaceChildren(btn('✕ Tutup menu',()=>$('#side').classList.remove('open')),...top);
  $('#side').firstChild.className='mobile';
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
    slider('Geser X',e.px??.5,0,1,.01,(v,q)=>q.items[i].px=v),slider('Geser Y',e.py??.5,0,1,.01,(v,q)=>q.items[i].py=v),
    slider(`Putar ${e.rot||0}°`,e.rot||0,-180,180,1,(v,q)=>q.items[i].rot=v),field('Derajat',e.rot||0,(v,q)=>q.items[i].rot=Math.round(v)),
    row(btn('⟲ 90°',()=>set({rot:((e.rot||0)+270)%360})),btn('⟳ 90°',()=>set({rot:((e.rot||0)+90)%360}))),
    row(btn('Flip ↔',()=>set({fh:!e.fh})),btn('Flip ↕',()=>set({fv:!e.fv}))),
    btn('Reset crop',()=>set({px:.5,py:.5,zoom:1,rot:0,fh:false,fv:false}))];
}
function textTools(e,ids=[...sel]){
  const all=(k,v)=>change(q=>ids.forEach(i=>setStyle(q.items[i],k,v)));
  const group=(key,def,opts)=>row(...opts.map(([v,t])=>{const b=btn(t,()=>all(key,v));if((e[key]||def)===v)b.className='on';return b}));
  return[row(...KEYS.map(([key,t])=>{const on=runs(e).every(r=>r[key]),b=btn(t,()=>all(key,!on),key);if(on)b.className='on';return b})),
    ...(e.pad?[btn('Hapus margin teks',()=>change(q=>ids.forEach(i=>noPad(q.items[i]))))]:[]),h('small',{},'Perataan teks'),group('align','left',[['left','Kiri'],['center','Tengah'],['right','Kanan'],['justify','Justify']]),
    group('valign','top',[['top','Atas'],['middle','Tengah ↕'],['bottom','Bawah']]),
    h('label',{},'Font',choose([...new Set(['Arial','Calibri','Times New Roman','Georgia','Verdana','Segoe UI','Courier New',...fonts.map(f=>f.name),e.font||'Arial'])],e.font||'Arial',v=>all('font',v))),
    field('Font (pt)',e.size||12,(v,q)=>ids.forEach(i=>setStyle(q.items[i],'size',v))),
    h('label',{},'Warna',h('input',{type:'color',value:/^#[0-9a-f]{6}$/i.test(e.color)?e.color:'#000000',onchange:v=>all('color',v.target.value)}))];
}
// ubah isi teks tanpa membangun ulang panel, supaya fokus tidak hilang
const textbox=(e,i,label=e.label||'Teks')=>[h('small',{},label),h('textarea',{value:e.text,onchange:v=>{mark();list()[cur]=clone(page());retext(page().items[i],v.target.value);save();stage()}})];
function panel(){
  const a=$('#panel'),p=page(),T=mode==='template',top=a.scrollTop;a.replaceChildren();if(!p)return a.append('Tambahkan file template dari sidebar.');
  const i=[...sel][0],e=p.items[i];
  if(T){
    const size=(label,k)=>field(`${label} (${unit})`,+(p[k]/U[unit]).toFixed(3),(v,q)=>q[k]=Math.max(1,v*U[unit]));
    const lockAll=v=>change(q=>q.items.forEach(x=>x.locked=v));
    if(!e)return a.append(title('Halaman'),field('Nama halaman',p.name,(v,q)=>q.name=v,'text'),h('label',{},'Satuan',choose(Object.keys(U),unit,v=>{unit=v;render()})),size('Lebar kanvas','w'),size('Tinggi kanvas','h'),
      btn('🔒 Mark Page as Locked',()=>lockAll(true)),btn('🔓 Buka semua kunci',()=>lockAll(false)));
    const items=[...sel].map(j=>p.items[j]),texts=[...sel].filter(j=>p.items[j].type==='text');
    a.append(title('Elemen'),h('label',{},'Terkunci',h('input',{type:'checkbox',checked:items.every(x=>x.locked),onchange:v=>change(q=>sel.forEach(j=>q.items[j].locked=v.target.checked))})));
    if(texts.length)a.append(...textTools(p.items[texts[0]],texts));
    a.append(h('label',{},'Ratakan kotak ke',choose(['kanvas','seleksi'],to,v=>to=v)),
      row(btn('⇤',()=>align('x','w',0)),btn('↔ Center H',()=>align('x','w',.5)),btn('⇥',()=>align('x','w',1))),
      row(btn('⤒',()=>align('y','h',0)),btn('↕ Center V',()=>align('y','h',.5)),btn('⤓',()=>align('y','h',1))),
      row(btn('Naikkan layer',()=>move(1)),btn('Turunkan layer',()=>move(-1))));
    if(sel.size===1){
      const num=(label,k)=>field(`${label} (${unit})`,+(e[k]/U[unit]).toFixed(3),(v,q)=>q.items[i][k]=k==='w'||k==='h'?Math.max(1,v*U[unit]):v*U[unit]);
      a.append(field('Nama layer',e.label||'',(v,q)=>q.items[i].label=v,'text'),num('X','x'),num('Y','y'),num('Lebar','w'),num('Tinggi','h'),field('Sudut kotak (°)',e.angle||0,(v,q)=>q.items[i].angle=v),...(e.type==='image'?imageTools(e,i):textbox(e,i)));
    }
    a.append(btn('Hapus elemen',()=>change(q=>{q.items=q.items.filter((_,j)=>!sel.has(j));sel.clear()})));
  }else{
    const of=type=>p.items.map((x,j)=>[x,j]).filter(([x])=>!x.locked&&x.type===type);
    const texts=of('text'),images=of('image'),name=(x,n,t)=>`${t} ${n+1}${x.label?' · '+x.label:''}`;
    a.append(title('Isi halaman'),...texts.flatMap(([x,j],n)=>textbox(x,j,name(x,n,'Teks'))),...images.map(([x,j],n)=>btn(`${x.img?'✓':'+'} ${name(x,n,'Gambar')}`,()=>setImage(j))),title('Edit'),
      ...[...texts.map((v,n)=>[...v,n,'Teks']),...images.map((v,n)=>[...v,n,'Gambar'])].map(([x,j,n,t])=>h('fieldset',{className:sel.has(j)?'on':''},h('legend',{},name(x,n,t)),...(t==='Teks'?textTools(x,[j]):imageTools(x,j)))));
  }
  a.scrollTop=top;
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
    const d=node(e,k);d.dataset.i=i;
    if(e.type==='text')d.append(spans(e,k));
    else d.append(e.img?h('img',{src:await crop(e)}):mode==='document'?h('img',{src:PH}):h('div',{className:'plus',textContent:'+'}));
    if(e.locked&&mode==='template')d.append(h('b',{className:'lock',textContent:'🔒'}));
    d.onpointerdown=ev=>down(ev,i,k);
    return d;
  }));
  if(n!==seq)return; // sudah ada render yang lebih baru
  scale=k;$('#pct').textContent=Math.round(k*100)+'%';s.style.width=p.w*k+'px';s.style.height=p.h*k+'px';
  s.replaceChildren(...nodes,...[...sel].filter(i=>p.items[i]).map(i=>box(p.items[i],h('div',{className:'mark',style:`transform:rotate(${p.items[i].angle||0}deg)`}))),...handles(p,k));
}
function handles(p,k){
  const i=[...sel][0],e=p.items[i];if(mode!=='template'||sel.size!==1||!e)return[];
  const place=(n,r)=>Object.assign(n.style,{left:r.x*k+'px',top:r.y*k+'px',width:r.w*k+'px',height:r.h*k+'px',transform:`rotate(${r.angle||0}deg)`});
  const frame=h('div',{className:'frame'});place(frame,e);
  const drag=(d,calc)=>d.onpointerdown=ev=>{ev.preventDefault();ev.stopPropagation();let r;
    const all=[$(`.el[data-i="${i}"]`),$('.mark'),frame];
    onpointermove=m=>{$('#stage').classList.add('dragging');r={...e,...calc(m,ev)};all.forEach(n=>place(n,r))};
    onpointerup=()=>{onpointermove=onpointerup=null;$('#stage').classList.remove('dragging');guides(null,null,k);if(r)change(q=>{for(const c of ['x','y','w','h','angle'])if(r[c]!=null)q.items[i][c]=+r[c].toFixed(2)})};
  };
  const a=(e.angle||0)*Math.PI/180,C=Math.cos(a),S=Math.sin(a);
  for(const dir of ['nw','n','ne','e','se','s','sw','w']){
    const has=c=>dir.includes(c),d=h('div',{className:'handle'});
    Object.assign(d.style,{left:(has('w')?0:has('e')?100:50)+'%',top:(has('n')?0:has('s')?100:50)+'%',cursor:dir+'-resize'});
    drag(d,(m,ev)=>{
      const sx=(m.clientX-ev.clientX)/k,sy=(m.clientY-ev.clientY)/k;let dx=sx*C+sy*S,dy=sy*C-sx*S;
      if(!e.angle){const gx=has('w')||has('e')?snapAxis([(has('w')?e.x:e.x+e.w)+dx],'x','w',sel,k):{d:0},gy=has('n')||has('s')?snapAxis([(has('n')?e.y:e.y+e.h)+dy],'y','h',sel,k):{d:0};dx+=gx.d;dy+=gy.d;guides(gx.at,gy.at,k)}
      const w=Math.max(5,e.w+(has('e')?dx:has('w')?-dx:0)),ht=Math.max(5,e.h+(has('s')?dy:has('n')?-dy:0));
      const lx=(w-e.w)/2*(has('w')?-1:has('e')?1:0),ly=(ht-e.h)/2*(has('n')?-1:has('s')?1:0); // sisi seberang tetap diam
      return{w,h:ht,x:e.x+e.w/2+lx*C-ly*S-w/2,y:e.y+e.h/2+lx*S+ly*C-ht/2};
    });
    frame.append(d);
  }
  const rot=h('div',{className:'handle rot',title:'Putar (Shift = per 15°)'});
  drag(rot,m=>{const b=$('#stage').getBoundingClientRect();let g=Math.atan2(m.clientY-b.top-(e.y+e.h/2)*k,m.clientX-b.left-(e.x+e.w/2)*k)*180/Math.PI+90;
    const step=m.shiftKey||snap?15:1;g=Math.round(g/step)*step;return{angle:((g+540)%360)-180}});
  frame.append(rot);return[frame];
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
  // klik = pilih (lalu bisa paste); klik dua kali = pilih file
  if(e.type==='image'&&!e.img&&!e.locked){const now=Date.now(),twice=lastClick.i===i&&now-lastClick.at<500;lastClick={i,at:now};if(twice)return setImage(i)}
  let dx=0,dy=0;
  const nodes=T?[...$('#stage').children].filter(c=>c.className==='el'?sel.has(+c.dataset.i):c.className==='mark'||c.className==='frame'):[];
  const box=[...sel].map(j=>p.items[j]),span=(a,s)=>{const lo=Math.min(...box.map(t=>t[a])),hi=Math.max(...box.map(t=>t[a]+t[s]));return[lo,(lo+hi)/2,hi]};
  onpointermove=m=>{dx=m.clientX-ev.clientX;dy=m.clientY-ev.clientY;
    if(T){$('#stage').classList.add('dragging');const sx=snapAxis(span('x','w').map(v=>v+dx/k),'x','w',sel,k),sy=snapAxis(span('y','h').map(v=>v+dy/k),'y','h',sel,k);dx+=sx.d*k;dy+=sy.d*k;guides(sx.at,sy.at,k)}
    nodes.forEach(c=>c.style.translate=`${dx}px ${dy}px`)};
  onpointerup=async()=>{onpointermove=onpointerup=null;$('#stage').classList.remove('dragging');
    if(!dx&&!dy)return render();
    if(T)return change(q=>sel.forEach(j=>{const t=q.items[j];t.x=+(t.x+dx/k).toFixed(2);t.y=+(t.y+dy/k).toFixed(2)}));
    if(e.type!=='image')return;
    const im=new Image();im.src=e.img;await im.decode();
    const f=fit(e,e.w*k,e.h*k,im),c=Math.cos(f.t),sn=Math.sin(f.t),lx=(dx*c+dy*sn)*(e.fh?-1:1),ly=(dy*c-dx*sn)*(e.fv?-1:1),lim=v=>Math.min(1,Math.max(0,v));
    change(q=>{const t=q.items[i];if(f.rx>.5)t.px=lim((e.px??.5)-lx/f.rx);if(f.ry>.5)t.py=lim((e.py??.5)-ly/f.ry)});
  };
}
function tools(){
  const tog=(t,on,fn)=>{const b=btn(t,fn);if(on)b.className='on';return b};
  $('#tools').replaceChildren(btn('◀',()=>cur>0&&show(cur-1)),h('span',{textContent:`${list().length?cur+1:0}/${list().length}`}),btn('▶',()=>cur<list().length-1&&show(cur+1)),
    ...(mode==='template'?[btn('+ Teks',()=>add('text')),btn('+ Gambar',()=>add('image'))]:[]),btn('↶',()=>travel(undo,redo)),btn('↷',()=>travel(redo,undo)),tog('🧲 Snap',snap,()=>{snap=!snap;tools()}),tog('▦ Grid',grid,()=>{grid=!grid;$('#stage').classList.toggle('grid',grid);tools()}),
    btn('Salin',copyEl,'Ctrl+C'),btn('Tempel',()=>pasteEl(),'Ctrl+V'),btn('Duplikat',()=>pasteEl([...sel].map(i=>page().items[i])),'Ctrl+D'),
    ...(mode==='template'?[btn('Hapus',delEl,'Delete'),btn('🔒/🔓',()=>sel.size&&change(q=>{const v=![...sel].every(i=>q.items[i].locked);sel.forEach(i=>q.items[i].locked=v)})),btn('▲',()=>move(1),'Naikkan layer'),btn('▼',()=>move(-1),'Turunkan layer')]:[]));
}
// cari garis terdekat (tepi/tengah kanvas dan elemen lain)
function snapAxis(vals,axis,size,skip,k){
  const p=page(),other=p.items.filter((_,i)=>!skip.has(i)),lines=[0,p[size]/2,p[size],...other.flatMap(e=>[e[axis],e[axis]+e[size]/2,e[axis]+e[size]])];
  let best={d:0,at:null},min=6/k;
  if(snap)for(const v of vals)for(const l of lines)if(Math.abs(l-v)<min){min=Math.abs(l-v);best={d:l-v,at:l}}
  return best;
}
function guides(x,y,k){
  const s=$('#stage');s.querySelectorAll('.guide').forEach(g=>g.remove());
  for(const [at,pos,cls] of [[x,'left','v'],[y,'top','hz']])if(at!=null){const g=h('div',{className:'guide '+cls});g.style[pos]=at*k+'px';s.append(g)}
}
const mobile=matchMedia('(max-width:800px)');
$('#menu').onclick=()=>$('#side').classList.toggle('open');
window.tmRender=p=>{const d=h('div',{});d.style.cssText=`position:fixed;left:-99999px;top:0;width:${p.w}px;height:${p.h}px;overflow:hidden;background:#fff`;
  for(const e of p.items){const n=node(e,1);n.style.outline='none';if(e.type==='text')n.append(spans(e,1));else if(e.src)n.append(h('img',{src:e.src}));d.append(n)}return d};
const scrollers=()=>[...document.querySelectorAll('#side,#panel,#layers,select[size]')];
function render(){
  const pos=scrollers().map(x=>x.scrollTop),put=()=>scrollers().forEach((x,i)=>x.scrollTop=pos[i]||0);
  requestAnimationFrame(put);setTimeout(put,30);tools();save();document.title=`TemplateMaker v${version} — ${mode==='template'?meta.name:'Dokumen'}`;side();panel();if(mobile.matches&&page())$('#panel').append(...layers(page()));put();stage()}
render();
