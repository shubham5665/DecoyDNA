import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';

import { initSocket } from './socket/alertEmitter';
import { getPublicBeaconUrl } from './services/tunnelManager';
import authRoutes from './routes/auth';
import tokenRoutes from './routes/tokens';
import beaconRoutes from './routes/beacon';
import alertRoutes from './routes/alerts';
import statsRoutes from './routes/stats';
import setupRoutes from './routes/setup';
import settingsRoutes from './routes/settings';

const app = express();
const server = http.createServer(app);
initSocket(server);

// Trust proxy: use 1 hop (ngrok / reverse proxy) without being permissive,
// which satisfies express-rate-limit's safety validation.
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

app.use('/auth', authRoutes);
app.use('/api/tokens', tokenRoutes);
app.use('/beacon', beaconRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/api/stats', statsRoutes);
app.use('/setup', setupRoutes);
app.use('/api/settings', settingsRoutes);

app.get('/health', (_req, res) => res.json({ status: 'ok', timestamp: Date.now() }));

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  if (!res.headersSent) res.status(500).json({ error: 'Internal server error' });
});

const PORT = Number(process.env.PORT) || 3001;
server.listen(PORT, '0.0.0.0', async () => {
  const beaconUrl = await getPublicBeaconUrl();
  console.log('\n🍯 DecoyDNA Backend running');
  console.log(`📡 Port: ${PORT}`);
  console.log(`🌐 Beacon URL: ${beaconUrl}/beacon/:tokenId`);
  if (beaconUrl.includes('localhost') || beaconUrl.includes('127.0.0.1')) {
    console.log('\n⚠️  WARNING: Beacon is on localhost - not reachable from internet!');
    console.log('⚠️  Run: ngrok http 3001');
    console.log('⚠️  Then set BEACON_BASE_URL=https://xxxx.ngrok.io in .env\n');
  }
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
});
