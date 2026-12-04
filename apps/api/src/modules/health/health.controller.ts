import { Controller, Get } from '@nestjs/common';
import { Public } from '../../common/auth.decorators.js';
import { PrismaService } from '../../prisma/prisma.service.js';

@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Liveness + DB check. Also the target of the keep-awake ping (docs/09, T8). */
  @Get()
  async check(): Promise<{ status: 'ok'; db: 'ok' | 'down' }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', db: 'ok' };
    } catch {
      return { status: 'ok', db: 'down' };
    }
  }
}
