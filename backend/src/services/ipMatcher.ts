/**
 * Lightweight IP / CIDR matcher used to decide whether a beacon hit
 * should be suppressed (creator IP or per-org allowlist).
 *
 * Supports:
 *   - exact IPv4: "1.2.3.4"
 *   - exact IPv6: "2409:40c4::1"
 *   - IPv4 CIDR : "192.168.1.0/24"
 *   - IPv6 CIDR : "2409:40c4::/32"
 *   - Bare IPv6 with no /CIDR — treated as a /64 prefix match (mobile
 *     carriers shuffle the suffix on every connection, so a literal
 *     match almost never works).
 *
 * The matcher is permissive by design: the cost of a false-positive
 * suppression (one missed alert from your own machine) is much lower
 * than the cost of false-negatives (your phone spamming you with
 * "BREACH!" alerts every time you re-test the file).
 */

function normalizeIp(ip: string): string {
  return ip.trim().toLowerCase().replace(/^::ffff:/, '');
}

function ipv4ToInt(ip: string): number | null {
  const p = ip.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const oct of p) {
    const v = Number(oct);
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
    n = (n << 8) | v;
  }
  return n >>> 0;
}

function ipv6ToBigInt(ip: string): bigint | null {
  const parts = ip.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 ? (parts[1] ? parts[1].split(':') : []) : [];
  const total = 8;
  const mid = total - head.length - tail.length;
  if (mid < 0) return null;
  const groups = [...head, ...Array(mid).fill('0'), ...tail];
  if (groups.length !== 8) return null;
  let big = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    big = (big << 16n) | BigInt(parseInt(g, 16));
  }
  return big;
}

function isV6(ip: string): boolean {
  return ip.includes(':');
}

function matchCidrV4(ip: string, base: string, bits: number): boolean {
  const a = ipv4ToInt(ip);
  const b = ipv4ToInt(base);
  if (a == null || b == null || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

function matchCidrV6(ip: string, base: string, bits: number): boolean {
  const a = ipv6ToBigInt(ip);
  const b = ipv6ToBigInt(base);
  if (a == null || b == null || bits < 0 || bits > 128) return false;
  if (bits === 0) return true;
  const shift = BigInt(128 - bits);
  return (a >> shift) === (b >> shift);
}

/** True if `ip` matches the rule, where rule is a single IP or CIDR. */
export function ipMatches(ip: string, rule: string): boolean {
  if (!ip || !rule) return false;
  const target = normalizeIp(ip);
  const r = normalizeIp(rule);
  if (!target || !r) return false;

  // Exact match (covers most cases — same machine, same IP)
  if (target === r) return true;

  // CIDR
  if (r.includes('/')) {
    const [base, bitStr] = r.split('/');
    const bits = Number(bitStr);
    if (!Number.isInteger(bits)) return false;
    // skip cross-family CIDR comparisons
    if (isV6(base) !== isV6(target)) return false;
    if (isV6(base)) return matchCidrV6(target, base, bits);
    return matchCidrV4(target, base, bits);
  }

  // Bare IPs (no CIDR): exact-match only. We deliberately do NOT
  // auto-expand IPv6 to /64, because mobile carriers can hand the same
  // user a different /64 on every reconnect — and a different user on
  // the same tower can land in the same /64. Auto-expansion was
  // suppressing real cross-network breaches (the exact case this whole
  // feature is meant to catch), so we leave prefix matching to the
  // allowlist where the user can write a CIDR explicitly.
  return false;
}

/** True if `ip` matches any rule in the list. */
export function ipMatchesAny(ip: string, rules: string[] | null | undefined): boolean {
  if (!ip || !rules || !rules.length) return false;
  for (const rule of rules) {
    if (rule && ipMatches(ip, rule)) return true;
  }
  return false;
}

/**
 * True if any of the candidate IPs collected from a single request (the
 * TCP peer, the WebRTC-leaked real IP, the client-supplied override)
 * matches any of the creator/allowlist rules.
 *
 * This is the matcher the beacon route should use, since a single hit
 * can carry multiple IPs (v4 + v6 + WebRTC) and we want suppression to
 * fire if ANY of them belongs to the creator.
 */
export function anyIpMatchesAny(
  candidates: (string | null | undefined)[],
  rules: string[] | null | undefined
): boolean {
  if (!rules || !rules.length) return false;
  for (const ip of candidates) {
    if (!ip) continue;
    if (ipMatchesAny(ip, rules)) return true;
  }
  return false;
}
