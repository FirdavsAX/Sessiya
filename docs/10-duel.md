# 10 — Duel

> Holat: **Backend va frontend tayyor** (issue #63). ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.
> Qoidalar Firdavs tomonidan 2026-12-05 da tasdiqlangan (D92). Savol ekrani Figma "03 · Duel Arena" bo'yicha; qolgan ekranlar Figma'da yo'q, ular mavjud karta va ro'yxatlar bilan minimal qilingan (Firdavs qarori, 2026-12-05) va dizayn kelganda almashtiriladi.

## 1. Qoidalar ✅ (D92)

- **Taklif:** talaba fan bo'yicha duel yaratadi va havola (taklif kodi) oladi. Kod 10 daqiqa amal qiladi, faqat bitta raqib qo'shila oladi. Raqib istalgan universitetdan bo'lishi mumkin. Tasodifiy raqib topish yo'q.
- **Kirish huquqi:** ikkala talabada ham shu fan ochiq bo'lishi shart (`subject_access`; faqat bepul namuna yetmaydi). Fan katalogda ko'rinadigan bo'lishi kerak. Fanda kamida 25 ta nashr qilingan savol bo'lmasa, duel yaratilmaydi.
- **Tayyorlik:** raqib qo'shilgach holat `READY` bo'ladi. Ikkalasi "Tayyor"ni bosishi kerak, muddat 2 daqiqa. Muddat o'tsa duel bekor qilinadi (natija va ball yo'q).
- **Savollar:** start paytida server 25 ta tasodifiy nashr qilingan savolni tanlaydi va saqlaydi. Nuqtali savollar (`HOTSPOT`, D141) olinmaydi va 25 taga ham hisoblanmaydi. Ikkalasiga bir xil savollar, bir xil tartibda, variantlar ham bir xil tartibda. Keyingi duellarda savollar takrorlanishi mumkin.
- **Vaqt:** har savolga alohida 30 soniya. Umumiy vaqt chegarasi yo'q. Muddat serverda absolyut vaqt sifatida saqlanadi.
- **Javob:** tanlash va yuborish alohida amal. Server qabul qilgan javob yakuniy, o'zgartirib yoki qayta yuborib bo'lmaydi. Har savolga bitta javob.
- **Tanlash soni (D105):** har savolda nechta variant tanlash kerakligi ko'rsatiladi (`correctCount` — to'g'ri variantlar soni, qaysilari emas; bittalik savolda 1). Javob aynan shuncha variantdan iborat bo'lishi kerak: ko'p ham, kam ham server tomonidan rad etiladi (400). Ikkala o'yinchiga bir xil qoida.
- **Ko'rsatish (D105):** birinchi javob raqibga ko'rsatilmaydi (to'g'ri-noto'g'riligi ham). Ikkalasi javob berishi bilan darhol ikkala javob va to'g'ri javob ko'rsatiladi. Bittasi javob bermasa, 30 soniyadan keyin javobsiz o'yinchi noto'g'ri hisoblanadi. Natija ikkala o'yinchiga **5 soniya** ko'rsatiladi (javob qabul qilinmaydi), keyin server keyingi savolni boshlaydi; 25-savol natijasidan keyin duel yakunlanadi.
- **Aloqa uzilishi:** duelni to'xtatmaydi, vaqt davom etadi. Qaytgan o'yinchi joriy savol, qolgan vaqt va o'z javobini oladi, raqibning yashirin javobini emas. Yakunlangan duel natijasini keyin ham ko'rish mumkin.
- **Erta yakun yo'q:** duel doim 25 savoldan o'tadi.
- **G'olib:** ko'proq to'g'ri javob. Teng bo'lsa — faqat to'g'ri javob berilgan savollardagi jami javob vaqti kamroq bo'lgan. U ham teng bo'lsa — durang. Vaqt server vaqti bilan o'lchanadi.
- **Bekor qilish (D94):** boshlanishidan oldin faqat yaratgan talaba duelni bekor qila oladi (`CREATOR_CANCELLED`), natija va ball yo'q.
- **Chiqish:** duel davomida "Chiqish" tasdiqlash oynasi bilan. Tasdiqlansa — texnik mag'lubiyat, raqib g'olib. Tarmoq uzilishi chiqish hisoblanmaydi.
- **Ball yo'q (D139):** natija faqat g'olib, mag'lub yoki durang.
- Ko'p javobli savol faqat barcha to'g'ri variantlar aniq tanlanganda to'g'ri hisoblanadi.

