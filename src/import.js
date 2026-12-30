// Import PPTX (baca XML) dan DOCX (render lalu ukur). Satuan hasil: pt
const all=(e,n)=>e?[...e.getElementsByTagName(n)]:[], one=(e,n)=>all(e,n)[0];
const b64=(z,p)=>z.file(p).async('base64').then(d=>`data:image/${p.split('.').pop().replace('jpg','jpeg').replace('svg','svg+xml')};base64,${d}`);
// potong gambar sesuai crop di PowerPoint, lalu regangkan ke rasio kotaknya
async function cut(url,src,r){
  const im=new Image();im.src=url;await im.decode();
  const v=n=>(+src?.getAttribute(n)||0)/1e5,l=v('l'),t=v('t'),sw=im.width*(1-l-v('r')),sh=im.height*(1-t-v('b'));
  const c=Object.assign(document.createElement('canvas'),{width:Math.round(sw),height:Math.round(sw*r.h/r.w)});
  c.getContext('2d').drawImage(im,im.width*l,im.height*t,sw,sh,0,0,c.width,c.height);
  return c.toDataURL('image/png');
}
export async function pptx(buf){
  const z=await JSZip.loadAsync(buf);
  const xml=async p=>z.file(p)&&new DOMParser().parseFromString(await z.file(p).async('string'),'application/xml');
  const rels=async p=>{const x=await xml(p.replace(/([^/]+)$/,'_rels/$1.rels'));
    return all(x,'Relationship').map(r=>({id:r.getAttribute('Id'),type:r.getAttribute('Type').split('/').pop(),path:new URL(r.getAttribute('Target'),'http://z/'+p).pathname.slice(1)}))};
  const pres=await xml('ppt/presentation.xml'),sz=one(pres,'p:sldSz');
  const W=sz.getAttribute('cx')/12700,H=sz.getAttribute('cy')/12700,theme=await xml('ppt/theme/theme1.xml');
  const color=e=>{const f=one(e,'a:solidFill');if(!f)return;const s=one(f,'a:srgbClr');if(s)return '#'+s.getAttribute('val');
    const n=one(f,'a:schemeClr')?.getAttribute('val');const c=one(theme,'a:'+({tx1:'dk1',tx2:'dk2',bg1:'lt1',bg2:'lt2'}[n]||n))?.firstElementChild;
    if(!c)return;const v=c.getAttribute('lastClr')||c.getAttribute('val'),m=(one(f,'a:lumMod')?.getAttribute('val')??1e5)/1e5,o=(one(f,'a:lumOff')?.getAttribute('val')||0)/1e5;
    return '#'+[0,2,4].map(i=>Math.min(255,Math.round(parseInt(v.slice(i,i+2),16)*m+255*o)).toString(16).padStart(2,'0')).join('')};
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
      const angle=(one(s,'a:xfrm')?.getAttribute('rot')||0)/60000;
      const tbl=one(s,'a:tbl');if(tbl){let y=r.y;const ws=all(tbl,'a:gridCol').map(q=>q.getAttribute('w')/12700*t.sx);
        for(const tr of all(tbl,'a:tr')){let x=r.x;const ht=tr.getAttribute('h')/12700*t.sy;all(tr,'a:tc').forEach((tc,i)=>{const run=one(tc,'a:rPr');
          const text=all(tc,'a:p').map(a=>all(a,'a:t').map(q=>q.textContent).join('')).join('\n');
          if(text)items.push({type:'text',locked:depth>0,x,y,w:ws[i],h:ht,text,size:(run?.getAttribute('sz')||1800)/100,bold:run?.getAttribute('b')==='1',color:run&&color(run),pad:[7.2,3.6,7.2,3.6]});x+=ws[i]});y+=ht}continue}
      if(s.tagName==='p:pic'){const rid=one(s,'a:blip')?.getAttribute('r:embed'),f=c.r.find(q=>q.id===rid);
        if(f&&/\.(png|jpe?g|gif|svg)$/i.test(f.path))items.push({type:'image',locked:depth>0,...r,img:await cut(await b64(z,f.path),one(s,'a:srcRect'),r)});}
      else if(s.tagName==='p:sp'){
        const spPr=one(s,'p:spPr'),fill=spPr&&[...spPr.children].find(q=>q.tagName==='a:solidFill');
        if(fill){const col=color(spPr);if(col){const cv=Object.assign(document.createElement('canvas'),{width:8,height:8}),g=cv.getContext('2d');g.fillStyle=col;g.fillRect(0,0,8,8);items.push({type:'image',locked:true,...r,img:cv.toDataURL()})}}
        // gaya diwarisi: kotak di slide -> layout -> master -> txStyles
        const up=p?chain.slice(depth+1).map(u=>all(u.x,'p:sp').find(q=>{const v=ph(q);return v&&(p.idx?v.idx===p.idx:v.type===p.type)})).filter(Boolean):[];
        const style=one(chain.at(-1).x,p?(p.type?.includes('itle')?'p:titleStyle':'p:bodyStyle'):'p:otherStyle');
        const levels=[...[s,...up].map(q=>one(one(q,'a:lstStyle'),'a:lvl1pPr')),one(style,'a:lvl1pPr')];
        const first=(els,n)=>els.map(q=>q?.getAttribute(n)).find(v=>v!=null);
        const bodies=[s,...up].map(q=>one(q,'a:bodyPr')),fit=one(bodies[0],'a:normAutofit'),scaleF=(fit?.getAttribute('fontScale')||1e5)/1e5;
        const style1=(rPr,pPr)=>{
          const rs=[rPr,one(pPr,'a:defRPr'),...levels.map(q=>one(q,'a:defRPr'))],face=rs.map(q=>one(q,'a:latin')?.getAttribute('typeface')).find(Boolean);
          const u=first(rs,'u'),st=first(rs,'strike');
          return{size:+((first(rs,'sz')||1800)/100*scaleF).toFixed(2),bold:first(rs,'b')==='1',italic:first(rs,'i')==='1',underline:!!u&&u!=='none',strike:!!st&&st!=='noStrike',
            color:rs.map(q=>q&&color(q)).find(Boolean),font:(face?.startsWith('+')?one(one(theme,face.includes('mj')?'a:majorFont':'a:minorFont'),'a:latin')?.getAttribute('typeface'):face)||undefined};
        };
        const parts=[];
        all(s,'a:p').forEach((a,n)=>{
          const pPr=one(a,'a:pPr'),bu=one(pPr,'a:buChar')?.getAttribute('char');
          if(n)parts.push({...(parts.at(-1)||style1(one(a,'a:endParaRPr'),pPr)),t:'\n'});
          if(bu&&one(a,'a:t'))parts.push({...style1(one(a,'a:rPr'),pPr),t:bu+' '});
          for(const q of a.children)if(q.tagName==='a:br')parts.push({...style1(one(q,'a:rPr'),pPr),t:'\n'});else if(one(q,'a:t'))parts.push({...style1(one(q,'a:rPr'),pPr),t:one(q,'a:t').textContent});
        });
        const text=parts.map(q=>q.t).join('');if(!text.trim()&&!p)continue;
        const paras=[one(s,'a:pPr'),...levels],pct=paras.map(q=>one(one(q,'a:lnSpc'),'a:spcPct')?.getAttribute('val')).find(Boolean);
        const {t:_,...base}=parts.find(q=>q.t.trim())||style1();
        items.push({type:'text',locked:depth>0,...r,...base,text,runs:parts.length?parts:undefined,angle,line:pct?1.2*pct/1e5:undefined,
          align:{ctr:'center',r:'right',just:'justify'}[first(paras,'algn')],valign:{ctr:'middle',b:'bottom'}[first(bodies,'anchor')],
          pad:[['lIns',91440],['tIns',45720],['rIns',91440],['bIns',45720]].map(([n,d])=>(first(bodies,n)??d)/12700)});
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
        const parts=[],w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
        while(w.nextNode()){let q=w.currentNode.parentElement;const s=getComputedStyle(q);let d='';for(;q&&q!==e.parentElement;q=q.parentElement)d+=getComputedStyle(q).textDecorationLine;
          parts.push({t:w.currentNode.data,size:parseFloat(s.fontSize)*.75,bold:+s.fontWeight>500,italic:s.fontStyle==='italic',underline:d.includes('underline'),strike:d.includes('line-through'),color:s.color,font:s.fontFamily.split(',')[0].replace(/["']/g,'').trim()})}
        return{type:'text',locked:locked(e),text:e.textContent,runs:parts,...r(e),size:parseFloat(c.fontSize)*.75,color:c.color,bold:+c.fontWeight>500,align:getComputedStyle(e).textAlign.replace('start','left').replace('end','right'),font:c.fontFamily.split(',')[0].replace(/["']/g,'').trim()}})]};
  });
  box.remove();return pages;
}
