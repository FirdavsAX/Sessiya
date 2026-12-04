# apps/api — NestJS API

- NestJS 12, ESM only: relative imports end in `.js`; use `import.meta.dirname`, not `__dirname`.
- Tests: Vitest (`vi.fn()`), unit tests beside the code as `*.spec.ts`, e2e in `test/`.
- Validation: Zod schemas from `@sessiya/contracts`, applied with `@Body({ schema })` /
  `@Param('id', { schema })` and the global `StandardSchemaValidationPipe`.
- Errors: throw `AppException(code, message, status)`; the global filter renders the
  `ApiError` shape `{ statusCode, code, message, details? }`.
- Auth: every route needs an access token unless marked `@Public()`; restrict with `@Roles()`.
- Database: Prisma 7 with the `pg` driver adapter. Schema in `prisma/schema.prisma`, client
  generated to `src/generated/prisma` (git-ignored). Constraints Prisma cannot express are
  hand-written at the end of the migration SQL.
- Business rules live in `/docs` (Uzbek). Read the relevant doc before changing behaviour.
- No external telemetry/observability service is used.
