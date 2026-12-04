// Makes an existing user SUPER_ADMIN (docs/04 §4). The user must have logged
// in once, so that the account exists.
//
//   pnpm --filter @sessiya/api build
//   DATABASE_URL=<Neon direct URL> pnpm --filter @sessiya/api admin:grant-super-admin <telegram_id>
import { PrismaService } from '../prisma/prisma.service.js';
import { loadEnv } from '../config/env.js';

try {
  process.loadEnvFile();
} catch {
  // no .env file
}

const arg = process.argv[2];
if (!arg || !/^\d+$/.test(arg)) {
  console.error('Usage: admin:grant-super-admin <telegram_id>');
  process.exit(1);
}

const prisma = new PrismaService(loadEnv());
try {
  const user = await prisma.user.findUnique({ where: { telegramId: BigInt(arg) } });
  if (!user) {
    console.error(`No user with telegram_id ${arg}. Log in once with Telegram first.`);
    process.exitCode = 1;
  } else {
    await prisma.user.update({ where: { id: user.id }, data: { role: 'SUPER_ADMIN' } });
    console.log(`${user.displayName} (telegram_id ${arg}) is now SUPER_ADMIN.`);
  }
} finally {
  await prisma.$disconnect();
}
