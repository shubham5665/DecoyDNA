import { Router, Request } from 'express';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { authMiddleware } from '../middleware/auth';
import { getPublicBeaconUrl } from '../services/tunnelManager';

// Snapshot every IP we can see on the request that creates a token —
// the TCP peer plus anything the client sent us (a public IP fetched
// from ipify, or extra IPs the user listed in the form). Self-access
// suppression matches against this list, so the more we capture the
// less likely the user gets paged for their own opens.
function detectMobile(req: Request): boolean {
  const ua = String(req.headers['user-agent'] || '');
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua)) return true;
  if (String(req.headers['sec-ch-ua-mobile'] || '') === '?1') return true;
  return false;
}

function collectCreatorIps(req: Request, body: any): string[] {
  const out: string[] = [];
  const headers = ['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for'];
  for (const h of headers) {
    const v = req.headers[h];
    if (!v) continue;
    const raw = Array.isArray(v) ? v[0] : v;
    String(raw)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s) => out.push(s));
  }
  const peer = (req.ip || req.socket?.remoteAddress || '').toString().trim();
  if (peer) out.push(peer);

  const fromBody = body?.creatorIps;
  if (Array.isArray(fromBody)) {
    fromBody.forEach((s) => {
      if (typeof s === 'string' && s.trim()) out.push(s.trim());
    });
  } else if (typeof fromBody === 'string' && fromBody.trim()) {
    fromBody
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s) => out.push(s));
  }
  if (typeof body?.creatorIp === 'string' && body.creatorIp.trim()) {
    out.push(body.creatorIp.trim());
  }

  // dedupe + strip ::ffff: prefix + drop loopback (never useful as a rule)
  const cleaned = out
    .map((s) => s.replace(/^::ffff:/, '').toLowerCase())
    .filter((s) => s && s !== '::1' && s !== '127.0.0.1');
  return Array.from(new Set(cleaned));
}
import {
  generatePDF,
  generateXLSX,
  generateDOCX,
  generateENV,
  generateHTML
} from '../services/fileGenerator';
import { generateIncidentReport } from '../services/reportGenerator';
import { injectFile, detectFileType } from '../services/fileInjector';

const router = Router();
router.use(authMiddleware);

// In-memory upload (max 25MB) — we persist the injected buffer to the DB,
// not the raw upload, so disk storage is unnecessary.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }
});

router.get('/beacon-url', async (req, res) => {
  try {
    const beaconBaseUrl = await getPublicBeaconUrl();
    const isPublic = !beaconBaseUrl.includes('localhost') && !beaconBaseUrl.includes('127.0.0.1');
    res.json({ beaconBaseUrl, isPublic });
  } catch (err) {
    console.error('beacon-url error:', err);
    res.status(500).json({ error: 'Failed to resolve beacon URL' });
  }
});

router.get('/', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const tokens = await prisma.honeyToken.findMany({
      where: { orgId },
      orderBy: { deployedAt: 'desc' }
    });
    res.json(tokens);
  } catch (err) {
    console.error('list tokens error:', err);
    res.status(500).json({ error: 'Failed to list tokens' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { orgId, email } = (req as any).user;
    const { name, fileType, deployedDept, deployedTo, description } = req.body;

    if (!name || !fileType) {
      return res.status(400).json({ error: 'name and fileType are required' });
    }
    const ft = String(fileType).toUpperCase();
    if (ft !== 'PDF' && ft !== 'HTML') {
      return res.status(400).json({ error: 'Only PDF and HTML are supported' });
    }

    const creatorIps = collectCreatorIps(req, req.body);
    const creatorIsMobile = detectMobile(req);

    const token = await prisma.honeyToken.create({
      data: {
        orgId,
        name,
        fileType: String(fileType).toUpperCase(),
        deployedDept: deployedDept ?? null,
        deployedTo: deployedTo ?? null,
        description: description ?? null,
        deployedBy: email,
        creatorIps,
        creatorIsMobile
      }
    });
    res.status(201).json(token);
  } catch (err) {
    console.error('create token error:', err);
    res.status(500).json({ error: 'Failed to create token' });
  }
});

// Upload an existing file. Injects beacons into it and stores the modified
// bytes in the DB so the user gets the exact same (tracked) file back.
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    const { orgId, email } = (req as any).user;
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) return res.status(400).json({ error: 'No file uploaded' });

    const { deployedDept, deployedTo, description } = req.body as any;
    const fileType = detectFileType(file.originalname, file.mimetype);
    if (!fileType) {
      return res.status(400).json({
        error: 'Unsupported file type. Upload PDF, DOCX, XLSX, or HTML.'
      });
    }

    const creatorIps = collectCreatorIps(req, req.body);
    const creatorIsMobile = detectMobile(req);

    // Create token row first so we have tokenId to embed.
    const token = await prisma.honeyToken.create({
      data: {
        orgId,
        name: file.originalname,
        fileType: fileType.toUpperCase(),
        deployedDept: deployedDept ?? null,
        deployedTo: deployedTo ?? null,
        description: description ?? null,
        deployedBy: email,
        sourceMode: 'uploaded',
        sourceFilename: file.originalname,
        sourceSize: file.size,
        creatorIps
      }
    });

    const beaconBaseUrl = await getPublicBeaconUrl();
    const beaconUrl = `${beaconBaseUrl}/beacon/${token.tokenId}`;
    console.log(`Injecting beacon into uploaded ${fileType}: ${beaconUrl}`);

    let injected;
    try {
      injected = await injectFile(file.buffer, fileType, beaconUrl);
    } catch (err: any) {
      await prisma.honeyToken.delete({ where: { id: token.id } }).catch(() => {});
      return res.status(400).json({ error: `Injection failed: ${err.message}` });
    }

    const updated = await prisma.honeyToken.update({
      where: { id: token.id },
      data: {
        injectedBytes: injected.buffer,
        injectedLayers: injected.injectedLayers.join(', ')
      }
    });

    res.status(201).json({
      ...updated,
      injectedBytes: undefined, // don't leak bytes in JSON
      injection: {
        layers: injected.injectedLayers,
        originalSize: injected.originalSize,
        finalSize: injected.finalSize
      }
    });
  } catch (err: any) {
    console.error('upload token error:', err);
    res.status(500).json({ error: err.message || 'Failed to process uploaded file' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const { id } = req.params;

    const token = await prisma.honeyToken.findUnique({ where: { id } });
    if (!token || token.orgId !== orgId) {
      return res.status(404).json({ error: 'Not found' });
    }

    await prisma.honeyToken.update({
      where: { id },
      data: { status: 'inactive' }
    });
    res.json({ success: true });
  } catch (err) {
    console.error('delete token error:', err);
    res.status(500).json({ error: 'Failed to deactivate token' });
  }
});

