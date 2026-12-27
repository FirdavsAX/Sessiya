# 02 — Arxitektura

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.

## 1. Umumiy ko'rinish

✅ Modular Monolith: bitta NestJS backend ichida mustaqil modullar, bitta PostgreSQL bazasi, bitta Next.js frontend. Hammasi bitta monorepoda.

```
Brauzer (talaba / admin)
   │  HTTPS
   ▼
Next.js web (Vercel Hobby)
   │  /api/*  → rewrite (bir domen, cookie muammosi yo'q)
   ▼
NestJS API (Render Free)
   │  Prisma (pooled ulanish)
   ▼
PostgreSQL (Neon Free)
```

## 2. Repozitoriy tuzilishi 💡 (P1)

```
sessiya/
├─ apps/
│  ├─ web/                 Next.js (App Router) — talaba va admin interfeysi
│  └─ api/                 NestJS — REST API, keyin Socket.IO
│     ├─ prisma/           schema.prisma, migratsiyalar
│     └─ src/
│        ├─ config/        env o'zgaruvchilarni tekshirish
│        ├─ prisma/        PrismaService
│        └─ modules/       biznes modullar (pastda)
├─ docs/                   shu hujjatlar
├─ pnpm-workspace.yaml
└─ package.json
```

- 💡 Paket menejeri: **pnpm** workspaces. Turborepo/Nx va umumiy paketlar hozircha qo'shilmaydi (D51).
- Papkalar (`common/` va h.k.) faqat birinchi kerak bo'lgan vazifada paydo bo'ladi.
- 💡 Admin panel alohida ilova emas, `apps/web` ichida `/admin` bo'limi (rol bilan himoyalangan). Alohida deploy va kod takrorlanishi bo'lmaydi.

## 3. Backend modullari

Har modul o'z ma'lumotlariga egalik qiladi. Boshqa modul ma'lumotiga to'g'ridan-to'g'ri jadval orqali emas, o'sha modulning servisi orqali murojaat qilinadi.

| Modul | Vazifasi | Bosqich |
|-------|----------|---------|
| Auth | Telegram login, cookie sessiyalar (D52) | 1 |
| Users | Foydalanuvchi va talaba profili | 1 |
| Academic | Universitet, yo'nalish | 2 |
| Subjects | Fan, mavzu, narx, Exam sozlamalari | 2 |
| Questions | Savollar, javob variantlari, review, nusxa olib tuzatish (D53) | 3 |
| QuestionImport | Excel shablonni yuklash, tekshirish, dublikatlar | 3 |
| Purchases | Click to'lovlari, qo'lda xarid, faollashtirish kodlari | 4 |
| SubjectAccess | "Bu talaba bu fanga kira oladimi?" — yagona manba | 4 |
| Testing | Practice, Endless rejimlari (All Questions olib tashlandi, D97) | 5 |
| Exam | Exam Simulation, natijalar, tarix | 6 |
| Testing → Shadow | Practice ichida: oldingi Practice urinishini qayta ishlash | 5–6 |
| Nazorat reytingi | O'rinlar `assessment_results` dan so'rov paytida (D139); umumiy reyting yo'q | 6–7 |
| Duel | Raqobat rejimi (Socket.IO) | 8 |
| Admin | Yuqoridagilarning admin endpoint'lari (har modul o'z admin controller'iga ega) | 2–4 |

## 4. Kod qoidalari

- TypeScript `strict`, `any` ishlatilmaydi.
- Kiruvchi ma'lumotlar `apps/api` ichidagi Zod sxemalar bilan tekshiriladi (NestJS ning `StandardSchemaValidationPipe` orqali). Frontend o'z formalarini o'zi tekshiradi; yakuniy tekshiruv backend'da (D51).
- Biznes mantiq servislarda, controller'lar faqat so'rovni qabul qilib, javob qaytaradi.
- Muhim amallar (xarid, kirish berish, imtihonni yakunlash) bitta DB tranzaksiyasida.
- Xatolar NestJS'ning standart exception'lari bilan (`{ statusCode, message, error }`). Maxsus format kerak bo'lsa alohida qaror bilan (D56).
- Har modul uchun muhim biznes mantiqqa testlar (Vitest).

## 5. Deploy va bepul tariflar cheklovlari

✅ Vercel Hobby + Render Free + Neon Free (D23). Quyidagi cheklovlar dizaynga ta'sir qiladi:

