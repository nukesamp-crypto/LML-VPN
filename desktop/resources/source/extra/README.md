# Sources and build references for the independent 1.0.4 additions

This folder holds the complete corresponding source of the independent
scanner, bridge and vendored components that LML adds to the upstream LML
VPN application, together with the license texts that the installed
application refers to. It is placed in the installed tree at
`resources/source/extra/` so that every shipped executable can be rebuilt
and audited.

Nothing in this folder is required at run time. The application never reads
these archives; they exist so the shipped binaries can be reproduced and
checked.

## Contents

| File | What it holds |
| --- | --- |
| `SHA256SUMS` | SHA-256 of every other file in this folder |
| `README.md` | this file |
| `senpai-upstream-source.tar.gz` | SenPai Scanner v1.1.1 upstream source |
| `senpai-upstream-vendor.tar.gz` | the Go module dependencies of the SenPai Scanner source |
| `thefeed-lml-bridge-source.tar.gz` | TheFeed source including the LML `lml-proxy-mirror` bridge command |
| `thefeed-bridge-go-deps.tar.gz` | the Go module dependencies of the TheFeed source |
| `tping-source.tar.gz` | tping 1.1.0 source with the LML entry point and its build recipe |
| `tping-entry.mjs` | the LML entry point that selects the three tping functions LML uses |

## Upstream projects

| Component | Upstream | Version | License |
| --- | --- | --- | --- |
| SenPai Scanner | <https://github.com/MatinSenPai/SenPaiScanner> | v1.1.1 | MIT |
| TheFeed | <https://github.com/sartoopjj/thefeed> | v0.41.0 (`27b3342cfa916f87e52efcaaf955c868b5396a59`) | MIT |
| tping | <https://github.com/ErfanBahramali/tping> | 1.1.0 | MIT |

The license texts of all of them are in `resources/licenses/` of the
installed application. See `SCANNER-FEED-NOTICES.md` there for the
attribution of every shipped executable and for the SHA-256 values that the
application checks before it runs a scanner.

None of the projects above endorses LML or is affiliated with it.

## What ships and what does not

Two scanners are offered in this release:

- **SenPai Scanner v1.1.1** by MatinSenPai, run as a separate process.
- **The LML fast scanner**, which is the program's own in-process
  implementation. Its source is `lib/fast-scanner.cjs` inside the
  application snapshot at `resources/source/lml-app/`. It needs no
  external binary and no build step.

The CloudflareSpeedTest, cfiptest, CF-Knife and CF Domain executables are
not shipped in this release. Their source archives stay in this folder so
that the earlier builds remain reproducible and auditable.

The TheFeed TeleMirror bridge helper was removed in 1.0.4 and is no longer
part of the package. Its source archive stays here for the same reason.

## Rebuilding the shipped executables

The three `*-source-vendor.tar.gz` scanner archives include the upstream source and Go module dependency vendors, including their individual license files. Rebuild from the extracted module roots using a matching Go installation (the three CDN scanners were built with Go 1.26.0):

```
tar -xzf cfst-source-vendor.tar.gz
cd cfst
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -o cfst.exe .
```

The same recipe applies to `cfiptest` and `cf-knife`. Use module mode
(`-mod=mod`, the default); building with `-mod=vendor` produces a
different binary. The `-trimpath` flag is required, because the shipped
binaries are reproducible and the build paths are stripped from them.

The TheFeed bridge is built from the extracted `thefeed` root:

```
cd thefeed
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath \
  -o lml-telemirror.exe ./cmd/lml-proxy-mirror
```

It was built with Go 1.26.3.

The CFScanner console adapter is C# and is built with the Mono `mcs`
compiler against the .NET Framework 4.7.2 reference assemblies; see
`BUILD.txt` inside `cfscanner-adapter-source.tar.gz`.

The tping bundle is TypeScript compiled with `tsc` and then bundled with
esbuild; see `BUILD.txt` inside `tping-source.tar.gz`. The resulting
`lib/vendor/tping.cjs` is byte-for-byte identical to the shipped file.

## What the shipped executables do

The scanners are candidate finders. Each one proposes addresses and LML
then repeats every candidate against its own HTTPS request before it is
published, so a published candidate has answered with a valid certificate
and a Cloudflare response header. The download speed tests of CFST,
cfiptest and CF-Knife are disabled, so no payload is downloaded.

The TeleMirror bridge is a separate short-lived process that speaks a line
protocol on standard input and output and never opens a listening port. It
reads public Telegram channel previews through Google's web-page proxy.
Google, Telegram and the individual channel operators do not endorse LML;
the service may change or rate-limit requests.

Component availability and the policies of external servers are not
controlled by LML.
