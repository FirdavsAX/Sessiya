# 07 — Savollar bazasi va import

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.

## 1. Asosiy qoidalar

- ✅ Savollarni admin yuklaydi; import formatini Claude belgilaydi (D24).
- ✅ Nashr qilingan savol o'zgarmaydi; tuzatish "nusxa olib tuzatish" bilan, eski urinishlar eski savolni ko'rsatadi (D13, D53).
- ✅ To'g'ri javob talabaga faqat backend ruxsat bergan paytda yuboriladi (D12).
- ✅ Alohida ko'rib chiqish bosqichi yo'q: import oldindan ko'rsatiladi, admin "Nashr qilish" bosadi va savollar darhol `PUBLISHED` bo'ladi (D69).

## 2. Qabul qilinadigan formatlar 💡

Ikkita format, ikkalasi ham bir xil ichki tuzilmaga aylanadi:

| Format | Fayl | Kim uchun |
|--------|------|-----------|
| **Matn formati** | `.txt` | Mavjud savollar bazasi shu ko'rinishda; admin Word'dan nusxalab tahrirlashi oson |
| **JSON** | `.json` | Aniq tuzilma; boshqa dasturlardan yoki skriptdan tayyorlangan fayllar uchun |

### 2.1. Matn formati (Firdavs namunasi asosida)

```
# Hujayra organoidlari

## Mitoxondriya strukturasida farqlanadi:
+tashqi membrana
+ichki membrana
+kristalar
-nukleoidlar
-vezikulalar
-kiritmalar

## Hujayraning energiya stansiyasi qaysi organoid?
+mitoxondriya
-ribosoma
-lizosoma
-Golji apparati
```

Qoidalar:
- `##` bilan boshlangan qator — **yangi savol** matni. Savol matni bir necha qatorli bo'lishi mumkin: keyingi `+`/`-` qatorigacha bo'lgan hamma qator savolga qo'shiladi.
- `+` bilan boshlangan qator — **to'g'ri** javob varianti.
- `-` bilan boshlangan qator — **noto'g'ri** javob varianti.
- `>` bilan boshlangan qator — **izoh** (ixtiyoriy, variantlardan keyin): talabaga javobdan keyin ko'rsatiladi. Bir necha `>` qatori bitta izohga qo'shiladi (D69).
- ~~`#` (bitta) bilan boshlangan qator — mavzu~~ → D90: MVP'da mavzu yo'q. `#` qatori import paytida e'tiborga olinmaydi (eski fayllar ishlayversin), JSON'dagi `topic` ham. Keyinroq mavzularga ajratish import pipeline'ga alohida bosqich sifatida qo'shilishi mumkin.
- Bo'sh qatorlar e'tiborga olinmaydi.
- Savol turi avtomatik aniqlanadi: bitta `+` bo'lsa — **bitta javobli**, bir nechta `+` bo'lsa — **ko'p javobli**. Talabaga ko'p javobli savol checkbox, bitta javobli radio ko'rinishida chiqadi (D60).
- Fayl kodirovkasi UTF-8.

### 2.2. JSON formati

```json
{
  "format": "sessiya.questions.v1",
  "questions": [
    {
      "topic": "Hujayra organoidlari",
      "type": "MULTIPLE_CHOICE",
      "text": "Mitoxondriya strukturasida farqlanadi:",
      "difficulty": "MEDIUM",
      "keywords": ["mitoxondriya", "membrana"],
      "explanation": "Mitoxondriyada tashqi va ichki membrana hamda kristalar bor.",
      "options": [
        { "text": "tashqi membrana", "correct": true },
        { "text": "ichki membrana", "correct": true },
        { "text": "kristalar", "correct": true },
        { "text": "nukleoidlar", "correct": false },
        { "text": "vezikulalar", "correct": false },
        { "text": "kiritmalar", "correct": false }
      ]
    }
  ]
}
```

