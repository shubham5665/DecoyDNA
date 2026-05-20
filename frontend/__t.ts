import { prisma } from './src/lib/prisma';
(async () => {
  const a = await prisma.alert.findFirst({
    where: { tokenId: 'e6ef3f16-1ffa-4bcd-b95a-38827058f7e0' }
  });
  console.log('Alert keys:', Object.keys(a || {}));
  console.log('threatIntel:', JSON.stringify(a?.threatIntel));
  console.log('fonts:', JSON.stringify(a?.fonts));
  console.log('riskReasons:', JSON.stringify((a as any)?.riskReasons));
  await prisma.$disconnect();
})();
