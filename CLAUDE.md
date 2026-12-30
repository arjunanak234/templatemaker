# TemplateMaker
Aplikasi Windows (Electron, JS tanpa bundler) untuk template dokumen. Bahasa UI dan komunikasi: Indonesia.

Template disimpan sebagai file `.tmpl` (JSON); mode Dokumen menambah file template (browse/recent). Layout: sidebar, panel pengaturan, kanvas.

Alur: mode Template (halaman bernama, kanvas mm/pt/px, kotak teks dan gambar presisi) -> mode Dokumen (isi lewat form, [+] gambar, crop) -> export PDF/DOCX/PPTX/XLSX.

- `src/app.js` UI (satuan internal pt, px = 0,75 pt), `src/export.js` export Office, `src/main.js` PDF + dialog.
- `npm start` jalankan, `npm run dist` build (electron-builder.yml).
- Kerja di branch, lalu pull request ke main.
- Setiap push menerbitkan installer ke Releases dengan tag dari versi package.json; naikkan versi untuk rilis baru.

Elemen `locked` tampil dan ikut export, tetapi tidak muncul di form Dokumen. Import: `src/import.js` (PPTX, DOCX), `importXlsx` di export.js. Anotasi: `src/annotate.js`.
Keterbatasan: PPTX satu ukuran slide; XLSX posisi teks dibulatkan ke grid 10pt.
Saat proses selesai, akhiri balasan dengan: ✳️ ✅ 🐙

- Android: Capacitor, `node scripts/www.js`; `src/mobile.js` menggantikan preload. Format .tmpl/.tmdoc sama di Windows dan Android. APK ditandatangani dengan secret ANDROID_KEYSTORE.
