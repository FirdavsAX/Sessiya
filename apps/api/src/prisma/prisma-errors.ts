import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';

/** Maps a missing row (P2025) to 404. */
export function notFound(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') throw new NotFoundException();
  throw err;
}

/** Maps Prisma's unique (P2002), missing parent (P2003) and missing row (P2025) errors to HTTP errors. */
export async function unique<T>(message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') throw new ConflictException(message);
      if (err.code === 'P2003' || err.code === 'P2025') throw new NotFoundException();
    }
    throw err;
  }
}
