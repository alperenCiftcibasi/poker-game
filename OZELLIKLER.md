# 🃏 Poker Oyunu — Özellik Envanteri

> Bu dosya, oyunun **şu an sahip olduğu** tüm özellikleri kaynak koda bakılarak çıkarılmıştır.
> Amaç: yeni özellik eklerken, mevcut bir şeyi değiştirirken veya kaldırırken ortak bir referans olması.
>
> Son güncelleme: Faz 5 (`c7aa583`) durumuna göre.

---

## 1. Teknoloji Yığını

| Katman | Teknoloji |
|--------|-----------|
| Backend | Node.js, Express 5, Socket.IO 4 |
| Poker el değerlendirme | `pokersolver` kütüphanesi |
| Veritabanı | SQLite + Sequelize ORM |
| Kimlik | JWT (1 gün geçerli) + bcrypt şifre hash |
| Frontend | React (react-router), Socket.IO client |
| Ses | Web Audio API (harici dosya yok) |
| Zamanlanmış işler | node-cron |
| Test | Node.js built-in test runner (`node --test`) — 27 test |

**Mimari notlar:**
- Masalar veritabanında kalıcı (`Table` modeli); **canlı oyun durumu bellekte** tutulur (`activeTables` Map).
- Çip bakiyesi tek kaynak: `User.chips = kasa (bankChips) + masadaki chips`. Her kalıcılaştırmada bu değişmez korunur.
- Frontend + API tek porttan servis edilebilir (production build), veya LAN'da sıfır-config çalışır.

---

## 2. Kimlik & Hesap Yönetimi

- ✅ **Kayıt ol** (kullanıcı adı + şifre; ad 3-20, şifre en az 8 karakter; çok kolay şifreler reddedilir).
- ✅ **Admin onay sistemi**: yeni kayıtlar `isApproved=false` başlar, admin onaylayana kadar giriş yapamaz.
- ✅ **İlk kullanıcı otomatik admin + onaylı** olur (kurulum kolaylığı).
- ✅ **Giriş yap** → JWT token (1 gün). Token + kullanıcı bilgisi `localStorage`'da tutulur.
- ✅ **Onaysız hesap girişi engellenir** ("Admin onayı bekleniyor").
- ✅ **Rate limiting**: kayıt, giriş ve hesap değişikliği için ayrı ayrı, IP başına 15 dakikada en fazla 20 deneme (giriş ve hesapta yalnız başarısızlar sayılır).
- ✅ **Oturum kapatma**: şifre değişince diğer cihazlardaki, hesap silinince tüm oturumlar anında kapanır.
- ✅ Yeni kullanıcıya **3000 başlangıç çipi**.
- ✅ **Şifre sıfırlama (admin üzerinden)**: admin geçici şifre üretir, oyuncu girerken yeni şifresini belirler.
- ❌ E-posta doğrulama yok.

---

## 3. Admin Paneli (⚙️)

Sadece admin kullanıcıların erişebildiği panel:

- ✅ **Tüm kullanıcıları listele** (ID, ad, chip, rol, onay durumu).
- ✅ **Chip ekle / çıkar** (pozitif/negatif miktar; negatife düşürmeye izin vermez).
- ✅ **Admin yetkisi ver / kaldır** (kendine yapamaz).
- ✅ **Çip hareketleri** (📜): herkesin ya da tek oyuncunun admin işlemi, gece yenilemesi, ısmarlama ve Sit & Go hareketleri; işlemi yapan admin görünür.
- ✅ **Yedek indir** (💾): bütün veritabanı tek dosyada (şifre hash'leri dahil, paylaşılmamalı). Geri yükleme: `scripts/restore-backup.js`, yalnız boş veritabanına.
- ✅ **Şifre sıfırla** (🔑): geçici şifre bir kez gösterilir, oyuncunun açık oturumları kapanır.
- ✅ **Kullanıcı sil** (kendini silemez).
- ✅ **Onayla / reddet** (reddedilen kullanıcı silinir).
- ✅ **Masa oluşturma** admin'e özel (lobi ekranından).

---

## 4. Lobi (Masa Listesi)

- ✅ Tüm masaları **kart görünümünde** listeler (ad, blindlar, buy-in aralığı, oyuncu sayısı/kapasite).
- ✅ **Canlı durum**: her masanın anlık oyuncu sayısı ve `Bekliyor` / `Oyunda` rozeti.
- ✅ **5 saniyede bir otomatik yenileme**.
- ✅ **Bağlantı göstergesi** (🟢 Bağlı / 🔴 Bağlantı yok).
- ✅ Masaya **Otur / İzle** (masa doluysa "İzle").
- ✅ Admin için **yeni masa oluşturma formu** (ad, maks oyuncu 2/4/6/8/9, SB, BB, min/maks buy-in; `maxBuyIn=0` = sınırsız).
- ✅ İstemci + sunucu çift doğrulama (SB < BB, min ≤ max).

---

## 5. Poker Motoru (Oyun Kuralları)

**Oyun türü: Texas Hold'em — No-Limit.**

- ✅ **2–9 oyuncu** desteği.
- ✅ **Buton (dealer) rotasyonu**: her el bir önceki dealer'ın solundaki oyuncuya geçer.
- ✅ **Small Blind / Big Blind** otomatik alınır.
- ✅ **Heads-up (2 kişi) özel kuralı**: dealer aynı zamanda SB'dir; doğru söz sırası.
- ✅ **Sokaklar**: pre-flop → flop (3 kart) → turn (1) → river (1) → showdown.
- ✅ **Söz sırası** doğru: pre-flop'ta UTG (BB'nin solu), post-flop'ta butonun solu.
- ✅ **Dealer / SB / BB rozetleri** koltuklarda gösterilir.
- ✅ **El sıralaması gösterimi** (kendi eliniz): pre-flop için özel açıklama (`Çift K`, `AK Suited`, `QJ Offsuit`), sonrası gerçek el adı ("Two Pair" vb.).

