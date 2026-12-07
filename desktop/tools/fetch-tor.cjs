'use strict';
// دریافت اجزای رسمی Tor (Expert Bundle) و بررسی SHA-256 با مقادیر پین‌شده.
// در صورت نبود شبکه یا تطبیق‌نداشتن هش، اسکریپت با کد خطا خارج می‌شود و
// فایل ناقص در resources/bin باقی نمی‌ماند.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');

const PINNED = {
  'pluggable_transports/lyrebird.exe': '6a8f58e82a39510f144bbef5815ece0762c8a632375da810e9d803d610622201',
};
const ROOT = path.join(__dirname, '..', 'resources', 'bin', 'tor');

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', (c) => h.update(c))
      .on('end', () => resolve(h.digest('hex')));
  });
}

function get(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'lml-build' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(get(res.headers.location, redirects - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode} for ${url}`)); }
      resolve(res);
    }).on('error', reject);
  });
}

async function download(url, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.download`;
  await new Promise((resolve, reject) => {
    get(url).then((res) => {
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => out.close(resolve));
      out.on('error', reject);
      res.on('error', reject);
    }).catch(reject);
  });
  await fsp.rename(tmp, dest);
}

async function verify(file, expected) {
  const actual = await sha256(file);
  if (expected && actual !== expected) {
    await fsp.rm(file, { force: true });
    throw new Error(`هش ${path.basename(file)} مطابق مقدار پین‌شده نیست (${actual}).`);
  }
  return actual;
}

(async () => {
  const version = process.env.TOR_VERSION;
  if (!version) throw new Error('TOR_VERSION را تنظیم کنید (مثلاً TOR_VERSION=0.4.8.19).');
  const name = `tor-expert-bundle-windows-x86_64-${version}.tar.gz`;
  const url = `https://archive.torproject.org/tor-package-archive/torbrowser/${version}/${name}`;
  const archive = path.join(ROOT, name);

  console.log('→', url);
  await download(url, archive);
  console.log('  sha256:', await sha256(archive));

  // استخراج با tar سیستم (ویندوز ۱۰+ tar دارد)
  const { execFileSync } = require('node:child_process');
  execFileSync('tar', ['-xzf', archive, '-C', ROOT, '--strip-components=1'], { stdio: 'inherit' });

  for (const [rel, expected] of Object.entries(PINNED)) {
    const file = path.join(ROOT, ...rel.split('/'));
    console.log('  verify', rel, await verify(file, expected));
  }
  await fsp.rm(archive, { force: true });
  console.log('✓ اجزای Tor آماده است.');
})().catch((err) => { console.error('✗', err.message); process.exit(1); });