## 2. Holatlar

```
WAITING_FOR_OPPONENT → READY        (raqib qo'shildi)
WAITING_FOR_OPPONENT → CANCELLED    (taklif muddati, INVITE_EXPIRED)
READY → IN_PROGRESS                 (ikkalasi tayyor)
READY → CANCELLED                   (2 daqiqa, READY_TIMEOUT; yoki savollar 25 tadan kam, NOT_ENOUGH_QUESTIONS)
WAITING_FOR_OPPONENT / READY → CANCELLED  (yaratgan bekor qildi, CREATOR_CANCELLED)
IN_PROGRESS → COMPLETED             (25-savol natijasidan keyin yoki texnik mag'lubiyat)
```

`IN_PROGRESS` ichida har savol ikki bosqichdan o'tadi (D105, yangi ustun yo'q):

```
savol   (revealed_at yo'q)  → natija: ikkalasi javob berdi yoki deadline_at
natija  (revealed_at bor)   → revealed_at + 5 s: keyingi savol (yangi 30 s) yoki COMPLETED
```

`result`: `PLAYER_ONE_WON` (yaratgan), `PLAYER_TWO_WON` (raqib), `DRAW`, `TECHNICAL_DEFEAT` (+ `winnerId`, `exitedById`). Boshqa o'tishlar rad etiladi (409).

## 3. Ma'lumotlar

