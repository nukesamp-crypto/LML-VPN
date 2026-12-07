# LML VPN 1.0.2 — third-party notices

LML VPN is an independent project, not an official or endorsed product of Psiphon, Shirokhorshid, Lantern, TheFeed, WireGuard, Xray, Cloudflare, PowerSigma Team, CluvexStudio, SagerNet or the other projects below. No warranty is provided. License texts shipped with the application are in [`desktop/resources/licenses/`](desktop/resources/licenses/); Electron/Chromium's own notices are also included in the installed application. The LML 1.0.2 source kit includes the original 1.0.1 source package, the LML changes, and the pinned Aether, sing-box, sing-tun and SenPai dependency source snapshots. The unrelated AetherST executable is not included. Locked Go/Rust dependencies and large Chromium checkouts may need network access; their retrieval is described below. Before any distribution, review complete Corresponding Source and the terms of every component.

**Independent build clarification:** The upstream source-kit descriptions below are retained for attribution. This installer supplies the recovered application source and installer changes, but does not establish that the complete source kit or corresponding source for every original binary is included.

- **SenPai Scanner 1.1.1** — MIT, copyright MatinSenPai and contributors; original repository <https://github.com/MatinSenPai/SenPaiScanner>. LML's independent `native/senpai-bridge/main.go` (GPL-3.0-or-later) calls the original scanner's `internal/scanjob`; no separate scanner GUI is bundled. The pinned upstream source archive has SHA-256 `60d569d4833c166b6930f3ab076ccde3cbfdb89dc5de3f433b98ba78a545f6d3`; the Go 1.26.1 Windows bridge has SHA-256 `81f8c95fa1234b3d0c267f45a016778f90d7456e092a01fa2a8d7f6cb78559a8`. `SenPaiScanner-MIT.txt` and `SenPai-GO-DEPENDENCY-NOTICES.txt` include the upstream license and available Go dependency texts, including embedded Xray-core v1.260327.0 (MPL-2.0). The exact module versions/hashes are recorded in the upstream archive's `go.mod`/`go.sum`; A vendor snapshot accompanies the source kit for source inspection; reproducing the pinned module-mode build can require retrieval of module archives. The IP-only bridge bounds targets, sanitizes events, saves a limited IP-only resume snapshot and provides cancellation. It accepts no config URL and does not expose tunnel validation or config generation. SenPai's Phase 1 and direct speed probe skip TLS certificate verification; it is a candidate test, not proof of a VPN or secure connection. Scans can connect directly rather than through system proxy.
- **Historical Lion-and-Sun flag reconstruction** — Hoomanzahedi / ConflictFan, dedicated to the public domain under CC0 1.0; <https://commons.wikimedia.org/wiki/File:Lion_and_Sun_flag_(historical).svg>. The original `app/assets/flags/ir.svg` is unmodified; SHA-256 `bf6e18a696b725ce3d07342558a19c384c296fb60ce294dd7d100ac703fb3a7c`. See `IR-LION-SUN-CC0.txt`.
- **AetherST** — copyright © 2026 **PowerSigma Team**. The LML connection implementation was informed by AetherST; no AetherST executable is bundled. Original repository: <https://github.com/immaghzbad/AetherST>. The copyright and redistribution permission text is included as `AetherST-LICENSE.txt`; upstream snapshot identified by commit `fcf57f7bee1e17b1e342cf5712e08c3587c84f7c`. This is not an endorsement or official affiliation.
- **Aether core** — AGPL-3.0-only, copyright its respective authors, <https://github.com/CluvexStudio/Aether>. The unchanged official Windows x64 `aether.exe` is v2.0.0, SHA-256 `056e49e304db97b721f5631d28b7e1429a8b598faf66e761f1ba8194d176b8cf`. Upstream source commit `0e6f6a5218e65ed4cddc68d1a71d9b9633f89e3f`, including its Cargo lock and quiche source, is included in the source kit; locked Rust dependencies may need network access. The source kit is not a legal determination that all Corresponding Source obligations have been met. Its full license is `Aether-Core-AGPL-3.0.txt`; individual dependencies carry their own terms. WARP is Cloudflare's external service, not an LML server or guarantee of availability.
- **sing-box / sing-tun** — GPL-3.0-or-later, copyright © 2022 nekohasekai and contributors, <https://github.com/SagerNet/sing-box>. The unchanged v1.14.4 Windows x64 release binary is renamed `lml-tunnel.exe` solely for packaging; SHA-256 `8f30682ee198855440d2a7fe070d5d3653793b2d01bb8c85eea88f93bbe7c8b9`. It is invoked by an independent LML helper with a fixed configuration; the projects do not endorse or provide LML. Upstream license `SagerNet-sing-box-LICENSE.txt` also contains its additional naming/association condition. Source commit `c005f35300ce76427dc285481ec5695f5b179cd2`, build workflow, pinned Go dependencies and the exact sing-tun snapshot `040db71fcd33` accompany the source kit; the official binary identifies Go 1.26.10 and its embedded build tags. The sing-tun dependency embeds the Wintun binary covered separately below.
- **LML Aether guard** — GPL-3.0-or-later; source and pinned Go module dependencies are in `native/lml-guard/`. The helper is an LML component and is not an upstream binary. Its use of administrator rights is limited to the fixed tunnel operation and protected installation path; see the testing notes.
- **Shirokhorshid / Psiphon tunnel core** — GPL-3.0-or-later, copyright Psiphon Inc. and contributors. The Windows console binary is from commit [`520f37c980df6909830ad541b42c305e648ed60d`](https://github.com/shirokhorshid/psiphon-tunnel-core/tree/520f37c980df6909830ad541b42c305e648ed60d); the source archive includes that tree and its vendored dependencies. Binary SHA-256: `c1eb8d89b33b93e77d617407c6ab30e135522bacf2c4418ae17819565892e9cd`.
- **Lantern / Radiance** — GPL-3.0. [Lantern v10.0.5-beta.1](https://github.com/getlantern/lantern/tree/v10.0.5-beta.1) pins [Radiance](https://github.com/getlantern/radiance/tree/e28b97171b17). LML ships an adapted daemon, not the official Lantern app. The modified tree is `desktop/vendor/radiance/`, with helper and installer source in this repository. Modifications include LML's service name, named pipe, paths, owner setup and data-directory handling. The daemon and rebuilt modified helper in this installer have SHA-256 `111e8c510d805de28a92524376fb67064486319261b78395f80b64ff2777b8f0` and `7f1b089eebca30a6af943dac48985d7c9185ed51e233ee0e04f4cc53478d4c77`, respectively. The helper exposes the selected-server read endpoint to report real latency; it is not the historical binary. The daemon was built with gVisor, QUIC, DHCP, WireGuard, uTLS, ACME and Clash API tags. Network service availability and terms are outside LML's control.
- **Wintun 0.14.1 prebuilt binary** — WireGuard LLC. The unchanged official amd64 DLL is embedded by a dependency; SHA-256 `e5da8447dc2c320edc0fc52fa01885c103de8c118481f683643cacc3220dafce`. Its specific prebuilt-binary redistribution conditions are in `Wintun-license.txt`; see also <https://www.wintun.net/>. Do not assume the binary has the same license as the source.
- **MehrON bootstrap data and derived Psiphon profile** — GPL-3.0. Originally published by yastorovsky/MehrON; the pinned commit remains available via the [server list](https://github.com/CluvexStudio/MehrON/tree/4aae47b2ef089eb8750c91fd4a0186591d9fc85d/v2rayN/ServiceLib/Sample/psiphon_server_list) and [profile source](https://github.com/CluvexStudio/MehrON/blob/4aae47b2ef089eb8750c91fd4a0186591d9fc85d/v2rayN/ServiceLib/Handler/CoreConfigHandler.cs). Mirrors configured to skip TLS certificate verification were removed.
- **TheFeed desktop client** — MIT, copyright Sarto; <https://github.com/sartoopjj/thefeed>. The unchanged official Windows AMD64 client is stable `v0.41.0`, source commit [`27b3342cfa916f87e52efcaaf955c868b5396a59`](https://github.com/sartoopjj/thefeed/tree/27b3342cfa916f87e52efcaaf955c868b5396a59), SHA-256 `2ab0e12b192469739bc955c6583f0498f93d4339b9730bc246065f11680911bf`. LML launches it as an isolated local process and embeds its official interface with a visual skin and local LML channel shortcuts. Those shortcuts do not join or alter a Telegram account. See `THEFEED-MIT.txt`. TheFeed is not a general VPN.
- **ZedSecure Xray core** — Xray-core MPL-2.0. The unmodified `xray-windows.exe` and `libcronet.dll` come from [ZedSecure-Cores xray-r5](https://github.com/CluvexStudio/ZedSecure-Cores/releases/tag/xray-r5); SHA-256 `3cd61d792040a553614f6995ed74c5a0a2c98e3caf0edbe6e72e58694f490f39` and `3217c6260fbca5f16072e0b79735742f40109a63bb0ff88fd6b96dd6b54a2928`, respectively. The patched [Xray source](https://github.com/CluvexStudio/Xray-core/tree/7b4c3ceb15346d601ca7ec08e1c9a0c3e1228b62), [build recipes](https://github.com/CluvexStudio/ZedSecure-Cores/tree/xray-r5), their dependency pins and licenses accompany the source archive. `XRAY-MPL-2.0.txt` and ZedSecure's attribution files are included.
- **Cronet / NaïveProxy / Chromium** — the Xray dependency is pinned to [cronet-go bindings `0d28acc44093`](https://github.com/SagerNet/cronet-go/tree/0d28acc44093) and `lib/windows_amd64` binary commit [`c10c03c318db`](https://github.com/SagerNet/cronet-go/tree/c10c03c318db), whose build identifies [source commit `049f2909701ca088c9569f6b303bba5376a2b2ff`](https://github.com/SagerNet/cronet-go/tree/049f2909701ca088c9569f6b303bba5376a2b2ff). The latter pins the [NaïveProxy fork `72a06c9fca0e2d228588c7f3074bf7efff3ff686`](https://github.com/SagerNet/naiveproxy/tree/72a06c9fca0e2d228588c7f3074bf7efff3ff686) and Chromium version `150.0.7871.63`. Snapshots of the Cronet and NaïveProxy source are included under `extra-upstream/`; Chromium's source at that version can be obtained from [chromium.googlesource.com](https://chromium.googlesource.com/chromium/src/+/refs/tags/150.0.7871.63/) using the pinned project's build instructions. Cronet-go is GPL-3.0-or-later; Chromium and its third-party components carry their own terms. See `CRONET-GO-LICENSE.txt`, `NAIVEPROXY-LICENSE.txt`, and the applicable Chromium notices.
- **Routing data** — v2fly/geoip `202610050438`, SHA-256 `4ff4b2ec242a9e87b296ba27ddb85f8311e8d3e071eaebac5be9231c60e408dd`, [source and attribution](https://github.com/v2fly/geoip/tree/202610050438), CC BY-SA 4.0 (`GEOIP-CC-BY-SA-4.0.txt`). v2fly/domain-list-community `20261102130044`, SHA-256 `78188a409b130ea5537a56941cca0d2f88d33f4a5e3a1bc0a7c2db5681ff4c0b`, [source](https://github.com/v2fly/domain-list-community/tree/20261102130044), MIT (`GEOSITE-MIT.txt`); LML renames `dlc.dat` to `geosite.dat` without changing its contents.
- **BlackKnight public Telegram channel list** — MIT, copyright © 2025 SoroushImanian; [source at commit `942ab4f80dc7`](https://github.com/mrspennydoye/BlackKnight/blob/942ab4f80dc7ca736aecfc00f2d6158c7b370156/channel.php). The bounded list in `desktop/lib/telegram-channels.cjs` is partly derived from it, with additional sources and selection changes. See `BLACKKNIGHT-MIT.txt`. Channels and their contents are independently operated.
- **Telegram V2Ray Configs Collector channel list** — MIT, copyright © 2025 Mohamadᶠᵍ; [source at commit `9d67b020a5e1`](https://github.com/mohamadfg-dev/telegram-v2ray-configs-collector/blob/9d67b020a5e14aa58f4d43e077a4db006620997f/telegram_channels.json). The bounded channel list is partly derived from it, with independent selection and additions. See `TELEGRAM-COLLECTOR-MIT.txt`.
- **flag-icons 7.5.0** — MIT, copyright © 2013 Panayiotis Lipiridis and contributors; <https://github.com/lipis/flag-icons/tree/v7.5.0>. The 4×3 SVG flags are distributed unmodified in `desktop/app/assets/flags/`, except `ir.svg`, which is the separately credited CC0 reconstruction above. See `FLAG-ICONS-MIT.txt`.
- **Vazirmatn** — The Vazirmatn Project Authors, SIL Open Font License 1.1; `OFL-Vazirmatn.txt` and <https://github.com/rastikerdar/vazirmatn>.
- **go-winio** — Microsoft and contributors, MIT; **golang.org/x/sys** — Go authors, BSD-style. Their texts and further Go dependency notices are supplied in `desktop/resources/licenses/` and source trees.
- **Electron / Chromium** — copyright their respective authors. `LICENSE.electron.txt` and `LICENSES.chromium.html` accompany Electron in the installed application. <https://www.electronjs.org/>.

The LML wordmark is rendered from DejaVu Sans Bold; see `DEJAVU-LICENSE.txt`. Component availability and external server policies are not controlled by LML.

- **Telegram Configs Collector public channel list** — MIT, copyright © 2023 Soroush Mirzaei; [source at commit `2213d0221fb9`](https://github.com/0xjavid/telegram-configs-collector/blob/2213d0221fb9103d63eb7b6665e687b04bc3a9fd/telegram%20channels.json). The 400-channel list contains an independently selected subset; channels and their contents are independently operated. See `SOROUSH-COLLECTOR-MIT.txt`.

## TheFeed TeleMirror for public Telegram channels

The config search runs the official TheFeed v0.41.0 TeleMirror in a dedicated private process and retrieves public Telegram channel previews via Google Translate. The user's separate TheFeed channel list and settings are not modified. Google may see requested public channel names and the requesting network address. The service can change, block automated access, rate-limit requests or present a CAPTCHA; Google, Telegram and independent channel/server operators do not endorse LML. Links are untrusted data, locally validated and HTTPS-tested through isolated Xray instances; a successful test is not a safety or future availability guarantee.

## Independent Tor integration

This modified package includes the Tor Project's Windows Expert Bundle 16.0 Tor 0.4.9.15, Lyrebird and its bridge data. See `TOR-INTEGRATION-NOTICE.txt` and `resources/bin/tor/docs/` for provenance, hashes, licenses, sources and limitations. Neither Tor Project nor LML VPN endorses this independent modification. The original claims above regarding a 1.0.2 source kit are reproduced as upstream notices; the completeness of that exact kit has not been established for this build. The recovered application source and integration are supplied under `resources/source/lml-app/`.

## Independent 1.0.4 scanner and bridge additions

LML 1.0.4 adds four independent Cloudflare candidate scanners and a small
TeleMirror bridge helper. Each is built by this project from the upstream
sources listed below, and the application verifies the SHA-256 of a scanner
before it starts it, so a modified binary is never executed. The complete
corresponding source of every component below is in
`resources/source/extra/`, together with a `SHA256SUMS` file; the license
texts are in this folder. See `SCANNER-FEED-NOTICES.md` for the per-binary
provenance and `SCANNER-GO-DEPENDENCY-NOTICES.txt` for the Go modules each
binary links.

- **CloudflareSpeedTest** — GPL-3.0-or-later, copyright XIU2 and contributors,
  <https://github.com/XIU2/CloudflareSpeedTest>, tag `v2.3.5`. Built by this
  project with Go 1.26.0 for Windows AMD64; SHA-256
  `5a8546adf7b3f2da01d669c059c2fddfcc6c2ad6ae368806f9fd858846168d25`. The
  download test is disabled and LML repeats every candidate against its own
  certificate-validating HTTPS request.
- **cfiptest** — MIT, copyright (c) 2024 jackrun123 and (c) 2023 badafans,
  <https://github.com/jackrun123/cfiptest>, tag `v1.2.8`. Built by this
  project with Go 1.26.0 for Windows AMD64; SHA-256
  `86f2b57d57a6dffec843606205f6236b485fd31bbdaffabaa3f822ed52ffa34b`. The
  speed test is disabled.
- **CF-Knife** — GPL-3.0-or-later, copyright Danialsamadi and contributors,
  <https://github.com/Danialsamadi/cf-knife>, tag `v1.4.1`. Built by this
  project with Go 1.26.0 for Windows AMD64; SHA-256
  `ee7b331fe3c814ceb9a3b5ae9c252a40e876c1135097e1e4032478790eabffd9`.
  Certificate checking is enabled.
- **CFScanner** — MIT, copyright (c) 2023 CFScanner,
  <https://github.com/Kazem-ma79/CFScanner>, tag `v1.2.1`. The upstream
  project is a WPF graphical application; LML ships a console adapter that
  exposes only the upstream scanning core, so no graphical interface is
  bundled. Built by this project with Mono `mcs` against .NET Framework
  4.7.2 for x64; SHA-256
  `82ed0298153313685021cd6fe19038ecf20fabbe46f3cc752932ffd1b19be2f6`, and
  the companion configuration file has SHA-256
  `86dc186c8402df15888b3712f8442ffdb7a5494ed671f565b63ccbc2ca2e211d`. The
  .NET Framework is not bundled, so a Windows system without .NET Framework
  4.7.2 cannot run this scanner; the other three are self-contained.
- **TheFeed TeleMirror bridge** — MIT, copyright Sarto,
  <https://github.com/sartoopjj/thefeed>, source commit
  `27b3342cfa916f87e52efcaaf955c868b5396a59`. Built by this project with Go
  1.26.3 for Windows AMD64 from the upstream tree plus the LML
  `cmd/lml-proxy-mirror` command; SHA-256
  `26b773ac31f8f9fac5e949504b1bf253156c399ecd8dc654fcc6fc95510ae352`. It
  is a short-lived helper that speaks a line protocol on standard input and
  output and never opens a listening port. The unmodified official TheFeed
  desktop client remains a separate binary.
- **tping** — MIT, copyright (c) 2026 Erfan Bahramali,
  <https://github.com/ErfanBahramali/tping>, version 1.1.0. LML ships a
  CommonJS bundle at `lib/vendor/tping.cjs` that includes the upstream
  `checkProxy`, `parseProxyString` and `parseSecret` functions; the bundle
  was produced with esbuild from the upstream sources, which are included in
  `resources/source/extra/`. The resulting bundle is byte-for-byte identical
  to the shipped file.

None of the projects above endorses this build or is affiliated with it.
The scanners are candidate finders and not proof of a working or safe
connection; a published candidate has answered LML's own HTTPS request with
a valid certificate and a Cloudflare response header, and still requires a
separate connection test. Scan targets are bounded and drawn only from
public Cloudflare address ranges. Google, Telegram and the individual
channel operators do not endorse LML, and the availability and policies of
external services are not controlled by LML.

## Independent 1.0.3 additions and attribution

This independent build retains the Tor Project's Tor and Lyrebird (including
Snowflake and obfs4 support), the existing Aether core and Cloudflare WARP
service, and Shirokhorshid's Psiphon tunnel core. See the linked upstream
projects and `TOR-INTEGRATION-NOTICE.txt`; none endorses this build. An Aether
first-hop local proxy can be used as Psiphon's configured HTTP upstream. The
second-hop proxy is independently HTTPS-tested before optional Windows proxy
activation. This is proxy routing, not a VPN kill switch or a comprehensive
DNS/UDP firewall; traffic that ignores the proxy can be direct. Psiphon's
pinned upstream states that its UDPDial does not use UpstreamProxyURL.

The Lantern address display queries Cloudflare trace and, on failure, ipify
from the system route. The selected service sees the network address. Split
routing can cause these requests to go directly, so the observed address is
not proof of a Lantern exit. The recovered application changes and installer
configuration are included under `resources/source/`. References above to
source kits are upstream descriptions, not a representation that the complete
corresponding source of all original binaries is present in this package.
