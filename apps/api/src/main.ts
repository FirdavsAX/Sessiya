import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ENV, type Env } from './config/env.js';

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
  const app = await NestFactory.create(AppModule);
  // The browser reaches the API only through the Next.js /api rewrite, so
  // there is no CORS configuration.
  app.setGlobalPrefix('api');
  // Validates every parameter declared with `{ schema }` (Zod).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableShutdownHooks();
  await app.listen(app.get<Env>(ENV).PORT);
}
await bootstrap();
