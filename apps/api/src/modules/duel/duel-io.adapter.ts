import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.IO on the API's own HTTP server. Only the web origin may connect;
 * no cookies are sent (the ws-ticket authenticates, D52).
 */
export class DuelIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly origins: string[],
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: Partial<ServerOptions>): Server {
    return super.createIOServer(port, { ...options, serveClient: false, cors: { origin: this.origins, credentials: false } } as ServerOptions);
  }
}