| Jadval | Mazmuni |
|--------|---------|
| `duels` | yaratgan va raqib (shuning uchun ko'pi bilan 2 o'yinchi), fan, taklif kodi (128 bit tasodifiy) va muddati, holat, tayyorlik vaqtlari, `current_position`, natija, to'g'ri javoblar soni va vaqti, `winner_points` (D139 dan oldingi tarix, endi yozilmaydi), tugash vaqti |
| `duel_questions` | (duel, tartib raqami) → savol, variantlar tartibi, savol boshlangan va tugaydigan vaqt, ko'rsatilgan vaqt. Start'da yoziladi, keyin o'zgarmaydi |
| `duel_answers` | (duel, tartib raqami, o'yinchi) bo'yicha noyob: tanlangan variantlar, to'g'riligi, javob vaqti (ms), yuborilgan vaqt. Qator yo'q = javob berilmagan |

Savol matni ko'chirilmaydi: nashr qilingan savol o'zgartirilmaydi (tuzatish yangi nusxa orqali), shuning uchun havola yetarli.

Har o'zgarish duel qatorini `SELECT ... FOR UPDATE` bilan qulflaydi: taklifni egallash, start, javob, keyingi savolga o'tish va yakunlash ketma-ket bajariladi, ikki marta bo'lmaydi.

## 4. Vaqt va xarajat

- Har soniyada bazaga yozilmaydi. Yoziladi faqat: yaratish, qo'shilish, tayyorlik, start (25 qator), har javob, har savol almashinuvi, yakun.
- Har ochiq duel uchun bitta xotiradagi `setTimeout` — keyingi muddatga. Server qayta ishga tushsa, ochiq duellar bazadagi muddatlar bo'yicha qayta rejalashtiriladi. Bundan tashqari har o'qish va har amal o'tib ketgan muddatni o'zi qo'llaydi, shuning uchun duel qotib qolmaydi. Ikki instance ham xavfsiz (qulf).
- Uzoq uzilishdan keyin muddati o'tgan savol shu paytda ochiladi, natija to'liq 5 soniya ko'rsatiladi, keyingi savol shundan keyin yangi 30 soniya oladi.

## 5. API

REST (`/api`, sessiya cookie bilan):

| Metod | Yo'l | Izoh |
|-------|------|------|
| POST | `/duels` `{ subjectId }` | → `{ id, inviteCode, inviteExpiresAt }` |
| GET | `/duels` | foydalanuvchining yakunlangan va bekor qilingan duellari |
| GET | `/duels/invite/:code` | taklif: fan, yaratgan, muddat, `open` |
| POST | `/duels/invite/:code/join` | qo'shilish → holat |
| GET | `/duels/:id` | joriy holat (qayta ulanishda ham) |
| POST | `/duels/:id/ready` | tayyor |
| POST | `/duels/:id/answer` `{ position, optionIds }` | yakuniy javob |
| POST | `/duels/:id/cancel` | faqat yaratgan, boshlanishidan oldin (D94) |
| POST | `/duels/:id/exit` `{ confirm: true }` | faqat tasdiqlash oynasidan keyin; texnik mag'lubiyat |

Socket.IO (namespace `/duel`, API manziliga to'g'ridan-to'g'ri):
- Ulanish: `auth: { ticket }` — `POST /api/auth/ws-ticket` dan (30 soniya, bir martalik, D52). Har qayta ulanishda yangi ticket olinadi (`auth` funksiya sifatida).
- Mijoz → server: `duel:join-room { duelId }`, `duel:sync { duelId }` → ack `{ state }` yoki `{ error }`. Faqat duel o'yinchilari xonaga kiradi.
- Server → mijoz: `duel:state { changes, state }` — har tasdiqlangan o'zgarishdan keyin, har o'yinchiga o'z holati. `changes`: `opponent-joined`, `ready-updated`, `started`, `answer-accepted`, `revealed`, `next-question`, `completed`, `cancelled`. Holat ekran uchun har doim to'liq, shuning uchun takroriy yoki o'tkazib yuborilgan hodisa muammo emas.
- Amallar (tayyor, javob, chiqish) REST orqali: bitta yo'l, cookie autentifikatsiyasi va odatiy validatsiya. Socket faqat holatni yetkazadi.

Holat (`DuelView`)da: `current` (savol, variantlar, `correctCount`, `startedAt`, `deadlineAt`, o'z javobi), `revealed` (ikkala javob, to'g'ri variantlar, izoh: duel davomida faqat natija bosqichidagi savol, tugagach hamma o'ynalgan savol), `tally` (`{ answered, you, opponent }` — shu paytgacha ko'rsatilgan savollar va har birining to'g'ri javoblari soni; har holatda eski savollarni qayta yubormaslik uchun), `revealing` (`{ position, nextAt }` — natija bosqichi: `current` yo'q, `revealed` dagi savol ko'rsatiladi, `nextAt` da server keyingi savolni boshlaydi), `serverTime` (mijoz soat farqini to'g'rilash uchun). To'g'ri javob va raqibning javobi faqat ko'rsatish bosqichidan keyin keladi. Ichki foydalanuvchi id'lari yuborilmaydi (rollar: `PLAYER_ONE`/`PLAYER_TWO`).

## 6. Ochiq savollar ❓

| # | Savol | 💡 Taklif |
|---|-------|-----------|
| DQ-C | Tayyorlik bosqichida raqib chiqib ketsa? | Hozir 2 daqiqa kutib bekor bo'ladi; qo'shimcha qoida kerak emas |
| DQ-D | Bir vaqtda nechta ochiq duel? | Har talabaga bitta ochiq duel (yaratgan yoki qatnashgan) |
| DQ-F | Figma'da yo'q ekranlar | Arena (fan tanlash, tarix), kutish va havola, taklif sahifasi, tayyorlik, javob ko'rsatish bloki, natija, chiqish oynasi — hozir minimal, dizayn kerak. Figma'dagi «Savol 6 / 10» o'rniga 25 savol |

## 7. Sozlash (deploy)

- API: `WEB_URL` — sayt manzili; Socket.IO faqat shu manbadan (va `WEB_EXTRA_ORIGINS` dagi manzillardan, D118) ulanishga ruxsat beradi (development'da `http://localhost:3000`).
- Web: Socket.IO manzili `API_ORIGIN` (rewrite ishlatadigan Render manzili) dan olinadi; yangi o'zgaruvchi kerak emas.

## 8. Web sahifalari

- `/arena` — fan tanlab duel yaratish, duellar tarixi.
- `/arena/taklif/[code]` — taklif havolasi: qo'shilish. Duel o'yinchisi (yaratgan yoki qo'shilgan raqib, masalan brauzerni yopib qaytganda) havolani ochsa, to'g'ridan-to'g'ri duel sahifasiga o'tadi; boshqalar uchun API duelni ko'rsatmaydi.
- `/arena/duel/[id]` — kutish (havola), tayyorlik, savol (Figma), savol natijasi (5 s), natija, bekor qilingan duel. Socket ulanmasa ham muddat o'tgach sahifa holatni REST orqali yangilaydi.
