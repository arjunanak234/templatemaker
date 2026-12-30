// Siapkan folder www untuk Android
const fs=require('fs'),esbuild=require('esbuild'),{version}=require('../package.json');
fs.rmSync('www',{recursive:true,force:true});fs.cpSync('src','www/src',{recursive:true});
const copy=(a,b=a)=>fs.cpSync('node_modules/'+a,'www/node_modules/'+b);
copy('jszip/dist/jszip.min.js');copy('docx-preview/dist/docx-preview.min.js');
// .mjs diganti .js agar tipe MIME dikenali WebView
copy('pdfjs-dist/legacy/build/pdf.mjs','pdfjs-dist/build/pdf.js');copy('pdfjs-dist/legacy/build/pdf.worker.mjs','pdfjs-dist/build/pdf.worker.js');
const edit=(f,fn)=>fs.writeFileSync(f,fn(fs.readFileSync(f,'utf8')));
edit('www/src/app.js',s=>s.replaceAll('.mjs',".js"));
edit('www/src/index.html',s=>s.replace('<script type="module"','<script src="mobile.bundle.js"></script>\n<script type="module"'));
fs.writeFileSync('www/index.html','<script>location.replace("src/index.html")</script>');
esbuild.buildSync({entryPoints:['src/mobile.js'],bundle:true,outfile:'www/src/mobile.bundle.js',platform:'browser',define:{'process.env.VERSION':JSON.stringify(version),global:'globalThis'}});
