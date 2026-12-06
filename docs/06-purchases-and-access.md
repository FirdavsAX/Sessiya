# 06 — Xaridlar va kirish huquqi

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol (savollar 01-decisions.md da jamlangan).

## 1. Asosiy qoidalar

- ✅ Har fan alohida sotiladi (D10). Narxni admin belgilaydi (so'mda).
- ✅ Kirish muddatsiz (D16).
- ✅ "Talaba bu fanga kira oladimi?" savoliga faqat `SubjectAccess` jadvali javob beradi.
- ✅ Talaba istalgan fanni sotib oladi, kursi yoki yo'nalishidan qat'i nazar (D34).
- Sotib olinmagan fanda talaba fan sahifasini, savollar sonini va mavzularni ko'radi, hamda Practice'da 10 ta namuna savolni ishlay oladi (D37, 05-hujjat).

## 2. Kirish olishning uch yo'li

| Yo'l | Kim | Qanday |
|------|-----|--------|
| **Click** — keyin (D31) | Talaba | Merchant akkaunt ochilgach alohida modul sifatida qo'shiladi |
| **Qo'lda xarid** ✅ (MVP) | Admin | Talabani topib, fanni ochadi; summa va izoh yoziladi (masalan "naqd to'ladi") |
| **Faollashtirish kodi** ✅ (MVP) | Admin yaratadi, talaba kiritadi | Admin fan uchun N ta bir martalik kod yaratadi (masalan `SES-7K2M-9QXA`), talaba kodni kiritib fanni ochadi |

Uchala holatda ham `Purchase` yozuvi qoladi (hisobot uchun) va `SubjectAccess` bitta tranzaksiyada ochiladi.

### Faollashtirish kodlari ✅ (D103)

- Kod bitta fanga tegishli va bir marta ishlaydi. Talaba kodni fan sahifasida kiritadi; boshqa fanning kodi rad etiladi (422) va hech narsa yozilmaydi.
- Kod yaratilgan paytdagi fan narxini saqlaydi; xarid summasi shu narx. Fan narxi keyin o'zgarsa, eski kodlar o'zgarmaydi.
- Admin ishlatilmagan kodni sabab bilan bekor qiladi (ortga qaytmaydi) yoki muddatini o'zgartiradi. Ikkalasi jurnalga yoziladi; xom kodlar jurnalga yozilmaydi.
- Ishlatilgan, bekor qilingan yoki muddati o'tgan kod kirish bermaydi: tekshiruv faollashtirish tranzaksiyasidagi shartli yozuvda.

### Agent kodlari va sotuvlar ✅ (D106)

- Admin bo'sh kodlarni agentga beradi va sotilmaganlarini qaytarib oladi. Agent faqat o'ziga berilgan kodlarni ko'radi.
- Agent pulni olganda kodni "Sotildi" deb yozadi (ixtiyoriy izoh bilan). Summani agent kiritmaydi: u kod narxi.
- Agent sotuvni yozmagan kod ishlatilsa, sotuv avtomatik yoziladi va agent hisobiga tushadi, lekin "pul tasdiqlanmagan" bo'ladi; agent keyin "Pulni oldim" ni bosadi. Admin avtomatik sotuvlarni alohida ko'radi.
- Sotuv yozuvi o'chirilmaydi. Xato sotuvni admin kod ishlatilmaguncha bekor qiladi (sabab bilan, jurnalga).
- Admin tarqatgan (agentsiz) kod oldingidek ishlaydi, sotuv yozilmaydi.

## 3. To'lov provayderlariga tayyorlik ✅ (D31)

- `Purchase.source`: hozir `MANUAL` va `ACTIVATION_CODE`. Click qo'shilganda kerakli maydonlar o'sha vazifada qo'shiladi; oldindan to'lov provayderi abstraksiyasi qilinmaydi.
- Qaytarish shu `Purchase` qatorida: `status=REFUNDED`, `refundedAt`, `refundedById`, `refundReason` (D38). Kirish huquqi shu tranzaksiyada yopiladi.
- Purchases modulida har provayder uchun bitta umumiy interfeys bo'ladi ("to'lov yaratish", "to'lovni tasdiqlash"). Click qo'shilganda faqat yangi provayder fayli va webhook endpoint yoziladi; kirish berish mantiqi o'zgarmaydi.
- Kelajakdagi Click oqimi (ma'lumot uchun): `PENDING` xarid → Click sahifasi → Click'dan Prepare/Complete so'rovlari (imzo va summa tekshiruvi) → `PAID` → kirish ochiladi. Bitta tranzaksiya ikki marta qayd etilmaydi.

## 4. Qaytarish va admin amallari tarixi ✅ (D38)

- Qaytarishni faqat admin qiladi: xarid `REFUNDED` bo'ladi, kirish yopiladi (`revokedAt`), sabab va summa yoziladi.
- Har bir admin amali (kirish berish, yopish, qaytarish, kod yaratish, akkauntni o'chirish) **AdminAction** jurnaliga yoziladi: kim, qachon, nima, qaysi yozuv ustida, izoh. Bu jurnal o'zgartirilmaydi va o'chirilmaydi.
- Bir xarid qisman qaytarilmaydi (MVP).
