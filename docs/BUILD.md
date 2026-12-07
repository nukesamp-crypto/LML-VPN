# ساخت و آزمون LML VPN ۱.۰.۴

این راهنما برای سورس همین مخزن است و نسخهٔ ویندوز ۶۴ بیتی ۱.۰.۴ را می‌سازد. سورس برنامه در [`desktop/`](../desktop) است و سورس کامل اجزای مستقل اضافه‌شده در ۱.۰.۴ در [`desktop/resources/source/extra/`](../desktop/resources/source/extra) قرار دارد.

## پیش‌نیاز

| مورد | نسخه |
| --- | --- |
| Node.js و npm | ۲۲٫۱۲ یا جدیدتر (برای Electron ۴۵) |
| Go | ۱.۲۶٫۱۰ (برای Radiance، Psiphon، اسکنرها) |
| MinGW-w64 | برای کامپایل Psiphon روی ویندوز (`CGO_ENABLED=1`) |
| tar و curl | ویندوز ۱۰/۱۱ هر دو را دارد |

دسترسی شبکه برای `npm ci` و دریافت باینری‌های رسمی پین‌شده لازم است.

## ۱) باینری‌های موتور

فایل‌های اجرایی در مخزن نیستند (`.gitignore` آن‌ها را کنار می‌گذارد). سه اسکریپت رسمی، فایل‌ها را می‌گیرند و **SHA-256** آن‌ها را با مقدارهای پین‌شده در کد مقایسه می‌کنند؛ فایل ناقص یا نامطابق دور ریخته می‌شود:

```bash
cd desktop
npm ci
npm run fetch:all     # thefeed-client.exe, xray-windows.exe, geoip/geosite, tor.exe + lyrebird.exe
```

اسکریپت Tor نسخه را از متغیر محیطی می‌خواند:

```powershell
$env:TOR_VERSION="0.4.8.19"; npm run fetch:tor
```

مسیر نهایی: `desktop/resources/bin/`

| فایل | منبع |
| --- | --- |
| `psiphon-core.exe` | ساخت از [`shirokhorshid/psiphon-tunnel-core`](https://github.com/shirokhorshid/psiphon-tunnel-core) (پین‌شده در THIRD-PARTY-NOTICES) |
| `lml-lanternd.exe` + `lantern-ipc.exe` | ساخت از [`desktop/vendor/radiance`](../desktop/vendor/radiance) و [`desktop/lantern-helper`](../desktop/lantern-helper) |
| `thefeed-client.exe`، `xray-windows.exe`، `geoip.dat`، `geosite.dat` | اسکریپت‌های `tools/fetch-*.cjs` |
| `tor/tor.exe`، `tor/pluggable_transports/lyrebird.exe` | Expert Bundle رسمی Tor + بررسی هش |
| `aether.exe`، `lml-tunnel.exe`، `senpai-scanner.exe` | باینری‌های مستقل ۱.۰.۴؛ سورس‌شان در `resources/source/extra/` |
| `server_list.dat`، `psiphon-default.json` | دادهٔ بوت‌استرپ (در مخزن موجود است) |

مقادیر هش انتظاری در `lib/aether-engine.cjs`، `lib/tor-engine.cjs` و `lib/config-source.cjs` پین شده‌اند؛ اگر باینری تازه‌ای ساختی، همان‌ها را به‌روز کن.

## ۲) آزمون و ساخت

```bash
cd desktop
npm test
npm run build:win -- --publish never
```

خروجی: `desktop/release-output/LML-VPN-Setup-1.0.4-x64.exe` (NSIS، نصب سراسری، بدون امضای تجاری).

`npm test` بخشی از آزمون‌های شبکه‌ای و موتور واقعی را بدون مسیر باینری‌های آزمون skip می‌کند؛ موفقیت آزمون یا ساخت، کارکرد شبکه یا دسترسی به سرورها را تضمین نمی‌کند.

## ۳) اندروید

نسخهٔ اندروید با Gradle و Android SDK/NDK ساخته می‌شود و شامل کتابخانه‌های بومی (`libTor.so`، `libLyrebird.so`، `libaether_lml.so`، `libsenpai_lml.so`، Lantern و …) است. آن درخت سورس در مخزن نیست؛ بستهٔ APK منتشرشده در صفحهٔ [انتشار](https://github.com/nukesamp-crypto/LML-VPN/releases) قرار دارد.

## ۴) قالب و دارایی‌های رابط

- فونت: Vazirmatn (OFL-1.1) — `desktop/app/vazir-*.woff2`
- بنر و دکمه‌های README: `docs/readme/` (بنر با Vazirmatn Bold و آیکون‌های SVG ساخته شده است)
- پرچم‌ها: flag-icons 7.5.0 (MIT) — `desktop/app/assets/flags/`

## ۵) امضا (اختیاری)

نصب‌کننده امضای تجاری ندارد. اگر گواهی Code Signing داری، **اول امضا کن، بعد آپلود** چون هش فایل عوض می‌شود:

```powershell
signtool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /a LML-VPN-Setup-1.0.4-x64.exe
```
