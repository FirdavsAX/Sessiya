# 08 — Competitive points va reytinglar

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.
> Readiness Score va murakkab reyting formulalari (Elo, Glicko-2, so'nish, og'irliklar) yo'q (D42, D46).

## 1. Ikki alohida hisob — aralashtirilmaydi

| | **Sessiya natijasi** | **Competitive points** |
|--|---------------------|------------------------|
| Nima | Bitta sessiyaning bahosi | Foydalanuvchining umumiy to'planadigan hisobi |
| Qaysi rejimlar | Exam, Practice, Shadow (Endless — statistika) | Faqat o'tgan Exam Simulation (keyin Duel g'olibi) |
| Qisman ball | Bor: 1.2 to'g'ri javoblar orasida teng bo'linadi (D26) | Yo'q: faqat to'liq to'g'ri javob |
| O'tmagan imtihon (<70%) | Saqlanadi va ko'rsatiladi | 0 — reytingga qo'shilmaydi |
| Nimaga ta'sir qiladi | Faqat shu sessiya ("25.6 / 30 · 85.3% · O'tdi") | Universitet reytingi va profildagi ballar |
| Hujjat | 05 | Shu hujjat |

Kodda ham ikkalasi alohida funksiya va alohida maydonlarda: sessiya natijasi `TestAttempt.score` da, points esa faqat `PointTransaction` jurnalida.

Misollar:
- 20 ta to'liq to'g'ri, 2 ta ko'p javobli savolda 3 tadan 2 tasi topilgan: natija 20 × 1.2 + 2 × 0.8 = **25.6 / 30 (85.3%) → o'tdi**; points 20 × 1.2 = **+24**.
- 15 ta to'liq to'g'ri, qolganlari noto'g'ri: natija **18 / 30 (60%) → o'tmadi**; points **0** (natija saqlanadi va ko'rsatiladi).

## 2. Points qoidalari ✅ (D45, D48)

| Faoliyat | Har to'liq to'g'ri javob uchun |
|----------|-------------------------------:|
| Exam Simulation (faqat o'tgan, ≥70%) | 1.2 |
| Duel (keyin) — faqat g'olib | 2.4 |
| Practice, Shadow, Endless, All Questions, bepul namuna | 0 — points bermaydi |

- Bitta va ko'p javobli savol to'liq to'g'ri bo'lsa, bir xil (1.2).
- Duel (keyin): faqat **g'olib** har to'liq to'g'ri javobi uchun 2.4 oladi; yutqazgan 0. Durang qoidasi Duel hujjatida kelishiladi.
- Takroriy imtihonlar ham ball beradi; urinishlar soniga chegara yo'q (MVP, D45). Kuzatib boramiz.
- Ball imtihon **yakunlanganda** bir marta beriladi (imtihon davomida javob o'zgartirilishi mumkin, D29), faqat imtihon o'tgan bo'lsa. Vaqti tugab avtomatik yakunlangan imtihon ham shu qoida bo'yicha.
- O'tmagan imtihon uchun jurnalga yozuv qo'shilmaydi; natijasi `TestAttempt` da saqlanadi.
- Faqat backend hisoblaydi va saqlaydi; frontend faqat ko'rsatadi.
- Qiymatlar (1.2, 2.4) kodda bitta joyda konstanta sifatida; o'zgartirish bitta qator.

## 3. Ma'lumotlar tuzilmasi

### PointTransaction — ballar jurnali (yagona haqiqat manbai)

| Maydon | Izoh |
|--------|------|
| `userId` | |
| `subjectId` | Ball qaysi fanga tegishli (profilda fan bo'yicha ko'rsatish uchun) |
| `activity` | `EXAM_SIMULATION`; keyin `DUEL` |
| `sourceType`, `sourceId` | `ATTEMPT` + urinish id, yoki `ADMIN_ADJUSTMENT` |
| `points` | `Decimal(10,2)`; admin tuzatishi manfiy bo'lishi mumkin |
| `correctCount` | Nechta to'liq to'g'ri javob uchun |
| `createdAt`, `createdById?`, `note?` | Tuzatishda kim va nega |

- **Ikki marta ball berilmaydi:** `(sourceType, sourceId)` noyob indeks. So'rov qayta kelsa yoki server qayta ishga tushsa ham bitta urinish uchun bitta yozuv.
- Yozuvlar o'zgartirilmaydi va o'chirilmaydi. Xato bo'lsa admin tuzatish yozuvi qo'shadi (AdminAction jurnaliga ham yoziladi) — har bir ball tekshiriladi (audit).

### UserSubjectPoints — fan bo'yicha yig'indi

| Maydon | Izoh |
|--------|------|
| `userId`, `subjectId` | Noyob juftlik |
| `totalPoints` | Shu fandagi jami points |

- Jurnal bilan **bitta tranzaksiyada** yangilanadi; istalgan payt jurnaldan qayta hisoblab tekshiriladi.
- Profilda "fanlar bo'yicha ballar" shu jadvaldan (D47).
- **Umumiy points** = foydalanuvchining barcha fanlardagi `totalPoints` yig'indisi. 💡 Tez reyting uchun `User.totalPoints` ham shu tranzaksiyada yangilanadi.

## 4. Reyting ✅ (D47)

**Bitta reyting:** foydalanuvchilar **universitet bo'yicha**, umumiy points bilan. Fakultet, kurs, fan yoki boshqa reyting sahifalari yo'q.

- Universitet talabaning **hozirgi** profilidan olinadi. Talaba universitetini o'zgartirsa, yangi universitet reytingida ko'rinadi; points u bilan qoladi.
- Teng ball bo'lsa, oldinroq shu ballga yetgan talaba yuqorida.
- Reytingda: o'rin, ko'rinadigan ism, rasm, points. Telegram username ko'rsatilmaydi.
- Talaba o'z o'rnini ko'radi, hatto ro'yxatning yuqorisida bo'lmasa ham.
- **Profil:** umumiy points + fanlar bo'yicha taqsimot (`UserSubjectPoints`). Bu reyting points'ining o'zi — bitta raqam, faqat o'tgan imtihonlardan (D47).
- 💡 MVP hajmida reyting so'rov paytida `User.totalPoints` va profil universiteti bo'yicha hisoblanadi (indeks bilan).

## 5. Ta'sirlar

| Nima | Ta'siri |
|------|---------|
| Takroriy imtihon ball beradi | Reyting ko'proq faollikni o'lchaydi; savollar takrorlangani sabab yodlash mumkin. MVP'da qabul qilingan, kuzatiladi |
| Natija va points farq qiladi | Interfeysda aniq yoziladi: "Natija: 25.6 / 30 · +24 ball" |
| Reyting hozirgi profil universiteti bo'yicha | Universitetni o'zgartirib boshqa reytingga o'tish mumkin. MVP uchun qabul qilinadi |
| O'tmagan imtihon points bermaydi | Kuchsiz talaba reytingda ko'rinmasligi mumkin, lekin o'z natijalarini ko'radi |
