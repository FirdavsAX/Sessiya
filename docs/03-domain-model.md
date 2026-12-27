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

Jadvallar bosqichma-bosqich, ularni ishlatadigan vazifa bilan qo'shiladi (D55). Hozir bazada faqat M1 jadvallari bor: `users`, `sessions`, `universities`, `programs`, `program_terms`, `student_profiles`. Qolganlari quyida reja sifatida.

```mermaid
erDiagram
  User ||--o{ Session : "sessiyalar (max 3 faol)"
  User ||--o| StudentProfile : profil
  University ||--o{ Program : "yo'nalishlar"
  Program ||--o{ ProgramTerm : "kurs + semestr"
  ProgramTerm ||--o{ Subject : "fanlar (D64)"
  StudentProfile }o--|| University : ""
  StudentProfile }o--|| ProgramTerm : ""
  Subject ||--o{ Topic : mavzular
  Subject ||--o{ Question : savollar
  Question ||--o{ QuestionOption : variantlar
  User ||--o{ Purchase : xaridlar
  User ||--o{ SubjectAccess : "kirish huquqlari"
  Subject ||--o{ ActivationCode : kodlar
  TestAttempt ||--o{ TestAttempt : "Shadow manbai"
  User ||--o{ TestAttempt : urinishlar
  TestAttempt ||--o{ AttemptQuestion : "berilgan savollar"
  AttemptQuestion }o--|| Question : ""
```

## 3. Jadvallar

### 3.1. Foydalanuvchi va autentifikatsiya (M1 ✅)

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **User** | `telegramId` (noyob), `telegramUsername?`, `role` (STUDENT/AGENT/ADMIN/SUPER_ADMIN, D104), `status` (ACTIVE/BLOCKED), `displayName`, `avatarUrl?`, `lastLoginAt?` | Login faqat Telegram (D8), shuning uchun alohida login usullari jadvali yo'q (D55). Google qo'shilganda alohida qaror. Rollar kengaytirishga ochiq (D20) |
| **Session** | `userId`, `tokenHash` (noyob), `userAgent?`, `ipAddress?`, `lastUsedAt`, `expiresAt`, `revokedAt?`, `revokeReason?` (LOGOUT/SESSION_LIMIT/USER_BLOCKED/USER_DELETED/REVOKED_BY_USER) | Cookie'dagi tasodifiy token faqat SHA-256 xesh ko'rinishida saqlanadi (D52). Max 3 faol (D9) |
| **WsTicket** | `sessionId`, `ticketHash` (noyob), `expiresAt`, `usedAt?` | Duel Socket.IO ulanishi uchun bir martalik ticket, 30 soniya (D52, 10-duel.md). Sessiya o'chsa o'chadi |

