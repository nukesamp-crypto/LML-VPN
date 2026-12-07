'use strict';
const net = require('node:net');
const { domainToASCII } = require('node:url');
const {PRESETS,buildRouting}=require('./routing.cjs');
const {DEFAULT_AETHER,cleanAether}=require('./aether-options.cjs');
const {upstreamInproxyProtocols}=require('./server-list.cjs');

const GAME_MODES = Object.freeze(['clean', 'dns', 'warp']);
const DEFAULTS = Object.freeze({
  engine: 'shiro',
  systemProxy: true,
  autoStart: false,
  autoConnect: false,
  theme: 'light',
  speedTray: false,
  shiroMode: 'normal',
  cdnIPs: '',
  sniNames: '',
  // LML clean-IP profile: filled by the scanner and used by the core.
  lmlIPs: '',
  lmlSNI: '',
  useLmlProfile: false,
  conduit: false,
  region: '',
  lanternTag: '',
  routingPreset: 'global',
  routingCustom: '',
  ...DEFAULT_AETHER
});

function splitList(value) {
  if (typeof value !== 'string' || value.length > 8000) throw new Error('متن فهرست بیش از حد طولانی است.');
  return [...new Set(value.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))];
}
function ipv4OrCIDR(value) {
  const parts = value.split('/');
  return parts.length <= 2 && net.isIP(parts[0]) === 4 && (parts.length === 1 || (/^\d{1,2}$/.test(parts[1]) && Number(parts[1]) <= 32));
}
function hostname(value) {
  const a = domainToASCII(value.toLowerCase().replace(/\.$/, ''));
  return !!a && a.length <= 253 && net.isIP(a) === 0 && a.split('.').every(x => /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(x));
}
function parseCdn(value, sni) {
  const ips = splitList(value), names = splitList(sni).map(v => domainToASCII(v.toLowerCase().replace(/\.$/, '')));
  if (ips.length > 100 || names.length > 100) throw new Error('حداکثر ۱۰۰ آدرس یا دامنه مجاز است.');
  if (ips.some(x => !ipv4OrCIDR(x))) throw new Error('IP یا CIDR نامعتبر است. فقط IPv4 یا IPv4/CIDR وارد کن.');
  if (names.some(x => !hostname(x))) throw new Error('یکی از نام‌های SNI معتبر نیست.');
  if (names.length && !ips.length) throw new Error('برای استفاده از SNI سفارشی، حداقل یک IP یا CIDR لبهٔ CDN هم وارد کن.');
  return { ips, names };
}
// Merges the manual CDN candidates with the LML profile. The LML profile only
// reaches the core when the "use the LML profile" toggle is on; the game route
// always uses the LML profile and passes it as the manual list.
function mergeCdn(manual, lml, useLml) {
  const ips = [...new Set([...manual.ips, ...(useLml ? lml.ips : [])])].slice(0, 100);
  const names = [...new Set([...manual.names, ...(useLml ? lml.names : [])])].slice(0, 100);
  return { ips, names: names.length && ips.length ? names : [] };
}
function cleanSettings(raw = {}) {
  const r = { ...DEFAULTS, ...cleanAether(raw) };
  if (['shiro','lantern','aether'].includes(raw.engine)) r.engine = raw.engine;
  if (typeof raw.systemProxy === 'boolean') r.systemProxy = raw.systemProxy;
  if (typeof raw.autoStart === 'boolean') r.autoStart = raw.autoStart;
  if (typeof raw.autoConnect === 'boolean') r.autoConnect = raw.autoConnect;
  if (raw.theme === 'dark' || raw.theme === 'light') r.theme=raw.theme;
  if (typeof raw.speedTray === 'boolean') r.speedTray=raw.speedTray;
  if (['normal','strong','fronted','conduit'].includes(raw.shiroMode)) r.shiroMode=raw.shiroMode;
  if (typeof raw.cdnIPs === 'string') r.cdnIPs = raw.cdnIPs.slice(0, 8000);
  if (typeof raw.sniNames === 'string') r.sniNames = raw.sniNames.slice(0, 8000);
  if (typeof raw.lmlIPs === 'string') r.lmlIPs = raw.lmlIPs.slice(0, 8000);
  if (typeof raw.lmlSNI === 'string') r.lmlSNI = raw.lmlSNI.slice(0, 8000);
  if (typeof raw.useLmlProfile === 'boolean') r.useLmlProfile = raw.useLmlProfile;
  if (typeof raw.conduit === 'boolean') r.conduit = raw.conduit;
  if (typeof raw.region === 'string' && /^(?:|[A-Z]{2})$/.test(raw.region)) r.region = raw.region;
  if (typeof raw.lanternTag === 'string' && raw.lanternTag.length <= 256 && !/[\x00-\x1f]/.test(raw.lanternTag)) r.lanternTag = raw.lanternTag;
  if (typeof raw.routingPreset==='string' && PRESETS.has(raw.routingPreset)) r.routingPreset=raw.routingPreset;
  if (typeof raw.routingCustom==='string') r.routingCustom=raw.routingCustom.slice(0,12000);
  parseCdn(r.cdnIPs, r.sniNames);
  parseCdn(r.lmlIPs, r.lmlSNI);
  buildRouting({preset:r.routingPreset,custom:r.routingCustom});
  return r;
}
// Conduit relays are reachable through the in-proxy transport of the bundled
// core. The protocol list is derived from the upstream rules instead of being
// written by hand, so it always matches the in-proxy variants the bundled
// core actually implements: every tunnel protocol that is neither a
// refraction protocol nor a fronted-MEEK-CDN protocol gets its
// "INPROXY-WEBRTC-" variant.
const CONDUIT_PROTOCOLS = Object.freeze(upstreamInproxyProtocols());
function psiphonConfig(base, settings, httpPort, socksPort, dataDir) {
  if (!base || typeof base !== 'object' || !base.PropagationChannelId || !base.SponsorId) throw new Error('پروفایل سایفون معتبر نیست.');
  const manual = parseCdn(settings.cdnIPs, settings.sniNames);
  const lml = parseCdn(settings.lmlIPs, settings.lmlSNI);
  // The LML profile is a separate list. It only feeds the core as an extra
  // CDN candidate when the toggle is on.
  const {ips,names} = mergeCdn(manual, lml, settings.useLmlProfile === true);
  const c = {...base,
    DataRootDirectory: dataDir,
    ClientPlatform: 'Windows_LML',
    LocalHttpProxyPort: httpPort,
    LocalSocksProxyPort: socksPort,
    EgressRegion: settings.region,
    DisableLocalSocksProxy: false,
    DisableLocalHTTPProxy: false,
    // Empty ListenInterface makes the upstream core bind to loopback.
    ListenInterface: '',
    // The diagnostic notices carry the reason a connection attempt failed.
    // They are consumed by the main process only: no server address ever
    // reaches the renderer.
    EmitDiagnosticNotices: true,
    FrontedMeekCDNScanUseBuiltInSpec: true,
    // This field is implemented by the bundled fork: one attempt per
    // supported protocol/server, with a larger establishment worker pool.
    AggressiveEstablishment: settings.shiroMode==='strong'||settings.shiroMode==='conduit'
  };
  // Fronted mode limits attempts to the fork's documented CDN protocols.
  delete c.LimitTunnelProtocols;
  if(settings.shiroMode==='fronted')c.LimitTunnelProtocols=['FRONTED-MEEK-OSSH','FRONTED-MEEK-HTTP-OSSH','FRONTED-MEEK-QUIC-OSSH'];
  // Conduit mode prefers the relay network of Psiphon; the bundled core ships
  // the matching server entries and can fall back to a direct attempt.
  if(settings.shiroMode==='conduit')c.LimitTunnelProtocols=CONDUIT_PROTOCOLS.slice();
  // The real fork's key is FrontedMeekCDNScanSpec, NOT CustomServerEntries.
  delete c.FrontedMeekCDNScanSpec;
  if (ips.length) {
    c.FrontedMeekCDNScanSpec = {IPCandidates: ips};
    if (names.length) c.FrontedMeekCDNScanSpec.SNIServerNames = names;
  }
  return c;
}
module.exports = { DEFAULTS, GAME_MODES, CONDUIT_PROTOCOLS, cleanSettings, parseCdn, psiphonConfig, ipv4OrCIDR, hostname };
