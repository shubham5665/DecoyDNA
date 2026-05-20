/**
 * reportGenerator.ts
 *
 * Generates the per-token "Breach Incident Report" PDF that analysts
 * download from the dashboard. The renderer is built on pdf-lib using
 * the standard 14 fonts only (Helvetica + Courier), so it has no
 * external font dependencies and runs in any Node environment.
 *
 * The visual language is intentionally modern: a dark cover band, a
 * coloured risk gauge, KPI tiles, a vertical timeline rail, and a
 * compact threat-indicator grid. Output is ASCII-only (WinAnsi) so
 * unicode is sanitised before drawing.
 */

import { PDFDocument, StandardFonts, rgb, PDFPage, PDFFont, RGB } from 'pdf-lib';

interface Alert {
  alertSequence: number;
  triggeredAt: Date | string;
  ipAddress: string;
  country: string | null;
  countryCode: string | null;
  city: string | null;
  region: string | null;
  regionName: string | null;
  isp: string | null;
  org: string | null;
  asn: string | null;
  reverseDns: string | null;
  isVPN: boolean;
  isProxy: boolean;
  isHosting: boolean;
  isTor: boolean;
  riskLevel: string;
  riskScore?: number | null;
  riskReasons?: string[] | null;
  browser: string | null;
  os: string | null;
  deviceType: string | null;
  deviceVendor?: string | null;
  deviceModel?: string | null;
  webviewApp?: string | null;
  botKind?: string | null;
  webrtcRealIP: string | null;
  beaconMethod: string | null;
  timezoneMismatch: boolean;
  canvasHash: string | null;
  webglVendor: string | null;
  webglRenderer: string | null;
  fonts: any;
  screenInfo: any;
  connectionType: string | null;
}

interface ReportData {
  orgName: string;
  token: {
    name: string;
    fileType: string;
    deployedAt: Date | string;
    deployedBy: string | null;
    deployedDept: string | null;
    deployedTo: string | null;
    description: string | null;
    triggerCount: number;
  };
  alerts: Alert[];
}

// ----------------------------------------------------------------------------
// palette
// ----------------------------------------------------------------------------
const C = {
  ink: rgb(0.09, 0.11, 0.16),
  ink2: rgb(0.28, 0.32, 0.4),
  mute: rgb(0.5, 0.55, 0.62),
  hair: rgb(0.86, 0.88, 0.92),
  card: rgb(0.97, 0.98, 0.99),
  brandDark: rgb(0.05, 0.09, 0.18),
  brand: rgb(0.16, 0.32, 0.78),
  accent: rgb(0.0, 0.78, 0.83),
  white: rgb(1, 1, 1),
  low: rgb(0.13, 0.6, 0.4),
  medium: rgb(0.85, 0.55, 0.1),
  high: rgb(0.86, 0.31, 0.18),
  critical: rgb(0.55, 0.08, 0.13)
};

function clean(s: string): string {
  if (s == null) return '';
  return String(s)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2026]/g, '...')
    .replace(/[^\x20-\x7E\n]/g, '');
}

function riskMeta(l: string): { label: string; color: RGB; rank: number } {
  switch ((l || '').toLowerCase()) {
    case 'critical': return { label: 'CRITICAL', color: C.critical, rank: 3 };
    case 'high':     return { label: 'HIGH',     color: C.high,     rank: 2 };
    case 'medium':   return { label: 'MEDIUM',   color: C.medium,   rank: 1 };
    default:         return { label: 'LOW',      color: C.low,      rank: 0 };
  }
}

function fmt(d: Date | string): string {
  const date = new Date(d);
  return date.toLocaleString('en-US', {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  });
}

// ----------------------------------------------------------------------------
// drawing context
// ----------------------------------------------------------------------------
interface DrawCtx {
  pdf: PDFDocument;
  page: PDFPage;
  y: number;
  width: number;
  height: number;
  pageNum: number;
  regular: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
  orgName: string;
  tokenName: string;
}

const MARGIN_X = 50;
const MARGIN_TOP = 60;
const MARGIN_BOTTOM = 60;