### 3.2. Akademik tuzilma (M1 ✅)

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **University** | `slug` (noyob), `name`, `city`, `isActive` | Admin qo'shadi (D7). `isActive=false` bo'lsa talabalarga ko'rinmaydi |
| **Program** (yo'nalish) | `universityId`, `name`, `isActive` | `(universityId, name)` noyob. Fakultet yo'q (D63) |
| **ProgramTerm** (kurs + semestr) | `programId`, `course` (1–7), `semester` (1–2, kurs ichida), `isActive` | `(programId, course, semester)` noyob, bazada CHECK. Admin bittadan qo'shadi, oldindan yaratilmaydi (D63) |
| **StudentProfile** | `userId` (PK), `universityId`, `programTermId` | Minimal (D33). Semestr shu universitetning faol yo'nalishiga tegishli bo'lishi kerak (serverda tekshiriladi). Profil hech qanday kirishni cheklamaydi (D34) |

Fan bitta semestrga tegishli (D64); `subjects` va `topics` M3 da qo'shildi. Fan tavsiyasi yo'q (D55).

### 3.3. Fanlar va savollar (M3–M4 da qo'shiladi)

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **Subject** | `programTermId` (D64; universitet va yo'nalish shu orqali), `name`, `code`, `description`, `priceAmount`, `isPublished`; sozlamalar ustun sifatida: `examQuestionCount` (25), `examTotalPoints` (30), `examPassPercent` (70), `examTimeLimitMinutes` (25), `examMaxMultipleChoice` (12, savollar sonining yarmidan oshmaydi), `freeSampleCount` (10); oraliqlar D65 da va bazada CHECK bilan | Sotiladigan birlik (D10). Sozlamalarni admin har fan uchun o'zgartiradi (D21, D26, D29, D37, D41), jami ball va o'tish foizidan tashqari: ular platforma qoidasi (D85, D138); alohida sozlamalar jadvali yo'q |
| **Topic** | `subjectId`, `name`, `position` | Import faylidagi `#` qatoridan yaratiladi |
| **Question** | `subjectId`, `topicId?`, `position`, `type` (SINGLE_CHOICE/MULTIPLE_CHOICE/MATCHING/ORDERING, D142; HOTSPOT, D141), `status` (DRAFT/PUBLISHED/ARCHIVED; import darhol PUBLISHED, D69), `text`, `explanation?`, `contentHash`, `isSample`, `replacesId?`, `createdById?`, `imageId?`, `sourceId?` (fayldagi raqam, D140), `hotspotAreas?` (nuqtali savolning to'g'ri hududlari, D141) | DRAFT da tahrirlanadi, PUBLISHED bo'lgach o'zgarmaydi. Tuzatish — nusxa (`replacesId` eski savolga), eskisi ARCHIVED (D53). Versiyalar jadvali yo'q; `createdById` = shu versiyani kim yaratgan (D108) |
| **QuestionImage** | `sha256` (yagona), `width`, `height`, `bytes`, `createdAt` | Savol rasmi (D140). Fayl R2 da `questions/<id>.webp`; bir rasm bir nechta savolda bo'lishi mumkin |
| **AgentSubject** | `agentId`, `subjectId`, `assignedById`, `createdAt` | Agent savollarini tuzata oladigan fan (D108). Olib tashlash = qatorni o'chirish (jurnalga) |
| **TeacherSubject** | `teacherId`, `subjectId`, `assignedById`, `createdAt` | O'qituvchi savol yozadigan fan (D126). Olib tashlash = qatorni o'chirish (jurnalga) |
| **AssessmentGrant** | `teacherId`, `subjectId`, `assignedById`, `createdAt` | O'qituvchi Assessment o'tkazadigan fan (D131), `teacher_subjects` dan alohida. Olib tashlash = qatorni o'chirish (jurnalga) |
| **DesktopSetupCode** | `userId`, `codeHash` (HMAC), `hint`, `expiresAt`, `usedAt?`, `revokedAt?`, `createdById` | Savolchi o'rnatish kodi (D127): bitta foydalanuvchiga, bir marta; jonli kod bittadan ortiq emas |
| **DesktopActivation** | `userId`, `codeId`, `tokenHash`, `deviceId`, `deviceName?`, `appVersion?`, `lastSeenAt?`, `revokedAt?` | Faollashtirilgan kompyuter (D127), foydalanuvchiga ko'pi bilan 3 ta |
| **DesktopAuthEvent** | `type`, `userId?`, `subject?`, `ip?`, `userAgent?`, `reason?` | Faollashtirish jurnali va limitlar uchun ma'lumot (D127) |
| **QuestionSubmission** | `subjectId`, `teacherId`, `clientRequestId` (o'qituvchi bo'yicha unikal), `status` (PENDING/PUBLISHED/PARTIALLY_PUBLISHED/REJECTED/WITHDRAWN), `fileName`, `content` (≤ 10 MB), `contentSha256`, `images` (fayldagi rasm nomi → rasm id, D143), `questionCount`, `title?`, `note?`, `reviewedById?`, `reviewedAt?`, `adminComment?`, `reviewNotes?` (JSON, `at` bo'yicha), `createdCount?`, `firstNumber?`, `lastNumber?` | O'qituvchi yuborgan fayl (D126). Nashrgacha savollar bazasiga tegmaydi; admin nashri import bilan bir xil (D69, D70) |
| **QuestionOption** | `questionId`, `position`, `text`, `prompt?` (juftlikning chap tomoni, D142), `isCorrect` | Nashrdan keyin o'zgarmaydi; savol o'chirilmaydi (`ON DELETE RESTRICT`) |
| **Collection** | `subjectId`, `title`, `description?`, `createdById`, `status` (DRAFT/PUBLISHED/ARCHIVED), `purposes[]` (PREPARATION/ASSESSMENT, 1–2 ta), `publishedAt?`, `archivedAt?` | Fan ichidagi qayta ishlatiladigan savollar guruhi (D130) |
| **AssessmentParticipant** | `assessmentId`, `userId`, `joinedAt`, `startedAt`, `deadlineAt` | Assessment qatnashchisi: bitta foydalanuvchi bitta Assessment'da bir marta, yozilgandan keyin o'zgarmaydi (D133) |
| **CollectionQuestion** | `collectionId`, `questionId`, `position` (1..n), `addedById`, `addedAt` | To'plamdagi savol o'rni; savol ko'chirilmaydi. `(collectionId, position)` noyob (D130) |
| **Assessment** | `subjectId`, `collectionId`, `title`, `description?`, `questionCount`, `durationMinutes`, `startsAt`, `endsAt`, `createdById`, `status` (DRAFT/PUBLISHED/IN_PROGRESS/COMPLETED/CANCELLED), `accessCode`, `accessToken`, `identityCodeHash`, `identityCodeHint`, `rankingEnabled` (D139), `resultVisibility` (ON_FINISH/AFTER_END/HIDDEN, D135), `answerVisibility` (HIDDEN/AFTER_END, D135), `totalPoints` (100), `passPoints?`, `gradeScale?` (JSON: `label`, `minPercent`; D138), `publishedAt?`, `cancelledAt?` | ASSESSMENT to'plami asosidagi imtihon tadbiri (D132) |
| **AssessmentQuestion** | `assessmentId`, `questionId`, `position` | Nashrda muzlatilgan savollar puli; savol ko'chirilmaydi (D132) |
| **AssessmentAttempt** | `assessmentId`, `participantId` (noyob), `userId`, `status` (IN_PROGRESS/SUBMITTED/EXPIRED), `startedAt`, `deadlineAt`, `questionCount`, `finishedAt?` | Qatnashchining yagona urinishi; `status` va `finishedAt` dan boshqasi o'zgarmaydi (D134) |
| **AssessmentAttemptQuestion** | `attemptId`, `position`, `questionId`, `optionOrder[]`, `correctOptionIds[]`, `selectedOptionIds[]`, `correctAreas?`, `selectedPoint?` (D141), `answeredAt?` | Urinish snapshot'i: savol versiyasi, variantlar tartibi va kalit muzlatilgan; faqat javob o'zgaradi, urinish ochiq paytda (D134) |
| **AssessmentResult** | `attemptId` (PK), `assessmentId`, `userId`, `totalQuestions`, `correctCount`, `incorrectCount`, `unansweredCount`, `score`, `maxScore`, `scorePercent`, `passed?`, `grade?` (D138), `gradedAt` | Tugagan urinishning bahosi: backend urinish tugaganda bir marta yozadi, o'zgarmaydi (D135) |
| **AssessmentResultQuestion** | `attemptId`, `position`, `assessmentId`, `questionId`, `score` (ball, D138), `isCorrect`, `answered` | Bahoning savollar bo'yicha qismi, hisobot uchun (D135) |

Import tarixi alohida jadvalda saqlanmaydi (MVP); kerak bo'lsa alohida qaror bilan.

### 3.4. Xaridlar va kirish huquqi

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **Purchase** | `userId`, `subjectId`, `amount`, `source` (MANUAL/ACTIVATION_CODE), `status` (PAID/REFUNDED), `paidAt`, `createdById?`, `note?`, `refundedAt?`, `refundedById?`, `refundReason?` | Narx xarid paytidagi qiymatda saqlanadi. Qaytarish shu qatorda (D38, alohida jadval yo'q). Click qo'shilganda maydonlari o'sha vazifada qo'shiladi |
| **ActivationCode** | `subjectId`, `code` (noyob), `createdById`, `priceAmount` (yaratilgan paytdagi narx), `redeemedById?`, `redeemedAt?`, `purchaseId?`, `expiresAt?`, `revokedAt?`, `revokedById?`, `revokeReason?` | Bir martalik kod (P8). Faqat o'z fanini ochadi; bekor qilingan yoki muddati o'tgan kod ishlamaydi (D103). `agentId?`, `assignedAt?`: hozir qaysi agentda (D106) |
| **AgentSale** | `codeId`, `agentId`, `subjectId`, `amount` (kod narxi), `source` (AGENT/REDEMPTION), `soldAt`, `note?`, `cashConfirmedAt?`, `customerId?`, `redeemedAt?`, `cancelledAt?`, `cancelledById?`, `cancelReason?` | Agent kodining sotuvi. Bir kodda ko'pi bilan bitta amaldagi sotuv; qatorlar o'chirilmaydi (D106) |
| **AgentHandover** | `agentId`, `amount`, `receivedById`, `receivedAt`, `note?`, `reversesId?` | Agent adminga topshirgan naqd pul. Faqat qo'shiladi; xato teskari (manfiy) qator bilan, bir marta (D107) |
| **AdminAction** | `adminId`, `action` (GRANT_ACCESS/REVOKE_ACCESS/REFUND/CREATE_CODES/DELETE_USER/...), `targetType`, `targetId`, `note`, `createdAt` | Admin amallari jurnali, o'zgarmaydi (D38) |
| **SubjectAccess** | `userId`, `subjectId`, `source` (PURCHASE/ADMIN_GRANT/ACTIVATION_CODE), `purchaseId?`, `grantedAt`, `expiresAt` (hozir bo'sh = muddatsiz), `revokedAt?` | "Bu talaba bu fanga kira oladimi?" ning **yagona** manbai. `(userId, subjectId)` noyob (D16) |

### 3.5. Test urinishlari

| Jadval | Asosiy maydonlar | Izoh |
|--------|------------------|------|
| **TestAttempt** | `userId`, `subjectId`, `mode` (PRACTICE/SHADOW/ENDLESS/EXAM_SIMULATION; ALL_QUESTIONS faqat eski yozuvlarda, D97), `sourceAttemptId?` (Shadow manbai), `status` (IN_PROGRESS/COMPLETED/EXPIRED/ABANDONED), `configSnapshot`, `totalQuestions`, `score?`, `maxScore`, `scorePercent?`, `passed?`, `pointsAwarded` (D139 gacha tarix) (standart 0), `startedAt`, `deadlineAt?`, `finishedAt?` | `configSnapshot` — boshlangan paytdagi sozlamalar nusxasi: admin keyin fan sozlamalarini o'zgartirsa, eski natijalar o'zgarmaydi |
| **AttemptQuestion** | `attemptId`, `position`, `questionId`, `optionOrder[]`, `selectedOptionIds[]`, `selectedPoint?` (D141), `score?` (imtihon natijasi uchun, qisman), `isFullyCorrect?` | Savol nashrdan keyin o'zgarmagani uchun `questionId` yetarli; variantlar tartibi saqlanadi. Ko'p javobli savol uchun bir nechta tanlov. Shadow shu yozuvlardan foydalanadi |


`TestAttempt` da Endless uchun qo'shimcha: `bestStreak`. Practice urinishida `isSample` belgisi (bepul namuna urinishi).

### 3.6. Shadow (D44)

Shadow — `mode = SHADOW` bo'lgan oddiy `TestAttempt`; `sourceAttemptId` u qayta ishlagan oxirgi urinishga (Practice yoki Shadow) ishora qiladi (D100), o'sha urinish o'chirilsa havola `NULL` bo'ladi. `optionOrder` manba tartibidan olinadi, savollar o'sha `questionId` lar (ARCHIVED bo'lsa ham, D53). Javoblar oldindan tanlanmaydi; manbadagi tanlov faqat eslatma sifatida o'qiladi. **PracticeSummary** (`practice_summaries`, talaba+fan): `attemptsCount`, `totalScore` (Practice/Shadow ballari yig'indisi), `lastAttemptId`. Practice yoki Shadow yakunlanganda xulosa yangilanadi va boshqa Practice/Shadow natijalari bitta tranzaksiyada o'chiriladi: fan bo'yicha faqat bitta yakunlangan urinish qoladi. Shadow solishtirishi uchun manba bali Shadow `configSnapshot.previous`iga ko'chiriladi.

### 3.7. Reyting (D139)

Alohida jadval yo'q. Reyting faqat `Assessment.rankingEnabled` yoqilgan nazoratda, o'rinlar `AssessmentResult` dan so'rov paytida hisoblanadi. `TestAttempt.pointsAwarded` va `Duel.winnerPoints` — eski reyting tarixi, endi yozilmaydi. Batafsil: 08-points-and-rankings.md. Readiness Score jadvali yo'q (D42).

## 4. Muhim cheklovlar (bazada yoki servisda tekshiriladi)

| Qoida | Qayerda |
|-------|---------|
| StudentProfile'dagi program tanlangan universitetga tegishli bo'lishi | Servis |
| Kurs 1–7 oralig'ida | Baza (CHECK) |
| Nashr qilingan savol va variantlari o'zgarmaydi | Servis + `ON DELETE RESTRICT` |
| Bepul namuna: sotib olinmagan fanda faqat Practice va faqat `isSample` savollar | Servis |
| Bitta user + fan uchun faqat bitta SubjectAccess | Baza (noyob indeks) |
| Faollashtirish kodi faqat bir marta ishlatiladi | Baza + tranzaksiya |
| Har savolda kamida 2 variant va 1 to'g'ri javob; ko'p javoblida 2+ to'g'ri | Servis (import va tahrir) |
| Talaba to'g'ri javoblar sonidan ko'p tanlay olmaydi (D27) | Servis |
| Imtihon muddati o'tgandan keyin javob qabul qilinmaydi | Servis (`deadlineAt`) |
| Bitta urinish uchun ball faqat bir marta | `UPDATE ... WHERE status='IN_PROGRESS'` yakunlash tranzaksiyasida (D54) |
| Shadow asl urinishni o'zgartirmaydi | Servis |
| Faol sessiyalar soni ≤ 3 | Servis, user qatori bloklangan tranzaksiyada |

