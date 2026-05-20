import axios from 'axios';

function defaultApiUrl(): string {
  const envUrl = (import.meta as any).env?.VITE_API_URL;
  if (envUrl) return envUrl;
  if (typeof window !== 'undefined' && window.location) {
    // Use the same host the user typed for the frontend (works for WSL IP,
    // LAN IP, or localhost). Backend always listens on port 3001.
    const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${proto}//${window.location.hostname}:3001`;
  }
  return 'http://localhost:3001';
}

export const API_URL = defaultApiUrl();

export const api = axios.create({
  baseURL: API_URL,
  timeout: 30000
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('decoydna_token');
  if (token && config.headers) {
    (config.headers as any).Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (error) => {
    if (error?.response?.status === 401) {
      localStorage.removeItem('decoydna_token');
      localStorage.removeItem('decoydna_user');
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// Types
export interface HoneyToken {
  id: string;
  orgId: string;
  name: string;
  fileType: string;
  tokenId: string;
  deployedAt: string;
  deployedTo?: string | null;
  deployedBy?: string | null;
  deployedDept?: string | null;
  description?: string | null;
  lastTriggered?: string | null;
  triggerCount: number;
  status: string;
  sourceMode?: string;
  sourceFilename?: string | null;
  sourceSize?: number | null;
  injectedLayers?: string | null;
}

export interface Alert {
  id: string;
  tokenId: string;
  triggeredAt: string;
  ipAddress: string;
  country?: string | null;
  countryCode?: string | null;
  city?: string | null;
  region?: string | null;
  regionName?: string | null;
  zip?: string | null;
  timezone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  userAgent?: string | null;
  os?: string | null;
  browser?: string | null;
  deviceType?: string | null;
  deviceVendor?: string | null;
  deviceModel?: string | null;
  cpuArch?: string | null;
  engine?: string | null;
  isp?: string | null;
  org?: string | null;
  asn?: string | null;
  reverseDns?: string | null;
  isVPN: boolean;
  isProxy: boolean;
  isHosting: boolean;
  isTor?: boolean;
  threatIntel?: string[] | null;
  canvasHash?: string | null;
  audioHash?: string | null;
  webglVendor?: string | null;
  webglRenderer?: string | null;
  gpuInfo?: string | null;
  fonts?: string[] | null;
  plugins?: string[] | null;
  languages?: string[] | null;
  connectionType?: string | null;
  batteryInfo?: Record<string, any> | null;
  screenInfo?: Record<string, any> | null;
  timezoneMismatch?: boolean;
  referrer?: string | null;
  dnt?: string | null;
  emailSent?: boolean;
  emailSentAt?: string | null;
  rawHeaders?: Record<string, any> | null;
  alertSequence: number;
  timeSincePrevious?: string | null;
  riskLevel: string;
  beaconMethod?: string | null;
  webrtcRealIP?: string | null;
  fingerprint?: Record<string, any> | null;
  token?: {
    id: string;
    name: string;
    fileType: string;
    deployedDept?: string | null;
  };
}

export interface EmailStatus {
  configured: boolean;
  verified: boolean;
  host?: string;
  user?: string;
}

export interface SettingsPayload {
  org: {
    id: string;
    name: string;
    alertEmail: string | null;
    emailEnabled: boolean;
    alertAllowlist: string[];
  } | null;
  email: EmailStatus;
  beaconUrl: string | null;
}

export interface Stats {
  totalTokens: number;
  activeTokens: number;
  alertsToday: number;
  countriesHit: number;
  alertsByDay: { date: string; count: number }[];
  topTokens: { name: string; triggerCount: number; fileType: string }[];
  alertsByCountry: {
    country: string;
    countryCode: string | null;
    count: number;
    lat: number | null;
    lon: number | null;
  }[];
  recentAlerts: Alert[];
}

// API functions
export async function login(email: string, password: string) {
  const r = await api.post('/auth/login', { email, password });
  return r.data as { token: string; user: any };
}

export async function register(email: string, password: string, orgName: string) {
  const r = await api.post('/auth/register', { email, password, orgName });
  return r.data as { token: string; user: any };
}

export async function getTokens() {
  const r = await api.get('/api/tokens');
  return r.data as HoneyToken[];
}

export async function createToken(data: {
  name: string;
  fileType: string;
  deployedDept?: string;
  deployedTo?: string;
  description?: string;
  creatorIps?: string[];
}) {
  const r = await api.post('/api/tokens', data);
  return r.data as HoneyToken;
}

/**
 * Best-effort discovery of the user's public IPs (both v4 and v6 if
 * available). The backend already records the server-observed peer IP,
 * so this is a backup that helps when the user is behind a CG-NAT or
 * dual-stack network where one channel sees v4 and another sees v6.
 */
export async function fetchMyPublicIps(): Promise<string[]> {
  const out: string[] = [];
  try {
    const r = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
    if (r.ok) {
      const j = await r.json();
      if (typeof j?.ip === 'string') out.push(j.ip);
    }
  } catch {}
  try {
    const r = await fetch('https://api64.ipify.org?format=json', { cache: 'no-store' });
    if (r.ok) {
      const j = await r.json();
      if (typeof j?.ip === 'string' && !out.includes(j.ip)) out.push(j.ip);
    }
  } catch {}
  return out;
}

export async function deactivateToken(id: string) {
  const r = await api.delete(`/api/tokens/${id}`);
  return r.data;
}

export async function purgeToken(id: string) {
  const r = await api.delete(`/api/tokens/${id}/purge`);
  return r.data;
}

export async function downloadToken(id: string, name: string, fileType: string) {
  const r = await api.get(`/api/tokens/${id}/download`, { responseType: 'blob' });
  const ext = fileType.toLowerCase();
  const blob = new Blob([r.data]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-confidential.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function getAlerts(params?: Record<string, any>) {
  const r = await api.get('/api/alerts', { params });
  return r.data as { alerts: Alert[]; total: number; page: number; pages: number };
}

export async function getTokenAlerts(tokenId: string) {
  const r = await api.get(`/api/alerts/token/${tokenId}`);
  return r.data as { token: HoneyToken; alerts: Alert[] };
}

export async function getStats() {
  const r = await api.get('/api/stats');
  return r.data as Stats;
}

export async function dismissAlert(id: string) {
  const r = await api.delete(`/api/alerts/${id}`);
  return r.data;
}

export async function getBeaconUrl() {
  const r = await api.get('/api/tokens/beacon-url');
  return r.data as { beaconBaseUrl: string; isPublic: boolean };
}

export async function downloadReport(tokenId: string, tokenName: string) {
  const r = await api.get(`/api/tokens/${tokenId}/report`, { responseType: 'blob' });
  const blob = new Blob([r.data], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `incident-report-${tokenName.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function getSettings() {
  const r = await api.get('/api/settings');
  return r.data as SettingsPayload;
}

export async function updateEmailSettings(data: {
  alertEmail?: string | string[] | null;
  emailEnabled?: boolean;
  alertAllowlist?: string[];
}) {
  const r = await api.put('/api/settings/email', data);
  return r.data as { org: SettingsPayload['org'] };
}

export async function sendTestEmail(to?: string) {
  const r = await api.post('/api/settings/email/test', to ? { to } : {});
  return r.data as { ok: boolean; to: string };
}
