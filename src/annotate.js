// Anotasi disimpan relatif (0..1) terhadap kotak gambar
export function draw(c,notes=[]){
  const g=c.getContext('2d'),u=c.width/200;
  for(const n of notes){
    const [x1,y1,x2,y2]=[n.a[0]*c.width,n.a[1]*c.height,n.b[0]*c.width,n.b[1]*c.height];
    g.strokeStyle=g.fillStyle=n.color;g.lineWidth=u*1.5;g.beginPath();
    if(n.tool==='kotak')g.strokeRect(x1,y1,x2-x1,y2-y1);
    else if(n.tool==='teks'){g.font=`bold ${u*10}px Arial`;g.fillText(n.text,x1,y1)}
    else if(n.tool==='pena'){n.pts.forEach(([x,y])=>g.lineTo(x*c.width,y*c.height));g.stroke()}
    else{const t=Math.atan2(y2-y1,x2-x1);g.moveTo(x1,y1);g.lineTo(x2,y2);
      for(const d of [-.5,.5]){g.moveTo(x2,y2);g.lineTo(x2-u*8*Math.cos(t+d),y2-u*8*Math.sin(t+d))}g.stroke()}
  }
}
export async function annotate(e,base,done){
  const im=new Image();im.src=base;await im.decode();
  const d=document.body.appendChild(document.createElement('dialog'));
  d.innerHTML='<select><option>panah</option><option>kotak</option><option>pena</option><option>teks</option></select> <input type="color" value="#ff0000"> <input placeholder="isi teks"> <button>Undo</button> <button>Selesai</button><br><canvas style="max-width:80vw;max-height:70vh;touch-action:none"></canvas>';
  const [tool,color,text]=d.querySelectorAll('select,input'),[undo,ok]=d.querySelectorAll('button'),c=d.querySelector('canvas');
  c.width=im.width;c.height=im.height;e.notes??=[];let cur;
  const paint=()=>{c.getContext('2d').drawImage(im,0,0);draw(c,cur?[...e.notes,cur]:e.notes)};
  const at=v=>{const r=c.getBoundingClientRect();return[(v.clientX-r.left)/r.width,(v.clientY-r.top)/r.height]};
  c.onpointerdown=v=>{const p=at(v);cur={tool:tool.value,color:color.value,text:text.value,a:p,b:p,pts:[p]};c.setPointerCapture(v.pointerId);paint()};
  c.onpointermove=v=>{if(cur){cur.b=at(v);cur.pts.push(cur.b);paint()}};
  c.onpointerup=()=>{if(cur)e.notes.push(cur);cur=null;paint()};
  undo.onclick=()=>{e.notes.pop();paint()};ok.onclick=()=>d.close();
  d.onclose=()=>{d.remove();done()};paint();d.showModal();
}
