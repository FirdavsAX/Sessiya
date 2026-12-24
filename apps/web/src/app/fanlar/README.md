# Student screens: Figma summary

Source: Figma page "MVP · Admin va Talaba", frames S·01–S·04 (phone, 390px). Read this
instead of Figma. No desktop design: same layout centred, at most 640px (like admin).
Icons exported from Figma: `public/icons/back.svg`, `lock.svg`, `check.svg`,
`chev-right.svg` (#686868), `chev-right-accent.svg` (#97480c).

## Shell (S·01, S·02)

- **Top bar**: min-height 63px, padding 14px 20px, bottom border #eaeaea. Left wordmark
  "Asosan" 22px semibold (-0.8px) + "." in #97480c. Right monogram: 34px circle #f0f0ee,
  initials 11px semibold #686868.
- **Content**: padding 24px 20px 28px, gap 24px.
- **Bottom tab bar**: top border, padding 8px 12px 20px, gap 8px. Tabs "Bosh sahifa",
  "Nazorat" (`/assessments`), "Arena" (D139: "Reyting" tabi o'rniga): equal width, padding 12px 11px, radius 8px, 14px medium #202020;
  active = bg #fff3e7, semibold #97480c.
- **Page title**: 30px semibold, line 41px, tracking -1.02px.

## S·01 Fanlarim / S·02 Katalog (one page "Fanlar")

- **Segmented**: bg #f0f0ee, radius 10px, padding 4px, gap 4px. Segment padding 9px 10px,
  radius 8px, 14px medium #686868; active = white, 1px #eaeaea border, semibold #202020.
  Segments: "Mening fanlarim", "Katalog".
- **Search** (Katalog only): 42px input, radius 9px, border #eaeaea, placeholder
  "Fan nomini qidiring" 13px #686868.
- **Row**: 1px dividers above/below each row; padding 14px 0, gap 14px. Title 16px medium,
  meta 13px #686868 ("BIO-101 · 642 savol · 8 mavzu"), gap 3px. Right: green badge
  "Sizda bor" (bg #eaf5ee, #2f7d4f, 12px medium, padding 3px 8px, radius 6px) or price
  "150 000 so'm" 14px semibold; then chev-right.
- Fanlarim row meta: "BIO-101 · 642 savol" (Figma'dagi "48 ball" yo'q, D139), right side "Ochish →" button.
- Footer note 13px #686868: Fanlarim "Yangi fan katalogdan olinadi: faollashtirish kodi
  bilan yoki admin orqali."; Katalog "Har fan alohida sotiladi. Kirish muddatsiz."

## S·03 Fan sahifasi · Sotib olinmagan

- **Top bar**: back icon 20px, gap 10px, title 16px semibold + code 12px #686868.
- Content gap 24px. Title 30px + description 16px #686868 (gap 8px).
- **Get access card**: bg #f8f8f7, border #eaeaea, radius 12px, padding 20px, gap 14px.
  Row "Fanni ochish" (16px semibold) ↔ price 16px semibold #97480c. Label
  "Faollashtirish kodi" 13px medium. Input (placeholder "SES-XXXX-XXXX") + orange button
  "Faollashtirish" (#f28c28, radius 10px, 42px, 13px semibold #202020), gap 10px.
  Hint 12px #686868 "Kodni to'lovdan keyin admin beradi. Kod bir marta ishlatiladi."
- **Free sample card**: white, border, radius 12px, padding 20px, gap 10px. "Bepul sinab
  ko'ring" 16px semibold + accent badge "10 savol" (bg #fff3e7, #97480c). Text 13px
  #686868 "Practice rejimida 10 ta namuna savolni ishlang. Boshqa rejimlar fan
  ochilgandan keyin." Outlined full-width button "Namuna savollarni ishlash"
  (white, border #eaeaea, radius 9px, 42px, 13px semibold).
- **Mavzular**: header 19px semibold ↔ "Hammasi · 10 ta" 13px #686868. Rows with
  dividers, padding 12px 0, gap 10px: lock icon, name 15px medium, "64 savol" 13px grey.

## S·04 Fan sahifasi · Sotib olingan

- Content gap 20px. Title + "642 savol · 8 mavzu" 16px grey.
- **Banner**: bg #eaf5ee, radius 10px, padding 12px 14px, check icon, 13px medium
  #2f7d4f "Sizda bor" (Figma'dagi ball yo'q, D139).
- "Rejimni tanlang" 19px semibold.
- **Mode cards** (gap 10px): border #eaeaea, radius 12px, padding 16px, gap 12px; title
  16px semibold, sub 13px grey (gap 4px), chev-right. Exam card highlighted: bg #fff3e7,
  border #f28c28, chev-right-accent (Figma'dagi "Ball beradi" belgisi yo'q, D139).
  Imtihon simulyatsiyasi "25 savol · 25 daqiqa · o'tish 70%"; Practice "Yangi mashq yoki
  oldingi urinishni qayta ishlash"; ~~Barcha savollar~~ (Figma'da bor, D97 bo'yicha olib tashlangan);
  Endless "...davom ettirish".
- "Natijalar tarixi" 19px ↔ "Hammasi →" 13px grey.
