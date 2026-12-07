'use strict';
// Dedicated parser for the bundled Psiphon server list (`server_list.dat`).
//
// The file holds one server entry per line. Every line is the hex encoding
// of
//
//     <ipAddress> <webServerPort> <webServerSecret> <webServerCertificate> <serverEntryJSON>
//
// The four leading fields are the legacy "fields prefix": legacy clients
// read the IP address and the web API port from them, while clients that
// always use the SSH API ignore the values. When a server entry carries no
// web API certificate the prefix is compacted to four "0" placeholders, which
// is the case for every entry of the bundled list.
//
// The JSON payload is the server entry itself. Its `capabilities` array is
// what decides which tunnel protocols a server supports: for the in-proxy
// protocols the required capability is the full protocol name, so a server
// only serves an in-proxy protocol when it advertises it explicitly.
const fs = require('node:fs');

// The tunnel protocols of the upstream core, in the upstream order. The
// in-proxy variants are derived from this list exactly like the upstream
// `init()` does: every protocol that is neither a refraction protocol nor a
// fronted-MEEK-CDN protocol gets an "INPROXY-WEBRTC-" prefixed variant.
const TUNNEL_PROTOCOLS = Object.freeze([
  'SSH',
  'OSSH',
  'TLS-OSSH',
  'UNFRONTED-MEEK-OSSH',
  'UNFRONTED-MEEK-HTTPS-OSSH',
  'UNFRONTED-MEEK-SESSION-TICKET-OSSH',
  'FRONTED-MEEK-OSSH',
  'FRONTED-MEEK-CDN-OSSH',
  'FRONTED-MEEK-HTTP-OSSH',
  'FRONTED-MEEK-CDN-HTTP-OSSH',
  'QUIC-OSSH',
  'FRONTED-MEEK-QUIC-OSSH',
  'FRONTED-MEEK-CDN-QUIC-OSSH',
  'TAPDANCE-OSSH',
  'CONJURE-OSSH',
  'SHADOWSOCKS-OSSH'
]);
// Refraction protocols: the destination address is not part of the server
// entry, so the in-proxy dial destination cannot be validated for them.
const REFRACTION_PROTOCOLS = Object.freeze(new Set(['TAPDANCE-OSSH', 'CONJURE-OSSH']));
// Fronted-MEEK-CDN protocols are excluded from the in-proxy compatibility
// rules of the upstream core.
const FRONTED_MEEK_CDN_PROTOCOLS = Object.freeze(new Set([
  'FRONTED-MEEK-CDN-OSSH',
  'FRONTED-MEEK-CDN-HTTP-OSSH',
  'FRONTED-MEEK-CDN-QUIC-OSSH'
]));
const INPROXY_PREFIX = 'INPROXY-WEBRTC-';

function usesRefraction(protocol) {
  return REFRACTION_PROTOCOLS.has(protocol);
}
function usesFrontedMeekCDN(protocol) {
  return FRONTED_MEEK_CDN_PROTOCOLS.has(protocol);
}
function isInproxyCompatible(protocol) {
  return !usesRefraction(protocol) && !usesFrontedMeekCDN(protocol);
}
// The full upstream in-proxy protocol set, derived the same way the upstream
// core derives it.
function upstreamInproxyProtocols() {
  return TUNNEL_PROTOCOLS.filter(isInproxyCompatible).map(p => INPROXY_PREFIX + p);
}

function isHex(text) {
  return typeof text === 'string' && text.length > 0 && text.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(text);
}

// Decodes one line of the server list into its four prefix fields and the
// decoded server entry.
function decodeServerEntry(line) {
  const text = String(line || '').trim();
  if (!text) return null;
  if (!isHex(text)) throw new Error('قالب خط فهرست سرورها نامعتبر است.');
  const decoded = Buffer.from(text, 'hex').toString('utf8');
  const separator = decoded.indexOf('{');
  if (separator < 0) throw new Error('خط فهرست سرورها فاقد ورودی JSON است.');
  const prefix = decoded.slice(0, separator).trim();
  const fields = prefix ? prefix.split(/\s+/) : [];
  if (fields.length !== 4) throw new Error('پیشوند چهارخانهٔ ورودی سرور ناقص است.');
  let entry;
  try {
    entry = JSON.parse(decoded.slice(separator));
  } catch {
    throw new Error('ورودی JSON سرور خوانده نشد.');
  }
  return {
    ipAddress: fields[0],
    webServerPort: fields[1],
    webServerSecret: fields[2],
    webServerCertificate: fields[3],
    entry
  };
}

// Parses the whole `server_list.dat` file.
function parseServerList(text) {
  const lines = String(text || '').split(/\r?\n/);
  const records = [];
  let index = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    index += 1;
    try {
      const record = decodeServerEntry(line);
      if (record) records.push(record);
    } catch (e) {
      throw new Error(`خط ${index} فهرست سرورها: ${e.message}`);
    }
  }
  return records;
}

function readServerList(file) {
  return parseServerList(fs.readFileSync(file, 'utf8'));
}

// The capability of a server entry, with the legacy "PASSTHROUGH" markers
// removed, the same way the upstream core compares capabilities.
function normalizeCapabilities(capabilities) {
  const out = new Set();
  for (const raw of capabilities || []) {
    if (typeof raw !== 'string') continue;
    out.add(raw.replace(/-PASSTHROUGH-v2/g, '').replace(/-PASSTHROUGH/g, ''));
  }
  return out;
}

// The in-proxy protocols a server entry advertises, with the number of
// servers that offer each of them.
function inproxySupport(records) {
  const support = new Map();
  let capable = 0;
  for (const record of records) {
    const capabilities = normalizeCapabilities(record.entry && record.entry.capabilities);
    const offered = [...capabilities].filter(c => c.startsWith(INPROXY_PREFIX));
    if (!offered.length) continue;
    capable += 1;
    for (const protocol of offered) support.set(protocol, (support.get(protocol) || 0) + 1);
  }
  return { capable, support };
}

// Compares a manual protocol list with what the bundled server list offers
// and with the upstream in-proxy protocol set.
function compareProtocols(records, manual) {
  const { capable, support } = inproxySupport(records);
  const bundled = [...support.keys()].sort();
  const upstream = upstreamInproxyProtocols();
  const listed = Array.isArray(manual) ? [...manual] : [];
  const missingUpstream = upstream.filter(p => !listed.includes(p));
  const notInUpstream = listed.filter(p => !upstream.includes(p));
  const unsupported = listed.filter(p => !support.has(p));
  const unused = bundled.filter(p => !listed.includes(p));
  return { capable, bundled, upstream, listed, missingUpstream, notInUpstream, unsupported, unused };
}

module.exports = {
  TUNNEL_PROTOCOLS,
  INPROXY_PREFIX,
  upstreamInproxyProtocols,
  isInproxyCompatible,
  usesRefraction,
  usesFrontedMeekCDN,
  decodeServerEntry,
  parseServerList,
  readServerList,
  normalizeCapabilities,
  inproxySupport,
  compareProtocols
};