### Aksiyonlar
- ✅ **Fold / Check / Call / Raise**.
- ✅ **Raise "raise-to" mantığıyla** (bu sokaktaki toplam hedef bahis).
- ✅ **Minimum raise** kuralı: `betToMatch + son raise boyu`.
- ✅ **All-in** durumları: yetersiz çiple call/raise otomatik all-in'e kırpılır; kısa all-in raise bahsi yeniden açmaz (doğru NL kuralı).
- ✅ **Geçersiz aksiyon reddi** (sıra sende değil, ortada bahis varken check, vb.).

### Pot & Kazanan
- ✅ **Side pot (yan pot)** hesabı: farklı all-in seviyelerinde katmanlı dağıtım.
- ✅ **Küsurat çip** bölünen pota: butonun solundaki ilk kazanana gider.
- ✅ **Karşılanmayan bahis iadesi** (uncalled bet).
- ✅ **Beraberlik**: pot eşit bölünür.
- ✅ **Fold ile kazanınca kartlar gizli kalır**; showdown'da açılır.
- ✅ Pot dağıtım tutarsızlığında güvenli geri dönüş (herkese yatırımı iade) + log.

### Zamanlayıcı & Otomasyon
- ✅ **Tur zamanlayıcısı** (varsayılan 30 sn, ayarlanabilir 10–120 sn).
- ✅ **Ek süre**: oturuş başına 4 kez +15 sn.
- ✅ **Ön seçim**: sıra gelmeden Check/Fold, Check veya Call işaretleme. Biri artırırsa Check/Call, yeni kart açılırsa hepsi düşer.
- ✅ Süre dolunca: bahis yoksa **auto-check**, varsa **auto-fold**.
- ✅ **Otomatik açılım (runout)**: herkes all-in olduğunda eller açılır, masadaki kartlar 4 sn aralıkla gelir.
- ✅ Herkes çekilince el anında biter, pot tek kalana gider.
- ✅ **Otomatik yeni el**: kart gösterme penceresi (en fazla 8 sn) kapandıktan 5 sn sonra.
- ✅ **El sonucu**: kazananın aldığı çip ve kartları açıldıysa eli, masada ve logda gösterilir.
- ✅ El sonu reset: ayrılmak isteyenler, bağlantısı kopanlar ve kasası da yetmeyen çipi bitenler masadan çıkarılır.
- ✅ **Mola**: koltuğu koruyarak el atlama. Moladaki veya çipi biten oyuncu koltuğu en fazla 10 dk tutar.

### İsteğe bağlı kart açma
- ✅ **El sırasında kartını gösterme** (blöf/psikoloji): 1. kart, 2. kart veya ikisi. Herkese yayınlanır.

---

## 6. Çok Oyunculu Sağlamlık & Bağlantı

- ✅ **Yeniden bağlanma (reconnect)**: sayfa yenilenince gizli kartlar VE el sıralaması geri gelir; masa durumu senkronlanır.
- ✅ **Bağlantı kopması el ortasında anında fold ETMEZ**; oyuncu "disconnected" işaretlenir (koltuk grileşir), sırası gelince turn timer çözer → yeniden bağlanma süresi tanır.
- ✅ **Eski sekme koruması**: yalnızca güncel bağlantının kopuşu işlenir (yeni sekme açınca eski sekmenin kapanması canlı oyuncuyu düşürmez).
- ✅ **Aynı anda iki masada oturma engeli** (çip kopyalamayı önler).
- ✅ **Masa değişiminde eski odadan ayrılma** (bayat broadcast engeli).
- ✅ **Bağlantı durumu banner'ı** (bağlanılıyor / koptu, yeniden bağlanılıyor).
- ✅ Bekleme (waiting) aşamasında ayrılan oyuncu anında masadan çıkarılır (hayalet koltuk kalmaz).