// Hard delete: purges an inactive token + all its alerts. Only allowed
// after the token has been deactivated, to prevent accidental loss of
// active traps.
router.delete('/:id/purge', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const { id } = req.params;

    const token = await prisma.honeyToken.findUnique({ where: { id } });
    if (!token || token.orgId !== orgId) {
      return res.status(404).json({ error: 'Not found' });
    }
    if (token.status !== 'inactive') {
      return res.status(400).json({
        error: 'Token must be deactivated before it can be deleted'
      });
    }

    await prisma.alert.deleteMany({ where: { tokenId: id } });
    await prisma.honeyToken.delete({ where: { id } });
    res.json({ success: true, purged: true });
  } catch (err) {
    console.error('purge token error:', err);
    res.status(500).json({ error: 'Failed to delete token' });
  }
});

router.get('/:id/download', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const { id } = req.params;

    const token = await prisma.honeyToken.findUnique({
      where: { id },
      include: { org: true }
    });
    if (!token || token.orgId !== orgId) {
      return res.status(404).json({ error: 'Not found' });
    }

    const beaconBaseUrl = await getPublicBeaconUrl();
    const beaconUrl = `${beaconBaseUrl}/beacon/${token.tokenId}`;

    const orgName = token.org?.name || 'Company';
    const ft = token.fileType.toUpperCase();
    let buffer: Buffer;
    let contentType: string;
    let ext: string;

    // If this token was built from a user upload, return the stored
    // pre-injected bytes — no regeneration, exact user content preserved.
    if (token.sourceMode === 'uploaded' && token.injectedBytes) {
      buffer = Buffer.from(token.injectedBytes);
      switch (ft) {
        case 'PDF':
          contentType = 'application/pdf';
          ext = 'pdf';
          break;
        case 'XLSX':
          contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
          ext = 'xlsx';
          break;
        case 'DOCX':
          contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
          ext = 'docx';
          break;
        case 'HTML':
          contentType = 'text/html; charset=utf-8';
          ext = 'html';
          break;
        default:
          contentType = 'application/octet-stream';
          ext = ft.toLowerCase();
      }
      const filename = token.sourceFilename || `${token.name}.${ext}`;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      return res.send(buffer);
    }

    console.log('Embedding beacon:', beaconUrl);
    switch (ft) {
      case 'PDF':
        buffer = await generatePDF(token.tokenId, beaconUrl, orgName);
        contentType = 'application/pdf';
        ext = 'pdf';
        break;
      case 'XLSX':
        buffer = await generateXLSX(token.tokenId, beaconUrl);
        contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        ext = 'xlsx';
        break;
      case 'DOCX':
        buffer = await generateDOCX(token.tokenId, beaconUrl, orgName);
        contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        ext = 'docx';
        break;
      case 'ENV':
        buffer = generateENV(token.tokenId, beaconUrl);
        contentType = 'text/plain; charset=utf-8';
        ext = 'env';
        break;
      case 'HTML':
        buffer = generateHTML(token.tokenId, beaconUrl);
        contentType = 'text/html; charset=utf-8';
        ext = 'html';
        break;
      default:
        return res.status(400).json({ error: `Unsupported fileType: ${token.fileType}` });
    }

    const filename = `${token.name}-confidential.${ext}`;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    console.error('download token error:', err);
    res.status(500).json({ error: 'Failed to generate file' });
  }
});

router.get('/:id/report', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const { id } = req.params;
    const token = await prisma.honeyToken.findUnique({
      where: { id },
      include: { org: true, alerts: { orderBy: { triggeredAt: 'asc' } } }
    });
    if (!token || token.orgId !== orgId) {
      return res.status(404).json({ error: 'Not found' });
    }
    const pdf = await generateIncidentReport({
      orgName: token.org?.name || 'Your Organization',
      token: {
        name: token.name,
        fileType: token.fileType,
        deployedAt: token.deployedAt,
        deployedBy: token.deployedBy,
        deployedDept: token.deployedDept,
        deployedTo: token.deployedTo,
        description: token.description,
        triggerCount: token.triggerCount
      },
      alerts: token.alerts as any
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="incident-report-${token.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`
    );
    res.send(pdf);
  } catch (err) {
    console.error('report generation error:', err);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

export default router;
