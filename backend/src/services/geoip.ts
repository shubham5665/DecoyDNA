import axios from 'axios';
import dns from 'dns';

export interface GeoIPResult {
  country: string | null;
  countryCode: string | null;
  region: string | null;
  regionName: string | null;
  city: string | null;
  zip: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string | null;
  isp: string | null;
  org: string | null;
  asn: string | null;
  reverseDns: string | null;
  isVPN: boolean;
  isProxy: boolean;
  isHosting: boolean;
  isTor: boolean;
  threatIntel: Record<string, any> | null;
}

function isPrivateIP(ip: string): boolean {
  if (!ip) return true;
  const c = ip.replace('::ffff:', '').trim();
  if (c === '::1' || c === '127.0.0.1' || c.startsWith('127.')) return true;
  if (c.startsWith('192.168.') || c.startsWith('10.') || c.startsWith('169.254.')) return true;
  if (c.startsWith('fc') || c.startsWith('fd') || c.startsWith('fe80')) return true;
  const p = c.split('.');
  if (p.length === 4 && p[0] === '172') {
    const s = parseInt(p[1], 10);
    if (s >= 16 && s <= 31) return true;
  }
  return false;
}

async function reverseLookup(ip: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      dns.reverse(ip, (err, hosts) => {
        if (err || !hosts || hosts.length === 0) resolve(null);
        else resolve(hosts[0]);
      });
    } catch {
      resolve(null);
    }
  });
}

// Known Tor exit-node ASNs (partial) + datacenter ASNs
const HOSTING_KEYWORDS = [
  'amazon',
  'aws',
  'google cloud',
  'microsoft',
  'azure',
  'digitalocean',
  'linode',
  'ovh',
  'hetzner',
  'vultr',
  'contabo',
  'scaleway',
  'packet',
  'leaseweb',
  'choopa',
  'hurricane',
  'cloudflare',
  'fastly',
  'akamai',
  'tor exit',
  'relay'
];

function computeThreatIntel(
  isp: string | null,
  org: string | null,
  hosting: boolean,
  proxy: boolean
): Record<string, any> {
  const tags: string[] = [];
  if (hosting) tags.push('datacenter');
  if (proxy) tags.push('proxy');
  const blob = `${isp || ''} ${org || ''}`.toLowerCase();
  if (/tor\s*exit|exit\s*node/i.test(blob)) tags.push('tor');
  if (HOSTING_KEYWORDS.some((k) => blob.includes(k))) tags.push('hosting_provider');
  if (/vpn|nord|surfshark|express|protonvpn|mullvad|ipvanish/i.test(blob)) tags.push('vpn_service');
  return { tags, score: Math.min(10, tags.length * 3) };
}

// Per-IP geo cache. The rich HTML fingerprint page fires several beacons
// per open (image, POST data, WebRTC, html landing, html landing pixel) —
// without a cache we'd burn 5+ ip-api.com hits per page open and trip
// the free tier's 45 req/min ceiling, which is why second-and-later
// alerts were coming back with every field as null.
const geoCache = new Map<string, { at: number; result: GeoIPResult }>();
const GEO_TTL_MS = 5 * 60 * 1000;

export async function getGeoIP(ip: string): Promise<GeoIPResult> {
  const cleaned = (ip || '').replace('::ffff:', '').trim();
  const cached = geoCache.get(cleaned);
  if (cached && Date.now() - cached.at < GEO_TTL_MS) return cached.result;

  if (!cleaned || isPrivateIP(cleaned)) {
    const r: GeoIPResult = {
      country: 'Internal Network',
      countryCode: null,
      region: null,
      regionName: null,
      city: 'LAN',
      zip: null,
      latitude: null,
      longitude: null,
      timezone: null,
      isp: 'Local Network',
      org: null,
      asn: null,
      reverseDns: null,
      isVPN: false,
      isProxy: false,
      isHosting: false,
      isTor: false,
      threatIntel: { tags: ['internal'], score: 0 }
    };
    geoCache.set(cleaned, { at: Date.now(), result: r });
    return r;
  }

  let rdns: string | null = null;
  try {
    rdns = await reverseLookup(cleaned);
  } catch {}

  // Primary lookup: ip-api.com (free, supports v4 and v6, 45 req/min limit)
  const tryIpApi = async (): Promise<GeoIPResult | null> => {
    try {
      const url = `http://ip-api.com/json/${cleaned}?fields=status,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,proxy,hosting,mobile`;
      const response = await axios.get(url, { timeout: 3500 });
      const d = response.data;
      if (d.status !== 'success') return null;
      const isHosting = !!d.hosting;
      const isProxy = !!d.proxy;
      const intel = computeThreatIntel(d.isp, d.org, isHosting, isProxy);
      return {
        country: d.country ?? null,
        countryCode: d.countryCode ?? null,
        region: d.region ?? null,
        regionName: d.regionName ?? null,
        city: d.city ?? null,
        zip: d.zip ?? null,
        latitude: typeof d.lat === 'number' ? d.lat : null,
        longitude: typeof d.lon === 'number' ? d.lon : null,
        timezone: d.timezone ?? null,
        isp: d.isp ?? null,
        org: d.org ?? null,
        asn: d.as ?? null,
        reverseDns: rdns,
        isVPN: isProxy,
        isProxy,
        isHosting,
        isTor: intel.tags.includes('tor'),
        threatIntel: intel
      };
    } catch {
      return null;
    }
  };

  // Fallback: ipwho.is (free, no rate limit visible, supports v4+v6).
  // We hit this whenever ip-api returns null — usually rate-limited or
  // a transient timeout — so the dashboard never has to show empty geo
  // fields just because the rich-fingerprint landing fired five beacons
  // for the same open.
  const tryIpwho = async (): Promise<GeoIPResult | null> => {
    try {
      const url = `https://ipwho.is/${cleaned}`;
      const response = await axios.get(url, { timeout: 3500 });
      const d = response.data;
      if (!d || d.success === false) return null;
      const isp = d.connection?.isp ?? null;
      const org = d.connection?.org ?? null;
      const asn = d.connection?.asn ? `AS${d.connection.asn} ${d.connection.org || ''}`.trim() : null;
      const intel = computeThreatIntel(isp, org, false, false);
      return {
        country: d.country ?? null,
        countryCode: d.country_code ?? null,
        region: d.region_code ?? null,
        regionName: d.region ?? null,
        city: d.city ?? null,
        zip: d.postal ?? null,
        latitude: typeof d.latitude === 'number' ? d.latitude : null,
        longitude: typeof d.longitude === 'number' ? d.longitude : null,
        timezone: d.timezone?.id ?? null,
        isp,
        org,
        asn,
        reverseDns: rdns,
        isVPN: false,
        isProxy: false,
        isHosting: false,
        isTor: intel.tags.includes('tor'),
        threatIntel: intel
      };
    } catch {
      return null;
    }
  };

  const result =
    (await tryIpApi()) ||
    (await tryIpwho()) || {
      country: null, countryCode: null, region: null, regionName: null, city: null, zip: null,
      latitude: null, longitude: null, timezone: null, isp: null, org: null, asn: null,
      reverseDns: rdns, isVPN: false, isProxy: false, isHosting: false, isTor: false,
      threatIntel: null
    };

  // Only cache successful lookups; an empty result might be a transient
  // miss we want to retry on the next hit.
  if (result.country) geoCache.set(cleaned, { at: Date.now(), result });
  return result;
}