---

## 7. Masa Ayarları Oylama Sistemi

Masadaki oyuncular her an ayar değişikliği önerebilir; el sürerken kabul edilen blind'lar sıradaki elde uygulanır:

- ✅ Oylanabilir ayarlar: **Small Blind, Big Blind, Min Buy-In, Max Buy-In, Tur Süresi**.
- ✅ **Çoğunluk oyu** ile karar (yarısından fazlası kabul → geçer).
- ✅ **30 saniyelik oylama süresi** (dolunca o ana kadarki çoğunluğa göre sonuçlanır).
- ✅ **Tek oyuncu** varsa öneri anında uygulanır.
- ✅ **Çapraz doğrulama** (SB < BB, min ≤ max, süre 10–120 sn).
- ✅ Öneri sahibi ayrılırsa oylama iptal edilir.

---

## 8. Ekonomi & Çip Sistemi

- ✅ **Buy-in modalı**: masaya otururken ne kadar çiple oturacağını seç (slider + Min/½/Max hızlı butonlar + sayı girişi).
- ✅ **Kasa / masa ayrımı**: buy-in kadar masaya, kalan kasada (`bankChips`) tutulur.
- ✅ Buy-in **min/max ve bakiye sınırlarıyla** doğrulanır (istemci + sunucu).
- ✅ **Günlük çip yenileme** (Türkiye saatiyle 00:00; sunucu uykudaysa uyanınca): çipi 3000'in altındakiler 3000'e tamamlanır, masada oturanlar dahil.
- ✅ **Lider tablosu** (🏆): en zengin 20 oyuncu; "Bu hafta" sekmesinde pazartesiden beri nakit masalardaki kâr/zarar ve geçen haftanın birincisi.
- ✅ **Çip ekleme (rebuy)**: otururken kasadan masaya; elin içindeyken istenirse el bitince uygulanır, masa üst sınırını aşamaz.
- ✅ **Çip hareketleri**: masa dışındaki her değişim kaydedilir, masalardaki kazanç/kayıp aradaki farktan gösterilir (📊 → Çipler).
- ❌ Rake (komisyon) yok.

---

### İstatistik & El Geçmişi (📊)
- ✅ **Kişisel istatistik**: oynanan/kazanılan el, kâr-zarar, en büyük kazanç, showdown başarısı, ele girme oranı (normal çip, turnuva çipi ve Sit & Go ayrı, kalıcı).
- ✅ **El geçmişi**: son 30 günün elleri, sokak sokak aksiyonlarla. Rakibin açmadığı kartlar gösterilmez.
- ✅ **Rozetler**: 14 başarı rozeti (el sayısı, kazançlar, özel eller, all-in, Sit & Go); yeni kazanılan rozet masada duyurulur.

### Masada Eğlence
- ✅ **Yardım** (?): lobide ve masada el sıralaması, elin akışı, hamleler ve masa kuralları.
- ✅ **Bildirimler**: hata ve bilgi mesajları oyunu kilitlemeden üstte görünüp kaybolur.
- ✅ **All-in yüzdeleri**: bahis bitip masaya kart kaldıysa eller açılır, her kartta kazanma olasılığı güncellenir.
- ✅ **Hızlı emojiler** (😀): oturan oyuncunun koltuğunun üstünde birkaç saniye görünür.

---

### Sit & Go Turnuvası (🏆)
- ✅ **Tek masalık elemeli turnuva**: admin masa oluştururken "Sit & Go" seçer; giriş ücreti, başlangıç fişi ve blind artış süresi ayarlanır.
- ✅ **Kayıt ücretsiz iptal edilebilir**; ücret turnuva başlarken alınır. Masa dolunca kendiliğinden, en az 2 kişiyle elle başlar.
- ✅ **Artan blindlar**: süre dolunca sıradaki elde yükselir.
- ✅ **Ödül**: 2-3 kişi → tamamı 1.'ye; 4-6 → %65/%35; 7-9 → %50/%30/%20.
- ✅ Bağlantısı kopan elenmez, blindları ödemeye devam eder (sırası 5 sn); çekilen elenir.
- ✅ Masa silinirse veya sunucu yarıda kapanırsa giriş ücretleri herkese **iade** edilir.
- ❌ Çok masalı turnuva, ante ve yeniden giriş (rebuy) yok.

---

## 9. Masa Arayüzü (UI)

