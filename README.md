# Asosan

> Brend nomi **Asosan** (avvalgi nomi Sessiya), domen `asosan.uz` (D118). Repo, paket va baza nomlari `sessiya` bo'lib qoladi.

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

### Lokal test login

Telegram webhook `localhost` ga yetib kelmaydi. `apps/api/.env` da `AUTH_DEV_LOGIN_ENABLED=true` bo'lsa (faqat `NODE_ENV=development`):

```bash
curl -i -X POST http://localhost:4000/api/auth/dev \
  -H 'content-type: application/json' \
  -d '{"telegramId": 1, "displayName": "Test", "role": "STUDENT"}'
```

Javobdagi `__Host-sid` cookie bilan boshqa so'rovlar yuboriladi. Production'da bu endpoint umuman yo'q (404).

## Birinchi SUPER_ADMIN

1. Saytga Telegram orqali bir marta kiring (akkaunt yaratiladi).
2. O'z Telegram id'ingizni bilib oling (masalan, @userinfobot).
3. O'z kompyuteringizda, Neon'ning **direct** ulanish satri bilan:

```bash
pnpm install && pnpm --filter @sessiya/api build
DATABASE_URL='<Neon direct satri>' pnpm --filter @sessiya/api admin:grant-super-admin <telegram_id>
```

Keyingi adminlarni SUPER_ADMIN panel orqali tayinlaydi (M3).

## Render (API) sozlamalari

- Runtime: Node 22, region Frankfurt
- Build command: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter "@sessiya/api..." build && pnpm --filter @sessiya/api db:deploy`
- Start command: `node apps/api/dist/main.js`
- Health check path: `/api/health`
- Environment: `DATABASE_URL` (Neon pooled), `DIRECT_DATABASE_URL` (Neon direct, migratsiyalar uchun), `NODE_ENV=production`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (`sessiya_app_bot`), `TELEGRAM_WEBHOOK_SECRET` (o'zingiz yaratgan tasodifiy satr: 32+ belgi, faqat harf, raqam, `_` va `-`). Render o'zi beradigan `RENDER_EXTERNAL_URL` bo'yicha API ishga tushganda bot webhook'ini `/api/telegram/webhook` ga ulaydi. `WEB_URL` (sayt manzili, masalan `https://sessiya-five.vercel.app`, domen ulangach `https://asosan.uz`) berilsa, bot tasdiqdan keyin "Saytga qaytish" tugmasini ko'rsatadi va saytni Telegram ichida Mini App sifatida ochadi (D137; manzil redirect qilmaydigan asosiy domen bo'lsin). `WEB_EXTRA_ORIGINS` (ixtiyoriy, vergul bilan): saytning boshqa manzillari (masalan eski `*.vercel.app`), Duel soketi ulardan ham ulanadi
