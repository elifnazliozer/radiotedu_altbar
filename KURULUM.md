# RadioTEDU Altbar (örnek sürüm 0.3.13)

## Bu bilgisayarda denemek

`node onizleme.cjs` çalıştır, http://localhost:8290 adresini aç. Canlı siteyi yeni altbarla gösterir; siteye hiçbir şey yazmaz.
Önizlemede giriş yapılamaz, bu yüzden beğen butonu yalnızca giriş sayfasını açar.

## Siteye kurmak

1. Sitedeki ayrı **RadioTEDU Now Playing** eklentisini devre dışı bırak: aynısı altbarın içinde (`nowplaying/`). Ayrı **RadioTEDU Mini Player** eklentisini de kapat; açık kalırsa altbar onun yerine kendi içindekini yükler.
2. `radiotedu-altbar-0.3.13.zip` dosyasını WordPress'e yükle ve etkinleştir.
3. WP Fastest Cache'te **"Önbelleği ve küçültülmüş CSS/JS dosyalarını sil"** seçeneğini kullan. Yalnızca önbelleği silmek yetmeyebilir: site CSS'leri tek dosyada birleştirir, altbarın eski görünümü orada kalabilir.

Kaldırmak için devre dışı bırakmak yeterli; temada hiçbir dosya değişmez.

## Bilinmesi gerekenler

- `nowplaying/` klasörü `radiotedu-nowplaying` projesinin 1.7.0 kopyasıdır; JS dosyasında sahte oynatıcıya karşı küçük güvenlik düzeltmeleri var (`findPlayer`, `restBase`, istasyon kimliği), PHP dosyasındaki adlar da çakışmasın diye `_ab_` ile başlar. Orada değişiklik olursa buraya taşırken bunları koru.
- Temanın "Detay", ve söz butonları ile kendiliğinden açılan söz penceresi gizlenir (CSS dosyasında).
- Ekran 960 px'ten darsa kalite ve market butonları ⋯ menüsüne geçer.
- Yeni istasyon listeye kendiliğinden gelir; resmi için JS dosyasındaki `PICTURES` listesine bir satır eklenir.
- Situation sitenin istasyon kaydında yoktur; aynı dosyadaki `EXTRA` satırı ekler. Kayda eklendiği gün oradaki kayıt geçerli olur, iki kez görünmez.
- Sunucu canlı yayının bağlantısını kapatırsa altbar kendisi yeniden bağlanır; bir dakikada üçten fazla olursa bırakır (`tuneIn`). Yalnızca bugünkü sitede: yeni tasarımın oynatıcısı kendi işini kendi görür.
- `miniplayer/` klasörü `radiotedu-miniplayer` 1.0.0'ın yeniden tasarlanmış kopyasıdır.
- Now Playing ile Mini Player'ın kodu sayfayla birlikte inmez: fare, parmak ya da klavye alt bara gelince `radiotedu-altbar.js` indirir (`late`). Asıl kod `radiotedu-nowplaying-view.js` ile `radiotedu-miniplayer-window.js` dosyalarındadır; eski adlı iki dosya, onları adıyla çağıran sayfalar için boş durur. İstasyon logoları da o anda iner.
- Zip `node paketle.cjs` ile hazırlanır: içindeki JS ve CSS küçültülmüştür (esbuild gerekir). Değişiklik her zaman `radiotedu-altbar/` klasöründeki okunaklı dosyalarda yapılır.
- Sözler yalnızca şarkı adı, sanatçı ve sürüm (remix, canlı…) birebir tutarsa gösterilir (`isSameSong`, `radiotedu-altbar-song.js`). Arşivin tümden yanlış söz verdiği sözsüz gruplar `nowplaying/` JS dosyasındaki `NO_WORDS` satırına eklenir.
- Radyoda durdurmak sessize almak gibidir: 10 saniye sessizce sürer, sonra bağlantı bırakılır; tekrar basınca canlıdan başlar. Süre `radiotedu-altbar.js` içindeki `HOLD_MS`. Podcast kaldığı yerden devam eder.
- Now Playing açılınca alt bar gider, düğmeler kapağın altında durur. Bilgisayarda sağ üstteki düğmeyle alt bara dönülebilir: o zaman bar fare oynayınca gelir, durunca gider. Seçim tarayıcıda hatırlanır (`rt_np_bar`); düğmeyi tanıtan baloncuk ilk 3 açılışta 7 saniye görünür, düğme bir kez kullanılınca bir daha çıkmaz; telefonda düğmeler hep kapağın altındadır.
- Şarkının başlangıcını kimse görmediyse süre bilinmez: çizgide "Canlı" yazar, sonraki şarkıda düzelir. Site bir adresten dakikada en çok 120 soru kabul eder; sınıra yaklaşınca eklenti kendi sorularını keser.
- `nowplaying/live-clock.php`, sitenin önbelleğinde takılıp kalan şarkı cevabını kendisi siler (Rock'ta 3 Eylül 2026'dan beri takılıydı).
- Podcast bölümleri: bölümün açıklamasında zaman listesi varsa (`02:25 Başlık` ya da `00:15 – 01:29 Başlık`, ilki 0:00) zaman çubuğu bölünür, çalan bölümün adı ve bölüm listesi düğmesi çıkar. Liste yoksa hiçbir şey görünmez. Yeni podcast'lerde de kendiliğinden çalışır. Kaydın bitişinden sonraya yazılmış bölümler listeye alınmaz; böyle kayıtlarda öteki süreler de kaymış olabilir, açıklama düzeltilince düzelir. Kod `radiotedu-altbar-chapters.js` dosyasında, ilk podcast çalınca iner.
- Altbar siyahtır. Sitenin `ux-brand.css` dosyası 31 Aralık 2026'dan beri onu laciverte boyar; CSS dosyasında `html body.ux-body` ile başlayan dört kural bunu geri alır. Lacivert istenirse o dört kuralı silmek yeter.
