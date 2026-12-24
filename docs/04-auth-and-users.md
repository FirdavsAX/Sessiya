# 04 — Autentifikatsiya, sessiyalar va profil

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol (savollar 01-decisions.md da jamlangan).

## 1. Login ✅ (D8, D19, D62)

- Faqat Telegram orqali: saytda **Telegram bot** bilan (pastdagi oqim), Telegram ichida **Mini App** bilan (avtomatik, D137).
- Telegram Login Widget ishlatilmaydi: 2026-yilda uning tasdiqlash xabari ko'p hollarda yetib kelmadi (D62).
- Login sahifasi dizayni Figma'da.
- Bot: `@sessiya_app_bot`. Bot tokeni va webhook siri faqat server muhitida (Render env) saqlanadi.

### Oqim

0. Kirmagan foydalanuvchi himoyalangan sahifani ochsa (masalan, Telegram'da ulashilgan havola), `/login?next=<sahifa>` ga yo'naltiriladi (D102).
1. Talaba "Telegram orqali kirish" tugmasini bosadi. API bir martalik kirish so'rovi yaratadi: maxfiy kalit brauzerga `HttpOnly` cookie (`__Host-tglogin`) bo'lib yoziladi, bazada faqat SHA-256 xeshi saqlanadi; `next` (faqat shu saytdagi yo'l) so'rovga yoziladi; brauzerga `t.me/<bot>?start=<kod>` havolasi qaytadi. So'rov 5 daqiqa amal qiladi.
   Telegram ilovasi o'rnatilmagan, faqat web.telegram.org'da kirgan talaba uchun asosiy tugma ostida kichik «Telegram Web orqali kirish» havolasi bor: xuddi shu so'rov, bot Telegram Web K'da ochiladi (D110).
2. Telegram'da bot ochiladi, talaba **Start** bosadi. Bot "Kirishni tasdiqlash" tugmali xabar yuboradi.
3. Talaba tasdiqlaydi. Telegram bu bosishni webhook orqali API'ga yuboradi (`X-Telegram-Bot-Api-Secret-Token` sarlavhasi tekshiriladi). Telegram `id` bo'yicha foydalanuvchi topiladi yoki yangisi yaratiladi va so'rovga bog'lanadi. Bot xabarni "Kirish tasdiqlandi" ga almashtiradi va `WEB_URL` berilgan bo'lsa "🌐 Saytga qaytish" tugmasini qo'shadi: u `/login#h=<bir martalik token>` ni ochadi (D102; token fragmentda, server loglariga tushmaydi, D117).
4. Kirishni boshlagan sahifa shu vaqt davomida har 2 soniyada so'rov holatini tekshiradi (cookie bilan). Tasdiqlangan so'rov **bir marta** sessiyaga almashtiriladi, sessiya cookie'si o'rnatiladi va talaba `next` sahifasiga o'tadi.
5. Botdagi tugma Telegram tanlagan brauzerda ochiladi — ko'pincha boshqa brauzer (telefonda Telegram'ning ichki brauzeri yoki tizim brauzeri); Telegram kirishni boshlagan tabni qayta ocha olmaydi. Shuning uchun `/login#h=` sahifasi: avval shu brauzer cookie'si bilan tekshiradi (tugma o'sha brauzerda ochilsa, ikkinchi sessiya ochilmaydi), bo'lmasa tokenni `POST /api/auth/telegram/handoff` orqali sessiyaga almashtiradi va `next` sahifasiga o'tadi. Token tasdiqdan keyin 5 daqiqa, bir marta ishlaydi; eskirgan yoki ishlatilgan bo'lsa "Kirish havolasi eskirgan yoki ishlatilgan" ko'rsatiladi va yangi kirish tugmasi tayyorlanadi.
6. Profil to'ldirilmagan bo'lsa, talaba profil (onboarding) sahifasiga yo'naltiriladi. Profilni birinchi marta saqlash uchun «Foydalanish shartlari» va «Platforma qoidalari»ga rozilik belgisi majburiy; rozilik vaqti va versiyasi `users` jadvalida saqlanadi (D111).

