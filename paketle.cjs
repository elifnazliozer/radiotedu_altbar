// Eklentinin kurulum zip'ini hazırlar: JS ve CSS dosyaları küçültülür (yorumlar, boşluklar, uzun adlar gider), gerisi olduğu gibi kopyalanır.
//   node paketle.cjs      →   radiotedu-altbar-<sürüm>.zip
// Değişiklikler hep radiotedu-altbar/ klasöründe yapılır; oradaki dosyalar okunaklı kalır ve oldukları gibi de çalışır.
// Küçültmeyi esbuild yapar: kurulu değilse "npm i esbuild" ya da ESBUILD=<klasörü>. Yalnızca klasör istenirse: node paketle.cjs --klasor <yer>
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const esbuild = require(process.env.ESBUILD || 'esbuild');

const SOURCE = path.join(__dirname, 'radiotedu-altbar');
const version = /^ \* Version:\s*([\d.]+)/m.exec(fs.readFileSync(path.join(SOURCE, 'radiotedu-altbar.php'), 'utf8'))[1];
const only = process.argv.indexOf('--klasor');
const work = only > 0 ? path.resolve(process.argv[only + 1]) : fs.mkdtempSync(path.join(require('os').tmpdir(), 'altbar-'));
const target = path.join(work, 'radiotedu-altbar');
if (fs.existsSync(target)) throw new Error(`${target} zaten var`);

const small = (file, text) => {
  // Satır başı boşlukları ile tek satırlık yorumlar, metin içindeki CSS ve HTML'de de gereksiz; esbuild oralara dokunmaz.
  const plain = text.replace(/\r\n/g, '\n').replace(/^[ \t]+/gm, '').replace(/^\/\*(?!!)[^\n]*?\*\/$\n/gm, '');
  const { code, warnings } = esbuild.transformSync(plain, { loader: path.extname(file).slice(1), minify: true, target: 'esnext', charset: 'utf8', legalComments: 'none' });
  if (warnings.length) throw new Error(`${file}: ${warnings[0].text}`);
  return `/*! RadioTEDU Altbar ${version} */\n${code}`;
};
let before = 0, after = 0;
for (const entry of fs.readdirSync(SOURCE, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const from = path.join(entry.parentPath || entry.path, entry.name), name = path.relative(SOURCE, from), to = path.join(target, name);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (!/\.(js|css)$/.test(name)) { fs.copyFileSync(from, to); continue; }
  const text = fs.readFileSync(from, 'utf8'), result = small(name, text);
  fs.writeFileSync(to, result);
  before += Buffer.byteLength(text); after += Buffer.byteLength(result);
  console.log(`${name}: ${Buffer.byteLength(text)} → ${Buffer.byteLength(result)}`);
}
console.log(`Toplam: ${Math.round(before / 1024)} KB → ${Math.round(after / 1024)} KB`);
if (only < 0) {
  const zip = path.join(__dirname, `radiotedu-altbar-${version}.zip`);
  if (fs.existsSync(zip)) throw new Error(`${zip} zaten var`);
  execFileSync('python', ['-c', `import os,sys,zipfile
root,out=sys.argv[1:]
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
  for d,_,fs in sorted(os.walk(os.path.join(root,'radiotedu-altbar'))):
    for f in sorted(fs):
      p=os.path.join(d,f); z.write(p,os.path.relpath(p,root).replace(os.sep,'/'))`, work, zip], { stdio: 'inherit' });
  fs.rmSync(work, { recursive: true });
  console.log(`Hazır: ${path.basename(zip)}`);
}
