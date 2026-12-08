import { Controller, Get, Header, Inject } from '@nestjs/common';
import { ENV, savolchiVersion, type Env, type SavolchiVersion } from '../../config/env.js';
import { Public } from '../auth/public.decorator.js';

/** Public notice for the Sessiya Savolchi desktop app (D126): newest and lowest allowed version. */
@Controller('desktop')
export class DesktopController {
  constructor(@Inject(ENV) private readonly env: Env) {}

  @Public()
  @Get('savolchi/version')
  @Header('Cache-Control', 'public, max-age=300')
  version(): SavolchiVersion {
    return savolchiVersion(this.env);
  }
}
