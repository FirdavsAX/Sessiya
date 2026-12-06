# 05 — Test rejimlari va baholash

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.
> Rejimlar bir-biriga aralashtirilmaydi: har birining o'z qoidalari bor (loyiha yo'riqnomasi).

## 1. Umumiy qoidalar

- ✅ Javobning to'g'riligi va ball faqat backend'da hisoblanadi (D12).
- ✅ Har urinish qaysi savollar berilganini va variantlar tartibini saqlaydi, natija keyin o'zgarmaydi (D13). Nashr qilingan savol o'zgarmaydi, tuzatish yangi nusxa bilan (D53), shuning uchun eski urinishlar aynan o'sha matnni ko'rsatadi.
- 💡 Variantlar tartibi har urinishda aralashtiriladi (shuffle) va shu tartib urinish bilan saqlanadi.
- 💡 Talaba faqat kirish huquqi bor fan bo'yicha test boshlay oladi.

## 2. Ko'p javobli savollarda javob tanlash ✅ (Q15)

- Talaba to'g'ri javoblar sonidan **ko'p tanlay olmaydi**: N ta to'g'ri javob bo'lsa, N tadan keyin boshqa variant belgilanmaydi.
- Shundan kelib chiqib, interfeys talabaga nechta javob tanlash kerakligini bildiradi (masalan, "3 ta javobni tanlang").
- Kam tanlasa, "yetarlicha tanlanmadi" ogohlantirishi chiqadi.
- 💡 Ogohlantirish javobni yuborishni to'smaydi: talaba kam tanlab ham davom eta oladi va qisman ball oladi (pastdagi misoldagi kabi). Agar bloklash kerak bo'lsa, ayting.

## 3. Sessiya natijasini hisoblash ✅ (D26)

Bu **sessiya natijasi** (imtihon bahosi, Practice/Shadow natijasi). Competitive points bilan aralashtirilmaydi — ular alohida (08-hujjat).

- Savolning maksimal qiymati: **1.2** (imtihonda 30 ÷ 25).
- Ko'p javobli savolda 1.2 to'g'ri javoblar orasida **teng bo'linadi**; har topilgan to'g'ri javob o'z ulushini beradi:

| To'g'ri javoblar soni | Bitta topilgan to'g'ri javob qiymati | Misol |
|---|---|---|
| 1 | 1.2 | to'g'ri → 1.2 |
| 2 | 0.6 | 1 tasi → 0.6, 2 tasi → 1.2 |
| 3 | 0.4 | 2 tasi → 0.8, 3 tasi → 1.2 |

  Formula: `savol natijasi = 1.2 × (topilgan to'g'ri ÷ jami to'g'ri)`.
- Noto'g'ri tanlangan variant ball bermaydi (va ayirmaydi). Javobsiz savol — 0.
- Natija 2 xona aniqlikda saqlanadi; umumiy natija savol natijalari yig'indisi.
- Practice va Shadow natijasi ham shu qoida bilan, savollar soniga qarab: 10 savol → 12 dan, va foizda (masalan "9.6 / 12 · 80%").

## 4. Exam Simulation ✅ (D21, D26)

Har fan uchun admin sozlaydi. Standart qiymatlar:

| Sozlama | Standart | Izoh |
|---------|----------|------|
| Savollar soni | 25 | |
| Umumiy ball | 30 | Har doim aynan shu summa chiqadi (savol bali = 30 ÷ 25 = 1.2) |
| O'tish chegarasi | 70% | 70% va yuqori (30 dan 21+) — **o'tdi**; past — **o'tmadi**. Admin fan uchun o'zgartira oladi (D50) |
| Ko'p javobli savollar ulushi | Bitta javoblilardan ko'p emas | 25 tadan ko'pi bilan 12 tasi ko'p javobli |
| Vaqt chegarasi | 25 daqiqa | Admin fan uchun o'zgartira oladi |

