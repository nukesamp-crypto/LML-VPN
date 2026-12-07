<p align="center">
  <img src="docs/readme/banner.jpg" alt="LML VPN — اتصال، کانفیگ و TheFeed" width="100%">
</p>

<p align="center">
  <a href="https://github.com/nukesamp-crypto/LML-VPN/releases/download/v1.0.4/LML-VPN-Setup-1.0.4-x64.exe"><img src="docs/readme/btn-windows.png" width="290" alt="دانلود ویندوز ۶۴ بیتی"></a>
  &nbsp;&nbsp;
  <a href="https://github.com/nukesamp-crypto/LML-VPN/releases/download/v1.0.4/LML-VPN-Android-1.0.4.apk"><img src="docs/readme/btn-android.png" width="290" alt="دانلود اندروید"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/نسخه-1.0.4-ffc46e?style=flat-square&labelColor=0c1224" alt="نسخهٔ ۱.۰.۴">
  <img src="https://img.shields.io/badge/ویندوز-x64-1d2a52?style=flat-square&labelColor=0c1224" alt="ویندوز ۶۴ بیتی">
  <img src="https://img.shields.io/badge/اندروید-arm64-1d2a52?style=flat-square&labelColor=0c1224" alt="اندروید">
  <img src="https://img.shields.io/badge/مجوز-GPL--3.0--or--later-ffc46e?style=flat-square&labelColor=0c1224" alt="مجوز">
</p>

<p align="center"><sub>ویندوز ۶۴ بیتی و اندروید &nbsp;·&nbsp; Tor · Aether · SenPai · Psiphon · TheFeed &nbsp;·&nbsp; GPL-3.0-or-later</sub></p>

<div dir="rtl">

---

## 🧅 تازه در ۱.۰.۴ — تتور (Tor) به VPN اضافه شد

یک موتور مستقل **Tor** به برنامه اضافه شده؛ جدا از زنجیرهٔ Xray کار می‌کند و ترافیک را از شبکهٔ Tor عبور می‌دهد.

- **چهار حالت اتصال:** مستقیم، **obfs4**، **snowflake** و **پل دستی**
- **پل‌های همراه برنامه:** obfs4، snowflake، WebTunnel و meek-lite
- **پل دستی:** ۱ تا ۱۲ خط از ربات تلگرام یا سایت رسمی Tor
- **بازگرداندن خودکار تنظیمات پراکسی** بعد از قطع اتصال
- روی ویندوز، فایل‌های Tor قبل از اجرا با **SHA-256** کنترل می‌شوند

---

## ✨ قابلیت‌ها

<table dir="rtl">
  <tr>
    <td width="50%" valign="top" dir="rtl">
      <img src="docs/readme/ic-tor.svg" width="44" alt=""><br>
      <strong>Tor با پل‌ها</strong><br>
      اتصال از شبکهٔ Tor با obfs4، snowflake، WebTunnel و پل دستی؛ مناسب وقتی مسیرهای دیگر بسته‌اند.
    </td>
    <td width="50%" valign="top" dir="rtl">
      <img src="docs/readme/ic-aether.svg" width="44" alt=""><br>
      <strong>موتور Aether</strong><br>
      اتصال با MASQUE و WireGuard و انتخاب هوشمند روش بر اساس شبکهٔ فعلی.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" dir="rtl">
      <img src="docs/readme/engine.svg" width="44" alt=""><br>
      <strong>شیر و خورشید</strong><br>
      بر پایهٔ Psiphon و لنترن، با حالت‌های عادی، قوی و CDN، انتخاب کشور/سرور و SNI دلخواه.
    </td>
    <td width="50%" valign="top" dir="rtl">
      <img src="docs/readme/ic-senpai.svg" width="44" alt=""><br>
      <strong>اسکنر SenPai</strong><br>
      شکار IP پاسخ‌گو، سنجش سرعت دانلود، توقف و ادامهٔ اسکن و ذخیره یا کپی نتیجه‌ها.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" dir="rtl">
      <img src="docs/readme/ic-chain.svg" width="44" alt=""><br>
      <strong>اتصال زنجیره‌ای</strong><br>
      ترکیب Psiphon و کانفیگ در هر دو جهت، به‌همراه پروتکل‌های VLESS، VMess، Trojan و Shadowsocks.
    </td>
    <td width="50%" valign="top" dir="rtl">
      <img src="docs/readme/protocols.svg" width="44" alt=""><br>
      <strong>جست‌وجوی کانفیگ</strong><br>
      جست‌وجو در کانال‌های عمومی با میرور TheFeed، تست کانفیگ‌ها و ستاره‌دار کردن موارد خوب.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" dir="rtl">
      <img src="docs/readme/ic-feed.svg" width="44" alt=""><br>
      <strong>TheFeed</strong><br>
      خواندن کانال‌ها و پیام‌رسان TheFeed داخل خود برنامه.
    </td>
    <td width="50%" valign="top" dir="rtl">
      <img src="docs/readme/ic-shield.svg" width="44" alt=""><br>
      <strong>مسیریابی و کنترل</strong><br>
      قاعدهٔ دامنه و IP (مستقیم/پراکسی/مسدود)، نمایش کشور IP خروجی، اتصال خودکار و سرعت شبکه در ناحیهٔ اعلان.
    </td>
  </tr>