Maxfiy kalit faqat kirishni boshlagan brauzerda bo'lgani uchun, `t.me` havolasini ko'rgan boshqa odam u orqali sessiya ola olmaydi. Botdagi tugma tokeni faqat tasdiqlagan talabaning shaxsiy chatida ko'rinadi; xabar 5 daqiqa ichida boshqaga yuborilsa, u bir marta kira oladi — shuning uchun token qisqa muddatli va bir martalik. Bot xabari talabaga tugmani faqat o'zi saytda kirishni boshlagan bo'lsa bosishni eslatadi.

### Mini App oqimi (D137)

1. Talaba botdagi «Asosanni ochish» yoki menyu tugmasini bosadi, Telegram `WEB_URL/tg` ni ochadi.
2. Sahifa `initData` ni `POST /api/auth/telegram/miniapp` ga yuboradi. API imzoni (`hash`, HMAC-SHA256, bot tokeni) va vaqtni (`auth_date`, 10 daqiqa) tekshiradi, foydalanuvchini topadi yoki yaratadi va sessiya cookie'sini o'rnatadi. Shu odamning amaldagi sessiyasi bo'lsa, yangisi ochilmaydi.
3. Talaba `?next=` sahifasiga yoki bosh sahifaga, profili bo'lmasa onboarding'ga o'tadi. Sessiya tugasa, `/login` uni botsiz shu oqimga qaytaradi.

`/tg` oddiy brauzerda ochilsa `/login` ga yo'naltiradi; Telegram Web'da (freym) saytni alohida oynada ochish tugmasini ko'rsatadi.

## 2. Sessiyalar ✅ (D52, P4)

- Login'dan keyin API tasodifiy token yaratadi va uni `HttpOnly; Secure; SameSite=Lax` cookie'ga yozadi (`Domain` atributisiz, 30 kun; ADMIN va SUPER_ADMIN uchun 24 soat, D113). Bazada faqat SHA-256 xeshi saqlanadi. JWT va refresh token yo'q.
- Har so'rovda sessiya bazadan tekshiriladi: yopilgan, muddati o'tgan yoki bloklangan foydalanuvchining sessiyasi darhol ishlamay qoladi.
- `last_used_at` faqat oldingi yangilanishdan 5 daqiqadan ko'p o'tgan bo'lsa yangilanadi (bazaga yozuvni kamaytirish uchun).
- GET so'rovlar holatni o'zgartirmaydi; holat o'zgartiruvchi amallar POST/PATCH/DELETE bilan (SameSite=Lax himoyasi shunga tayanadi).
- Next.js server komponentlari API'ga so'rovda kelgan cookie'ni uzatadi.
- Chiqish (logout) sessiyani `revokedAt` bilan yopadi va cookie'ni o'chiradi.
- Duel (Socket.IO) uchun `POST /auth/ws-ticket`: 30 soniyalik, bir martalik ticket, bazada xeshi (`ws_tickets`), sessiyaga bog'langan. Batafsil: 10-duel.md.
- ✅ Bitta foydalanuvchiga **ko'pi bilan 3 ta faol sessiya** (D9). Bitta Telegram login ochgan sessiyalar (sahifa va botdagi «Saytga qaytish» tugmasi) bitta qurilma hisoblanadi (D129).
- ✅ 4-qurilmadan kirilganda **eng uzoq ishlatilmagan sessiya avtomatik yopiladi** va u qurilma keyingi so'rovda login sahifasiga qaytadi.
- ✅ Shunda bot talabaga xabar yuboradi: qaysi qurilmadan kirildi va qaysi qurilma chiqarildi. Akkaunt boshqa odamga berilgan bo'lsa, egasi buni darhol ko'radi.
- ✅ **«Qurilmalarim»** (Profil sahifasi, #64): talaba faol sessiyalarini ko'radi (qurilma: brauzer · OS, kirgan yoki oxirgi faollik vaqti, «Shu qurilma» belgisi) va boshqa istalgan qurilmani yoki hammasini birdaniga chiqaradi (`revokeReason = REVOKED_BY_USER`). IP manzil va to'liq User-Agent ko'rsatilmaydi. Joriy qurilma oddiy «Chiqish» bilan chiqadi. API: `GET /me/sessions`, `DELETE /me/sessions/:id` (boshqa foydalanuvchining sessiyasi 404), `POST /me/sessions/revoke-others`. Figma'da hali ekran yo'q: profil sahifasining mavjud ro'yxat qatorlari ishlatildi.
- Bloklangan foydalanuvchi (`BLOCKED`) kira olmaydi, faol sessiyalari yopiladi.

## 3. Development uchun test login 💡 (P5)

Telegram webhook `localhost` ga yetib kelmaydi. Faqat `NODE_ENV=development` va `AUTH_DEV_LOGIN_ENABLED=true` bo'lganda ishlaydigan test login bo'ladi. Production'da kod darajasida o'chirilgan.

## 4. Rollar ✅ (D20, D104)

`STUDENT`, `AGENT`, `TEACHER`, `ADMIN`, `SUPER_ADMIN`. `AGENT`: sotuv vakili, admin emas: admin panelga kira olmaydi, o'z paneli `/agent` (D104, savol tuzatish D108). `TEACHER` (O'qituvchi): admin biriktirgan fanlar uchun Sessiya Savolchi ilovasida savol yozadi va tekshiruvga yuboradi, admin panel va agent paneliga kira olmaydi; har qanday admin talabani o'qituvchi qiladi va o'qituvchilikdan oladi (D126). Har qanday admin talabani agent qiladi va agentlikdan oladi. Endpoint'lar rol bilan himoyalanadi; `SUPER_ADMIN` hamma narsaga kira oladi. Birinchi `SUPER_ADMIN` (Firdavs) server buyrug'i orqali tayinlanadi, keyingi adminlarni panelning "Foydalanuvchilar" sahifasida tayinlash mumkin: har qanday admin talabani admin qiladi, adminlikdan olishni faqat `SUPER_ADMIN` qiladi (D67).

