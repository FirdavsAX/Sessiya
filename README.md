# Sessiya

Universitet talabalari uchun imtihonga tayyorlanish va raqobatli o'rganish platformasi.

- Hujjatlar: [docs/README.md](docs/README.md)
- Dizayn: [Figma](https://www.figma.com/design/zWxyeFwCW48bIHnh6XS4Xu/Sessiya?node-id=31-148)

Stack: Next.js · NestJS · PostgreSQL (Neon) + Prisma · Socket.IO (keyin) · pnpm monorepo.

## Lokal ishga tushirish

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # DATABASE_URL ni to'ldiring
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate
pnpm dev        # web: http://localhost:3001, api: http://localhost:4000/api/health
```

## Render (API) sozlamalari

- Runtime: Node 22, region Frankfurt
- Build command: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter "@sessiya/api..." build && pnpm --filter @sessiya/api db:deploy`
- Start command: `node apps/api/dist/main.js`
- Health check path: `/api/health`
- Environment: `DATABASE_URL` (Neon pooled), `DIRECT_DATABASE_URL` (Neon direct, migratsiyalar uchun), `NODE_ENV=production`
