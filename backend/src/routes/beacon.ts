import { Router, Request } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { getGeoIP } from '../services/geoip';
import { parseUserAgent } from '../services/userAgentParser';
import { emitAlert } from '../socket/alertEmitter';
import { sendBreachAlertEmail, isEmailConfigured } from '../services/emailService';
import { scoreSeverity } from '../services/severity';
import { anyIpMatchesAny } from '../services/ipMatcher';

const router = Router();

const beaconLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'rate_limited' }
});
router.use(beaconLimiter);

const PIXEL = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

function extractIP(req: Request): string {
  const order = ['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for'];
  for (const h of order) {
    const v = req.headers[h];
    if (v) {
      const raw = Array.isArray(v) ? v[0] : v;
      const first = String(raw).split(',')[0].trim();
      if (first) return stripPort(first);
    }
  }
  return stripPort(String(req.ip || req.socket?.remoteAddress || '').trim());
}

function stripPort(ip: string): string {
  if (!ip) return ip;
  const c = ip.replace('::ffff:', '');
  if (c.startsWith('[')) {
    const end = c.indexOf(']');
    if (end !== -1) return c.slice(1, end);
  }
  const p = c.split(':');
  if (p.length === 2 && /^\d+\.\d+\.\d+\.\d+$/.test(p[0])) return p[0];
  return c;
}

// Parse Sec-CH-UA-* client hints — Chrome/Edge/Opera send these even in
// resource fetches (image/font/iframe) with no JS required. Enormous win
// on mobile, where we often get almost nothing from classic User-Agent.
function parseClientHints(headers: Record<string, any>) {
  const g = (k: string) => (headers[k] || headers[k.toLowerCase()] || null) as string | null;
  return {
    ch_ua: g('sec-ch-ua'),
    ch_mobile: g('sec-ch-ua-mobile'),
    ch_platform: g('sec-ch-ua-platform'),
    ch_platform_version: g('sec-ch-ua-platform-version'),
    ch_model: g('sec-ch-ua-model'),
    ch_arch: g('sec-ch-ua-arch'),
    ch_bitness: g('sec-ch-ua-bitness'),
    ch_full_version: g('sec-ch-ua-full-version-list'),
    ch_wow64: g('sec-ch-ua-wow64'),
    accept_language: g('accept-language'),
    accept: g('accept'),
    accept_encoding: g('accept-encoding'),
    dnt: g('dnt'),
    sec_fetch_site: g('sec-fetch-site'),
    sec_fetch_mode: g('sec-fetch-mode'),
    sec_fetch_dest: g('sec-fetch-dest'),
    referer: g('referer'),
    via: g('via'),
    forwarded: g('forwarded')
  };
}

function humanizeDelta(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m ago`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h ago`;
}

function isPublicIP(ip: string): boolean {
  if (!ip) return false;
  const c = ip.replace('::ffff:', '');
  if (c === '::1' || c.startsWith('127.')) return false;
  if (c.startsWith('192.168.') || c.startsWith('10.') || c.startsWith('169.254.')) return false;
  const p = c.split('.');
  if (p.length === 4 && p[0] === '172') {
    const s = parseInt(p[1], 10);
    if (s >= 16 && s <= 31) return false;
  }
  return true;
}

