import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { ENV, savolchiCodePepper, type Env } from '../../config/env.js';
import type { DesktopAuthEventType, Prisma, User, UserRole } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { logAdminAction } from '../access/admin-journal.js';
import { withCode } from '../questions/coded-error.js';
import {
  displayNameHint,
  hashActivationToken,
  hashSetupCode,
  isSetupCodeShape,
  newActivationToken,
  newSetupCode,
  normalizeSetupCode,
} from './setup-code.js';

/** Roles that may use the desktop app (D127); a STUDENT gets no code and cannot activate. */
export const DESKTOP_ROLES: readonly UserRole[] = ['TEACHER', 'AGENT', 'ADMIN', 'SUPER_ADMIN'];
/** Live (not revoked) activated PCs per user. */
export const MAX_DEVICES = 3;
const HOUR = 3600_000;
/** Failed code attempts per IP, and failed activations per user, in an hour. */
export const FAIL_LIMIT = 10;
/** Failed attempts from everyone in an hour before all code routes pause for 15 minutes. */
export const GLOBAL_FAIL_LIMIT = 300;
const GLOBAL_PAUSE_SECONDS = 15 * 60;
const EVENT_RETENTION_DAYS = 180;
const PAGE_SIZE = 50;

/** The one message for every unusable code: no hint which check failed (D127). */
const INVALID_MESSAGE = "Kod noto'g'ri yoki muddati o'tgan. Adminga murojaat qiling.";

export const codeSchema = z.object({ code: z.string().trim().min(1).max(64) });
export const activateSchema = codeSchema.extend({
  deviceId: z.uuid(),
  deviceName: z.string().trim().max(100).optional(),
  appVersion: z.string().trim().max(50).optional(),
});
export const issueSchema = z.object({ ttlHours: z.number().int().min(1).max(720).optional() });
export const eventsSchema = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });
export type CodeInput = z.infer<typeof codeSchema>;
export type ActivateInput = z.infer<typeof activateSchema>;
export type IssueInput = z.infer<typeof issueSchema>;
export type EventsQuery = z.infer<typeof eventsSchema>;

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
}
export interface CodeCheck {
  valid: true;
  expiresAt: Date;
  displayNameHint: string;
}
export interface Activated {
  activationId: string;
  activationToken: string;
  createdAt: Date;
}
export interface CurrentActivation {
  activationId: string;
  deviceName: string | null;
  createdAt: Date;
}
export interface SetupCodeIssued {
  code: string;
  hint: string;
  expiresAt: Date;
  downloadUrl: string | null;
  user: { id: string; displayName: string; telegramUsername: string | null; role: UserRole };
}
export interface DesktopAccess {
  liveCode: {
    hint: string;
    createdAt: Date;
    expiresAt: Date;
    expired: boolean;
    createdBy: { id: string; displayName: string };
  } | null;
  activations: {
    id: string;
    deviceName: string | null;
    appVersion: string | null;
    createdAt: Date;
    lastSeenAt: Date | null;
    revokedAt: Date | null;
  }[];
}
export interface DesktopEventPage {
  items: { type: DesktopAuthEventType; ip: string | null; userAgent: string | null; reason: string | null; createdAt: Date }[];
  total: number;
  page: number;
  pageSize: number;
}

type Db = Prisma.TransactionClient;
type CodeFail = 'CODE_UNKNOWN' | 'CODE_EXPIRED' | 'CODE_USED' | 'CODE_REVOKED';

const invalid = () => withCode(BadRequestException, INVALID_MESSAGE, 'INVALID_CODE');
const notActivated = () =>
  withCode(ForbiddenException, "Bu kompyuter faollashtirilmagan. O'rnatish kodini kiriting.", 'DESKTOP_NOT_ACTIVATED');

function tooMany(retryAfterSeconds: number): HttpException {
  return new HttpException(
    {
      statusCode: 429,
      message: "Urinishlar juda ko'p. Birozdan keyin qayta urinib ko'ring.",
      error: 'Too Many Requests',
      code: 'RATE_LIMITED',
      retryAfterSeconds,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/**
 * Revokes a user's live setup code and every live activated PC (D127), inside
 * the caller's transaction: when the role becomes STUDENT, or the user is
 * blocked or deleted.
 */
export async function revokeDesktopAccess(tx: Db, userId: string, byId: string, now = new Date()): Promise<void> {
  await tx.desktopSetupCode.updateMany({
    where: { userId, usedAt: null, revokedAt: null },
    data: { revokedAt: now, revokedById: byId },
  });
  await tx.desktopActivation.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now, revokedById: byId },
  });
}

/**
 * Savolchi desktop activation (D127). Sign-in stays Telegram only; a one-time
 * setup code, bound to one user, links one PC to that Telegram-verified user.
 * Codes and activation tokens are stored only as hashes and never logged.
 */
