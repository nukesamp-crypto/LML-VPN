# Sources and build references for the independent 1.0.4 additions

This installer ships the complete corresponding source of the independent
components that LML adds to the upstream LML VPN application. The kit is
placed in the installed tree at `resources/source/extra/` so that every
shipped executable can be rebuilt and audited.

Nothing in the kit is required at run time. The application never reads
these archives.

## Contents of `resources/source/extra/`

| File | What it holds |
| --- | --- |
| `SHA256SUMS` | SHA-256 of every other file in the folder |
| `README.md` | the description of the kit |
| `senpai-upstream-source.tar.gz` | SenPai Scanner v1.1.1 upstream source |
| `tping-source.tar.gz` | tping 1.1.0 source with the LML entry point and its build recipe |
| `tping-entry.mjs` | the LML entry point that selects the three tping functions LML uses |

## Upstream projects

| Component | Upstream | Version | License |
| --- | --- | --- | --- |
| SenPai Scanner | <https://github.com/MatinSenPai/SenPaiScanner> | v1.1.1 | MIT |
| tping | <https://github.com/ErfanBahramali/tping> | 1.1.0 | MIT |

The license texts are in `resources/licenses/`: `SenPaiScanner-MIT.txt` and
`tping-MIT.txt`. `SCANNER-FEED-NOTICES.md` there records the attribution and
the SHA-256 of every shipped executable, and
`SenPai-GO-DEPENDENCY-NOTICES.txt` lists the Go modules the scanner links.

None of the projects above endorses LML or is affiliated with it.

## What was removed in 1.0.4

The independent scanners that earlier versions carried are gone, together
with their binaries, their Go module snapshots, their license files and
their credits:

- the CloudflareSpeedTest, CF-Knife and cfiptest engines
- the CF Domain console adapter
- the TheFeed TeleMirror bridge helper
- the LML fast scanner, the WhiteDNS range scanner and the DNS resolver
  scanner

The public OpenVPN server card and its catalogue were removed as well. The
application no longer contacts VPN Gate and no longer writes `.ovpn` files.

The remaining scanner is the upstream SenPai Scanner, and the remaining
vendored library is the tping proxy checker.

## Rebuilding the shipped executables

### SenPai Scanner

`senpai-upstream-source.tar.gz` holds the upstream source of the scanner
that the application drives as `senpai-scanner.exe`. The binary is the
upstream Windows x64 build. The application starts it as a separate
process, bounds the targets, sanitises the events it reads, keeps an
IP-only resume snapshot and can cancel a running scan. It never receives a
configuration URL and never builds a tunnel.

The exact Go module versions used by that build are pinned by the `go.mod`
and `go.sum` inside the archive.

### tping

The application ships the Telegram proxy checker as a CommonJS bundle at
`lib/vendor/tping.cjs`. It is built from the upstream tping sources with
TypeScript and esbuild:

```
# 1. compile the upstream TypeScript to JavaScript
cd tping
tsc --outDir dist --declaration false --declarationMap false --sourceMap false

# 2. bundle the LML entry point
cd ../lib
esbuild ../research/tping-entry.mjs --bundle --format=cjs \
  --platform=node --target=node20 --outfile=vendor/tping.cjs
```

The upstream `tsconfig.json` lists the "node" and "bun-types" type packages.
They are only needed for type checking, so the compile step reports two
TS2688 errors when they are absent. The emitted JavaScript is complete and
correct, and the resulting bundle is byte-for-byte identical to the shipped
`lib/vendor/tping.cjs`:

```
SHA-256  9b025664ded54d713f80a8cb486b5bc6496bdbf761a089fd15ea942f9e906883
```

The toolchain is TypeScript 5.9.3 and esbuild 0.28.2 on Node.js 20 or
later.

## Toolchains

| Component | Toolchain |
| --- | --- |
| SenPai Scanner | Go 1.26.x, `CGO_ENABLED=0 GOOS=windows GOARCH=amd64` |
| tping bundle | TypeScript 5.9.3, esbuild 0.28.2, Node.js 20 |

## Limitations

The scanner is a candidate finder, not proof of a working or safe
connection. Its first measurement and its direct speed test skip TLS
certificate verification, so a published candidate still has to be tested
with the connection engine on the user's own network. Scan targets are
bounded and are drawn only from public Cloudflare address ranges. Component
availability and external server policies are not controlled by LML.
