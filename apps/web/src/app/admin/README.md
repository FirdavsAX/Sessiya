# Admin panel: Figma summary

Source: Figma page "MVP · Admin va Talaba", frames A·00–A·15 (phone width, 390px).
There is no desktop design: on a wide screen the same parts are used, the menu
stays on the left, content is at most 880px wide. Read this instead of Figma.

## Parts (`ui.tsx`, `sheet.tsx`, `admin.module.css`)

- **Menu (A·00)**: top bar ☰ + "Sessiya." + orange "Admin" badge + initials avatar.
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
- **Sheet** (A·04, A·13, A·14): forms for adding/granting/refunding open over the
  page; bottom sheet on a phone, centred dialog on desktop; full-width orange button.

## Screens

A·02 Universitetlar · A·03 Universitet (facts + yo'nalishlar) · A·04 Yo'nalish sheet ·
A·05 Fanlar (search, chips, rows "CODE · narx · N savol") · A·06 Fan sozlamalari ·
A·07–08 Import · A·09 Savollar · A·10 Savol · A·11 Foydalanuvchilar (search, chips) ·
A·12 Foydalanuvchi sahifasi · A·13 Kirish berish (sheet) · A·14 Qaytarish (sheet) ·
A·15 Faollashtirish kodlari.

Tokens: `globals.css` (`--color-primary` #f28c28, `--color-accent` #97480c, borders #eaeaea).
