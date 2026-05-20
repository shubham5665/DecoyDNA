import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { authMiddleware } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

router.get('/', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const { tokenId, country, dateFrom, dateTo, riskLevel } = req.query as Record<string, string>;
    const page = Math.max(parseInt((req.query.page as string) || '1', 10), 1);
    const limit = Math.min(Math.max(parseInt((req.query.limit as string) || '20', 10), 1), 100);

    const where: any = {
      token: { orgId }
    };
    if (tokenId) where.tokenId = tokenId;
    if (country) where.country = { contains: country, mode: 'insensitive' };
    if (riskLevel) where.riskLevel = riskLevel;
    if (dateFrom || dateTo) {
      where.triggeredAt = {};
      if (dateFrom) where.triggeredAt.gte = new Date(dateFrom);
      if (dateTo) where.triggeredAt.lte = new Date(dateTo);
    }

    const [alerts, total] = await Promise.all([
      prisma.alert.findMany({
        where,
        include: {
          token: { select: { id: true, name: true, fileType: true, deployedDept: true } }
        },
        orderBy: { triggeredAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.alert.count({ where })
    ]);

    res.json({
      alerts,
      total,
      page,
      pages: Math.ceil(total / limit) || 1
    });
  } catch (err) {
    console.error('list alerts error:', err);
    res.status(500).json({ error: 'Failed to list alerts' });
  }
});

router.get('/token/:tokenId', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const { tokenId } = req.params;

    const token = await prisma.honeyToken.findUnique({ where: { id: tokenId } });
    if (!token || token.orgId !== orgId) {
      return res.status(404).json({ error: 'Not found' });
    }

    const alerts = await prisma.alert.findMany({
      where: { tokenId: token.id },
      orderBy: { triggeredAt: 'asc' }
    });

    res.json({ token, alerts });
  } catch (err) {
    console.error('get token alerts error:', err);
    res.status(500).json({ error: 'Failed to get trail' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const { orgId } = (req as any).user;
    const { id } = req.params;

    const alert = await prisma.alert.findUnique({
      where: { id },
      include: { token: true }
    });
    if (!alert || alert.token.orgId !== orgId) {
      return res.status(404).json({ error: 'Not found' });
    }

    await prisma.alert.delete({ where: { id } });
    res.json({ success: true });
  } catch (err) {
    console.error('delete alert error:', err);
    res.status(500).json({ error: 'Failed to dismiss alert' });
  }
});

export default router;