| Xizmat | Cheklov | Ta'siri | Yechim 💡 |
|--------|---------|---------|-----------|
| Render Free | 15 daqiqa so'rov bo'lmasa "uxlaydi", uyg'onishi ~1 daqiqa. Oyiga 750 soat | Birinchi kirgan talaba 1 daqiqa kutadi | Bitta servis 24/7 ishlasa ~744 soat, ya'ni 750 soatga sig'adi. Tashqi "ping" (masalan, har 10 daqiqada) bilan uyg'oq saqlash mumkin. Faqat bitta bepul servis bo'lishi kerak |
| Render Free Postgres | 30 kundan keyin o'chiriladi | — | Ishlatilmaydi, baza Neon'da |
| Neon Free | 1 GB xotira, 100 CU-soat/oy, 5 daqiqadan keyin uxlaydi, 5 GB/oy trafik | Uyg'onish bir necha yuz ms; savollar bazasi katta bo'lsa 1 GB chegarasi | Rasmlar DB'da saqlanmaydi; xotira hajmi kuzatiladi |
| Vercel Hobby | Notijorat foydalanish uchun mo'ljallangan | Pul qabul qila boshlaganda Pro kerak bo'lishi mumkin | ❓ Q13 |

### Domen va cookie 💡

Vercel (`*.vercel.app`) va Render (`*.onrender.com`) har xil domenlar. Brauzerlar boshqa domendagi cookie'larni bloklaydi, shuning uchun sessiya cookie'si ishlamay qoladi. Yechim: Next.js `rewrites` orqali `/api/*` so'rovlarini Render'ga yo'naltirish. Brauzer faqat bitta domenni ko'radi, shuning uchun CORS kerak emas. Next.js server komponentlari API'ga so'rov yuborganda kelgan `cookie` sarlavhasini uzatadi.

Socket.IO (Duel, keyinroq) Vercel rewrite orqali o'tmaydi. U to'g'ridan-to'g'ri Render manziliga ulanadi. Cookie u yerga bormaydi, shuning uchun Duel vazifasida qisqa muddatli bir martalik "ws-ticket" endpoint qo'shiladi (D52). O'z domenimiz bo'lganda (`sessiya.uz` va `api.sessiya.uz`) bu soddalashadi.

### Muhit o'zgaruvchilari (asosiylari)

| O'zgaruvchi | Qayerda | Izoh |
|-------------|---------|------|
| `DATABASE_URL` | api | Neon pooled ulanish |
| `DIRECT_DATABASE_URL` | api | Neon to'g'ridan-to'g'ri ulanish (migratsiyalar uchun) |
| `TELEGRAM_BOT_TOKEN` | api | BotFather'dan; quyidagi ikkitasi bilan birga bo'lmasa Telegram login o'chiq (503) |
| `TELEGRAM_BOT_USERNAME` | api | Bot username, `@` siz; `t.me` havolasi uchun |
| `TELEGRAM_WEBHOOK_SECRET` | api | Tasodifiy satr; Telegram webhook so'rovlarini tekshirish uchun |
| `WEB_URL` | api | Sayt manzili (ixtiyoriy). Kirish tasdiqlangach bot "Saytga qaytish" tugmasini shu manzilning `/login` sahifasiga ochadi; https bo'lsa bot Mini App'ni shu manzilning `/tg` sahifasida ochadi (D137) |
| `WEB_EXTRA_ORIGINS` | api | Saytning boshqa manzillari, vergul bilan (ixtiyoriy). Duel Socket.IO `WEB_URL` dan tashqari shu manzillardan ham ulanishga ruxsat beradi (masalan `asosan.uz` ga o'tish davrida eski `*.vercel.app`). D118 |
| `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | api | Savol rasmlari xotirasi (D140), to'rttasi birga. Bo'lmasa rasm yuklash 503 qaytaradi, qolgan hamma narsa ishlaydi. `docs/deploy.md` |
| `API_ORIGIN` | web | Render manzili (rewrite uchun) |
| `CLICK_*` | api | Bosqich 4 da |

### Migratsiyalar

- Lokal: `prisma migrate dev` (lokal Postgres yoki Neon'ning alohida `dev` branch'i).
- Production: Render build vaqtida `prisma migrate deploy` (buyruqlar README'da, D56).
- Har yangi jadval o'z vazifasining migratsiyasida qo'shiladi (D55).
- Neon bilan ishlashdan oldin har safar Firdavsdan ruxsat olinadi.

## 6. Hozircha qo'shilmaydigan narsalar

Redis, navbatlar (queue), fon ishchilari, mikroservislar, Kubernetes, Kafka, Elasticsearch. Har biri aniq ehtiyoj paydo bo'lganda alohida qaror sifatida qo'shiladi (P7).
