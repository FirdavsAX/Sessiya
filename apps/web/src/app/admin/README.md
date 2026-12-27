# Admin panel: Figma summary

Source: Figma page "MVP · Admin va Talaba", frames A·00–A·15 (phone width, 390px).
There is no desktop design: on a wide screen the same parts are used, the menu
stays on the left, content is at most 880px wide. Read this instead of Figma.

## Parts (`ui.tsx`, `sheet.tsx`, `admin.module.css`)

- **Menu (A·00)**: top bar ☰ + "Asosan." + orange "Admin" badge + initials avatar.
  Items: title + grey hint + ›. Bottom: "Talaba ko'rinishiga o'tish" (outlined), red "Chiqish".
- **PageHeader**: 30px bold title, grey 15px subtitle, main action. On a phone the
  orange main button is full width ("+ Universitet qo'shish").
- **ListRow**: optional round initials avatar, title 16px, grey meta line
  ("Toshkent · 12 yo'nalish", "@user · O'zMU · 2 fan"), pill, ›. Rows split by 1px lines.
- **Pill**: green "Faol"/"Nashr", grey "Yashirin"/"Qoralama", red "Bloklangan", orange count.
- **Chips**: filters ("Hammasi / Bloklangan / Adminlar", university short names);
  selected = orange border + soft orange background.
- **Search**: full-width input; next to it an orange "+ Fan" button (A·05).
- **Facts card**: grey background, label left / value right, orange switch (A·03).
- **Accordion card**: section in a bordered card with child rows and an orange
  "+ ... qo'shish" text link at the bottom (A·03).
- **Select** (`select.tsx`): every dropdown. Never a plain `<select>`. More than 8 options get a
  search box; `hint` is a grey second line (where a subject belongs), `group` a heading.
- **RowMenu** (`select.tsx`): "⋯" at the end of a list row. A row shows at most two buttons;
  its other actions, the red ones last, go in this menu.
- **FileButton** (`select.tsx`): choosing files, instead of the browser's file input.
- **Button sizes**: 44px for main buttons and anything beside a field or a main button, 36px for
  small ones in rows and card headings. Red outlined (`dangerText`) opens a dangerous action.
- **Sheet** (A·04, A·13, A·14): forms for adding/granting/refunding open over the
  page; bottom sheet on a phone, centred dialog on desktop; full-width orange button.

## Screens

A·02 Universitetlar · A·03 Universitet (facts + yo'nalishlar) · A·04 Yo'nalish sheet ·
A·05 Fanlar (search, chips, rows "CODE · narx · N savol") · A·06 Fan sozlamalari ·
A·07–08 Import · A·09 Savollar · A·10 Savol · A·11 Foydalanuvchilar (search, chips) ·
A·12 Foydalanuvchi sahifasi · A·13 Kirish berish (sheet) · A·14 Qaytarish (sheet) ·
A·15 Faollashtirish kodlari.

Not in Figma, approved by Firdavs (D126): **Tekshiruv navbati** (`/admin/submissions`), a list
with chips and the review page in the import page's layout (A·07–08).
**Bepul namunalar** (`/admin/subjects/:id/samples`, D144): the chosen samples, then a searchable
list to tick others; the bottom bar saves only a full set.

Tokens: `globals.css` (`--color-primary` #f28c28, `--color-accent` #97480c, borders #eaeaea).

## M5 screens (read once from Figma)

- **A·12 Foydalanuvchi**: header ← name, @username, red "Bloklash" text button top right.
  Grey card: avatar, name, "O'zMU · Yo'nalish · 2-kurs"; rows Holat (pill), Rol, Ro'yxatdan o'tgan, Oxirgi kirish.
  "Fanlarga kirish" + outlined "+ Kirish berish". One card per subject: name + pill (Faol / red Qaytarilgan),
  grey line "Qo'lda xarid · 150 000 so'm · "izoh" · 2-dekabr" or "Faollashtirish kodi SES-… · 28-noyabr";
  outlined buttons "Kirishni yopish" and (manual purchase) "Qaytarish".
  "Amallar tarixi": rows "Kirish berildi · Biologiya" / "Firdavs J. · 2-dekabr, 14:20".
- **A·13 Kirish berish (sheet)**: Fan (select), Summa so'm (placeholder = price, hint "Fan narxi avtomatik
  qo'yiladi."), Izoh; grey note "Xarid yozuvi va kirish bitta amalda ochiladi. Amal jurnalga yoziladi.";
  orange "Kirish berish".
- **A·14 Xaridni qaytarish (sheet)**: grey facts Fan / Manba / Summa; Sabab input; red note "Kirish darhol
  yopiladi. Xarid to'liq qaytariladi, qisman qaytarish yo'q."; buttons "Bekor qilish" + orange "Qaytarish".
- **A·15 Faollashtirish kodlari**: card "Yangi kodlar": Fan select, Soni (20), Muddat (ixtiyoriy) select
  "Muddatsiz"; orange "Kodlarni yaratish". Chips "Ishlatilmagan · 40" / "Ishlatilgan · 12". Rows: monospace
  code, "Biologiya · 4-dekabr", pill "Bo'sh" or "@user", copy icon. Bottom outlined "CSV yuklab olish".