- ✅ **Oval masa** görünümü, keçe zemin.
- ✅ **Kendine döndürme**: kendi koltuğun her zaman alt-orta; diğerleri etrafına dizilir.
- ✅ **Koltuklar**: kullanıcı adı, chip, durum, dealer/SB/BB rozeti, sıra göstergesi, kazanan vurgusu, disconnected (gri) durumu.
- ✅ **Kart görselleri** (kendi kartların açık, diğerleri kapalı; showdown'da açılır).
- ✅ **Topluluk kartları** ve **pot göstergesi** masanın ortasında.
- ✅ **Bahis çipleri** her koltuğun önünde görünür.
- ✅ **Aksiyon çubuğu**: FOLD / CHECK-CALL / RAISE + slider + ön ayarlar (**Min / ½ Pot / ¾ Pot / Pot / All-in**) + elle miktar yazma + artı/eksi adım butonları.
- ✅ **Dairesel süre göstergesi** (son 5 sn'de kırmızı uyarı).
- ✅ **Aksiyon logu** (son 50 olay: aksiyonlar, kazanan, kart açma, oylama).
- ✅ **İzleyici modu** (masada oturmayanlar).
- ✅ **El banner'ları** (kazanan duyurusu, oylama, kart açma bildirimleri, ayrılma durumu).
- ✅ Türkçe arayüz.

---

## 10. Ses & UX

- ✅ **Ses efektleri** (Web Audio ile sentezlenmiş, harici dosya yok): sıra sende (turn), kart dağıtma (deal), kazanma (win melodi).
- ✅ **Ses aç/kapa** (🔊/🔇) — tercih `localStorage`'da tutulur.
- ✅ Sıra sesi sadece **sana sıra geçtiğinde bir kez** çalar; sekme başlığı "Sıra sende!" olur, destekleyen telefonlar (Android) titrer.

---

## 11. Güvenlik

- ✅ **JWT** ile socket ve API kimlik doğrulama; secret olmadan sunucu açılmaz.
- ✅ **bcrypt** ile şifre hash'leme (salt round 10).
- ✅ **Rate limiting** auth uçlarında.
- ✅ **Yetki kontrolleri**: masa oluşturma admin-only; oyunu sadece masadaki oyuncu başlatabilir; aksiyonlar sıra kontrolüyle.
- ✅ **Kart sızıntısı engeli**: `getPublicState` oyun sırasında rakip kartlarını göndermez (testle doğrulandı).
- ✅ **CORS** yapılandırması (env ile origin kısıtlanabilir).
- ✅ Tehlikeli dev scripti (`scripts/check-users.js`) uyarı başlığıyla alt klasörde.

---

## 12. Dağıtım (Deploy) Altyapısı

- ✅ **Env yapılandırması** (`.env.example`): JWT_SECRET, PORT, CORS_ORIGIN.
- ✅ **Tek port servisi**: frontend build varsa Express onu da servis eder (SPA fallback).
- ✅ **LAN sıfır-config**: telefon/başka cihaz host IP'sinden bağlanabilir (`0.0.0.0` + akıllı `config.js`).
- ✅ Frontend `SERVER_URL` çözümü: env → prod origin → dev host:5000.
- ✅ **Yayında**: Vercel (arayüz) + Render (sunucu) + Supabase (veritabanı).
- ✅ **Veritabanı kesintisi**: açılışta veritabanı yoksa sunucu kapanmaz, bağlanana kadar dener; oyuncular "bakımda" mesajı görür ve kendiliğinden bağlanır. `/healthz/db` izleme içindir.

---

## 13. Şu An OLMAYAN — Eklenebilecek Özellik Fikirleri

Aşağıdakiler bilinçli birer eksik/gelecek adım; öncelik sana kalmış:

- 💬 **Sohbet / emote** (oyuncular arası mesajlaşma) yok.
- 🏆 **Çok masalı turnuva** yok — yalnız tek masalık Sit & Go.
- 🖼️ **Avatar / profil** özelleştirme yok.
- 🎞️ Çiplerin pota **animasyonlu akışı** yok (statik gösterim).
- 🔐 E-postayla şifre sıfırlama, 2FA, e-posta doğrulama yok.
- 🃏 Diğer varyantlar (Omaha, Short Deck) yok — yalnız Texas Hold'em.

---

## 14. Test Kapsamı

- **112 test** (`node --test`), tümü geçiyor.
- Kapsanan senaryolar: side pot dağıtımı, all-in kırpma, min-raise, heads-up blind pozisyonları, süre dolması (check/fold), beraberlik, küsurat chip, fold ile gizli kart, showdown açılışı, kart sızıntısı engeli, kimlik/disconnect/buy-in, bakiye korunumu, el geçmişi, Sit & Go (eleme, ödül, iade).

---

*Bir özelliği değiştirmek/kaldırmak istediğinde bu dosyadaki başlığı referans göster; ilgili dosyaları hızlıca bulup birlikte planlayabiliriz.*