</table>

---

## 📥 دانلود

| سیستم | فایل | حجم |
| --- | --- | --- |
| ویندوز ۶۴ بیتی | [`LML-VPN-Setup-1.0.4-x64.exe`](https://github.com/nukesamp-crypto/LML-VPN/releases/download/v1.0.4/LML-VPN-Setup-1.0.4-x64.exe) | ۲۹۸ مگابایت |
| اندروید (arm64) | [`LML-VPN-Android-1.0.4.apk`](https://github.com/nukesamp-crypto/LML-VPN/releases/download/v1.0.4/LML-VPN-Android-1.0.4.apk) | ۹۱ مگابایت |
| بررسی صحت | [`SHA256SUMS.txt`](https://github.com/nukesamp-crypto/LML-VPN/releases/download/v1.0.4/SHA256SUMS.txt) | — |

بعد از دانلود، هش فایل را با `SHA256SUMS.txt` مقایسه کنید:

```powershell
certutil -hashfile LML-VPN-Setup-1.0.4-x64.exe SHA256
```

---

## 🚀 شروع سریع

۱. نصاب ویندوز را اجرا کنید یا APK را روی اندروید نصب کنید.

۲. **نسخهٔ قبلی را کاملاً حذف کنید**، بعد نسخهٔ تازه را نصب کنید.

۳. موتور موردنظر (Tor، Aether، شیر و خورشید، یا کانفیگ) را انتخاب و وصل شوید.

۴. برای کانفیگ عمومی: اتصال فعال را قطع کنید، در بخش **کانفیگ و زنجیره** دکمهٔ **پیدا کردن و تست** را بزنید و یکی از نتایج را وصل کنید.

---

## ⚠️ نکته‌ها

- نسخهٔ ویندوز **امضای تجاری (Authenticode) ندارد**؛ ویندوز یا آنتی‌ویروس ممکن است هشدار «ناشر ناشناس» بدهد.
- روی اندروید باید «نصب از منابع ناشناس» را برای مرورگر/فایل‌منیجر اجازه بدهید.
- دسترسی به Tor، Psiphon، Lantern و سرورهای عمومی به شرایط شبکه و ارائه‌دهندهٔ آن‌ها بستگی دارد و تضمین‌شده نیست.
- این پروژه مستقل است و به Psiphon، Lantern، TheFeed، WireGuard یا Xray وابسته یا مورد تأیید آن‌ها نیست.

---

## 🛠 ساخت از سورس

```bash
git clone https://github.com/nukesamp-crypto/LML-VPN.git
cd LML-VPN/desktop

# باینری‌های رسمی پین‌شده را بگیرید (هش‌ها بررسی می‌شوند)
npm ci
npm run fetch:all          # TheFeed، Xray، GeoIP و اجزای Tor

# آزمون و ساخت نصاب
npm test
npm run build:win -- --publish never
```

خروجی در `desktop/release-output/` ساخته می‌شود. جزئیات کامل در [docs/BUILD.md](docs/BUILD.md).

### ساختار مخزن

| مسیر | محتوا |
| --- | --- |
| [`desktop/main.cjs`](desktop/main.cjs) · [`desktop/lib/`](desktop/lib) | فرایند اصلی و موتورهای اتصال (Tor، Aether، Argo، Psiphon، Lantern، Xray، اسکنرها) |
| [`desktop/app/`](desktop/app) | رابط کاربری (HTML/CSS/JS) و دارایی‌ها |
| [`desktop/vendor/radiance/`](desktop/vendor/radiance) | درخت اصلاح‌شدهٔ Radiance برای سرویس داخلی LML |
| [`desktop/lantern-helper/`](desktop/lantern-helper) | هلپر IPC لنترن |
| [`desktop/tools/`](desktop/tools) | دریافت‌کننده‌های رسمی باینری‌ها با بررسی SHA-256 |
| [`desktop/resources/licenses/`](desktop/resources/licenses) | متن مجوز تمام اجزای شخص ثالث، همان‌گونه که در برنامه نصب می‌شود |
| [`desktop/resources/source/extra/`](desktop/resources/source/extra) | سورس کامل اجزای مستقل اضافه‌شده در ۱.۰.۴ (SenPai، TheFeed bridge، cf-knife، …) |
| [`desktop/installer/`](desktop/installer) | اسکریپت‌های NSIS و پیکربندی electron-builder همان ساختِ منتشرشده |
| [`docs/`](docs) | راهنمای ساخت و یادداشت‌های نسخه |

---

## 📄 سورس و مجوز

- [بستهٔ سورس ۱.۰.۱](https://github.com/nukesamp-crypto/LML-VPN/releases/tag/v1.0.1-lml) · [آخرین نسخه](https://github.com/nukesamp-crypto/LML-VPN/releases/latest)
- [مجوز پروژه (GPL-3.0-or-later)](LICENSE)
- [اجزای شخص ثالث](THIRD-PARTY-NOTICES.md)

</div>
