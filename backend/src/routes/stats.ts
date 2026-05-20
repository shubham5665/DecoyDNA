import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { authMiddleware } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

router.get('/', async (req, res) => {
  try {
    const { orgId } = (req as any).user;

    const [totalTokens, activeTokens] = await Promise.all([
      prisma.honeyToken.count({ where: { orgId } }),
      prisma.honeyToken.count({ where: { orgId, status: 'active' } })
    ]);

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const alertsToday = await prisma.alert.count({
      where: {
        token: { orgId },
        triggeredAt: { gte: startOfDay }
      }
    });

    const countryGroups = await prisma.alert.findMany({
      where: { token: { orgId } },
      distinct: ['country'],
      select: { country: true }
    });
    const countriesHit = countryGroups
      .map((r) => r.country)
      .filter((c): c is string => !!c && c !== 'Internal Network').length;

    // alerts by day - last 30 days
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    thirtyDaysAgo.setHours(0, 0, 0, 0);

    const recentAlertsRaw = await prisma.alert.findMany({
      where: {
        token: { orgId },
        triggeredAt: { gte: thirtyDaysAgo }
      },
      select: { triggeredAt: true }
    });

    const dayMap = new Map<string, number>();
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      d.setHours(0, 0, 0, 0);
      dayMap.set(d.toISOString().split('T')[0], 0);
    }
    recentAlertsRaw.forEach((a) => {
      const key = new Date(a.triggeredAt).toISOString().split('T')[0];
      if (dayMap.has(key)) dayMap.set(key, (dayMap.get(key) || 0) + 1);
    });
    const alertsByDay = Array.from(dayMap.entries()).map(([date, count]) => ({ date, count }));

    // top tokens
    const topTokensRaw = await prisma.honeyToken.findMany({
      where: { orgId },
      orderBy: { triggerCount: 'desc' },
      take: 5,
      select: { name: true, triggerCount: true, fileType: true }
    });

    // alerts by country aggregated
    const allForCountries = await prisma.alert.findMany({
      where: { token: { orgId } },
      select: {
        country: true,
        countryCode: true,
        latitude: true,
        longitude: true
      }
    });
    const countryAgg = new Map<
      string,
      { country: string; countryCode: string | null; count: number; lat: number | null; lon: number | null }
    >();
    allForCountries.forEach((a) => {
      if (!a.country || a.country === 'Internal Network') return;
      const k = a.country;
      if (!countryAgg.has(k)) {
        countryAgg.set(k, {
          country: a.country,
          countryCode: a.countryCode,
          count: 0,
          lat: a.latitude,
          lon: a.longitude
        });
      }
      const existing = countryAgg.get(k)!;
      existing.count += 1;
      if (existing.lat == null && a.latitude != null) existing.lat = a.latitude;
      if (existing.lon == null && a.longitude != null) existing.lon = a.longitude;
    });
    const alertsByCountry = Array.from(countryAgg.values());

    const recentAlerts = await prisma.alert.findMany({
      where: { token: { orgId } },
      include: {
        token: { select: { id: true, name: true, fileType: true, deployedDept: true } }
      },
      orderBy: { triggeredAt: 'desc' },
      take: 10
    });

    res.json({
      totalTokens,
      activeTokens,
      alertsToday,
      countriesHit,
      alertsByDay,
      topTokens: topTokensRaw,
      alertsByCountry,
      recentAlerts
    });
  } catch (err) {
    console.error('stats error:', err);
    res.status(500).json({ error: 'Failed to compute stats' });
  }
});

export default router;
