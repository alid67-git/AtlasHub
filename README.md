# Atlas Hub

Tüm projeler + DNCR Games için tek ana menü.

| | |
|--|--|
| **Web / Safari** | https://alid67-git.github.io/AtlasHub/ |
| **Android APK** | [Releases](https://github.com/alid67-git/AtlasHub/releases/latest) |

## Kullanım

- **iPhone / iPad:** Safari’de hub’ı aç → **Paylaş → Ana Ekrana Ekle**
- **Android:** APK kur veya Chrome’da hub → Ana ekrana ekle
- Üstte uygulamalar, ortada araçlar, **altta DNCR Games oyunları**

## Yerel

```bash
npm install
npx cap add android   # bir kez
npx cap sync android
cd android && ./gradlew assembleDebug
```

APK: `android/app/build/outputs/apk/debug/app-debug.apk`

## Sürüm / APK

```bash
npm install
npx cap sync android
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

Android hub APK açılışta GitHub Releases’i kontrol eder (`hub-v*` + `AtlasHub.apk`).
Yeni sürüm varsa MedyaAtlas tarzı diyalog → indir → kur. Elle:
**Güncellemeyi kontrol et**.

iPhone Hub, MedyaAtlas gibi Ad Hoc kurulum sayfalarını kontrol eder
(RideAtlas / DayAtlas / MedyaAtlas). Yeni IPA varsa diyalog çıkar → Safari’de
**Yükle**. Data Usage / Downloader Atlas / Citygate Sideloadly IPA’sı değişince
aynı diyalog IPA indirme sayfasını açar. Hub’un kendisi Safari’de sayfa
yenilemeyle güncellenir.

Android Hub, kurulu uygulamaların `versionName` değerini GitHub’daki son APK
ile karşılaştırır (Citygate, GPX Edit, Kolay Dil, DNCR Games ve diğer GitHub APK’ları).

Sabit indirme linki:
https://github.com/alid67-git/AtlasHub/releases/download/android-latest/AtlasHub.apk

> **Önemli:** Her yeni sürümde web ile birlikte APK da güncellenir.
> `hub-vX.Y.Z` release + `AtlasHub.apk` yayınlanır ve `android-latest` aynı APK ile yenilenir.
> Yalnızca `www/version.json` yükseltmek yetmez; telefon eski APK’da kalır.

Menü kataloğu: `www/catalog.json` · yedek liste: `www/app-config.js` · Pages: `docs/` · sürüm: `www/version.json`

Hub açılışta `https://alid67-git.github.io/AtlasHub/catalog.json` okur. Yeni program eklemek için bu kataloğa kutu eklemek yeter; iPhone’da sayfa yenilenince görünür. Android’de kutu katalogdan gelir. Yeni Android paketinin kurulu görünmesi için paket adı Hub APK `queries` listesine de eklenmelidir.

iPhone Hub: Citygate Safari’de giriş yapamaz (yalnızca kurulu uygulama). Stock Atlas (eski Cudy B2B) `https://toptanci-panel.apps.grok.bot` panelini açar. BankAtlas Grok Build kimliği ister; Safari’de kimlik yoksa API 401 döner.

RideAtlas / DayAtlas / MedyaAtlas: native uygulama yoksa Hub `rideatlas://` gibi özel adresi Safari’ye vermez; web sürümünü açar. Aksi halde Safari “adres geçersiz” der.  
Android `versionName` / `versionCode`: `android/app/build.gradle` (version.json ile aynı tut).
