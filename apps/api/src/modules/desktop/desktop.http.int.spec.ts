// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the whole API and calls it like the Savolchi desktop app (D127): plain
// HTTP from Node, no Origin header, the session cookie and the activation header.
import { randomInt, randomUUID } from 'node:crypto';
import { Logger, StandardSchemaValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DbFixture } from '../../test/db-fixtures.js';
import { SessionsService } from '../auth/sessions.service.js';
import { FAIL_LIMIT, MAX_DEVICES } from './desktop-access.service.js';

const url = process.env.TEST_DATABASE_URL;

interface Body {
  [key: string]: unknown;
  code?: string;
  message?: string;
  activationToken: string;
  activationId: string;
  displayNameHint: string;
  hint: string;
  liveCode: { hint: string } | null;
  activations: { id: string; revokedAt: string | null }[];
  items: { type: string; reason: string | null }[];
}

describe.skipIf(!url)('Savolchi desktop activation over HTTP (D127)', () => {
  let app: INestApplication;
  let base: string;
  let f: DbFixture;
  let sessions: SessionsService;
  const cookie: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const logged: string[] = [];
  // Every test calls from its own address, so the per-IP limit of one test does not leak into the next.
  let ip = '';
  const ips: string[] = [];

  async function call(
    who: string | null,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; body: Body; headers: Headers }> {
    const h: Record<string, string> = { 'x-forwarded-for': ip, ...headers };
    if (who) h.cookie = `__Host-sid=${cookie[who]}`;
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(`${base}/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Body, headers: res.headers };
  }
  const issue = async (who: string, admin = 'SUPER_ADMIN') => call(admin, 'POST', `/admin/users/${ids[who]}/desktop-code`, {});
  const activate = (who: string, code: string, deviceId: string = randomUUID(), headers?: Record<string, string>) =>
    call(who, 'POST', '/auth/desktop/activate', { code, deviceId, deviceName: 'DESKTOP-1', appVersion: '1.0.0' }, headers);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = 'test';
    f = new DbFixture(url!);
    const { AppModule } = await import('../../app.module.js');
    app = await NestFactory.create(AppModule, { logger: false });
    // Collect every log line, to prove that no code or token is ever logged.
    for (const level of ['log', 'error', 'warn', 'debug', 'verbose'] as const)
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void logged.push(JSON.stringify(args)));
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.listen(0);
    base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
    sessions = app.get(SessionsService);
    for (const [key, role] of [
      ['STUDENT', 'STUDENT'],
      ['TEACHER', 'TEACHER'],
      ['TEACHER2', 'TEACHER'],
      ['AGENT', 'AGENT'],
      ['ADMIN', 'ADMIN'],
      ['ADMIN2', 'ADMIN'],
      ['SUPER_ADMIN', 'SUPER_ADMIN'],
    ] as const) {
      const u = await f.user(role, key === 'TEACHER' ? 'Aziza Karimova' : key.toLowerCase());
      ids[key] = u.id;
      cookie[key] = (await sessions.create(u.id, {})).token;
    }
  });
  beforeEach(() => {
    ip = `198.18.${randomInt(256)}.${randomInt(1, 255)}`;
    ips.push(ip);
  });
  afterAll(async () => {
    await f?.prisma.desktopAuthEvent.deleteMany({ where: { ip: { in: ips } } });
    await app?.close();
    await f?.cleanup();
  });

  it('admin issues a code once; only the super admin issues one for an admin; a student needs a role first', async () => {
    const res = await issue('TEACHER', 'ADMIN');
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.body.code).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
    expect(res.body.hint).toBe(res.body.code!.replace(/-/g, '').slice(-4));
    expect((await issue('STUDENT', 'ADMIN')).body.code).toBe('ROLE_NOT_ALLOWED');
    expect((await issue('ADMIN2', 'ADMIN')).status).toBe(403);
    expect((await issue('ADMIN2', 'SUPER_ADMIN')).status).toBe(201);
    expect((await issue('TEACHER', 'TEACHER')).status).toBe(403);
    // The super admin issues a code for themselves (self-issue); nobody else can
    expect((await issue('SUPER_ADMIN', 'ADMIN')).status).toBe(403);
    const self = await issue('SUPER_ADMIN', 'SUPER_ADMIN');
    expect(self.status).toBe(201);
    expect(self.body.user).toMatchObject({ id: ids.SUPER_ADMIN, role: 'SUPER_ADMIN' });

    // Re-issuing revokes the old live code: the partial unique index keeps one
    const again = await issue('TEACHER', 'ADMIN');
    const old = await call(null, 'POST', '/auth/desktop/code/check', { code: res.body.code });
    expect(old.status).toBe(400);
    expect(old.body.code).toBe('INVALID_CODE');
    expect(await f.prisma.desktopSetupCode.count({ where: { userId: ids.TEACHER, usedAt: null, revokedAt: null } })).toBe(1);

    const access = await call('ADMIN', 'GET', `/admin/users/${ids.TEACHER}/desktop`);
    expect(access.body.liveCode).toMatchObject({ hint: again.body.hint, expired: false });
    expect(JSON.stringify(access.body)).not.toContain(again.body.code);
    const journal = await f.prisma.adminAction.findMany({ where: { targetUserId: ids.TEACHER, action: 'ISSUE_DESKTOP_CODE' } });
    expect(journal).toHaveLength(2);
    expect(JSON.stringify(journal)).not.toContain(again.body.code);
  });

  it('checks a code without using it; every unusable code gets the same answer', async () => {
    const { body } = await issue('TEACHER2');
    const ok = await call(null, 'POST', '/auth/desktop/code/check', { code: body.code!.toLowerCase().replace(/-/g, ' ') });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ valid: true, displayNameHint: expect.any(String) });
    expect((await call(null, 'POST', '/auth/desktop/code/check', { code: body.code })).status).toBe(200);
    for (const code of ['AAAA-BBBB-CCCC-DDDD', 'nonsense']) {
      const bad = await call(null, 'POST', '/auth/desktop/code/check', { code });
      expect(bad.status).toBe(400);
      expect(bad.body).toMatchObject({ code: 'INVALID_CODE', message: "Kod noto'g'ri yoki muddati o'tgan. Adminga murojaat qiling." });
    }
    await f.prisma.desktopSetupCode.updateMany({ where: { userId: ids.TEACHER2, usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call(null, 'POST', '/auth/desktop/code/check', { code: body.code })).body.code).toBe('INVALID_CODE');
  });

  it('activates only for the code’s own user, then unlocks /teacher/* for that PC', async () => {
    const { body } = await issue('TEACHER');
    expect((await call(null, 'POST', '/auth/desktop/activate', { code: body.code, deviceId: randomUUID() })).status).toBe(401);
    const other = await activate('TEACHER2', body.code!);
    expect(other.status).toBe(403);
    expect(other.body.code).toBe('CODE_OTHER_USER');
    expect((await activate('TEACHER', body.code!, randomUUID(), { origin: 'https://evil.example' })).status).toBe(403);

    // Still usable by its owner
    const done = await activate('TEACHER', body.code!);
    expect(done.status).toBe(201);
    expect(done.headers.get('cache-control')).toBe('no-store');
    expect(done.body.activationToken).toMatch(/^[\w-]{43}$/);
    expect((await activate('TEACHER', body.code!)).body.code).toBe('INVALID_CODE');

    const token = { 'x-savolchi-activation': done.body.activationToken };
    expect((await call('TEACHER', 'GET', '/teacher/subjects', undefined, token)).status).toBe(200);
    expect((await call('TEACHER', 'GET', '/auth/desktop/activation', undefined, token)).body).toMatchObject({
      activationId: done.body.activationId,
      deviceName: 'DESKTOP-1',
    });
    for (const headers of [{}, { 'x-savolchi-activation': 'x'.repeat(43) }] as Record<string, string>[]) {
      const denied = await call('TEACHER', 'GET', '/teacher/subjects', undefined, headers);
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('DESKTOP_NOT_ACTIVATED');
    }
    // Another user's token does not work either; web routes need no activation
    expect((await call('TEACHER2', 'GET', '/teacher/subjects', undefined, token)).body.code).toBe('DESKTOP_NOT_ACTIVATED');
    expect((await call('TEACHER', 'GET', '/me')).status).toBe(200);
    expect((await call('ADMIN', 'GET', '/admin/submissions')).status).toBe(200);
    // Refusals reach the journal at most once an hour per user
    expect(await f.prisma.desktopAuthEvent.count({ where: { userId: ids.TEACHER, type: 'ACTIVATION_DENIED' } })).toBe(1);

    // Revoking the PC blocks its next call
    const revoke = await call('ADMIN', 'DELETE', `/admin/users/${ids.TEACHER}/desktop-activations/${done.body.activationId}`);
    expect(revoke.status).toBe(204);
    expect((await call('TEACHER', 'GET', '/teacher/subjects', undefined, token)).body.code).toBe('DESKTOP_NOT_ACTIVATED');
  });

  it('refuses a student and an agent, allows 3 PCs, and replaces the activation of the same PC', async () => {
    // An agent gets no code (D128)
    const agentIssue = await issue('AGENT');
    expect(agentIssue.status).toBe(422);
    expect(agentIssue.body.code).toBe('ROLE_NOT_ALLOWED');
    await f.prisma.user.update({ where: { id: ids.AGENT }, data: { role: 'TEACHER' } });
    // A student never gets a code; a code issued while they were a teacher stops at the role check
    await f.prisma.user.update({ where: { id: ids.STUDENT }, data: { role: 'TEACHER' } });
    const studentCode = (await issue('STUDENT')).body.code!;
    await f.prisma.user.update({ where: { id: ids.STUDENT }, data: { role: 'STUDENT' } });
    expect((await activate('STUDENT', studentCode)).body.code).toBe('ROLE_NOT_ALLOWED');

    const pc = randomUUID();
    for (let i = 0; i < MAX_DEVICES; i++) {
      const res = await activate('AGENT', (await issue('AGENT')).body.code!, i === 0 ? pc : randomUUID());
      expect(res.status).toBe(201);
    }
    const fourth = await activate('AGENT', (await issue('AGENT')).body.code!);
    expect(fourth.status).toBe(409);
    expect(fourth.body.code).toBe('TOO_MANY_DEVICES');
    // The same PC again: its old activation is revoked, so it fits
    const same = await activate('AGENT', (await issue('AGENT')).body.code!, pc);
    expect(same.status).toBe(201);
    expect(await f.prisma.desktopActivation.count({ where: { userId: ids.AGENT, deviceId: pc, revokedAt: null } })).toBe(1);
  });

  it('lets exactly one of two parallel activations with one code succeed', async () => {
    const { body } = await issue('TEACHER2');
    const results = await Promise.all([activate('TEACHER2', body.code!), activate('TEACHER2', body.code!)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
  });

  it(`answers 429 with Retry-After after ${FAIL_LIMIT} failed codes from one address`, async () => {
    for (let i = 0; i < FAIL_LIMIT; i++)
      expect((await call(null, 'POST', '/auth/desktop/code/check', { code: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ' })).status).toBe(400);
    const limited = await call(null, 'POST', '/auth/desktop/code/check', { code: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ' });
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('role change to STUDENT revokes the code and every PC; the admin sees the history', async () => {
    const res = await activate('TEACHER2', (await issue('TEACHER2')).body.code!);
    await issue('TEACHER2');
    expect((await call('ADMIN', 'PATCH', `/admin/users/${ids.TEACHER2}/role`, { role: 'STUDENT' })).status).toBe(200);
    expect(await f.prisma.desktopSetupCode.count({ where: { userId: ids.TEACHER2, usedAt: null, revokedAt: null } })).toBe(0);
    expect(await f.prisma.desktopActivation.count({ where: { userId: ids.TEACHER2, revokedAt: null } })).toBe(0);
    expect(
      (await call('TEACHER2', 'GET', '/auth/desktop/activation', undefined, { 'x-savolchi-activation': res.body.activationToken })).status,
    ).toBe(403);
    const events = await call('ADMIN', 'GET', `/admin/users/${ids.TEACHER2}/desktop-events`);
    expect(events.body.items.map((e) => e.type)).toEqual(expect.arrayContaining(['ACTIVATE_OK', 'ACTIVATE_FAIL']));
    expect(events.body.items.map((e) => e.reason)).toContain('CODE_OTHER_USER');
  });

  it('never logs a code, an activation token or a session token', async () => {
    const all = logged.join('\n');
    const secrets = await f.prisma.desktopSetupCode.findMany({ select: { hint: true } });
    expect(secrets.length).toBeGreaterThan(0);
    for (const key of Object.values(cookie)) expect(all).not.toContain(key);
    expect(all).not.toMatch(/[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/);
    expect(all).not.toMatch(/x-savolchi-activation/i);
  });
});
