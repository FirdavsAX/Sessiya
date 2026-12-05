# 10 — Duel

> Holat: **Qoralama** (issue #63). ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.
> O'yin mantiqi va ekranlar shu hujjatdagi savollar tasdiqlangach va Figma'da Duel ekranlari paydo bo'lgach qilinadi (D88 kabi: dizaynsiz yangi ekran yo'q).

## 1. Allaqachon kelishilgan ✅

- Real-time aloqa: **Socket.IO** (D4).
- Points: faqat **g'olib** har to'liq to'g'ri javobi uchun **2.4** oladi, yutqazgan 0 (08-hujjat, 2-bo'lim). Qiymat kodda bitta konstanta.
- Exam Score va points alohida hisoblanadi; points urinish yakunlanganda bir marta `test_attempts.points_awarded` ga yoziladi va keyin o'zgarmaydi (D54, D82).
- Arena tabi hozircha "Tez kunda" sahifasi; reytingdagi Wins/Losses ustunlari Duel bilan birga qo'shiladi (D61).
- Duel'da Shadow yo'q (D44).
- Socket.IO ulanishi Vercel rewrite orqali o'tmaydi, to'g'ridan-to'g'ri Render manziliga boradi; cookie u yerga bormaydi, shuning uchun **ws-ticket** ishlatiladi (D52). 3-bo'lim.

## 2. Ochiq savollar ❓ (har biriga taklifim 💡)

| # | Savol | 💡 Taklif |
|---|-------|-----------|
| DQ1 | Raqib qanday topiladi? | Tasodifiy: shu fanda navbatda turgan boshqa talaba. Do'stni taklif qilish keyin |
| DQ2 | Qaysi fanlar? | Faqat talabada ochilgan (sotib olingan) fan; ikkala talabada ham shu fan ochiq bo'lishi kerak |
| DQ3 | Savollar soni va vaqt | 10 savol, har biriga 20 soniya; ikkalasiga bir xil savollar bir xil tartibda |
| DQ4 | G'olib qanday aniqlanadi? | Ko'proq to'liq to'g'ri javob; teng bo'lsa umumiy javob vaqti kamrog'i |
| DQ5 | Durang (to'g'ri javoblar ham, vaqt ham teng) | Ikkalasiga ham 0 ball, durang sifatida yoziladi |
| DQ6 | Talaba chiqib ketsa yoki aloqa uzilsa | 30 soniya qaytish imkoni; qaytmasa yutqazgan hisoblanadi, raqib g'olib (o'z to'g'ri javoblari uchun 2.4 dan) |
| DQ7 | Raqib topilmasa | 60 soniya kutish, keyin "Raqib topilmadi" va navbatdan chiqish |
| DQ8 | Duel natijasi reytingga qanday ta'sir qiladi | Faqat g'olib points'i (yuqoridagi qoida) + profil/reytingda Wins/Losses (D61) |
| DQ9 | Kunlik cheklov kerakmi (ball "dehqonchiligi"ga qarshi) | Bir xil raqib bilan kuniga ko'pi bilan 3 ta ball beradigan duel |
| DQ10 | Ekranlar | Figma'da: navbat/kutish, duel savol ekrani (raqib holati bilan), natija. Dizayn kerak |

## 3. ws-ticket ✅ (D52, kodda bor)

- `POST /api/auth/ws-ticket` (sessiya cookie bilan, rewrite orqali) → `{ ticket, expiresAt }`.
- Ticket tasodifiy, **30 soniya** amal qiladi va **bir marta** ishlaydi. Bazada faqat SHA-256 xeshi (`ws_tickets` jadvali), sessiyaga bog'langan: sessiya yopilsa yoki foydalanuvchi bloklansa ticket ishlamaydi.
- Sahifa Socket.IO ulanishida ticket'ni handshake'da beradi; server `WsTicketsService.consume()` bilan tekshiradi. Bir ticket bilan ikki parallel ulanishdan faqat bittasi o'tadi.
- Yangi ticket berilganda shu sessiyaning ishlatilgan va muddati o'tgan ticket'lari o'chiriladi.
- Socket.IO gateway (`@nestjs/websockets`, `socket.io`) va CORS (faqat web manzili uchun) o'yin mantiqi bilan birga qo'shiladi.

## 4. Ma'lumotlar (💡, o'yin vazifasida)

Taklif: Duel jadvali (`subjectId`, holat, savollar tartibi, boshlanish/tugash vaqti, `winnerId?`) va har ishtirokchi uchun mavjud `test_attempts` qatori (mode `DUEL`), shunda points yana faqat `points_awarded` da qoladi. Jadvallar o'yin mantiqi vazifasida, o'z migratsiyasi bilan qo'shiladi.
