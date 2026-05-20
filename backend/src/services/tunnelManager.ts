import axios from 'axios';

function isLocalUrl(url: string): boolean {
  return (
    url.includes('localhost') ||
    url.includes('127.0.0.1') ||
    url.includes('192.168.') ||
    url.includes('10.') ||
    url.includes('172.')
  );
}

export async function getPublicBeaconUrl(): Promise<string> {
  const configured = process.env.BEACON_BASE_URL;

  if (configured && !isLocalUrl(configured)) {
    return configured.replace(/\/+$/, '');
  }

  try {
    const response = await axios.get('http://localhost:4040/api/tunnels', { timeout: 2000 });
    const tunnels = response.data?.tunnels || [];
    const httpsTunnel = tunnels.find((t: any) => t.proto === 'https');
    if (httpsTunnel?.public_url) {
      return httpsTunnel.public_url.replace(/\/+$/, '');
    }
  } catch {
    // ngrok not running - fall through
  }

  const fallback = configured || 'http://localhost:3001';
  console.warn('⚠️  WARNING: Beacon URL is local/unreachable from internet:', fallback);
  return fallback.replace(/\/+$/, '');
}
