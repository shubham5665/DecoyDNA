import { Router } from 'express';
import os from 'os';
import axios from 'axios';

const router = Router();

router.get('/network', async (req, res) => {
  try {
    const configuredBeaconUrl = process.env.BEACON_BASE_URL || 'http://localhost:3001';

    // LAN IPs
    const ifaces = os.networkInterfaces();
    const lanIPs: string[] = [];
    Object.values(ifaces).forEach((list) => {
      list?.forEach((i) => {
        if (i.family === 'IPv4' && !i.internal) lanIPs.push(i.address);
      });
    });

    // ngrok
    let ngrokTunnel: string | null = null;
    try {
      const resp = await axios.get('http://localhost:4040/api/tunnels', { timeout: 2000 });
      const tunnels = resp.data?.tunnels || [];
      const https = tunnels.find((t: any) => t.proto === 'https');
      if (https?.public_url) ngrokTunnel = https.public_url;
    } catch {
      ngrokTunnel = null;
    }

    const isConfiguredLocal =
      configuredBeaconUrl.includes('localhost') ||
      configuredBeaconUrl.includes('127.0.0.1') ||
      lanIPs.some((ip) => configuredBeaconUrl.includes(ip));

    const isPubliclyAccessible = !!ngrokTunnel || !isConfiguredLocal;

    const recommendation = isPubliclyAccessible
      ? 'Beacon URL appears publicly accessible. Attacker callbacks from outside your LAN will be captured.'
      : 'Your beacon URL is local. Run ngrok (or point BEACON_BASE_URL at a public VPS) to capture attacker callbacks outside your LAN.';

    const quickFix = [
      'ngrok http 3001',
      'Copy the https://*.ngrok.io URL from ngrok output',
      'Set BEACON_BASE_URL=https://xxxx.ngrok.io in backend/.env',
      'Restart the backend: npm run dev'
    ];

    res.json({
      configuredBeaconUrl,
      isPubliclyAccessible,
      ngrokTunnel,
      lanIPs,
      recommendation,
      quickFix
    });
  } catch (err) {
    console.error('setup/network error:', err);
    res.status(500).json({ error: 'Failed to probe network' });
  }
});

export default router;