- ✅ (D85) Admin faqat **vaqt** va **savollar sonini** belgilaydi. Jami ball = savollar soni × 1.2, kasr saqlanadi, yaxlitlanmaydi (26 → 31.2). O'tish bali = jami ballning 70% i (26 → 21.84). Admin ekranida bu ikkisi faqat o'qiladigan, hisoblangan qiymat. Hamma hisob backend'da, frontend faqat ko'rsatadi.
- ✅ (D86) Tugallanmagan faol imtihon bo'lsa, «Imtihon» yangisini yaratmaydi, o'shani davom ettiradi (savollar, javoblar, qolgan vaqt saqlanadi). Yangisi faqat oldingisi yakunlangandan keyin.
- ✅ Ko'p javobli savollar soni savollar sonining yarmidan oshmaydi (26 → ko'pi bilan 13); backend savollarni tanlashda tekshiradi.
- ✅ Har urinishda savollar turlarining soni har xil bo'lishi mumkin (tasodifiy tanlanadi), lekin ko'p javoblilar bitta javoblilardan oshmaydi.
- ✅ Imtihon uchun fanda kamida 25 ta nashr qilingan savol kerak, aks holda "Imtihon hozircha mavjud emas" (D81). 💡 Fanda ko'p javobli savollar kam bo'lsa, ular borlaricha olinadi va qolgani bitta javoblilar bilan to'ldiriladi. Savollar umumiy soni 25 tadan kam bo'lsa, imtihon boshlanmaydi va admin ogohlantiriladi.
- Natija ball va foizda ko'rsatiladi: "25.6 / 30 · 85.3% · O'tdi". O'tmagan natija ham saqlanadi va tarixda ko'rinadi.
- Competitive points faqat o'tgan imtihondan (08-hujjat).
- 💡 To'g'ri javoblar imtihon yakunlangandan keyingina ko'rsatiladi.
- ✅ Vaqt backend'da nazorat qilinadi (D80): talaba sahifada bo'lsa, vaqt tugaganda javoblar avtomatik yuboriladi va hisoblanadi. Talaba qaytmasa, urinish natija sifatida hisoblanmaydi (EXPIRED, ball va points yo'q). Vaqt tugashi avtomatik 0 ball emas.

- ✅ Talaba imtihon davomida istalgan savolga qaytib, javobini o'zgartira oladi. Hisobga oxirgi javob olinadi.
- 💡 Javoblar brauzerda saqlanadi (sahifa yangilansa tiklanadi) va yakunlashda bitta so'rov bilan yuboriladi (D76). Ball faqat imtihon yakunlanganda hisoblanadi.
- 💡 Imtihon "Yakunlash" tugmasi bilan yoki 25 daqiqa tugaganda avtomatik yakunlanadi; javobsiz savollar 0 ball.

## 5. Boshqa rejimlar ✅

| Rejim | Qoidalar |
|-------|----------|
| ~~**All Questions**~~ (D97) | Olib tashlandi; imkoniyatlari Practice'ga birlashtiriladi (D98) |
| **Practice → Yangi mashq** (D40, D70) | Talaba mavzu(lar)ni va 10 / 20 / 30 savolni tanlaydi, yoki **raqam oralig'ini** (masalan 26–50, standart 25 ta) — oraliqdagi savollar raqam tartibida, "Tasodifiy" tanlansa aralash. Oraliq tanlanmasa butun fandan tasodifiy. "To'g'ri javobni darhol ko'rsatish" talaba yoqadigan sozlama (D22). Oxirida sessiya natijasi ko'rsatiladi va saqlanadi. Tugatmasdan chiqib ketilsa, urinish avtomatik yakunlanadi (D58) — ~~D58~~ D77: javoblar brauzerda qoladi, yakunlanmaydi. **Yangilangan qoidalar: D98** (oraliq + son, ≤ 200 savol, ketma-ket yoki aralash tartib, frontendda tekshirish, ABANDONED) |
| **Endless** (D41) | Fandan tasodifiy savollar ketma-ket, talaba o'zi tugatguncha; **vaqt chegarasi yo'q** (D59). Har javobdan keyin **darhol** to'g'ri javob va talaba javobining to'g'ri/noto'g'riligi ko'rsatiladi; joriy va eng yaxshi streak. ~~Bir urinishda savol takrorlanmaydi~~ → D99: noto'g'ri javob berilgan savol navbat oxiriga qaytadi; hammasi to'g'ri yechilganda avtomatik tugaydi; faqat yakuniy statistika saqlanadi. Chiqib ketilsa urinish saqlanadi va keyin davom ettiriladi (D59). Oxirida statistika: javoblar soni, to'g'rilar, eng yaxshi streak |
| **Practice → Oldingi urinishni qayta ishlash (Shadow)** (D44) | Pastdagi bo'limga qarang |
| **Duel** | Keyinroq. Pastki menyuda Arena tabi "Tez kunda" sahifasi bilan (D61) |


### Practice → Oldingi urinishni qayta ishlash (Shadow) ✅ (D44, D57)

Shadow **faqat Practice bo'limida** mavjud. Practice ikki tugmadan iborat: **"Yangi mashq"** va **"Oldingi urinishni qayta ishlash"**. Eski "Shadow Battle" (Duel mexanikasi bilan) g'oyasi bekor qilingan.

Oqim:
1. Manba — talabaning shu fandagi **eng so'nggi yakunlangan Practice** (Yangi mashq) urinishi; tanlab bo'lmaydi (D57). Exam, Endless, Duel va Shadow urinishlari manba bo'la olmaydi; bu rejimlarda Shadow tugmasi yo'q.
2. Tizim aynan o'sha savollarni, o'sha tartibda va variantlar tartibi bilan qayta chiqaradi. Savol keyin ARCHIVED bo'lgan bo'lsa ham Shadow'da ko'rsatiladi (D53).
3. Asl urinishda tanlangan javob(lar) oldindan belgilangan bo'ladi.
4. Har savol yonida asl javob sessiya boshlanganidan necha soniyadan keyin tanlangani ko'rsatiladi.
5. Talaba asl javobni qoldiradi yoki boshqasini tanlaydi.
6. Oxirida yangi natija ko'rsatiladi, asl natija bilan solishtiriladi.
7. Shadow natijasi alohida saqlanadi va asl Practice urinishiga bog'lanadi; asl urinish hech qachon o'chirilmaydi va o'zgartirilmaydi.
8. **Har fan Practice'i uchun bitta Shadow natijasi saqlanadi** (D57): yangi Shadow oldingisini almashtiradi. Almashtirish faqat yangi Shadow yakunlanganda; tugallanmagan Shadow eski natijani o'chirmaydi (D49).

Texnik qoidalar:
- Har urinish savolida saqlanadi: tanlangan variant(lar), tanlash vaqti (sessiya boshidan soniya), savol, o'rni.
- Savol matni ko'chirilmaydi: Shadow urinishi asl urinish savollari va o'zgarmas (nashr qilingan) savollarga havola qiladi.
- Javob o'zgartirilgan bo'lsa, oxirgi tanlov va uning vaqti saqlanadi.
- 💡 Vaqt chegarasi yo'q; o'tgan vaqt ko'rsatiladi.
- Har doim **asl Practice** urinishidagi javoblar va vaqtlar ko'rsatiladi (oldingi Shadow'niki emas).
- Bepul namuna Practice urinishidan ham Shadow mumkin (o'sha 10 savol).
- Fanga kirish yopilgan bo'lsa (masalan, qaytarish), shu fan Practice urinishlaridan Shadow yaratib bo'lmaydi.

### Bepul namuna savollar ✅ (D37)

- Sotib olinmagan fanda talaba **faqat Practice** rejimida, **faqat 10 ta namuna savolni** ishlay oladi.
- 💡 Namuna savollar **qat'iy belgilangan to'plam**: admin 10 ta savolni "namuna" deb belgilaydi; belgilamasa, tizim bir marta 10 tasini tanlab qotiradi. Shunday qilib, Practice'ni qayta-qayta boshlab butun bazani ko'rib chiqib bo'lmaydi.
- Namuna savollar boshqa rejimlarda ishlatilmaydi.

### Points va reytingga ta'siri ✅ (D83, D48)

Competitive points faqat **Exam Simulation** (va keyin Duel) dan keladi. Practice, Shadow va Endless points bermaydi va reytingga ta'sir qilmaydi — ular faqat o'z natijasi/statistikasini ko'rsatadi. Batafsil: 08-points-and-rankings.md.

Sessiya natijasini hisoblash (3-bo'lim) barcha rejimlarda bir xil; o'tish bali faqat Exam Simulation'da.
