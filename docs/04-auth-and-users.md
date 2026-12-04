# 04 — Autentifikatsiya, sessiyalar va profil

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol (savollar 01-decisions.md da jamlangan).

## 1. Login ✅ (D8, D19)

- Faqat **Telegram Login Widget** orqali, oddiy web saytda. Mini App yo'q.
- Login sahifasi dizayni Figma'da.
- Telegram bot hali yo'q; ishga tushirishdan oldin BotFather'da yaratiladi va sayt domeni botga ulanadi (`/setdomain`). Bot tokeni faqat server `.env` faylida saqlanadi.

### Oqim

1. Talaba "Telegram orqali kirish" tugmasini bosadi, Telegram oynasida tasdiqlaydi.
2. Brauzer Telegram imzolagan ma'lumotni (`id`, ism, username, rasm, `auth_date`, `hash`) API'ga yuboradi.
3. API imzoni bot tokeni bilan tekshiradi (HMAC-SHA256) va `auth_date` 24 soatdan eski emasligini tekshiradi.
4. Telegram `id` bo'yicha foydalanuvchi topiladi yoki yangisi yaratiladi.
5. Yangi sessiya ochiladi, sessiya cookie'si o'rnatiladi.
6. Profil to'ldirilmagan bo'lsa, talaba profil (onboarding) sahifasiga yo'naltiriladi.

## 2. Sessiyalar ✅ (D52, P4)

- Login'dan keyin API tasodifiy token yaratadi va uni `HttpOnly; Secure; SameSite=Lax` cookie'ga yozadi (`Domain` atributisiz, 30 kun). Bazada faqat SHA-256 xeshi saqlanadi. JWT va refresh token yo'q.
- Har so'rovda sessiya bazadan tekshiriladi: yopilgan, muddati o'tgan yoki bloklangan foydalanuvchining sessiyasi darhol ishlamay qoladi.
- `last_used_at` faqat oldingi yangilanishdan 5 daqiqadan ko'p o'tgan bo'lsa yangilanadi (bazaga yozuvni kamaytirish uchun).
- GET so'rovlar holatni o'zgartirmaydi; holat o'zgartiruvchi amallar POST/PATCH/DELETE bilan (SameSite=Lax himoyasi shunga tayanadi).
- Next.js server komponentlari API'ga so'rovda kelgan cookie'ni uzatadi.
- Chiqish (logout) sessiyani `revokedAt` bilan yopadi va cookie'ni o'chiradi.
- Duel (Socket.IO) uchun keyin qisqa muddatli "ws-ticket" endpoint qo'shiladi.
- ✅ Bitta foydalanuvchiga **ko'pi bilan 3 ta faol sessiya** (D9).
- ✅ 4-qurilmadan kirilganda **eng uzoq ishlatilmagan sessiya avtomatik yopiladi** va u qurilma keyingi so'rovda login sahifasiga qaytadi.
- Talaba "Mening qurilmalarim" bo'limida faol sessiyalarni ko'radi va istalganini yopa oladi.
- Bloklangan foydalanuvchi (`BLOCKED`) kira olmaydi, faol sessiyalari yopiladi.

## 3. Development uchun test login 💡 (P5)

Telegram widget `localhost` da ishlamaydi. Faqat `NODE_ENV=development` va `AUTH_DEV_LOGIN_ENABLED=true` bo'lganda ishlaydigan test login bo'ladi. Production'da kod darajasida o'chirilgan.

## 4. Rollar ✅ (D20)

`STUDENT`, `ADMIN`, `SUPER_ADMIN`. Endpoint'lar rol bilan himoyalanadi; `SUPER_ADMIN` hamma narsaga kira oladi. Birinchi `SUPER_ADMIN` (Firdavs) server buyrug'i orqali tayinlanadi, keyingi adminlarni u panel orqali tayinlaydi.

## 5. Talaba profili ✅ (D33, D34)

Profil ataylab minimal. Tavsiya etilgan maydonlar (Q30):

| Maydon | Majburiy? | Nega kerak |
|--------|-----------|------------|
| Universitet | Ha | Talabaga o'z universiteti fanlarini ko'rsatish; keyinchalik universitet ichidagi reyting |
| Yo'nalish | Ha | Talabani aniqlash va keyingi statistika uchun. Fan tavsiyasi yo'q (D55). Fakultet alohida so'ralmaydi: yo'nalish orqali aniqlanadi (interfeysda fakultet faqat ro'yxatni qisqartirish uchun filtr) |
| Kurs (1–7) | Ha | Fanlarni tartiblash uchun. Bazada 1–7 oralig'i tekshiriladi |

Ism va rasm Telegram'dan avtomatik olinadi (ism o'zgartirilishi mumkin), ular "akademik" maydon emas.

Muhim qoidalar:
- ✅ Profil **hech narsani cheklamaydi**: talaba istalgan fanni, istalgan kurs uchun sotib ola oladi (D34).
- ✅ Profil o'zgarsa (universitet ham), xaridlar va kirish huquqlari o'zgarmaydi.
- ✅ Akkauntni o'chirish faqat admin orqali; talaba uchun o'chirish tugmasi yo'q (D36).
