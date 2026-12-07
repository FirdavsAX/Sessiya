# 08 — Competitive points va reytinglar

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.
> Readiness Score va murakkab reyting formulalari (Elo, Glicko-2, so'nish, og'irliklar) yo'q (D42, D46).

## 1. Ikki alohida hisob — aralashtirilmaydi

| | **Sessiya natijasi** | **Competitive points** |
|--|---------------------|------------------------|
| Nima | Bitta sessiyaning bahosi | Foydalanuvchining umumiy to'planadigan hisobi |
| Qaysi rejimlar | Exam, Practice, Shadow (Endless — statistika) | Faqat o'tgan Exam Simulation (keyin Duel g'olibi) |
| Qisman ball | Bor: 1.2 to'g'ri javoblar orasida teng bo'linadi (D26) | Bor: o'tgan imtihonda barcha to'plangan ball, kasrlar yaxlitlanmaydi (D83) |
| O'tmagan imtihon (<70%) | Saqlanadi va ko'rsatiladi | 0 — reytingga qo'shilmaydi |
| Nimaga ta'sir qiladi | Faqat shu sessiya ("25.6 / 30 · 85.3% · O'tdi") | Universitet reytingi va profildagi ballar |
| Hujjat | 05 | Shu hujjat |

Kodda ham ikkalasi alohida funksiya va alohida maydonlarda: sessiya natijasi `TestAttempt.score` da, points esa `TestAttempt.pointsAwarded` da (D54).