async function processBeacon(
  req: Request,
  tokenIdParam: string,
  opts: { method: string; body?: any }
) {
  const ipRaw = extractIP(req);
  let ip = ipRaw || 'unknown';
  const body = opts.body || {};

  const overrideIP = body?.realIP || body?.rip || (req.query?.rip as string);
  if (overrideIP && isPublicIP(String(overrideIP))) ip = String(overrideIP);

  const token = await prisma.honeyToken.findUnique({
    where: { tokenId: tokenIdParam },
    include: { org: true }
  });
  if (!token) {
    console.warn(`Beacon hit for unknown tokenId: ${tokenIdParam} from ${ip}`);
    return null;
  }

  // ----------------------------------------------------------------
  // SUPPRESSION (decided before any DB / socket / email work)
  //
  // Drop the hit completely — no alert row, no triggerCount bump, no
  // socket emit, no email — when ANY of these are true:
  //
  //   1. Loopback: 127.0.0.1 / ::1 is server-side WSL/dev access, never
  //      a real attacker — junking the dashboard with these defeats the
  //      whole point.
  //   2. The hit's IP matches the token's creator IP list AND the
  //      device class lines up (creator opened on desktop → desktop
  //      hits on the same IP suppress; a mobile hit on the same IP
  //      means someone else on the network opened it → ALERT).
  //   3. The hit's IP is in the org allowlist (no device-class check —
  //      explicit user intent).
  // ----------------------------------------------------------------
  const overrideIPRaw =
    typeof body?.realIP === 'string'
      ? body.realIP
      : typeof body?.rip === 'string'
      ? body.rip
      : typeof req.query?.rip === 'string'
      ? (req.query.rip as string)
      : null;
  const webrtcIPRaw = typeof body?.webrtcRealIP === 'string' ? body.webrtcRealIP : null;
  const candidateIps = [ip, ipRaw, overrideIPRaw, webrtcIPRaw].filter(
    (v): v is string => typeof v === 'string' && v.length > 0
  );

  const isLoopback = candidateIps.every((c) => {
    const n = c.replace('::ffff:', '');
    return n === '127.0.0.1' || n === '::1' || n.startsWith('127.');
  });
  if (isLoopback) {
    console.log(`🔕 Beacon on "${token.name}" suppressed — loopback (${candidateIps.join(', ')})`);
    return null;
  }

  // Mobile detection from the inbound UA — used to decide if this hit
  // matches the creator's device class.
  const inboundIsMobile =
    /Mobi|Android|iPhone|iPad|iPod/i.test(String(req.headers['user-agent'] || '')) ||
    String(req.headers['sec-ch-ua-mobile'] || '') === '?1';

  if (anyIpMatchesAny(candidateIps, token.creatorIps)) {
    // Same network as creator — but is it the same device class?
    // If creator was desktop and the access is from a phone (or vice
    // versa), that's a different person on the same WiFi → ALERT.
    if (token.creatorIsMobile == null || token.creatorIsMobile === inboundIsMobile) {
      console.log(
        `🔕 Beacon on "${token.name}" suppressed — creator IP+device match (candidates: ${candidateIps.join(', ')}, mobile=${inboundIsMobile})`
      );
      return null;
    }
    console.log(
      `⚠️  Beacon on "${token.name}" — creator IP but device class mismatch (creatorMobile=${token.creatorIsMobile}, inboundMobile=${inboundIsMobile}) → ALERT`
    );
  }
  if (anyIpMatchesAny(candidateIps, token.org?.alertAllowlist)) {
    console.log(
      `🔕 Beacon on "${token.name}" suppressed — org allowlist (candidates: ${candidateIps.join(', ')})`
    );
    return null;
  }

  const geo = await getGeoIP(ip);
  const ua = parseUserAgent(String(req.headers['user-agent'] || ''));

  const existingCount = await prisma.alert.count({ where: { tokenId: token.id } });
  const alertSequence = existingCount + 1;

  let timeSincePrevious: string | null = null;
  if (token.lastTriggered) {
    timeSincePrevious = humanizeDelta(Date.now() - new Date(token.lastTriggered).getTime());
  }

  // Gather history for severity scoring
  const distinctCountries = await prisma.alert.findMany({
    where: { tokenId: token.id },
    distinct: ['country'],
    select: { country: true }
  });
  const distinct = new Set(
    distinctCountries
      .map((r) => r.country)
      .filter((c): c is string => !!c && c !== 'Internal Network')
  );
  if (geo.country && geo.country !== 'Internal Network') distinct.add(geo.country);

  const firstAlert = await prisma.alert.findFirst({
    where: { tokenId: token.id },
    orderBy: { triggeredAt: 'asc' }
  });

  // Placeholder — tzMismatch computed below once fingerprint is parsed
  let tzMismatchForScore = false;

  const rawHeaders: Record<string, any> = {};
  Object.keys(req.headers).forEach((k) => {
    const val = req.headers[k];
    rawHeaders[k] = Array.isArray(val) ? val.join(', ') : val;
  });

  // Client hints are a goldmine on mobile where we often only get a header request
  const clientHints = parseClientHints(rawHeaders);

  // Merge JS fingerprint with passive header-derived hints. Client hints
  // can give us exact model (e.g. "SM-G981B"), platform version, arch —
  // even when no JS ran.
  const fp = { ...(body?.fingerprint || {}), clientHints };
  const tzMismatch =
    !!body?.fingerprint?.tz && !!geo.timezone && geo.timezone !== body.fingerprint.tz;
  tzMismatchForScore = tzMismatch;

  // Run severity scorer with every signal we've gathered
  const severity = scoreSeverity({
    country: geo.country,
    isVPN: geo.isVPN,
    isProxy: geo.isProxy,
    isHosting: geo.isHosting,
    isTor: geo.isTor,
    threatIntel: Array.isArray(geo.threatIntel) ? (geo.threatIntel as string[]) : [],
    firstCountry: firstAlert?.country,
    distinctCountriesSoFar: distinct.size,
    alertCountSoFar: existingCount,
    timezoneMismatch: tzMismatchForScore,
    userAgentMissing: !req.headers['user-agent']
  });
  const riskLevel = severity.level;

  // If UA parser didn't find a model/vendor but client hints did, use them
  const chModel = clientHints.ch_model ? clientHints.ch_model.replace(/"/g, '').trim() : null;
  const chPlat = clientHints.ch_platform ? clientHints.ch_platform.replace(/"/g, '').trim() : null;
  const chArch = clientHints.ch_arch ? clientHints.ch_arch.replace(/"/g, '').trim() : null;
  const chMobile = clientHints.ch_mobile === '?1' ? 'mobile' : null;

  const webrtcRealIP =
    body?.webrtcRealIP ||
    (opts.method === 'webrtc' ? (overrideIP ? String(overrideIP) : ip) : null) ||
    (overrideIP && isPublicIP(String(overrideIP)) ? String(overrideIP) : null);

  const alert = await prisma.alert.create({
    data: {
      tokenId: token.id,
      ipAddress: ip,
      country: geo.country,
      countryCode: geo.countryCode,
      region: geo.region,
      regionName: geo.regionName,
      city: geo.city,
      zip: geo.zip,
      latitude: geo.latitude,
      longitude: geo.longitude,
      timezone: geo.timezone,
      isp: geo.isp,
      org: geo.org,
      asn: geo.asn,
      reverseDns: geo.reverseDns,
      isVPN: geo.isVPN,
      isProxy: geo.isProxy,
      isHosting: geo.isHosting,
      isTor: geo.isTor,
      threatIntel: geo.threatIntel as any,
      userAgent: String(req.headers['user-agent'] || '') || null,
      os: ua.os !== 'Unknown' ? ua.os : chPlat || ua.os,
      browser: ua.browser,
      deviceType: (chMobile || ua.deviceType),
      deviceVendor: ua.deviceVendor,
      deviceModel: ua.deviceModel || chModel,
      cpuArch: ua.cpuArch || chArch,
      engine: ua.engine,
      webviewApp: ua.webviewApp,
      botKind: ua.botKind,
      rawHeaders,
      alertSequence,
      timeSincePrevious,
      riskLevel,
      riskScore: severity.score,
      riskReasons: severity.reasons,
      beaconMethod: opts.method || (req.query?.m as string) || 'unknown',
      webrtcRealIP,
      fingerprint: fp,
      canvasHash: fp?.canvasHash || null,
      audioHash: fp?.audioHash || null,
      webglVendor: fp?.webglVendor || null,
      webglRenderer: fp?.webglRenderer || null,
      gpuInfo: fp?.webglVendor && fp?.webglRenderer ? `${fp.webglVendor} — ${fp.webglRenderer}` : null,
      fonts: fp?.fonts || undefined,
      plugins: fp?.plugins || undefined,
      languages: fp?.langs || undefined,
      connectionType: fp?.connection?.type || null,
      batteryInfo: fp?.battery || undefined,
      screenInfo: fp?.screen || undefined,
      timezoneMismatch: tzMismatch,
      referrer: fp?.referrer || rawHeaders.referer || null,
      dnt: rawHeaders.dnt || fp?.doNotTrack || null
    }
  });

  await prisma.honeyToken.update({
    where: { id: token.id },
    data: { lastTriggered: new Date(), triggerCount: { increment: 1 } }
  });

  try {
    emitAlert(token.orgId, {
      alert,
      token: {
        id: token.id,
        name: token.name,
        fileType: token.fileType,
        deployedDept: token.deployedDept
      }
    });
  } catch (e) {
    console.error('emitAlert failed:', e);
  }

  // Send email (fire-and-forget)
  if (isEmailConfigured() && token.org?.emailEnabled !== false) {
    const rawTo =
      token.org?.alertEmail ||
      (await prisma.user.findFirst({
        where: { orgId: token.orgId, role: 'admin' }
      }))?.email;

    // alertEmail can be "a@x.com, b@y.com" — split into array for nodemailer
    const toList = (rawTo || '')
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (toList.length > 0) {
      sendBreachAlertEmail({
        to: toList.join(', '),
        orgName: token.org?.name || 'Your Org',
        tokenName: token.name,
        fileType: token.fileType,
        deployedDept: token.deployedDept,
        deployedTo: token.deployedTo,
        deployedBy: token.deployedBy,
        tokenInternalId: token.id,
        appUrl: process.env.APP_URL,
        alert: {
          id: alert.id,
          ipAddress: alert.ipAddress,
          country: alert.country,
          countryCode: alert.countryCode,
          city: alert.city,
          region: alert.regionName,
          isp: alert.isp,
          org: alert.org,
          asn: alert.asn,
          browser: alert.browser,
          os: alert.os,
          deviceType: alert.deviceType,
          isVPN: alert.isVPN,
          isProxy: alert.isProxy,
          isHosting: alert.isHosting,
          isTor: alert.isTor,
          riskLevel: alert.riskLevel,
          triggeredAt: alert.triggeredAt,
          alertSequence: alert.alertSequence,
          webrtcRealIP: alert.webrtcRealIP,
          beaconMethod: alert.beaconMethod,
          reverseDns: alert.reverseDns
        }
      })
        .then(async (ok) => {
          if (ok) {
            await prisma.alert.update({
              where: { id: alert.id },
              data: { emailSent: true, emailSentAt: new Date() }
            });
          }
        })
        .catch((e) => console.error('email send err:', e));
    }
  }

  return alert;
}

// Ask browsers to send high-entropy client hints on this origin's future
// requests. Chrome/Edge respect this — so even a follow-up image fetch
// from the same user will carry model/arch/platform-version.
function setChOptIn(res: any) {
  res.set(
    'Accept-CH',
    'Sec-CH-UA, Sec-CH-UA-Mobile, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version, Sec-CH-UA-Model, Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Full-Version-List, Sec-CH-UA-Wow64'
  );
  res.set(
    'Critical-CH',
    'Sec-CH-UA-Platform-Version, Sec-CH-UA-Model, Sec-CH-UA-Arch'
  );
  res.set('Permissions-Policy', 'ch-ua-model=*, ch-ua-platform-version=*, ch-ua-arch=*');
}

router.get('/:tokenId', async (req, res) => {
  try {
    await processBeacon(req, req.params.tokenId, {
      method: (req.query?.m as string) || 'get'
    });
  } catch (err) {
    console.error('Beacon GET error:', err);
  }

  // Accept-CH opt-in for any future request to this origin
  setChOptIn(res);
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');

  // If a browser explicitly asks for an HTML landing (r=html) or sends a
  // plain-HTML Accept header, respond with a rich fingerprint page that
  // fires one more beacon with full JS context. This handles the case of
  // a user pasting the beacon URL into a mobile browser or a PDF viewer
  // opening the URL in an external browser.
  const acceptsHtml = String(req.headers.accept || '').includes('text/html');
  if (req.query.r === 'html' || (acceptsHtml && !req.query.m)) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(FINGERPRINT_LANDING(req.params.tokenId));
  }

  res.set('Content-Type', 'image/gif');
  return res.status(200).send(PIXEL);
});

// Rich HTML fingerprint landing — runs when PDF/doc is opened in browser
function FINGERPRINT_LANDING(tokenId: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Loading…</title><style>body{font-family:-apple-system,Segoe UI,Arial;background:#0b1220;color:#cbd5e1;text-align:center;padding:60px 20px}</style></head>
<body><h2>Loading document…</h2><p style="opacity:0.6">Please wait while we verify access.</p>
<script>
(function(){try{
  var fp={ua:navigator.userAgent,platform:navigator.platform,lang:navigator.language,langs:navigator.languages,
    tz:Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen:{w:screen.width,h:screen.height,avw:screen.availWidth,avh:screen.availHeight,d:screen.colorDepth,pr:window.devicePixelRatio},
    hw:navigator.hardwareConcurrency,mem:navigator.deviceMemory,
    cookieEnabled:navigator.cookieEnabled,online:navigator.onLine,
    doNotTrack:navigator.doNotTrack,maxTouch:navigator.maxTouchPoints,
    vendor:navigator.vendor,product:navigator.product,
    pdfViewerEnabled:navigator.pdfViewerEnabled,
    webdriver:navigator.webdriver
  };
  try{var c=document.createElement('canvas');c.width=280;c.height=60;var x=c.getContext('2d');
    x.textBaseline='top';x.font="16px 'Arial'";x.fillStyle='#f60';x.fillRect(0,0,120,30);
    x.fillStyle='#069';x.fillText('DecoyDNA-'+Date.now(),2,15);
    fp.canvasHash=c.toDataURL().slice(-60);}catch(e){}
  try{var gl=document.createElement('canvas').getContext('webgl');if(gl){var dbg=gl.getExtension('WEBGL_debug_renderer_info');
    if(dbg){fp.webglVendor=gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);fp.webglRenderer=gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);}}}catch(e){}
  try{var conn=navigator.connection||navigator.mozConnection||navigator.webkitConnection;
    if(conn)fp.connection={type:conn.effectiveType,rtt:conn.rtt,dl:conn.downlink};}catch(e){}
  try{if(navigator.getBattery){navigator.getBattery().then(function(b){fp.battery={level:b.level,charging:b.charging};send();});} else send();}catch(e){send();}
  function send(){
    try{fetch("/beacon/${tokenId}/data?m=html_landing",{method:'POST',mode:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({fingerprint:fp,method:'html_landing'}),keepalive:true});}catch(e){}
    try{new Image().src="/beacon/${tokenId}?m=html_landing_pixel&t="+Date.now();}catch(e){}
  }
  // WebRTC IP leak
  try{var pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    pc.createDataChannel('');pc.createOffer().then(function(o){pc.setLocalDescription(o);});
    pc.onicecandidate=function(e){if(e&&e.candidate&&e.candidate.candidate){
      var m=e.candidate.candidate.match(/([0-9]{1,3}(\\.[0-9]{1,3}){3})/);
      if(m){fetch("/beacon/${tokenId}/data?m=webrtc",{method:'POST',mode:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({webrtcRealIP:m[1],method:'webrtc'}),keepalive:true});}}};}catch(e){}
}catch(e){}})();
</script></body></html>`;
}

router.post('/:tokenId/data', async (req, res) => {
  try {
    const body = req.body || {};
    await processBeacon(req, req.params.tokenId, {
      method: (req.query?.m as string) || body?.method || 'post_data',
      body
    });
  } catch (err) {
    console.error('Beacon POST /data error:', err);
  }
  return res.status(200).json({ status: 'ok' });
});

router.get('/:tokenId/data', async (req, res) => {
  try {
    await processBeacon(req, req.params.tokenId, {
      method: (req.query?.m as string) || 'get_data',
      body: req.query
    });
  } catch (err) {
    console.error('Beacon GET /data error:', err);
  }
  return res.status(200).json({ status: 'ok' });
});

router.get('/:tokenId/dns', async (req, res) => {
  try {
    await processBeacon(req, req.params.tokenId, { method: 'dns' });
  } catch {}
  res.status(200).send('ok');
});

export default router;
