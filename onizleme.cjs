// Altbar önizlemesi: radiotedu.com'un canlı sayfalarını bu bilgisayarda, yeni altbar eklenmiş olarak gösterir.
//   node onizleme.cjs        →   http://localhost:8290
//   node onizleme.cjs yeni   →   http://localhost:8291   (yeni site tasarımı, radiotedu.com/ux-preview)
// Siteye hiçbir şey yazılmaz: yalnızca okuma (GET/HEAD) istekleri iletilir, senin çerezlerin gönderilmez. Bu yüzden önizlemede giriş yapılamaz.
const http = require('http'), fs = require('fs'), path = require('path');

const SITE = 'https://radiotedu.com';
const YENI = process.argv.includes('yeni');
const PORT = Number(process.env.PORT) || (YENI ? 8291 : 8290);
const PLUGIN = path.join(__dirname, 'radiotedu-altbar');
const FILES = {
  '/__altbar/radiotedu-altbar.css': 'text/css', '/__altbar/radiotedu-altbar.js': 'text/javascript', '/__altbar/radiotedu-altbar-song.js': 'text/javascript', '/__altbar/radiotedu-altbar-chapters.js': 'text/javascript',
  '/__altbar/nowplaying/radiotedu-nowplaying.js': 'text/javascript', '/__altbar/miniplayer/radiotedu-miniplayer.js': 'text/javascript',
  '/__altbar/nowplaying/radiotedu-nowplaying-view.js': 'text/javascript', '/__altbar/miniplayer/radiotedu-miniplayer-window.js': 'text/javascript',
};
const ON_SITE = '/wp-content/plugins/radiotedu-altbar/';
const HEAD = '<link rel="stylesheet" href="/__altbar/radiotedu-altbar.css">';
const SCRIPTS = '<script src="/__altbar/radiotedu-altbar-song.js"></script><script src="/__altbar/radiotedu-altbar.js"></script>';
// Mini pencereyi desteklemeyen tarayıcılarda (Claude'un içindeki gibi) yerine sayfada, köşesinden çekilip boyutlanan bir kutu açılır. Sınırlar Chrome'un gerçek penceresinde ölçülenler.
const PIP = `<script>if(!('documentPictureInPicture' in window))window.documentPictureInPicture={requestWindow:async(o)=>{const f=document.createElement('iframe');f.id='pip-taklit';f.style.cssText='position:fixed;right:32px;top:90px;width:'+o.width+'px;height:'+o.height+'px;min-width:242px;min-height:60px;max-width:80vw;max-height:80vh;border:0;z-index:9999;resize:both;overflow:hidden;box-shadow:0 12px 50px #0009';document.body.append(f);const w=f.contentWindow;w.close=()=>{w.dispatchEvent(new Event('pagehide'));f.remove()};return w}};</script>`;
// Sitedeki ayrı Now Playing eklentisinin yerine, altbarın içindeki kopya yüklenir.
const LIVE_MINI = /<script[^>]*radiotedu-miniplayer\.js[^>]*><\/script>/i;
const LIVE_NP = /<script[^>]*radiotedu-nowplaying\.js[^>]*><\/script>/i;

http.createServer(async (req, res) => {
  const self = `http://${req.headers.host}`;
  const send = (status, type, body) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
  try {
    const { pathname } = new URL(req.url, self);
    // Altbar artık sitede de kurulu: sayfadaki dosyaları yerine bu bilgisayardakiler verilir.
    const live = pathname.startsWith(ON_SITE) && FILES[pathname.replace(ON_SITE, '/__altbar/')] ? pathname.slice(ON_SITE.length) : '';
    if (live) return send(200, `${FILES[`/__altbar/${live}`]}; charset=utf-8`, fs.readFileSync(path.join(PLUGIN, live)));
    const logo = /\/((?:nowplaying\/logo|stations)\/[\w-]+\.webp)$/.exec(pathname);
    if (logo && fs.existsSync(path.join(PLUGIN, logo[1]))) return send(200, 'image/webp', fs.readFileSync(path.join(PLUGIN, logo[1])));
    if (FILES[pathname]) return send(200, `${FILES[pathname]}; charset=utf-8`, fs.readFileSync(path.join(PLUGIN, pathname.slice('/__altbar/'.length))));
    if (!/^(GET|HEAD)$/.test(req.method)) return send(405, 'application/json', '{"success":false,"error":"Önizlemede kapalı"}');
    if (pathname === '/sw.js') return send(404, 'text/plain', ''); // önizleme önbelleğe takılmasın

    const up = await fetch(SITE + req.url, { method: req.method, redirect: 'manual', headers: { Accept: req.headers.accept || '*/*', 'Accept-Language': 'tr', ...(YENI && { Cookie: 'rt_web_slot=green' }) } });
    const type = up.headers.get('content-type') || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Cache-Control': /image|font/.test(type) ? 'max-age=3600' : 'no-store' };
    if (up.headers.get('date')) headers.Date = up.headers.get('date'); // sözlerin zamanlaması buna bakar
    if (up.headers.get('location')) headers.Location = up.headers.get('location').replace(SITE, self);
    let body = Buffer.from(await up.arrayBuffer());
    if (/html|css|javascript|json/.test(type)) {
      let text = body.toString('utf8').replaceAll(SITE, self).replaceAll(SITE.replaceAll('/', '\\/'), self.replaceAll('/', '\\/')).replaceAll('"//radiotedu.com', `"${self}`).replace(/url\((['"]?)\/\/radiotedu\.com/g, `url($1${self}`);
      if (/html/.test(type) && text.includes(ON_SITE)) text = text.replace(/<\/head>/i, (m) => PIP + m);
      else if (/html/.test(type) && /data-rt-player\b/.test(text)) {
        text = text.replace(/<\/head>/i, (m) => PIP + HEAD + m).replace(LIVE_MINI, '');
        text = LIVE_NP.test(text) ? text.replace(LIVE_NP, () => SCRIPTS) : text.replace(/<\/body>/i, (m) => SCRIPTS + m);
      }
      // Site CSS'leri tek dosyada birleştiriyor; içindeki altbar bölümünün yerine de bu bilgisayardaki konur.
      if (/css/.test(type)) text = text.replace(/\.rt-player\.rt-ab\s*\{\s*--ab-red[\s\S]*(?=\.rt-weekly\s*\{)/, () => fs.readFileSync(path.join(PLUGIN, 'radiotedu-altbar.css'), 'utf8'));
      body = Buffer.from(text);
    }
    res.writeHead(up.status, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (!res.headersSent) send(502, 'text/plain; charset=utf-8', `radiotedu.com'a ulaşılamadı: ${error.message}`); else res.end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Altbar önizlemesi: http://localhost:${PORT}/`));
