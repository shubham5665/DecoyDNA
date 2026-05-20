import nodemailer, { Transporter } from 'nodemailer';

let transporter: Transporter | null = null;
let lastAttemptOk = false;

export function getTransporter(): Transporter | null {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const secure = String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';

  if (!host || !user || !pass) {
    console.warn('⚠️  SMTP not configured — email alerts disabled');
    return null;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass }
  });

  transporter
    .verify()
    .then(() => {
      lastAttemptOk = true;
      console.log(`📧 SMTP verified: ${user}@${host}:${port}`);
    })
    .catch((err) => {
      lastAttemptOk = false;
      console.warn('⚠️  SMTP verify failed:', err.message);
    });

  return transporter;
}

export function isEmailConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export function getEmailStatus() {
  return {
    configured: isEmailConfigured(),
    verified: lastAttemptOk,
    host: process.env.SMTP_HOST,
    user: process.env.SMTP_USER
  };
}

interface AlertEmailData {
  to: string;
  orgName: string;
  tokenName: string;
  fileType: string;
  deployedDept?: string | null;
  deployedTo?: string | null;
  deployedBy?: string | null;
  alert: {
    id: string;
    ipAddress: string;
    country?: string | null;
    countryCode?: string | null;
    city?: string | null;
    region?: string | null;
    isp?: string | null;
    org?: string | null;
    asn?: string | null;
    browser?: string | null;
    os?: string | null;
    deviceType?: string | null;
    isVPN: boolean;
    isProxy: boolean;
    isHosting: boolean;
    isTor: boolean;
    riskLevel: string;
    triggeredAt: Date | string;
    alertSequence: number;
    webrtcRealIP?: string | null;
    beaconMethod?: string | null;
    reverseDns?: string | null;
  };
  tokenInternalId: string;
  appUrl?: string;
}

function riskColor(level: string): string {
  const l = (level || 'low').toLowerCase();
  if (l === 'critical') return '#991b1b';
  if (l === 'high') return '#dc2626';
  if (l === 'medium') return '#d97706';
  return '#059669';
}

function buildHtml(data: AlertEmailData): string {
  const a = data.alert;
  const flag = a.countryCode ? String.fromCodePoint(...a.countryCode.toUpperCase().split('').map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';
  const vpnBadge = a.isVPN || a.isProxy ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:4px;font-size:11px;margin-left:6px;">VPN/PROXY</span>' : '';
  const torBadge = a.isTor ? '<span style="background:#fecaca;color:#7f1d1d;padding:2px 8px;border-radius:4px;font-size:11px;margin-left:6px;">TOR</span>' : '';
  const hostingBadge = a.isHosting ? '<span style="background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:4px;font-size:11px;margin-left:6px;">DATACENTER</span>' : '';
  const webrtcNote = a.webrtcRealIP ? `<tr><td style="padding:8px 0;color:#991b1b;font-weight:bold;">⚠️  WebRTC Real IP (bypassed VPN): ${a.webrtcRealIP}</td></tr>` : '';
  const trailUrl = data.appUrl ? `${data.appUrl}/trail/${data.tokenInternalId}` : '#';
  const triggered = new Date(a.triggeredAt).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'long' });

  return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"></head>