- Majburiy maydonlar: `text`, `options` (har birida `text`, `correct`).
- Ixtiyoriy: `topic`, `type` (berilmasa avtomatik aniqlanadi; berilsa to'g'ri javoblar soniga mos bo'lishi kerak), `explanation`. `difficulty` va `keywords` hozircha saqlanmaydi: import ogohlantiradi, savol baribir yuklanadi (D69).
- Ixtiyoriy: `id` (savolning fayldagi raqami, `source_id` ga yoziladi) va `image` (rasm fayli nomi, masalan `"images/img_001.jpg"`). Rasm bo'lsa `text` bo'sh bo'lishi mumkin. Rasmlar qanday yuklanishi: §7.
- Moslashtirish va ketma-ketlik (D142): `type` majburiy, `options` o'rniga `pairs` yoki `items`, to'g'ri tartibda, 2–10 qator:
  ```json
  { "type": "MATCHING", "text": "Juftini toping", "pairs": [{ "left": "Bo'yin", "right": "8" }, { "left": "Bel", "right": "5" }] }
  { "type": "ORDERING", "text": "Tartib bilan joylashtiring", "items": ["Birinchi", "Ikkinchi", "Uchinchi"] }
  ```
  Chap yoki o'ng tomonda bir xil qator ikki marta bo'lmaydi. Matn formatida (§2.1) bu turlar yo'q.
- Nuqtali savol (D141): `options` o'rniga `hotspot`, rasm majburiy. Hudud rasmga nisbatan foizda, `rect` yoki `ellipse`, 1–10 ta:
  ```json
  { "type": "HOTSPOT", "text": "Miyachani belgilang", "image": "images/img_002.jpg",
    "hotspot": { "areas": [{ "shape": "rect", "left": 61, "top": 47, "width": 29, "height": 43 }] } }
  ```
- Jadval savol matni ichida yoziladi: har qatori yangi satrda `| a | b |` ko'rinishida, birinchi qator sarlavha, kamida ikki qator. Ekranlarda jadval bo'lib chiqadi, ro'yxatlarda faqat matni ko'rinadi. Matn formatida (§2.1) jadval yo'q.
- `format` maydoni kelajakda formatni o'zgartirsak eski fayllarni ajratish uchun.

### 2.3. Veb-sahifadan olingan JSON

Ildizi massiv bo'lgan fayl ham qabul qilinadi: `[{ "id", "type", "question", "images": [{ "id", "path" }], "answers": [{ "key", "text", "isCorrect" }], "hotspots": [...], "extra" }]`.

| `type` | Bizdagi tur | Javob qayerda |
|---|---|---|
| `single_choice` | `SINGLE_CHOICE` | `answers` da bitta `isCorrect: true` |
| `multiple_choice` | `MULTIPLE_CHOICE` | `answers` da bir nechta `isCorrect: true` |
| `matching` | `MATCHING` | har `answers[].text` da `chap ↔ o'ng` |
| `correct_sequence` | `ORDERING` | `answers` tartibi |
| `marking` | `HOTSPOT` | `hotspots` (D141) |
| `null` | — | aniqlanmagan: yuklanmaydi, xatolar ro'yxatida "qo'lda tekshiring" |

- `hotspots`: `[{ "isCorrect", "imageId", "imagePath", "percent": { "left", "top", "width", "height" } }]`, rasmga nisbatan foizda, to'rtburchak. Faqat `isCorrect: true` hududlar olinadi, istalgan biri to'g'ri. Rasm chetidan chiqqan hududning rasm ichidagi qismi saqlanadi.
- `type` javoblarga mos kelmasa (masalan `single_choice` da ikkita to'g'ri javob), savol xatolar ro'yxatiga tushadi. `type` umuman yo'q eski faylda tur javoblardan aniqlanadi: `key` harf bo'lsa tanlovli, raqam bo'lsa moslashtirish (`↔` bor) yoki ketma-ketlik (D142).
- `extra` saqlanmaydi: "To'g'ri ketma-ketlik:" dan boshqa matn bo'lsa, import ogohlantiradi. `page` va `number` o'qilmaydi.
- Variant oxiridagi `✓` belgisi olib tashlanadi.
- Matnda jadval tilga olinib, o'zi (`| … |` qatorlari) bo'lmasa, import ogohlantiradi.

## 3. Savol turlari

| Tur | Belgisi | MVP |
|-----|---------|-----|
| Bitta javobli | `SINGLE_CHOICE` | ✅ |
| Ko'p javobli | `MULTIPLE_CHOICE` | ✅ |
| Moslashtirish | `MATCHING` | ✅ (D142) |
| Ketma-ketlik | `ORDERING` | ✅ (D142) |
| Nuqtali (rasmdan joy topish) | `HOTSPOT` | ✅ (D141) |
| To'g'ri / noto'g'ri, qisqa javob va h.k. | — | Keyin |

💡 Model `type` maydoniga ega bo'ladi, shuning uchun yangi tur qo'shish uchun bazani qayta qurish shart emas.

✅ Ko'p javobli savol qisman ball bilan baholanadi va talaba to'g'ri javoblar sonidan ko'p tanlay olmaydi. Batafsil: [05-testing-modes.md](05-testing-modes.md), 2–3-bo'limlar.

## 4. Import jarayoni ✅ (D69)

1. Admin fan sahifasida faylni yuklaydi (`.txt` yoki `.json`). Format ko'rsatmasi va namuna shu sahifada.
2. Server faylni tahlil qiladi va **natijani ko'rsatadi**, bazaga hali hech narsa yozmaydi:
   - nechta savol topildi;
   - **xatolar** qator raqami (matn) yoki savol raqami (JSON) bilan (masalan: "12-qator: To'g'ri javob yo'q");
   - **dublikatlar** (bazada yoki shu faylning o'zida bor savollar).
3. Xato va dublikat savollar "O'tkazib yuborish" bilan tashlab ketiladi (dublikatni admin xohlasa qo'shadi).
4. Admin "Nashr qilish" bosadi → qolgan savollar bitta tranzaksiyada **darhol `PUBLISHED`** bo'ladi.

### Tekshiruvlar

- Har savolda kamida 2 ta variant va kamida 1 ta to'g'ri javob.
- Bitta savolda bir xil variant ikki marta bo'lmasligi.
- Bo'sh savol yoki variant matni yo'q.
- ✅ Bitta fayl ko'pi bilan 10 MB va 5000 savol (D69).

### Dublikatlarni aniqlash

Savol matni va variantlar **normallashtiriladi**: kichik harfga o'tkaziladi, ortiqcha bo'shliqlar olib tashlanadi, `o'`, `o‘`, `oʻ`, `g'` kabi belgilar bitta shaklga keltiriladi, variantlar tartibi hisobga olinmaydi. Natijaning xeshi bir xil bo'lsa — dublikat. `ARCHIVED` savollar hisobga olinmaydi (D53). Dublikat avtomatik o'chirilmaydi, admin qaror qiladi.

### O'qituvchi fayllari: tekshiruv navbati ✅ (D126)

1. O'qituvchi (`TEACHER`) Sessiya Savolchi ilovasida biriktirilgan fan uchun savollar yozadi va JSON faylni **tekshiruvga yuboradi**. Oldindan ko'rish admin import ko'rinishi bilan bir xil.
2. Fayl `question_submissions` da yuborilganicha saqlanadi (`PENDING`). Butun fayl xatosi yoki birorta ham to'g'ri savol yo'qligi rad etiladi; ayrim buzuq savollar qoladi va nashrda o'tkazib yuboriladi.
3. Admin faylni ochadi: tizim uni **hozirgi** bazaga nisbatan qayta o'qiydi (to'liq matn, variantlar, to'g'ri javoblar, xato va dublikatlar).
4. Admin: hammasini nashr qiladi (`PUBLISHED`), bir qismini nashr qiladi (`PARTIALLY_PUBLISHED`: tanlanganlar o'tkaziladi, dublikatlar standart bo'yicha o'tkaziladi, xohlasa qo'shiladi) yoki izoh bilan rad etadi (`REJECTED`). Har savolga izoh yozish mumkin.
5. Nashr — oddiy import: bitta tranzaksiyada darhol `PUBLISHED`, raqamlar uzluksiz, muallif — o'qituvchi. Har savolning natijasi va olgan raqami `review_notes` da, ilova uni o'z savollariga bog'laydi.
6. O'qituvchi kutilayotgan faylni qaytarib oladi (`WITHDRAWN`).

## 5. Savol holatlari ✅ (D53, D69)

```
DRAFT → PUBLISHED → ARCHIVED
```

- Talabalar faqat `PUBLISHED` savollarni ko'radi. Import savollarni darhol `PUBLISHED` qiladi.
- `DRAFT` holatida savol va variantlar erkin tahrirlanadi.
- `PUBLISHED` savol va uning variantlari o'zgarmaydi va o'chirilmaydi (D53).
- **Nusxa olib tuzatish:** admin nashr qilingan savoldagi xatoni tuzatadi; tizim bitta tranzaksiyada yangi savol yaratadi (o'sha mavzu, o'rin va `isSample`, `replacesId` eski savolga) va eskisini `ARCHIVED` qiladi. Tarixiy urinishlar va Shadow eski savolni ko'rsatishda davom etadi.
- **Agent tuzatishi (D108):** admin agentga fan biriktirsa, agent o'sha fan savollarini xuddi shu "nusxa olib tuzatish" bilan tuzatadi; tuzatish darhol nashr qilinadi. Har versiyada kim yaratgani (`createdById`) va vaqti saqlanadi, `replacesId` zanjiri tarixni beradi. Agent import qilmaydi va arxivlamaydi.
- **Raqam:** har savolning fan ichida doimiy raqami bor (import tartibida); nusxa eski raqamni oladi. Admin savolni raqam yoki matn bo'yicha topadi (D70).
- Keraksiz savolni admin `ARCHIVED` qiladi; adminlarga "Arxiv" belgisi bilan ko'rinib turadi. Admin bir nechta yoki filtrga mos barcha savolni belgilab, birdan arxivlaydi, tiklaydi yoki (faqat arxivdagilarini) butunlay o'chiradi: qoidalar bitta savolniki bilan bir xil, amal to'g'ri kelmagan savol o'tkazib yuboriladi, jurnalda har savolga alohida qator. Arxivdagi savolni admin tiklaydi yoki butunlay o'chiradi (D109): urinish yoki duelda ishlatilmagan savol jismonan o'chadi, ishlatilgani `deleted_at` bilan hamma joydan yashiriladi, tarix o'zgarmaydi. Tuzatish bilan almashtirilgan savol tiklanmaydi.
- Fan kamida `examQuestionCount` ta `PUBLISHED` savol bo'lgandagina nashr qilinadi: imtihon har urinishda barcha savollardan tasodifiy shuncha savol oladi.
- **Bepul namuna:** tizim `freeSampleCount` ta `PUBLISHED` savolni bir marta tasodifiy tanlaydi, keyin ular o'zgarmaydi (D37, D69). Admin ularni istalgan payt o'zi tanlagan savollarga almashtiradi: fan sahifasi → «Bepul namunalar» (D144).

## 6. Hozircha yo'q

Word/PDF/rasmlardan avtomatik ajratib olish, AI yordamida tahlil. Keyinroq alohida qaror bilan.

## 7. Rasmlar ✅ (D140)

1. Har rasm `POST /api/admin/images` ga yuklanadi (`file`: JPG, PNG yoki WebP, ko'pi bilan 10 MB). Javob: `{ id, url, width, height }`. Bir xil fayl qayta yuklansa, eski `id` qaytadi.
2. Import (`preview` va `commit`) so'roviga savollar fayli bilan birga `images` maydoni qo'shiladi: `{ "images/img_001.jpg": "<rasm id>" }`.
3. Rasm savolga faqat fayldagi nomi bo'yicha ulanadi, tartib bo'yicha emas. Nomi `images` da bo'lmagan savol "Rasm yuklanmagan" xatosi bilan qoladi, boshqalari yuklanadi.

Savolchi'da ham shu tartib (D143): rasm `POST /api/teacher/images` ga, `images` maydoni `/api/teacher/subjects/:id/submissions/preview` va `/submissions` ga.

Dublikat tekshiruvida rasm ham hisobga olinadi: matni bir xil, rasmi boshqa savollar dublikat emas. Tuzatishda (`fix`) `imageId` berilmasa rasm qoladi, `null` bo'lsa olib tashlanadi.
