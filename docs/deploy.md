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

## Agar nimadir buzilsa

- Render: **Events** → oldingi muvaffaqiyatli deploy → **Rollback**. Eslatma: migratsiya orqaga qaytmaydi; migratsiyali PR'dan keyin muammo bo'lsa, menga yozing.
- Vercel: **Deployments** → oldingi Ready deployment → **⋯** → **Promote to Production**.
