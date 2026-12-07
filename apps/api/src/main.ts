import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ENV, type Env } from './config/env.js';
import { DuelIoAdapter } from './modules/duel/duel-io.adapter.js';

// Local development reads apps/api/.env; on Render the variables come from
// the environment and there is no file.
try {
  process.loadEnvFile();
} catch {
  // no .env file
}

async function bootstrap(): Promise<void> {
  // Imported after .env is loaded: AuthModule reads the environment to decide
  // whether the dev login route exists at all.
  const { AppModule } = await import('./app.module.js');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Do not tell everyone the API runs on Express (security audit, 2026-12-07).
  app.disable('x-powered-by');
  // The browser reaches the API only through the Next.js /api rewrite, so
  // there is no CORS configuration.
  app.setGlobalPrefix('api');
  // Validates every parameter declared with `{ schema }` (Zod).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableShutdownHooks();
  const env = app.get<Env>(ENV);
  // Duel's Socket.IO goes straight to the API (not through the rewrite), so
  // the web origin must be allowed there (D52, docs/10).
  const origins = env.WEB_URL ? [new URL(env.WEB_URL).origin] : env.NODE_ENV === 'development' ? ['http://localhost:3000', 'http://localhost:3001'] : [];
  app.useWebSocketAdapter(new DuelIoAdapter(app, origins));
  await app.listen(env.PORT);
}
await bootstrap();
