# 08 — Ball va reyting

> Holat: ✅ D138 (baholash) va D139 (reyting) bo'yicha. Umumiy reyting, to'planadigan ballar, Readiness Score, Elo va shunga o'xshash formulalar yo'q (D42, D46, D139).

## 1. Ball

Ball faqat bitta sessiyaning natijasi: u hech qayerda to'planmaydi.

| Rejim | Qoidani kim belgilaydi | Natija |
|-------|------------------------|--------|
| Exam Simulation | Platforma: savol 1.2 ball, o'tish 70% | "25.6 / 30 · 85.3% · O'tdi" |
| Practice, Shadow | Platforma: savol 1.2 ball | Ball va foiz |
| Endless | — | Faqat statistika |
| Nazorat | Uni yaratgan odam yoki admin (D138) | Ball, foiz, o'tdi / o'tmadi, baho |
| Duel | — | G'olib, mag'lub yoki durang |

Hisob bitta (`scoring.ts`): savol ulushi = topilgan to'g'ri ÷ jami to'g'ri. Batafsil: 05-hujjat.

## 2. Reyting: faqat tanlangan nazorat ichida ✅ (D139)

| Savol | Qoida |
|-------|-------|
| Qayerda bor | `ranking_enabled` yoqilgan nazoratda; standart holatda o'chiq |
| Kim yoqadi | Nazoratni yaratgan o'qituvchi yoki admin, nazorat boshlanguncha |
| Kim kiradi | Shu nazoratda natijasi bor hamma faol qatnashchi, o'tmaganlar ham |
| Tartib | Balli yuqori, teng bo'lsa kamroq vaqt sarflagan |
| Qachon ko'rinadi | Tugash vaqtidan 1 daqiqa keyin; natija yashirin yoki nazorat bekor qilingan bo'lsa yo'q |
| Nima ko'rinadi | O'rin, ism, rasm, ball, foiz; qatnashchi o'z o'rnini doim ko'radi |
| Tashkilotchi | O'rinlarni hisobotda har doim ko'radi |

- Boshqa nazoratlar, imtihon va duel bu reytingga ta'sir qilmaydi: biologiya nazoratini ishlagan talaba faqat o'sha nazorat bo'yicha o'rin oladi.
- Alohida jadval yo'q: o'rinlar so'rov paytida `assessment_results` dan hisoblanadi (`assessment-results/ranking.ts`).
- Bloklangan va o'chirilgan foydalanuvchilar ro'yxatga kirmaydi.

## 3. Tarix

`test_attempts.points_awarded` va `duels.winner_points` D139 gacha universitet reytingi uchun yozilgan. Ustunlar va eski qiymatlar bazada qoladi, lekin endi yozilmaydi va ko'rsatilmaydi.