Misollar:
- 20 ta to'liq to'g'ri, 2 ta ko'p javobli savolda 3 tadan 2 tasi topilgan: natija 20 × 1.2 + 2 × 0.8 = **25.6 / 30 (85.3%) → o'tdi**; points ham **+25.6** (D83).
- 15 ta to'liq to'g'ri, qolganlari noto'g'ri: natija **18 / 30 (60%) → o'tmadi**; points **0** (natija saqlanadi va ko'rsatiladi).

## 2. Points qoidalari ✅ (D83, D48)

| Faoliyat | Points |
|----------|-------:|
| Exam Simulation (faqat o'tgan, ≥70%) | imtihon bali (savol ≤ 1.2, qisman ball bilan) |
| Duel — faqat g'olib (D93) | har to'g'ri javob uchun 2.4 |
| Practice, Shadow, Endless, bepul namuna | 0 — points bermaydi |

- Savol ko'pi bilan 1.2; ko'p javobli savolda 1.2 to'g'ri javoblar soniga teng bo'linadi, topilgan ulushlar qo'shiladi. Kasrlar saqlanadi, yaxlitlanmaydi (D83).
- Duel (D93): faqat **g'olib** har to'liq to'g'ri javobi uchun 2.4 oladi (texnik g'alabada ham); yutqazgan va durang 0, bekor qilingan duel 0. Ball `duels.winner_points` da, yakunlanganda bir marta yoziladi. Reyting va profil: imtihon ballari + duel ballari.
- Takroriy imtihonlar ham ball beradi, lekin cheklovlar bilan (D114, D45 o'rniga):
  - bir fan bo'yicha **Toshkent kuni** (00:00–24:00) ichida ko'pi bilan **8 ta** o'tgan imtihon ball beradi; 9-sidan boshlab natija saqlanadi, `pointsAwarded = 0`;
  - savol boshiga **5 soniyadan tez** yakunlangan imtihon ball bermaydi (natija saqlanadi);
  - Duel: bir xil ikki o'yinchi (kim yaratganidan qat'i nazar) Toshkent kuni ichida ko'pi bilan **10 ta** duelda ball oladi; keyingilarida `winner_points = 0`.
  - Cheklovlar yakunlash paytida bir marta qo'llanadi; avval yozilgan ballar o'zgarmaydi. Konstantalar: `apps/api/src/modules/profile/points-limits.ts`.
- Ball imtihon **yakunlanganda** bir marta beriladi (imtihon davomida javob o'zgartirilishi mumkin, D29), faqat imtihon o'tgan bo'lsa. Vaqti tugaganda talaba sahifada bo'lib avtomatik yuborilgan imtihon ham shu qoida bo'yicha; talaba qaytmagan (EXPIRED) imtihon hisoblanmaydi va points bermaydi (D80).
- O'tmagan imtihonda `pointsAwarded = 0`; natijasi `TestAttempt` da saqlanadi.
- Faqat backend hisoblaydi va saqlaydi; frontend faqat ko'rsatadi.
- Qiymatlar (1.2, 2.4) kodda bitta joyda konstanta sifatida; o'zgartirish bitta qator.

## 3. Ma'lumotlar tuzilmasi ✅ (D54)

Alohida ballar jadvali yo'q. Har urinishda bitta ustun:

| Maydon | Izoh |
|--------|------|
| `test_attempts.points_awarded` | `DECIMAL NOT NULL DEFAULT 0`. Faqat yakunlash tranzaksiyasida yoziladi |

- **Ikki marta ball berilmaydi:** yakunlash `UPDATE test_attempts SET status=..., points_awarded=... WHERE id=... AND status='IN_PROGRESS'` bilan. So'rov qayta kelsa yoki taymer va talaba bir vaqtda yakunlasa ham faqat bittasi o'tadi.
- Yakunlangan urinishning `points_awarded` qiymati hech qachon o'zgarmaydi. MVP'da admin ball tuzatishi yo'q.
- **Fan bo'yicha points** = shu fandagi urinishlar `SUM(points_awarded)`; **umumiy points** = barcha urinishlar yig'indisi. Har ball qaysi urinishdan kelgani ko'rinib turadi (audit).
- Keshlangan yig'indi ustunlari (masalan `User.totalPoints`) faqat sekinlik o'lchanganda, alohida qaror bilan.

## 4. Reyting ✅ (D47)

**Bitta reyting:** foydalanuvchilar **universitet bo'yicha**, umumiy points bilan. Fakultet, kurs, fan yoki boshqa reyting sahifalari yo'q.

- Universitet talabaning **hozirgi** profilidan olinadi. Talaba universitetini o'zgartirsa, yangi universitet reytingida ko'rinadi; points u bilan qoladi.
- Teng ball bo'lsa, oldinroq shu ballga yetgan talaba yuqorida.
- Reytingda: o'rin, ko'rinadigan ism, rasm, points. Telegram username ko'rsatilmaydi.
- Talaba o'z o'rnini ko'radi, hatto ro'yxatning yuqorisida bo'lmasa ham.
- Reytingdagi talabani bosib uning profilini ko'rish mumkin: ism, rasm, universitet, umumiy points va fanlar bo'yicha points. Natijalar va xaridlar ko'rinmaydi (D68).
- **Profil:** umumiy points + fanlar bo'yicha taqsimot (`SUM` fan bo'yicha). Bu reyting points'ining o'zi — bitta raqam, faqat o'tgan imtihonlardan (D47).
- MVP hajmida reyting so'rov paytida `SUM(points_awarded)` va profil universiteti bo'yicha hisoblanadi.

## 5. Ta'sirlar

| Nima | Ta'siri |
|------|---------|
| Takroriy imtihon ball beradi | Reyting ko'proq faollikni o'lchaydi; savollar takrorlangani sabab yodlash mumkin. MVP'da qabul qilingan, kuzatiladi |
| Natija va points | O'tgan imtihonda ikkalasi teng: "Natija: 25.6 / 30 · +25.6 ball". O'tmaganda: natija ko'rsatiladi, points yo'q (D83) |
| Reyting hozirgi profil universiteti bo'yicha | Universitetni o'zgartirib boshqa reytingga o'tish mumkin. MVP uchun qabul qilinadi |
| O'tmagan imtihon points bermaydi | Kuchsiz talaba reytingda ko'rinmasligi mumkin, lekin o'z natijalarini ko'radi |
