# 00 — Mahsulot umumiy ko'rinishi

> Holat: **Qoralama**. Har bir bo'limdagi belgilar: ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.

## 1. Asosan nima

✅ Asosan (avvalgi nomi Sessiya) — universitet talabalari uchun imtihonga tayyorlanish va raqobatli o'rganish platformasi. Talaba o'z universiteti fanlarini sotib oladi, savollar bazasi bo'yicha mashq qiladi, imtihon simulyatsiyasini topshiradi va tayyorgarlik darajasini kuzatadi.

## 2. Ishga tushirish

- ✅ Birinchi oy: Toshkentdagi **bitta universitet**.
- ✅ Arxitektura birinchi kundan **ko'p universitetli** bo'ladi.
- ✅ Admin universitet, akademik tuzilma, fan va savollar bazasini **kod o'zgartirmasdan** qo'sha oladi.
- ✅ Dastlabki fanlar — savollar bazasi tayyor bo'lgan fanlar.
- ✅ Universitetning o'zi ham kodda yoki seed'da yozilmaydi: uni admin panel orqali admin qo'shadi. Fanlar va savollar ham admin tomonidan belgilangan formatda yuklanadi.

## 3. Foydalanuvchilar va rollar

| Rol | Kim | Nima qila oladi |
|-----|-----|-----------------|
| Talaba (`STUDENT`) | Universitet talabasi | Ro'yxatdan o'tish, profil, fan sotib olish, mashq, imtihon simulyatsiyasi, natijalar |
| Admin (`ADMIN`) | Kontent va operatsiyalar | Universitet/fan/savol boshqaruvi, importni ko'rib chiqish, kirish huquqi berish |
| Super admin (`SUPER_ADMIN`) | Loyiha egasi | Hammasi, adminlarni tayinlash |

- ✅ Hozircha faqat shu uchta rol. Qo'shimcha rollar (moderator, universitet admini) kerak bo'lganda qo'shiladi, shuning uchun ruxsatlar kodda rol nomlariga emas, "ruxsat" tekshiruvlariga asoslanadi.
- 💡 MVP'da admin barcha universitetlarni boshqaradi. Keyinroq "faqat o'z universitetini boshqaradigan admin" qo'shiladi.

## 4. MVP chegarasi

✅ MVP maqsadi: talaba fan sotib oladi, mashq qiladi, imtihon simulyatsiyasini topshiradi va natijasini kuzatadi.

✅ Bosqichlar tartibi:
1. Autentifikatsiya va talaba profili
2. Universitet, akademik tuzilma va fan boshqaruvi
3. Savollar bazasini import qilish va boshqarish
4. Fanni alohida sotib olish va kirish nazorati
5. Practice rejimi (All Questions olib tashlandi, D97)
6. Exam Simulation, urinishlar tarixi va natijalar
7. Competitive points va universitet reytingi
8. Duel

✅ MVP'ga kirmaydi: Duel, Google login, mobil ilova. Shadow — Practice bo'limining bir qismi (05-hujjat), alohida raqobat rejimi emas.

## 5. Platforma va til

- ✅ Web ilova (Next.js). Dizayn Figma'da tayyor, qayta chizilmaydi.
- 💡 Avval mobil brauzer uchun moslashtiriladi (talabalar asosan telefondan kiradi deb taxmin qilyapman).
- ✅ Interfeys va savollar tili: **o'zbek, lotin yozuvi (yangi alifbo)**. Boshqa tillar hozircha yo'q.
- 💡 Matnlar UI kodida to'g'ridan-to'g'ri yozilmasdan bitta lug'at faylida saqlanadi, keyin til qo'shish oson bo'lsin.
- 💡 Matnda `oʻ`, `gʻ` va tutuq belgisi (`ʼ`) turli klaviaturalarda har xil kiritiladi (`o'`, `o‘`, `oʻ`). Qidiruv va dublikat tekshiruvi uchun ular bitta shaklga keltiriladi.
- ✅ Faqat web sayt. Telegram Mini App hozircha kerak emas. Telegram bot keyinroq ko'rib chiqiladi.
- ✅ Login sahifalari dizayni Figma'da bo'ladi.

## 6. Atamalar lug'ati

| Atama | Ma'nosi |
|-------|---------|
| University | Universitet — barcha ma'lumotlarning yuqori chegarasi (tenant) |
| Faculty | Fakultet |
| Program | Yo'nalish (ta'lim yo'nalishi) |
| Course year | Kurs (1-, 2-, ... kurs) |
| Subject | Fan — sotib olinadigan birlik |
| Topic | Fan ichidagi mavzu |
| Question bank | Fan bo'yicha savollar to'plami |
| Nusxa olib tuzatish | Nashr qilingan savoldagi xatoni tuzatish: yangi savol yaratiladi, eskisi ARCHIVED; tarixiy urinishlar eskisini ko'rsatadi (D53) |
| Attempt | Bitta test/imtihon urinishi |
| Subject access | Talabaning fanga kirish huquqi |
| Sessiya natijasi | Bitta sessiyaning bahosi, qisman ball bilan (05) |
| Competitive points | Faqat imtihondagi to'liq to'g'ri javoblar uchun to'planadigan ballar; reyting shunga asoslanadi (08) |
| Shadow | Practice ichida: oldingi Practice urinishini o'sha tartibda qayta ishlash (05) |
