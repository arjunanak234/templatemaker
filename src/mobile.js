// Pengganti preload Electron untuk Android (Capacitor)
const {Buffer}=require('buffer');globalThis.Buffer=Buffer;
const exporters=require('./export'),html2canvas=require('html2canvas'),{jsPDF}=require('jspdf');
const native=(p,m,o)=>window.Capacitor.nativePromise(p,m,o);
const b64=d=>Buffer.from(d).toString('base64');
const write=async(path,data,directory,extra={})=>(await native('Filesystem','writeFile',{path,data,directory,recursive:true,...extra})).uri;
const share=async(name,data)=>{const uri=await write(name,data,'CACHE');await native('Share','share',{title:name,files:[uri]}).catch(()=>{})};
async function pdf(pages){
  let out;
  for(const p of pages){
    const el=window.tmRender(p);document.body.append(el);
    const img=(await html2canvas(el,{scale:2})).toDataURL('image/jpeg',.92);el.remove();
    const o=p.w>p.h?'l':'p';
    out?out.addPage([p.w,p.h],o):out=new jsPDF({unit:'pt',format:[p.w,p.h],orientation:o});
    out.addImage(img,'JPEG',0,0,p.w,p.h);
  }
  return out.output('arraybuffer');
}
window.api={
  version:async()=>process.env.VERSION,
  importXlsx:b=>exporters.importXlsx(b),
  async export(f,pages){
    let d=await(f==='pdf'?pdf(pages):exporters[f](pages));if(d instanceof Blob)d=await d.arrayBuffer();
    await share('dokumen.'+f,b64(d));return 'Selesai';
  },
  async saveTpl(json,name,path,ext){
    const file=`TemplateMaker/${name}.${ext}`;
    await write(file,json,'DATA',{encoding:'utf8'});
    if(!path)await share(`${name}.${ext}`,b64(json)); // "Simpan sebagai": pilih tujuan
    return{path:file,name};
  },
  async openTpl(path,ext){
    if(path)return{path,name:path.split('/').pop().replace(/\.\w+$/,''),text:(await native('Filesystem','readFile',{path,directory:'DATA',encoding:'utf8'})).data};
    return new Promise(done=>{const i=Object.assign(document.createElement('input'),{type:'file'});
      i.onchange=async()=>{const f=i.files[0],name=f.name.replace(/\.\w+$/,'');done({name,path:null,text:await f.text()})};i.click()});
  }
};
