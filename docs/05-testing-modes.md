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
- Natija 2 xona aniqlikda saqlanadi; umumiy natija aniq ulushlardan hisoblanib, oxirida bir marta yaxlitlanadi (D138).
- Practice va Shadow natijasi ham shu qoida bilan, savollar soniga qarab: 10 savol → 12 dan, va foizda (masalan "9.6 / 12 · 80%").

### Nazorat (Assessment) baholash qoidasi ✅ (D138)

Hisob shu bo'limdagidek, lekin qiymatlarni nazoratni yaratgan odam belgilaydi (admin istalganini o'zgartira oladi), nazorat boshlanguncha:

| Qiymat | Standart | Izoh |
|---|---|---|
| Jami ball | 100 | Savollarga teng bo'linadi: 20 savol → 5 balldan |
| O'tish bali | 70 | Ball yoki foizda; bo'sh bo'lsa o'tdi/o'tmadi ko'rsatilmaydi |
| Baho shkalasi | yo'q | Masalan 5: 90%, 4: 80%, 3: 70%, 2: 0% dan; o'tish bali baholardan biri boshlanadigan joyda |

## 4. Exam Simulation ✅ (D21, D26)

Har fan uchun admin sozlaydi. Standart qiymatlar:

| Sozlama | Standart | Izoh |
|---------|----------|------|
| Savollar soni | 25 | |
| Umumiy ball | 30 | Har doim aynan shu summa chiqadi (savol bali = 30 ÷ 25 = 1.2) |
| O'tish chegarasi | 70% | 70% va yuqori (30 dan 21+) — **o'tdi**; past — **o'tmadi**. Platforma qoidasi, hamma fanda bir xil (D138) |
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
| **Endless** (D41) | Fandan tasodifiy savollar ketma-ket, talaba o'zi tugatguncha; **vaqt chegarasi yo'q** (D59). Har javobdan keyin **darhol** to'g'ri javob va talaba javobining to'g'ri/noto'g'riligi ko'rsatiladi; joriy va eng yaxshi streak. ~~Bir urinishda savol takrorlanmaydi~~ → D99: noto'g'ri javob berilgan savol navbat oxiriga qaytadi; hammasi to'g'ri yechilganda avtomatik tugaydi; faqat yakuniy statistika saqlanadi. D116: savollar 30 tadan bo'laklab beriladi, bir fan bo'yicha kuniga 5 ta yangi Endless. Chiqib ketilsa urinish saqlanadi va keyin davom ettiriladi (D59). Oxirida statistika: javoblar soni, to'g'rilar, eng yaxshi streak |
| **Practice → Oldingi urinishni qayta ishlash (Shadow)** (D44) | Pastdagi bo'limga qarang |
| **Duel** | Keyinroq. Pastki menyuda Arena tabi "Tez kunda" sahifasi bilan (D61) |


### Practice → Oldingi urinishni qayta ishlash (Shadow) ✅ (D44, D57, D100)

Shadow **faqat Practice bo'limida** mavjud. Practice ikki tugmadan iborat: **"Yangi mashq"** va **"Oldingi urinishni qayta ishlash"**. Eski "Shadow Battle" (Duel mexanikasi bilan) g'oyasi bekor qilingan.

Oqim:
1. Manba — talabaning shu fandagi **oxirgi yakunlangan urinishi** (Practice yoki uning Shadow'i); tanlab bo'lmaydi (D57, D100). Exam, Endless va Duel urinishlari manba bo'la olmaydi.
2. Tizim o'sha Practice savollarini, o'sha tartibda va variantlar tartibi bilan qayta chiqaradi. Savol keyin ARCHIVED bo'lgan bo'lsa ham Shadow'da ko'rsatiladi (D53).
3. Hech qanday javob oldindan tanlanmaydi, oldingi vaqt ko'rsatilmaydi: talaba har savolga qaytadan javob beradi (D100).
4. Har savolda oldingi urinishdagi tanlov ixcham eslatma sifatida ko'rsatiladi: "Oldingi urinishda siz B variantini tanlagansiz." Javob berilmagan bo'lsa eslatma yo'q.
5. Shadow'da darhol tekshirish yo'q (Practice sozlamasiga bog'liq emas); to'g'rilik yakunlangandan keyin natijada ko'rsatiladi.
6. "Yakunlash" — Practice kabi: javoblar bitta so'rovda, backend hisoblaydi va saqlaydi, natija ekrani ochiladi va oldingi natija bilan solishtiriladi.
7. Shadow natijasi alohida tarix emas: u Practice natijasini almashtiradi (pastda).

Practice natijasi (D100) — har talaba+fan uchun xulosa: yakunlangan Practice va Shadow urinishlari soni, ularning ballari yig'indisi va oxirgi urinish statistikasi. Yangi urinish yakunlanganda soni +1, umumiy ballga qo'shiladi, oxirgi urinish almashtiriladi; eski natijalar o'chiriladi — bazada fan bo'yicha faqat bitta yakunlangan natija qoladi. Solishtirish uchun oldingi natija bali Shadow boshlanganda uning ichiga ko'chiriladi. Har savol bo'yicha xatolar soni kabi tarix saqlanmaydi. Tugallanmagan Practice yoki Shadow eski natijani o'zgartirmaydi (D49).

Texnik qoidalar:
- Oxirgi urinish savollarida tanlangan variant(lar) saqlanadi: keyingi Shadow eslatmasi shulardan.
- Savol matni ko'chirilmaydi: Shadow urinishi manba urinish savollari va o'zgarmas (nashr qilingan) savollarga havola qiladi.
- Vaqt chegarasi yo'q.
- Bepul namuna Practice urinishidan ham Shadow mumkin (o'sha namuna savollar).
- Fanga kirish yopilgan bo'lsa (masalan, qaytarish), shu fan Practice urinishlaridan Shadow yaratib bo'lmaydi.

### Bepul namuna savollar ✅ (D37)

- Sotib olinmagan fanda talaba **faqat Practice** rejimida, **faqat 10 ta namuna savolni** ishlay oladi.
- 💡 Namuna savollar **qat'iy belgilangan to'plam**: admin 10 ta savolni "namuna" deb belgilaydi; belgilamasa, tizim bir marta 10 tasini tanlab qotiradi. Shunday qilib, Practice'ni qayta-qayta boshlab butun bazani ko'rib chiqib bo'lmaydi.
- Namuna savollar boshqa rejimlarda ishlatilmaydi.

### Points va reytingga ta'siri ✅ (D83, D48)

Competitive points faqat **Exam Simulation** (va keyin Duel) dan keladi. Practice, Shadow va Endless points bermaydi va reytingga ta'sir qilmaydi — ular faqat o'z natijasi/statistikasini ko'rsatadi. Batafsil: 08-points-and-rankings.md.

Sessiya natijasini hisoblash (3-bo'lim) barcha rejimlarda bir xil; o'tish bali Exam Simulation'da (platforma qoidasi) va nazoratda (yaratganning qoidasi, D138).