<body style="font-family:-apple-system,Segoe UI,Arial,sans-serif;background:#f3f4f6;margin:0;padding:24px;color:#111827;">
<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.08);">
  <div style="background:${riskColor(a.riskLevel)};color:#fff;padding:20px 28px;">
    <div style="font-size:12px;letter-spacing:1px;opacity:0.9;">🍯 DECOYDNA BREACH ALERT · RISK: ${a.riskLevel.toUpperCase()}</div>
    <div style="font-size:22px;font-weight:bold;margin-top:6px;">Honey file "${data.tokenName}" was accessed</div>
    <div style="font-size:14px;opacity:0.95;margin-top:4px;">Alert #${a.alertSequence} · ${triggered}</div>
  </div>

  <div style="padding:24px 28px;">
    <p style="margin:0 0 16px;font-size:15px;line-height:1.55;">
      The decoy file <b>${data.tokenName}</b> (${data.fileType}) deployed in the
      <b>${data.deployedDept || 'unassigned'}</b> area by <b>${data.deployedBy || '—'}</b>
      was just opened by an unauthorized party. Details below.
    </p>

    <h3 style="margin:22px 0 8px;font-size:14px;color:#111827;border-bottom:1px solid #e5e7eb;padding-bottom:6px;">ATTACKER NETWORK</h3>
    <table style="width:100%;font-size:14px;color:#374151;">
      <tr><td style="padding:4px 0;width:140px;color:#6b7280;">IP Address</td><td><code style="background:#f3f4f6;padding:2px 6px;border-radius:3px;">${a.ipAddress}</code>${vpnBadge}${torBadge}${hostingBadge}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Location</td><td>${flag} ${a.city || 'Unknown'}, ${a.region || ''} ${a.country || ''}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">ISP</td><td>${a.isp || '—'}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Organization</td><td>${a.org || '—'}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">ASN</td><td>${a.asn || '—'}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Reverse DNS</td><td>${a.reverseDns || '—'}</td></tr>
      ${webrtcNote}
    </table>

    <h3 style="margin:22px 0 8px;font-size:14px;color:#111827;border-bottom:1px solid #e5e7eb;padding-bottom:6px;">DEVICE</h3>
    <table style="width:100%;font-size:14px;color:#374151;">
      <tr><td style="padding:4px 0;width:140px;color:#6b7280;">Browser</td><td>${a.browser || '—'}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">OS</td><td>${a.os || '—'}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Device</td><td>${a.deviceType || '—'}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Trigger</td><td>${a.beaconMethod || '—'}</td></tr>
    </table>

    <div style="margin-top:24px;padding:14px 16px;background:#fef2f2;border-left:3px solid ${riskColor(a.riskLevel)};font-size:13px;line-height:1.5;">
      <b>Recommended action:</b><br>
      1. Check where "${data.tokenName}" was stored — that system may be compromised.<br>
      2. Audit recent access to that location by internal users.<br>
      3. If this IP is external and unexpected, consider it an active breach.
    </div>

    <div style="margin-top:22px;text-align:center;">
      <a href="${trailUrl}" style="display:inline-block;background:#06b6d4;color:#000;font-weight:bold;padding:10px 22px;border-radius:6px;text-decoration:none;font-size:14px;">
        View Full Trail →
      </a>
    </div>

    <p style="margin-top:24px;font-size:11px;color:#9ca3af;line-height:1.4;">
      DecoyDNA · ${data.orgName} · This is an automated breach alert. If you received this in error, check your beacon deployments.
    </p>
  </div>
</div>
</body></html>`;
}

export async function sendBreachAlertEmail(data: AlertEmailData): Promise<boolean> {
  const t = getTransporter();
  if (!t) return false;

  try {
    const info = await t.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: data.to,
      subject: `🚨 [${data.alert.riskLevel.toUpperCase()}] Honey file "${data.tokenName}" accessed from ${data.alert.city || 'Unknown'}, ${data.alert.country || 'Unknown'}`,
      html: buildHtml(data),
      text: `DecoyDNA breach alert — "${data.tokenName}" accessed from ${data.alert.ipAddress} (${data.alert.city || '—'}, ${data.alert.country || '—'}). Risk: ${data.alert.riskLevel}.`
    });
    console.log(`📧 Sent alert email: ${info.messageId} → ${data.to}`);
    return true;
  } catch (err: any) {
    console.error('📧 Email send failed:', err.message);
    return false;
  }
}

export async function sendTestEmail(to: string): Promise<boolean> {
  const t = getTransporter();
  if (!t) return false;
  try {
    await t.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject: '🍯 DecoyDNA test email',
      text: 'If you see this, SMTP is wired up correctly. You will receive alerts here when your honey files fire.',
      html: '<div style="font-family:sans-serif;padding:20px;"><h2>🍯 SMTP OK</h2><p>If you see this, SMTP is wired up correctly. You will receive breach alerts here when your honey files fire.</p></div>'
    });
    return true;
  } catch (err: any) {
    console.error('📧 Test email failed:', err.message);
    return false;
  }
}