## 5. Talaba profili ✅ (D33, D34)

Profil ataylab minimal. Tavsiya etilgan maydonlar (Q30):

| Maydon | Majburiy? | Nega kerak |
|--------|-----------|------------|
| Universitet | Ha | Talabaga o'z universiteti fanlarini ko'rsatish; keyinchalik universitet ichidagi reyting |
| Yo'nalish | Ha | Talabani aniqlash va keyingi statistika uchun. Fan tavsiyasi yo'q (D55). Fakultet yo'q (D63) |
| Kurs va semestr | Ha | Yo'nalishdagi admin qo'shgan "N-kurs M-semestr" variantlaridan biri (D63). Fanlar semestrga bog'liq |

Ism va rasm Telegram'dan avtomatik olinadi (ism o'zgartirilishi mumkin), ular "akademik" maydon emas.

Muhim qoidalar:
- ✅ Profil **hech narsani cheklamaydi**: talaba istalgan fanni, istalgan kurs uchun sotib ola oladi (D34).
- ✅ Profil o'zgarsa (universitet ham), xaridlar va kirish huquqlari o'zgarmaydi.
- ✅ Akkauntni o'chirish faqat admin orqali; talaba uchun o'chirish tugmasi yo'q (D36).

## Asosan Savolchi: o'rnatish kodi (D127)

Kompyuter ilovasi (o'qituvchilar savol yozadi) bitta o'rnatuvchi bilan tarqatiladi va admin bergan bir martalik o'rnatish kodi bilan ochiladi.

1. Admin foydalanuvchi kartasida ("Savolchi" bloki) kod beradi. Kod bir marta ko'rsatiladi, `XXXX-XXXX-XXXX-XXXX` ko'rinishida, 72 soat amal qiladi. Foydalanuvchi oldin saytga Telegram orqali kirgan va unga o'qituvchi yoki agent roli berilgan bo'lishi kerak.
2. Ilova birinchi ochilganda kodni so'raydi va tekshiradi (`POST /api/auth/desktop/code/check`).
3. Foydalanuvchi odatdagidek Telegram orqali kiradi; ilova sessiya cookie'sini saqlaydi.
4. Ilova `POST /api/auth/desktop/activate` bilan kompyuterni faollashtiradi va faollashtirish tokenini oladi; keyin har so'rovda `X-Savolchi-Activation` sarlavhasini yuboradi.
5. Keyingi kirishlar faqat Telegram orqali; o'sha kompyuterga yangi kod kerak emas. Admin kompyuterni bekor qilsa, ilova yana kod so'raydi.

Login va parol yo'q. Kod kirish vositasi emas: u faqat bitta kompyuterni Telegram orqali tasdiqlangan bitta foydalanuvchiga bog'laydi, boshqa akkaunt bilan ishlamaydi.

