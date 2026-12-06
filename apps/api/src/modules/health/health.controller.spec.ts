import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('answers liveness without the database', () => {
    const queryRaw = vi.fn();
    const health = new HealthController({ $queryRaw: queryRaw } as unknown as PrismaService);
    expect(health.live()).toEqual({ status: 'ok' });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('checks the database only on /health/db', async () => {
    const ok = new HealthController({ $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) } as unknown as PrismaService);
    await expect(ok.db()).resolves.toEqual({ status: 'ok', db: 'ok' });
    const down = new HealthController({ $queryRaw: vi.fn().mockRejectedValue(new Error('down')) } as unknown as PrismaService);
    await expect(down.db()).rejects.toThrow(ServiceUnavailableException);
  });
});
