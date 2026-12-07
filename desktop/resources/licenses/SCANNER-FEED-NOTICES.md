# Independent 1.0.4 scanner and feed additions — attribution and hashes

These components are LML additions to the upstream LML VPN 1.0.3 runtime.
None of the projects below endorses LML or is affiliated with it. No
warranty is provided.

Every executable named here is integrity-checked by the application before
it is started. The application refuses to run a scanner whose SHA-256 does
not match the value recorded in this file and in the application source, so
a replaced or modified binary is never executed.

## What this release ships

Two scanners are offered:

- **SenPai Scanner v1.1.1** by MatinSenPai, run as a separate process.
- **The LML fast scanner**, which is the program's own in-process
  implementation in `lib/fast-scanner.cjs`. It needs no external binary and
  no build step, so there is nothing to hash here. Its source is part of
  the application snapshot at `resources/source/lml-app/lib/`.

The CloudflareSpeedTest, cfiptest, CF-Knife and CF Domain executables, and
the TheFeed TeleMirror bridge helper, are not part of this release. The
notice sections for them were removed with the binaries. Their upstream
sources stay in `resources/source/extra/` so that the earlier builds remain
reproducible and auditable.

## SenPai Scanner — `resources/bin/senpai-scanner.exe`

- **License** — MIT. See `SenPaiScanner-MIT.txt`.
- **Upstream** — <https://github.com/MatinSenPai/SenPaiScanner>, tag `v1.1.1`.
- **Built by** — the upstream Windows x64 release build.
- **SHA-256** — `81f8c95fa1234b3d0c267f45a016778f90d7456e092a01fa2a8d7f6cb78559a8`.
- **Go modules** — see `SenPai-GO-DEPENDENCY-NOTICES.txt`.

The application starts the scanner as a separate process, bounds the
targets, sanitises the events it reads, keeps an IP-only resume snapshot
and can cancel a running scan. It never receives a configuration URL and
never builds a tunnel.

## tping — `resources/source/lml-app/lib/vendor/tping.cjs`

- **License** — MIT. See `tping-MIT.txt`.
- **Upstream** — <https://github.com/ErfanBahramali/tping>, version 1.1.0.
- **Built by** — this LML build, from the upstream TypeScript sources with
  TypeScript 5.9.3 and esbuild 0.28.2, Node.js 20 or later.
- **SHA-256** — `9b025664ded54d713f80a8cb486b5bc6496bdbf761a089fd15ea942f9e906883`.

The rebuild is byte-for-byte identical to the shipped file. The recipe is
in `resources/source/extra/tping-source.tar.gz` and the entry point is
shipped as `resources/source/extra/tping-entry.mjs`.

## TheFeed desktop client — `resources/bin/thefeed-client.exe`

- **License** — MIT. See `THEFEED-MIT.txt`.
- **Upstream** — <https://github.com/sartoopjj/thefeed>, tag `v0.45.0`, commit
  `e7ca7e35b64618b19b310e5b3afe4e7867d21744`.
- **Built by** — the upstream Windows x64 release build.
- **SHA-256** — `e9fc6a36d810e799963ebb111e03447cafb707965af357eac47824d2aff1cb89`.

The config search launches the official TheFeed v0.45.0 desktop client in a
dedicated private process and retrieves public Telegram channel previews via
Google Translate. The user's separate TheFeed channel list and settings are
not modified. Google may see requested public channel names and the
requesting network address. The service can change, block automated access,
rate-limit requests or present a CAPTCHA; Google, Telegram and independent
channel/server operators do not endorse LML. Links are untrusted data,
locally validated and HTTPS-tested through isolated Xray instances; a
successful test is not a safety or future availability guarantee.

The separate TeleMirror bridge helper that earlier versions shipped was
removed in 1.0.4 and is no longer part of this package.

## Scope and limitations

The scanners are candidate finders, not proof of a working or safe
connection. The first measurement and the direct speed test of the SenPai
scanner skip TLS certificate verification, so a published candidate still
has to be tested with the connection engine on the user's own network. Scan
targets are bounded and are drawn only from public Cloudflare address
ranges.

The LML fast scanner validates every candidate with a real
certificate-validating HTTPS request before it publishes it, and it reports
the country of each address through the bundled GeoIP data.

Component availability and external server policies are not controlled by
LML.