function drawPageChrome(ctx: DrawCtx) {
  // top brand strip
  ctx.page.drawRectangle({
    x: 0, y: ctx.height - 24, width: ctx.width, height: 24, color: C.brandDark
  });
  ctx.page.drawText('DECOYDNA  /  Breach Incident Report', {
    x: MARGIN_X, y: ctx.height - 16,
    size: 8, font: ctx.bold, color: C.accent
  });
  ctx.page.drawText(clean(ctx.tokenName), {
    x: ctx.width - MARGIN_X - ctx.regular.widthOfTextAtSize(clean(ctx.tokenName), 8),
    y: ctx.height - 16, size: 8, font: ctx.regular, color: C.white
  });
  // footer
  const footerY = 30;
  ctx.page.drawLine({
    start: { x: MARGIN_X, y: footerY + 14 },
    end:   { x: ctx.width - MARGIN_X, y: footerY + 14 },
    thickness: 0.5, color: C.hair
  });
  ctx.page.drawText(clean(ctx.orgName), {
    x: MARGIN_X, y: footerY, size: 8, font: ctx.regular, color: C.mute
  });
  const pgLabel = `Page ${ctx.pageNum}`;
  ctx.page.drawText(pgLabel, {
    x: ctx.width - MARGIN_X - ctx.regular.widthOfTextAtSize(pgLabel, 8),
    y: footerY, size: 8, font: ctx.regular, color: C.mute
  });
}

function newPage(ctx: DrawCtx): DrawCtx {
  const page = ctx.pdf.addPage([612, 792]);
  ctx.page = page;
  ctx.pageNum += 1;
  const { width, height } = page.getSize();
  ctx.width = width;
  ctx.height = height;
  ctx.y = height - MARGIN_TOP - 20;
  drawPageChrome(ctx);
  return ctx;
}

function ensureSpace(ctx: DrawCtx, needed: number) {
  if (ctx.y - needed < MARGIN_BOTTOM + 20) newPage(ctx);
}

// ----------------------------------------------------------------------------
// text helpers
// ----------------------------------------------------------------------------
function widthOf(font: PDFFont, text: string, size: number): number {
  return font.widthOfTextAtSize(clean(text), size);
}

