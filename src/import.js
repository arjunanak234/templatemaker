// Import PPTX (baca XML) dan DOCX (render lalu ukur). Satuan hasil: pt
const all=(e,n)=>e?[...e.getElementsByTagName(n)]:[], one=(e,n)=>all(e,n)[0];
const b64=(z,p)=>z.file(p).async('base64').then(d=>`data:image/${p.split('.').pop().replace('jpg','jpeg').replace('svg','svg+xml')};base64,${d}`);
export async function pptx(buf){
  const z=await JSZip.loadAsync(buf);
  const xml=async p=>z.file(p)&&new DOMParser().parseFromString(await z.file(p).async('string'),'application/xml');
  const rels=async p=>{const x=await xml(p.replace(/([^/]+)$/,'_rels/$1.rels'));
    return all(x,'Relationship').map(r=>({id:r.getAttribute('Id'),type:r.getAttribute('Type').split('/').pop(),path:new URL(r.getAttribute('Target'),'http://z/'+p).pathname.slice(1)}))};
  const pres=await xml('ppt/presentation.xml'),sz=one(pres,'p:sldSz');
  const W=sz.getAttribute('cx')/12700,H=sz.getAttribute('cy')/12700,theme=await xml('ppt/theme/theme1.xml');
  const color=e=>{const f=one(e,'a:solidFill');if(!f)return;const s=one(f,'a:srgbClr');if(s)return '#'+s.getAttribute('val');
    const n=one(f,'a:schemeClr')?.getAttribute('val');const c=one(theme,'a:'+({tx1:'dk1',tx2:'dk2',bg1:'lt1',bg2:'lt2'}[n]||n))?.firstElementChild;
    return c?'#'+(c.getAttribute('lastClr')||c.getAttribute('val')):undefined};
  const ph=s=>{const p=one(s,'p:ph');return p&&{idx:p.getAttribute('idx'),type:p.getAttribute('type')}};
  const rect=(s,t)=>{const x=one(s,'a:xfrm')||one(s,'p:xfrm'),o=one(x,'a:off'),x2=one(x,'a:ext');if(!o||!x2)return;
    return{x:t.x+o.getAttribute('x')/12700*t.sx,y:t.y+o.getAttribute('y')/12700*t.sy,w:x2.getAttribute('cx')/12700*t.sx,h:x2.getAttribute('cy')/12700*t.sy}};
  const pages=[];
  for(const [n,id] of all(pres,'p:sldId').entries()){
    const path=(await rels('ppt/presentation.xml')).find(r=>r.id===id.getAttribute('r:id')).path;
    const chain=[];
    for(let p=path;p;){const r=await rels(p);chain.push({x:await xml(p),r});p=r.find(q=>q.type===(chain.length===1?'slideLayout':'slideMaster'))?.path;if(chain.length===3)break}
    const items=[];
    const bg=chain.find(c=>one(c.x,'p:bg'));
    const bid=one(one(bg?.x,'p:bg'),'a:blip')?.getAttribute('r:embed');
    if(bid)items.push({type:'image',locked:true,x:0,y:0,w:W,h:H,img:await b64(z,bg.r.find(r=>r.id===bid).path)});
    const walk=async(node,c,depth,t)=>{for(const s of node.children){
      if(s.tagName==='p:grpSp'){
        const x=one(s,'a:xfrm'),v=(n,a)=>one(x,n)?.getAttribute(a)/12700;
        const sx=v('a:ext','cx')/v('a:chExt','cx')||1,sy=v('a:ext','cy')/v('a:chExt','cy')||1;
        await walk(s,c,depth,x?{x:t.x+(v('a:off','x')-v('a:chOff','x')*sx)*t.sx,y:t.y+(v('a:off','y')-v('a:chOff','y')*sy)*t.sy,sx:t.sx*sx,sy:t.sy*sy}:t);continue}
      const p=ph(s);if(depth&&p)continue; // placeholder layout/master bukan isi
      let r=rect(s,t);
      if(!r&&p)for(const up of chain.slice(1)){const m=all(up.x,'p:sp').find(q=>{const u=ph(q);return u&&(p.idx?u.idx===p.idx:u.type===p.type)});if(m&&(r=rect(m,t)))break}
      if(!r)continue;
      if(s.tagName==='p:pic'){const rid=one(s,'a:blip')?.getAttribute('r:embed'),f=c.r.find(q=>q.id===rid);
        if(f&&/\.(png|jpe?g|gif|svg)$/i.test(f.path))items.push({type:'image',locked:depth>0,...r,img:await b64(z,f.path)});}
      else if(s.tagName==='p:sp'){
        const text=all(s,'a:p').map(a=>all(a,'a:t').map(q=>q.textContent).join('')).join('\n').trim();
        if(!text&&!p)continue;
        const run=one(s,'a:rPr');
        items.push({type:'text',locked:depth>0,...r,text,size:(run?.getAttribute('sz')||(p?.type?.includes('itle')?4000:1800))/100,
          bold:run?.getAttribute('b')==='1',font:one(s,'a:latin')?.getAttribute('typeface')?.replace(/^\+.*/,'')||undefined,color:color(run),align:{ctr:'center',r:'right',just:'justify'}[one(s,'a:pPr')?.getAttribute('algn')]});
      }
    }};
    for(let d=chain.length-1;d>=0;d--)await walk(one(chain[d].x,'p:spTree'),chain[d],d,{x:0,y:0,sx:1,sy:1});
    pages.push({name:'Slide '+(n+1),w:W,h:H,items});
  }
  return pages;
}
export async function docx(buf){
  const box=document.body.appendChild(document.createElement('div'));box.style.cssText='position:absolute;left:-20000px;top:0';
  await window.docx.renderAsync(buf,box,null,{useBase64URL:true,breakPages:true});
  await document.fonts.ready;await Promise.all([...box.querySelectorAll('img')].map(i=>i.decode().catch(()=>{})));
  const pages=[...box.querySelectorAll('section.docx')].map((s,n)=>{
    const b=s.getBoundingClientRect(),h=parseFloat(s.style.minHeight)||b.height*.75;
    const r=e=>{const q=e.getBoundingClientRect();return{x:(q.left-b.left)*.75,y:(q.top-b.top)*.75,w:q.width*.75,h:q.height*.75}};
    const locked=e=>!!e.closest('header,footer');
    return{name:'Halaman '+(n+1),w:b.width*.75,h,items:[
      ...[...s.querySelectorAll('img')].map(e=>({type:'image',locked:locked(e),img:e.src,...r(e)})),
      ...[...s.querySelectorAll('p')].filter(e=>e.textContent.trim()).map(e=>{const c=getComputedStyle(e.querySelector('span')||e);
        return{type:'text',locked:locked(e),text:e.textContent,...r(e),size:parseFloat(c.fontSize)*.75,color:c.color,bold:+c.fontWeight>500,align:getComputedStyle(e).textAlign.replace('start','left').replace('end','right'),font:c.fontFamily.split(',')[0].replace(/["']/g,'').trim()}})]};
  });
  box.remove();return pages;
}
