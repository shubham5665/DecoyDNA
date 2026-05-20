import { UAParser } from 'ua-parser-js';

export interface ParsedUA {
  browser: string;
  os: string;
  deviceType: string;
  deviceVendor: string | null;
  deviceModel: string | null;
  cpuArch: string | null;
  engine: string | null;
  /** If the request is coming from an in-app webview (WhatsApp, Instagram,
   *  Telegram, FB Messenger, Line, TikTok, Slack) — this is often a much
   *  stronger signal than the generic browser name. */
  webviewApp: string | null;
  /** "bot" / "crawler" / "preview-bot" when the UA is obviously automated. */
  botKind: string | null;
}

const WEBVIEW_SIGNATURES: [RegExp, string][] = [
  [/WhatsApp\/([\d.]+)/i, 'WhatsApp'],
  [/Instagram\s+([\d.]+)/i, 'Instagram'],
  [/FBAN|FBAV|FB_IAB|FBIOS/i, 'Facebook Messenger'],
  [/TelegramBot|Telegram\//i, 'Telegram'],
  [/Line\/([\d.]+)/i, 'LINE'],
  [/TikTok[/\s]([\d.]+)/i, 'TikTok'],
  [/Snapchat/i, 'Snapchat'],
  [/Slack\//i, 'Slack'],
  [/Discord\//i, 'Discord'],
  [/Twitter|TwitterAndroid|Twitter for iPhone/i, 'Twitter / X'],
  [/MicroMessenger/i, 'WeChat'],
  [/Electron/i, 'Electron app'],
  [/Outlook-iOS|Microsoft Outlook/i, 'Outlook'],
  [/GSA\//i, 'Google app'],
  [/GoogleDocs|Google-PageRenderer/i, 'Google Docs preview']
];

const BOT_SIGNATURES: [RegExp, string][] = [
  [/googlebot/i, 'Googlebot'],
  [/bingbot/i, 'Bingbot'],
  [/duckduckbot/i, 'DuckDuckBot'],
  [/yandexbot/i, 'YandexBot'],
  [/baiduspider/i, 'Baiduspider'],
  [/slackbot|twitterbot|telegrambot|linkedinbot|whatsapp/i, 'preview-bot'],
  [/python-requests|curl\/|wget|Go-http-client|node-fetch|axios/i, 'scripted-client'],
  [/headless|phantomjs|selenium|puppeteer|playwright/i, 'headless-browser'],
  [/bot|crawler|spider/i, 'generic-bot']
];

export function parseUserAgent(ua?: string | null): ParsedUA {
  const empty: ParsedUA = {
    browser: 'Unknown',
    os: 'Unknown',
    deviceType: 'unknown',
    deviceVendor: null,
    deviceModel: null,
    cpuArch: null,
    engine: null,
    webviewApp: null,
    botKind: null
  };

  if (!ua) return empty;

  let webviewApp: string | null = null;
  for (const [re, name] of WEBVIEW_SIGNATURES) {
    if (re.test(ua)) {
      webviewApp = name;
      break;
    }
  }

  let botKind: string | null = null;
  for (const [re, name] of BOT_SIGNATURES) {
    if (re.test(ua)) {
      botKind = name;
      break;
    }
  }

  try {
    const r = new UAParser(ua).getResult();
    const bName = r.browser.name ?? 'Unknown';
    const bVer = r.browser.version ? ` ${r.browser.version.split('.')[0]}` : '';
    const oName = r.os.name ?? 'Unknown';
    const oVer = r.os.version ? ` ${r.os.version}` : '';

    let dt = 'desktop';
    if (r.device.type === 'mobile') dt = 'mobile';
    else if (r.device.type === 'tablet') dt = 'tablet';
    else if (r.device.type) dt = r.device.type;
    if (botKind) dt = 'bot';

    return {
      browser: webviewApp
        ? `${webviewApp} (webview)`
        : `${bName}${bVer}`.trim(),
      os: `${oName}${oVer}`.trim(),
      deviceType: dt,
      deviceVendor: r.device.vendor ?? null,
      deviceModel: r.device.model ?? null,
      cpuArch: r.cpu.architecture ?? null,
      engine: r.engine.name
        ? `${r.engine.name} ${r.engine.version ?? ''}`.trim()
        : null,
      webviewApp,
      botKind
    };
  } catch {
    return { ...empty, webviewApp, botKind };
  }
}
