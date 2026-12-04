# 07 — Savollar bazasi va import

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.

## 1. Asosiy qoidalar

- ✅ Savollarni admin yuklaydi; import formatini Claude belgilaydi (D24).
- ✅ Nashr qilingan savol o'zgarmaydi; tuzatish "nusxa olib tuzatish" bilan, eski urinishlar eski savolni ko'rsatadi (D13, D53).
- ✅ To'g'ri javob talabaga faqat backend ruxsat bergan paytda yuboriladi (D12).
- 💡 Import hech qachon savolni to'g'ridan-to'g'ri talabalarga chiqarmaydi: avval **ko'rib chiqish** (review) bosqichidan o'tadi, admin "Nashr qilish" tugmasini bosadi.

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
- `#` (bitta) bilan boshlangan qator — **mavzu**. Undan keyingi barcha savollar shu mavzuga tegishli bo'ladi. Ixtiyoriy.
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
- Ixtiyoriy: `topic`, `type` (berilmasa avtomatik aniqlanadi), `difficulty` (`EASY`/`MEDIUM`/`HARD`), `keywords`, `explanation`.
- `format` maydoni kelajakda formatni o'zgartirsak eski fayllarni ajratish uchun.

## 3. Savol turlari

| Tur | Belgisi | MVP |
|-----|---------|-----|
| Bitta javobli | `SINGLE_CHOICE` | ✅ |
| Ko'p javobli | `MULTIPLE_CHOICE` | ✅ |
| To'g'ri / noto'g'ri, moslashtirish, qisqa javob va h.k. | — | Keyin |

💡 Model `type` maydoniga ega bo'ladi, shuning uchun yangi tur qo'shish uchun bazani qayta qurish shart emas.

✅ Ko'p javobli savol qisman ball bilan baholanadi va talaba to'g'ri javoblar sonidan ko'p tanlay olmaydi. Batafsil: [05-testing-modes.md](05-testing-modes.md), 2–3-bo'limlar.

## 4. Import jarayoni

1. Admin fan sahifasida faylni yuklaydi (`.txt` yoki `.json`).
2. Server faylni tahlil qiladi va **natijani ko'rsatadi**, bazaga hali hech narsa yozmaydi:
   - nechta savol topildi;
   - **xatolar** qator raqami bilan (masalan: "12-qator: savolda to'g'ri javob yo'q", "40-qator: variantlar 2 tadan kam");
   - **dublikatlar** (bazada yoki shu faylning o'zida bor savollar).
3. Xato bo'lsa admin faylni tuzatib qayta yuklaydi yoki xato savollarni o'tkazib yuborishni tanlaydi.
4. Admin tasdiqlaydi → savollar `IN_REVIEW` holatida saqlanadi.
5. Admin ko'rib chiqadi, kerak bo'lsa tahrirlaydi va **nashr qiladi** (`PUBLISHED`). Hammasini bir tugma bilan nashr qilish ham mumkin.

### Tekshiruvlar

- Har savolda kamida 2 ta variant va kamida 1 ta to'g'ri javob.
- Bitta savolda bir xil variant ikki marta bo'lmasligi.
- Bo'sh savol yoki variant matni yo'q.
- 💡 Fayl hajmi chegarasi: 5 MB (Render Free xotirasi uchun).

### Dublikatlarni aniqlash

Savol matni va variantlar **normallashtiriladi**: kichik harfga o'tkaziladi, ortiqcha bo'shliqlar olib tashlanadi, `o'`, `o‘`, `oʻ`, `g'` kabi belgilar bitta shaklga keltiriladi, variantlar tartibi hisobga olinmaydi. Natijaning xeshi bir xil bo'lsa — dublikat. `ARCHIVED` savollar hisobga olinmaydi (D53). Dublikat avtomatik o'chirilmaydi, admin qaror qiladi.

## 5. Savol holatlari

```
DRAFT → IN_REVIEW → PUBLISHED → ARCHIVED
```

- Talabalar faqat `PUBLISHED` savollarni ko'radi.
- `DRAFT` va `IN_REVIEW` holatida savol va variantlar erkin tahrirlanadi.
- `PUBLISHED` savol va uning variantlari o'zgarmaydi va o'chirilmaydi (D53).
- **Nusxa olib tuzatish:** admin nashr qilingan savoldagi xatoni tuzatadi; tizim bitta tranzaksiyada yangi savol yaratadi (o'sha mavzu, o'rin va `isSample`, `replacesId` eski savolga) va eskisini `ARCHIVED` qiladi. Tarixiy urinishlar va Shadow eski savolni ko'rsatishda davom etadi.
- Keraksiz savol o'chirilmaydi, `ARCHIVED` qilinadi.

## 6. Hozircha yo'q

Word/PDF/rasmlardan avtomatik ajratib olish, AI yordamida tahlil. Keyinroq alohida qaror bilan.

## 7. Rasmlar (kelajak uchun tayyorgarlik) ✅ (Q16)

Hozircha savollarda rasm bo'lmaydi. Keyin qo'shish oson bo'lishi uchun:
- 💡 Rasm kerak bo'lganda savol va variantga ixtiyoriy `imageUrl` ustuni o'sha vazifada qo'shiladi.
- 💡 JSON formatida ixtiyoriy `"image"` maydoni zaxiralanadi; hozir u berilsa, import "hali qo'llab-quvvatlanmaydi" deb ogohlantiradi.
- 💡 Rasm kerak bo'lganda fayl xotirasi alohida qaror bilan tanlanadi (rasmlar Neon bazasida saqlanmaydi, 1 GB chegara tufayli).
