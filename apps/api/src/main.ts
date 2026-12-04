import { NestFactory } from '@nestjs/core';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { ENV, type Env } from './config/env.js';

// Local development reads apps/api/.env; on Render variables come from the
// environment and no file exists.
try {
  process.loadEnvFile();
} catch {
  // no .env file
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const env = app.get<Env>(ENV);

  app.setGlobalPrefix('api');
  app.use(cookieParser());
  // Validates @Body({ schema }) / @Param({ schema }) with the Zod schemas
  // from @sessiya/contracts.
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({
    origin: env.WEB_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
  });
  app.enableShutdownHooks();

  await app.listen(env.PORT);
}
await bootstrap();