function wrapWidth(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const words = clean(text).split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? cur + ' ' + w : w;
    if (widthOf(font, cand, size) > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = cand;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawPara(
  ctx: DrawCtx,
  text: string,
  opts: { x?: number; size?: number; lineGap?: number; color?: RGB; font?: PDFFont; maxW?: number } = {}
) {
  const x = opts.x ?? MARGIN_X;
  const size = opts.size ?? 10;
  const font = opts.font ?? ctx.regular;
  const color = opts.color ?? C.ink;
  const maxW = opts.maxW ?? (ctx.width - x - MARGIN_X);
  const lh = size + (opts.lineGap ?? 4);
  const lines = wrapWidth(text, font, size, maxW);
  for (const ln of lines) {
    ensureSpace(ctx, lh + 2);
    ctx.page.drawText(clean(ln), { x, y: ctx.y, size, font, color });
    ctx.y -= lh;
  }
}

function drawSectionHeader(ctx: DrawCtx, label: string) {
  ensureSpace(ctx, 36);
  ctx.y -= 6;
  // accent square
  ctx.page.drawRectangle({
    x: MARGIN_X, y: ctx.y - 2, width: 4, height: 14, color: C.brand
  });
  ctx.page.drawText(clean(label.toUpperCase()), {
    x: MARGIN_X + 12, y: ctx.y, size: 12, font: ctx.bold, color: C.brandDark
  });
  ctx.y -= 18;
  ctx.page.drawLine({
    start: { x: MARGIN_X, y: ctx.y },
    end:   { x: ctx.width - MARGIN_X, y: ctx.y },
    thickness: 0.5, color: C.hair
  });
  ctx.y -= 12;
}

function drawKV(ctx: DrawCtx, label: string, value: string, opts: { col?: 0 | 1 } = {}) {
  const colW = (ctx.width - MARGIN_X * 2 - 16) / 2;
  const x = MARGIN_X + (opts.col === 1 ? colW + 16 : 0);
  ensureSpace(ctx, 16);
  ctx.page.drawText(clean(label.toUpperCase()), {
    x, y: ctx.y + 12, size: 7, font: ctx.bold, color: C.mute
  });
  const v = clean(value || '-');
  const lines = wrapWidth(v, ctx.regular, 9.5, colW);
  ctx.page.drawText(lines[0], { x, y: ctx.y, size: 9.5, font: ctx.regular, color: C.ink });
  // (we keep KV single-line; long values get truncated visually — rare for our fields)
  ctx.y -= 22;
}

// Two-column KV: caller passes pairs; we draw row by row.
function drawKVGrid(ctx: DrawCtx, pairs: [string, string][]) {
  const colW = (ctx.width - MARGIN_X * 2 - 16) / 2;
  for (let i = 0; i < pairs.length; i += 2) {
    ensureSpace(ctx, 26);
    const yStart = ctx.y;
    const draw = (px: number, lbl: string, val: string) => {
      ctx.page.drawText(clean(lbl.toUpperCase()), {
        x: px, y: yStart + 11, size: 7, font: ctx.bold, color: C.mute
      });
      const lines = wrapWidth(val || '-', ctx.regular, 9.5, colW);
      ctx.page.drawText(lines[0] || '-', {
        x: px, y: yStart, size: 9.5, font: ctx.regular, color: C.ink
      });
    };
    draw(MARGIN_X, pairs[i][0], pairs[i][1]);
    if (pairs[i + 1]) draw(MARGIN_X + colW + 16, pairs[i + 1][0], pairs[i + 1][1]);
    ctx.y -= 26;
  }
}

// ----------------------------------------------------------------------------
// risk gauge — horizontal bar (0-100) tinted by level
// ----------------------------------------------------------------------------
function drawRiskGauge(ctx: DrawCtx, score: number, level: string) {
  ensureSpace(ctx, 56);
  const x = MARGIN_X;
  const w = ctx.width - MARGIN_X * 2;
  const r = riskMeta(level);

  // label row
  ctx.page.drawText('OVERALL THREAT LEVEL', {
    x, y: ctx.y, size: 8, font: ctx.bold, color: C.mute
  });
  ctx.page.drawText(`${score}/100`, {
    x: x + w - widthOf(ctx.bold, `${score}/100`, 9),
    y: ctx.y, size: 9, font: ctx.bold, color: C.ink2
  });
  ctx.y -= 16;

  // big level word
  ctx.page.drawText(r.label, {
    x, y: ctx.y, size: 22, font: ctx.bold, color: r.color
  });
  ctx.y -= 14;

  // gauge track
  const trackY = ctx.y - 4;
  ctx.page.drawRectangle({ x, y: trackY, width: w, height: 8, color: C.hair });
  // filled portion
  const fillW = Math.max(4, (Math.min(100, Math.max(0, score)) / 100) * w);
  ctx.page.drawRectangle({ x, y: trackY, width: fillW, height: 8, color: r.color });
  // tick marks at 15 / 40 / 70 thresholds
  [15, 40, 70].forEach((t) => {
    const tx = x + (t / 100) * w;
    ctx.page.drawLine({
      start: { x: tx, y: trackY - 3 }, end: { x: tx, y: trackY + 11 },
      thickness: 0.5, color: C.mute
    });
  });
  ctx.y -= 18;
  // scale labels
  const labels = [['low', 0], ['med', 15], ['high', 40], ['crit', 70]] as const;
  labels.forEach(([lbl, t]) => {
    ctx.page.drawText(lbl, {
      x: x + (t / 100) * w, y: ctx.y, size: 7, font: ctx.regular, color: C.mute
    });
  });
  ctx.y -= 12;
}

// ----------------------------------------------------------------------------
// KPI tiles — small rectangular cards in a row of 4
// ----------------------------------------------------------------------------
function drawKpiRow(ctx: DrawCtx, kpis: { label: string; value: string; color?: RGB }[]) {
  ensureSpace(ctx, 60);
  const gap = 10;
  const total = ctx.width - MARGIN_X * 2;
  const tileW = (total - gap * (kpis.length - 1)) / kpis.length;
  const tileH = 50;
  const yTop = ctx.y;
  kpis.forEach((k, i) => {
    const x = MARGIN_X + i * (tileW + gap);
    ctx.page.drawRectangle({
      x, y: yTop - tileH, width: tileW, height: tileH, color: C.card
    });
    ctx.page.drawRectangle({
      x, y: yTop - tileH, width: 3, height: tileH, color: k.color ?? C.brand
    });
    ctx.page.drawText(clean(k.label.toUpperCase()), {
      x: x + 10, y: yTop - 14, size: 7, font: ctx.bold, color: C.mute
    });
    ctx.page.drawText(clean(k.value), {
      x: x + 10, y: yTop - 38, size: 18, font: ctx.bold, color: C.ink
    });
  });
  ctx.y = yTop - tileH - 10;
}

// ----------------------------------------------------------------------------
// Pill / chip
// ----------------------------------------------------------------------------
function drawChip(ctx: DrawCtx, x: number, y: number, label: string, color: RGB): number {
  const padX = 6;
  const w = widthOf(ctx.bold, label, 7.5) + padX * 2;
  ctx.page.drawRectangle({ x, y: y - 2, width: w, height: 12, color });
  ctx.page.drawText(clean(label), {
    x: x + padX, y: y + 1, size: 7.5, font: ctx.bold, color: C.white
  });
  return w;
}

// ----------------------------------------------------------------------------
// summary / actions
// ----------------------------------------------------------------------------
function buildSummary(data: ReportData): string {
  const a = data.alerts;
  if (a.length === 0) {
    return `The honey file "${data.token.name}" was deployed on ${fmt(
      data.token.deployedAt
    )} in the ${data.token.deployedDept || 'assigned'} area. As of this report, the file has not been accessed. The decoy is armed and waiting.`;
  }
  const first = a[0];
  const last = a[a.length - 1];
  const countries = Array.from(
    new Set(a.map((x) => x.country).filter((c) => c && c !== 'Internal Network'))
  ) as string[];
  const vpnCount = a.filter((x) => x.isVPN || x.isProxy).length;
  const torCount = a.filter((x) => x.isTor).length;
  const hostingCount = a.filter((x) => x.isHosting).length;
  const webviewCount = a.filter((x) => x.webviewApp).length;
  const botCount = a.filter((x) => x.botKind).length;

  const parts: string[] = [];
  parts.push(
    `The honey file "${data.token.name}" (${data.token.fileType}) was deployed on ${fmt(
      data.token.deployedAt
    )} by ${data.token.deployedBy || 'an administrator'} in the ${
      data.token.deployedDept || 'assigned'
    } area${data.token.deployedTo ? ` (${data.token.deployedTo})` : ''}.`
  );
  parts.push(
    `It has been accessed ${a.length} time${a.length > 1 ? 's' : ''}. The first access occurred on ${fmt(
      first.triggeredAt
    )} from ${first.city || 'an unknown city'}${
      first.country ? ', ' + first.country : ''
    }. The most recent access was on ${fmt(last.triggeredAt)} from ${
      last.city || 'an unknown city'
    }${last.country ? ', ' + last.country : ''}.`
  );
  if (countries.length > 1) {
    parts.push(
      `Access has been observed from ${countries.length} different countries (${countries.join(
        ', '
      )}), which strongly suggests the file has been exfiltrated from its original location and is being opened in uncontrolled environments.`
    );
  }
  if (vpnCount > 0) {
    parts.push(
      `In ${vpnCount} of those accesses, the attacker was using a VPN or anonymising proxy to mask their true identity.`
    );
  }
  if (torCount > 0) {
    parts.push(
      `${torCount} access${torCount > 1 ? 'es were' : ' was'} from the Tor anonymity network - a strong indicator of deliberate evasion.`
    );
  }
  if (hostingCount > 0) {
    parts.push(
      `${hostingCount} access${hostingCount > 1 ? 'es came' : ' came'} from a datacenter / hosting provider rather than a residential ISP, which is consistent with automated scanners or attacker infrastructure rather than a legitimate employee.`
    );
  }
  if (webviewCount > 0) {
    parts.push(
      `${webviewCount} of the accesses came from in-app webviews (e.g. WhatsApp, Telegram, Slack), which means the file was shared and opened inside a messaging application.`
    );
  }
  if (botCount > 0) {
    parts.push(
      `${botCount} access${botCount > 1 ? 'es were' : ' was'} flagged as bot / scripted-client traffic rather than a real user.`
    );
  }
  const topRisk = a.reduce((m, x) =>
    riskMeta(x.riskLevel).rank > riskMeta(m).rank ? x.riskLevel : m, 'low');
  parts.push(
    `Overall threat assessment: ${topRisk.toUpperCase()}. ${
      topRisk === 'critical' || topRisk === 'high'
        ? 'Immediate investigation is recommended.'
        : 'Continue monitoring for further activity.'
    }`
  );
  return parts.join(' ');
}

function buildActions(data: ReportData): string[] {
  const a = data.alerts;
  const actions: string[] = [];
  if (a.length === 0) {
    actions.push('No action required yet. Keep monitoring the dashboard.');
    return actions;
  }
  actions.push(
    `Audit the original location where "${data.token.name}" was stored (${data.token.deployedTo || 'deployed location'}). Any system or account with access to that location should be treated as potentially compromised.`
  );
  actions.push(
    `Review recent authentication logs and file-access logs for the ${data.token.deployedDept || 'affected'} team, focusing on the 48 hours before the first trigger on ${fmt(a[0].triggeredAt)}.`
  );
  const external = a.some((x) => x.country && x.country !== 'Internal Network');
  if (external) {
    actions.push(
      'The file has been opened from outside your internal network. Assume data exfiltration has occurred and initiate your incident-response plan.'
    );
  }
  if (a.some((x) => x.isVPN || x.isProxy || x.isTor)) {
    actions.push(
      'The attacker is using anonymising infrastructure (VPN / Proxy / Tor). Traditional IP blocking will be of limited use; focus on identifying the internal access pathway instead.'
    );
  }
  if (a.some((x) => x.webrtcRealIP)) {
    actions.push(
      "WebRTC exposure captured the attacker's real IP despite their VPN usage. Check the Alerts page for the unmasked address and share it with your threat-intelligence team."
    );
  }
  if (a.some((x) => x.botKind)) {
    actions.push(
      'Some accesses were scripted bots rather than real humans. Verify whether this is benign link-preview traffic (Slack, WhatsApp) or active reconnaissance.'
    );
  }
  actions.push(
    'If this access was authorised (e.g. an internal penetration test), mark the token inactive so it stops generating alerts.'
  );
  return actions;
}

// ----------------------------------------------------------------------------
// renderer
// ----------------------------------------------------------------------------
export async function generateIncidentReport(data: ReportData): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Incident Report - ${data.token.name}`);
  pdf.setAuthor('DecoyDNA');
  pdf.setSubject('Honey-file breach incident report');

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold    = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono    = await pdf.embedFont(StandardFonts.Courier);

  const page = pdf.addPage([612, 792]);
  const { width, height } = page.getSize();
  const ctx: DrawCtx = {
    pdf, page, y: 0, width, height, pageNum: 1,
    regular, bold, mono,
    orgName: data.orgName,
    tokenName: data.token.name
  };
  drawPageChrome(ctx);

  // ====================================================================
  // COVER BAND  — large dark hero with title + meta
  // ====================================================================
  const heroH = 200;
  ctx.page.drawRectangle({
    x: 0, y: height - 24 - heroH, width, height: heroH, color: C.brandDark
  });
  // accent bar
  ctx.page.drawRectangle({
    x: 0, y: height - 24 - heroH, width: 6, height: heroH, color: C.accent
  });

  ctx.page.drawText('CONFIDENTIAL  /  INCIDENT REPORT', {
    x: MARGIN_X, y: height - 60, size: 9, font: bold, color: C.accent
  });
  ctx.page.drawText('Breach Detection Report', {
    x: MARGIN_X, y: height - 96, size: 28, font: bold, color: C.white
  });
  ctx.page.drawText(clean(data.token.name), {
    x: MARGIN_X, y: height - 124, size: 14, font: regular, color: rgb(0.85, 0.9, 0.95)
  });

  // meta row inside hero
  const metaY = height - 168;
  const drawHeroMeta = (mx: number, lbl: string, val: string) => {
    ctx.page.drawText(lbl.toUpperCase(), {
      x: mx, y: metaY + 14, size: 7, font: bold, color: rgb(0.5, 0.75, 0.85)
    });
    ctx.page.drawText(clean(val), {
      x: mx, y: metaY, size: 10, font: regular, color: C.white
    });
  };
  drawHeroMeta(MARGIN_X, 'Organization', data.orgName);
  drawHeroMeta(MARGIN_X + 180, 'Generated', fmt(new Date()));
  drawHeroMeta(MARGIN_X + 340, 'Total Events', String(data.alerts.length));

  ctx.y = height - 24 - heroH - 30;

  // ====================================================================
  // RISK GAUGE
  // ====================================================================
  const topRisk = data.alerts.length === 0
    ? 'low'
    : data.alerts.reduce((m, x) =>
        riskMeta(x.riskLevel).rank > riskMeta(m).rank ? x.riskLevel : m, 'low');
  const topScore = data.alerts.length === 0
    ? 0
    : Math.max(...data.alerts.map((a) => a.riskScore ?? 0));
  drawRiskGauge(ctx, topScore, topRisk);

  // ====================================================================
  // KPI ROW
  // ====================================================================
  const distinctCountries = new Set(
    data.alerts.map((a) => a.country).filter((c) => c && c !== 'Internal Network')
  ).size;
  const distinctDevices = new Set(
    data.alerts.map((a) => `${a.os || ''}|${a.browser || ''}`)
  ).size;
  const totalVPN = data.alerts.filter((a) => a.isVPN || a.isProxy || a.isTor).length;

  drawKpiRow(ctx, [
    { label: 'Access Events',  value: String(data.alerts.length), color: C.brand },
    { label: 'Countries',      value: String(distinctCountries),  color: C.accent },
    { label: 'Distinct Devices', value: String(distinctDevices),  color: C.medium },
    { label: 'Anonymized',     value: String(totalVPN),           color: C.high }
  ]);

  // ====================================================================
  // EXECUTIVE SUMMARY
  // ====================================================================
  drawSectionHeader(ctx, 'Executive Summary');
  drawPara(ctx, buildSummary(data), { size: 10, lineGap: 5, color: C.ink });
  ctx.y -= 4;

  // ====================================================================
  // FILE DETAILS
  // ====================================================================
  drawSectionHeader(ctx, 'Honey File Details');
  drawKVGrid(ctx, [
    ['File name',   data.token.name],
    ['File type',   data.token.fileType],
    ['Deployed at', fmt(data.token.deployedAt)],
    ['Deployed by', data.token.deployedBy || '-'],
    ['Department',  data.token.deployedDept || '-'],
    ['Location',    data.token.deployedTo || '-']
  ]);
  if (data.token.description) {
    drawPara(ctx, `Notes: ${data.token.description}`, { size: 9, color: C.ink2, lineGap: 3 });
  }

  // ====================================================================
  // ACCESS TIMELINE — vertical rail with dots
  // ====================================================================
  drawSectionHeader(ctx, 'Access Timeline');
  if (data.alerts.length === 0) {
    drawPara(ctx, 'No access events recorded yet. The honey file is armed and monitoring.', {
      size: 10, color: C.mute
    });
  } else {
    const railX = MARGIN_X + 8;
    data.alerts.forEach((a, idx) => {
      ensureSpace(ctx, 86);
      const cardTop = ctx.y;
      const r = riskMeta(a.riskLevel);

      // rail line
      ctx.page.drawLine({
        start: { x: railX, y: cardTop - 4 },
        end:   { x: railX, y: cardTop - 78 },
        thickness: 1, color: C.hair
      });
      // dot
      ctx.page.drawCircle({
        x: railX, y: cardTop - 6, size: 4.5, color: r.color
      });

      // header line: index + timestamp
      ctx.page.drawText(`#${idx + 1}`, {
        x: railX + 14, y: cardTop - 8, size: 9, font: bold, color: C.mute
      });
      ctx.page.drawText(clean(fmt(a.triggeredAt)), {
        x: railX + 36, y: cardTop - 8, size: 10, font: bold, color: C.ink
      });

      // chips on right side
      let chipX = ctx.width - MARGIN_X;
      const chips: { label: string; color: RGB }[] = [{ label: r.label, color: r.color }];
      if (a.isTor)                    chips.push({ label: 'TOR', color: C.critical });
      else if (a.isVPN || a.isProxy)  chips.push({ label: 'VPN', color: C.high });
      if (a.isHosting)                chips.push({ label: 'DC',  color: C.medium });
      if (a.botKind)                  chips.push({ label: 'BOT', color: C.ink2 });
      if (a.webviewApp)               chips.push({ label: 'WEBVIEW', color: C.brand });
      // draw right-to-left
      for (let i = chips.length - 1; i >= 0; i--) {
        const cw = widthOf(bold, chips[i].label, 7.5) + 12;
        chipX -= cw + 4;
        drawChip(ctx, chipX, cardTop - 8, chips[i].label, chips[i].color);
      }

      // line 2: location + ip
      const line2 = `${a.city || '?'}, ${a.country || '?'}    ${a.ipAddress}`;
      ctx.page.drawText(clean(line2), {
        x: railX + 14, y: cardTop - 24, size: 9, font: regular, color: C.ink2
      });

      // line 3: ISP / ASN
      const line3 = `ISP: ${a.isp || '-'}   ASN: ${a.asn || '-'}`;
      ctx.page.drawText(clean(line3), {
        x: railX + 14, y: cardTop - 38, size: 8.5, font: regular, color: C.mute
      });

      // line 4: browser/os/device
      const dev = a.deviceModel
        ? `${a.deviceVendor || ''} ${a.deviceModel}`.trim()
        : (a.deviceType || '-');
      const line4 = `${a.webviewApp ? a.webviewApp + ' webview' : (a.browser || '-')}  -  ${a.os || '-'}  -  ${dev}`;
      ctx.page.drawText(clean(line4), {
        x: railX + 14, y: cardTop - 52, size: 8.5, font: regular, color: C.mute
      });

      // line 5: top reason if any
      if (a.riskReasons && a.riskReasons.length > 0) {
        const reason = a.riskReasons[0];
        const reasonLines = wrapWidth('Why: ' + reason, regular, 8.5,
          ctx.width - MARGIN_X - (railX + 14));
        ctx.page.drawText(clean(reasonLines[0]), {
          x: railX + 14, y: cardTop - 66, size: 8.5, font: regular, color: r.color
        });
      }
      if (a.webrtcRealIP) {
        ctx.page.drawText(clean(`WebRTC real IP captured: ${a.webrtcRealIP}`), {
          x: railX + 14, y: cardTop - 78, size: 8, font: bold, color: C.critical
        });
      }

      ctx.y = cardTop - 86;
    });
  }

  // ====================================================================
  // THREAT INDICATORS
  // ====================================================================
  if (data.alerts.length > 0) {
    drawSectionHeader(ctx, 'Threat Indicators');
    const totalVPNp = data.alerts.filter((a) => a.isVPN || a.isProxy).length;
    const totalTor = data.alerts.filter((a) => a.isTor).length;
    const totalHosting = data.alerts.filter((a) => a.isHosting).length;
    const totalWebRTC = data.alerts.filter((a) => a.webrtcRealIP).length;
    const distinctASNs = new Set(data.alerts.map((a) => a.asn).filter(Boolean)).size;
    const totalWebview = data.alerts.filter((a) => a.webviewApp).length;
    const totalBot = data.alerts.filter((a) => a.botKind).length;
    const totalTzMis = data.alerts.filter((a) => a.timezoneMismatch).length;

    drawKVGrid(ctx, [
      ['Distinct countries',     String(distinctCountries)],
      ['Distinct networks (ASN)', String(distinctASNs)],
      ['VPN / Proxy hits',       String(totalVPNp)],
      ['Tor exit-node hits',     String(totalTor)],
      ['Datacenter hits',        String(totalHosting)],
      ['WebRTC IP leaks',        String(totalWebRTC)],
      ['In-app webview opens',   String(totalWebview)],
      ['Bot / scripted clients', String(totalBot)],
      ['Timezone mismatches',    String(totalTzMis)],
      ['Distinct devices',       String(distinctDevices)]
    ]);
  }

  // ====================================================================
  // RISK REASONS (aggregated, deduplicated)
  // ====================================================================
  const reasonCounts = new Map<string, number>();
  data.alerts.forEach((a) => {
    (a.riskReasons || []).forEach((r) => {
      reasonCounts.set(r, (reasonCounts.get(r) || 0) + 1);
    });
  });
  if (reasonCounts.size > 0) {
    drawSectionHeader(ctx, 'Why This Was Flagged');
    const sorted = [...reasonCounts.entries()].sort((a, b) => b[1] - a[1]);
    sorted.forEach(([reason, count]) => {
      ensureSpace(ctx, 16);
      // bullet square
      ctx.page.drawRectangle({
        x: MARGIN_X, y: ctx.y + 2, width: 3, height: 8, color: C.brand
      });
      const tag = count > 1 ? ` (x${count})` : '';
      drawPara(ctx, reason + tag, {
        x: MARGIN_X + 10, size: 9.5, lineGap: 3, color: C.ink,
        maxW: ctx.width - MARGIN_X - (MARGIN_X + 10)
      });
      ctx.y -= 2;
    });
  }

  // ====================================================================
  // RECOMMENDED ACTIONS
  // ====================================================================
  drawSectionHeader(ctx, 'Recommended Actions');
  const actions = buildActions(data);
  actions.forEach((a, i) => {
    ensureSpace(ctx, 30);
    // numbered circle
    const cx = MARGIN_X + 8;
    const cy = ctx.y + 4;
    ctx.page.drawCircle({ x: cx, y: cy, size: 9, color: C.brand });
    const num = String(i + 1);
    ctx.page.drawText(num, {
      x: cx - widthOf(bold, num, 9) / 2, y: cy - 3,
      size: 9, font: bold, color: C.white
    });
    drawPara(ctx, a, {
      x: MARGIN_X + 26, size: 10, lineGap: 4, color: C.ink,
      maxW: ctx.width - MARGIN_X - (MARGIN_X + 26)
    });
    ctx.y -= 4;
  });

  // ====================================================================
  // METHODOLOGY (small, compact)
  // ====================================================================
  ensureSpace(ctx, 80);
  drawSectionHeader(ctx, 'How We Score Risk');
  drawPara(ctx,
    'Each access event is scored on a 0-100 scale by combining network reputation, geographic signals, and access history. Scores are deterministic and explainable - the same inputs always produce the same level. Tor exit nodes are always Critical; access from 3+ countries indicates active exfiltration; commercial VPNs and datacenter IPs add weight; an internal RFC1918 source lowers the baseline.',
    { size: 9, lineGap: 3, color: C.ink2 }
  );
  drawPara(ctx,
    'Thresholds: 0-15 LOW   16-40 MEDIUM   41-70 HIGH   71-100 CRITICAL',
    { size: 9, font: bold, color: C.ink2, lineGap: 3 }
  );

  const bytes = await pdf.save();
  return Buffer.from(bytes);
}
