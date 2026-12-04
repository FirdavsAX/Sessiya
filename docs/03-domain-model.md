# 03 — Ma'lumotlar modeli

> Holat: **Qoralama**. ✅ tasdiqlangan, 💡 taklif, ❓ ochiq savol.
> Bu hujjat jadvallar va ular orasidagi bog'lanishlarni tavsiflaydi. Aniq Prisma sxemasi kod bosqichida shu hujjatdan yoziladi.

## 1. Umumiy qoidalar 💡

- Har jadvalda `id` (UUID), `createdAt`, kerak joyda `updatedAt`.
- Universitetga tegishli har bir yozuv majburiy bog'lanish orqali o'z universitetiga yetib boradi (D6). Bu servislarda "boshqa universitet ma'lumotiga kirish" ni tekshirishga imkon beradi.
- Pul — butun so'mda, `Int` (P6).
- Ball — 2 xona aniqlikdagi o'nlik son (`Decimal(6,2)`), masalan `0.40`, `30.00`.
- Tarixiy ma'lumot o'chirilmaydi: savollar `ARCHIVED`, sessiyalar `revokedAt`, kirish huquqi `revokedAt` bilan "yopiladi".

## 2. Bog'lanishlar sxemasi

```mermaid
erDiagram
  User ||--o{ AuthIdentity : "login usullari"
  User ||--o{ Session : "sessiyalar (max 3 faol)"
  User ||--o| StudentProfile : profil
  University ||--o{ Faculty : ""
  Faculty ||--o{ Program : "yo'nalishlar"
  University ||--o{ Subject : fanlar
  Program ||--o{ ProgramSubject : "o'quv reja"
  Subject ||--o{ ProgramSubject : ""
  StudentProfile }o--|| University : ""
  Subject ||--o{ Topic : mavzular
  Subject ||--o| SubjectSettings : "sozlamalar"
  Subject ||--o{ Question : savollar
  Question ||--o{ QuestionVersion : versiyalar
  QuestionVersion ||--o{ QuestionOption : variantlar
  Subject ||--o{ QuestionImport : importlar
  User ||--o{ Purchase : xaridlar
  User ||--o{ SubjectAccess : "kirish huquqlari"
  Subject ||--o{ ActivationCode : kodlar
  User ||--o{ PointTransaction : "ballar jurnali"
  User ||--o{ UserSubjectPoints : "fan bo'yicha ballar"
  TestAttempt ||--o{ TestAttempt : "Shadow manbai"
  User ||--o{ TestAttempt : urinishlar
  TestAttempt ||--o{ AttemptQuestion : "berilgan savollar"
  AttemptQuestion }o--|| QuestionVersion : ""
```

## 3. Jadvallar

### 3.1. Foydalanuvchi va autentifikatsiya

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **User** | `role` (STUDENT/ADMIN/SUPER_ADMIN), `status` (ACTIVE/BLOCKED), `displayName`, `avatarUrl`, `lastLoginAt` | Rollar kengaytirishga ochiq (D20) |
| **AuthIdentity** | `userId`, `provider` (TELEGRAM/GOOGLE/DEV), `providerUserId`, `username` | Bir user bir nechta login usuliga ega bo'lishi mumkin; Google keyin shu yerga qo'shiladi (D8). `(provider, providerUserId)` noyob |
| **Session** | `userId`, `refreshTokenHash`, `userAgent`, `ipAddress`, `lastUsedAt`, `expiresAt`, `revokedAt`, `revokeReason` | Refresh token faqat SHA-256 xesh ko'rinishida saqlanadi. Max 3 faol (D9) |

