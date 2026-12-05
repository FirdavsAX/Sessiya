# 09 — Yo'l xaritasi: boshlang'ich ishga tushirish

> Holat: **Qoralama**. Qat'iy muddat va kunma-kun cheklov yo'q (D43). Maqsad: kerakli funksiyalarni **ishonchli** tugatish; mo'ljal ~1 hafta + 1–2 kun.
> Baholar "Claude kodni yozadi, Firdavs har kuni ko'rib chiqadi" degan taxminga asoslangan.

## 1. Boshlang'ich ishga tushirish doirasi

Tartib — bog'liqlik bo'yicha: har qadam oldingilariga tayanadi.

| # | Ish | Baho |
|---|-----|------|
| M1 | Monorepo (api + web), CI (tip, lint, test, build), Prisma: faqat users, sessions, universities, programs, student_profiles (D55), `/api/health`. Deploy Vercel + Render + Neon — T2–T5 dan keyin | 0.5 kun |
| M2 | Telegram login, max 3 sessiya, rollar, minimal profil (universitet, yo'nalish, kurs) + Figma'dagi login/onboarding ekranlari | 1 kun |
| M3 | Admin: universitet → yo'nalish → kurs+semestr (D63), fan (bitta semestrga, D64), mavzu, fan sozlamalari (imtihon, namuna soni; D65) | 0.75 kun |
| M4 | Savollar importi: matn va JSON, xatolar qator raqami bilan, dublikatlar, oldindan ko'rish, darhol nashr (D69); namuna savollar | 1 kun |
| M5 | Kirish: admin qo'lda fan ochadi/yopadi, faollashtirish kodlari, qaytarish (Purchase qatorida), admin amallari jurnali | 0.75 kun |
| M6 | Talaba: fanlar katalogi, fan sahifasi, "mening fanlarim" | 0.5 kun |
| M7 | Umumiy savol ekrani va sessiya natijasi hisoblash (qisman ball, javob vaqti soniyada) — barcha rejimlar shunga tayanadi | 0.5 kun |
| M8 | Practice → Yangi mashq (+ 10 ta bepul namuna), natija va tarix | 0.5 kun |
| M9 | Exam Simulation: 25 savol, 25 daqiqa, savollarga qaytish, avtomatik yakunlash, natija (ball + foiz, 70% o'tish), tarix | 1 kun |
| M10 | Competitive points: faqat o'tgan imtihonlardan, `points_awarded` (D54), takroriy hisoblashdan himoya, "+N ball", profilda umumiy va fanlar bo'yicha ballar | 0.5 kun |
| M11 | All Questions (mavzu bo'yicha, oxirgi joy saqlanadi) | 0.5 kun |
| M12 | Endless (vaqt chegarasi yo'q — D59, streak, statistika) | 0.5 kun |
| M13 | Universitet reytingi (bitta sahifa) | 0.25 kun |
| M14 | Practice → Shadow (har Practice urinishi uchun eng so'nggi natija saqlanadi) | 0.75 kun |
| M15 | Haqiqiy savollar bazasini yuklash, to'liq sinov, xatolarni tuzatish | 1 kun |

**Jami: ~9.5 ish kuni** (taxminan 1 hafta + 2 kun). Bu sizning "1–2 kun qo'shimcha" chegarangizdan biroz ko'p bo'lishi mumkin — aniqroq baho M7 dan keyin, Figma ekranlarini ko'rgach (T7) beriladi.

## 2. Ataylab keyinga qoldirilgan (talablarni qisqartirish emas, ular hozirgi doirada yo'q)

| Ish | Nega keyin | Oqibati |
|-----|-----------|---------|
| Click integratsiyasi | Merchant akkaunt yo'q (D31) | To'lov admin orqali yoki kodlar bilan |
| Duel (2.4 ball), Socket.IO | Keyingi bosqich | Points faqat imtihondan |
| Savolni panel ichida tahrirlash | MVP'da tuzatish qayta import yoki "nusxa olib tuzatish" orqali (D53) | Bitta xatoni tuzatish uchun faylni qayta yuklash kerak |
| "Mening qurilmalarim" sahifasi | 3 sessiya cheklovi backend'da ishlaydi | Talaba boshqa qurilmani o'zi chiqara olmaydi (4-kirishda eng eskisi avtomatik yopiladi) |
| Admin hisobotlari, statistika | Jurnal yoziladi, ko'rsatish keyin | Admin ma'lumotni bazadan so'raydi |
| Rasmli savollar | Hozir kerak emas (D28) | — |

## 3. Agar kechiksa — qisqartirish tartibi (faqat sizning roziligingiz bilan)

Hech narsa jimgina olib tashlanmaydi. Kechikish aniq bo'lsa, quyidagi tartibda **taklif qilaman**:
1. M14 (Shadow) — ishga tushirishdan keyingi kunlarga; ma'lumotlar (javoblar, vaqtlar) baribir 1-kundan yig'iladi, eski urinishlar ham keyin qayta ishlanadi.
2. M13 (Reyting sahifasi) — ballar baribir yig'iladi (M10), sahifa qo'shilgan kuni hammasi ko'rinadi.

## 4. Tashqi sozlash ro'yxati (Firdavs bajaradi)

Har qadamdan keyin "tayyor" deb yozasiz, men tekshiraman va keyingisiga o'tamiz. Hech qanday parol, token yoki ulanish satri chatga yozilmaydi.

| # | Qadam | Qachon | Nima qilinadi | Natija |
|---|-------|--------|---------------|--------|
| T1 | **GitHub: Claude App** | Hozir | https://github.com/apps/claude/installations/select_target → `FirdavsAX` akkauntini tanlang → "Only select repositories" → `Sessiya` → Install | Men branch push qilib PR ocha olaman |
| T2 | **Neon loyihasi** | Hozir | neon.com → New Project: nomi `sessiya`, Postgres 17, region **AWS Europe Central (Frankfurt)**. Ichida ikki branch: `main` (production) va `dev` (sinov). Ulanish satrlarini hech kimga yubormang | Ma'lumotlar bazasi tayyor |
| T3 | **Neon'ga kirishim** | T2 dan keyin | Ikki variant: (a) Claude'dagi Neon ulanishi orqali faqat `dev` branch bilan ishlashimga ruxsat berasiz (migratsiyalarni sinash uchun), yoki (b) men faqat lokal bazada ishlayman, Neon'ga migratsiyalarni Render deploy qiladi. 💡 Tavsiya: (b), sodda va xavfsiz | Kelishilgan usul |
| T4 | **Render akkaunt** | M1 PR merge bo'lgach | render.com → GitHub bilan kirish → New Web Service → `Sessiya` repo → region **Frankfurt**, instance **Free**. Build/start buyruqlari va env o'zgaruvchilar ro'yxati README'da ("Render (API) sozlamalari"). `DATABASE_URL`, `DIRECT_DATABASE_URL` ni Neon'dan o'zingiz qo'yasiz | API ishlaydi |
| T5 | **Vercel akkaunt** | M1 PR merge bo'lgach | vercel.com → GitHub bilan kirish (Hobby) → Add New Project → `Sessiya` → Root Directory `apps/web`. `API_ORIGIN` = Render manzili | Sayt ishlaydi, `*.vercel.app` domeni bor |
| T6 | **Telegram bot** | Vercel domeni bo'lgach (M2) | Telegram'da @BotFather → `/newbot` → nom va username (masalan `sessiya_uz_bot`) → tokenni **faqat** Render'dagi `TELEGRAM_BOT_TOKEN` ga qo'ying → `/setdomain` → botni tanlang → Vercel domenini yozing. Bot username'ni web'dagi `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` ga qo'ying | Haqiqiy Telegram login ishlaydi |
| T7 | **Figma** | M2 dan oldin | Claude'ga ulangan Figma akkaunti Sessiya faylini ko'ra olishini tekshiring (fayl shu akkauntga ochiq bo'lsin) va MVP ekranlari qaysi sahifada ekanini ayting | Ekranlar Figma bo'yicha quriladi |
| T8 | **Uyg'oq saqlash (ixtiyoriy)** | Deploydan keyin | cron-job.org yoki UptimeRobot (bepul) → har 10 daqiqada `https://<render-manzil>/api/health` | Render uxlab qolmaydi |
| T9 | **Savollar fayli** | M4 dan oldin | Kamida bitta fan bo'yicha to'liq fayl (07-hujjatdagi matn yoki JSON formatda) | Importni haqiqiy ma'lumotda sinash |
| T10 | **Kunlik ko'rib chiqish** | Har kun | PR'larni ko'rib chiqish va merge qilish, savollarga javob (20–30 daqiqa) | Reja surilmaydi |

## 5. Asosiy xavflar

| Xavf | Ehtimol | Ta'sir | Kamaytirish |
|------|---------|--------|-------------|
| Figma'dagi ekranlar soni va murakkabligi kutilganidan ko'p | O'rta | Yuqori | 2-kunda Figma'ni ko'rib, ekranlar ro'yxatini qisqartiramiz; admin panel Figma'da bo'lmasa oddiy jadval/forma ko'rinishida |
| Mavjud savollar bazasi formatga mos kelmasligi | Yuqori | Yuqori | Import xatolarni qator raqami bilan ko'rsatadi; T9 erta kerak |
| Render Free uyquga ketishi (birinchi so'rov ~1 daqiqa) | Yuqori | O'rta | Tashqi ping; imtihon vaqti server tomonida hisoblanadi |
| Telegram login domen sozlamasi | O'rta | Yuqori | Development'da test login; T6 erta |
| Vercel Hobby tijorat cheklovi | O'rta | O'rta | Haqiqiy to'lovdan oldin qayta baholash (D32) |
| Test uchun vaqt kam | Yuqori | Yuqori | Muhim mantiqqa (ball, kirish, sessiyalar, import) avtomatik testlar birinchi navbatda |
