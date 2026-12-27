# Deploy

Web ham, API ham `main` ga merge qilinganda **o'zi deploy bo'ladi**. Har PR tavsifida yoziladi: **API deploy kerak: ha/yo'q** — "ha" bo'lsa, merge'dan keyin API'ni tekshiring (pastda). Migratsiyali PR merge qilinishi bilan migratsiya production bazaga qo'llanadi: merge'dan oldin migratsiyani diqqat bilan ko'ring.

## Web (Vercel) — o'zi deploy bo'ladi

1. PR `main` ga merge qilinadi → Vercel avtomatik build qiladi (1–2 daqiqa).
2. Tekshirish: vercel.com → `sessiya` loyihasi → **Deployments** → eng yuqoridagi qator **Ready** bo'lsin.
3. Saytni oching va o'zgargan sahifani ko'ring. Xato bo'lsa: o'sha deployment → **Build Logs**.

Faqat `main` deploy bo'ladi: boshqa branch va PR'lar uchun preview yaratilmaydi (`apps/web/vercel.json`, `git.deploymentEnabled`).

## API (Render) — o'zi deploy bo'ladi

Render'da `sessiya-api` uchun Auto-Deploy yoqilgan (har `main` commit'ida). Qo'lda deploy faqat avtomatik deploy ishlamay qolsa kerak: **Manual Deploy** → **Deploy latest commit**.

1. render.com → **Dashboard** → `sessiya-api`.
2. Merge'dan keyin **Events** da yangi deploy boshlanadi.
3. **Events/Logs** da build boradi (3–5 daqiqa). Build buyrug'i oxirida `db:deploy` yangi migratsiyalarni Neon'ga avtomatik qo'llaydi — alohida hech narsa qilish shart emas. Logda `All migrations have been successfully applied` yoki `No pending migrations` ko'rinadi.
4. Holat **Live** bo'lgach tekshiring: brauzerda `https://<render-manzil>/api/health` → `{"status":"ok"}` (bazasiz, D101). Bazani tekshirish: `/api/health/db` → `{"status":"ok","db":"ok"}`, ishlamasa 503.
5. Saytda yangi funksiyani sinab ko'ring.

## Savol rasmlari xotirasi (Cloudflare R2, D140) — bir marta

1. Cloudflare → **R2** → **Manage API tokens** → **Create API token**: ruxsat **Object Read & Write**, faqat `asosan-images` bucket'iga.
2. Render → `sessiya-api` → **Environment** ga qo'shing: `R2_ENDPOINT` (`https://<account id>.r2.cloudflarestorage.com`), `R2_BUCKET` (`asosan-images`), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.

Kalitlarni chatga yoki repoga yozmang. Bucket yopiq qoladi: public access yoqilmaydi.

## Agar nimadir buzilsa

- Render: **Events** → oldingi muvaffaqiyatli deploy → **Rollback**. Eslatma: migratsiya orqaga qaytmaydi; migratsiyali PR'dan keyin muammo bo'lsa, menga yozing.
- Vercel: **Deployments** → oldingi Ready deployment → **⋯** → **Promote to Production**.

## asosan.uz domenini ulash (D118)

Kod domenga bog'liq emas: hozirgi `*.vercel.app` manzil ishlashda davom etadi. Domen Vercel'ga qo'shila olganda shu tartibda:

1. **Vercel**: `sessiya` loyihasi → **Settings → Domains** → `asosan.uz` va `www.asosan.uz` ni qo'shing. `www` ni `asosan.uz` ga redirect qilib qo'ying.
2. **DNS** (domen ro'yxatdan o'tgan joyda): Vercel ko'rsatgan yozuvlarni kiriting — odatda `asosan.uz` uchun `A` yozuv (Vercel bergan IP), `www` uchun `CNAME` → Vercel bergan manzil. Vercel'da domen yonida **Valid Configuration** chiqishini kuting (bir necha daqiqadan bir necha soatgacha), HTTPS sertifikat o'zi beriladi.
3. Tekshiring: `https://asosan.uz` ochiladi, `https://asosan.uz/api/health` → `{"status":"ok"}` (rewrite orqali API).
4. **Render** → `sessiya-api` → **Environment**:
   - `WEB_URL` = `https://asosan.uz` (bot "Saytga qaytish" tugmasi shu manzilni ochadi, Duel soketi shu manbaga ruxsat beradi). Buni 3-qadam ishlagandan **keyin** o'zgartiring, oldin emas.
   - `WEB_EXTRA_ORIGINS` = eski manzil, masalan `https://sessiya-five.vercel.app` — eski manzildan kirganlarda Duel ishlayversin. Eski manzil yopilgach o'chirib qo'yish mumkin.
   - Saqlang → Render qayta deploy qiladi.
5. **Telegram (@BotFather)**: `/mybots` → bot → **Edit Bot**: nomini (`Edit Name`) "Asosan" ga, tavsif va "About" matnini yangilang. Login widget emas, bot ishlatilgani uchun (D62) `/setdomain` shart emas. Bot username'ini (`sessiya_app_bot`) o'zgartirsangiz, Render'da `TELEGRAM_BOT_USERNAME` ni ham yangilang; token o'zgarmaydi.
6. **Cookie / CORS**: hech narsa qilish shart emas. Cookie'lar `__Host-` (domensiz, har manzilga alohida), API brauzerga `/api` rewrite orqali bir xil manzildan keladi (CORS yo'q). Faqat: eski manzilda kirgan talabalar yangi domenda bir marta qaytadan Telegram orqali kiradi.
7. Ixtiyoriy, hammasi ishlagach: Vercel'da eski `*.vercel.app` manzilini `asosan.uz` ga redirect qiling (Settings → Domains → Edit → Redirect).
