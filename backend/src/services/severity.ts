/**
 * severity.ts
 *
 * Risk classification for honey-file access events. Every alert is
 * assigned one of four levels — low / medium / high / critical — by
 * combining network reputation, geographic signals, and access history.
 *
 * Inputs:
 *   • geo         — output of ip-api.com + our threat enrichment
 *   • history     — countries and IPs seen for this token so far
 *   • fingerprint — browser fingerprint hints (canvas, timezone mismatch)
 *
 * The scoring is deterministic and explainable: the same inputs always
 * produce the same level, and each alert carries a `reasons[]` list that
 * describes *why* it landed at the chosen level. That explanation is
 * surfaced in the UI and in the email/PDF report.
 */

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface SeverityInput {
  country?: string | null;
  isVPN?: boolean;
  isProxy?: boolean;
  isHosting?: boolean;
  isTor?: boolean;
  threatIntel?: string[] | null;

  // Context about this token's previous accesses
  firstCountry?: string | null;
  distinctCountriesSoFar?: number;
  alertCountSoFar?: number;

  // Fingerprint signals
  timezoneMismatch?: boolean;
  userAgentMissing?: boolean;
}

export interface SeverityResult {
  level: RiskLevel;
  score: number; // 0-100
  reasons: string[];
}

/**
 * Compute severity from the signals above.
 *
 * Scoring rubric (additive, capped at 100):
 *   Tor exit node ........................... +60  (always critical)
 *   3+ distinct countries for this token .... +50  (active exfiltration)
 *   Known VPN or proxy ...................... +25
 *   Hosting / datacenter IP (bot or scanner)  +20
 *   Country change vs first access .......... +25
 *   Timezone mismatch (browser vs IP) ........ +10
 *   Missing / suspicious user agent .......... +10
 *   Threat-intel tag (vpn_service, proxy…) ... +15 per tag
 *   Internal network (RFC1918) ................-40 (baseline low)
 *
 * Thresholds:
 *   score <= 15 → low
 *   score <= 40 → medium
 *   score <= 70 → high
 *   score >  70 → critical
 */
export function scoreSeverity(input: SeverityInput): SeverityResult {
  const reasons: string[] = [];
  let score = 20; // baseline: an unknown attacker outside our network

  if (input.country === 'Internal Network') {
    score -= 40;
    reasons.push('Access from internal RFC1918 address');
  }

  if (input.isTor) {
    score += 60;
    reasons.push('IP is a known Tor exit node');
  }

  if ((input.distinctCountriesSoFar ?? 0) >= 3) {
    score += 50;
    reasons.push(
      `File accessed from ${input.distinctCountriesSoFar} different countries`
    );
  }

  if (input.isVPN || input.isProxy) {
    score += 25;
    reasons.push('Commercial VPN / open proxy detected');
  }

  if (input.isHosting) {
    score += 20;
    reasons.push('Datacenter / hosting-provider IP (likely bot or scanner)');
  }

  if (
    input.firstCountry &&
    input.country &&
    input.country !== 'Internal Network' &&
    input.firstCountry !== input.country
  ) {
    score += 25;
    reasons.push(
      `Country changed from ${input.firstCountry} to ${input.country} — the file is being moved`
    );
  }

  if (input.timezoneMismatch) {
    score += 10;
    reasons.push('Browser timezone does not match IP geolocation');
  }

  if (input.userAgentMissing) {
    score += 10;
    reasons.push('Request had no User-Agent — likely a scripted fetch');
  }

  for (const tag of input.threatIntel ?? []) {
    if (tag === 'tor') continue; // already counted above
    score += 15;
    reasons.push(`Threat-intel tag: ${tag}`);
  }

  if (reasons.length === 0) {
    reasons.push('No additional risk signals');
  }

  score = Math.max(0, Math.min(100, score));

  let level: RiskLevel;
  if (score <= 15) level = 'low';
  else if (score <= 40) level = 'medium';
  else if (score <= 70) level = 'high';
  else level = 'critical';

  return { level, score, reasons };
}

/** Human-friendly explanation of the rubric, used in the UI/docs. */
export const SEVERITY_RUBRIC = `
Risk is computed from a weighted sum of signals:
  • Tor exit node                            +60  (always critical)
  • 3+ countries seen for this token         +50  (active exfiltration)
  • Country change vs first access           +25
  • Commercial VPN / proxy                   +25
  • Datacenter / hosting IP                  +20
  • Each extra threat-intel tag              +15
  • Browser timezone != IP timezone          +10
  • Missing User-Agent                       +10
  • Internal RFC1918 address                 -40  (baseline low)

Thresholds:   0-15 low · 16-40 medium · 41-70 high · 71-100 critical.
`.trim();
