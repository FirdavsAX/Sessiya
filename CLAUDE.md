# Sessiya

Exam preparation platform for university students. Product and technical specification:
`docs/` (Uzbek; decision log in `docs/01-decisions.md`). Communicate with the owner in Uzbek.

## Layout

- `apps/api` — NestJS 12 REST API, Prisma 7 + PostgreSQL (Neon in production). See `apps/api/AGENTS.md`.
- `apps/web` — Next.js 16 (App Router). UI follows the Figma design; do not invent screens.
- `packages/contracts` — shared Zod schemas and TypeScript types (built to `dist/`).

## Commands (from the repo root)

- `pnpm install`
- `pnpm build` — builds contracts, api, web
- `pnpm typecheck`, `pnpm test`, `pnpm lint`
- `pnpm db:migrate` — `prisma migrate dev` against `apps/api/.env`

## Rules

- Backend is the source of truth for answers, scores, points, purchases and access.
- Exam result (partial credit) and competitive points (passed exams only) are separate
  calculations and separate storage. See `docs/05` and `docs/08`.
- Never edit a `QuestionVersion`, a finished attempt or a `PointTransaction`; add new rows.
- Do not add Redis, queues, telemetry or other services without a decision in `docs/01`.
