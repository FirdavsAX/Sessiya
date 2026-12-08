# 11 — Maktab bo'limi (loyiha)

> Holat: **`feature/maktab` branchida amalga oshirildi, Firdavs lokal sinovi kutilmoqda** (`main`ga merge qilinmagan, production'ga chiqmagan). Qarorlar D119–D123 (`01-decisions.md`, "Maktab bo'limi: qaror loyihalari"). Ochiq savollar MQ-2…MQ-4 (MQ-1: haqiqiy maktablar alohida).
> Mavjud dastur ustuvor: yangi jadval, yangi rol va yangi servis yo'q; mavjud ekranlar va komponentlar qayta ishlatiladi.

## 1. Nima bu

Xayriya va marketing uchun bo'lim (fanlar bepul yoki pullik — admin hal qiladi, D124): maktab → sinf → fanlar ("English 8 Advanced", "English 8 for Certificate") → izohli testlar. Hamma test rejimlari, ball, reyting va duel universitet bo'limidagidek ishlaydi.

## 2. Tuzilma (D119)

| Universitet | Maktab | Izoh |
|---|---|---|
| `universities` (`kind = UNIVERSITY`) | `universities` (`kind = SCHOOL`) | Har haqiqiy maktab alohida qator (MQ-1) |
| `programs` = yo'nalish | `programs` = sinf | "7-sinf", "8-sinf" |
| `program_terms` = kurs + semestr | bitta texnik term (1-kurs 1-semestr) | Backend o'zi yaratadi, UI'da ko'rinmaydi |
| `subjects`, narx `>= 1` | `subjects`, narx `= 0` | Kod, grant, sotuv yo'q |
| `questions.explanation` | xuddi shu | Izohli testlar allaqachon bor |

Migratsiya (MQ-2, ruxsatdan keyin): `InstitutionKind` enum, `universities.kind NOT NULL DEFAULT 'UNIVERSITY'`, `subjects_price_amount_check` `> 0` → `>= 0`. Hammasi qo'shimcha va orqaga mos.

## 3. Kim nima qiladi

| | O'quvchi (D121) | Admin (D122) | Agent (D123) |
|---|---|---|---|
| Ro'yxatdan o'tish | Onboarding: "Maktab o'quvchisiman" → maktab → sinf | — | — |
| Fanlar | O'z maktabi fanlari, o'z sinfi birinchi; bepul yoki pullik | Maktab, sinf, fan, import, savollar | — |
| Kirish | Hisoblanadi (D120), qator yozilmaydi | Kod/grant/qaytarish rad etiladi | Kod va sotuv yo'q |
| Savollarni tuzatish | — | Ha (D53, D109) | Faqat biriktirilgan maktab fanlarida (D108) |
| Reyting, duel | O'z maktabi ichida (MQ-3) | — | — |

## 4. Ekranlar (Figma uchun ro'yxat)

Yangi Figma sahifasi: **"04 · Maktab"**, telefon 390px, "MVP · Admin va Talaba" tokenlari va komponentlari (`--color-primary #f28c28`, `--color-accent #97480c`, chegaralar `#eaeaea`, yashil belgi `#eaf5ee`/`#2f7d4f`).

### O'quvchi
| Kadr | Ekran | Mavjud asos | Farqi |
|---|---|---|---|
| M·01 | Onboarding: kimsiz? | `/onboarding` | Ikki katta tanlov kartasi: "Talabaman" (universitet, yo'nalish, kurs) va "Maktab o'quvchisiman" (maktab va sinf) |
| M·02 | Onboarding: maktab va sinf | `/onboarding` combobox | Maktab: qidiruvli combobox (nom + shahar); sinf: chip-tugmalar (7–11) |
| M·03 | Bosh sahifa | S·01/S·02 | Sarlavha "110-maktab · 8-sinf"; sinf chiplari; qidiruv; fan qatorida "Bepul", "Sizda bor" yoki narx; pastki tablar o'zgarmaydi |
| M·04 | Fan sahifasi | S·04 | Bepul fanda kod va namuna kartalari yo'q, rejimlar darhol ochiq; pullik fan universitet fanidek |
| M·05 | Profil / reyting so'zlari | `/profil`, `/reyting` | "Maktab", "Sinf" |

### Admin
| Kadr | Ekran | Mavjud asos | Farqi |
|---|---|---|---|
| M·10 | Muassasa qo'shish (sheet) | A·02 + sheet | Tur segmenti: Universitet / Maktab |
| M·11 | Maktab sahifasi | A·03 | Facts kartasida "Turi: Maktab"; "Sinflar" akkordeoni, "+ Sinf qo'shish"; semestr qatorlari yo'q |
| M·12 | Maktab fanini qo'shish (sheet) | A·06 | "Bepul / Pullik" tanlovi, pullik kamida 2 000 so'm (D124) |
| M·13 | Fanlar ro'yxati | A·05 | Fan nomi qidiruvi, tur filtri, muassasa → sinf/yo'nalish → semestr tanlovlari |

### Agent
| Kadr | Ekran | Mavjud asos | Farqi |
|---|---|---|---|
| M·20 | Savollar (biriktirilgan fanlar) | `/agent/savollar` | Maktab fanlari "Maktab · 8-sinf" belgisi bilan; kod/hisobot ekranlarida maktab yo'q |

## 5. Lokal sinash

1. `git fetch origin && git checkout feature/maktab && pnpm install`
2. Lokal bazaga migratsiya: `pnpm db:migrate` (yangi `20261208000000_school_section`, faqat qo'shimcha).
3. `pnpm dev`, dev login bilan admin sifatida kiring → **Universitetlar va maktablar** → "+ Qo'shish" → Turi: Maktab, faol qiling.
4. Maktab sahifasida "+ Sinf" (masalan "8-sinf") → "+ Fan qo'shish" (narx yo'q) → savollarni import qiling va nashr qiling.
5. Boshqa dev foydalanuvchi bilan kiring → onboarding'da "Maktab o'quvchisiman" → maktab → sinf → bosh sahifada maktab fanlari. Duel sahifasida faqat o'z maktabi fanlari (D125).

Figma "04 · Maktab" hali chizilmagan (Figma ulanishi kutilmoqda); web hozircha mavjud komponentlardan yig'ilgan.
