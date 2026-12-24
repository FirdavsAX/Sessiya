# Asosan (formerly Sessiya)

The brand is **Asosan** (domain `asosan.uz`, D118). Repo, package, DB and internal
identifiers keep the old `sessiya` name. Note: lowercase "sessiya" is also a common Uzbek
word (exam session / login session); only the brand was renamed.

Exam preparation platform for university students. Product and technical specification:
`docs/` (Uzbek; decision log in `docs/01-decisions.md`). Communicate with the owner in Uzbek.

## Layout

- `apps/api` — NestJS 12 REST API, Prisma 7 + PostgreSQL (Neon in production).
  Validation with Zod; errors use NestJS's built-in exceptions.
- `apps/web` — Next.js 16 (App Router). UI follows the Figma design; do not invent screens.
  The browser calls the API through the `/api/*` rewrite (same origin, no CORS).

## Commands (from the repo root)

- `pnpm install`
- `pnpm build` — builds api and web
- `pnpm typecheck`, `pnpm test`, `pnpm lint`
- `pnpm db:migrate` — `prisma migrate dev` against `apps/api/.env`

## Rules

- Backend is the source of truth for answers, scores, places, purchases and access.
- A score is the result of one attempt and is never summed up. There is no general ranking:
  places exist only inside an assessment whose `ranking_enabled` is on (D139). The old
  `test_attempts.points_awarded` and `duels.winner_points` are history, never written.
  See `docs/05` and `docs/08`.
- Never edit a published question, its options, a finished attempt or its `points_awarded`.
  Fix a published question by copying it (old one becomes ARCHIVED).
- Add tables only in the task that needs them, each with its own migration.
- Do not add Redis, queues, telemetry, shared packages or other services without a
  decision in `docs/01`.

## Next.js 16: this is NOT the Next.js you know

This version has breaking changes: APIs, conventions and file structure may all differ
from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before
writing any code. Heed deprecation notices.