@Injectable()
export class DesktopAccessService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private pepper(): string {
    const pepper = savolchiCodePepper(this.env);
    if (!pepper) throw new ServiceUnavailableException('Savolchi setup codes are not configured');
    return pepper;
  }

  // ─────────────────────────── desktop app ───────────────────────────

  /** Says whether a code can still be used; does not use it. */
  async check({ code }: CodeInput, meta: ClientMeta, now = new Date()): Promise<CodeCheck> {
    await this.assertNotThrottled(meta, null, now);
    const hash = hashSetupCode(this.pepper(), code);
    const row = isSetupCodeShape(code)
      ? await this.prisma.desktopSetupCode.findUnique({
          where: { codeHash: hash },
          select: { expiresAt: true, usedAt: true, revokedAt: true, user: { select: { displayName: true } } },
        })
      : null;
    const fail = this.codeFail(row, now);
    if (fail || !row) {
      await this.event('ACTIVATE_FAIL', { ...meta, subject: hash, reason: fail ?? 'CODE_UNKNOWN' });
      throw invalid();
    }
    return { valid: true, expiresAt: row.expiresAt, displayNameHint: displayNameHint(row.user.displayName) };
  }

  /**
   * Uses the code for the signed-in user and activates this PC. The code row is
   * locked, so two parallel activations with one code cannot both succeed.
   */
  async activate(user: Pick<User, 'id' | 'role'>, input: ActivateInput, meta: ClientMeta, now = new Date()): Promise<Activated> {
    await this.assertNotThrottled(meta, user.id, now);
    const pepper = this.pepper();
    const hash = hashSetupCode(pepper, input.code);
    const token = newActivationToken();

    const outcome = await this.prisma.$transaction(async (tx) => {
      const [locked] = isSetupCodeShape(input.code)
        ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM desktop_setup_codes WHERE code_hash = ${hash} FOR UPDATE`
        : [];
      const code = locked
        ? await tx.desktopSetupCode.findUniqueOrThrow({
            where: { id: locked.id },
            select: { id: true, userId: true, expiresAt: true, usedAt: true, revokedAt: true },
          })
        : null;
      const fail = this.codeFail(code, now);
      if (fail || !code) return { fail: fail ?? ('CODE_UNKNOWN' as const) };
      // A leaked code is useless to anyone else: it works only for its own user.
      if (code.userId !== user.id) return { fail: 'CODE_OTHER_USER' as const };
      if (!DESKTOP_ROLES.includes(user.role))
        throw withCode(ForbiddenException, "Savolchi ilovasi bu rol uchun emas", 'ROLE_NOT_ALLOWED');

      // One activation at a time per user keeps the device limit exact.
      await tx.$executeRaw`SELECT 1 FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
      // Activating the same PC again replaces its old activation.
      await tx.desktopActivation.updateMany({
        where: { userId: user.id, deviceId: input.deviceId, revokedAt: null },
        data: { revokedAt: now, revokedById: user.id },
      });
      const live = await tx.desktopActivation.count({ where: { userId: user.id, revokedAt: null } });
      if (live >= MAX_DEVICES)
        throw withCode(
          ConflictException,
          `Ko'pi bilan ${MAX_DEVICES} ta kompyuter. Admin eski kompyuterni bekor qilsin.`,
          'TOO_MANY_DEVICES',
        );
      await tx.desktopSetupCode.update({ where: { id: code.id }, data: { usedAt: now } });
      const activation = await tx.desktopActivation.create({
        data: {
          userId: user.id,
          codeId: code.id,
          tokenHash: hashActivationToken(token),
          deviceId: input.deviceId,
          deviceName: input.deviceName || null,
          appVersion: input.appVersion || null,
          lastSeenAt: now,
        },
        select: { id: true, createdAt: true },
      });
      return { activation };
    });

    if ('fail' in outcome) {
      await this.event('ACTIVATE_FAIL', { ...meta, userId: user.id, subject: hash, reason: outcome.fail });
      if (outcome.fail === 'CODE_OTHER_USER')
        throw withCode(
          ForbiddenException,
          'Bu kod boshqa foydalanuvchi uchun berilgan. Kod berilgan Telegram akkaunt bilan kiring.',
          'CODE_OTHER_USER',
        );
      throw invalid();
    }
    await this.event('ACTIVATE_OK', { ...meta, userId: user.id, subject: hash });
    await this.pruneEvents(now);
    return { activationId: outcome.activation.id, activationToken: token, createdAt: outcome.activation.createdAt };
  }

  /** The PC's activation, if the token is valid for this user. */
  async current(userId: string, token: string | undefined, meta: ClientMeta, now = new Date()): Promise<CurrentActivation> {
    const a = await this.verify(userId, token, meta, now);
    return { activationId: a.id, deviceName: a.deviceName, createdAt: a.createdAt };
  }

  /**
   * The /teacher/* check: a live activation of this user, found by the token's
   * hash. Refusals go to the journal at most once an hour per user.
   */
  async verify(userId: string, token: string | undefined, meta: ClientMeta, now = new Date()) {
    const row = token
      ? await this.prisma.desktopActivation.findUnique({
          where: { tokenHash: hashActivationToken(token) },
          select: { id: true, userId: true, deviceName: true, createdAt: true, lastSeenAt: true, revokedAt: true },
        })
      : null;
    if (!row || row.revokedAt || row.userId !== userId) {
      const recent = await this.prisma.desktopAuthEvent.count({
        where: { type: 'ACTIVATION_DENIED', userId, createdAt: { gt: new Date(now.getTime() - HOUR) } },
      });
      if (!recent) await this.event('ACTIVATION_DENIED', { ...meta, userId, reason: token ? 'BAD_TOKEN' : 'NO_TOKEN' });
      throw notActivated();
    }
    if (!row.lastSeenAt || now.getTime() - row.lastSeenAt.getTime() > HOUR)
      await this.prisma.desktopActivation.updateMany({
        where: { id: row.id, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(now.getTime() - HOUR) } }] },
        data: { lastSeenAt: now },
      });
    return row;
  }

  // ────────────────────────────── admin ──────────────────────────────

  /** Revokes the user's live code and issues a new one; the plain code is returned only here. */
  async issue(actor: Pick<User, 'id' | 'role'>, userId: string, { ttlHours }: IssueInput, now = new Date()): Promise<SetupCodeIssued> {
    const pepper = this.pepper();
    const code = newSetupCode();
    const hint = normalizeSetupCode(code).slice(-4);
    const expiresAt = new Date(now.getTime() + (ttlHours ?? this.env.SAVOLCHI_CODE_TTL_HOURS) * HOUR);
    const user = await this.prisma.$transaction(async (tx) => {
      const target = await this.target(tx, actor, userId);
      await tx.desktopSetupCode.updateMany({
        where: { userId, usedAt: null, revokedAt: null },
        data: { revokedAt: now, revokedById: actor.id },
      });
      await tx.desktopSetupCode.create({
        data: { userId, codeHash: hashSetupCode(pepper, code), hint, expiresAt, createdById: actor.id },
      });
      await logAdminAction(tx, {
        adminId: actor.id,
        action: 'ISSUE_DESKTOP_CODE',
        targetType: 'users',
        targetId: userId,
        targetUserId: userId,
        details: { hint, expiresAt: expiresAt.toISOString() },
      });
      return target;
    });
    return { code, hint, expiresAt, downloadUrl: this.env.SAVOLCHI_DOWNLOAD_URL ?? null, user };
  }

  async revokeCode(actor: Pick<User, 'id' | 'role'>, userId: string, now = new Date()): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.target(tx, actor, userId, false);
      const live = await tx.desktopSetupCode.findFirst({
        where: { userId, usedAt: null, revokedAt: null },
        select: { id: true, hint: true },
      });
      if (!live) return;
      await tx.desktopSetupCode.update({ where: { id: live.id }, data: { revokedAt: now, revokedById: actor.id } });
      await logAdminAction(tx, {
        adminId: actor.id,
        action: 'REVOKE_DESKTOP_CODE',
        targetType: 'users',
        targetId: userId,
        targetUserId: userId,
        details: { hint: live.hint },
      });
    });
  }

  async access(userId: string, now = new Date()): Promise<DesktopAccess> {
    await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true } }).catch(() => {
      throw new NotFoundException();
    });
    const [code, activations] = await Promise.all([
      this.prisma.desktopSetupCode.findFirst({
        where: { userId, usedAt: null, revokedAt: null },
        select: { hint: true, createdAt: true, expiresAt: true, createdBy: { select: { id: true, displayName: true } } },
      }),
      this.prisma.desktopActivation.findMany({
        where: { userId },
        select: { id: true, deviceName: true, appVersion: true, createdAt: true, lastSeenAt: true, revokedAt: true },
        orderBy: [{ revokedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
        take: 20,
      }),
    ]);
    return { liveCode: code && { ...code, expired: code.expiresAt <= now }, activations };
  }

  async revokeActivation(actor: Pick<User, 'id' | 'role'>, userId: string, activationId: string, now = new Date()): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.target(tx, actor, userId, false);
      const { count } = await tx.desktopActivation.updateMany({
        where: { id: activationId, userId, revokedAt: null },
        data: { revokedAt: now, revokedById: actor.id },
      });
      if (!count) {
        const exists = await tx.desktopActivation.count({ where: { id: activationId, userId } });
        if (!exists) throw new NotFoundException();
        return;
      }
      await logAdminAction(tx, {
        adminId: actor.id,
        action: 'REVOKE_DESKTOP_ACTIVATION',
        targetType: 'users',
        targetId: userId,
        targetUserId: userId,
        details: { activationId },
      });
    });
  }

  async events(userId: string, { page = 1 }: Partial<EventsQuery>): Promise<DesktopEventPage> {
    const where = { userId };
    const [items, total] = await Promise.all([
      this.prisma.desktopAuthEvent.findMany({
        where,
        select: { type: true, ip: true, userAgent: true, reason: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.desktopAuthEvent.count({ where }),
    ]);
    return { items, total, page, pageSize: PAGE_SIZE };
  }

  // ───────────────────────────── helpers ─────────────────────────────

  /**
   * Who may be given desktop access: TEACHER and AGENT by any admin; ADMIN and
   * SUPER_ADMIN only by the super admin. `forIssue` also refuses a STUDENT and
   * a blocked or deleted user (revoking still works for them).
   */
  private async target(tx: Db, actor: Pick<User, 'role'>, userId: string, forIssue = true) {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, displayName: true, telegramUsername: true, role: true, status: true },
    });
    if (!user) throw new NotFoundException();
    if ((user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') && actor.role !== 'SUPER_ADMIN')
      throw new ForbiddenException("Adminga o'rnatish kodini faqat super admin beradi");
    if (forIssue && !DESKTOP_ROLES.includes(user.role))
      throw withCode(UnprocessableEntityException, "Avval foydalanuvchiga o'qituvchi yoki agent rolini bering", 'ROLE_NOT_ALLOWED');
    if (forIssue && user.status !== 'ACTIVE')
      throw withCode(UnprocessableEntityException, 'Foydalanuvchi faol emas', 'USER_NOT_ACTIVE');
    const { status: _status, ...rest } = user;
    return rest;
  }

  private codeFail(
    row: { expiresAt: Date; usedAt: Date | null; revokedAt: Date | null } | null,
    now: Date,
  ): CodeFail | null {
    if (!row) return 'CODE_UNKNOWN';
    if (row.revokedAt) return 'CODE_REVOKED';
    if (row.usedAt) return 'CODE_USED';
    if (row.expiresAt <= now) return 'CODE_EXPIRED';
    return null;
  }

  /**
   * Limits counted from the journal (no Redis): per IP and per user 10 failures
   * an hour; over 300 failures from everyone in an hour pause all code routes.
   */
  private async assertNotThrottled(meta: ClientMeta, userId: string | null, now: Date): Promise<void> {
    const since = new Date(now.getTime() - HOUR);
    const fails = { type: 'ACTIVATE_FAIL' as const, createdAt: { gt: since } };
    const [global, byIp, byUser] = await Promise.all([
      this.prisma.desktopAuthEvent.count({ where: fails }),
      meta.ip ? this.prisma.desktopAuthEvent.count({ where: { ...fails, ip: meta.ip } }) : 0,
      userId ? this.prisma.desktopAuthEvent.count({ where: { ...fails, userId } }) : 0,
    ]);
    if (global > GLOBAL_FAIL_LIMIT) throw tooMany(GLOBAL_PAUSE_SECONDS);
    if (byIp >= FAIL_LIMIT || byUser >= FAIL_LIMIT) {
      const oldest = await this.prisma.desktopAuthEvent.findFirst({
        where: { ...fails, ...(byIp >= FAIL_LIMIT ? { ip: meta.ip } : { userId }) },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      const wait = oldest ? Math.ceil((oldest.createdAt.getTime() + HOUR - now.getTime()) / 1000) : 3600;
      throw tooMany(Math.max(1, wait));
    }
  }

  private async event(
    type: DesktopAuthEventType,
    e: ClientMeta & { userId?: string; subject?: string; reason?: string },
  ): Promise<void> {
    await this.prisma.desktopAuthEvent.create({
      data: {
        type,
        userId: e.userId ?? null,
        subject: e.subject?.slice(0, 16) ?? null,
        ip: e.ip?.slice(0, 64) ?? null,
        userAgent: e.userAgent?.slice(0, 200) ?? null,
        reason: e.reason ?? null,
      },
    });
  }

  /** Old journal rows go a few at a time, after a successful activation (no cron). */
  private async pruneEvents(now: Date): Promise<void> {
    const before = new Date(now.getTime() - EVENT_RETENTION_DAYS * 24 * HOUR);
    await this.prisma.$executeRaw`
      DELETE FROM desktop_auth_events WHERE id IN (
        SELECT id FROM desktop_auth_events WHERE created_at < ${before} ORDER BY id LIMIT 500)`;
  }
}
