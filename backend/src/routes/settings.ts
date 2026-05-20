import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { authMiddleware } from '../middleware/auth';
import {
  getEmailStatus,
  isEmailConfigured,
  sendTestEmail,
  getTransporter
} from '../services/emailService';

const router = Router();
router.use(authMiddleware);

router.get('/', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, alertEmail: true, emailEnabled: true, alertAllowlist: true }
    });
    res.json({
      org,
      email: getEmailStatus(),
      beaconUrl: process.env.BEACON_BASE_URL || null
    });
  } catch (err) {
    console.error('settings get error:', err);
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

router.put('/email', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const { alertEmail, emailEnabled, alertAllowlist } = req.body || {};
    const data: any = {};
    const cleanEmails = (raw: string[]) =>
      Array.from(
        new Set(
          raw
            .map((s) => String(s).trim().toLowerCase())
            .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
        )
      );
    if (Array.isArray(alertEmail)) {
      const cleaned = cleanEmails(alertEmail);
      data.alertEmail = cleaned.length ? cleaned.join(', ') : null;
    } else if (typeof alertEmail === 'string') {
      const cleaned = cleanEmails(alertEmail.split(/[,;\s]+/));
      data.alertEmail = cleaned.length ? cleaned.join(', ') : null;
    } else if (alertEmail === null) {
      data.alertEmail = null;
    }
    if (typeof emailEnabled === 'boolean') data.emailEnabled = emailEnabled;
    if (Array.isArray(alertAllowlist)) {
      // dedupe + trim, drop empties
      data.alertAllowlist = Array.from(
        new Set(alertAllowlist.map((s) => String(s).trim()).filter(Boolean))
      );
    } else if (typeof alertAllowlist === 'string') {
      data.alertAllowlist = Array.from(
        new Set(
          alertAllowlist
            .split(/[\s,;\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        )
      );
    }
    const org = await prisma.organization.update({
      where: { id: orgId },
      data,
      select: { id: true, name: true, alertEmail: true, emailEnabled: true, alertAllowlist: true }
    });
    res.json({ org });
  } catch (err) {
    console.error('settings email update error:', err);
    res.status(500).json({ error: 'Failed to update email settings' });
  }
});

router.post('/email/test', async (req, res) => {
  try {
    if (!isEmailConfigured()) {
      return res.status(400).json({ error: 'SMTP not configured on server (.env)' });
    }
    const { orgId, email } = (req as any).user;
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    const to = (req.body?.to as string) || org?.alertEmail || email;
    if (!to) return res.status(400).json({ error: 'No destination email' });

    // Force transporter init + verify
    const t = getTransporter();
    if (!t) return res.status(500).json({ error: 'Transporter unavailable' });

    try {
      await t.verify();
    } catch (e: any) {
      return res.status(500).json({ error: 'SMTP verify failed: ' + e.message });
    }

    const ok = await sendTestEmail(to);
    if (!ok) return res.status(500).json({ error: 'Send failed' });
    res.json({ ok: true, to });
  } catch (err: any) {
    console.error('settings email test error:', err);
    res.status(500).json({ error: err.message || 'Failed to send test email' });
  }
});

export default router;
