# RadioTEDU Altbar (örnek sürüm 0.3.2)

## Bu bilgisayarda denemek

`node onizleme.cjs` çalıştır, http://localhost:8290 adresini aç. Canlı siteyi yeni altbarla gösterir; siteye hiçbir şey yazmaz.
Önizlemede giriş yapılamaz, bu yüzden beğen butonu yalnızca giriş sayfasını açar.

## Siteye kurmak

1. Sitedeki ayrı **RadioTEDU Now Playing** eklentisini devre dışı bırak: aynısı altbarın içinde (`nowplaying/`). Ayrı **RadioTEDU Mini Player** eklentisini de kapat; açık kalırsa altbar onun yerine kendi içindekini yükler.
2. `radiotedu-altbar-0.3.2.zip` dosyasını WordPress'e yükle ve etkinleştir.
3. WP Fastest Cache önbelleğini temizle.

Kaldırmak için devre dışı bırakmak yeterli; temada hiçbir dosya değişmez.

## Bilinmesi gerekenler

- `nowplaying/` klasörü `radiotedu-nowplaying` projesinin 1.7.0 kopyasıdır; JS dosyasında sahte oynatıcıya karşı küçük güvenlik düzeltmeleri var (`findPlayer`, `restBase`, istasyon kimliği), PHP dosyasındaki adlar da çakışmasın diye `_ab_` ile başlar. Orada değişiklik olursa buraya taşırken bunları koru.
- Temanın "Detay", ve söz butonları ile kendiliğinden açılan söz penceresi gizlenir (CSS dosyasında).
- Ekran 960 px'ten darsa kalite ve market butonları ⋯ menüsüne geçer.
- Yeni istasyon listeye kendiliğinden gelir; resmi için JS dosyasındaki `PICTURES` listesine bir satır eklenir.
- `miniplayer/` klasörü `radiotedu-miniplayer` 1.0.0'ın yeniden tasarlanmış kopyasıdır.