### 3.2. Akademik tuzilma (P2)

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **University** | `slug`, `name`, `shortName`, `city`, `isActive` | Admin qo'shadi (D7). `isActive=false` bo'lsa talabalarga ko'rinmaydi |
| **Faculty** | `universityId`, `name`, `isActive` | |
| **Program** (yo'nalish) | `facultyId`, `name`, `code`, `degreeLevel` (BACHELOR/MASTER), `durationYears` | |
| **ProgramSubject** (o'quv reja) | `programId`, `subjectId`, `courseYear`, `semester` | Qaysi yo'nalish qaysi kursda qaysi fanni o'qiydi. Fanlarni talabaga tavsiya qilish uchun |
| **StudentProfile** | `userId`, `universityId`, `programId`, `courseYear` | Minimal (D33). Fakultet yo'nalish orqali aniqlanadi. Profil hech qanday kirishni cheklamaydi (D34) |

### 3.3. Fanlar va savollar

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **Subject** | `universityId`, `name`, `code`, `description`, `priceAmount`, `currency`, `isPublished` | Sotiladigan birlik (D10) |
| **SubjectSettings** | `subjectId`; imtihon: `examQuestionCount` (25), `examTotalPoints` (30), `examPassPercent` (70), `examTimeLimitMinutes` (25), `examMaxMultipleChoice` (≤ bitta javoblilar soni); `endlessTimeLimitMinutes` (10); `freeSampleCount` (10) | Har fan uchun admin sozlaydi (D21, D26, D29, D37, D41). Qavs ichida standart qiymatlar |
| **Topic** | `subjectId`, `name`, `position` | Import faylidagi `#` qatoridan yaratiladi |
| **Question** | `subjectId`, `topicId?`, `importId?`, `type` (SINGLE_CHOICE/MULTIPLE_CHOICE), `status` (DRAFT/IN_REVIEW/PUBLISHED/ARCHIVED), `difficulty?`, `keywords[]`, `contentHash`, `isSample`, `currentVersionId` | Savolning "kimligi". Matni versiyalarda |
| **QuestionVersion** | `questionId`, `version`, `text`, `explanation?`, `imageUrl?` | **O'zgarmaydi**. Tahrir — yangi versiya (D13). `imageUrl` hozir bo'sh (D28) |
| **QuestionOption** | `versionId`, `position`, `text`, `isCorrect`, `imageUrl?` | |
| **QuestionImport** | `subjectId`, `fileName`, `format` (TEXT/JSON), `status`, `summary` (topilgan, xato, dublikat soni), `uploadedById` | Import tarixi (07) |

### 3.4. Xaridlar va kirish huquqi

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **Purchase** | `userId`, `subjectId`, `amount`, `currency`, `provider` (MANUAL/ACTIVATION_CODE; keyin CLICK va boshqalar), `providerTransactionId?`, `status` (PENDING/PAID/FAILED/CANCELLED/REFUNDED), `paidAt`, `createdById?`, `note?` | Narx xarid paytidagi qiymatda saqlanadi. Qo'lda xaridni kim kiritgani `createdById`, sababi `note` da (P8) |
| **ActivationCode** | `subjectId`, `code` (noyob), `createdById`, `redeemedById?`, `redeemedAt?`, `expiresAt?` | Bir martalik kod (P8) |
| **Refund** | `purchaseId`, `amount`, `reason`, `createdById`, `createdAt` | Qaytarish tarixi (D38) |
| **AdminAction** | `adminId`, `action` (GRANT_ACCESS/REVOKE_ACCESS/REFUND/CREATE_CODES/DELETE_USER/...), `targetType`, `targetId`, `note`, `createdAt` | Admin amallari jurnali, o'zgarmaydi (D38) |
| **SubjectAccess** | `userId`, `subjectId`, `source` (PURCHASE/ADMIN_GRANT/ACTIVATION_CODE), `purchaseId?`, `grantedAt`, `expiresAt` (hozir bo'sh = muddatsiz), `revokedAt?` | "Bu talaba bu fanga kira oladimi?" ning **yagona** manbai. `(userId, subjectId)` noyob (D16) |

### 3.5. Test urinishlari

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **TestAttempt** | `userId`, `subjectId`, `mode` (ALL_QUESTIONS/PRACTICE/SHADOW/ENDLESS/EXAM_SIMULATION), `sourceAttemptId?` (Shadow manbai), `status` (IN_PROGRESS/COMPLETED/EXPIRED/ABANDONED), `configSnapshot`, `totalQuestions`, `score?`, `maxScore`, `scorePercent?`, `passed?`, `startedAt`, `deadlineAt?`, `finishedAt?` | `configSnapshot` — boshlangan paytdagi sozlamalar nusxasi: admin keyin SubjectSettings'ni o'zgartirsa, eski natijalar o'zgarmaydi |
| **AttemptQuestion** | `attemptId`, `position`, `questionVersionId`, `optionOrder[]`, `selectedOptionIds[]`, `answeredAtSeconds?` (sessiya boshidan soniya, oxirgi tanlov), `score?` (imtihon natijasi uchun, qisman), `isFullyCorrect?`, `sourceAttemptQuestionId?` (Shadow uchun) | Aniq versiya va variantlar tartibi saqlanadi. Ko'p javobli savol uchun bir nechta tanlov. Shadow shu yozuvlardan foydalanadi |

| **AllQuestionsProgress** | `userId`, `subjectId`, `topicId`, `lastPosition`, `updatedAt` | All Questions'da to'xtagan joy (D39) |

`TestAttempt` da Endless uchun qo'shimcha: `bestStreak`. Practice urinishida `isSample` belgisi (bepul namuna urinishi).

### 3.6. Shadow (D44)

Shadow — `mode = SHADOW` bo'lgan oddiy `TestAttempt`; `sourceAttemptId` asl **Practice** urinishiga ishora qiladi. Har asl urinish uchun faqat bitta yakunlangan Shadow saqlanadi: yangisi yakunlanganda oldingisi (o'z javob yozuvlari bilan) bitta tranzaksiyada o'chiriladi. Asl Practice urinishi hech qachon o'chirilmaydi. Uning har `AttemptQuestion` yozuvi asl urinishdagi mos yozuvga (`sourceAttemptQuestionId`) va o'sha `questionVersionId` ga havola qiladi, `optionOrder` asl tartibdan olinadi. Asl javob va vaqt asl yozuvdan o'qiladi (nusxa olinmaydi). Savol matni hech qayerga ko'chirilmaydi. Asl urinish faqat o'qiladi.

### 3.7. Points va reytinglar (D45–D48)

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **PointTransaction** | `userId`, `subjectId`, `activity`, `sourceType`, `sourceId`, `points`, `correctCount`, `createdById?`, `note?` | Ballar jurnali, o'zgarmaydi. `(sourceType, sourceId)` noyob — ikki marta ball berilmaydi |
| **UserSubjectPoints** | `userId`, `subjectId`, `totalPoints` | Fan bo'yicha yig'indi (profilda ko'rsatiladi) |
| `User.totalPoints` | | Umumiy points; reyting shu maydon va profil universiteti bo'yicha |

Sessiya natijasi (`TestAttempt.score`, `AttemptQuestion.score`) va competitive points (`PointTransaction`) alohida saqlanadi va alohida hisoblanadi. Batafsil: 08-points-and-rankings.md. Readiness Score jadvali yo'q (D42).

## 4. Muhim cheklovlar (bazada yoki servisda tekshiriladi)

| Qoida | Qayerda |
|-------|---------|
| Program va Subject bitta universitetga tegishli bo'lishi kerak (ProgramSubject) | Servis |
| StudentProfile'dagi program tanlangan universitetga tegishli bo'lishi | Servis |
| Bepul namuna: sotib olinmagan fanda faqat Practice va faqat `isSample` savollar | Servis |
| Bitta user + fan uchun faqat bitta SubjectAccess | Baza (noyob indeks) |
| Bitta Click tranzaksiyasi faqat bir marta qayd etiladi | Baza (`provider + providerTransactionId` noyob) |
| Faollashtirish kodi faqat bir marta ishlatiladi | Baza + tranzaksiya |
| Har savolda kamida 2 variant va 1 to'g'ri javob; ko'p javoblida 2+ to'g'ri | Servis (import va tahrir) |
| Talaba to'g'ri javoblar sonidan ko'p tanlay olmaydi (D27) | Servis |
| Imtihon muddati o'tgandan keyin javob qabul qilinmaydi | Servis (`deadlineAt`) |
| Bitta urinish uchun ball faqat bir marta | Baza (noyob indeks) |
| Shadow asl urinishni o'zgartirmaydi | Servis |
| Faol sessiyalar soni ≤ 3 | Servis, user qatori bloklangan tranzaksiyada |

